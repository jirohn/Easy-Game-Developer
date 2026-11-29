// Pequeña librería de interfaz para los paneles del editor
import { round } from '../engine/utils.js';

export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'value') value = v;
    else if (k === 'checked') e.checked = !!v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  if (value !== undefined) e.value = value;
  return e;
}

export const help = (text, media = '', opts = {}) => ({ __help: true, text, media, ...opts });

let _helpPreview = null;
let _helpPreviewOwner = null;
let _helpHideTimer = 0;
function _removeHelpPreview() { clearTimeout(_helpHideTimer); _helpPreview?.remove(); _helpPreview = null; _helpPreviewOwner = null; }
function _scheduleHidePreview() { clearTimeout(_helpHideTimer); _helpHideTimer = setTimeout(() => { if (!_helpPreview?.__pinned) _removeHelpPreview(); }, 140); }

function mdHelp(text) {
  const esc = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const inline = (s) => esc(s).replace(/**(.+?)**/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>');
  const lines = String(text).split(/\r?\n/);
  let html = '', inList = false;
  const closeList = () => { if (inList) { html += '</ul>'; inList = false; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\s*- /.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += '<li>' + inline(line.replace(/^\s*- /, '')) + '</li>';
    } else if (line.trim() === '') {
      closeList();
      html += '<div class="help-gap"></div>';
    } else {
      closeList();
      html += '<p>' + inline(line) + '</p>';
    }
  }
  closeList();
  return html;
}

function renderHelpContent(cfg) {
  const { text = '', media = '' } = cfg || {};
  const body = el('div', { class: 'help-body' });
  if (media) {
    const isGif = /\.gif(\?|#|$)/i.test(media);
    const isVideo = /\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(media);
    if (isGif) {
      body.append(gifPlayer(media));
    } else if (isVideo) {
      const video = el('video', { class: 'help-media', src: media, preload: 'metadata', playsinline: '', autoplay: '', loop: '', muted: '' });
      video.onerror = () => { const msg = el('div', { class: 'hint' }, 'Media no disponible todavía: ' + media); video.replaceWith(msg); };
      body.append(el('div', { class: 'help-media-wrap' }, video));
      video.play().catch(() => {});
    } else {
      body.append(el('div', { class: 'help-media-wrap' }, el('img', { class: 'help-media', src: media, alt: 'Ayuda' })));
    }
  }
  if (text) body.append(el('div', { class: 'help-text', html: mdHelp(text) }));
  return body;
}

function showHelpPopover(cfg, anchor, pinned) {
  if (!pinned && _helpPreview?.__pinned) return;
  if (!pinned && _helpPreviewOwner === anchor && _helpPreview) { clearTimeout(_helpHideTimer); return; }
  _removeHelpPreview();
  const body = renderHelpContent(cfg);
  const close = () => { pop.remove(); if (_helpPreview === pop) { _helpPreview = null; _helpPreviewOwner = null; } document.removeEventListener('mousedown', onDoc, true); };
  const onDoc = (e) => { if (pinned && !pop.contains(e.target) && e.target !== anchor) close(); };
  const head = el('div', { class: 'help-head' }, el('h2', {}, 'Ayuda'), pinned ? button('Cerrar', close, 'small') : null);
  const pop = el('div', { class: 'help-popover' + (pinned ? ' pinned' : '') }, head, body);
  pop.__pinned = !!pinned;
  pop.addEventListener('mouseenter', () => clearTimeout(_helpHideTimer));
  pop.addEventListener('mouseleave', () => { if (!pop.__pinned) _scheduleHidePreview(); });
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const pw = Math.min(480, window.innerWidth - 16);
  pop.style.width = pw + 'px';
  // position after append so we can measure
  const place = () => {
    const ph = pop.getBoundingClientRect().height;
    let top = r.bottom + 8;
    let left = Math.min(Math.max(8, r.right - pw), window.innerWidth - pw - 8);
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';
  };
  place();
  const ro = new ResizeObserver(place);
  ro.observe(pop);
  const origClose = close;
  const close2 = () => { ro.disconnect(); origClose(); };
  // patch close button if pinned
  if (pinned) { const cb = pop.querySelector('.help-head .btn'); if (cb) cb.onclick = close2; }
  if (pinned) document.addEventListener('mousedown', (e) => { if (pinned && !pop.isConnected) return; if (pinned && !pop.contains(e.target) && e.target !== anchor) close2(); }, { capture: true, once: false });
  // simpler: replace onDoc listener logic
  document.removeEventListener('mousedown', onDoc, true);
  const onDoc2 = (e) => { if (pinned && pop.isConnected && !pop.contains(e.target) && e.target !== anchor) close2(); };
  if (pinned) document.addEventListener('mousedown', onDoc2, true);
  // ensure removal cleans up
  const _rm = pop.remove.bind(pop);
  pop.remove = () => { ro.disconnect(); document.removeEventListener('mousedown', onDoc2, true); _rm(); };
  _helpPreview = pop;
  _helpPreviewOwner = anchor;
  return pop;
}

function helpBtn(cfg) {
  const btn = el('button', {
    class: 'help-btn',
    type: 'button',
    title: 'Ver ayuda',
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); showHelpPopover(cfg, btn, true); },
  }, '?');
  btn.addEventListener('mouseenter', () => showHelpPopover(cfg, btn, false));
  btn.addEventListener('mouseleave', _scheduleHidePreview);
  return btn;
}

