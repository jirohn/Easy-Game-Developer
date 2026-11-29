// 🔗 Modo nodos de la Historia: cajas de colores unidas con flechas.
// Gatillo:  ⚡ Cuando… → ❓ Si… → ▶ acciones   ·   Capítulo: 📖 → acciones   ·   Misión: 📜 → objetivos → 🏁 → acciones
// Cinemática: 🎬 → pasos → 🏁 → acciones. Las ramas (si/si no, respuestas, al azar) salen hacia abajo.
// Clic en una caja: se edita a la derecha · ＋ añade detrás · 🗑 la borra · se pueden arrastrar.
import { el, button, hint, clear } from '../ui/ui.js';
import { ACTIONS, STEPS, CONDS, OBJECTIVES, summary, eventLabel, newOf, card, objectiveCard, headForm, actionList } from './StoryVisual.js';

const COL = { head: '#ffb020', event: '#ff7a3d', cond: '#9b7aff', act: '#4aa8ff', step: '#e0a030', obj: '#5fd38d', end: '#ff5f8a', add: '#555' };
const DX = 236, DY = 118;

export class StoryNodes {
  constructor(ctx, kind, item, onSelect) {
    this.ctx = ctx; this.kind = kind; this.it = item; this.onSelect = onSelect;
    this.sel = null;
  }

  // ---------- construir el grafo desde los datos ----------
  build() {
    const it = this.it, N = (this.nodes = []), E = (this.edges = []);
    const node = (o) => { N.push(o); return o; };
    // una cadena de acciones/pasos/condiciones en (x, y); devuelve { last, h } (alto usado)
    const chain = (list, cat, x, y, prev, label, path) => {
      let h = DY, last = prev, first = true;
      list.forEach((a, i) => {
        const k = cat === 'cond' ? null : cat === 'step' ? a.type : a.do;
        const n = node({ key: `${path}.${i}`, x, y, cat, list, i, obj: a, title: summary(cat === 'step' ? 'step' : cat === 'cond' ? 'cond' : 'act', a) });
        if (last) E.push([last.key, n.key, first ? label : '']);
        first = false;
        // ramas
        let by = y + DY;
        const branch = (sub, subCat, lab, p) => { const r = chain(sub, subCat, x + 40, by, n, lab, p); by += r.h; };
        if (cat !== 'cond' && k === 'if') { branch((a.then ??= []), 'act', 'sí ✔', `${path}.${i}.then`); branch((a.else ??= []), 'act', 'si no ✖', `${path}.${i}.else`); }
        if (cat !== 'cond' && (k === 'dialog' || k === 'choice')) (a.options ??= []).forEach((op, j) => branch((op.actions ??= []), 'act', '“' + (op.text || '…').slice(0, 14) + '”', `${path}.${i}.opt${j}`));
        if (cat !== 'cond' && k === 'random') (a.options ??= []).forEach((lst, j) => branch(lst, 'act', '🎲 ' + (j + 1), `${path}.${i}.rnd${j}`));
        if (cat === 'step' && k === 'action') branch((a.actions ??= []), 'act', '', `${path}.${i}.act`);
        h = Math.max(h, by - y);
        last = n;
        x += DX;
      });
      // ＋ al final de la cadena
      const add = node({ key: `${path}.add`, x, y, cat: 'add', list, addCat: cat, title: '＋' });
      if (last) E.push([last.key, add.key, list.length ? '' : label]);
      return { last, h, x };
    };
    const y0 = 40;
    if (this.kind === 'triggers') {
      const h = node({ key: 'head', x: 30, y: y0, cat: 'event', title: eventLabel(it.on), sub: it.name, head: 'head' });
      const c = chain((it.conditions ??= []), 'cond', 30 + DX, y0, h, 'si…', 'conditions');
      // las acciones siguen después de las condiciones
      const startX = c.x + DX;
      const lastCond = c.last || h;
      chain((it.actions ??= []), 'act', startX, y0, lastCond, 'entonces', 'actions');
    } else if (this.kind === 'chapters') {
      const h = node({ key: 'head', x: 30, y: y0, cat: 'head', title: '📖 ' + (it.name || 'Capítulo'), sub: it.title, head: 'head' });
      chain((it.onStart ??= []), 'act', 30 + DX, y0, h, 'al empezar', 'onStart');
    } else if (this.kind === 'quests') {
      const h = node({ key: 'head', x: 30, y: y0, cat: 'head', title: '📜 ' + (it.name || 'Misión'), sub: it.description, head: 'head' });
      const r1 = chain((it.onStart ??= []), 'act', 30 + DX, y0, h, 'al empezar', 'onStart');
      // objetivos en la fila de abajo, cada uno con lo que pasa al cumplirlo
      let y = y0 + Math.max(DY, r1.h) + 20, x = 30, prev = h;
      const objs = (it.objectives ??= []);
      let rowH = DY;
      objs.forEach((o, i) => {
        const D = OBJECTIVES[o.type] || OBJECTIVES.talk;
        const n = node({ key: `obj.${i}`, x, y, cat: 'obj', objs, i, obj: o, title: `${D.icon} ${D.name} ${o.target || ''}${o.amount > 1 ? ' ×' + o.amount : ''}`, sub: o.text });
        E.push([prev.key, n.key, i === 0 ? 'objetivos' : '']);
        const r = chain((o.onComplete ??= []), 'act', x + 40, y + DY, n, 'al cumplirlo', `obj.${i}.done`);
        rowH = Math.max(rowH, DY + r.h);
        prev = n; x = Math.max(x + DX, r.x + DX);
      });
      const addO = node({ key: 'obj.add', x, y, cat: 'add', addObj: true, title: '＋' });
      E.push([prev.key, addO.key, objs.length ? '' : 'objetivos']);
      y += rowH + 20;
      const done = node({ key: 'done', x: 30, y, cat: 'end', title: '🏁 Misión completada', sub: '🎁 premio', head: 'reward' });
      E.push([(objs.length ? `obj.${objs.length - 1}` : 'head'), 'done', '']);
      chain((it.onComplete ??= []), 'act', 30 + DX, y, done, 'después', 'onComplete');
    } else if (this.kind === 'cinematics') {
      const h = node({ key: 'head', x: 30, y: y0, cat: 'head', title: '🎬 ' + (it.name || 'Cinemática'), sub: (it.timeline?.tracks?.length ? `+ línea de tiempo (${it.timeline.tracks.length} pistas)` : ''), head: 'head' });
      const r = chain((it.steps ??= []), 'step', 30 + DX, y0, h, 'pasos', 'steps');
      const y = y0 + Math.max(DY, r.h) + 20;
      const end = node({ key: 'end', x: 30, y, cat: 'end', title: '🏁 Al terminar' });
      E.push([(r.last || h).key, 'end', '']);
      chain((it.onEnd ??= []), 'act', 30 + DX, y, end, '', 'onEnd');
    }
    // posiciones movidas a mano
    const P = it._nodes || {};
    for (const n of N) if (P[n.key]) { n.x = P[n.key][0]; n.y = P[n.key][1]; }
  }

