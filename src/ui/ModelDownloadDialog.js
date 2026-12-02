// Descargas y búsqueda real de modelos dentro de 📦 Modelos (sin páginas ni ejemplos separados)
import { el, button, hint, clear } from './ui.js';
import { withLoading, withBadge } from './Loading.js';
import { Gallery } from '../engine/Gallery.js';
import { guessModelCategory, modelSearchLinks, modelWebSearchUrl } from '../engine/ModelSources.js';

const MODEL_EXT = new Set(['glb', 'gltf', 'fbx']);
const extOf = (name) => (String(name).split('?')[0].split('.').pop() || '').toLowerCase();

const openExternal = (url) => {
  if (window.egd?.openExternal) window.egd.openExternal(url);
  else window.open(url, '_blank', 'noopener');
};

function urlInfo(url) {
  try {
    const u = new URL(String(url).trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    const parts = u.pathname.split('/');
    let name = '';
    try { name = decodeURIComponent(parts[parts.length - 1] || ''); } catch { name = parts[parts.length - 1] || ''; }
    return { name, host: u.host };
  } catch { return null; }
}

export function openModelDownloadDialog(app) {
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal gallery-modal model-dl' });
  wrap.append(box);
  document.body.append(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });

  const status = el('span', { class: 'hint dl-status' }, '');
  const input = el('input', {
    type: 'search', class: 'gal-search',
    placeholder: 'Buscar modelos… o pegar un enlace directo .glb / .gltf / .fbx',
    style: { flex: '1', minWidth: '260px' },
  });
  const grid = el('div', { class: 'ms-grid' });
  const more = el('div', { class: 'ms-more' });
  const moreBtn = button('🌐 Ver más en el navegador', () => openExternal(modelWebSearchUrl(lastQuery)), 'small');
  moreBtn.disabled = true;
  let busy = false, searching = false, lastQuery = '';

  // Descarga directa (Electron) + importación + galería compartida con categoría y miniatura.
  const download = async (url, label, category) => {
    const info = urlInfo(url);
    if (!info) { status.textContent = 'Pon una URL directa que empiece por https://…'; return; }
    if (busy) return;
    busy = true;
    status.textContent = `Descargando «${label}»…`;
    try {
      if (!window.egd?.downloadAsset) throw new Error('La descarga directa necesita abrir el editor con Electron (npm start). Si estás en el navegador, descarga el archivo y usa «⬆ Importar modelo».');
      await withLoading('Descargando ' + label, async (L) => {
        await L.step('Descargando desde ' + info.host + '…', 0.12);
        const r = await window.egd.downloadAsset(url);
        const bytes = r?.data instanceof Uint8Array ? r.data : new Uint8Array(r?.data || []);
        const name = r?.name || info.name;
        const ext = extOf(name);
        if (!MODEL_EXT.has(ext)) throw new Error('El enlace no apunta a un archivo GLB, GLTF o FBX (' + (name || 'sin nombre') + '). Copia el enlace directo al archivo, no el de la página.');
        await L.step('Importando el modelo en el proyecto…', 0.55);
        const m = await app.editors.models.importBuffer({ name, ext, buffer: bytes.slice().buffer }, L);
        await app.shareModels?.();
        const cat = category || guessModelCategory(`${label} ${lastQuery}`);
        if (cat) await Gallery.update('model:' + m.id, { category: cat });
        await L.step('Listo', 1);
        await app.switchTab('models');
        app.editors.models.selectedId = m.id;
        app.editors.models.refresh();
        status.textContent = `«${m.name}» añadido a 📦 Modelos y a la galería compartida (${cat || 'sin categoría'})`;
        if (ext === 'gltf') status.textContent += ' · si este .gltf usa .bin o texturas aparte, impórtalos también desde 📦 Modelos (selecciona todos los archivos o una carpeta).';
        input.value = '';
      });
    } catch (e) {
      status.textContent = '⚠ ' + e.message;
      app.log('Descarga de modelo: ' + e.message, 'error');
    } finally { busy = false; }
  };

  const draw = (items) => {
    if (!items.length) {
      grid.append(el('p', { class: 'hint' }, 'No encontramos modelos. Prueba otra palabra (en inglés suele haber más: tree, car, chair, character…).'));
      return;
    }
    for (const r of items) {
      const thumb = r.thumb
        ? el('img', { class: 'ms-thumb', src: r.thumb, alt: r.name, loading: 'lazy' })
        : el('div', { class: 'ms-thumb empty' }, r.icon || '📦');
      const actions = el('div', { class: 'ms-actions' });
      if (r.download) actions.append(button('⬇ Descargar GLB', () => download(r.download, r.name), 'small primary'));
      if (r.page) actions.append(button(r.download ? '🌐 Ficha' : `🌐 Abrir en ${r.site}`, () => openExternal(r.page), 'small'));
      grid.append(el('div', { class: 'ms-card' },
        thumb,
        el('div', { class: 'ms-info' },
          el('b', { title: r.name }, r.name),
          el('span', {}, `${r.icon || '📦'} ${r.site} · ${r.format || '3D'}`),
          el('span', {}, `🏷 ${r.license || 'ver licencia'}${r.author ? ' · ' + r.author : ''}`)),
        actions));
    }
  };

  const drawMore = (q) => {
    clear(more);
    if (!q) return;
    more.append(el('span', { class: 'hint' }, '¿Quieres más modelos? Sigue buscando en:'));
    for (const s of modelSearchLinks(q)) more.append(button(`${s.icon} ${s.name}`, () => openExternal(s.url), 'small'));
  };

  const run = async (q) => {
    if (busy || searching) return;
    searching = true;
    status.textContent = q ? `Buscando «${q}» en las webs…` : 'Cargando destacados de cada web…';
    clear(grid);
    grid.append(el('div', { class: 'ms-wait' }, '⏳ Consultando webs y bajando miniaturas…'));
    try {
      if (!window.egd?.searchModels) throw new Error('La búsqueda en webs necesita abrir el editor con Electron (npm start).');
      const r = await withBadge('Buscando modelos en las webs…', () => window.egd.searchModels(q || '', { limit: 7 }), { key: 'model-search' });
      lastQuery = q || '';
      moreBtn.disabled = !lastQuery;
      drawMore(lastQuery);
      clear(grid);
      let items = r?.results || [];
      if (q) items = [...items].sort((a, b) => (b.download ? 1 : 0) - (a.download ? 1 : 0));
      draw(items);
      const errs = r?.errors?.length ? ' ⚠ No disponible ahora: ' + r.errors.join(' · ') : '';
      status.textContent = (q ? `${items.length} modelo(s) para «${q}»` : 'Destacados de cada web') + errs;
    } catch (e) {
      clear(grid);
      status.textContent = '⚠ ' + e.message;
      app.log('Búsqueda de modelos: ' + e.message, 'error');
    } finally { searching = false; }
  };

  const submit = () => {
    const v = input.value.trim();
    if (!v) return run('');
    const info = urlInfo(v);
    if (info) {
      if (MODEL_EXT.has(extOf(info.name))) download(v, info.name);
      else { openExternal(v); status.textContent = 'Abriendo la página: descarga el archivo y pega aquí el enlace directo al .glb, .gltf o .fbx.'; }
      return;
    }
    run(v);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });

  box.append(
    el('h2', {}, '🌐 Modelos 3D gratis'),
    el('p', { class: 'hint' }, 'Busca en varias webs a la vez o pega un enlace directo a un .glb/.gltf/.fbx. Al abrir aparecen destacados de cada web. Lo que descargues se guarda en 📦 Modelos y en la galería compartida de todos tus proyectos.'),
    el('div', { class: 'gal-top' }, input,
      button('🔎 Buscar', submit, 'small primary'),
      button('⬇ Descargar enlace', () => { const v = input.value.trim(); if (v) download(v, urlInfo(v)?.name || 'modelo'); else status.textContent = 'Pega primero un enlace directo al archivo.'; }, 'small')),
    hint('Se prefiere .glb (un archivo con todas las texturas). El .gltf también funciona: si trae .bin o texturas aparte, selecciónalos todos al importar (o importa la carpeta). Las licencias son orientativas: revisa la de cada modelo antes de publicar.'),
    grid,
    more,
    el('div', { class: 'gal-foot' }, status,
      el('div', { class: 'btn-row' }, moreBtn, button('Cerrar', close, 'small'))));

  run('');
}
