// Editor de Historia: capítulos (niveles), misiones, cinemáticas, gatillos y relaciones.
// Cada elemento se edita como JSON con plantillas, comprobación al momento y botón para probar las cinemáticas.
import { migrateStory, STORY_EVENTS, STORY_ACTIONS, STORY_STEPS } from '../engine/StorySystem.js';
import { uid } from '../engine/utils.js';
import { CinematicEditor } from './CinematicEditor.js';
import { voiceMany } from '../ui/VoiceUI.js';
import { visualForm } from './StoryVisual.js';
import { StoryNodes } from './StoryNodes.js';
import { el, section, row, button, text, check, listItem, clear, hint, select, help } from '../ui/ui.js';

const KINDS = {
  chapters: { name: 'Capítulos / niveles', icon: '📖', one: 'capítulo' },
  quests: { name: 'Misiones', icon: '📜', one: 'misión' },
  cinematics: { name: 'Cinemáticas', icon: '🎬', one: 'cinemática' },
  triggers: { name: 'Gatillos', icon: '⚡', one: 'gatillo' },
};

const TEMPLATES = {
  chapters: () => ({ id: uid('cap'), name: 'Nuevo capítulo', title: 'Capítulo', subtitle: '', onStart: [{ do: 'toast', text: 'Empieza el capítulo' }] }),
  quests: () => ({
    id: uid('mis'), name: 'Nueva misión', description: '', giver: '', autoStart: false, sequential: true,
    objectives: [
      { id: 'o1', type: 'talk', target: 'Nombre del NPC', text: 'Habla con…', mark: true },
      { id: 'o2', type: 'collect', target: 'Objeto', amount: 3, text: 'Consigue 3…' },
    ],
    reward: { counters: { Canicas: 10 }, items: [], relations: {} },
    onStart: [], onComplete: [],
  }),
  cinematics: () => ({
    id: uid('cin'), name: 'Nueva cinemática', skippable: true, letterbox: true, lockPlayer: true, once: true,
    steps: [
      { type: 'fade', to: 1, duration: 0 },
      { type: 'camera', from: { at: 'player', offset: [6, 4, 6] }, look: { at: 'player', offset: [0, 1.5, 0] }, duration: 0 },
      { type: 'fade', to: 0, duration: 1 },
      { type: 'camera', to: { at: 'player', offset: [2, 2, 3] }, look: { at: 'player', offset: [0, 1.6, 0] }, duration: 4, wait: false },
      { type: 'say', speaker: 'Narrador', text: 'Escribe aquí lo que se dice…' },
    ],
    onEnd: [],
  }),
  triggers: () => ({ id: uid('gat'), name: 'Nuevo gatillo', on: 'pickup', filter: { item: 'Objeto' }, conditions: [], once: true, actions: [{ do: 'cinematic', id: '' }] }),
};

export class StoryEditor {
  constructor(app) {
    this.app = app;
    this.kind = 'cinematics';
    this.selectedId = null;
  }

  get project() { return this.app.project; }
  get story() { return (this.project.story = migrateStory(this.project.story)); }
  get list() { return this.story[this.kind]; }
  get item() { return this.list.find((x) => x.id === this.selectedId); }

  // Donde se ve la historia: en el panel 🎬 Historia (abajo, por defecto) o, si ningún panel lo muestra, en el centro
  get docked() { return !!this.app.areas?.shown('timeline'); }
  get host() { return this.docked ? this.app.areas.node('timeline') : this.app.center; }
  _showCenter() { this.app.center.classList.toggle('hidden', this.docked); }

