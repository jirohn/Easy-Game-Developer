// Formato EGDO — «Objeto EGD»: un modelo con TODO lo suyo en un solo archivo.
// Es un ZIP (con extensión .egdo) que lleva dentro:
//   egdo.json      → el modelo con todos sus valores (tipo, altura, escala, orientación, animaciones asignadas,
//                    huesos, telas / zonas dinámicas pintadas, materiales, agua…) y lo que necesita (deps)
//   assets/<id>.<ext> → los archivos: el modelo 3D, las texturas y los archivos de animación
//   thumb.png      → la miniatura (si hay)
// Sirve para pasar un objeto a otro proyecto u otro ordenador sin perder nada.
import { zipSync, unzipSync, strToU8, strFromU8 } from 'three/addons/libs/fflate.module.js';
import { makeEntry } from './Gallery.js';
import { AssetStore } from './AssetStore.js';
import { uid } from './utils.js';

export const EGDO_EXT = 'egdo';
export const EGDO_VERSION = 1;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// Deja el modelo con todos sus campos en orden (también arregla modelos guardados con versiones antiguas)
export function normalizeModel(m) {
  m.animFiles = Array.isArray(m.animFiles) ? m.animFiles.filter((f) => f && f.assetId) : [];
  if (!m.anims || typeof m.anims !== 'object') m.anims = {};
  if (m.idles !== undefined && !Array.isArray(m.idles)) delete m.idles;
  if (Array.isArray(m.idles)) m.idles = m.idles.filter((k) => typeof k === 'string' && k);
  if (!Array.isArray(m.idles) || !m.idles.length) delete m.idles;
  if (m.idleRandom !== undefined && typeof m.idleRandom !== 'boolean') delete m.idleRandom;
  if (m.idleFade !== undefined && !finite(Number(m.idleFade))) delete m.idleFade;
  if (m.animRules !== undefined && !Array.isArray(m.animRules)) delete m.animRules;
  if (Array.isArray(m.animRules)) {
    m.animRules = m.animRules.filter((r) => r && typeof r === 'object' && typeof r.slot === 'string' && r.slot)
      .map((r) => ({ ...r, use: Array.isArray(r.use) ? r.use.filter((k) => typeof k === 'string' && k) : [], cond: r.cond && typeof r.cond === 'object' ? r.cond : {} }));
    if (!m.animRules.length) delete m.animRules;
  }
  if (!finite(m.scale) || m.scale <= 0) m.scale = 1;
  if (!finite(m.height) || m.height <= 0) m.height = 1.8;
  if (m.kind !== 'object') m.kind = 'character';
  if (m.upFix && !(Array.isArray(m.upFix) && m.upFix.length === 3 && m.upFix.every(finite))) delete m.upFix;
  if (m.scaleXYZ && !(Array.isArray(m.scaleXYZ) && m.scaleXYZ.length === 3 && m.scaleXYZ.every((x) => finite(x) && x > 0))) delete m.scaleXYZ;
  const d = m.dyn;
  if (d) {
    // pinceles: números válidos
    if (Array.isArray(d.brushes)) d.brushes = d.brushes.filter((b) => b && typeof b === 'object').map((b) => { for (const k of Object.keys(b)) if (typeof b[k] === 'number' && !finite(b[k])) delete b[k]; return b; });
    // pintura: cada malla con sus dos mapas del mismo tamaño
    if (d.paint && typeof d.paint === 'object') {
      for (const [k, p] of Object.entries(d.paint)) if (!p || typeof p.b !== 'string' || typeof p.w !== 'string' || p.b.length !== p.w.length) delete d.paint[k];
      if (!Object.keys(d.paint).length) delete d.paint;
    }
    // colisión por tipo: números válidos y lista de objetivos
    if (d.collision && typeof d.collision === 'object') {
      for (const [id, c] of Object.entries(d.collision)) {
        if (!c || typeof c !== 'object') { delete d.collision[id]; continue; }
        if (c.radius !== undefined && !finite(Number(c.radius))) delete c.radius;
        if (c.force !== undefined && !finite(Number(c.force))) delete c.force;
        if (c.targets !== undefined && !Array.isArray(c.targets)) c.targets = [];
      }
    } else if (d.collision !== undefined) delete d.collision;
    // (se conserva lo demás de dyn: colisión, ropa por vértice, formas… son ajustes del modelo)
    if (!Object.keys(d).length) delete m.dyn;
  }
  return m;
}

