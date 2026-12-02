// Ventana de la Galería de EGD: lo creado en cualquier proyecto, listo para añadir al proyecto actual
import { el, button, check, hint } from './ui.js';
import { Gallery, GALLERY_KINDS, importEntry, galleryAuto, setGalleryAuto } from '../engine/Gallery.js';
import { withLoading, withBadge } from './Loading.js';

const fmtSize = (b) => (!b ? '' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const fmtDate = (t) => { try { return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

export function openGalleryDialog(app, { kind = 'all' } = {}) {
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal gallery-modal' });
  wrap.append(box);
  document.body.append(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });

  let filter = kind, query = '', list = [];
  const grid = el('div', { class: 'gal-grid' });
  const chips = el('div', { class: 'gal-chips' });
  const search = el('input', { type: 'search', placeholder: 'Buscar…', class: 'gal-search' });
  search.oninput = () => { query = search.value.trim().toLowerCase(); draw(); };
  const status = el('span', { class: 'hint' }, '');

  const inProject = (x) => {
    const id = x.gid.split(':').slice(1).join(':');
    const col = { character: 'characters', model: 'models', item: 'items', script: 'scripts', sound: 'sounds', anim: 'animations' }[x.kind];
    return col ? (app.project[col] || []).some((o) => o.id === id) : false;
  };

  const drawChips = () => {
    chips.innerHTML = '';
    const counts = {};
    for (const x of list) counts[x.kind] = (counts[x.kind] || 0) + 1;
    const mk = (k, label) => { const b = el('button', { class: 'gal-chip' + (filter === k ? ' on' : '') }, label); b.onclick = () => { filter = k; drawChips(); draw(); }; chips.append(b); };
    mk('all', `Todo (${list.length})`);
    for (const [k, v] of Object.entries(GALLERY_KINDS)) if (counts[k]) mk(k, `${v.icon} ${v.name} (${counts[k]})`);
  };

  const draw = () => {
    grid.innerHTML = '';
    const items = list.filter((x) => (filter === 'all' || x.kind === filter) && (!query || (x.name + ' ' + (x.from || '')).toLowerCase().includes(query)))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
    if (!items.length) {
      grid.append(el('p', { class: 'hint' }, list.length ? 'No hay nada con ese filtro.' : 'La galería está vacía. Guarda un proyecto (o pulsa «Guardar el proyecto en la galería») y todo lo que hayas creado aparecerá aquí.'));
      return;
    }
    for (const x of items) {
      const K = GALLERY_KINDS[x.kind] || { icon: '❔', one: x.kind };
      const here = inProject(x);
      const add = button(here ? '✓ Ya está' : '➕ Añadir', async () => {
        add.disabled = true; add.textContent = 'Añadiendo…';
        try { await addToProject(app, x); add.textContent = '✓ Añadido'; status.textContent = `«${x.name}» añadido al proyecto`; }
        catch (e) { add.disabled = false; add.textContent = '➕ Añadir'; alert('No se pudo añadir: ' + e.message); }
      }, here ? 'small' : 'small primary');
      if (here) add.disabled = true;
      const del = button('🗑', async () => {
        if (!confirm(`¿Quitar «${x.name}» de la galería? (No se borra de tus proyectos)`)) return;
        await withBadge('Quitando de la galería…', () => Gallery.remove(x.gid)); await reload();
      }, 'small danger', 'Quitar de la galería');
      grid.append(el('div', { class: 'gal-card' },
        el('div', { class: 'gal-icon' }, x.thumb ? el('img', { src: x.thumb, alt: '' }) : K.icon),
        el('div', { class: 'gal-info' },
          el('b', {}, x.name),
          el('span', {}, `${K.one}${x.from ? ' · de «' + x.from + '»' : ''}`),
          el('span', {}, [fmtDate(x.date), fmtSize(x.size)].filter(Boolean).join(' · '))),
        el('div', { class: 'gal-actions' }, add, del)));
    }
  };

  const reload = async () => { list = await withBadge('Leyendo la galería…', () => Gallery.list()); drawChips(); draw(); };

  box.append(
    el('h2', {}, '🗂 Galería de EGD'),
    el('p', { class: 'hint' }, 'Todo lo que creas se guarda aquí y lo puedes usar en cualquier proyecto: personajes (con sus modelos y animaciones), vehículos (con asientos, IK y modelo), objetos de la escena, modelos 3D, equipamiento, micro-códigos y sonidos.'),
    el('div', { class: 'gal-top' }, chips, search),
    grid,
    el('div', { class: 'gal-foot' },
      check(galleryAuto(), (v) => setGalleryAuto(v), 'Guardar en la galería automáticamente lo que crees'),
      el('div', { class: 'btn-row' },
        button('⬆ Guardar el proyecto en la galería', async (e) => {
          const b = e.currentTarget; b.disabled = true; status.textContent = 'Guardando…';
          const n = await withLoading('Guardando en la galería', async (L) => {
            await L.step('Copiando los archivos al almacén compartido…', 0.3);
            const r = await app.syncGallery(true);
            await L.step('Listo', 1);
            return r;
          });
          status.textContent = n ? `${n} cosas nuevas o cambiadas guardadas` : 'Ya estaba todo en la galería';
          b.disabled = false; reload();
        }, 'small'),
        Gallery.isDesktop() ? button('📁 Abrir carpeta', () => Gallery.openFolder(), 'small') : null,
        button('Cerrar', close, 'small'))),
    status);
  reload();
}

// Añade una entrada al proyecto actual (vehículos y objetos de escena se colocan en la Escena)
export async function addToProject(app, x) {
  return withLoading('Añadiendo al proyecto', async (L) => {
    await L.step('Copiando los archivos…', 0.25);
    const r = await importEntry(app.project, x.gid);
    await L.step('Colocando en el proyecto…', 0.7);
    if (r.entities?.length) {
      if (app.currentName !== 'scene') await app.switchTab('scene');
      app.editors.scene.placeEntities(r.entities, `Añadir «${x.name}» de la galería`);
    } else app.commit(`Añadir «${x.name}» de la galería`);
    app.loadModels();
    if (r.already) app.toast(`«${x.name}» ya estaba en el proyecto`);
    else app.toast(`«${x.name}» añadido${r.added > 1 ? ` (con ${r.added - 1} cosas que necesita)` : ''}`);
    if (app.current && 'lastRev' in app.current) { app.current.lastRev = -1; app.current.refresh?.(); app.current.renderPanels?.(); }
    await L.step('Listo', 1);
    return r;
  });
}

// Ventanita para poner nombre y guardar en la galería
export function askName(title, def, onOk) {
  const wrap = el('div', { class: 'modal-wrap' });
  const inp = el('input', { type: 'text', value: def, class: 'gal-search', style: { width: '100%' } });
  const ok = () => { const v = inp.value.trim() || def; wrap.remove(); onOk(v); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') wrap.remove(); });
  wrap.append(el('div', { class: 'modal', style: { width: 'min(420px, 92vw)' } },
    el('h2', {}, title), inp,
    hint('Se guarda con todo lo que necesita (modelos, animaciones, micro-códigos…) para usarlo en otros proyectos.'),
    el('div', { class: 'btn-row', style: { justifyContent: 'flex-end' } }, button('Cancelar', () => wrap.remove(), 'small'), button('⭐ Guardar', ok, 'small primary'))));
  document.body.append(wrap);
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}