  activate() {
    this.active = true;
    if (!this.item) this.selectedId = this.list[0]?.id || null;
    // al abrir la historia, el panel inferior pasa a 🎬 Historia (al salir vuelve a lo que tenía)
    const A = this.app.areas;
    if (A && !A.where('timeline')) { this._restore = { type: A.areas.bottom.type, open: A.bottomOpen() }; this._docking = true; A.set('bottom', 'timeline'); this._docking = false; }
    else if (A?.where('timeline') === 'bottom' && !A.bottomOpen()) { this._restore = { type: 'timeline', open: false }; A.openBottom(true); }
    this._showCenter();
    this._cineOpenFor = null;
    clear(this.app.overlay);
    if (this.app.engine?.modeBar) this.app.engine.modeBar.style.display = 'none';
    this.renderPanels();
  }

  deactivate() {
    this.cine?.close();
    this._cineOpenFor = null;
    this.active = false; this.flush(); this.app.center.classList.add('hidden');
    const A = this.app.areas, r = this._restore;
    this._restore = null;
    this.app.areas?.node('timeline')?.replaceChildren(this._idleNode());
    if (A && r && A.areas.bottom.type === 'timeline') { if (r.type !== 'timeline') A.set('bottom', r.type); A.openBottom(r.open); }
    const e = this.app.engine; if (e?.modeBar) e.modeBar.style.display = e.view?.renderModes ? '' : 'none';
  }
  refresh() { if (this.active) this.renderPanels(); }
  flush() { clearTimeout(this._timer); if (this._pending) { this._pending = false; this.app.commit('Editar historia'); } }
  open(kind, id) { this.flush(); this.kind = kind; this.selectedId = id; this.renderPanels(); }

  get needsRender() { return !!(this.visualOn && this.cine?.open); }

  // Tres maneras de editar todo: 🧩 visual (fichas; en las cinemáticas, la línea de tiempo), 🔗 nodos y { } código
  get mode() { return this._mode || 'visual'; }
  get visualOn() { return this.mode === 'visual' && this.kind === 'cinematics' && !!this.item; }
  setMode(m) {
    this.flush();
    this._mode = m;
    if (!this.visualOn) { this.cine?.close(); this._cineOpenFor = null; this._showCenter(); if (this.app.engine?.modeBar) this.app.engine.modeBar.style.display = 'none'; }
    this.renderPanels();
  }
  setVisual(on) { this.setMode(on ? 'visual' : 'code'); }

  // pestañas de modo (también las usa la línea de tiempo)
  modeTabs() {
    const b = (m, label, tip) => button(label, () => this.setMode(m), 'small' + (this.mode === m ? ' active' : ''), tip);
    return el('div', { class: 'tool-group sv-modes' },
      b('visual', '🧩 Visual', this.kind === 'cinematics' ? 'Línea de tiempo con cámaras, caminos y personajes' : 'Fichas fáciles con desplegables'),
      b('nodes', '🔗 Nodos', 'Cajas unidas con flechas'),
      b('code', '{ } Código', 'El texto (JSON)'));
  }

  // cambios de las fichas y los nodos: se guardan solos al momento
  ctx() {
    return {
      P: this.project, S: this.story, app: this.app,
      change: () => { this._pending = true; clearTimeout(this._autoT); this._autoT = setTimeout(() => { this.flush(); this.renderLeft(); }, 450); },
      rerender: () => this.renderCenter(),
      renderLeft: () => { clearTimeout(this._leftT); this._leftT = setTimeout(() => this.renderLeft(), 400); },
    };
  }

  renderPanels() {
    this.renderLeft();
    if (this.visualOn) {
      this.cine ??= new CinematicEditor(this.app, this);
      // otra cinemática (o el proyecto ha cambiado: deshacer…): se vuelve a abrir
      if (this._cineOpenFor !== this.item) { this.cine.close(); this.cine.sel = { track: null, clip: null }; this.cine.t = 0; this.cine.start(this.item); this._cineOpenFor = this.item; }
      else this.cine.renderRight();
      return;
    }
    if (this.cine?.open) { this.cine.close(); this._cineOpenFor = null; }
    this._showCenter();
    this.renderCenter(); this.renderRight();
  }

