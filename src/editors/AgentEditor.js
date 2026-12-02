// Pestaña "Agente IA": describe un juego y el agente lo crea completo, paso a paso, con las herramientas del motor.
// Cada proyecto guarda varios chats (pestañas); al cerrar una pestaña el chat queda en el historial.
import { GameAgent, GENRES } from '../engine/GameAgent.js';
import { loadAISettings, aiConfigured, AI_PROVIDERS } from '../engine/AIService.js';
import { openAISettings } from '../ui/AIDialog.js';
import { taskBadge } from '../ui/Loading.js';
import { el, section, row, button, select, check, clear, hint, help } from '../ui/ui.js';
import { uid } from '../engine/utils.js';

const TOOL_LABEL = {
  new_project: '🆕 Proyecto nuevo', build_map: '🗺️ Crear mapa', set_environment: '🌤️ Ambiente', paint_terrain: '🖌️ Pintar terreno', flatten: '▬ Explanar',
  create_character: '🧍 Personaje', create_item: '⚔️ Objeto', create_script: '⚡ Micro-código', read_script: '📖 Leer código', add_entities: '➕ Añadir a la escena',
  remove_entities: '✕ Quitar', update_entity: '✎ Modificar', set_player: '🎮 Jugador', set_ui: '🖼️ Interfaz', set_audio: '🎵 Audio', set_story: '📖 Historia', create_model: '🧱 Crear modelo', place_model: '📌 Colocar modelo', update_model: '✏️ Modificar modelo', delete_model: '🗑️ Borrar modelo', search_textures: '🎨 Texturas', set_app: '🚀 Icono y título',
  list: '🔎 Consultar', inspect: '🔬 Inspeccionar', validate: '✔ Comprobar', playtest: '▶ Probar el juego',
};

const fmtTime = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };
const CHAT_DEFAULT_TITLE = 'Chat nuevo';

function chatTitleFrom(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t ? (t.length > 42 ? t.slice(0, 42) + '…' : t) : CHAT_DEFAULT_TITLE;
}

function newChatObj(mode = 'new') {
  const t = Date.now();
  return { id: uid('chat'), title: '', createdAt: t, updatedAt: t, log: [], plan: [], hist: [], req: '', startedAt: 0, endedAt: 0, mode, closed: false };
}

// Solo se guarda lo que se pinta: fuera las instantáneas de «retroceder» y las
// referencias al agente (no se pueden serializar y harían crecer el proyecto).
function cleanLogEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const o = { kind: e.kind };
  if (e.text != null) o.text = String(e.text);
  if (e.step != null) o.step = e.step;
  if (e.tool != null) o.tool = String(e.tool);
  if (e.label != null) o.label = String(e.label);
  if (e.ok != null) o.ok = !!e.ok;
  if (e.result != null) { const r = String(e.result); o.result = r.length > 8000 ? r.slice(0, 8000) + '…' : r; }
  return o;
}

function hydrateChat(c) {
  const t = Date.now();
  const log = Array.isArray(c.log) ? c.log.map(cleanLogEntry).filter(Boolean) : [];
  return {
    id: c.id || uid('chat'),
    title: typeof c.title === 'string' ? c.title : '',
    createdAt: Number(c.createdAt) || t,
    updatedAt: Number(c.updatedAt) || Number(c.createdAt) || t,
    log,
    plan: Array.isArray(c.plan) ? c.plan.map((p) => ({ text: String(p?.text ?? p ?? ''), done: !!p?.done })) : [],
    hist: Array.isArray(c.hist) ? c.hist : [],
    req: typeof c.req === 'string' ? c.req : '',
    startedAt: Number(c.startedAt) || 0,
    endedAt: Number(c.endedAt) || 0,
    mode: c.mode === 'edit' ? 'edit' : 'new',
    closed: !!c.closed,
  };
}

