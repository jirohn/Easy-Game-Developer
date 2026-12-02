// Editor de equipo: armas, consumibles y herramientas (modelo por piezas + estadísticas)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { buildItem, newPart, PART_SHAPES, ITEM_CATEGORIES, ITEM_SUBTYPES } from '../engine/ItemBuilder.js';
import { buildRig, createAnimator } from '../engine/Rigs.js';
import { aiGenerateItem } from '../engine/AIGenerators.js';
import { openAIDialog } from '../ui/AIDialog.js';
import { createItem } from '../engine/ProjectData.js';
import { getScriptDefaults } from '../engine/ScriptSystem.js';
import { scriptParamsUI } from '../ui/ScriptParams.js';
import { modelSection } from '../ui/ModelPicker.js';
import { clone, uid, disposeObject } from '../engine/utils.js';
import { el, section, row, button, num, text, textarea, color, check, select, vec3, listItem, clear, hint, help } from '../ui/ui.js';
import { inspectorTabs } from '../ui/InspectorTabs.js';

const CAT_ICON = { weapon: '⚔️', consumable: '🧪', tool: '⛏️' };

const STAT_FIELDS = {
  weapon: { melee: [['damage', 'Daño', 1], ['range', 'Alcance', 0.1], ['cooldown', 'Recarga (s)', 0.05]],
    ranged: [['damage', 'Daño', 1], ['range', 'Alcance', 1], ['speed', 'Velocidad bala', 1], ['cooldown', 'Recarga (s)', 0.05]] },
  consumable: { _: [['heal', 'Cura', 5], ['cooldown', 'Recarga (s)', 0.05]] },
  tool: { pickaxe: [['power', 'Potencia', 1], ['range', 'Alcance', 0.1], ['cooldown', 'Recarga (s)', 0.05]],
    torch: [['lightIntensity', 'Intensidad luz', 1], ['cooldown', 'Recarga (s)', 0.05]],
    _: [['cooldown', 'Recarga (s)', 0.05]] },
};

