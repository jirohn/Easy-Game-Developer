// Interfaz del juego: pantallas (menús, pausa, victoria, derrota, HUD y personalizadas) hechas con elementos
// posicionados en % de la pantalla. Se diseñan en la pestaña Interfaz y se controlan también desde micro-códigos.
import { uid } from './utils.js';

export const UI_ROLES = { main: 'Menú principal (al empezar)', pause: 'Pausa (Esc / ⏸)', win: 'Victoria', lose: 'Derrota', hud: 'HUD (siempre visible)', custom: 'Personalizada (se abre con acciones o scripts)' };
export const UI_TYPES = { text: 'Texto', button: 'Botón', image: 'Imagen', panel: 'Panel', bar: 'Barra' };
export const UI_ACTIONS = {
  none: 'Nada', start: 'Empezar a jugar', resume: 'Continuar', close: 'Cerrar esta pantalla', open: 'Ir a otra pantalla',
  popup: 'Abrir pantalla encima', restart: 'Reiniciar partida', menu: 'Volver al menú principal', quit: 'Salir del juego',
  message: 'Enviar mensaje a los micro-códigos', sound: 'Reproducir sonido', music: 'Cambiar música', toggleMusic: 'Activar/quitar música',
  fullscreen: 'Pantalla completa', options: 'Opciones gráficas',
};
export const UI_BINDS = { '': 'Ninguno', health: 'Vida del jugador', counter: 'Contador', var: 'Variable (api.vars)' };
export const HUD_PARTS = { health: 'Barra de vida', hotbar: 'Barra de objetos', counters: 'Contadores', crosshair: 'Punto de mira', touch: 'Controles táctiles' };

export function newElement(type = 'button', o = {}) {
  const base = {
    id: uid('uie'), name: UI_TYPES[type], type, x: 50, y: 50, w: 26, h: 9, text: type === 'button' ? 'Botón' : type === 'text' ? 'Texto' : '',
    fontSize: 4, color: '#ffffff', bg: type === 'button' ? '#ffb020' : type === 'panel' ? '#000000' : type === 'bar' ? '#33333380' : '',
    fill: '#e0314b', radius: 1.2, bold: type === 'button', align: 'center', opacity: 1, image: null, action: 'none', target: '', bind: '', bindKey: '', max: 100, visible: true,
  };
  if (type === 'button') base.color = '#111111';
  if (type === 'panel') { base.w = 40; base.h = 50; base.opacity = 0.6; }
  if (type === 'text') { base.w = 60; base.h = 10; }
  if (type === 'bar') { base.w = 30; base.h = 3; base.bind = 'health'; }
  if (type === 'image') { base.w = 20; base.h = 20; }
  return { ...base, ...o };
}

export function newScreen(role = 'custom', o = {}) {
  return { id: uid('uis'), name: o.name || UI_ROLES[role].split(' (')[0], role, bg: '#000000', bgOpacity: 0.6, bgImage: null, pauseGame: role !== 'hud', music: '', elements: [], ...o };
}