  // ---------- dibujar ----------
  render(host) {
    this.host = host;
    this.build();
    clear(host);
    const area = el('div', { class: 'nd-area' });
    const W = Math.max(...this.nodes.map((n) => n.x)) + 300, H = Math.max(...this.nodes.map((n) => n.y)) + 200;
    area.style.width = W + 'px'; area.style.height = H + 'px';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'nd-wires'); svg.setAttribute('width', W); svg.setAttribute('height', H);
    area.append(svg);
    this.els = new Map();
    for (const n of this.nodes) {
      const d = n.cat === 'add'
        ? el('div', { class: 'nd nd-add', title: 'Añadir' }, '＋')
        : el('div', { class: 'nd' + (this.sel === n.key ? ' sel' : ''), style: { borderColor: COL[n.cat] } },
          el('div', { class: 'nd-t', style: { background: COL[n.cat] } }, n.title),
          n.sub ? el('div', { class: 'nd-s' }, String(n.sub).slice(0, 60)) : null,
          n.list || n.objs ? el('div', { class: 'nd-b' },
            button('＋', (e) => { e.stopPropagation(); this.addAfter(n, d); }, 'small', 'Añadir detrás'),
            button('🗑', (e) => { e.stopPropagation(); (n.list || n.objs).splice(n.i, 1); this.changed('Borrar'); }, 'small', 'Borrar')) : null);
      d.style.left = n.x + 'px'; d.style.top = n.y + 'px';
      if (n.cat === 'add') d.addEventListener('click', (e) => { e.stopPropagation(); this.addAfter(n, d); });
      else this._drag(d, n);
      area.append(d);
      this.els.set(n.key, d);
    }
    host.append(area, hint('Clic en una caja para cambiarla (a la derecha) · ＋ añade detrás · 🗑 borra · arrastra las cajas para ordenarlas a tu gusto'));
    this.area = area; this.svg = svg;
    requestAnimationFrame(() => this.wires());
  }

  wires() {
    const svg = this.svg; if (!svg) return;
    svg.innerHTML = '';
    const NS = 'http://www.w3.org/2000/svg';
    for (const [a, b, label] of this.edges) {
      const A = this.els.get(a), B = this.els.get(b);
      if (!A || !B) continue;
      const x1 = A.offsetLeft + A.offsetWidth, y1 = A.offsetTop + Math.min(22, A.offsetHeight / 2);
      const x2 = B.offsetLeft, y2 = B.offsetTop + Math.min(22, B.offsetHeight / 2);
      // si va hacia abajo (rama), sale por debajo
      const down = y2 > y1 + 40 && x2 < x1;
      const sx = down ? A.offsetLeft + 30 : x1, sy = down ? A.offsetTop + A.offsetHeight : y1;
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', down ? `M${sx},${sy} C${sx},${y2} ${x2 - 40},${y2} ${x2},${y2}` : `M${sx},${sy} C${sx + 40},${sy} ${x2 - 40},${y2} ${x2},${y2}`);
      p.setAttribute('class', 'nd-wire');
      svg.append(p);
      if (label) {
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', down ? sx + 6 : (sx + x2) / 2 - 20); t.setAttribute('y', down ? (sy + y2) / 2 : Math.min(sy, y2) - 6);
        t.setAttribute('class', 'nd-lbl'); t.textContent = label;
        svg.append(t);
      }
    }
  }

  _drag(d, n) {
    d.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const x0 = e.clientX, y0 = e.clientY, nx = n.x, ny = n.y;
      let moved = false;
      const mv = (ev) => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        if (!moved) return;
        n.x = Math.max(0, nx + dx); n.y = Math.max(0, ny + dy);
        d.style.left = n.x + 'px'; d.style.top = n.y + 'px';
        this.wires();
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        if (moved) { (this.it._nodes ??= {})[n.key] = [Math.round(n.x), Math.round(n.y)]; this.ctx.change('Mover caja', true); }
        else this.select(n);
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
  }

  select(n) {
    this.sel = n.key;
    for (const [k, d] of this.els) d.classList.toggle('sel', k === n.key);
    this.onSelect(this.formOf(n));
  }

  // el formulario de la caja elegida (va a la derecha)
  formOf(n) {
    const ctx = { ...this.ctx, rerender: () => this.changed() };
    if (n.head) return headForm(this.kind, this.it, ctx, n.head);
    if (n.cat === 'obj') {
      const f = objectiveCard(ctx, n.objs, n.i);
      return f;
    }
    if (n.cat === 'end') return el('div', { class: 'hint' }, 'Lo que pasa después: añade acciones con el ＋ de su fila.');
    const cat = n.cat === 'cond' ? CONDS : n.cat === 'step' ? STEPS : ACTIONS;
    return card(ctx, n.list, n.i, cat, n.cat === 'cond' ? 'cond' : n.cat === 'step' ? 'type' : 'do');
  }

  // menú para añadir detrás de una caja (o al final de su fila)
  addAfter(n, d) {
    document.querySelectorAll('.nd-pop').forEach((p) => p.remove());
    const at = n.cat === 'add' ? null : n.i + 1;
    let pick;
    let cat;
    if (n.addObj || n.cat === 'obj') {
      const objs = n.objs || this.it.objectives;
      const o = { id: 'o' + (objs.length + 1), type: 'talk', target: '', text: '' };
      objs.splice(at ?? objs.length, 0, o);
      this.changed('Objetivo');
      return;
    }
    const c = n.cat === 'add' ? n.addCat : n.cat;
    if (c === 'cond') { cat = CONDS; pick = (k) => newOf(CONDS, k); }
    else if (c === 'step') { cat = STEPS; pick = (k) => newOf(STEPS, k, { type: k }); }
    else { cat = ACTIONS; pick = (k) => newOf(ACTIONS, k, { do: k }); }
    const groups = {};
    for (const [k, a] of Object.entries(cat)) (groups[a.cat || 'Pasos'] ??= []).push([k, a]);
    const pop = el('div', { class: 'nd-pop sv-menu' }, ...Object.entries(groups).map(([g, list]) => el('div', {}, el('div', { class: 'sv-menu-cat' }, g),
      el('div', { class: 'sv-menu-grid' }, ...list.map(([k, a]) => button(`${a.icon} ${a.name}`, () => { pop.remove(); n.list.splice(at ?? n.list.length, 0, pick(k)); this.changed('Añadir'); }, 'small'))))),
      button('Cancelar', () => pop.remove(), 'small'));
    pop.style.left = (d.offsetLeft + d.offsetWidth + 8) + 'px'; pop.style.top = d.offsetTop + 'px';
    this.area.append(pop);
  }

  changed(label) {
    if (label) this.ctx.change(label, true);
    const sx = this.host?.scrollLeft, sy = this.host?.scrollTop;
    this.render(this.host);
    if (this.host) { this.host.scrollLeft = sx; this.host.scrollTop = sy; }
    const n = this.nodes.find((x) => x.key === this.sel);
    if (n) this.onSelect(this.formOf(n)); else this.onSelect(null);
  }
}
void actionList;
