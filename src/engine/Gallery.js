// Galería de EGD: todo lo que creas (personajes, vehículos, objetos de la escena, modelos 3D, equipamiento,
// micro-códigos y sonidos) se guarda aquí y se puede usar en cualquier otro proyecto.
// En la app de escritorio vive en la carpeta de datos de EGD; en el navegador, en IndexedDB.
import { AssetStore } from './AssetStore.js';
import { PRESET_SCRIPTS } from './presets.js';
import { uid } from './utils.js';
import { ModelCache } from './ModelSystem.js';
import { renderModelThumb } from './ModelThumb.js';
import { cachedGif } from './AnimPreview.js';
import { gifKey } from './AnimLibrary.js';

export const GALLERY_KINDS = {
  character: { icon: '🧍', name: 'Personajes', one: 'personaje' },
  vehicle: { icon: '🚗', name: 'Vehículos', one: 'vehículo' },
  prefab: { icon: '🧱', name: 'Objetos de escena', one: 'grupo de objetos' },
  model: { icon: '📦', name: 'Modelos 3D', one: 'modelo 3D' },
  item: { icon: '⚔️', name: 'Equipamiento', one: 'objeto de equipo' },
  script: { icon: '⚡', name: 'Micro-códigos', one: 'micro-código' },
  sound: { icon: '🎵', name: 'Sonidos', one: 'sonido' },
  anim: { icon: '🎞', name: 'Animaciones', one: 'animación' },
};

const PRESET_IDS = new Set(PRESET_SCRIPTS.map((p) => p.id));
const AUTO_KEY = 'egd-gallery-auto';
export const galleryAuto = () => { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch { return true; } };
export const setGalleryAuto = (on) => { try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* nada */ } };

// ---------- almacenamiento ----------
let dbp = null;
function idb() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('egd-gallery', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => {
  const d = await idb();
  return new Promise((res, rej) => { const t = d.transaction('items', mode); const q = fn(t.objectStore('items')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); });
};
const E = () => window.egd?.gallery;

const store = {
  async list() {
    if (E()) return (await E().list()) || [];
    const all = (await tx('readonly', (s) => s.getAll())) || [];
    return all.map(({ data, ...h }) => h);
  },
  async get(gid) { return E() ? E().get(gid) : tx('readonly', (s) => s.get(gid)); },
  async put(entry, assets) {
    if (E()) return E().put(entry, assets);
    // en el navegador los archivos ya están en el almacén común (IndexedDB)
    for (const a of assets) await AssetStore.put(a.id, a.data.buffer.slice(a.data.byteOffset, a.data.byteOffset + a.data.byteLength));
    return tx('readwrite', (s) => s.put(entry, entry.gid));
  },
  async hasAssets(list) {
    if (E()) return E().hasAssets(list);
    const out = [];
    for (const a of list) { try { await AssetStore.get(a.id); out.push(a.id); } catch { /* falta */ } }
    return out;
  },
  async asset(id, ext) {
    if (E()) { const u8 = await E().asset(id, ext); return u8 ? u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) : null; }
    try { return await AssetStore.get(id); } catch { return null; }
  },
  async remove(gid) { return E() ? E().remove(gid) : tx('readwrite', (s) => s.delete(gid)); },
  async update(gid, patch) {
    const e = await store.get(gid);
    if (!e) return null;
    const next = { ...e, ...patch };
    await store.put(next, []);
    return next;
  },
};

export const Gallery = {
  list: () => store.list(),
  get: (gid) => store.get(gid),
  remove: (gid) => store.remove(gid),
  update: (gid, patch) => store.update(gid, patch),
  openFolder: () => E()?.folder(),
  isDesktop: () => !!E(),
};

// ---------- empaquetar ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const COLS = ['models', 'characters', 'items', 'scripts', 'sounds', 'animations'];