export function defaultUI(title = 'Mi juego') {
  const btn = (text, y, action, o = {}) => newElement('button', { name: text, text, y, action, ...o });
  return {
    hud: { health: true, hotbar: true, counters: true, crosshair: true, touch: true },
    screens: [
      newScreen('main', {
        name: 'Menú principal', bg: '#0b1d2a', bgOpacity: 0.82, music: 'b_m_menu', elements: [
          newElement('text', { name: 'Título', text: title, y: 24, w: 90, h: 16, fontSize: 9, bold: true, color: '#ffd34d' }),
          newElement('text', { name: 'Subtítulo', text: 'Una aventura creada con Easy Game Developer', y: 36, w: 80, h: 6, fontSize: 2.8, color: '#cfe3ef' }),
          btn('Jugar', 52, 'start', { w: 28, h: 10, fontSize: 4.5 }),
          btn('Opciones gráficas', 64, 'options', { bg: '#2f3440', color: '#ffffff', fontSize: 3 }),
          btn('Pantalla completa', 74, 'fullscreen', { bg: '#2f3440', color: '#ffffff', fontSize: 3 }),
          btn('Salir', 84, 'quit', { bg: '#2f3440', color: '#ffffff', fontSize: 3 }),
        ],
      }),
      newScreen('pause', {
        name: 'Pausa', elements: [
          newElement('text', { name: 'Título', text: 'Pausa', y: 24, h: 12, fontSize: 8, bold: true }),
          btn('Continuar', 40, 'resume'),
          btn('Reiniciar', 51, 'restart', { bg: '#2f3440', color: '#ffffff' }),
          btn('Opciones gráficas', 62, 'options', { bg: '#2f3440', color: '#ffffff' }),
          btn('Música sí/no', 73, 'toggleMusic', { bg: '#2f3440', color: '#ffffff' }),
          btn('Menú principal', 84, 'menu', { bg: '#2f3440', color: '#ffffff' }),
        ],
      }),
      newScreen('win', {
        name: 'Victoria', bg: '#06240f', bgOpacity: 0.75, elements: [
          newElement('text', { name: 'Título', text: '¡Victoria!', y: 30, h: 14, fontSize: 9, bold: true, color: '#5be37a' }),
          newElement('text', { name: 'Mensaje', text: '{mensaje}', y: 44, h: 8, fontSize: 3.5 }),
          btn('Jugar otra vez', 62, 'restart'),
          btn('Menú principal', 74, 'menu', { bg: '#2f3440', color: '#ffffff' }),
        ],
      }),
      newScreen('lose', {
        name: 'Derrota', bg: '#2a0b0b', bgOpacity: 0.75, elements: [
          newElement('text', { name: 'Título', text: 'Fin del juego', y: 30, h: 14, fontSize: 9, bold: true, color: '#ff5a6a' }),
          newElement('text', { name: 'Mensaje', text: '{mensaje}', y: 44, h: 8, fontSize: 3.5 }),
          btn('Reintentar', 62, 'restart'),
          btn('Menú principal', 74, 'menu', { bg: '#2f3440', color: '#ffffff' }),
        ],
      }),
    ],
  };
}

export function defaultApp(title = 'Mi juego') {
  return { title, icon: null, iconBg: '#0b1d2a', splash: { enabled: true, bg: '#0b1d2a', bgImage: null, image: null, text: title, textColor: '#ffd34d', duration: 2, showBar: true, barColor: '', loadingText: 'Cargando…', showStatus: true, tips: '' } };
}

// Icono del juego: imagen subida (recortada en cuadrado) o fondo + emoji/iniciales. Devuelve un canvas.
export async function renderIcon(app, imageUrl, size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (imageUrl) {
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = imageUrl; });
      const m = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size);
      return c;
    } catch { /* sigue con el generado */ }
  }
  const r = size * 0.18;
  g.fillStyle = app.iconBg || '#0b1d2a';
  g.beginPath(); g.roundRect ? g.roundRect(0, 0, size, size, r) : g.rect(0, 0, size, size); g.fill();
  const grad = g.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255,255,255,.18)'); grad.addColorStop(1, 'rgba(0,0,0,.25)');
  g.fillStyle = grad; g.fill();
  const t = (app.iconText || '').trim() || (app.title || 'Juego').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const big = [...t].length <= 2;
  g.font = `800 ${size * (big ? 0.5 : 0.3)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji","Segoe UI",system-ui,sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = app.splash?.textColor || '#ffd34d';
  g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = size * 0.03; g.shadowOffsetY = size * 0.015;
  g.fillText(t, size / 2, size * 0.54, size * 0.86);
  return c;
}

// Imagen de arranque (Android): fondo + logo/texto centrados
export async function renderSplash(app, imageUrl, w = 2732, h = 2732) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), sp = app.splash || {};
  g.fillStyle = sp.bg || '#0b1d2a'; g.fillRect(0, 0, w, h);
  let y = h / 2;
  if (imageUrl) {
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = imageUrl; });
      const k = Math.min(w * 0.4 / img.width, h * 0.3 / img.height);
      g.drawImage(img, (w - img.width * k) / 2, h / 2 - img.height * k * 0.75, img.width * k, img.height * k);
      y = h / 2 + img.height * k * 0.4;
    } catch { /* sin imagen */ }
  }
  if (sp.text) {
    g.font = `800 ${Math.round(h * 0.045)}px "Segoe UI",system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = sp.textColor || '#ffffff';
    g.fillText(sp.text, w / 2, y, w * 0.8);
  }
  return c;
}

