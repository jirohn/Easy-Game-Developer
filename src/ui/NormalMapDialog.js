// Generador de mapas de normales a partir de la textura de color de un material.
// Preview en vivo del normal y de la superficie iluminada, con controles típicos
// (relieve, suavizado, detalle, inversión y dirección/altura de la luz).
import { el, row, button, hint, slider, check, select } from './ui.js';

const PRESETS = {
  madera: { strength: 1.5, blur: 1, detail: 0.75 },
  piedra: { strength: 2.2, blur: 1, detail: 0.6 },
  tela: { strength: 0.7, blur: 0, detail: 0.9 },
  suave: { strength: 0.45, blur: 3, detail: 0.2 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Desenfoque de caja separable sobre una altura en escala de grises.
function blurHeight(src, w, h, r) {
  if (!r) return src.slice();
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[y * w + clamp(x + k, 0, w - 1)];
    tmp[y * w + x] = s / (2 * r + 1);
  }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[clamp(y + k, 0, h - 1) * w + x];
    out[y * w + x] = s / (2 * r + 1);
  }
  return out;
}

export function openNormalMapDialog({ getSource, onApply, name = 'normal.png' }) {
  const state = { strength: 1.4, blur: 1, detail: 0.7, invert: false, invertY: false, angle: 135, elevation: 45, size: 1024 };
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal normal-modal' });
  wrap.append(box);
  document.body.append(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });

  const srcC = el('canvas'), normC = el('canvas'), litC = el('canvas');
  const cell = (label, canvas) => el('div', { class: 'nm-cell' }, el('b', {}, label), canvas);
  const grid = el('div', { class: 'nm-grid' },
    cell('Textura original', srcC), cell('Normal map', normC), cell('Preview con luz', litC));
  const status = el('span', { class: 'hint', style: { margin: 0 } }, 'Calculando…');
  const use = button('✓ Usar como normal map', async () => {
    if (!normC.width) return;
    use.disabled = true; use.textContent = 'Guardando…';
    try {
      const blob = await new Promise((res) => normC.toBlob(res, 'image/png'));
      if (!blob) throw new Error('No se pudo convertir el normal map a PNG');
      await onApply({ blob, name });
      close();
    } catch (e) {
      status.textContent = '⚠ ' + e.message;
      use.disabled = false; use.textContent = '✓ Usar como normal map';
    }
  }, 'small primary');

  const setPreset = (p) => {
    Object.assign(state, PRESETS[p]);
    box.querySelector('.nm-controls')?.querySelectorAll('input[type=range]').forEach((i, k) => {
      i.value = [state.strength, state.blur, state.detail, state.angle, state.elevation][k] ?? i.value;
      i.dispatchEvent(new Event('input'));
    });
  };

  box.append(
    el('h2', {}, '✨ Crear normal map de la textura original'),
    grid,
    el('div', { class: 'nm-controls' },
      row('Relieve', slider(state.strength, (v) => { state.strength = v; renderSoon(); }, { min: 0.05, max: 5, step: 0.05 })),
      row('Suavizado', slider(state.blur, (v) => { state.blur = Math.round(v); renderSoon(); }, { min: 0, max: 6, step: 1 })),
      row('Detalle', slider(state.detail, (v) => { state.detail = v; renderSoon(); }, { min: 0, max: 1, step: 0.05 })),
      row('Dirección de la luz', slider(state.angle, (v) => { state.angle = v; renderSoon(); }, { min: 0, max: 360, step: 5 })),
      row('Altura de la luz', slider(state.elevation, (v) => { state.elevation = v; renderSoon(); }, { min: 0, max: 85, step: 5 })),
      row('', check(state.invert, (v) => { state.invert = v; renderSoon(); }, 'Invertir relieve')),
      row('', check(state.invertY, (v) => { state.invertY = v; renderSoon(); }, 'Invertir eje Y (DirectX)')),
      row('Tamaño', select([[512, '512 px (rápido)'], [1024, '1024 px'], [0, 'Original']], state.size, (v) => { state.size = +v; init(); })),
      el('div', { class: 'btn-row' },
        button('Madera', () => setPreset('madera'), 'small'),
        button('Piedra', () => setPreset('piedra'), 'small'),
        button('Tela', () => setPreset('tela'), 'small'),
        button('Suave', () => setPreset('suave'), 'small'))),
    el('p', { class: 'hint', style: { margin: '8px 0' } }, 'El relieve sale de la luminancia de la textura de color. La dirección y altura de la luz solo cambian el preview; «Invertir eje Y» adapta el mapa a motores que usan convención DirectX.'),
    el('div', { class: 'gal-foot' }, status, el('div', { class: 'btn-row' }, button('Cancelar', close, 'small'), use)));

  let src = null, W = 0, H = 0, lum = null, original = null, scheduled = false;
  const renderSoon = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; render(); });
  };

  async function init() {
    try {
      status.textContent = 'Leyendo la textura original…';
      const got = await getSource();
      if (!got?.image) { status.textContent = '⚠ El material no tiene textura de color de la que generar el normal map.'; return; }
      src = got;
      const iw = got.image.naturalWidth || got.image.width, ih = got.image.naturalHeight || got.image.height;
      if (!iw || !ih) { status.textContent = '⚠ La textura original todavía no está cargada.'; return; }
      const max = +state.size || Infinity;
      const scale = Math.min(1, max / Math.max(iw, ih));
      W = Math.max(1, Math.round(iw * scale)); H = Math.max(1, Math.round(ih * scale));
      for (const c of [srcC, normC, litC]) { c.width = W; c.height = H; }
      srcC.getContext('2d').drawImage(got.image, 0, 0, W, H);
      original = srcC.getContext('2d').getImageData(0, 0, W, H).data;
      lum = new Float32Array(W * H);
      for (let i = 0; i < lum.length; i++) {
        const r = original[i * 4] / 255, g = original[i * 4 + 1] / 255, b = original[i * 4 + 2] / 255;
        lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      got.revoke?.();
      render();
    } catch (e) { status.textContent = '⚠ ' + e.message; }
  }

  function render() {
    if (!lum || !W) return;
    const smooth = blurHeight(lum, W, H, state.blur);
    const h = new Float32Array(W * H);
    for (let i = 0; i < h.length; i++) h[i] = smooth[i] * (1 - state.detail) + lum[i] * state.detail;
    const normal = normC.getContext('2d').createImageData(W, H);
    const lit = litC.getContext('2d').createImageData(W, H);
    const a = state.angle * Math.PI / 180, e = state.elevation * Math.PI / 180;
    const Lx = Math.cos(a) * Math.cos(e), Ly = Math.sin(a) * Math.cos(e), Lz = Math.sin(e);
    const at = (x, y) => h[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      const sign = state.invert ? -1 : 1;
      let nx = -gx * state.strength * sign;
      let ny = gy * state.strength * sign * (state.invertY ? -1 : 1);
      const inv = 1 / Math.hypot(nx, ny, 1);
      nx *= inv; ny *= inv; const nz = inv;
      const i = y * W + x, p = i * 4;
      normal.data[p] = (nx * 0.5 + 0.5) * 255;
      normal.data[p + 1] = (ny * 0.5 + 0.5) * 255;
      normal.data[p + 2] = (nz * 0.5 + 0.5) * 255;
      normal.data[p + 3] = 255;
      const shade = 0.25 + 0.85 * Math.max(0, nx * Lx + ny * Ly + nz * Lz);
      lit.data[p] = clamp(original[p] * shade, 0, 255);
      lit.data[p + 1] = clamp(original[p + 1] * shade, 0, 255);
      lit.data[p + 2] = clamp(original[p + 2] * shade, 0, 255);
      lit.data[p + 3] = 255;
    }
    normC.getContext('2d').putImageData(normal, 0, 0);
    litC.getContext('2d').putImageData(lit, 0, 0);
    status.textContent = `${W}×${H} px · ${W * H >= 500000 ? 'preview reducido, el PNG se guarda a este tamaño' : 'listo'}`;
  }

  init();
  return { close };
}