function serializeChat(c) {
  return {
    id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt,
    log: c.log.map(cleanLogEntry).filter(Boolean),
    plan: c.plan.map((p) => ({ text: String(p?.text ?? ''), done: !!p?.done })),
    hist: c.hist || [], req: c.req || '',
    startedAt: c.startedAt, endedAt: c.endedAt, mode: c.mode, closed: !!c.closed,
  };
}

function argsLabel(tool, a = {}) {
  if (!a || typeof a !== 'object') return '';
  if (tool === 'create_script' || tool === 'create_item' || tool === 'create_character' || tool === 'new_project' || tool === 'read_script') return a.name || '';
  if (tool === 'build_map') return a.plan?.name || '';
  if (tool === 'add_entities') return (a.entities || []).slice(0, 6).map((e) => e.name || e.type).join(', ') + ((a.entities || []).length > 6 ? '…' : '');
  if (tool === 'remove_entities') return (a.names || []).join(', ') || a.match || a.type || '';
  if (tool === 'update_entity') return a.name || '';
  if (tool === 'set_ui') return (a.screens || []).map((s) => s.name).join(', ');
  if (tool === 'list') return a.what || '';
  if (tool === 'inspect') return [a.what, a.name].filter(Boolean).join(': ');
  if (tool === 'set_story') return ['chapters', 'quests', 'cinematics', 'triggers'].filter((k) => Array.isArray(a[k])).map((k) => `${k}:${a[k].length}`).join(', ');
  if (tool === 'create_model') return `${a.name} (${(a.parts || []).length} piezas)` + (a.place || a.x !== undefined || a.z !== undefined ? ' · colocar' : '');
  if (tool === 'place_model') return `${a.model || a.name} · ${a.count ? a.count + '×' : ''} ${a.positions ? a.positions.length + ' pos' : (a.line ? 'línea' : '')}`;
  if (tool === 'update_model') return a.model || a.name || '';
  if (tool === 'delete_model') return a.model || a.name || '';
  if (tool === 'search_textures') return a.query || '';
  if (tool === 'playtest') return (a.seconds || 6) + ' s';
  return '';
}

export class AgentEditor {
  constructor(app) {
    this.app = app;
    this.chats = [];          // chats del proyecto: [{ id, title, log, plan, hist, req, mode, closed… }]
    this.activeChatId = null;
    this.agent = null;
    this._agentChatId = null; // chat al que pertenece el agente actual
    this.maxSteps = 30;
    this.draft = '';
    this.status = '';
    this._projectRef = null;
    this._saveT = 0;
    this._restoring = false;
    this._syncProject(true);
  }

  activate() {
    this.active = true;
    this._syncProject();
    this._ensureChat();
    this.app.center.classList.remove('hidden');
    clear(this.app.overlay);
    this.renderPanels();
  }
  deactivate() {
    this.active = false;
    this._saveAgentState();
    this.persistAndSave();
    this.app.center.classList.add('hidden');
    clearInterval(this._timer);
  }
  refresh() {
    if (!this.active) return;
    this._syncProject();
    this._ensureChat();
    this.renderPanels();
  }
  onKey() {}

  get running() { return !!this.agent?.running; }
  get chat() { return this.chats.find((c) => c.id === this.activeChatId) || null; }

  // El chat activo manda: así el resto del editor sigue usando this.log, this.plan…
  get log() { return this.chat ? this.chat.log : (this._emptyLog ||= []); }
  set log(v) { if (this.chat) this.chat.log = v; }
  get plan() { return this.chat ? this.chat.plan : (this._emptyPlan ||= []); }
  set plan(v) { if (this.chat) this.chat.plan = v; }
  get startedAt() { return this.chat ? this.chat.startedAt : 0; }
  set startedAt(v) { if (this.chat) this.chat.startedAt = v; }
  get endedAt() { return this.chat ? this.chat.endedAt : 0; }
  set endedAt(v) { if (this.chat) this.chat.endedAt = v; }
  get mode() { return this.chat ? this.chat.mode : (this._mode || 'new'); }
  set mode(v) { if (this.chat) this.chat.mode = v; else this._mode = v; }

