// Biblioteca de animaciones del proyecto: se importan una vez y las pueden usar todos los personajes.
// Cada animación es { id, name, assetId, ext, index, source } (index = número de clip dentro del archivo).
import { AssetStore } from './AssetStore.js';
import { ModelCache, extOf } from './ModelSystem.js';
import { uid } from './utils.js';
import { animGif, cachedGif } from './AnimPreview.js';

// Packs de animaciones libres (CC0): se descargan del repositorio de EGD
const REPO = 'https://raw.githubusercontent.com/jirohn/Easy-Game-Developer/main/library/animations/';
export const ANIM_PACKS = [
  { id: 'ual1', name: 'Universal Animation Library', author: 'Quaternius', license: 'CC0 (libre, también comercial)', count: 42, size: '7,6 MB',
    url: REPO + 'UAL1_Standard.glb', what: 'Andar, correr, agacharse, saltar, rodar, nadar, conducir, sentarse, bailar, pistola, espada, puñetazos, hechizos, golpes y muerte' },
  { id: 'ual2', name: 'Universal Animation Library 2', author: 'Quaternius', license: 'CC0 (libre, también comercial)', count: 42, size: '8,1 MB',
    url: REPO + 'UAL2_Standard.glb', what: 'Combos de espada, escudo, deslizarse, trepar, lanzar, granja, talar, zombi, llevar cosas, hablar por teléfono' },
];

const GENERIC = /^(mixamo\.com|take\s*0*\d*|armature\|?.*|action|animation|anim|default|unreal take|clip\d*)$/i;
const SKIP = /^a_?t_?pose$|^t-?pose$/i;
const stem = (n) => String(n).replace(/\.[^.]+$/, '');
const pretty = (s) => String(s).replace(/_Loop$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

export const libraryOf = (project) => (project.animations ??= []);
export const gifKey = (a) => `${a.assetId}#${a.index ?? 0}`;

// Añade un archivo (FBX, GLB, GLTF o ZIP) con una o varias animaciones. Devuelve las animaciones añadidas.
export async function addAnimFile(app, { name, buffer, source = 'archivo' }) {
  const P = app.project;
  const ext = extOf(name);
  if (!['fbx', 'glb', 'gltf', 'zip'].includes(ext)) throw new Error(`${name}: usa FBX, GLB, GLTF o ZIP`);
  const id = uid('ast');
  await AssetStore.put(id, buffer);
  P.assets ??= {};
  P.assets[id] = { name, ext, size: buffer.byteLength };
  let file;
  try { file = await ModelCache.loadFile(id, ext, app.getBuffer, P.assets); } catch (e) { delete P.assets[id]; AssetStore.remove(id); throw new Error(`${name}: no se pudo leer (${e.message})`); }
  const clips = file.clips || [];
  const added = [];
  const valid = clips.map((c, i) => [c, i]).filter(([c]) => !SKIP.test(c.name || '') && c.tracks?.length);
  valid.forEach(([c, i], k) => {
    const nm = !c.name || GENERIC.test(c.name) ? stem(name) + (valid.length > 1 ? ` ${k + 1}` : '') : pretty(c.name);
    added.push({ id: uid('anim'), name: nm, assetId: id, ext, index: i, source, duration: +c.duration.toFixed(2) });
  });
  if (!added.length) { delete P.assets[id]; AssetStore.remove(id); ModelCache.invalidateFile(id); throw new Error(`${name}: no trae animaciones`); }
  libraryOf(P).push(...added);
  ModelCache.setLibrary(P.animations);
  return added;
}

export async function addPack(app, pack, onStep = null) {
  if (libraryOf(app.project).some((a) => a.source === pack.id)) return [];
  await onStep?.(`Descargando ${pack.name} (${pack.size})…`, 0.15);
  const res = await fetch(pack.url);
  if (!res.ok) throw new Error('No se pudo descargar (HTTP ' + res.status + ')');
  const buf = await res.arrayBuffer();
  await onStep?.('Leyendo las animaciones…', 0.7);
  return addAnimFile(app, { name: pack.url.split('/').pop(), buffer: buf, source: pack.id });
}

// Quita una animación; si su archivo ya no lo usa nada, también el archivo
export function removeAnim(app, id) {
  const P = app.project;
  const a = libraryOf(P).find((x) => x.id === id);
  if (!a) return;
  P.animations = P.animations.filter((x) => x !== a);
  for (const m of P.models || []) {
    for (const [k, v] of Object.entries(m.anims || {})) if (v === 'lib:' + id) delete m.anims[k];
    if (m.combo) m.combo = m.combo.filter((v) => v !== 'lib:' + id);
    if (m.idles) { m.idles = m.idles.filter((v) => v !== 'lib:' + id); if (!m.idles.length) delete m.idles; }
  }
  if (!P.animations.some((x) => x.assetId === a.assetId)) {
    const { assets, ...rest } = P;
    if (!JSON.stringify(rest).includes(a.assetId)) { delete P.assets[a.assetId]; ModelCache.invalidateFile(a.assetId); }
  }
  ModelCache.setLibrary(P.animations);
}

// GIF de vista previa (se guarda para no repetirlo)
export async function previewGif(app, a) {
  const hit = await cachedGif(gifKey(a));
  if (hit) return hit;
  const file = await ModelCache.loadFile(a.assetId, a.ext, app.getBuffer, app.project.assets);
  const clip = file.clips?.[a.index ?? 0];
  if (!clip) return null;
  return animGif(gifKey(a), file.scene, clip);
}