function gifPlayer(src) {
  const canvas = el('canvas', { class: 'help-media help-gif-canvas' });
  const wrap = el('div', { class: 'help-media-wrap help-gif-wrap' }, canvas);
  const overlay = el('div', { class: 'help-gif-overlay' });
  const mkBtn = (cls, sym, title, onClick) => {
    const b = el('button', { class: 'help-gif-btn ' + cls, type: 'button', title }, sym);
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  };
  let frames = null; // [{bmp,dur(ms),t(ms)}]
  let total = 0;
  let time = 0;
  let paused = false;
  let raf = 0;
  let lastTs = 0;
  let frameIdx = 0;
  const ctx = () => canvas.getContext('2d');

  const draw = (idx) => {
    if (!frames?.length) return;
    frameIdx = ((idx % frames.length) + frames.length) % frames.length;
    const f = frames[frameIdx];
    if (canvas.width !== f.bmp.width || canvas.height !== f.bmp.height) {
      canvas.width = f.bmp.width; canvas.height = f.bmp.height;
    }
    ctx().drawImage(f.bmp, 0, 0);
  };
  const findFrame = (ms) => {
    if (!frames?.length) return 0;
    let t = ((ms % total) + total) % total;
    for (let i = 0; i < frames.length; i++) {
      if (t < frames[i].t + frames[i].dur) return i;
      // continue
    }
    return frames.length - 1;
  };
  const syncPlayBtn = () => { playBtn.textContent = paused ? '?' : '?'; playBtn.title = paused ? 'Reproducir' : 'Pausar'; };
  const setTime = (ms) => {
    if (!frames?.length) return;
    time = ((ms % total) + total) % total;
    draw(findFrame(time));
  };
  const step = (ts) => {
    if (!frames?.length) return;
    if (!lastTs) lastTs = ts;
    const dt = ts - lastTs;
    lastTs = ts;
    if (!paused) {
      time += dt;
      if (time >= total) time = total ? time % total : 0;
      const idx = findFrame(time);
      if (idx !== frameIdx) draw(idx);
    }
    raf = requestAnimationFrame(step);
  };

  const playBtn = mkBtn('help-gif-center', '?', 'Pausar', () => { paused = !paused; syncPlayBtn(); });
  const backBtn = mkBtn('help-gif-side help-gif-left', '? 2s', 'Retroceder 2 segundos', () => { setTime(time - 2000); });
  const fwdBtn = mkBtn('help-gif-side help-gif-right', '2s ?', 'Adelantar 2 segundos', () => { setTime(time + 2000); });
  overlay.append(backBtn, playBtn, fwdBtn);
  wrap.append(overlay);

  (async () => {
    try {
      const res = await fetch(src);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = await res.arrayBuffer();
      if (typeof ImageDecoder === 'undefined') throw new Error('ImageDecoder no disponible');
      const dec = new ImageDecoder({ data: buf, type: 'image/gif' });
      await dec.tracks.ready;
      const track = dec.tracks.selectedTrack;
      const count = track.frameCount;
      const out = [];
      let t = 0;
      for (let i = 0; i < count; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        const dur = (image.duration || 100000) / 1000; // us -> ms
        const bmp = await createImageBitmap(image);
        image.close();
        out.push({ bmp, dur, t });
        t += dur;
      }
      dec.close();
      frames = out;
      total = t || 1;
      draw(0);
      lastTs = 0;
      raf = requestAnimationFrame(step);
    } catch (err) {
      console.warn('[hint gif]', src, err);
      const img = el('img', { class: 'help-media', src, alt: 'Ayuda' });
      canvas.replaceWith(img);
      overlay.remove();
    }
  })();

  // stop animation when removed from DOM
  const obs = new MutationObserver(() => { if (!wrap.isConnected) { cancelAnimationFrame(raf); obs.disconnect(); frames?.forEach(f => f.bmp.close?.()); } });
  queueMicrotask(() => obs.observe(document.body, { childList: true, subtree: true }));
  return wrap;
}

export const section = (title, ...children) => {
  let cfg = null;
  if (children[0]?.__help) cfg = children.shift();
  const titleEl = el('div', { class: 'section-title' },
    el('span', { class: 'section-title-text' }, title),
    cfg ? helpBtn(cfg) : null);
  return el('div', { class: 'section' }, titleEl, ...children);
};
export const row = (label, ...inputs) => el('div', { class: 'row' }, el('span', { class: 'row-label' }, label), el('div', { class: 'row-inputs' }, ...inputs));
export const button = (label, onClick, cls = '', title = '') => el('button', { class: 'btn ' + cls, onclick: onClick, title }, label);
export const hint = (text) => el('div', { class: 'hint' }, text);