  // ---------- chats / persistencia ----------
  _syncProject(force = false) {
    if (!force && this._projectRef === this.app.project) return;
    if (this._restoring) { this._projectRef = this.app.project; return; }
    this._saveAgentState();
    this._projectRef = this.app.project;
    const p = this.app.project;
    this.chats = Array.isArray(p.agentChats) ? p.agentChats.map(hydrateChat) : [];
    this.activeChatId = p.agentChatActive && this.chats.some((c) => c.id === p.agentChatActive && !c.closed)
      ? p.agentChatActive
      : (this.chats.find((c) => !c.closed)?.id || this.chats[0]?.id || null);
    this.agent = null;
    this._agentChatId = null;
    this.before = null;
    if (!this.chat) {
      const c = newChatObj();
      this.chats.push(c);
      this.activeChatId = c.id;
    }
  }

  _ensureChat() {
    if (!this.chat) {
      const c = newChatObj();
      this.chats.push(c);
      this.activeChatId = c.id;
    }
    return this.chat;
  }

  // guarda el historial del agente en su chat (para no perderlo al cambiar de pestaña)
  _saveAgentState() {
    if (!this.agent) return;
    const c = this.chats.find((x) => x.id === this._agentChatId);
    if (!c) return;
    c.hist = this.agent.history || [];
    c.req = this.agent.request || '';
    c.updatedAt = Date.now();
  }

  // escribe los chats dentro del proyecto (se guardan con el autoguardado y el .egdg)
  persist() {
    const p = this.app.project;
    if (!p) return;
    this._saveAgentState();
    p.agentChats = this.chats.map(serializeChat);
    p.agentChatActive = this.activeChatId || '';
  }