// ---------- guardar ----------
// Devuelve los bytes del archivo .egdo del modelo
export async function exportEgdo(project, model, getBuffer, thumb = '') {
  const entry = makeEntry(project, 'model', model);
  const files = {};
  const assets = {};
  for (const [id, meta] of Object.entries(entry.assets)) {
    try {
      const buf = await getBuffer(id);
      files[`assets/${id}.${meta.ext || 'bin'}`] = [new Uint8Array(buf), { level: 0 }];   // ya vienen comprimidos (glb, png, jpg…)
      assets[id] = { name: meta.name, ext: meta.ext, size: buf.byteLength };
    } catch (e) { console.warn('EGDO: falta el archivo', meta.name, e); }
  }
  const info = {
    format: 'EGDO', version: EGDO_VERSION, app: 'Easy Game Developer', created: Date.now(),
    name: model.name, kind: 'model', model: entry.data, deps: entry.deps, assets,
  };
  files['egdo.json'] = [strToU8(JSON.stringify(info)), { level: 6 }];
  if (thumb && thumb.startsWith('data:image/png;base64,')) {
    const s = atob(thumb.slice(22)), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    files['thumb.png'] = [u, { level: 0 }];
  }
  return zipSync(files);
}

// ---------- abrir ----------
export function readEgdo(buffer) {
  let files;
  try { files = unzipSync(new Uint8Array(buffer)); } catch { throw new Error('No es un archivo .egdo válido'); }
  if (!files['egdo.json']) throw new Error('El archivo no es un Objeto EGD (falta egdo.json)');
  let info;
  try { info = JSON.parse(strFromU8(files['egdo.json'])); } catch { throw new Error('El Objeto EGD está dañado'); }
  if (info.format !== 'EGDO' || !info.model) throw new Error('El archivo no es un Objeto EGD');
  if ((info.version || 1) > EGDO_VERSION) throw new Error('Este Objeto EGD es de una versión más nueva de EGD: actualiza la app');
  return { info, files };
}

// Mete el objeto en el proyecto (con sus archivos). Devuelve { model, added }
export async function importEgdo(project, buffer) {
  const { info, files } = readEgdo(buffer);
  project.assets ??= {};
  project.models ??= [];
  // archivos
  for (const [id, meta] of Object.entries(info.assets || {})) {
    if (project.assets[id]) continue;
    const f = files[`assets/${id}.${meta.ext || 'bin'}`];
    if (!f) { console.warn('EGDO: falta el archivo', meta.name); continue; }
    await AssetStore.put(id, f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength));
    project.assets[id] = { name: meta.name, ext: meta.ext, size: meta.size ?? f.byteLength };
  }
  // cosas de las que depende (otros modelos, scripts, sonidos…) que no estén ya
  let added = 0;
  for (const [col, list] of Object.entries(info.deps || {})) {
    project[col] ??= [];
    for (const o of list || []) if (o?.id && !project[col].some((x) => x.id === o.id)) { project[col].push(JSON.parse(JSON.stringify(o))); added++; }
  }
  const model = normalizeModel(JSON.parse(JSON.stringify(info.model)));
  // ya existe uno con ese id: se añade como copia (no se pisa lo que tenías)
  if (project.models.some((x) => x.id === model.id)) { model.id = uid('mdl'); model.name = (model.name || 'Modelo') + ' (copia)'; }
  project.models.push(model);
  return { model, added: added + 1, thumb: files['thumb.png'] ? files['thumb.png'] : null };
}
