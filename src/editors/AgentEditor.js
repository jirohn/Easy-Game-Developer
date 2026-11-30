// Pestaña "Agente IA": describe un juego y el agente lo crea completo, paso a paso, con las herramientas del motor
import { GameAgent, GENRES } from '../engine/GameAgent.js';
import { loadAISettings, aiConfigured, AI_PROVIDERS } from '../engine/AIService.js';
import { openAISettings } from '../ui/AIDialog.js';
import { taskBadge } from '../ui/Loading.js';
import { el, section, row, button, select, check, clear, hint, help } from '../ui/ui.js';

const TOOL_LABEL = {
  new_project: '🆕 Proyecto nuevo', build_map: '🗺️ Crear mapa', set_environment: '🌤️ Ambiente', paint_terrain: '🖌️ Pintar terreno', flatten: '▬ Explanar',
  create_character: '🧍 Personaje', create_item: '⚔️ Objeto', create_script: '⚡ Micro-código', read_script: '📖 Leer código', add_entities: '➕ Añadir a la escena',
  remove_entities: '✕ Quitar', update_entity: '✎ Modificar', set_player: '🎮 Jugador', set_ui: '🖼️ Interfaz', set_audio: '🎵 Audio', set_app: '🚀 Icono y título',
  list: '🔎 Consultar', validate: '✔ Comprobar', playtest: '▶ Probar el juego',
};

const fmtTime = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };

function argsLabel(tool, a = {}) {
  if (!a || typeof a !== 'object') return '';
  if (tool === 'create_script' || tool === 'create_item' || tool === 'create_character' || tool === 'new_project' || tool === 'read_script') return a.name || '';
  if (tool === 'build_map') return a.plan?.name || '';
  if (tool === 'add_entities') return (a.entities || []).slice(0, 6).map((e) => e.name || e.type).join(', ') + ((a.entities || []).length > 6 ? '…' : '');
  if (tool === 'remove_entities') return (a.names || []).join(', ') || a.match || a.type || '';
  if (tool === 'update_entity') return a.name || '';
  if (tool === 'set_ui') return (a.screens || []).map((s) => s.name).join(', ');
  if (tool === 'list') return a.what || '';
  if (tool === 'playtest') return (a.seconds || 6) + ' s';
  return '';
}

export class AgentEditor {
  constructor(app) {
    this.app = app;
    this.log = [];          // mensajes del chat: { kind, text, ... }
    this.plan = [];
    this.agent = null;
    this.mode = 'new';
    this.maxSteps = 30;
    this.draft = '';
    this.startedAt = 0;
    this.status = '';
  }

  activate() {
    this.active = true;
    this.app.center.classList.remove('hidden');
    clear(this.app.overlay);
    this.renderPanels();
  }
  deactivate() { this.active = false; this.app.center.classList.add('hidden'); clearInterval(this._timer); }
  refresh() { if (this.active) this.renderPanels(); }
  onKey() {}

  get running() { return !!this.agent?.running; }

  renderPanels() { this.renderLeft(); this.renderCenter(); this.renderRight(); }