// Todo lo que necesita "root" para funcionar en otro proyecto (modelos, personajes, scripts… y sus archivos)
export function collectDeps(project, root) {
  const deps = { models: [], characters: [], items: [], scripts: [], sounds: [], animations: [] };
  const assets = {};
  let text = JSON.stringify(root), changed = true;
  while (changed) {
    changed = false;
    for (const c of COLS) {
      for (const o of project[c] || []) {
        if (!o?.id || deps[c].includes(o) || (c === 'scripts' && PRESET_IDS.has(o.id))) continue;
        if (o === root || text.includes('"' + o.id + '"')) { if (o !== root) { deps[c].push(o); text += JSON.stringify(o); changed = true; } }
      }
    }
  }
  for (const [id, meta] of Object.entries(project.assets || {})) if (text.includes('"' + id)) assets[id] = { name: meta.name, ext: meta.ext, size: meta.size };
  return { deps: Object.fromEntries(Object.entries(deps).map(([k, v]) => [k, clone(v)])), assets };
}

// Entrada de la galería para un objeto del proyecto
export function makeEntry(project, kind, data, { gid, name } = {}) {
  const { deps, assets } = collectDeps(project, data);
  const body = JSON.stringify({ data, deps });
  const { id: _i, ...rest } = data || {};
  return {
    gid: gid || kind + ':' + (data.id || uid('g')), kind, name: name || data.name || GALLERY_KINDS[kind].one,
    from: project.name || '', date: Date.now(), hash: hash(body), content: kind + ':' + hash(JSON.stringify({ ...rest, deps })),
    assets, size: Object.values(assets).reduce((a, m) => a + (m.size || 0), 0), data: clone(data), deps,
  };
}

// Guarda una entrada (con sus archivos). Devuelve false si ya estaba igual.
export async function saveEntry(entry, getBuffer, index = null, force = false) {
  const list = index || await store.list();
  const old = list.find((x) => x.gid === entry.gid);
  if (!force && old && old.hash === entry.hash) return false;
  // lo mismo ya guardado desde otro proyecto (por ejemplo el personaje por defecto): no se repite
  if (!force && !old && list.some((x) => x.content === entry.content)) return false;
  const want = Object.entries(entry.assets).map(([id, m]) => ({ id, ext: m.ext }));
  const have = new Set(await store.hasAssets(want));
  const files = [];
  for (const a of want) {
    if (have.has(a.id)) continue;
    try { const b = await getBuffer(a.id); files.push({ id: a.id, ext: a.ext, data: new Uint8Array(b) }); } catch { /* sin archivo: se guarda igual */ }
  }
  await store.put(entry, files);
  if (index) { const i = index.findIndex((x) => x.gid === entry.gid); const { data, ...h } = entry; if (i >= 0) index[i] = h; else index.push(h); }
  return true;
}

// Un modelo se guarda en la galería compartida con su miniatura (si el modelo ya está cargado en memoria).
export async function syncModel(project, m, getBuffer, index = null, old = null) {
  const entry = makeEntry(project, 'model', m);
  if (old?.thumb) entry.thumb = old.thumb;
  entry.category = m.category || old?.category || '';
  let force = false;
  if (!entry.thumb) {
    const data = ModelCache.get(m.id);
    if (data) {
      try { const thumb = renderModelThumb(data); if (thumb) { entry.thumb = thumb; force = true; } }
      catch (e) { console.warn('Miniatura del modelo', e); }
    }
  }
  return saveEntry(entry, getBuffer, index, force);
}

// Todos los modelos del proyecto (incluidos los importados a mano) pasan a la galería compartida.
export async function syncModels(project, getBuffer, index = null) {
  const idx = index || await store.list();
  let n = 0;
  for (const m of project.models || []) {
    const old = idx.find((x) => x.gid === 'model:' + m.id);
    try { if (await syncModel(project, m, getBuffer, idx, old)) n++; }
    catch (e) { console.warn('Galería: modelo ' + (m.name || m.id), e); }
  }
  return n;
}

// Vehículo: su configuración + asientos/IK de su tipo + el modelo 3D que lo sustituye
export function vehicleData(project, ent) {
  const kind = ent.vehicle?.kind || 'car';
  const { position, ...e } = clone(ent);
  return { id: ent.id, name: ent.name, entity: e, kind, ride: clone(project.vehicleRide?.[kind] || null), override: clone(project.modelOverrides?.['vehicle:' + kind] || null) };
}

