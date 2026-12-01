// Paneles flexibles al estilo Blender: el panel izquierdo, el derecho y el inferior tienen arriba a la
// izquierda un desplegable para elegir qué muestran (herramientas, inspector, jerarquía, consola,
// historia o galería). Si eliges en un panel algo que ya se ve en otro, los dos se intercambian.
import { el } from './ui.js';

const KEY = 'egd-areas';

export const AREA_TYPES = {
  tools: { icon: '🧰', name: 'Herramientas', tip: 'Lo propio del editor abierto: añadir cosas, listas, opciones' },
  inspector: { icon: '🔧', name: 'Inspector', tip: 'Propiedades de lo seleccionado' },
  hierarchy: { icon: '🌳', name: 'Jerarquía', tip: 'Todos los objetos de la escena (lo seleccionado, arriba)' },
  console: { icon: '🖥', name: 'Consola', tip: 'Mensajes, avisos y errores' },
  timeline: { icon: '🎬', name: 'Historia', tip: 'Cinemáticas (línea de tiempo), misiones, gatillos y capítulos' },
  gallery: { icon: '🗂', name: 'Galería', tip: 'Modelos, personajes, Parts, sonidos, imágenes, micro-códigos… arrástralos a la escena 3D' },
};

export class Areas {
  // nodes: { tools, inspector, console } nodos que ya existen; los demás se crean aquí
  constructor(app, { left, right, bottom, nodes }) {
    this.app = app;
    this.nodes = { ...nodes, hierarchy: el('div', { class: 'area-hierarchy' }), timeline: el('div', { class: 'area-timeline' }), gallery: el('div', { class: 'area-gallery' }) };
    this.renderers = {};          // tipo → función que pinta su contenido al mostrarse
    this.listeners = new Set();
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* nada */ }
    const ok = (t, d) => (AREA_TYPES[t] ? t : d);
    this.areas = {
      left: { el: left, type: ok(saved.left, 'tools') },
      right: { el: right, type: ok(saved.right, 'inspector') },
      bottom: { el: bottom, type: ok(saved.bottom, 'console') },
    };
    // un mismo contenido no puede estar en dos paneles a la vez
    const seen = new Set();
    for (const [k, def] of [['left', 'tools'], ['right', 'inspector'], ['bottom', 'console']]) {
      const a = this.areas[k];
      if (seen.has(a.type)) a.type = !seen.has(def) ? def : Object.keys(AREA_TYPES).find((t) => !seen.has(t));
      seen.add(a.type);
    }
    for (const [k, a] of Object.entries(this.areas)) this._build(k, a);
    for (const k of Object.keys(this.areas)) this._mount(k);
  }

  _build(key, a) {
    a.head = el('div', { class: 'area-head' });
    a.body = el('div', { class: 'area-body' });
    a.extra = el('div', { class: 'area-extra' });   // botones propios del contenido (p. ej. los de la consola)
    if (key === 'bottom') {
      // el panel inferior ya tiene su cabecera (la de la consola): se cambia por la del panel
      const oldHead = a.el.querySelector('.console-head');
      if (oldHead) {
        const btns = [...oldHead.querySelectorAll('button')].filter((b) => b.id !== 'console-close');
        this.consoleButtons = el('div', { class: 'area-extra-console' }, ...btns);
        a.close = oldHead.querySelector('#console-close');
        oldHead.replaceWith(a.head);
      } else a.el.prepend(a.head);
      a.el.append(a.body);
    } else {
      const content = [...a.el.childNodes];
      a.el.append(a.head, a.body);
      content.forEach((n) => n !== a.head && n !== a.body && a.body.append(n));
    }
    a.el.classList.add('area');
    this._head(key);
  }

  _head(key) {
    const a = this.areas[key], T = AREA_TYPES[a.type];
    const btn = el('button', { class: 'area-type', title: 'Elige qué se ve en este panel' }, el('span', {}, T.icon), el('b', {}, T.name), el('i', {}, '▾'));
    btn.onclick = (e) => { e.stopPropagation(); this._menu(key, btn); };
    const close = key === 'bottom' && a.close ? a.close : null;
    a.head.replaceChildren(...[btn, el('div', { class: 'spacer' }), a.type === 'console' && this.consoleButtons ? this.consoleButtons : a.extra, close].filter(Boolean));
  }

  _menu(key, btn) {
    document.querySelector('.area-menu')?.remove();
    const m = el('div', { class: 'area-menu' });
    for (const [t, T] of Object.entries(AREA_TYPES)) {
      const where = Object.entries(this.areas).find(([k, a]) => a.type === t && k !== key)?.[0];
      m.append(el('button', { class: 'area-menu-item' + (this.areas[key].type === t ? ' on' : ''), title: T.tip, onclick: () => { m.remove(); this.set(key, t); } },
        el('span', {}, T.icon), el('b', {}, T.name), where ? el('small', {}, { left: '← izq.', right: 'der. →', bottom: '↓ abajo' }[where]) : null));
    }
    document.body.append(m);
    const r = btn.getBoundingClientRect();
    m.style.left = Math.min(r.left, innerWidth - 240) + 'px';
    const h = m.offsetHeight || 260;
    m.style.top = (r.bottom + h > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 2) + 'px';
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  }

  // Muestra «type» en el panel «key» (si ya se veía en otro panel, ese recibe lo que había aquí)
  set(key, type) {
    const a = this.areas[key];
    if (!a || !AREA_TYPES[type] || a.type === type) { if (key === 'bottom') this.openBottom(true); return; }
    const other = Object.entries(this.areas).find(([k, x]) => k !== key && x.type === type);
    const prev = a.type;
    a.type = type;
    if (other) { other[1].type = prev; this._mount(other[0]); }
    this._mount(key);
    if (key === 'bottom') this.openBottom(true);
    this._save();
    for (const fn of this.listeners) { try { fn(); } catch (e) { console.warn(e); } }
  }

  _mount(key) {
    const a = this.areas[key];
    a.body.replaceChildren(this.nodes[a.type]);
    a.el.dataset.area = a.type;
    this._head(key);
    try { this.renderers[a.type]?.(this.nodes[a.type]); } catch (e) { console.warn('Panel', a.type, e); }
  }

  _save() {
    const o = {};
    for (const [k, a] of Object.entries(this.areas)) o[k] = a.type;
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* nada */ }
  }

  // ¿Se ve «type» en algún panel (abierto)?
  shown(type) {
    return Object.entries(this.areas).some(([k, a]) => a.type === type && (k !== 'bottom' || this.bottomOpen()));
  }
  node(type) { return this.nodes[type]; }
  where(type) { return Object.entries(this.areas).find(([, a]) => a.type === type)?.[0] || null; }

  bottomOpen() { return !this.areas.bottom.el.classList.contains('hidden'); }
  openBottom(on = true) {
    const was = this.bottomOpen();
    this.areas.bottom.el.classList.toggle('hidden', !on);
    if (was !== on) {
      requestAnimationFrame(() => this.app.engine?.resize?.());
      for (const fn of this.listeners) { try { fn(); } catch (e) { console.warn(e); } }
    }
  }

  // un contenido avisa de que tiene que repintarse cuando se muestre
  register(type, render) { this.renderers[type] = render; if (this.where(type)) { try { render(this.nodes[type]); } catch (e) { console.warn(e); } } }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}
