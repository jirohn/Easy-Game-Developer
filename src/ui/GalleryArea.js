// 🗂 Galería en un panel: todo lo del proyecto (y lo guardado en la galería de otros proyectos)
// en miniaturas. Arrastra cualquier cosa a la escena 3D y se coloca donde la sueltes:
//  modelo → objeto 3D · personaje → NPC · Part → pieza · equipo → recogible · sonido → sonido ambiente
//  imagen → cartel · micro-código / animación → se ponen al objeto sobre el que lo sueltes.
import * as THREE from 'three';
import { el } from './ui.js';
import { Gallery, GALLERY_KINDS, importEntry } from '../engine/Gallery.js';
import { BUILTIN_SOUNDS } from '../engine/AudioSystem.js';
import { ensureProjectParts, pickVariant } from '../engine/PartSystem.js';
import { createCharacter } from '../engine/ProjectData.js';
import { withLoading } from './Loading.js';

const CATS = {
  all: { icon: '✨', name: 'Todo' },
  model: { icon: '📦', name: 'Objetos 3D' },
  character: { icon: '🧍', name: 'Personajes' },
  part: { icon: '🧩', name: 'Parts' },
  item: { icon: '⚔️', name: 'Equipo' },
  sound: { icon: '🔊', name: 'Sonidos' },
  image: { icon: '🖼', name: 'Imágenes' },
  script: { icon: '⚡', name: 'Códigos' },
  anim: { icon: '🎞', name: 'Animaciones' },
  vehicle: { icon: '🚗', name: 'Vehículos' },
  prefab: { icon: '🧱', name: 'Grupos' },
};
const IMG = /^(png|jpe?g|webp|gif|svg)$/i;
const COL = { character: 'characters', model: 'models', item: 'items', script: 'scripts', sound: 'sounds', anim: 'animations' };

