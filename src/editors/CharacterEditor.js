// Editor de personajes y animaciones por keyframes
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCharacter, PART_NAMES, PART_LABELS, DEFAULT_CHAR_PARAMS, defaultAnimations } from '../engine/CharacterBuilder.js';
import { Animator, sampleTrack } from '../engine/Animator.js';
import { buildItem } from '../engine/ItemBuilder.js';
import { createCharacter } from '../engine/ProjectData.js';
import { buildRig, createAnimator } from '../engine/Rigs.js';
import { ModelCache, ANIM_SLOTS, previewClip } from '../engine/ModelSystem.js';
import { animationsSection } from './ModelEditor.js';
import { AssetStore } from '../engine/AssetStore.js';
import { aiGenerateCharacter } from '../engine/AIGenerators.js';
import { openAIDialog } from '../ui/AIDialog.js';
import { clone, round, uid, disposeObject } from '../engine/utils.js';
import { el, section, row, button, num, text, color, check, select, slider, listItem, clear, hint, help } from '../ui/ui.js';
import { inspectorTabs } from '../ui/InspectorTabs.js';

export class CharacterEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#2a2f3a');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.camera.position.set(3.2, 2.1, 4.6);
    this.selectedId = null;
    this.tab = 'look';
    this.clipName = 'walk';
    this.part = 'armR';
    this.time = 0;
    this.playing = true;
    this.heldItemId = '';
    this.lastRev = -1;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 6, 4);
    sun.castShadow = true;
    this.scene.add(sun);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.2, 40), new THREE.MeshStandardMaterial({ color: '#3a404d' }));
    ped.position.y = -0.1;
    ped.receiveShadow = true;
    this.scene.add(ped);
    this.scene.add(new THREE.GridHelper(10, 20, 0x444a57, 0x353a45));
  }

  get project() { return this.app.project; }
  get char() { return this.project.characters.find((c) => c.id === this.selectedId); }
  get clip() { return this.char?.animations.find((a) => a.name === this.clipName); }

  init() {
    this.orbit = new OrbitControls(this.camera, this.app.engine.canvas);
    this.orbit.target.set(0, 1, 0);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    let down = null;
    const canvas = this.app.engine.canvas;
    canvas.addEventListener('pointerdown', (e) => { if (this.active) down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.active || !down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < (e.pointerType === 'touch' ? 12 : 4) && this.tab === 'anim') this.pickPart(e);
      down = null;
    });
    this.inited = true;
  }

  activate() {
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.app.engine.setView(this);
    if (!this.char) this.selectedId = this.project.characters[0]?.id;
    if (this.lastRev !== this.app.rev) this.refresh();
    this.renderPanels();
  }

  deactivate() { this.active = false; this.orbit.enabled = false; }

  refresh() {
    this.lastRev = this.app.rev;
    if (!this.char) this.selectedId = this.project.characters[0]?.id;
    if (this.char && !this.clip) this.clipName = this.char.animations[0]?.name;
    this.rebuildModel();
  }

  rebuildModel() {
    if (this.rig) { this.scene.remove(this.rig.root); disposeObject(this.rig.root); this.rig = null; }
    if (this.helper) { this.scene.remove(this.helper); this.helper = null; }
    const ch = this.char;
    if (!ch) return;
    if (ch.modelId && !ModelCache.get(ch.modelId)) {
      const m = (this.project.models || []).find((x) => x.id === ch.modelId);
      if (m) ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || this.project.assets?.[id]), this.project.assets).then(() => { if (this.active && this.char === ch) { this.rebuildModel(); this.renderRight(); } }).catch(() => {});
    }
    this.rig = buildRig(ch);
    this.scene.add(this.rig.root);
    this.animator = createAnimator(this.rig, ch);
    if (this.rig.isModel) this.animator.play(this.modelSlot || 'idle', { force: true });
    const item = this.project.items.find((i) => i.id === this.heldItemId);
    if (item) this.rig.handR.add(buildItem(item));
    this.updateHelper();
  }

  updateHelper() {
    if (this.helper) { this.scene.remove(this.helper); this.helper = null; }
    if (this.tab === 'anim' && this.rig?.parts[this.part]) {
      this.helper = new THREE.BoxHelper(this.rig.parts[this.part], 0xffb020);
      this.scene.add(this.helper);
    }
  }

  update(dt) {
    this.orbit.update();
    if (this.rig?.isModel) { this.animator.update(dt); return; }
    const clip = this.clip;
    if (!this.animator || !clip) return;
    if (this.playing) {
      this.time += dt;
      if (this.time > clip.duration) this.time = clip.loop !== false ? this.time % clip.duration : 0;
      this.updateTimeUI();
    }
    this.animator.pose(clip, this.time);
    this.helper?.update();
  }

  pickPart(e) {
    if (!this.rig || this.rig.isModel) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const hit = ray.intersectObject(this.rig.root, true)[0];
    if (!hit) return;
    const byObj = new Map(Object.entries(this.rig.parts).map(([k, v]) => [v, k]));
    // la pieza más cercana subiendo por la jerarquía
    let o = hit.object;
    while (o && !byObj.has(o)) o = o.parent;
    if (o) { this.part = byObj.get(o); this.updateHelper(); this.renderRight(); }
  }

  // ---------- Paneles ----------
  renderPanels() { clear(this.app.overlay).append(el('div', { class: 'info' }, this.tab === 'anim' ? 'Clic en una pieza del personaje para seleccionarla · Arrastrar: orbitar' : 'Arrastrar: orbitar · Rueda: zoom')); this.renderLeft(); this.renderRight(); }

  renderLeft() {
    const L = clear(this.app.left);
    const P = this.project;
    const list = el('div', { class: 'list' });
    for (const c of P.characters) {
      list.append(listItem(c.name, {
        icon: '🧍', active: c.id === this.selectedId,
        onClick: () => { this.selectedId = c.id; this.refresh(); this.renderPanels(); },
        extra: P.player.characterId === c.id ? el('span', { class: 'tag star' }, '★ Jugador') : null,
      }));
    }
    L.append(section({ title: 'Personajes', collapsible: true, open: true, key: 'char:list', badge: P.characters.length }, help("**Personajes**\nLista de personajes del proyecto.\n\n**Qué puedes hacer**\n- Crear, seleccionar y gestionar personajes.\n- Generar personajes con IA.\n- Elegir qué personaje editar.\n\n**Consejo**\nDefine primero el personaje jugador y luego NPCs o personajes secundarios.", "assets/hints/char-list.gif"), list, button('✨ Generar personaje con IA', () => openAIDialog({
      title: 'Generar personaje',
      placeholder: 'Describe el personaje: aspecto, ropa, colores…',
      examples: ['Un pirata canario con sombrero negro y camisa roja', 'Un caballero alto con casco plateado y capa azul', 'Un duende verde pequeño con cuernos'],
      run: async (prompt) => { const c = await aiGenerateCharacter(this.project, prompt); this.selectedId = c.id; this.app.commit('Personaje IA'); this.refresh(); this.renderPanels(); return `Personaje «${c.name}» creado`; },
    }), 'block'), el('div', { class: 'btn-row' },
      button('+ Nuevo', () => { const c = createCharacter('Personaje ' + (P.characters.length + 1)); P.characters.push(c); this.selectedId = c.id; this.app.commit('Nuevo personaje'); this.refresh(); this.renderPanels(); }),
      button('Duplicar', () => { const c = clone(this.char); c.id = uid('chr'); c.name += ' (copia)'; P.characters.push(c); this.selectedId = c.id; this.app.commit('Duplicar personaje'); this.refresh(); this.renderPanels(); }),
      button('Borrar', () => {
        if (P.characters.length <= 1) return this.app.toast('Debe quedar al menos un personaje');
        if (!confirm('¿Borrar ' + this.char.name + '?')) return;
        P.characters = P.characters.filter((c) => c.id !== this.selectedId);
        if (P.player.characterId === this.selectedId) P.player.characterId = P.characters[0].id;
        this.selectedId = P.characters[0].id;
        this.app.commit('Borrar personaje'); this.refresh(); this.renderPanels();
      }, 'danger'))));

    const ch = this.char;
    if (!ch) return;
    L.append(section({ title: 'Jugador', collapsible: true, open: true, key: 'char:player' }, help("**Jugador**\nConfiguración del personaje jugador.\n\n**Qué puedes hacer**\n- Elegir qué personaje será el jugador principal.\n- Ajustar opciones relacionadas con el control del jugador.\n\n**Consejo**\nPrueba el personaje jugador en modo juego para verificar escala, animaciones y controles.", "assets/hints/char-player.gif"),
      button(P.player.characterId === ch.id ? '★ Es el personaje del jugador' : 'Usar como jugador', () => { P.player.characterId = ch.id; this.app.commit('Personaje del jugador'); this.renderLeft(); }, P.player.characterId === ch.id ? 'active block' : 'block'),
      row('Vida máx.', num(P.player.maxHealth, (v) => { P.player.maxHealth = Math.max(1, v); this.app.commit('Vida'); }, { step: 10, min: 1 })),
      row('Velocidad andando (m/s)', num(P.player.speed ?? 5, (v) => { P.player.speed = v; this.app.commit('Velocidad'); }, { step: 0.5, min: 0.5 })),
      row('Corriendo (× andar)', num(P.player.runMult ?? 1.7, (v) => { P.player.runMult = Math.max(1, v); this.app.commit('Velocidad corriendo'); }, { step: 0.1, min: 1 })),
      row('Agachado (× andar)', num(P.player.crouchMult ?? 0.45, (v) => { P.player.crouchMult = Math.min(1, Math.max(0.1, v)); this.app.commit('Velocidad agachado'); }, { step: 0.05, min: 0.1 })),
      row('Salto', num(P.player.jump, (v) => { P.player.jump = v; this.app.commit('Salto'); }, { step: 0.5, min: 0 })),
      row('Cámara', select({ third: 'Tercera persona', first: 'Primera persona (FPS)', top: 'Vista cenital (estrategia / top-down)' }, P.player.camera || 'third', (v) => { P.player.camera = v; this.app.commit('Cámara'); })),
      row('', check(!!P.player.autoTurn, (v) => { P.player.autoTurn = v; this.app.commit('Autogiro'); }, 'Autogiro (gira con la cámara)')),
      this.startItemsUI()));

    const B = (P.player.building ??= { enabled: true, requireMaterials: true, cost: 10, harvest: true, startMaterials: { Madera: 40, Piedra: 0, Metal: 0 } });
    const cb = (label) => this.app.commit(label);
    L.append(section({ title: '🔨 Construir en el juego (sandbox)', collapsible: true, open: false, key: 'char:sandbox' }, help("**Construir en el juego (sandbox)**\nOpciones de construcción/sandbox durante el juego.\n\n**Para qué sirve**\n- Permitir construir o colocar elementos en tiempo de juego según configuración.\n\n**Consejo**\nActívalo solo si tu gameplay necesita construcción en partida.", "assets/hints/char-sandbox.gif"),
      row('', check(B.enabled, (v) => { B.enabled = v; cb('Construcción'); }, 'El jugador puede construir (Z X C V)')),
      row('', check(B.harvest, (v) => { B.harvest = v; cb('Recolección'); }, 'El pico recoge materiales')),
      row('', check(B.requireMaterials, (v) => { B.requireMaterials = v; cb('Materiales'); }, 'Construir gasta materiales')),
      row('Coste/pieza', num(B.cost, (v) => { B.cost = Math.max(0, Math.round(v)); cb('Coste'); }, { step: 1, min: 0 })),
      ...['Madera', 'Piedra', 'Metal'].map((m) => row(m + ' inicial', num(B.startMaterials?.[m] || 0, (v) => { (B.startMaterials ??= {})[m] = Math.max(0, Math.round(v)); cb('Material inicial'); }, { step: 10, min: 0 })))));

    L.append(section({ title: 'Vista previa', collapsible: true, open: false, key: 'char:preview' }, help("**Vista previa**\nVista previa del personaje seleccionado.\n\n**Qué puedes hacer**\n- Ver el personaje en 3D.\n- Comprobar proporciones, materiales y animación actual.\n\n**Consejo**\nRota la vista y prueba varias animaciones para detectar problemas de rigging o escala.", "assets/hints/char-preview.gif"),
      row('Objeto en mano', select([['', '— Ninguno —'], ...P.items.map((i) => [i.id, i.name])], this.heldItemId, (v) => { this.heldItemId = v; this.rebuildModel(); }))));
  }

  startItemsUI() {
    const P = this.project;
    const box = el('div', { style: { marginTop: '8px' } }, el('div', { class: 'hint' }, 'Objetos iniciales del jugador:'));
    P.player.startItems.forEach((s, i) => {
      box.append(row(P.items.find((it) => it.id === s.itemId)?.name || '?',
        num(s.qty, (v) => { s.qty = Math.max(1, Math.round(v)); this.app.commit('Cantidad'); }, { step: 1, min: 1 }),
        button('✕', () => { P.player.startItems.splice(i, 1); this.app.commit('Quitar objeto inicial'); this.renderLeft(); }, 'small danger')));
    });
    box.append(select([['', '+ Añadir objeto inicial'], ...P.items.map((i) => [i.id, i.name])], '', (v) => {
      if (!v) return;
      P.player.startItems.push({ itemId: v, qty: 1 });
      this.app.commit('Objeto inicial');
      this.renderLeft();
    }));
    return box;
  }

  renderRight() {
    const R = clear(this.app.right);
    const ch = this.char;
    if (!ch) return;
    R.append(inspectorTabs([
      { id: 'look', icon: '🎨', label: 'Apariencia' },
      { id: 'anim', icon: '🎬', label: 'Animaciones', badge: ch.modelId ? 0 : ch.animations.length },
    ], this.tab, (id) => { this.tab = id; this.updateHelper(); this.renderPanels(); }));
    if (this.tab === 'look') this.renderLook(R, ch); else this.renderAnim(R, ch);
  }

  renderLook(R, ch) {
    const models = (this.project.models || []).filter((m) => m.kind === 'character');
    const typeRow = row('Tipo', select([['', 'Procedural (piezas)'], ...models.map((m) => [m.id, '📦 ' + m.name])], ch.modelId || '', (v) => {
      if (v) ch.modelId = v; else delete ch.modelId;
      this.app.commit('Tipo de personaje'); this.rebuildModel(); this.renderRight();
    }));
    if (ch.modelId) {
      R.append(section('Identidad', help("**Identidad**\nDatos básicos del personaje.\n\n**Qué puedes hacer**\n- Cambiar el nombre del personaje.\n- Identificarlo fácilmente en el proyecto.\n\n**Consejo**\nUsa nombres descriptivos (Jugador, Guardia, Comerciante) para encontrarlos rápido.", "assets/hints/char-identity.gif"), row('Nombre', text(ch.name, (v) => { ch.name = v; this.app.commit('Renombrar personaje'); this.renderLeft(); })), typeRow,
        hint('Usa un modelo 3D importado (altura y agarre en 📦 Modelos).'),
        button('Abrir en 📦 Modelos', async () => { await this.app.switchTab('models'); this.app.editors.models.selectedId = ch.modelId; this.app.editors.models.refresh(); }, 'block')));
      return;
    }
    if (models.length) R.append(section('Modelo', help("**Modelo**\nSección de configuración: Modelo.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/character-modelo.gif"), typeRow));
    const p = ch.params;
    const set = (k) => (v, done = true) => { p[k] = v; this.rebuildModel(); if (done) this.app.commit('Apariencia'); };
    const sl = (label, k, min, max, step = 0.05) => row(label, slider(p[k], set(k), { min, max, step }));
    R.append(
      section('Identidad', help("**Identidad**\nSección de configuración: Identidad.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/character-identidad.gif"), row('Nombre', text(ch.name, (v) => { ch.name = v; this.app.commit('Renombrar personaje'); this.renderLeft(); }))),
      section({ title: 'Cuerpo', collapsible: true, open: true, key: 'char:body' }, help("**Cuerpo**\nAjustes físicos/proporciones del cuerpo del personaje.\n\n**Qué puedes hacer**\n- Modificar parámetros corporales según opciones disponibles.\n- Adaptar la silueta del personaje.\n\n**Consejo**\nMantén proporciones coherentes con el mundo y los objetos interactuables.", "assets/hints/char-body.gif"),
        sl('Altura (m)', 'height', 0.8, 3, 0.05), sl('Anchura', 'bodyWidth', 0.6, 1.8), sl('Cabeza', 'headSize', 0.6, 1.8),
        sl('Brazos', 'armLength', 0.6, 1.5), sl('Piernas', 'legLength', 0.6, 1.5),
        row('Forma cabeza', select({ box: 'Cúbica', sphere: 'Redonda' }, p.headShape, set('headShape'))),
        row('Pelo / casco', select({ none: 'Nada', short: 'Pelo corto', long: 'Pelo largo', helmet: 'Casco', hat: 'Sombrero', horns: 'Cuernos' }, p.hairStyle, set('hairStyle'))),
        row('Accesorio', select({ none: 'Ninguno', cape: 'Capa', backpack: 'Mochila' }, p.accessory, set('accessory')))),
      section({ title: 'Colores', collapsible: true, open: true, key: 'char:colors' }, help("**Colores**\nPersonalización de colores del personaje.\n\n**Qué puedes hacer**\n- Cambiar colores de piel, ropa o partes según el modelo.\n- Diferenciar personajes visualmente.\n\n**Consejo**\nUsa paletas consistentes para que los personajes encajen con el estilo del juego.", "assets/hints/char-colors.gif"),
        ...[['Piel', 'skin'], ['Pelo', 'hair'], ['Camiseta', 'shirt'], ['Pantalón', 'pants'], ['Zapatos', 'shoes'], ['Ojos', 'eyes'], ['Extra', 'extra']]
          .map(([l, k]) => row(l, color(p[k], set(k))))),
      button('Restablecer apariencia', () => { ch.params = { ...DEFAULT_CHAR_PARAMS }; this.app.commit('Restablecer'); this.rebuildModel(); this.renderRight(); }, 'block'));
  }

  renderAnim(R, ch) {
    if (ch.modelId) {
      const m = (this.project.models || []).find((x) => x.id === ch.modelId);
      if (!m) { R.append(section('Animaciones', help("**Animaciones**\nAnimaciones del personaje. Esta sección aparece cuando falta el modelo.\n\n**Qué hacer**\n- Asigna o importa un modelo válido para el personaje.\n- Luego podrás configurar y previsualizar clips de animación.", "assets/hints/char-animations-missing.gif"), hint('El modelo de este personaje ya no existe.'))); return; }
      const data = ModelCache.get(m.id);
      R.append(animationsSection(this.app, m, data, {
        previewKey: this.previewKey,
        preview: (c) => { this.previewKey = c.key; if (this.rig?.mixer) { this.animator.current = null; previewClip(this.rig, c.clip); } this.renderRight(); },
        changed: (label) => { ModelCache.invalidate(m.id); this.app.commit(label); this.rebuildModel(); this.renderRight(); },
        refresh: () => { this.rebuildModel(); this.renderRight(); },
      }));
      return;
    }
    const clip = this.clip;
    const clipSel = select(ch.animations.map((a) => [a.name, a.name]), this.clipName, (v) => { this.clipName = v; this.time = 0; this.renderRight(); });
    R.append(section('Animación', help("**Animación**\nSección de configuración: Animación.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/character-animacion.gif"), row('Clip', clipSel),
      el('div', { class: 'btn-row' },
        button('+ Nueva', () => {
          let n = 'anim', i = 1;
          while (ch.animations.some((a) => a.name === n + i)) i++;
          ch.animations.push({ name: n + i, duration: 1, loop: true, tracks: {} });
          this.clipName = n + i; this.app.commit('Nueva animación'); this.rebuildModel(); this.renderRight();
        }, 'small'),
        button('Duplicar', () => { const c = clone(clip); c.name += '_copia'; ch.animations.push(c); this.clipName = c.name; this.app.commit('Duplicar animación'); this.rebuildModel(); this.renderRight(); }, 'small'),
        button('Borrar', () => { if (!confirm('¿Borrar la animación ' + clip.name + '?')) return; ch.animations = ch.animations.filter((a) => a !== clip); this.clipName = ch.animations[0]?.name; this.app.commit('Borrar animación'); this.rebuildModel(); this.renderRight(); }, 'small danger'),
        button('Restaurar todas', () => { if (!confirm('¿Restaurar las animaciones por defecto?')) return; ch.animations = defaultAnimations(); this.clipName = 'walk'; this.app.commit('Restaurar animaciones'); this.rebuildModel(); this.renderRight(); }, 'small')),
      hint('Nombres que usa el juego: idle, walk, run, jump, attack, use, hit.')));
    if (!clip) return;

    R.append(section({ title: 'Propiedades del clip', collapsible: true, open: false, key: 'char:clipProps' }, help("**Propiedades del clip**\nAjustes del clip de animación seleccionado.\n\n**Qué puedes hacer**\n- Modificar propiedades como velocidad, loop u opciones disponibles.\n- Adaptar el clip al comportamiento deseado en juego.\n\n**Consejo**\nUsa loop en animaciones cíclicas (idle, walk) y sin loop en acciones puntuales (salto, ataque).", "assets/hints/char-clip-props.gif"),
      row('Nombre', text(clip.name, (v) => { if (!v || ch.animations.some((a) => a !== clip && a.name === v)) return; clip.name = v; this.clipName = v; this.app.commit('Renombrar animación'); this.rebuildModel(); this.renderRight(); })),
      row('Duración (s)', num(clip.duration, (v) => { clip.duration = Math.max(0.05, v); this.app.commit('Duración'); this.renderRight(); }, { step: 0.05, min: 0.05 })),
      row('', check(clip.loop !== false, (v) => { clip.loop = v; this.app.commit('Bucle'); }, 'Repetir en bucle'))));

    // Línea de tiempo
    this.tlCursors = [];
    const tl = el('div', { class: 'timeline' });
    for (const part of PART_NAMES) {
      const track = el('div', { class: 'tl-track' });
      for (const key of clip.tracks[part] || []) {
        const sel = part === this.part && Math.abs(key.t - this.time) < 0.011;
        track.append(el('div', {
          class: 'tl-key' + (sel ? ' sel' : ''), style: { left: (key.t / clip.duration) * 100 + '%' }, title: key.t + ' s',
          onclick: (e) => { e.stopPropagation(); this.part = part; this.time = key.t; this.playing = false; this.updateHelper(); this.renderRight(); },
        }));
      }
      const cur = el('div', { class: 'tl-cursor' });
      track.append(cur);
      this.tlCursors.push(cur);
      tl.append(el('div', {
        class: 'tl-row' + (part === this.part ? ' active' : ''),
        onclick: (e) => {
          const r = track.getBoundingClientRect();
          this.part = part;
          if (e.clientX >= r.left) this.time = round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * clip.duration, 2);
          this.playing = false; this.updateHelper(); this.renderRight();
        },
      }, el('span', { class: 'tl-label' }, PART_LABELS[part]), track));
    }
    this.timeLabel = el('span', { class: 'slider-val', style: { width: '100px', whiteSpace: 'nowrap' } });
    R.append(section('Línea de tiempo', help("**Línea de tiempo**\nControl temporal de la animación/pose.\n\n**Qué puedes hacer**\n- Moverte por el tiempo de la animación.\n- Inspeccionar poses en momentos concretos.\n\n**Consejo**\nÚsala para ajustar poses o revisar el momento exacto de un evento de animación.", "assets/hints/char-timeline.gif"),
      el('div', { class: 'btn-row', style: { marginBottom: '8px', alignItems: 'center' } },
        button(this.playing ? '⏸ Pausa' : '▶ Reproducir', () => { this.playing = !this.playing; this.renderRight(); }, 'small'),
        button('⏮', () => { this.time = 0; this.playing = false; this.renderRight(); }, 'small'),
        this.timeLabel),
      tl, hint('Clic en una fila para elegir pieza y tiempo. Clic en un rombo para ir a ese keyframe.')));
    this.updateTimeUI();

    // Pose de la pieza
    const cur = sampleTrack(clip.tracks[this.part], this.time);
    const keys = (clip.tracks[this.part] ??= []);
    const existing = keys.find((k) => Math.abs(k.t - this.time) < 0.011);
    const setAxis = (i) => (v, done) => {
      this.playing = false;
      let k = keys.find((k) => Math.abs(k.t - this.time) < 0.011);
      if (!k) { k = { t: round(this.time, 2), r: [...cur] }; keys.push(k); keys.sort((a, b) => a.t - b.t); }
      k.r[i] = v;
      if (done) { this.app.commit('Keyframe'); this.renderRight(); }
    };
    R.append(section(`Pose: ${PART_LABELS[this.part]} @ ${round(this.time, 2)} s`, help("**Pose**\nEdición de la pose actual del personaje en el tiempo seleccionado.\n\n**Qué puedes hacer**\n- Ajustar partes del cuerpo en la pose actual.\n- Crear o refinar poses específicas.\n\n**Consejo**\nHaz cambios pequeños y revisa la silueta desde varios ángulos.", "assets/hints/char-pose.gif"),
      row('Rot. X', slider(round(cur[0], 1), setAxis(0), { min: -180, max: 180, step: 1 })),
      row('Rot. Y', slider(round(cur[1], 1), setAxis(1), { min: -180, max: 180, step: 1 })),
      row('Rot. Z', slider(round(cur[2], 1), setAxis(2), { min: -180, max: 180, step: 1 })),
      hint(existing ? 'Editando un keyframe existente.' : 'Al mover un control se crea un keyframe en este instante.'),
      el('div', { class: 'btn-row' },
        button('Borrar keyframe', () => { if (!existing) return; keys.splice(keys.indexOf(existing), 1); this.app.commit('Borrar keyframe'); this.renderRight(); }, 'small danger'),
        button('Cerrar bucle', () => {
          for (const part of PART_NAMES) {
            const ks = clip.tracks[part];
            if (!ks?.length) continue;
            const first = ks[0];
            const last = ks.find((k) => Math.abs(k.t - clip.duration) < 0.011);
            if (last) last.r = [...first.r]; else ks.push({ t: clip.duration, r: [...first.r] });
          }
          this.app.commit('Cerrar bucle'); this.renderRight();
        }, 'small', 'Copia la pose inicial al final del clip en todas las piezas'),
        button('Limpiar pieza', () => { clip.tracks[this.part] = []; this.app.commit('Limpiar pista'); this.renderRight(); }, 'small'))));
  }

  updateTimeUI() {
    const clip = this.clip;
    if (!clip || !this.timeLabel) return;
    this.timeLabel.textContent = round(this.time, 2) + ' / ' + clip.duration + ' s';
    const pct = (this.time / clip.duration) * 100 + '%';
    for (const c of this.tlCursors || []) c.style.left = pct;
  }
}