export class EquipmentEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#262a33');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
    this.camera.position.set(2.0, 1.6, 2.8);
    this.selectedId = null;
    this.partIndex = -1;
    this.rightTab = 'stats';
    this.inHand = false;
    this.spin = true;
    this.lastRev = -1;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(2, 5, 3);
    this.scene.add(sun);
    this.scene.add(new THREE.GridHelper(4, 16, 0x444a57, 0x353a45));
    this.holder = new THREE.Group();
    this.holder.position.y = 0.6;
    this.scene.add(this.holder);
  }

  get project() { return this.app.project; }
  get item() { return this.project.items.find((i) => i.id === this.selectedId); }

  init() {
    this.orbit = new OrbitControls(this.camera, this.app.engine.canvas);
    this.orbit.target.set(0, 0.8, 0);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    let down = null;
    const canvas = this.app.engine.canvas;
    canvas.addEventListener('pointerdown', (e) => { if (this.active) down = { x: e.clientX, y: e.clientY, gizmo: !!this.tc?.axis }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.active || !down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < (e.pointerType === 'touch' ? 12 : 4) && this.model) {
        const ray = new THREE.Raycaster();
        ray.setFromCamera(this.app.engine.pointer(e), this.camera);
        const hit = ray.intersectObject(this.model, true)[0];
        if (this.tc?.dragging || down.gizmo) { down = null; return; }
        this.partIndex = hit ? hit.object.userData.partIndex ?? -1 : -1;
        if (this.partIndex >= 0) this.rightTab = 'model';
        this.updateHelper();
        this.attachGizmo();
        this.renderRight();
      }
      down = null;
    });
    // gizmo para mover / girar / escalar la pieza elegida o el modelo 3D del objeto
    this.gizmoMode = 'translate';
    this.tc = new TransformControls(this.camera, canvas);
    this.tc.setSize(0.8);
    this.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.tc.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value && this.active;
      const o = this.tc.object;
      if (e.value && o) this._g0 = { pos: o.position.clone(), scale: o.scale.clone() };
      if (!e.value) this.finishGizmo();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.active || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      const m = { KeyW: 'translate', KeyE: 'rotate', KeyR: 'scale' }[e.code];
      if (m) { this.setGizmo(m); e.preventDefault(); }
    });
    this.inited = true;
  }

  setGizmo(mode) { this.gizmoMode = mode; this.attachGizmo(); this.renderPanels(); }

  // a qué se engancha el gizmo: la pieza elegida o, si el objeto tiene modelo 3D, el modelo
  attachGizmo() {
    if (!this.tc) return;
    this.tc.detach();
    const it = this.item;
    if (!this.active || !it || !this.model) return;
    let target = null;
    this.gTarget = null;
    if (this.partIndex >= 0 && this.model.children[this.partIndex]?.userData.partIndex === this.partIndex) { target = this.model.children[this.partIndex]; this.gTarget = 'part'; }
    else if (it.model?.modelId) {
      const holder = this.model.children.find((c) => c.name === 'Modelo');
      if (holder) { target = this.gizmoMode === 'rotate' ? holder.children[0] : holder; this.gTarget = 'model'; }
    }
    if (!target) return;
    if (this.spin) { this.spin = false; this.holder.rotation.y = 0; }
    this.tc.setMode(this.gizmoMode);
    this.tc.setSpace(this.gizmoMode === 'scale' ? 'local' : 'local');
    this.tc.attach(target);
  }

  finishGizmo() {
    const o = this.tc.object, it = this.item, g0 = this._g0;
    if (!o || !it || !g0) return;
    const r3 = (v) => Math.round(v * 1000) / 1000, deg = (v) => Math.round((v * 180) / Math.PI * 10) / 10;
    if (this.gTarget === 'part') {
      const p = it.parts[this.partIndex];
      if (!p) return;
      p.pos = o.position.toArray().map(r3);
      p.rot = [o.rotation.x, o.rotation.y, o.rotation.z].map(deg);
      p.size = o.scale.toArray().map((v) => Math.max(0.005, r3(v)));
      this.app.commit({ translate: 'Mover pieza', rotate: 'Girar pieza', scale: 'Escalar pieza' }[this.gizmoMode]);
    } else if (this.gTarget === 'model' && it.model) {
      const ov = it.model;
      if (this.gizmoMode === 'rotate') { ov.rotX = deg(o.rotation.x); ov.rot = deg(o.rotation.y); ov.rotZ = deg(o.rotation.z); }
      else if (this.gizmoMode === 'translate') {
        const d = o.position.clone().sub(g0.pos), off = ov.offset || [0, 0, 0];
        ov.offset = [r3(off[0] + d.x), r3(off[1] + d.y), r3(off[2] + d.z)];
      } else {
        const f = (o.scale.x / g0.scale.x + o.scale.y / g0.scale.y + o.scale.z / g0.scale.z) / 3;
        ov.scale = r3((ov.scale ?? 1) * f);
      }
      this.app.commit({ translate: 'Mover modelo del objeto', rotate: 'Girar modelo del objeto', scale: 'Escalar modelo del objeto' }[this.gizmoMode]);
    }
    this._g0 = null;
    this.rebuildModel();
    this.renderRight();
  }

  activate() {
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.app.engine.setView(this);
    if (!this.item) this.selectedId = this.project.items[0]?.id;
    if (this.lastRev !== this.app.rev) this.refresh();
    this.renderPanels();
  }

  deactivate() { this.active = false; this.orbit.enabled = false; this.tc?.detach(); }

  refresh() {
    this.lastRev = this.app.rev;
    if (!this.item) this.selectedId = this.project.items[0]?.id;
    this.rebuildModel();
  }

  rebuildModel() {
    if (this.model) { this.model.parent?.remove(this.model); disposeObject(this.model); this.model = null; }
    if (this.rig) { this.scene.remove(this.rig.root); disposeObject(this.rig.root); this.rig = null; }
    const item = this.item;
    if (!item) return;
    this.model = buildItem(item);
    if (this.inHand) {
      const ch = this.project.characters.find((c) => c.id === this.project.player.characterId) || this.project.characters[0];
      this.rig = buildRig(ch);
      this.rig.root.position.set(0, 0, 0);
      this.scene.add(this.rig.root);
      this.rig.handR.add(this.model);
      this.animator = createAnimator(this.rig, ch);
      this.animator.play('idle');
      this.orbit.target.set(0, 1, 0);
    } else {
      this.holder.add(this.model);
      this.orbit.target.set(0, 0.8, 0);
    }
    this.updateHelper();
    this.attachGizmo();
  }

  updateHelper() {
    if (this.helper) { this.scene.remove(this.helper); this.helper = null; }
    const m = this.model?.children[this.partIndex];
    if (m) { this.helper = new THREE.BoxHelper(m, 0xffb020); this.scene.add(this.helper); }
  }

  update(dt) {
    this.orbit.update();
    if (this.spin && !this.inHand) this.holder.rotation.y += dt * 0.6;
    this.animator && this.inHand && this.animator.update(dt);
    this.helper?.update();
  }

  // ---------- Paneles ----------
  renderPanels() {
    const o = clear(this.app.overlay);
    o.append(el('div', { class: 'tool-group' },
      button(this.inHand ? '✋ En la mano' : '📦 Objeto suelto', () => { this.inHand = !this.inHand; this.rebuildModel(); this.renderPanels(); }, 'small'),
      button(this.spin ? '⟳ Girando' : '⟳ Quieto', () => { this.spin = !this.spin; this.renderPanels(); }, 'small'),
      this.inHand ? button('▶ Probar ataque', () => this.animator?.playOnce('attack'), 'small') : null),
      el('div', { class: 'tool-group' },
        ...[['translate', '✥ Mover (W)'], ['rotate', '⟲ Girar (E)'], ['scale', '⤢ Escalar (R)']].map(([k, l]) => button(l, () => this.setGizmo(k), this.gizmoMode === k ? 'active small' : 'small'))),
      el('div', { class: 'info' }, 'Vista: arrastra para girar · rueda para acercar · clic derecho para desplazar. Clic en una pieza (o elige el modelo 3D) y usa el gizmo: Mover (W), Girar (E), Escalar (R). Sin pieza elegida, el gizmo mueve el modelo 3D del objeto. El eje +Y apunta hacia delante en la mano.'));
    this.renderLeft();
    this.renderRight();
  }

  renderLeft() {
    const L = clear(this.app.left);
    const P = this.project;
    L.append(section({ title: '✨ IA', collapsible: true, open: true, key: 'eq:ai' }, help("**✨ IA**\nSección de configuración: ✨ IA.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/equipment-ia.gif"), button('✨ Generar objeto con IA', () => openAIDialog({
      title: 'Generar objeto de equipo',
      intro: 'Describe el arma, consumible o herramienta. La IA crea el modelo por piezas y sus estadísticas.',
      placeholder: 'Ej.: un hacha vikinga de doble filo con mango largo de madera',
      examples: ['Espada de fuego con hoja roja brillante', 'Arco élfico (arma a distancia) de madera clara', 'Poción azul de maná que cura 60', 'Linterna de hierro (antorcha) con luz amarilla', 'Martillo de guerra enano'],
      run: async (prompt) => { const it = await aiGenerateItem(P, prompt); this.selectedId = it.id; this.partIndex = -1; this.app.commit('Objeto IA'); this.rebuildModel(); this.renderPanels(); return `«${it.name}» creado con ${it.parts.length} piezas`; },
    }), 'primary block')));
    for (const [cat, label] of Object.entries(ITEM_CATEGORIES)) {
      const items = P.items.filter((i) => i.category === cat);
      const list = el('div', { class: 'list' });
      for (const it of items) {
        list.append(listItem(it.name, { icon: CAT_ICON[cat], active: it.id === this.selectedId, onClick: () => { this.selectedId = it.id; this.partIndex = -1; this.rebuildModel(); this.renderPanels(); } }));
      }
      if (!list.children.length) list.append(el('div', { class: 'hint' }, `Sin ${label.toLowerCase()}s aún.`));
      L.append(section({ title: `${CAT_ICON[cat]} ${label}s`, collapsible: true, open: true, key: 'eq:cat:' + cat, badge: items.length }, help(`**${CAT_ICON[cat]} ${label}s**\nSección de configuración: ${CAT_ICON[cat]} ${label}s.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/equipment-cat-icon-cat-label-s.gif"), list,
        button('+ Nuevo', () => { const it = createItem(cat); P.items.push(it); this.selectedId = it.id; this.partIndex = 0; this.app.commit('Nuevo objeto'); this.rebuildModel(); this.renderPanels(); }, 'small')));
    }
  }

  renderRight() {
    const R = clear(this.app.right);
    const it = this.item;
    if (!it) { R.append(section('Equipo', help("**Equipo**\nSección de configuración: Equipo.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/equipment-equipo.gif"), hint('Crea o selecciona un objeto.'))); return; }
    const P = this.project;
    const commit = (label, rebuild = true) => { this.app.commit(label); if (rebuild) this.rebuildModel(); };

    const tabs = [
      { id: 'stats', icon: CAT_ICON[it.category], label: 'Objeto' },
      { id: 'model', icon: '🧩', label: 'Modelo', badge: it.parts.length },
      { id: 'logic', icon: '⚡', label: 'Uso', badge: it.scriptId ? 1 : 0 },
    ];
    if (!tabs.some((t) => t.id === this.rightTab)) this.rightTab = 'stats';
    R.append(inspectorTabs(tabs, this.rightTab, (id) => { this.rightTab = id; this.renderRight(); }));

    if (this.rightTab === 'stats') {
      const subtypes = ITEM_SUBTYPES[it.category];
      R.append(section(`${CAT_ICON[it.category]} Objeto`, help(`**${CAT_ICON[it.category]} Objeto**\nSección de configuración: ${CAT_ICON[it.category]} Objeto.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/equipment-cat-icon-it-category-objeto.gif"),
        row('Nombre', text(it.name, (v) => { it.name = v; commit('Renombrar objeto', false); this.renderLeft(); })),
        row('Categoría', select(ITEM_CATEGORIES, it.category, (v) => { it.category = v; it.subtype = Object.keys(ITEM_SUBTYPES[v])[0]; commit('Categoría', false); this.renderPanels(); })),
        row('Tipo', select(subtypes, it.subtype, (v) => { it.subtype = v; commit('Tipo', false); this.renderRight(); })),
        row('Descripción', textarea(it.description, (v) => { it.description = v; commit('Descripción', false); }, { rows: 2 })),
        el('div', { class: 'btn-row' },
          button('Duplicar', () => { const c = clone(it); c.id = uid('itm'); c.name += ' (copia)'; P.items.push(c); this.selectedId = c.id; this.app.commit('Duplicar objeto'); this.rebuildModel(); this.renderPanels(); }, 'small'),
          button('Borrar', () => {
            if (!confirm('¿Borrar ' + it.name + '?')) return;
            P.items = P.items.filter((x) => x !== it);
            P.player.startItems = P.player.startItems.filter((s) => s.itemId !== it.id);
            this.selectedId = P.items[0]?.id;
            this.app.commit('Borrar objeto'); this.rebuildModel(); this.renderPanels();
          }, 'small danger'))));

      const fields = STAT_FIELDS[it.category][it.subtype] || STAT_FIELDS[it.category]._ || [];
      const stats = section('Estadísticas', help("**Estadísticas**\nSección de configuración: Estadísticas.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/equipment-estadisticas.gif"), ...fields.map(([k, label, step]) =>
        row(label, num(it.stats[k] ?? 0, (v) => { it.stats[k] = v; commit('Estadística', false); }, { step, min: 0 }))));
      if (it.subtype === 'torch') stats.append(row('Color luz', color(it.stats.lightColor || '#ffb347', (v, d) => { it.stats.lightColor = v; if (d) commit('Luz', false); })));
      if (it.subtype === 'key') stats.append(hint('Las puertas con el micro-código "Puerta" piden una llave por su nombre.'));
      R.append(stats);
      return;
    }

    if (this.rightTab === 'logic') {
      const sc = section('⚡ Micro-código al usar', help("**⚡ Micro-código al usar**\nSección de configuración: ⚡ Micro-código al usar.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/equipment-micro-codigo-al-usar.gif"),
        row('Script', select([['', '— Comportamiento por defecto —'], ...P.scripts.map((s) => [s.id, s.name])], it.scriptId, (v) => { it.scriptId = v; it.scriptParams = {}; commit('Micro-código del objeto', false); this.renderRight(); })),
        hint('Si el micro-código tiene onUse(player, item), sustituye al comportamiento por defecto.'));
      const def = P.scripts.find((s) => s.id === it.scriptId);
      if (def) {
        it.scriptParams ??= {};
        sc.append(...scriptParamsUI(P, def.code, it.scriptParams, (k, v) => { it.scriptParams[k] = v; commit('Variable ' + k, false); }));
        sc.append(button('Editar micro-código', () => this.app.openScript(def.id), 'small'));
      }
      R.append(sc);
      return;
    }

    // Pestaña Modelo: modelo 3D importado + piezas editables
    R.append(modelSection(this.app, {
      own: it.model?.modelId ? it.model : null,
      defFit: 'length',
      set: (ov, label) => { if (ov) it.model = ov; else delete it.model; commit(label || 'Modelo del objeto'); this.renderRight(); },
    }));
    if (it.model?.modelId) R.lastChild.append(hint('Las piezas de abajo marcan el tamaño y el agarre al ajustar el modelo 3D.'));

    const parts = section({ title: `Modelo (${it.parts.length} piezas)`, collapsible: true, open: true, key: 'eq:parts' }, help(`**Modelo (${it.parts.length} piezas)**\nSección de configuración: Modelo (${it.parts.length} piezas).\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/equipment-modelo-it-parts-length-piezas.gif"));
    const plist = el('div', { class: 'list', style: { maxHeight: '160px' } });
    it.parts.forEach((p, i) => plist.append(listItem(`${i + 1}. ${PART_SHAPES[p.shape]}`, {
      icon: el('i', { style: { display: 'inline-block', width: '12px', height: '12px', borderRadius: '3px', background: p.color } }),
      active: i === this.partIndex, onClick: () => { this.partIndex = i; this.updateHelper(); this.attachGizmo(); this.renderRight(); },
    })));
    parts.append(plist, el('div', { class: 'btn-row' },
      ...Object.entries(PART_SHAPES).map(([k, v]) => button('+ ' + v, () => {
        it.parts.push(newPart({ shape: k, size: [0.15, 0.15, 0.15], pos: [0, 0.3, 0], color: '#cccccc' }));
        this.partIndex = it.parts.length - 1; commit('Añadir pieza'); this.renderRight();
      }, 'small'))));
    R.append(parts);

    const p = it.parts[this.partIndex];
    if (p) {
      const upd = (label) => { commit(label); this.renderRight(); };
      R.append(section(`Pieza ${this.partIndex + 1}`, help(`**Pieza ${this.partIndex + 1}**\nSección de configuración: Pieza ${this.partIndex + 1}.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/equipment-pieza-this-partindex-1.gif"),
        row('Forma', select(PART_SHAPES, p.shape, (v) => { p.shape = v; upd('Forma'); })),
        row('Tamaño', vec3(p.size, (v) => { p.size = v.map((n) => Math.max(0.005, n)); upd('Tamaño'); }, { step: 0.02 })),
        row('Posición', vec3(p.pos, (v) => { p.pos = v; upd('Posición'); }, { step: 0.02 })),
        row('Rotación', vec3(p.rot, (v) => { p.rot = v; upd('Rotación'); }, { step: 5 })),
        row('Color', color(p.color, (v, d) => { p.color = v; this.model?.children[this.partIndex]?.material.color.set(v); if (d) upd('Color'); })),
        row('', check(p.metal, (v) => { p.metal = v; upd('Metal'); }, 'Metálico'), check(p.glow, (v) => { p.glow = v; upd('Brillo'); }, 'Brilla')),
        el('div', { class: 'btn-row' },
          button('Duplicar pieza', () => { it.parts.push(clone(p)); this.partIndex = it.parts.length - 1; upd('Duplicar pieza'); }, 'small'),
          button('Borrar pieza', () => { it.parts.splice(this.partIndex, 1); this.partIndex = -1; upd('Borrar pieza'); }, 'small danger'))));
    }
  }
}
