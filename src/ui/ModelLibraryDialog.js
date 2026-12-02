// Galería compartida de modelos: mismos modelos en todos los proyectos, con categorías y miniaturas
import { el, button, hint, select, clear } from './ui.js';
import { Gallery } from '../engine/Gallery.js';
import { modelCategories, addModelCategory } from '../engine/ModelSources.js';
import { addToProject } from './GalleryDialog.js';
import { withLoading, withBadge } from './Loading.js';

const fmtSize = (b) => (!b ? '' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const fmtDate = (t) => { try { return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

export function openModelLibraryDialog(app) {
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal gallery-modal model-lib' });
  wrap.append(box);
  document.body.append(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });

  let list = [], filter = 'all', query = '';
  const chips = el('div', { class: 'gal-chips' });
  const search = el('input', { type: 'search', class: 'gal-search', placeholder: 'Buscar modelo…', style: { flex: '1', minWidth: '180px' } });
  const grid = el('div', { class: 'ml-grid' });
  const status = el('span', { class: 'hint dl-status' }, '');
  const newCat = el('input', { type: 'text', class: 'gal-search', placeholder: 'Nueva categoría…', style: { width: '160px' } });
  search.oninput = () => { query = search.value.trim().toLowerCase(); draw(); };

  const cats = () => [...new Set([...modelCategories(), ...list.map((x) => x.category).filter(Boolean)])];

  const drawChips = () => {
    clear(chips);
    const mk = (k, label) => {
      const b = el('button', { class: 'gal-chip' + (filter === k ? ' on' : '') }, label);
      b.onclick = () => { filter = k; drawChips(); draw(); };
      chips.append(b);
    };
    mk('all', `Todos (${list.length})`);
    for (const c of cats()) {
      const n = list.filter((x) => x.category === c).length;
      if (n) mk(c, `${c} (${n})`);
    }
    const none = list.filter((x) => !x.category).length;
    if (none) mk('', `Sin categoría (${none})`);
  };

  const draw = () => {
    clear(grid);
    const opts = [['', 'Sin categoría'], ...cats().map((c) => [c, c])];
    const items = list.filter((x) => (filter === 'all' || (filter === '' ? !x.category : x.category === filter))
      && (!query || (x.name + ' ' + (x.from || '') + ' ' + (x.category || '')).toLowerCase().includes(query)))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
    if (!items.length) {
      grid.append(el('p', { class: 'hint' }, list.length ? 'No hay modelos con ese filtro.' : 'Todavía no hay modelos compartidos. Importa o descarga uno en esta pestaña y aparecerá aquí para todos tus proyectos.'));
      return;
    }
    for (const x of items) {
      const thumb = x.thumb
        ? el('img', { class: 'ml-thumb', src: x.thumb, alt: x.name })
        : el('div', { class: 'ml-thumb empty' }, '📦');
      const add = button('➕ Añadir al proyecto', async () => {
        add.disabled = true; add.textContent = 'Añadiendo…';
        try {
          const r = await addToProject(app, x);
          const id = r?.main?.id || x.gid.split(':').slice(1).join(':');
          if (app.project.models.some((o) => o.id === id)) { app.editors.models.selectedId = id; app.editors.models.refresh(); }
          status.textContent = `«${x.name}» añadido al proyecto`;
        } catch (e) {
          status.textContent = '⚠ ' + e.message;
          app.log('Galería de modelos: ' + e.message, 'error');
        } finally { add.disabled = false; add.textContent = '➕ Añadir al proyecto'; }
      }, 'small primary');
      const cat = select(opts, x.category || '', async (v) => {
        await withBadge('Guardando la categoría…', () => Gallery.update(x.gid, { category: v || '' }));
        status.textContent = `«${x.name}» → ${v || 'Sin categoría'}`;
        await reload();
      });
      const del = button('🗑', async () => {
        if (!confirm(`¿Quitar «${x.name}» de la galería? (No se borra de tus proyectos)`)) return;
        await withBadge('Quitando de la galería…', () => Gallery.remove(x.gid));
        await reload();
      }, 'small danger', 'Quitar de la galería');
      grid.append(el('div', { class: 'ml-card' },
        thumb,
        el('div', { class: 'ml-info' },
          el('b', {}, x.name),
          el('span', {}, '🏷 ' + (x.category || 'Sin categoría')),
          el('span', {}, [x.from ? 'de «' + x.from + '»' : '', fmtDate(x.date), fmtSize(x.size)].filter(Boolean).join(' · '))),
        el('div', { class: 'ml-actions' }, add, cat, del)));
    }
  };

  const reload = async () => {
    list = (await withBadge('Leyendo los modelos compartidos…', () => Gallery.list())).filter((x) => x.kind === 'model');
    drawChips();
    draw();
  };

  box.append(
    el('h2', {}, '🖼 Galería de modelos'),
    el('p', { class: 'hint' }, 'Los modelos que descargues o importes se guardan aquí y se pueden usar en cualquier otro proyecto. Cada tarjeta tiene su miniatura; organízalos cambiando su categoría.'),
    el('div', { class: 'gal-top' }, chips, search),
    el('div', { class: 'gal-top' }, newCat, button('+ Crear categoría', () => {
      if (!addModelCategory(newCat.value)) return (status.textContent = 'Pon un nombre de categoría nuevo');
      newCat.value = '';
      drawChips(); draw();
      status.textContent = 'Categoría creada';
    }, 'small')),
    grid,
    el('div', { class: 'gal-foot' }, status,
      el('div', { class: 'btn-row' },
        button('🔄 Compartir modelos del proyecto', async (e) => {
          const b = e.currentTarget;
          b.disabled = true; status.textContent = 'Guardando modelos en la galería…';
          const n = await withLoading('Compartiendo modelos', async (L) => {
            await L.step('Copiando los modelos al almacén compartido…', 0.3);
            const r = await app.shareModels();
            await L.step('Listo', 1);
            return r;
          });
          status.textContent = n ? `${n} modelo(s) guardado(s) en la galería` : 'Ya estaban todos en la galería';
          b.disabled = false;
          await reload();
        }, 'small'),
        button('Cerrar', close, 'small'))));

  reload();
  app.shareModels?.().then((n) => { if (n) reload(); });
}