  renderLeft() {
    const L = clear(this.app.left);
    const S = this.story;
    L.append(section('Historia', help("**Historia**\nSección de configuración: Historia.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-historia.gif"),
      row('Activa', check(S.enabled !== false, (v) => { S.enabled = v; this.app.commit('Historia activa'); })),
      row('Empieza en', select([['', '(primer capítulo)'], ...S.chapters.map((c) => [c.id, c.name])], S.startChapter || '', (v) => { S.startChapter = v; this.app.commit('Capítulo inicial'); })),
      row('Ver misiones', check(S.showTracker !== false, (v) => { S.showTracker = v; this.app.commit('Rastreador'); })),
      row('Autoguardar', check(!!S.autosave, (v) => { S.autosave = v; this.app.commit('Autoguardado'); })),
      row('Sigilo / ruido', check(!!S.stealth?.enabled, (v) => { S.stealth.enabled = v; this.app.commit('Sigilo'); })),
      hint('Sigilo: andar, correr, golpear y disparar hacen ruido (api.noise.heard(self) en los micro-códigos de los enemigos).')));
    for (const [k, K] of Object.entries(KINDS)) {
      const list = el('div', { class: 'list', style: { maxHeight: '220px' } });
      for (const it of S[k]) list.append(listItem(it.name || it.id, { icon: K.icon, active: k === this.kind && it.id === this.selectedId, onClick: () => this.open(k, it.id), extra: el('span', { class: 'tag' }, it.id) }));
      L.append(section(`${K.name} (${S[k].length})`, help(`**${K.name} (${S[k].length})**\nSección de configuración: ${K.name} (${S[k].length}).\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/story-k-name-s-k-length.gif"), list, el('div', { class: 'btn-row' },
        button('+ Nuevo', () => { const it = TEMPLATES[k](); S[k].push(it); this.app.commit('Nuevo ' + K.one); this.open(k, it.id); }, 'small primary'))));
    }
  }

  // un panel ha cambiado (p. ej. se ha movido 🎬 Historia): se vuelve a colocar todo
  onAreasChanged() {
    if (!this.active || this._docking) return;
    if (!this.docked) this.app.center.classList.add('hidden');
    if (this.visualOn && this.cine?.open) { this.cine._panel(); return; }
    this._showCenter();
    if (!this.docked) clear(this.app.areas?.node('timeline') || el('div')).append(this._idleNode());
    this.renderCenter();
  }

  _idleNode() {
    return el('div', { class: 'area-empty' }, '🎬 Aquí se ven las cinemáticas (línea de tiempo), misiones, gatillos y capítulos. ',
      button('Abrir la Historia', () => this.app.switchTab('story'), 'small primary'));
  }

  renderCenter() {
    if (this.docked) this.app.center.classList.add('hidden');
    const C = this.host;
    const it = this.item;
    if (!it) { clear(C).append(el('div', { class: 'hint', style: { padding: '20px' } }, 'Elige o crea un elemento de la historia a la izquierda.')); return; }
    if (this.mode === 'code') return this.renderCode(clear(C), it);
    // barra de arriba: modos, probar, duplicar, borrar
    const keepScroll = C.querySelector('.sv-scroll')?.scrollTop || 0;
    clear(C);
    const tools = [this.modeTabs(), el('strong', {}, `${KINDS[this.kind].icon} ${it.name || it.id}`), el('div', { class: 'spacer' }), ...this.itemTools(it)];
    const warn = this.validate(it);
    const status = el('div', { class: 'code-status ' + (warn.length ? 'err' : 'ok') }, warn.length ? '⚠ ' + warn.join(' · ') : '✓ Todo bien');
    if (this.mode === 'nodes') {
      const host = el('div', { class: 'nd-host' });
      C.append(el('div', { class: 'code-toolbar' }, ...tools), host, status);
      this.nodes = new StoryNodes(this.ctx(), this.kind, it, (form) => this.renderNodeForm(form));
      this.nodes.render(host);
      this.renderNodeForm(null);
      return;
    }
    const scroll = el('div', { class: 'sv-scroll' }, visualForm(this.kind, it, this.ctx()));
    C.append(el('div', { class: 'code-toolbar' }, ...tools), scroll, status);
    scroll.scrollTop = keepScroll;
  }

  itemTools(it) {
    const t = [];
    if (this.kind === 'cinematics') t.push(button('▶ Probar', () => { this.flush(); this.app.play({ cinematic: it.id }); }, 'small primary'));
    if (this.kind === 'chapters') t.push(button('▶ Jugar desde aquí', () => { this.flush(); this.app.play({ chapter: it.id }); }, 'small primary'));
    // 🗣 todos los subtítulos de esta cosa (pasos «Alguien habla», diálogos, preguntas…) a voz
    const talks = [];
    const isTalk = (o) => o.do === 'say' || o.do === 'dialog' || o.type === 'say' || o.type === 'choice';
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (isTalk(o)) {
        // un diálogo puede tener varias líneas y cada una ser de un personaje distinto
        if (Array.isArray(o.lines) && o.lines.length) {
          o.lines = o.lines.map((l) => {
            if (typeof l === 'string') return { text: l, speaker: o.speaker || '' };
            if (!l.speaker && o.speaker) return { ...l, speaker: o.speaker };
            return l;
          });
          for (const l of o.lines) if (typeof l.text === 'string' && l.text.trim()) talks.push(l);
        } else if (typeof o.text === 'string' && o.text.trim()) talks.push(o);
      }
      for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v);
    };
    walk(it);
    if (talks.length) t.push(button(`🗣 Voces (${talks.length})`, async (e) => { if (await voiceMany(this.app, talks, { all: !!e?.shiftKey })) this.renderCenter(); }, 'small', 'Convierte a voz los subtítulos que aún no la tienen (Mayús+clic: rehacerlas todas)'));
    t.push(button('Duplicar', () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid(this.kind.slice(0, 3)); c.name = (c.name || '') + ' (copia)'; this.list.push(c); this.app.commit('Duplicar'); this.open(this.kind, c.id); }, 'small'));
    t.push(button('Borrar', () => { if (!confirm('¿Borrar ' + (it.name || it.id) + '?')) return; this.story[this.kind] = this.list.filter((x) => x !== it); this.selectedId = this.list[0]?.id; this.app.commit('Borrar'); this.renderPanels(); }, 'small danger'));
    return t;
  }

  // a la derecha, lo que se edita de la caja elegida en el modo nodos
  renderNodeForm(form) {
    const R = clear(this.app.right);
    if (form) R.append(section('✏️ Caja elegida', help("**✏️ Caja elegida**\nSección de configuración: ✏️ Caja elegida.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-caja-elegida.gif"), form));
    else R.append(section('🔗 Nodos', help("**Nodos**\nSección de configuración: Nodos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-nodos.gif"), hint('Cada caja es una parte de la historia. Las flechas dicen el orden: primero pasa lo de la izquierda.'), hint('Pulsa una caja para cambiarla aquí. El ＋ de una caja añade algo detrás; el ＋ del final de una fila añade al final.')));
  }

  renderCode(C, it) {
    const area = el('textarea', { class: 'code-area', spellcheck: 'false', value: JSON.stringify(it, null, 2) });
    const status = el('div', { class: 'code-status' });
    const apply = () => {
      try {
        const v = JSON.parse(area.value);
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Debe ser un objeto { … }');
        if (!v.id) throw new Error('Falta "id"');
        const warn = this.validate(v);
        const i = this.list.indexOf(it);
        if (v.id !== it.id && this.list.some((x) => x.id === v.id)) throw new Error('Ya existe otro con id ' + v.id);
        this.list[i] = v;
        this.selectedId = v.id;
        status.className = 'code-status ' + (warn.length ? 'err' : 'ok');
        status.textContent = warn.length ? '⚠ ' + warn.join(' · ') : '✓ Correcto';
        this._pending = true;
        return v;
      } catch (e) { status.className = 'code-status err'; status.textContent = '✗ ' + e.message; return null; }
    };
    area.addEventListener('input', () => { clearTimeout(this._timer); this._timer = setTimeout(() => { if (apply()) { this.flush(); this.renderLeft(); } }, 700); });
    area.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); } });
    const tools = [this.modeTabs(), el('strong', {}, `${KINDS[this.kind].icon} ${it.name || it.id}`), el('div', { class: 'spacer' })];
    if (this.kind === 'cinematics') {
      tools.push(button('📷 Plano desde la vista del editor', () => this.addShotFromView(area, apply), 'small', 'Añade un paso de cámara con la posición de la cámara de Mundo/Escena'));
      tools.push(button('▶ Probar', () => { this.flush(); if (apply()) { this.flush(); this.app.play({ cinematic: it.id }); } }, 'small primary'));
    }
    if (this.kind === 'chapters') tools.push(button('▶ Jugar desde aquí', () => { this.flush(); this.app.play({ chapter: it.id }); }, 'small primary'));
    tools.push(button('Duplicar', () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid(this.kind.slice(0, 3)); c.name = (c.name || '') + ' (copia)'; this.list.push(c); this.app.commit('Duplicar'); this.open(this.kind, c.id); }, 'small'));
    tools.push(button('Borrar', () => { if (!confirm('¿Borrar ' + (it.name || it.id) + '?')) return; this.story[this.kind] = this.list.filter((x) => x !== it); this.selectedId = this.list[0]?.id; this.app.commit('Borrar'); this.renderPanels(); }, 'small danger'));
    C.append(el('div', { class: 'code-toolbar' }, ...tools), el('div', { class: 'code-wrap' }, area), status);
    const w = this.validate(it);
    status.className = 'code-status ' + (w.length ? 'err' : 'ok');
    status.textContent = w.length ? '⚠ ' + w.join(' · ') : '✓ Correcto';
  }

  // Avisos: referencias a cosas que no existen
  validate(v) {
    const S = this.story, P = this.project, w = [];
    const ents = new Set(P.entities.map((e) => e.name));
    const ids = (k) => new Set(S[k].map((x) => x.id));
    const acts = (list) => (list || []).forEach((a) => {
      if (!a || typeof a !== 'object') return;
      if (a.do && !STORY_ACTIONS[a.do] && !['toggleFlag', 'dayCycle', 'log', 'nextLevel'].includes(a.do)) w.push('acción desconocida: ' + a.do);
      if (a.do === 'cinematic' && a.id && !ids('cinematics').has(a.id)) w.push('no existe la cinemática ' + a.id);
      if (['startQuest', 'completeQuest', 'failQuest'].includes(a.do) && !ids('quests').has(a.id)) w.push('no existe la misión ' + a.id);
      if (a.do === 'chapter' && !ids('chapters').has(a.id)) w.push('no existe el capítulo ' + a.id);
      if (a.do === 'runScript' && !P.scripts.some((s) => s.name === a.script || s.id === a.script)) w.push('no existe el micro-código ' + a.script);
      acts(a.then); acts(a.else); (a.options || []).forEach((o) => acts(Array.isArray(o) ? o : o.actions));
    });
    if (this.kind === 'cinematics') {
      (v.steps || []).forEach((s, i) => {
        if (!STORY_STEPS[s.type]) w.push(`paso ${i + 1}: tipo desconocido "${s.type}"`);
        for (const k of ['from', 'to', 'look', 'lookFrom', 'moveTo', 'around']) {
          const p = s[k], name = typeof p === 'string' ? p : p && !Array.isArray(p) ? p.at : null;
          if (name && name !== 'player' && !ents.has(name)) w.push(`paso ${i + 1}: no hay ningún objeto «${name}»`);
        }
        if (s.type === 'actor' && s.target !== 'player' && !ents.has(s.target)) w.push(`paso ${i + 1}: no hay actor «${s.target}»`);
        if (s.type === 'action') acts(s.actions);
        (s.options || []).forEach((o) => acts(o.actions));
      });
      acts(v.onEnd);
    }
    if (this.kind === 'triggers') { if (!v.on) w.push('falta "on" (evento)'); else if (!STORY_EVENTS[v.on]) w.push(`evento propio "${v.on}" (se lanza con api.story.emit)`); acts(v.actions); }
    if (this.kind === 'quests') { acts(v.onStart); acts(v.onComplete); (v.objectives || []).forEach((o) => acts(o.onComplete)); }
    if (this.kind === 'chapters') acts(v.onStart);
    return [...new Set(w)].slice(0, 6);
  }

  addShotFromView(area, apply) {
    const cam = this.app.engine?.view?.camera;
    if (!cam) { alert('Abre antes la pestaña Mundo o Escena y coloca la cámara donde quieras el plano.'); return; }
    const v = apply(); if (!v) return;
    const dir = cam.getWorldDirection(cam.position.clone().set(0, 0, 0));
    const r = (n) => Math.round(n * 100) / 100;
    const look = cam.position.clone().addScaledVector(dir, 12);
    v.steps.push({ type: 'camera', to: [r(cam.position.x), r(cam.position.y), r(cam.position.z)], look: [r(look.x), r(look.y), r(look.z)], duration: 3 });
    area.value = JSON.stringify(v, null, 2);
    apply(); this.flush();
  }

  renderRight() {
    if (this.mode === 'nodes' && this.item) return;
    if (this.mode === 'visual' && this.item) {
      const R = clear(this.app.right);
      const tips = {
        triggers: 'Un gatillo es: CUANDO pasa algo → SI se cumple (opcional) → ENTONCES pasan cosas. Ejemplo: Cuando recoges «Llave» → Entonces abre la puerta y sale un aviso.',
        chapters: 'Un capítulo es un nivel del juego. Cuando empieza pasan las cosas de «Al empezar». Pasa al siguiente con la acción «Siguiente capítulo».',
        quests: 'Una misión tiene objetivos (hablar con alguien, recoger cosas, llegar a un sitio…). Al cumplirlos todos se completa y da el premio.',
        cinematics: '',
      };
      R.append(section('💡 Cómo funciona', help("**Cómo funciona**\nSección de configuración: Cómo funciona.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-como-funciona.gif"), hint(tips[this.kind] || ''), hint('Todo se guarda solo. Puedes cambiar a 🔗 Nodos o { } Código cuando quieras: es lo mismo visto de otra forma.')));
      return;
    }
    const R = clear(this.app.right);
    const list = (o) => Object.entries(o).map(([k, v]) => `<code>${k}</code> ${v.replace(/</g, '&lt;')}`).join('<br>');
    const apiHelp = {
      cinematics: `<h4>Pasos de una cinemática</h4>${list(STORY_STEPS)}<br><b>wait: false</b> = no espera (cámara mientras se habla).<br>Opciones: <code>skippable</code> (Intro salta), <code>letterbox</code>, <code>lockPlayer</code>, <code>once</code>, <code>onEnd: [acciones]</code>.`,
      quests: `<h4>Objetivos</h4><code>talk</code> hablar (E) con <i>target</i> · <code>collect</code> recoger · <code>item</code> tener en el inventario · <code>counter</code> contador ≥ amount · <code>reach</code> entrar en zona · <code>kill</code> derrotar (admite "Pirado*") · <code>mark</code> marcar con prismáticos · <code>craft</code> fabricar · <code>repair</code> reparar · <code>flag</code> marca activa · <code>event</code> evento propio · <code>condition</code> con <i>cond</i>.<br><code>mark: true</code> pone un rombo en pantalla sobre el objetivo. <code>sequential</code>: de uno en uno. <code>requires: [ids]</code>, <code>autoStart</code>, <code>chapter</code>, <code>repeatable</code>.<br>Recompensa: <code>{ counters: { Canicas: 20 }, items: [{ item, qty }], relations: { NPC: 10 }, flags: {} }</code>`,
      triggers: `<h4>Eventos (on)</h4>${list(STORY_EVENTS)}<br><code>filter</code>: datos que deben coincidir, p. ej. <code>{ "item": "Llave*" }</code>. <code>once</code> (por defecto true), <code>cooldown</code> s, <code>every</code> s con on: "timer".`,
      chapters: `<h4>Capítulos = niveles</h4><code>id, name, title, subtitle, spawn: [x,y,z] | "Nombre", onStart: [acciones]</code>. <code>nextChapter</code> pasa al siguiente (en orden).`,
    }[this.kind];
    R.append(section('Ayuda', help("**Ayuda**\nSección de configuración: Ayuda.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-ayuda.gif"), el('div', { class: 'api-doc', html: apiHelp })));
    R.append(section('Acciones (gatillos, misiones, capítulos, opciones de diálogo)', help("**Acciones (gatillos, misiones, capítulos, opciones de diálogo)**\nSección de configuración: Acciones (gatillos, misiones, capítulos, opciones de diálogo).\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-acciones-gatillos-misiones-capitulos-opc.gif"), el('div', { class: 'api-doc', html: list(STORY_ACTIONS) + '<br>Cualquier acción admite <code>delay</code> (s) e <code>if: [condiciones]</code>.' })));
    R.append(section('Condiciones', help("**Condiciones**\nSección de configuración: Condiciones.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-condiciones.gif"), el('div', { class: 'api-doc', html: '<code>{ flag, is }</code> <code>{ notFlag }</code> <code>{ counter, gte|lte|eq }</code> <code>{ quest, state: active|done|failed }</code> <code>{ chapter }</code> <code>{ relation: "NPC", with?, gte }</code> <code>{ item, qty }</code> <code>{ night: true }</code> <code>{ hourBetween: [20, 6] }</code> <code>{ random: 0.3 }</code> <code>{ data: { … } }</code> <code>{ code: "return api.vars.x > 2" }</code> <code>{ all|any: [...] }</code> <code>{ not: {…} }</code>' })));
    R.append(section('Desde los micro-códigos', help("**Desde los micro-códigos**\nSección de configuración: Desde los micro-códigos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/story-desde-los-micro-codigos.gif"), el('div', { class: 'api-doc', html: '<code>api.story.emit("evento", datos)</code> lanza tus propios gatillos · <code>api.story.cinematic("id")</code> (Promise) · <code>await api.story.dialog({ speaker, text, options: [{ text }] })</code> → índice · <code>api.story.startQuest(id)</code> <code>completeQuest</code> <code>progress(q, o, n)</code> <code>isActive</code> <code>isDone</code> · <code>api.story.flag(n)</code> <code>setFlag(n, v)</code> · <code>api.story.relation("Lola")</code> <code>addRelation("Lola", 5)</code> <code>addRelation("Lola", "Paco", -10)</code> · <code>nextChapter()</code> · <code>mark(objeto, "texto")</code> <code>unmark</code> · <code>save()</code> <code>load()</code> · <code>api.noise.emit(pos, radio)</code> <code>api.noise.heard(self)</code> · <code>api.near(pos, radio, { type, name, alive })</code> <code>api.nearest(…)</code> · Eventos: <code>onStory(self, evento, datos)</code>, <code>onTrigger(self, datos)</code> (acción runScript).' })));
  }

  onKey(e) { if (this.visualOn && this.cine?.open) this.cine.onKey(e); }
}