export function mountGalleryArea(app) {
  const st = { cat: 'all', q: '', global: [], globalLoaded: false, urls: new Map(), thumbs: new Map() };
  let root = null;

  const loadGlobal = async () => {
    try { st.global = (await Gallery.list()) || []; } catch { st.global = []; }
    st.globalLoaded = true;
    for (const x of st.global) if (x.kind === 'model' && x.thumb) st.thumbs.set(x.gid.slice(6), x.thumb);
    if (root?.isConnected) draw();
  };

  const imgUrl = (id) => {
    if (st.urls.has(id)) return st.urls.get(id);
    st.urls.set(id, '');
    const meta = app.project.assets?.[id];
    app.getBuffer(id, meta).then((buf) => {
      if (!buf) return;
      const ext = (meta?.ext || 'png').toLowerCase();
      st.urls.set(id, URL.createObjectURL(new Blob([buf], { type: ext === 'svg' ? 'image/svg+xml' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext) })));
      if (root?.isConnected) draw();
    }).catch(() => {});
    return '';
  };

  // Lo que se ve: primero lo del proyecto, luego lo de la galería global que aún no está aquí
  const entries = () => {
    const P = app.project, out = [];
    for (const m of P.models || []) out.push({ cat: m.kind === 'character' ? 'character' : 'model', src: 'project', id: m.id, name: m.name, icon: m.kind === 'character' ? '🧍' : '📦', thumb: st.thumbs.get(m.id), model: m });
    for (const c of P.characters || []) if (!c.modelId || !(P.models || []).some((m) => m.id === c.modelId)) out.push({ cat: 'character', src: 'project', id: 'chr:' + c.id, name: c.name, icon: '🧍', character: c });
    for (const p of ensureProjectParts(P)) if (p.active !== false) out.push({ cat: 'part', src: 'project', id: p.id, name: p.name, icon: '🧩', part: p });
    for (const it of P.items || []) out.push({ cat: 'item', src: 'project', id: it.id, name: it.name, icon: { weapon: '⚔️', consumable: '🧪', tool: '⛏' }[it.category] || '⚔️', item: it });
    for (const s of [...(P.sounds || []), ...BUILTIN_SOUNDS]) out.push({ cat: 'sound', src: 'project', id: s.id, name: s.name, icon: s.kind === 'music' ? '🎼' : '🔊', sound: s });
    for (const [id, a] of Object.entries(P.assets || {})) if (IMG.test(a?.ext || '')) out.push({ cat: 'image', src: 'project', id, name: a.name || id, icon: '🖼', image: id });
    for (const s of P.scripts || []) out.push({ cat: 'script', src: 'project', id: s.id, name: s.name, icon: '⚡', script: s });
    for (const a of P.animations || []) out.push({ cat: 'anim', src: 'project', id: a.id, name: a.name, icon: '🎞', anim: a });
    for (const x of st.global) {
      const id = x.gid.split(':').slice(1).join(':');
      const col = COL[x.kind];
      if (col && (P[col] || []).some((o) => o.id === id)) continue;
      out.push({ cat: CATS[x.kind] ? x.kind : 'prefab', src: 'gallery', id: x.gid, name: x.name, icon: GALLERY_KINDS[x.kind]?.icon || '❔', thumb: x.thumb, entry: x });
    }
    return out;
  };

  const draw = () => {
    if (!root) return;
    if (!app.project) { root.replaceChildren(el('div', { class: 'area-empty' }, 'Abre o crea un proyecto.')); return; }
    const all = entries();
    const counts = {};
    for (const x of all) counts[x.cat] = (counts[x.cat] || 0) + 1;
    const search = el('input', { type: 'search', class: 'gal-search', placeholder: 'Buscar en la galería…', value: st.q });
    search.oninput = () => { st.q = search.value; drawGrid(); };
    const chips = el('div', { class: 'ga-chips' });
    for (const [k, c] of Object.entries(CATS)) {
      if (k !== 'all' && !counts[k]) continue;
      chips.append(el('button', { class: 'ga-chip' + (st.cat === k ? ' on' : ''), title: c.name, onclick: () => { st.cat = k; draw(); } }, `${c.icon} ${k === 'all' ? c.name : c.name + ' ' + counts[k]}`));
    }
    const grid = el('div', { class: 'ga-grid' });
    const drawGrid = () => {
      const q = st.q.trim().toLowerCase();
      const items = all.filter((x) => (st.cat === 'all' || x.cat === st.cat) && (!q || (x.name || '').toLowerCase().includes(q)));
      grid.replaceChildren(...(items.length ? items.map(card) : [el('div', { class: 'area-empty' }, all.length ? 'Nada con ese filtro.' : 'Aún no hay nada. Importa modelos, sonidos o imágenes y aparecerán aquí.')]));
    };
    root.replaceChildren(
      el('div', { class: 'ga-top' }, search),
      chips,
      el('div', { class: 'hint', style: { margin: '0 0 6px' } }, '👉 Arrastra cualquier cosa a la escena 3D. Los ⚡ códigos y 🎞 animaciones, suéltalos encima de un objeto.'),
      grid);
    drawGrid();
  };

  const card = (x) => {
    const thumb = x.image ? imgUrl(x.image) : x.thumb;
    const c = el('div', { class: 'ga-item', title: `${x.name}${x.src === 'gallery' ? ' · 🌐 de otro proyecto (se copia al soltarlo)' : ''}` },
      el('div', { class: 'ga-thumb' }, thumb ? el('img', { src: thumb, alt: '', draggable: 'false' }) : x.icon),
      el('div', { class: 'ga-name' }, x.name),
      x.src === 'gallery' ? el('span', { class: 'ga-badge' }, '🌐') : null);
    c.addEventListener('pointerdown', (e) => startDrag(e, x, c));
    return c;
  };

  // ---------- arrastrar (ratón y dedo) ----------
  const overTimeline = (ev) => { const t = document.elementFromPoint(ev.clientX, ev.clientY); return !!(t && t.closest?.('.cine-body')); };
  const startDrag = (e, x, node) => {
    if (e.button && e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    let ghost = null;
    const vp = document.getElementById('viewport');
    const overVp = (ev) => { const t = document.elementFromPoint(ev.clientX, ev.clientY); return !!(t && vp?.contains(t)); };
    const move = (ev) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        ghost = el('div', { class: 'ga-ghost' }, `${x.icon} ${x.name}`);
        document.body.append(ghost);
        node.classList.add('dragging');
      }
      ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px';
      vp?.classList.toggle('ga-over', overVp(ev));
      document.querySelectorAll('.cine-body').forEach((b) => b.classList.toggle('ga-over', overTimeline(ev) && x.cat === 'sound'));
      ev.preventDefault();
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      vp?.classList.remove('ga-over'); document.querySelectorAll('.cine-body').forEach((b) => b.classList.remove('ga-over')); node.classList.remove('dragging');
      if (!ghost) return;
      ghost.remove();
      if (ev.type !== 'pointerup') return;
      if (x.cat === 'sound' && overTimeline(ev)) { dropToTimeline(x, ev).catch((err) => { console.warn(err); app.toast?.('No se pudo añadir: ' + err.message); }); return; }
      if (overVp(ev)) drop(x, ev).catch((err) => { console.warn(err); app.toast?.('No se pudo colocar: ' + err.message); });
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  // 🔊 soltar un sonido/música sobre la línea de tiempo de la Historia (crea un clip en ese momento)
  const dropToTimeline = async (x, ev) => {
    let sound = x.sound;
    if (!sound && x.src === 'gallery') {
      const r = await withLoading('Añadiendo de la galería', async (L) => { await L.step('Copiando el sonido…', 0.3); return importEntry(app.project, x.entry.gid); });
      app.loadModels?.();
      sound = r.main;
    }
    if (!sound) { app.toast?.('No se pudo leer el sonido'); return; }
    const cine = app.editors.story?.cine;
    if (!cine?.open) { app.toast?.('Abre una cinemática en la Historia para soltar música o sonidos en su línea de tiempo'); return; }
    if (!cine.dropSound(sound, ev.clientX)) app.toast?.('No se pudo añadir a la línea de tiempo');
    draw();
  };

  // Punto del suelo/objeto bajo el ratón y entidad que hay debajo
  const under = (scene, ev) => {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(app.engine.pointer(ev), scene.camera);
    let entityId = null, point = null;
    for (const h of ray.intersectObjects([...scene.objects.values()], true)) {
      let o = h.object;
      while (o && !o.userData.entityId) o = o.parent;
      if (o && o.visible !== false) { entityId = o.userData.entityId; point = h.point; break; }
    }
    const t = ray.intersectObjects([...scene.terrain.meshes, ...(scene.terrain.paths?.meshes || [])], false)[0];
    if (t && (!point || t.distance < point.distanceTo(ray.ray.origin))) point = t.point;
    return { point, entityId };
  };

  const drop = async (x, ev) => {
    const inScene = app.currentName === 'scene';
    if (!inScene) await app.switchTab('scene');
    const S = app.editors.scene;
    const hit = inScene ? under(S, ev) : { point: null, entityId: null };
    const at = (fn) => {   // coloca en el punto donde se soltó (si no, en el centro de la vista)
      if (!hit.point) return fn();
      const orig = S.placementPoint;
      S.placementPoint = () => hit.point.clone();
      try { return fn(); } finally { S.placementPoint = orig; }
    };
    const target = hit.entityId ? app.project.entities.find((e) => e.id === hit.entityId) : null;

    // de otro proyecto: primero se copia al proyecto
    if (x.src === 'gallery') {
      const r = await withLoading('Añadiendo de la galería', async (L) => { await L.step('Copiando los archivos…', 0.3); return importEntry(app.project, x.entry.gid); });
      app.loadModels?.();
      if (r.entities?.length) { at(() => S.placeEntities(r.entities, `Añadir «${x.name}» de la galería`)); return; }
      const main = r.main;
      if (!main) { app.commit(`Añadir «${x.name}»`); return; }
      const k = x.entry.kind;
      const local = k === 'model' ? { cat: main.kind === 'character' ? 'character' : 'model', model: main, name: main.name }
        : k === 'character' ? { cat: 'character', character: main, name: main.name }
        : k === 'item' ? { cat: 'item', item: main, name: main.name }
        : k === 'sound' ? { cat: 'sound', sound: main, name: main.name }
        : k === 'script' ? { cat: 'script', script: main, name: main.name }
        : k === 'anim' ? { cat: 'anim', anim: main, name: main.name } : null;
      if (!local) { app.commit(`Añadir «${x.name}»`); draw(); return; }
      x = local;
    }

    switch (x.cat) {
      case 'model':
        at(() => S.addEntity('model', { name: x.model.name, modelId: x.model.id, anim: 'idle' }));
        break;
      case 'character': {
        let c = x.character;
        if (!c) {
          c = app.project.characters.find((y) => y.modelId === x.model.id);
          if (!c) { c = createCharacter(x.model.name); c.modelId = x.model.id; app.project.characters.push(c); }
        }
        at(() => S.addEntity('npc', { name: c.name, characterId: c.id }));
        break;
      }
      case 'part':
        at(() => S.addBuild(x.part.id, x.part.id, pickVariant(x.part)));
        break;
      case 'item':
        at(() => S.addEntity('pickup', { name: x.item.name, itemId: x.item.id }));
        break;
      case 'sound':
        at(() => S.addEntity('sound', { name: '🔊 ' + x.sound.name, sound: { ref: x.sound.id, volume: 1, distance: 18, loop: true, autoplay: true } }));
        break;
      case 'image': {
        const meta = app.project.assets?.[x.image];
        at(() => S.addEntity('primitive', { name: '🖼 ' + (meta?.name || 'Imagen').replace(/\.[^.]+$/, ''), shape: 'card', texture: x.image, color: '#ffffff', scale: [2, 1.5, 1] }));
        break;
      }
      case 'script': {
        if (!target) { app.toast?.('Suelta el ⚡ micro-código encima de un objeto de la escena'); return; }
        target.scripts ??= [];
        if (target.scripts.some((s) => s.scriptId === x.script.id)) { app.toast?.(`«${target.name}» ya tiene «${x.script.name}»`); S.select(target.id); return; }
        target.scripts.push({ scriptId: x.script.id, params: {} });
        app.commit(`Micro-código «${x.script.name}» en «${target.name}»`);
        S.select(target.id);
        app.toast?.(`⚡ «${x.script.name}» añadido a «${target.name}»`);
        break;
      }
      case 'anim': {
        const model = target && (target.type === 'model' ? app.project.models?.find((m) => m.id === target.modelId)
          : target.type === 'npc' ? app.project.models?.find((m) => m.id === app.project.characters?.find((c) => c.id === target.characterId)?.modelId) : null);
        if (!model) { app.toast?.('Suelta la 🎞 animación encima de un modelo 3D o un personaje de la escena'); return; }
        const slot = (x.anim.name || 'anim').trim();
        model.anims ??= {};
        model.anims[slot] = 'lib:' + x.anim.id;
        if (target.type === 'model') target.anim = slot;
        app.commit(`Animación «${slot}» en «${target.name}»`);
        app.loadModels?.();
        S.rebuildObject?.(target);
        S.select(target.id);
        app.toast?.(target.type === 'model' ? `🎞 «${target.name}» ahora hace «${slot}»` : `🎞 «${slot}» añadida a ${model.name} (úsala con self.play('${slot}') o en sus reglas de animación)`);
        break;
      }
      default:
        app.toast?.('Esto no se puede colocar en la escena');
    }
    draw();
  };

  app.areas.register('gallery', (node) => {
    root = node;
    draw();
    if (!st.globalLoaded) loadGlobal();
  });
  // al cambiar de proyecto o guardar cosas nuevas, se repinta si está a la vista
  let t = 0;
  app.galleryArea = {
    refresh: () => { st.globalLoaded = false; if (root?.isConnected) { draw(); loadGlobal(); } },
    // tras un cambio en el proyecto (importar, crear…) se repinta un poco después, si se ve
    changed: () => { clearTimeout(t); t = setTimeout(() => { if (root?.isConnected && !app.playing) draw(); }, 600); },
  };
}