export function num(value, onChange, { step = 0.1, min, max } = {}) {
  const i = el('input', { type: 'number', step, min, max, value: round(Number(value) || 0) });
  i.addEventListener('change', () => { let v = parseFloat(i.value); if (isNaN(v)) v = 0; if (min !== undefined) v = Math.max(min, v); if (max !== undefined) v = Math.min(max, v); onChange(v); });
  return i;
}

export function text(value, onChange, { placeholder = '', live = false } = {}) {
  const i = el('input', { type: 'text', placeholder, value: value ?? '' });
  i.addEventListener(live ? 'input' : 'change', () => onChange(i.value));
  return i;
}

export function textarea(value, onChange, { rows = 3 } = {}) {
  const t = el('textarea', { rows, value: value ?? '' });
  t.addEventListener('change', () => onChange(t.value));
  return t;
}

export function color(value, onChange) {
  const i = el('input', { type: 'color', value: value || '#ffffff' });
  i.addEventListener('input', () => onChange(i.value, false));
  i.addEventListener('change', () => onChange(i.value, true));
  return i;
}

export function check(value, onChange, label = '') {
  const i = el('input', { type: 'checkbox', checked: !!value });
  i.addEventListener('change', () => onChange(i.checked));
  return label ? el('label', { class: 'check' }, i, label) : i;
}

// options: { valor: 'Etiqueta' } o [[valor, etiqueta]]
export function select(options, value, onChange) {
  const entries = Array.isArray(options) ? options : Object.entries(options);
  const s = el('select', {}, entries.map(([v, l]) => el('option', { value: v }, l)));
  s.value = value ?? '';
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

export function vec3(arr, onChange, opts = {}) {
  const v = [...arr];
  return el('div', { class: 'vec3' }, [0, 1, 2].map((i) => num(v[i], (n) => { v[i] = n; onChange([...v]); }, opts)));
}

export function slider(value, onChange, { min = 0, max = 1, step = 0.01 } = {}) {
  const out = el('span', { class: 'slider-val' }, round(value, 2));
  const i = el('input', { type: 'range', min, max, step, value });
  i.addEventListener('input', () => { out.textContent = round(+i.value, 2); onChange(+i.value, false); });
  i.addEventListener('change', () => onChange(+i.value, true));
  return el('div', { class: 'slider' }, i, out);
}

export function listItem(label, { active = false, onClick, onDblClick, icon = '', extra = null } = {}) {
  return el('div', { class: 'list-item' + (active ? ' active' : ''), onclick: onClick, ondblclick: onDblClick },
    icon ? el('span', { class: 'li-icon' }, icon) : null, el('span', { class: 'li-label' }, label), extra);
}

export function clear(node) { while (node.firstChild) node.firstChild.remove(); return node; }

// Desplegable con buscador: sin escribir se ven todas (en orden alfabético); al escribir, solo las que coinciden.
// options: [[valor, texto], …]  (las de valor vacío —«ninguna», «añadir…»— van siempre arriba)
export function searchSelect(options, value, onChange, { placeholder = 'Buscar…' } = {}) {
  const fixed = options.filter(([v]) => v === ''), rest = options.filter(([v]) => v !== '')
    .sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'es', { sensitivity: 'base', numeric: true }));
  const all = [...fixed, ...rest];
  const label = () => (all.find(([v]) => v === value) || all[0] || ['', ''])[1];
  const btn = el('button', { class: 'ssel', type: 'button', title: label() }, el('span', {}, label()), el('i', {}, '▾'));
  let pop = null;
  const close = () => { pop?.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (pop && !pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close(); };
  const pick = (v) => { value = v; btn.firstChild.textContent = label(); btn.title = label(); close(); onChange(v); };
  btn.onclick = () => {
    if (pop) return close();
    const inp = el('input', { type: 'search', placeholder, class: 'ssel-search' });
    const list = el('div', { class: 'ssel-list' });
    const draw = () => {
      list.innerHTML = '';
      const q = inp.value.trim().toLowerCase();
      const items = q ? rest.filter(([, l]) => String(l).toLowerCase().includes(q)) : all;
      for (const [v, l] of items) {
        const it = el('div', { class: 'ssel-item' + (v === value ? ' on' : '') }, l);
        it.onclick = () => pick(v);
        list.append(it);
      }
      if (!items.length) list.append(el('div', { class: 'ssel-empty' }, 'Nada coincide'));
    };
    inp.oninput = draw;
    inp.onkeydown = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter') { const q = inp.value.trim().toLowerCase(); const f = (q ? rest.filter(([, l]) => String(l).toLowerCase().includes(q)) : all)[0]; if (f) pick(f[0]); }
    };
    pop = el('div', { class: 'ssel-pop' }, inp, list);
    document.body.append(pop);
    const r = btn.getBoundingClientRect();
    const w = Math.max(r.width, 260), h = 300;
    pop.style.left = Math.min(r.left, innerWidth - w - 8) + 'px';
    pop.style.top = (r.bottom + h > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
    pop.style.width = w + 'px';
    draw();
    setTimeout(() => { inp.focus(); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, 0);
    document.addEventListener('pointerdown', outside, true);
  };
  return btn;
}