// Grupo de objetos de la escena (posiciones relativas a su centro)
export function prefabData(ents, name) {
  const c = [0, 1, 2].map((i) => ents.reduce((a, e) => a + e.position[i], 0) / Math.max(1, ents.length));
  const minY = Math.min(...ents.map((e) => e.position[1]));
  return { id: uid('pf'), name, entities: ents.map((e) => ({ ...clone(e), position: [e.position[0] - c[0], e.position[1] - minY, e.position[2] - c[2]] })) };
}

// Guarda automáticamente en la galería todo lo creado en el proyecto
export async function syncProject(project, getBuffer) {
  const index = await store.list();
  let n = 0;
  const put = async (kind, data, o) => { try { if (await saveEntry(makeEntry(project, kind, data, o), getBuffer, index)) n++; } catch (e) { console.warn('Galería:', e); } };
  for (const c of project.characters || []) await put('character', c);
  n += await syncModels(project, getBuffer, index);
  for (const i of project.items || []) await put('item', i);
  for (const s of project.scripts || []) if (!PRESET_IDS.has(s.id) && s.code?.trim()) await put('script', s);
  for (const s of project.sounds || []) await put('sound', s);
  // animaciones de la biblioteca, con su GIF como miniatura
  for (const a of project.animations || []) {
    try {
      const entry = makeEntry(project, 'anim', a);
      entry.thumb = await cachedGif(gifKey(a)) || undefined;
      if (await saveEntry(entry, getBuffer, index)) n++;
    } catch (e) { console.warn('Galería: animación', e); }
  }
  const seenV = new Set();
  for (const e of project.entities || []) {
    if (e.type !== 'vehicle') continue;
    const d = vehicleData(project, e);
    const key = JSON.stringify({ ...d, id: 0, name: 0, entity: { ...d.entity, id: 0, name: 0, rotation: 0 } });
    if (seenV.has(key)) continue;
    seenV.add(key);
    await put('vehicle', d, { gid: 'vehicle:' + e.id });
  }
  return n;
}

// ---------- traer de la galería a un proyecto ----------
// Devuelve { added, main } — main es lo principal ya dentro del proyecto (con ids nuevos si hace falta)
export async function importEntry(project, gid) {
  const entry = await store.get(gid);
  if (!entry) throw new Error('No se encuentra en la galería');
  let added = 0;
  project.assets ??= {};
  for (const [id, meta] of Object.entries(entry.assets || {})) {
    if (project.assets[id]) continue;
    const b = await store.asset(id, meta.ext);
    if (!b) { console.warn('Galería: falta el archivo', meta.name); continue; }
    await AssetStore.put(id, b);
    project.assets[id] = { ...meta };
  }
  for (const c of COLS) {
    project[c] ??= [];
    for (const o of entry.deps?.[c] || []) if (!project[c].some((x) => x.id === o.id)) { project[c].push(clone(o)); added++; }
  }
  const d = clone(entry.data);
  const col = { character: 'characters', model: 'models', item: 'items', script: 'scripts', sound: 'sounds', anim: 'animations' }[entry.kind];
  if (col) {
    const exists = project[col].find((x) => x.id === d.id);
    if (!exists) { project[col].push(d); added++; }
    return { entry, added, main: exists || d, already: !!exists };
  }
  if (entry.kind === 'vehicle') {
    if (d.ride) { project.vehicleRide ??= {}; project.vehicleRide[d.kind] = d.ride; }
    if (d.override) { project.modelOverrides ??= {}; project.modelOverrides['vehicle:' + d.kind] = d.override; }
    return { entry, added, entities: [{ ...d.entity, id: uid('ent'), position: [0, 0, 0] }] };
  }
  if (entry.kind === 'prefab') return { entry, added, entities: d.entities.map((e) => ({ ...e, id: uid('ent') })) };
  return { entry, added };
}
