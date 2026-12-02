// 🎞 Biblioteca de animaciones: las animaciones del proyecto, con su GIF, listas para cualquier personaje.
// Se llenan arrastrando archivos (FBX/GLB/ZIP, p. ej. de Mixamo), con packs libres o abriendo Mixamo dentro de EGD.
import { el, button, hint, select } from './ui.js';
import { withLoading } from './Loading.js';
import { ANIM_PACKS, addAnimFile, addPack, removeAnim, previewGif, libraryOf } from '../engine/AnimLibrary.js';
import { ANIM_SLOTS, ModelCache } from '../engine/ModelSystem.js';

const SRC = { mixamo: '🧍 Mixamo', archivo: '📂 Archivo', galeria: '🗂 Galería', ual1: '🧸 Quaternius', ual2: '🧸 Quaternius' };

export function openAnimLibrary(app, model = null) {
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal anim-lib' });
  wrap.append(box);
  document.body.append(wrap);
  const close = () => { obs.disconnect(); unsub(); wrap.remove(); };
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  let query = '';
  const grid = el('div', { class: 'anim-grid' });
  const status = el('span', { class: 'hint' });
  const search = el('input', { type: 'search', placeholder: 'Buscar animación…', class: 'gal-search' });
  search.oninput = () => { query = search.value.trim().toLowerCase(); draw(); };
  const isChar = model && model.kind === 'character';

  // los GIF se hacen al verse la tarjeta (uno detrás de otro)
  const obs = new IntersectionObserver((ents) => {
    for (const e of ents) {
      if (!e.isIntersecting || e.target.dataset.done) continue;
      e.target.dataset.done = '1';
      const a = libraryOf(app.project).find((x) => x.id === e.target.dataset.id);
      if (a) previewGif(app, a).then((url) => { if (url) e.target.src = url; else e.target.classList.add('fail'); }).catch(() => e.target.classList.add('fail'));
    }
  }, { root: grid, rootMargin: '200px' });

  const changed = (label) => {
    ModelCache.setLibrary(app.project.animations);
    for (const m of app.project.models || []) ModelCache.invalidate(m.id);
    app.commit(label);
    app.loadModels();
    if (app.current && 'lastRev' in app.current) { app.current.lastRev = -1; app.current.renderPanels?.(); }
  };

  const draw = () => {
    obs.disconnect();
    grid.innerHTML = '';
    const lib = libraryOf(app.project);
    const items = lib.filter((a) => !query || (a.name + ' ' + (SRC[a.source] || '')).toLowerCase().includes(query));
    if (!items.length) {
      grid.append(el('p', { class: 'hint' }, lib.length ? 'Ninguna con ese nombre.' : 'Todavía no hay animaciones. Arrastra aquí archivos FBX o GLB (por ejemplo de Mixamo), descarga un pack gratis o abre Mixamo.'));
      return;
    }
    for (const a of items) {
      const img = el('img', { class: 'anim-gif', alt: a.name, 'data-id': a.id });
      obs.observe(img);
      const used = (app.project.models || []).filter((m) => Object.values(m.anims || {}).includes('lib:' + a.id)).length;
      const use = isChar ? select([['', `Usar en «${model.name}» como…`], ...Object.entries(ANIM_SLOTS)], '', (slot) => {
        if (!slot) return;
        model.anims ??= {};
        model.anims[slot] = 'lib:' + a.id;
        changed('Usar animación de la biblioteca');
        app.toast(`«${a.name}» es ahora «${ANIM_SLOTS[slot]}» de ${model.name}`);
        draw();
      }) : null;
      grid.append(el('div', { class: 'anim-card' }, img,
        el('b', { title: a.name }, a.name),
        el('span', { class: 'hint' }, `${SRC[a.source] || a.source}${a.duration ? ` · ${a.duration} s` : ''}${used ? ` · usada en ${used}` : ''}`),
        use,
        button('🗑', () => {
          if (!confirm(`¿Quitar «${a.name}» de la biblioteca?${used ? ' Los personajes que la usan dejarán de tenerla.' : ''}`)) return;
          removeAnim(app, a.id); changed('Quitar animación'); draw();
        }, 'small danger', 'Quitar de la biblioteca')));
    }
    status.textContent = `${lib.length} animaciones en el proyecto`;
  };

  const importFiles = async (files) => {
    let n = 0, fail = [];
    await withLoading('Añadiendo animaciones', async (L) => {
      let i = 0;
      for (const f of files) {
        i++;
        await L.step(`Leyendo ${f.name} (${i}/${files.length})…`, i / (files.length + 1));
        try { n += (await addAnimFile(app, { name: f.name, buffer: await f.arrayBuffer(), source: 'archivo' })).length; } catch (e) { fail.push(e.message); }
      }
    });
    if (n) changed(`Añadir ${n} animaciones`);
    app.toast(n ? `${n} animaciones añadidas a la biblioteca` : 'No se añadió ninguna animación');
    for (const f of fail) app.log(f, 'warn');
    draw();
  };

  const fileIn = el('input', { type: 'file', multiple: true, accept: '.fbx,.glb,.gltf,.zip', style: { display: 'none' } });
  fileIn.onchange = () => { if (fileIn.files.length) importFiles([...fileIn.files]); fileIn.value = ''; };
  box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drop'); });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('drop'); const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) importFiles(fs); });

  const packsBox = el('div', { class: 'anim-packs hidden' });
  const drawPacks = () => {
    packsBox.innerHTML = '';
    for (const p of ANIM_PACKS) {
      const have = libraryOf(app.project).some((a) => a.source === p.id);
      const b = button(have ? '✓ Ya está' : `⬇ Descargar (${p.size})`, async () => {
        b.disabled = true;
        try {
          const added = await withLoading('Descargando animaciones', (L) => addPack(app, p, (t, x) => L.step(t, x)));
          if (added.length) { changed(`Añadir pack ${p.name}`); app.toast(`${added.length} animaciones de ${p.author} añadidas`); }
          drawPacks(); draw();
        } catch (e) { b.disabled = false; app.toast('No se pudo descargar: ' + e.message); }
      }, have ? 'small' : 'small primary');
      if (have) b.disabled = true;
      packsBox.append(el('div', { class: 'anim-pack' },
        el('div', {}, el('b', {}, `${p.name} · ${p.author}`), el('div', { class: 'hint' }, `${p.count} animaciones · ${p.license}`), el('div', { class: 'hint' }, p.what)), b));
    }
  };
  drawPacks();

  const mixamoBtn = window.egd?.mixamo ? button('🧍 Abrir Mixamo', () => {
    window.egd.mixamo.open();
    app.toast('Entra con tu cuenta de Adobe en Mixamo y descarga las animaciones (FBX): entran solas en la biblioteca');
  }, 'small', 'Mixamo dentro de EGD: lo que descargues se añade a la biblioteca') : null;
  // descargas de Mixamo mientras la ventana está abierta
  const onAdded = () => draw();
  window.addEventListener('egd-anim-added', onAdded);
  const unsub = () => window.removeEventListener('egd-anim-added', onAdded);

  box.append(
    el('h2', {}, '🎞 Biblioteca de animaciones'),
    el('p', { class: 'hint' }, 'Las animaciones de aquí las pueden usar todos los personajes del proyecto, sin importarlas otra vez: aparecen con 🎞 en las listas de animaciones de cada modelo. Se adaptan solas a cada esqueleto (Mixamo, Unreal, Blender…).'),
    el('div', { class: 'gal-top' }, search,
      el('div', { class: 'btn-row' },
        button('📂 Añadir archivos', () => fileIn.click(), 'small primary', 'FBX, GLB o ZIP con animaciones (por ejemplo, las que bajes de Mixamo)'),
        button('🎁 Packs gratis', () => packsBox.classList.toggle('hidden'), 'small', 'Animaciones libres listas para descargar'),
        mixamoBtn)),
    packsBox, fileIn, grid,
    el('div', { class: 'gal-foot' }, status, button('Cerrar', close, 'small')));
  draw();
}