const hexA = (hex, a = 1) => {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.slice(0, 6), 16) || 0, al = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${al * a})`;
};

export const UI_CSS = `
.egd-screen{position:absolute;inset:0;container-type:size;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;pointer-events:auto}
.egd-screen.hud{pointer-events:none}
.egd-screen.hud .egd-uie.button{pointer-events:auto}
.egd-screen-bg{position:absolute;inset:0;background-size:cover;background-position:center}
.egd-uie{position:absolute;display:flex;align-items:center;justify-content:center;box-sizing:border-box;line-height:1.15;white-space:pre-line;word-break:break-word}
.egd-uie.text{text-shadow:0 0.3cqh 0.8cqh rgba(0,0,0,.6)}
.egd-uie.button{cursor:pointer;border:0;box-shadow:0 0.6cqh 1.6cqh rgba(0,0,0,.35);transition:transform .08s,filter .12s;user-select:none;-webkit-user-select:none;touch-action:manipulation}
.egd-uie.button:hover{filter:brightness(1.12)}
.egd-uie.button:active{transform:scale(.96)}
.egd-uie img{width:100%;height:100%;object-fit:contain;pointer-events:none}
.egd-uie .egd-fill{position:absolute;left:0;top:0;bottom:0;border-radius:inherit;transition:width .15s}
.egd-uie .egd-label{position:relative;z-index:1}
`;

// Construye el DOM de una pantalla. ctx: { image(assetId) → url|null, onAction(el), editor, values(text) }
export function buildScreen(screen, ctx) {
  const root = document.createElement('div');
  root.className = 'egd-screen' + (screen.role === 'hud' ? ' hud' : '');
  root.dataset.screen = screen.id;
  const bg = document.createElement('div');
  bg.className = 'egd-screen-bg';
  bg.style.background = hexA(screen.bg, screen.role === 'hud' ? 0 : screen.bgOpacity ?? 0.6);
  const bgImg = screen.bgImage && ctx.image?.(screen.bgImage);
  if (bgImg) { bg.style.backgroundImage = `url(${bgImg})`; bg.style.backgroundColor = hexA(screen.bg, 1); }
  root.append(bg);
  const els = new Map();
  for (const e of screen.elements || []) els.set(e.id, addElement(root, e, ctx));
  return { root, els };
}

export function addElement(root, e, ctx) {
  const d = document.createElement(e.type === 'button' ? 'button' : 'div');
  d.className = 'egd-uie ' + e.type;
  d.dataset.el = e.id;
  styleElement(d, e, ctx);
  if (e.type === 'button' && !ctx.editor) {
    d.addEventListener('click', (ev) => { ev.stopPropagation(); ctx.onAction?.(e); });
    d.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }
  root.append(d);
  return d;
}

export function styleElement(d, e, ctx) {
  const s = d.style;
  s.left = e.x - e.w / 2 + '%';
  s.top = e.y - e.h / 2 + '%';
  s.width = e.w + '%';
  s.height = e.h + '%';
  s.fontSize = e.fontSize + 'cqh';
  s.fontWeight = e.bold ? '800' : '500';
  s.color = e.color;
  s.textAlign = e.align;
  s.justifyContent = e.align === 'left' ? 'flex-start' : e.align === 'right' ? 'flex-end' : 'center';
  s.borderRadius = e.radius + 'cqh';
  s.opacity = e.opacity ?? 1;
  s.display = e.visible === false && !ctx.editor ? 'none' : 'flex';
  s.padding = e.type === 'text' || e.type === 'button' ? '0 1.5cqh' : '0';
  s.background = e.type === 'text' || e.type === 'image' ? (e.bg ? hexA(e.bg) : 'transparent') : hexA(e.bg || '#00000000');
  d.innerHTML = '';
  if (e.type === 'image') {
    const url = e.image && ctx.image?.(e.image);
    if (url) { const img = document.createElement('img'); img.src = url; d.append(img); }
    else if (ctx.editor) d.textContent = '🖼️';
  } else if (e.type === 'bar') {
    const f = document.createElement('div');
    f.className = 'egd-fill';
    f.style.background = e.fill || '#e0314b';
    f.style.width = '60%';
    d.append(f);
    const l = document.createElement('span');
    l.className = 'egd-label';
    l.style.fontSize = Math.max(1.2, e.h * 0.55) + 'cqh';
    l.textContent = e.text || '';
    d.append(l);
  } else if (e.type !== 'panel') {
    const l = document.createElement('span');
    l.className = 'egd-label';
    l.textContent = ctx.values ? ctx.values(e.text || '') : e.text || '';
    d.append(l);
  }
}

// ======================= Ejecución durante el juego =======================
export class UIRuntime {
  constructor(game, layer) {
    this.game = game;
    this.layer = layer;
    this.open = new Map();       // id de pantalla -> { screen, root, els }
    this.clicks = new Map();     // `${screenId}/${elId}` -> función de un micro-código
    this.runtimeScreens = [];    // pantallas creadas desde scripts
    this.images = new Map();     // assetId -> url
    this.vars = {};              // valores para plantillas ({mensaje}…)
    this.t = 0;
  }

  get project() { return this.game.project; }
  get screens() { return [...(this.project.ui?.screens || []), ...this.runtimeScreens]; }
  // el panel de opciones gráficas también pausa el juego
  get paused() { if (this.extraPause) return true; for (const o of this.open.values()) if (o.screen.pauseGame) return true; return false; }

  async preloadImages(getBuffer) {
    const ids = new Set();
    for (const s of this.screens) { if (s.bgImage) ids.add(s.bgImage); for (const e of s.elements || []) if (e.image) ids.add(e.image); }
    await Promise.all([...ids].map(async (id) => {
      try {
        const ext = this.project.assets?.[id]?.ext || 'png';
        const buf = await getBuffer(id);
        this.images.set(id, URL.createObjectURL(new Blob([buf], { type: ext === 'svg' ? 'image/svg+xml' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext) })));
      } catch { /* imagen no disponible */ }
    }));
  }

  find(ref) {
    if (!ref) return null;
    if (typeof ref === 'object') return ref;
    const r = String(ref).toLowerCase();
    return this.screens.find((s) => s.id === ref) || this.screens.find((s) => s.name.toLowerCase() === r) || this.screens.find((s) => s.role === r) || null;
  }

  // Valores para {plantillas} en los textos
  values = (text) => String(text).replace(/\{([^}]+)\}/g, (_, k) => {
    const g = this.game, key = k.trim();
    if (key === 'vida') return Math.ceil(g.p?.health ?? 0);
    if (key === 'vidaMax') return g.p?.maxHealth ?? 0;
    if (key === 'tiempo') return Math.floor(g.time || 0);
    if (key in this.vars) return this.vars[key];
    if (key.startsWith('var.')) return g.vars?.[key.slice(4)] ?? '';
    if (key in (g.counters || {})) return Math.round(g.counters[key] * 100) / 100;
    return '0';
  });

  show(ref, vars = {}) {
    const screen = this.find(ref);
    if (!screen) { this.game.log.warn('Pantalla no encontrada: ' + ref); return false; }
    Object.assign(this.vars, vars);
    if (this.open.has(screen.id)) return true;
    const built = buildScreen(screen, { image: (id) => this.images.get(id), onAction: (e) => this.action(e, screen), values: this.values });
    this.layer.append(built.root);
    this.open.set(screen.id, { screen, ...built });
    // clics asignados desde micro-códigos
    for (const [id, d] of built.els) {
      const fn = this.clicks.get(screen.id + '/' + id);
      if (fn) d.addEventListener('click', () => this.game._safeCall(fn));
    }
    if (screen.pauseGame) {
      this.game.keys.clear();
      if (document.pointerLockElement) document.exitPointerLock();
      this.game.hud.click.style.display = 'none';
    }
    if (screen.music) this.game.audio?.playMusic(screen.music);
    this.update(true);
    return true;
  }

  hide(ref) {
    const screen = this.find(ref);
    const o = screen && this.open.get(screen.id);
    if (!o) return false;
    o.root.remove();
    this.open.delete(screen.id);
    return true;
  }

  hideAll(keepHud = true) { for (const o of [...this.open.values()]) if (!(keepHud && o.screen.role === 'hud')) this.hide(o.screen); }
  toggle(ref) { const s = this.find(ref); return s && (this.open.has(s.id) ? this.hide(s) : this.show(s)); }
  isOpen(ref) { const s = this.find(ref); return !!s && this.open.has(s.id); }

  // Volver al juego tras un menú (recaptura el ratón aprovechando el clic)
  resumeGame() {
    if (this.paused) return;
    const g = this.game;
    if (!g.touchMode) {
      try { const r = g.canvas.requestPointerLock?.(); r?.catch?.(() => g._noLockMode()); } catch { g._noLockMode(); }
    } else g.touchStarted = true;
    g.audio?.resumeMusic();
  }

  action(e, screen) {
    const g = this.game;
    g.audio?.unlock();
    g.audio?.event('click');
    switch (e.action) {
      case 'start':
        this.hide(screen);
        g.started = true;
        if (g.project.audio?.music) g.audio?.playMusic(g.project.audio.music);
        this.resumeGame();
        break;
      case 'resume': this.hide(screen); this.resumeGame(); break;
      case 'close': this.hide(screen); this.resumeGame(); break;
      case 'open': this.hide(screen); this.show(e.target); this.resumeGame(); break;
      case 'popup': this.show(e.target); break;
      case 'restart': g.restart({ skipMenu: true }); break;
      case 'menu': g.restart({ skipMenu: false }); break;
      case 'quit': g.quit(); break;
      case 'message': g.api.broadcast(e.target || e.name, { screen: screen.name, element: e.name }); break;
      case 'sound': g.audio?.play(e.target); break;
      case 'music': g.audio?.playMusic(e.target); break;
      case 'toggleMusic': g.toggleMusic(); break;
      case 'fullscreen': g._toggleFullscreen(); break;
      case 'options': g.openOptions?.(); break;
    }
  }

  // Actualiza textos con {plantillas} y barras (10 veces por segundo)
  update(force = false, dt = 0) {
    this.t += dt;
    if (!force && this.t < 0.1) return;
    this.t = 0;
    for (const o of this.open.values()) {
      for (const e of o.screen.elements || []) {
        const d = o.els.get(e.id);
        if (!d) continue;
        if (e.type === 'bar') {
          let v = 0, max = e.max || 100;
          if (e.bind === 'health') { v = this.game.p?.health ?? 0; max = this.game.p?.maxHealth ?? 100; }
          else if (e.bind === 'counter') v = this.game.counters?.[e.bindKey] ?? 0;
          else if (e.bind === 'var') v = Number(this.game.vars?.[e.bindKey] ?? 0);
          else if (e.value !== undefined) v = e.value;
          const f = d.querySelector('.egd-fill');
          if (f) f.style.width = Math.max(0, Math.min(100, (v / (max || 1)) * 100)) + '%';
          const l = d.querySelector('.egd-label');
          if (l && e.text) l.textContent = this.values(e.text);
        } else if ((e.type === 'text' || e.type === 'button') && /\{/.test(e.text || '')) {
          const l = d.querySelector('.egd-label');
          if (l) l.textContent = this.values(e.text);
        }
      }
    }
  }

  // ---------- API para micro-códigos ----------
  makeApi() {
    const ui = this;
    const elFind = (screenRef, elRef) => {
      const s = ui.find(screenRef);
      if (!s) return null;
      const r = String(elRef).toLowerCase();
      const e = (s.elements || []).find((x) => x.id === elRef || x.name.toLowerCase() === r || (x.text || '').toLowerCase() === r);
      return e ? { s, e } : null;
    };
    const restyle = (s, e) => { const d = ui.open.get(s.id)?.els.get(e.id); if (d) styleElement(d, e, { image: (id) => ui.images.get(id), values: ui.values }); };
    const handle = (s, e) => ({
      get text() { return e.text; },
      setText(t) { e.text = String(t); restyle(s, e); return this; },
      setVisible(v) { e.visible = !!v; restyle(s, e); return this; },
      setColor(c) { e.color = c; restyle(s, e); return this; },
      setBackground(c) { e.bg = c; restyle(s, e); return this; },
      setPosition(x, y) { e.x = x; e.y = y; restyle(s, e); return this; },
      setValue(v, max) { e.value = v; if (max) e.max = max; ui.update(true); return this; },
      onClick(fn) { ui.onClick(s, e, fn); return this; },
      remove() { s.elements = s.elements.filter((x) => x !== e); ui.open.get(s.id)?.els.get(e.id)?.remove(); },
    });
    return {
      show: (name, vars) => ui.show(name, vars),
      hide: (name) => { const r = ui.hide(name); ui.resumeGame(); return r; },
      toggle: (name) => ui.toggle(name),
      isOpen: (name) => ui.isOpen(name),
      get: (screen, el) => { const f = elFind(screen, el); return f ? handle(f.s, f.e) : null; },
      setText: (screen, el, t) => { const f = elFind(screen, el); if (f) handle(f.s, f.e).setText(t); },
      onClick: (screen, el, fn) => { const f = elFind(screen, el); if (f) ui.onClick(f.s, f.e, fn); },
      createScreen: (def = {}) => {
        const s = ui.find(def.name);
        if (s) return s.name;
        // las pantallas creadas por scripts no se guardan en el proyecto
        const ns = newScreen(def.role || 'custom', { ...def, elements: [] });
        ui.runtimeScreens.push(ns);
        return ns.name;
      },
      create: (screenRef, def = {}) => {
        const s = ui.find(screenRef);
        if (!s) return null;
        const e = newElement(def.type || 'button', { ...def, onClick: undefined });
        s.elements = [...(s.elements || []), e];
        const o = ui.open.get(s.id);
        if (o) o.els.set(e.id, addElement(o.root, e, { image: (id) => ui.images.get(id), onAction: (x) => ui.action(x, s), values: ui.values }));
        if (def.onClick) ui.onClick(s, e, def.onClick);
        return handle(s, e);
      },
      set: (key, value) => { ui.vars[key] = value; ui.update(true); },
    };
  }

  onClick(s, e, fn) {
    this.clicks.set(s.id + '/' + e.id, fn);
    const d = this.open.get(s.id)?.els.get(e.id);
    if (d) d.addEventListener('click', () => this.game._safeCall(fn));
  }

  dispose() {
    for (const url of this.images.values()) URL.revokeObjectURL(url);
    this.layer.innerHTML = '';
  }
}