  renderLeft() {
    const L = clear(this.app.left);
    const s = loadAISettings();
    L.append(section('🤖 Agente creador de juegos', help("**Agente creador de juegos**\nSección de configuración: Agente creador de juegos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/agent-agente-creador-de-juegos.gif"),
      hint('Describe el juego que quieres. El agente planifica y crea el mapa, los personajes, las armas, los vehículos, los micro-códigos, los menús, el HUD y la música. Después lo prueba y corrige los errores él solo. Puede tardar varios minutos.'),
      el('div', { class: 'agent-model' + (aiConfigured(s) ? '' : ' warn') },
        aiConfigured(s) ? `${AI_PROVIDERS[s.provider]} · ${s.models[s.provider]}` : '⚠ Configura la IA primero',
        button('⚙', () => openAISettings(), 'small', 'Configurar IA')),
      hint('Para juegos completos funcionan mucho mejor los modelos grandes (Claude Opus o Sonnet, GPT-5, Gemini Pro, Kimi o GLM vía OpenCode).')));
    const g = section('Empezar desde un tipo de juego', help("**Empezar desde un tipo de juego**\nSección de configuración: Empezar desde un tipo de juego.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/agent-empezar-desde-un-tipo-de-juego.gif"));
    const grid = el('div', { class: 'genre-grid' });
    for (const gn of GENRES) {
      grid.append(el('button', { class: 'genre-card', title: gn.prompt, onclick: () => { this.draft = gn.prompt; this.mode = 'new'; this.renderPanels(); this.input?.focus(); } }, el('span', {}, gn.icon), gn.name));
    }
    g.append(grid, hint('Toca uno para rellenar la descripción y cámbiala a tu gusto.'));
    L.append(g);
    L.append(section('Opciones', help("**Opciones**\nSección de configuración: Opciones.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/agent-opciones.gif"),
      row('Modo', select({ new: 'Juego nuevo (empieza de cero)', edit: 'Mejorar el proyecto actual' }, this.mode, (v) => { this.mode = v; })),
      row('Pasos máx.', select([[15, '15 (rápido)'], [30, '30 (normal)'], [50, '50 (juego grande)'], [80, '80 (muy grande)']], this.maxSteps, (v) => { this.maxSteps = +v; })),
      hint('Cada paso es una llamada a la IA. Con tu clave de API, más pasos = más coste.')));
  }