  // persiste y refresca la instantánea que usa el autoguardado (sin crear «deshacer»)
  persistAndSave() {
    this.persist();
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      if (this.running) return;
      this.app.snapshot = JSON.stringify(this.app.project);
      this.app.autosave();
    }, 350);
  }

  newChat() {
    if (this.running) return this.app.toast('Espera a que el agente termine');
    this._saveAgentState();
    const c = newChatObj(this.mode || 'new');
    this.chats.push(c);
    this.activeChatId = c.id;
    this.draft = '';
    this.agent = null;
    this._agentChatId = null;
    this.before = null;
    this.persistAndSave();
    this._closeHistory();
    this.renderPanels();
    this.input?.focus();
  }

  openChat(id) {
    if (this.running) return this.app.toast('Espera a que el agente termine');
    const c = this.chats.find((x) => x.id === id);
    if (!c) return;
    if (c.id === this.activeChatId && !c.closed) { this._closeHistory(); return; }
    this._saveAgentState();
    this.activeChatId = c.id;
    c.closed = false;
    this.draft = '';
    this.agent = null;
    this._agentChatId = null;
    this.before = null;
    this.persistAndSave();
    this._closeHistory();
    this.renderPanels();
  }

  closeChat(id) {
    const c = this.chats.find((x) => x.id === id);
    if (!c) return;
    if (this.running && id === this.activeChatId) return this.app.toast('Espera a que el agente termine');
    if (c.id === this.activeChatId) this._saveAgentState();
    c.closed = true;
    c.updatedAt = Date.now();
    if (c.id === this.activeChatId) {
      const next = this.chats.find((x) => !x.closed && x.id !== id);
      if (next) this.activeChatId = next.id;
      else { const nc = newChatObj(); this.chats.push(nc); this.activeChatId = nc.id; }
      this.agent = null;
      this._agentChatId = null;
      this.before = null;
      this.draft = '';
    }
    this.persistAndSave();
    this.renderPanels();
  }

  deleteChat(id) {
    if (this.running && id === this.activeChatId) return this.app.toast('Espera a que el agente termine');
    const i = this.chats.findIndex((x) => x.id === id);
    if (i < 0) return;
    const wasActive = id === this.activeChatId;
    this.chats.splice(i, 1);
    if (wasActive) {
      const next = this.chats.find((x) => !x.closed) || this.chats[0];
      if (next) { next.closed = false; this.activeChatId = next.id; }
      else { const nc = newChatObj(); this.chats.push(nc); this.activeChatId = nc.id; }
      this.agent = null;
      this._agentChatId = null;
      this.before = null;
      this.draft = '';
    }
    this.persistAndSave();
    this.renderPanels();
  }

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
      row('Modo', select({ new: 'Juego nuevo (empieza de cero)', edit: 'Mejorar el proyecto actual' }, this.mode, (v) => { this.mode = v; this.persistAndSave(); })),
      row('Pasos máx.', select([[15, '15 (rápido)'], [30, '30 (normal)'], [50, '50 (juego grande)'], [80, '80 (muy grande)']], this.maxSteps, (v) => { this.maxSteps = +v; })),
      hint('Cada paso es una llamada a la IA. Con tu clave de API, más pasos = más coste.')));
  }

  // pestañas de chats abiertos + hamburguesa con el historial
  renderTabs() {
    const bar = el('div', { class: 'agent-tabs' });
    bar.append(button('☰', (e) => { e.stopPropagation(); this.toggleHistory(); }, 'icon agent-hamburger', 'Historial de chats de este proyecto'));
    const list = el('div', { class: 'agent-tab-list' });
    for (const c of this.chats.filter((x) => !x.closed)) {
      const active = c.id === this.activeChatId;
      list.append(el('div', {
        class: 'agent-tab' + (active ? ' active' : ''),
        title: c.title || CHAT_DEFAULT_TITLE,
        onclick: () => this.openChat(c.id),
      },
        el('span', { class: 'agent-tab-title' }, c.title || CHAT_DEFAULT_TITLE),
        el('button', { class: 'agent-tab-x', title: 'Cerrar pestaña (queda en el historial)', onclick: (e) => { e.stopPropagation(); this.closeChat(c.id); } }, '×')));
    }
    list.append(button('＋', () => this.newChat(), 'icon agent-newtab', 'Nuevo chat'));
    bar.append(list);
    this._historyEl = el('div', { class: 'agent-history hidden' });
    bar.append(this._historyEl);
    return bar;
  }

  toggleHistory() {
    const m = this._historyEl;
    if (!m) return;
    if (m.classList.contains('hidden')) {
      this._fillHistory(m);
      m.classList.remove('hidden');
      this._closeHistoryOnOutside();
    } else {
      this._closeHistory();
    }
  }

  _fillHistory(menu) {
    clear(menu);
    menu.append(el('div', { class: 'agent-history-head' }, '💬 Chats de este proyecto'));
    const sorted = [...this.chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!sorted.length) menu.append(hint('Aún no hay chats.'));
    for (const c of sorted) {
      const reqs = c.log.filter((m) => m.kind === 'user').length;
      menu.append(el('div', { class: 'agent-history-item' + (c.id === this.activeChatId ? ' active' : '') },
        el('div', { class: 'agent-history-main', onclick: () => this.openChat(c.id) },
          el('span', { class: 'agent-history-title' }, c.title || CHAT_DEFAULT_TITLE),
          el('span', { class: 'agent-history-meta' }, `${c.closed ? 'cerrado' : '● abierto'} · ${reqs} peticion${reqs === 1 ? '' : 'es'}`)),
        el('button', { class: 'agent-history-del', title: 'Borrar chat', onclick: (e) => { e.stopPropagation(); if (confirm('¿Borrar este chat? No se puede deshacer.')) this.deleteChat(c.id); } }, '🗑')));
    }
    menu.append(el('div', { class: 'agent-history-foot' }, button('＋ Nuevo chat', () => this.newChat(), 'small primary')));
  }

  _closeHistoryOnOutside() {
    this._removeOutside();
    setTimeout(() => {
      this._outside = (ev) => {
        const m = this._historyEl;
        const inside = m && (m.contains(ev.target) || (ev.target instanceof Element && ev.target.closest('.agent-hamburger')));
        if (!inside) this._closeHistory();
      };
      document.addEventListener('click', this._outside);
    }, 0);
  }
  _removeOutside() { if (this._outside) { document.removeEventListener('click', this._outside); this._outside = null; } }
  _closeHistory() { this._historyEl?.classList.add('hidden'); this._removeOutside(); }

  renderCenter() {
    this._removeOutside();
    const C = clear(this.app.center);
    this._ensureChat();
    C.append(this.renderTabs());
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
    if (m.kind === 'user') {
      const bar = el('div', { class: 'agent-msg-actions' },
        button('✏️', () => this.editMsg(m), 'icon', 'Editar el texto'),
        button('↩️', () => this.revertTo(m), 'icon', 'Retroceder: deshacer lo que hizo esta petición'),
        button('📋', () => this.copyMsg(m), 'icon', 'Copiar el texto'),
        button('🔁', () => this.resendMsg(m), 'icon', 'Volver a enviar'));
      return el('div', { class: 'agent-msg user' }, el('div', { class: 'agent-msg-text' }, m.text), bar);
    }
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
      hint('Cada proyecto recuerda sus chats. Usa ＋ para abrir otro chat y ☰ para ver el historial de chats cerrados.'),
      hint('El agente conoce todo el proyecto abierto (entidades, micro-códigos, objetos, personajes, interfaz, historia, audio, modelos y mundo) y puede inspeccionar cualquier detalle antes de modificarlo.'),
      hint('Puede crear modelos reutilizables uniendo piezas (create_model) y clonarlos donde quieras (place_model): ideal para lámparas, sillas, muebles o iluminación en pasillos.'),
      hint('Puedes cambiar de pestaña mientras trabaja: verás el mapa y los objetos aparecer.'),
      hint('Al terminar, pruébalo con ▶ y pide cambios en el chat. Todo lo que hace se puede deshacer (Ctrl+Z o «Deshacer lo del agente»).'),
      hint('El multijugador en línea todavía no está disponible para el agente.')));
  }

  push(m) {
    const c = this._ensureChat();
    c.log.push(m);
    if (m.kind === 'user' && !c.title) c.title = chatTitleFrom(m.text);
    c.updatedAt = Date.now();
    if (!this.active) return;
    if (this.chatEl) { this.chatEl.querySelector('.agent-empty')?.remove(); this.chatEl.append(this.renderMsg(m)); this.chatEl.scrollTop = this.chatEl.scrollHeight; }
  }

  async send() {
    const text = (this.input?.value || this.draft).trim();
    if (!text || this.running) return;
    if (!aiConfigured()) { openAISettings(); return; }
    this.app.editors.scripts?.flush?.();
    const chat = this._ensureChat();
    this.persist();   // el chat ya forma parte del proyecto (para instantáneas y guardado)
    let freshAgent = false;
    if (!this.agent || this._agentChatId !== chat.id) {
      this.agent = new GameAgent(this.app, { onEvent: (e) => this.onEvent(e), maxSteps: this.maxSteps });
      this._agentChatId = chat.id;
      freshAgent = true;
    }
    // el agente recuerda la conversación de ESTE chat
    this.agent.history = Array.isArray(chat.hist) ? chat.hist.slice() : [];
    this.agent.request = chat.req || '';
    this.agent.maxSteps = this.agent.history.length + this.maxSteps;
    const request = this.mode === 'new' && !this.agent.history.length ? text + '\n\n(Crea un JUEGO NUEVO: empieza con new_project.)' : text + (this.agent.history.length ? '' : '\n\n(Modifica y mejora el proyecto ACTUAL; no uses new_project.)');
    this.draft = '';
    // instantánea ANTES de la petición, con los chats ya guardados (para poder retroceder)
    this.persist();
    const beforeSnap = JSON.stringify(this.app.project);
    this.push({
      kind: 'user', text,
      // estado del proyecto antes de esta petición: permite «retroceder» su efecto
      snap: beforeSnap,
      agent: this.agent,
      histLen: this.agent.history.length,
      req: this.agent.request,
      plan: this.plan.map((p) => ({ ...p })),
    });
    this.persist();
    // el «deshacer» normal parte de aquí (con el mensaje ya en el chat)
    this.app.snapshot = JSON.stringify(this.app.project);
    if (freshAgent) this.before = this.app.snapshot;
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
    this._saveAgentState();
    this.persistAndSave();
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
    // guarda el avance del chat dentro del proyecto (los commits del agente lo incluyen)
    this.persist();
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

  // ---------- acciones bajo cada mensaje del usuario ----------
  // carga el texto en el cuadro de escritura para cambiarlo
  editMsg(m) {
    this.draft = m.text;
    if (this.input) this.input.value = m.text;
    this.input?.focus();
    this.input?.setSelectionRange?.(m.text.length, m.text.length);
  }

  // copia el texto al portapapeles (con respaldo si no hay permiso)
  copyMsg(m) {
    const done = () => this.app.toast('Mensaje copiado');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(m.text).then(done).catch(() => this._copyFallback(m.text, done));
    else this._copyFallback(m.text, done);
  }
  _copyFallback(text, done) {
    const ta = el('textarea', { style: { position: 'fixed', left: '-9999px', top: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch { this.app.toast('No se pudo copiar'); }
    ta.remove();
  }

  // vuelve a enviar el mismo texto
  resendMsg(m) {
    if (this.running) return this.app.toast('Espera a que el agente termine');
    this.draft = m.text;
    if (this.input) this.input.value = m.text;
    this.send();
  }

  // retrocede el efecto de una petición: restaura el proyecto a como estaba antes.
  // Se conservan en memoria los chats (con sus instantáneas) para poder retroceder
  // también peticiones anteriores sin recargar la conversación.
  revertTo(m) {
    if (this.running) return this.app.toast('Espera a que el agente termine');
    if (!m?.snap) return this.app.toast('No se puede retroceder tras recargar la app');
    if (!confirm(`¿Deshacer todo lo que hizo el agente con esta petición?\n\n«${m.text}»\n\nEl proyecto vuelve a como estaba justo antes de enviarla.`)) return;
    const text = m.text;
    const chatId = this.activeChatId;
    const idx = this.log.indexOf(m);
    this._saveAgentState();
    const richChats = this.chats;
    // evita que restoreTo recargue los chats desde la instantánea (perdería los botones de retroceder)
    this._restoring = true;
    try { this.app.restoreTo(m.snap, 'Retroceder petición del agente'); }
    finally { this._restoring = false; }
    this.chats = richChats;
    this._projectRef = this.app.project;
    const c = this.chats.find((x) => x.id === chatId);
    if (c) {
      c.log = idx >= 0 ? c.log.slice(0, idx) : c.log;
      c.hist = Array.isArray(c.hist) ? c.hist.slice(0, Number.isFinite(m.histLen) ? m.histLen : c.hist.length) : [];
      c.req = typeof m.req === 'string' ? m.req : '';
      c.plan = Array.isArray(m.plan) ? m.plan.map((p) => ({ ...p })) : [];
      c.updatedAt = Date.now();
    }
    this.agent = null;
    this._agentChatId = null;
    this.before = null;
    if (c) c.log.push({ kind: 'info', text: `↩ Petición revertida: «${text}»` });
    this.persistAndSave();
    this.renderPanels();
    this.app.toast('Petición revertida');
  }

  undoAll() {
    if (!this.before || !confirm('¿Deshacer todo lo que ha hecho el agente y volver al proyecto de antes?')) return;
    const p = JSON.parse(this.before);
    for (const k of Object.keys(this.app.project)) delete this.app.project[k];
    Object.assign(this.app.project, p);
    this.app.commit('Deshacer agente');
    this.before = null;
    this.agent = null;
    this._agentChatId = null;
    this._projectRef = null;
    this._syncProject(true);
    this.persistAndSave();
    this.renderPanels();
    this.app.toast('Proyecto restaurado');
  }
}