  renderCenter() {
    const C = clear(this.app.center);
    const head = el('div', { class: 'code-toolbar' },
      el('strong', {}, '🤖 Agente IA'), el('div', { class: 'spacer' }),
      this.status ? el('span', { class: 'agent-status' + (this.running ? ' busy' : '') }, this.status) : null,
      this.running ? button('■ Parar', () => { this.agent.stop(); this.status = 'Parando al terminar la acción…'; this.renderCenter(); }, 'small danger') : null,
      !this.running && this.before ? button('↶ Deshacer lo del agente', () => this.undoAll(), 'small') : null,
      !this.running && this.log.length ? button('▶ Probar el juego', () => this.app.play(), 'small primary') : null);
    const chat = el('div', { class: 'agent-chat' });
    if (!this.log.length) {
      chat.append(el('div', { class: 'agent-empty' },
        el('div', { style: { fontSize: '40px' } }, '🤖🎮'),
        el('h3', {}, '¿Qué juego quieres crear?'),
        el('p', {}, 'Escribe una descripción tan detallada como quieras: tipo de juego, ambientación, objetivo, enemigos, armas, vehículos, cómo se gana y cómo se pierde… o elige un tipo de juego a la izquierda.'),
        el('p', { class: 'hint' }, 'Ejemplos: «un shooter de zombis en una ciudad de noche con coches y una tienda de armas» · «un obby de lava con 3 niveles y cronómetro» · «un RPG de piratas en San Borondón con misiones y un jefe final»')));
    }
    for (const m of this.log) chat.append(this.renderMsg(m));
    const input = el('textarea', { class: 'agent-input', rows: 3, placeholder: this.log.length ? 'Pide cambios: «añade más enemigos», «haz el mapa más grande», «pon un jefe final con mucha vida»…' : 'Describe tu juego…' });
    input.value = this.draft;
    input.addEventListener('input', () => { this.draft = input.value; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.send(); } });
    this.input = input;
    const send = button(this.running ? 'Trabajando…' : this.log.length ? 'Enviar' : '✨ Crear juego', () => this.send(), 'primary');
    send.disabled = this.running;
    C.append(head, chat, el('div', { class: 'agent-compose' }, input, el('div', { class: 'agent-send' }, send, el('span', { class: 'hint', style: { margin: 0 } }, 'Ctrl+Enter'))));
    requestAnimationFrame(() => { chat.scrollTop = chat.scrollHeight; });
    this.chatEl = chat;
  }

  renderMsg(m) {
    if (m.kind === 'user') return el('div', { class: 'agent-msg user' }, m.text);
    if (m.kind === 'think') return el('div', { class: 'agent-msg think' }, el('b', {}, `Paso ${m.step}`), ' ', m.text);
    if (m.kind === 'action') {
      const st = m.running ? '⏳' : m.ok ? '✓' : '✗';
      const d = el('details', { class: 'agent-act ' + (m.running ? 'run' : m.ok ? 'ok' : 'err') },
        el('summary', {}, el('span', { class: 'st' }, st), ' ', TOOL_LABEL[m.tool] || m.tool, m.label ? el('span', { class: 'lbl' }, ' · ' + m.label) : null),
        m.result ? el('pre', {}, m.result) : null);
      if (!m.ok && !m.running) d.open = false;
      return d;
    }
    if (m.kind === 'done') return el('div', { class: 'agent-msg done' }, el('b', {}, '🎉 ¡Juego listo!'), el('div', {}, m.text));
    if (m.kind === 'error') return el('div', { class: 'agent-msg error' }, '✗ ', m.text);
    return el('div', { class: 'agent-msg info' }, m.text);
  }

  renderRight() {
    const R = clear(this.app.right);
    const prog = section('Progreso', help("**Progreso**\nSección de configuración: Progreso.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/agent-progreso.gif"));
    if (this.running || this.startedAt) {
      prog.append(row('Paso', el('span', {}, `${this.step || 0} / ${this.maxSteps}`)));
      prog.append(row('Tiempo', this.timeEl = el('span', {}, fmtTime((this.endedAt || Date.now()) - this.startedAt))));
      const acts = this.log.filter((m) => m.kind === 'action');
      prog.append(row('Acciones', el('span', {}, `${acts.filter((m) => m.ok).length} ✓ · ${acts.filter((m) => !m.ok && !m.running).length} ✗`)));
    } else prog.append(hint('Aún no ha empezado.'));
    R.append(prog);
    const pl = section('Plan del agente', help("**Plan del agente**\nSección de configuración: Plan del agente.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/agent-plan-del-agente.gif"));
    if (this.plan.length) {
      const ul = el('ul', { class: 'agent-plan' });
      for (const p of this.plan) ul.append(el('li', { class: p.done ? 'done' : '' }, p.done ? '☑ ' : '☐ ', p.text));
      pl.append(ul);
    } else pl.append(hint('El agente escribirá aquí su lista de tareas.'));
    R.append(pl);
    R.append(section('Consejos', help("**Consejos**\nSección de configuración: Consejos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/agent-consejos.gif"),
      hint('Puedes cambiar de pestaña mientras trabaja: verás el mapa y los objetos aparecer.'),
      hint('Al terminar, pruébalo con ▶ y pide cambios en el chat. Todo lo que hace se puede deshacer (Ctrl+Z o «Deshacer lo del agente»).'),
      hint('El multijugador en línea todavía no está disponible para el agente.')));
  }

  push(m) {
    this.log.push(m);
    if (!this.active) return;
    if (this.chatEl) { this.chatEl.querySelector('.agent-empty')?.remove(); this.chatEl.append(this.renderMsg(m)); this.chatEl.scrollTop = this.chatEl.scrollHeight; }
  }

  async send() {
    const text = (this.input?.value || this.draft).trim();
    if (!text || this.running) return;
    if (!aiConfigured()) { openAISettings(); return; }
    this.app.editors.scripts?.flush?.();
    const fresh = !this.agent || (this.mode === 'new' && !this.log.length);
    if (!this.agent || fresh) {
      this.agent = new GameAgent(this.app, { onEvent: (e) => this.onEvent(e), maxSteps: this.maxSteps });
      this.before = JSON.stringify(this.app.project);
    }
    this.agent.maxSteps = (this.agent.history.length ? this.agent.history.length : 0) + this.maxSteps;
    const request = this.mode === 'new' && !this.agent.history.length ? text + '\n\n(Crea un JUEGO NUEVO: empieza con new_project.)' : text + (this.agent.history.length ? '' : '\n\n(Modifica y mejora el proyecto ACTUAL; no uses new_project.)');
    this.draft = '';
    this.push({ kind: 'user', text });
    this.startedAt = this.startedAt || Date.now();
    this.endedAt = 0;
    this.status = 'Pensando…';
    this.renderCenter(); this.renderRight();
    clearInterval(this._timer);
    this._timer = setInterval(() => { if (this.timeEl) this.timeEl.textContent = fmtTime(Date.now() - this.startedAt); }, 1000);
    this.app.toast('El agente está creando tu juego…');
    this._agentBadge = true;
    taskBadge('agent', this.status);
    try { await this.agent.run(request, { fresh: false }); }
    finally { this._agentBadge = false; taskBadge('agent', null); clearInterval(this._timer); }
    this.endedAt = Date.now();
    this.status = '';
    if (this.active) this.renderPanels();
  }

  onEvent(e) {
    // mientras la IA escribe solo cambia el texto de estado (sin repintar el panel)
    if (e.type === 'writing') {
      this.status = `Paso ${e.step}: la IA está escribiendo… ${e.chars.toLocaleString('es-ES')} caracteres`;
      if (this._agentBadge) taskBadge('agent', this.status);
      const st = this.active && this.app.center.querySelector('.agent-status');
      if (st) st.textContent = this.status;
      return;
    }
    switch (e.type) {
      case 'thinking': this.step = e.step; this.status = `Paso ${e.step}: pensando…`; break;
      case 'plan': this.plan = e.plan; break;
      case 'step': if (e.thought) this.push({ kind: 'think', step: e.step, text: e.thought }); this.status = `Paso ${e.step}: trabajando…`; break;
      case 'action': {
        if (e.running) { this._cur = { kind: 'action', tool: e.tool, label: argsLabel(e.tool, e.args), running: true }; this.push(this._cur); this.status = `Paso ${e.step}: ${TOOL_LABEL[e.tool] || e.tool}…`; }
        else if (this._cur) { Object.assign(this._cur, { running: false, ok: e.ok, result: e.result }); this.rerenderLast(); }
        break;
      }
      case 'done': this.push({ kind: 'done', text: e.message }); this.plan = this.plan.map((p) => ({ ...p, done: true })); this.app.toast('¡Juego listo! Pruébalo con ▶'); break;
      case 'error': this.push({ kind: 'error', text: e.message }); break;
      case 'stopped': this.push({ kind: 'info', text: 'Parado. Puedes pedirle que siga escribiendo «continúa».' }); break;
      case 'limit': this.push({ kind: 'info', text: `Se alcanzó el máximo de pasos (${e.max}). Escribe «continúa» para que siga.` }); break;
    }
    if (this._agentBadge) taskBadge('agent', this.status);
    if (this.active) { this.renderRight(); const st = this.app.center.querySelector('.agent-status'); if (st) st.textContent = this.status; else if (e.type === 'thinking') this.renderCenterHeadOnly(); }
  }

  renderCenterHeadOnly() {
    // vuelve a dibujar solo la barra superior (para no perder el texto que se está escribiendo)
    const old = this.app.center.querySelector('.code-toolbar');
    if (!old) return;
    const draft = this.input?.value;
    this.renderCenter();
    if (draft !== undefined && this.input) this.input.value = draft;
  }

  rerenderLast() {
    if (!this.active || !this.chatEl) return;
    const nodes = this.chatEl.querySelectorAll('.agent-act');
    const last = nodes[nodes.length - 1];
    if (last) last.replaceWith(this.renderMsg(this._cur));
    this.chatEl.scrollTop = this.chatEl.scrollHeight;
  }

  undoAll() {
    if (!this.before || !confirm('¿Deshacer todo lo que ha hecho el agente y volver al proyecto de antes?')) return;
    const p = JSON.parse(this.before);
    for (const k of Object.keys(this.app.project)) delete this.app.project[k];
    Object.assign(this.app.project, p);
    this.app.commit('Deshacer agente');
    this.before = null;
    this.agent = null;
    this.log = [];
    this.plan = [];
    this.startedAt = 0;
    this.renderPanels();
    this.app.toast('Proyecto restaurado');
  }
}
