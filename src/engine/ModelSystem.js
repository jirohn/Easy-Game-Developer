// Modelos 3D importados (FBX de Mixamo, GLB/GLTF) con animaciones por esqueleto
import * as THREE from 'three';
import { DynZones } from './DynZones.js';
import { REFRACT_PRESETS, setRefractMap } from './Refraction.js';
import { convertMaterialType, materialTypeOf } from './MaterialTypes.js';
import { condTrue } from './AnimRules.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Emitter, uid, DEG } from './utils.js';
import { visibleBox, solidMesh } from './MeshCollider.js';
import { applyMaterialLayers } from './MaterialLayers.js';
import { setupCompressedGLTF, limitTextures } from './ModelCompression.js';
import { getGraphics } from './Graphics.js';

// Animaciones que usa el juego (el resto se puede reproducir desde micro-códigos con self.play)
// Huecos de animación del juego, por grupos. Los marcados con dir tienen lado (derecha/izquierda):
// se pone la animación de un lado y el otro se crea solo en espejo.
export const ANIM_GROUPS = [
  { title: '🚶 Movimiento', slots: [
    ['idle', 'Reposo'], ['idle_turn', 'Girar en el sitio', 'dir'],
    ['walk', 'Andar'], ['walk_strafe', 'Andar de lado (estrafe)', 'dir'],
    ['run', 'Correr (sin arma)'], ['run_turn', 'Girar corriendo', 'dir'], ['run_strafe', 'Correr de lado (estrafe)', 'dir'],
    ['run_melee', 'Correr con arma cuerpo a cuerpo'], ['run_gun', 'Correr con arma de fuego'],
    ['jump', 'Saltar'], ['climb', 'Trepar (muros, rocas, salir del agua)'], ['dive', 'Salto de cabeza (al agua)'],
  ] },
  { title: '🧎 Agachado (Ctrl)', slots: [
    ['crouch_idle', 'Agachado quieto'], ['crouch_turn', 'Girar agachado', 'dir'],
    ['crouch_walk', 'Andar agachado (adelante)'], ['crouch_back', 'Andar agachado hacia atrás'], ['crouch_strafe', 'Andar agachado de lado (estrafe)', 'dir'],
  ] },
  { title: '🏊 Agua', slots: [
    ['swim_idle', 'Flotar quieto (water idle)'], ['swim_turn', 'Girar flotando', 'dir'],
    ['swim', 'Nadar'], ['swim_strafe', 'Nadar de lado', 'dir'],
  ] },
  { title: '⚔️ Cuerpo a cuerpo', slots: [
    ['attack', 'Golpe 1 (combo)'], ['attack_near', 'Ataque de cerca (empuja)'], ['attack_run', 'Ataque corriendo'],
  ] },
  { title: '🔫 Arma de fuego', slots: [['shoot', 'Disparo']] },
  { title: '💥 Recibir golpe', slots: [['hit', 'Golpe recibido (cuerpo a cuerpo)'], ['hit_gun', 'Golpe recibido (con arma de fuego)'], ['death', 'Morir']] },
  { title: '🧰 Otras', slots: [['use', 'Usar'], ['sit', 'Sentado (vehículo)'], ['enter', 'Entrar al vehículo', 'dir'], ['exit', 'Bajar del vehículo', 'dir']] },
];
export const ANIM_SLOTS = Object.fromEntries(ANIM_GROUPS.flatMap((g) => g.slots.map(([k, l]) => [k, l])));
export const DIR_SLOTS = new Set(ANIM_GROUPS.flatMap((g) => g.slots.filter((x) => x[2] === 'dir').map((x) => x[0])));
export const MAX_COMBO = 8;
export const isComboSlot = (k) => /^combo_\d+$/.test(k);
const LOOPING = new Set(['idle', 'walk', 'run', 'sit', 'idle_turn', 'run_turn', 'walk_strafe', 'run_strafe', 'run_melee', 'run_gun', 'swim', 'swim_idle', 'swim_turn', 'swim_strafe',
  'crouch_idle', 'crouch_walk', 'crouch_back', 'crouch_turn', 'crouch_strafe',
  ...['idle_turn', 'run_turn', 'walk_strafe', 'run_strafe', 'swim_turn', 'swim_strafe', 'crouch_turn', 'crouch_strafe'].flatMap((k) => [k + '_R', k + '_L'])]);
const loops = (name, clips) => LOOPING.has(name) || !!clips[name]?.userData?.loop;

// Palabras para asignar automáticamente animaciones de Mixamo por nombre de archivo
const AUTO_MAP = [
  ['crouch_strafe', /(crouch|sneak|agach).*(strafe|left|right|lateral)|(strafe|left|right).*(crouch|sneak)/i],
  ['crouch_turn', /(crouch|sneak|agach).*turn|turn.*(crouch|sneak)/i],
  ['crouch_back', /(crouch|sneak|agach).*(back|backward|atr[aá]s)|(back|backward).*(crouch|sneak)/i],
  ['crouch_walk', /(crouch|sneak|agach).*(walk|forward|move|andar)|(walk|forward).*(crouch|sneak)|sneak/i],
  ['crouch_idle', /crouch|agachad/i],
  ['dive', /dive|diving|header|de.?cabeza|clavado/i],
  ['climb', /climb|ledge|clamber|vault|trepar|escalar/i],
  ['swim_idle', /tread|swim.?idle|floating|flotar/i],
  ['swim_strafe', /swim.*(left|right|strafe)|strafe.*swim/i],
  ['swim_turn', /swim.*turn/i],
  ['swim', /swim|nadar/i],
  ['hit_gun', /(hit|react|impact).*(rifle|gun|pistol)|(rifle|gun|pistol).*(hit|react|impact)/i],
  ['shoot', /shoot|firing|fire.?(rifle|gun)|disparo|disparar/i],
  ['run_gun', /(run|sprint).*(rifle|gun|pistol)|(rifle|gun|pistol).*(run|sprint)/i],
  ['run_melee', /(run|sprint).*(sword|melee|axe|katana)|(sword|melee|axe|katana).*(run|sprint)/i],
  ['attack_run', /(run|running|sprint).*(attack|slash|strike)|(attack|slash|strike).*(run|running)/i],
  ['attack_near', /push|shove|empuj|knock.?back/i],
  ['run_turn', /(run|jog|sprint).*turn|turn.*(run|jog|sprint)/i],
  ['run_strafe', /(run|jog).*(strafe|left|right)|strafe.*(run|jog)/i],
  ['walk_strafe', /(walk|step).*(strafe|left|right)|strafe|side.?step|lateral/i],
  ['idle_turn', /(idle|stand).*turn|turn.*(idle|place)|^turn|girar/i],
  ['exit', /exit.*(car|vehic)|get.?out|exiting|bajar|salir.*(coche|vehic)/i],
  ['enter', /enter.*(car|vehic)|get.?in|entering|entrar|car.?door/i],
  ['sit', /sitting|sit.?idle|seated|driving|sentad|conduc/i],
  ['idle', /idle|breath|stand|reposo/i],
  ['run', /run|sprint|correr/i],
  ['walk', /walk|andar|caminar/i],
  ['jump', /jump|salt/i],
  ['attack', /attack|punch|slash|sword|kick|strike|swing|ataq|golpe/i],
  ['use', /pick|use|gather|interact|open|usar/i],
  ['hit', /hit|react|impact|damage/i],
  ['death', /death|dying|die|muer/i],
];

export function newModel(o = {}) {
  return {
    id: uid('mdl'), name: 'Modelo', kind: 'character', assetId: null, ext: 'fbx',
    height: 1.8, scale: 1, inPlace: true, handRot: [90, 0, 0], handOffset: [0, 0, 0],
    animFiles: [], files: [], anims: {}, ...o,
  };
}

export const extOf = (name) => (String(name).split('.').pop() || '').toLowerCase();

// formatos que se pueden importar (zip = el modelo y sus texturas juntos, como vienen de muchas webs)
export const MODEL_EXTS = ['fbx', 'glb', 'gltf', 'obj', 'zip'];
const IMG_RE = /\.(png|jpe?g|webp|gif|bmp|tga|tiff?|dds|ktx2?)$/i;
const MODEL_ORDER = ['fbx', 'glb', 'gltf', 'obj'];
const baseOf = (u) => { let s = String(u || ''); try { s = decodeURIComponent(s); } catch { /* raro */ } return s.split(/[\\/]/).pop().split('?')[0].toLowerCase(); };
const stemOf = (n) => n.replace(/\.[^.]+$/, '');

// Extensiones que suelen acompañar a un .gltf (se guardan como assets del proyecto)
export const GLTF_SIDECAR_EXTS = new Set(['bin', 'glbin', 'buffer', 'glsl', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tga', 'tif', 'tiff', 'dds', 'ktx', 'ktx2']);
const mimeOf = (n) => (/\.png$/i.test(n) ? 'image/png' : /\.jpe?g$/i.test(n) ? 'image/jpeg' : /\.webp$/i.test(n) ? 'image/webp'
  : /\.gif$/i.test(n) ? 'image/gif' : /\.ktx2?$/i.test(n) ? 'image/ktx2' : /\.tga$/i.test(n) ? 'image/x-tga' : 'application/octet-stream');

// URIs externas de un .gltf (buffers, imágenes y extensiones). Las data: ya van dentro del JSON.
function gltfUris(json) {
  const out = new Set();
  const add = (u) => { if (typeof u === 'string' && u && !/^data:/i.test(u)) out.add(u); };
  try {
    for (const b of json?.buffers || []) add(b?.uri);
    for (const i of json?.images || []) add(i?.uri);
    const walk = (v) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) { for (const x of v) walk(x); return; }
      for (const [k, val] of Object.entries(v)) {
        if (k === 'uri') add(val);
        else if (val && typeof val === 'object') walk(val);
      }
    };
    walk(json?.extensions || {});
  } catch { /* JSON raro: lo maneja el loader */ }
  return [...out];
}

// Un .gltf normal guarda el .bin y las texturas como archivos aparte. El proyecto ya
// tiene esos archivos en project.assets: los convertimos en blob URLs y los ofrecemos
// al LoadingManager de Three por nombre (y por stem, por si pide .tga y viene .png).
async function gltfExternalManager(refs, getBuffer, assets, mainId) {
  if (!refs.length || !getBuffer || !assets || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const byName = new Map(), byStem = new Map(), urls = [];
  const wanted = new Set(refs.map(baseOf));
  const stems = new Set([...wanted].map(stemOf));
  for (const [id, meta] of Object.entries(assets)) {
    if (id === mainId) continue;
    const n = String(meta?.name || id), b = baseOf(n), s = stemOf(b);
    if (!wanted.has(b) && !stems.has(s)) continue;
    try {
      const buf = await getBuffer(id, meta);
      if (!buf) continue;
      const url = URL.createObjectURL(new Blob([buf], { type: mimeOf(n) }));
      urls.push(url);
      if (!byName.has(b)) byName.set(b, url);
      if (IMG_RE.test(n) && (!byStem.has(s) || /\.(png|jpe?g)/i.test(n))) byStem.set(s, url);
    } catch { /* el loader avisará si falta */ }
  }
  if (!byName.size && !byStem.size) {
    for (const u of urls) URL.revokeObjectURL(u);
    return null;
  }
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(blob|data):/i.test(url)) return url;
    const b = baseOf(url);
    return byName.get(b) || byStem.get(stemOf(b)) || url;
  });
  return { manager, cleanup: () => { for (const u of urls) URL.revokeObjectURL(u); } };
}

// Abre un .zip: busca el modelo (FBX, GLB, GLTF u OBJ; mejor el de la carpeta «source» o el más grande)
// y hace que las texturas que pide se encuentren aunque estén en otra carpeta («textures»), con otras
// mayúsculas o con otra extensión (pide .tga y viene .png).
function openZip(buffer) {
  const files = unzipSync(new Uint8Array(buffer));
  const list = Object.entries(files).filter(([n, d]) => !n.endsWith('/') && !/(^|\/)__MACOSX\//.test(n) && !/(^|\/)\./.test(n.split('/').pop()) && d.length);
  let model = null;
  for (const ext of MODEL_ORDER) {
    const c = list.filter(([n]) => n.toLowerCase().endsWith('.' + ext));
    if (!c.length) continue;
    c.sort((a, b) => (/source|model/i.test(b[0]) - /source|model/i.test(a[0])) || b[1].length - a[1].length);
    model = { name: c[0][0], ext, data: c[0][1] };
    break;
  }
  if (!model) throw new Error('El .zip no tiene ningún modelo (FBX, GLB, GLTF u OBJ)');
  const byName = new Map(), byStem = new Map();
  for (const [n, d] of list) {
    if (n === model.name) continue;
    const url = URL.createObjectURL(new Blob([d], { type: mimeOf(n) }));
    const b = baseOf(n);
    if (!byName.has(b)) byName.set(b, url);
    // por si el modelo pide otra extensión: mejor una imagen
    if (IMG_RE.test(n) && (!byStem.has(stemOf(b)) || /png|jpe?g/i.test(n))) byStem.set(stemOf(b), url);
  }
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(blob|data):/.test(url)) return url;
    const b = baseOf(url);
    return byName.get(b) || byStem.get(stemOf(b)) || url;
  });
  // .tga: si de verdad viene un .tga se lee como tal; si viene en .png/.jpg con el mismo nombre, como imagen normal
  const tga = new TGALoader(manager), img = new THREE.TextureLoader(manager);
  manager.addHandler(/\.tga$/i, { load: (url, ...a) => (byName.has(baseOf(url)) ? tga : img).load(url, ...a), setCrossOrigin() { return this; }, setPath() { return this; } });
  const text = () => new TextDecoder().decode(model.data);
  const buf = model.data.buffer.slice(model.data.byteOffset, model.data.byteOffset + model.data.byteLength);
  return { model, manager, text, buf, list };
}

// Three.js interpreta ':' como separador de carpetas en el nombre de una pista: un hueso
// "mixamorig:Hips" no se encuentra y la animación NO se mueve (solo avisa por consola).
// El FBXLoader ya lo sanitiza; el GLTFLoader (GLB de Mixamo) no. Unificamos huesos y pistas.
export function sanitizeBinding(root, clips) {
  const ren = new Map();
  root.traverse((o) => {
    if (!o.name) return;
    const clean = THREE.PropertyBinding.sanitizeNodeName(o.name);
    if (clean !== o.name) { ren.set(o.name, clean); o.name = clean; }
  });
  if (!ren.size) return;
  for (const c of clips) for (const t of c.tracks) {
    const i = t.name.lastIndexOf('.');
    if (i < 0) continue;
    const n = t.name.slice(0, i), prop = t.name.slice(i + 1);
    const clean = ren.get(n) || (n.includes(':') ? n.replace(/[\[\]:]/g, '_') : null);
    if (clean) t.name = clean + '.' + prop;
  }
}

// Los FBX exportados por terceros suelen guardar la ruta ABSOLUTA del autor
// (C:/PolygonalMind/...). En Electron se resuelve como file:///C:/... y el
// image loader lanza ERR_FILE_NOT_FOUND al abrir cada proyecto. Se sustituye
// por una textura 1x1; las texturas reales del proyecto/zip siguen intactas.
const BLANK_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9EAAAAASUVORK5CYII=';
const FBX_TEX_MANAGER = new THREE.LoadingManager();
FBX_TEX_MANAGER.setURLModifier((url) =>
  /^\/?[A-Za-z]:[\\/]/.test(url) || /^file:\/\/\/?[A-Za-z]:[\\/]/i.test(url) ? BLANK_PIXEL : url);

// Tamaño máximo de las texturas según 🖥 Gráficos (menos memoria gráfica; en móvil es clave)
async function capTextures(res) {
  try {
    const v = getGraphics().texMax;
    const max = v === undefined ? 2048 : +v || 0;   // 0 = sin límite
    if (max) await limitTextures(res.scene, max);
  } catch (e) { console.warn('Texturas:', e); }
  return res;
}

export async function parseBuffer(buffer, ext, getBuffer, assets, assetId) {
  return capTextures(await parseBufferRaw(buffer, ext, getBuffer, assets, assetId));
}

async function parseBufferRaw(buffer, ext, getBuffer, assets, assetId) {
  let manager, data = buffer, text = () => new TextDecoder().decode(new Uint8Array(buffer)), cleanup = () => {};
  if (ext === 'zip') {
    const z = openZip(buffer);
    manager = z.manager; ext = z.model.ext; data = z.buf; text = z.text;
  } else if (ext === 'gltf' && getBuffer && assets) {
    // .gltf suele traer el .bin y las texturas fuera. Los assets del proyecto se
    // ofrecen al loader por su nombre, igual que se hace para los archivos de un zip.
    let refs = [];
    try { refs = gltfUris(JSON.parse(text())); } catch { /* lo valida el loader */ }
    const extRes = await gltfExternalManager(refs, getBuffer, assets, assetId);
    if (extRes) { manager = extRes.manager; cleanup = extRes.cleanup; }
  }
  try {
    if (ext === 'fbx') {
      // Mixamo/FBX suelen traer >4 pesos por vértice; Three se queda con los 4
      // primeros y avisa una vez por malla. Es benigno y ensucia la consola al
      // abrir cualquier proyecto: se filtra solo ese aviso durante el parse.
      const warn = console.warn;
      console.warn = (...a) => {
        if (typeof a[0] === 'string' && a[0].includes('more than 4 skinning weights')) return;
        warn(...a);
      };
      let obj;
      try { obj = new FBXLoader(manager || FBX_TEX_MANAGER).parse(data, ''); }
      finally { console.warn = warn; }
      sanitizeBinding(obj, obj.animations || []);
      return { scene: obj, clips: obj.animations || [], ext };
    }
    if (ext === 'obj') {
      // OBJ: con su .mtl (colores y texturas) si viene en el zip
      const src = text();
      const loader = new OBJLoader(manager);
      const mtlName = (src.match(/^mtllib\s+(.+)$/m) || [])[1];
      if (mtlName && manager) {
        try {
          const url = manager.resolveURL(mtlName.trim());
          if (url !== mtlName.trim()) {
            const mt = await (await fetch(url)).text();
            const mats = new MTLLoader(manager).parse(mt, '');
            mats.preload();
            loader.setMaterials(mats);
          }
        } catch { /* sin materiales */ }
      }
      const obj = loader.parse(src);
      return { scene: obj, clips: [], ext };
    }
    const gltf = await setupCompressedGLTF(new GLTFLoader(manager), data).parseAsync(ext === 'gltf' ? text() : data, '');
    sanitizeBinding(gltf.scene, gltf.animations || []);
    return { scene: gltf.scene, clips: gltf.animations || [], ext };
  } finally {
    cleanup();
  }
}

// ¿está tumbado? (modelos hechos con el eje Z hacia arriba: 3ds Max, algunos OBJ…). Devuelve el giro para ponerlo de pie o null
export function guessUpright(root, isCharacter = false) {
  root.updateMatrixWorld(true);
  const b = visibleBox(root), d = b.getSize(new THREE.Vector3());
  if (!isFinite(d.x) || d.y <= 0) return null;
  const lo = Math.min(d.x, d.z), hi = Math.max(d.x, d.y, d.z);
  if (d.y < 0.05 * hi) return null;                                   // una alfombra, un cartel: son planos de verdad
  if (d.y < (isCharacter ? 0.6 : 0.45) * lo && d.z >= d.y * 1.5) return [-90, 0, 0];
  return null;
}

// Animación "en el sitio" (obligatorio en el motor): quita el desplazamiento horizontal de la cadera
// y la subida o bajada acumulada (trepar, bajar escaleras…); los botes y saltos dentro de la animación se quedan
function inPlaceClip(clip, tpl) {
  const c = clip.clone();
  tpl?.updateMatrixWorld?.(true);
  const p = new THREE.Vector3(), w0 = new THREE.Vector3(), mInv = new THREE.Matrix4();
  for (const t of c.tracks) {
    const dot = t.name.lastIndexOf('.');
    if (dot < 0 || t.name.slice(dot + 1) !== 'position') continue;
    const nodeName = t.name.slice(0, dot);
    if (!/(hips|pelvis|root)$/i.test(nodeName) && boneKey(nodeName) !== 'hips') continue;
    // se queda donde está la cadera del modelo en reposo (en el espacio del modelo, aunque Armature esté girada)
    const node = tpl?.getObjectByName(nodeName);
    const par = node?.parent;
    const v = t.values, n = v.length / 3, T = t.times, t0 = T[0], t1 = T[n - 1] || 1;
    if (par) {
      mInv.copy(par.matrixWorld).invert();
      w0.copy(node.position).applyMatrix4(par.matrixWorld);
      const yStart = p.set(v[0], v[1], v[2]).applyMatrix4(par.matrixWorld).y;
      const yEnd = p.set(v[v.length - 3], v[v.length - 2], v[v.length - 1]).applyMatrix4(par.matrixWorld).y;
      for (let i = 0, k = 0; i < v.length; i += 3, k++) {
        p.set(v[i], v[i + 1], v[i + 2]).applyMatrix4(par.matrixWorld);
        p.x = w0.x;
        p.z = w0.z;
        p.y -= (yEnd - yStart) * ((T[k] - t0) / Math.max(1e-6, t1 - t0));
        p.applyMatrix4(mInv);
        v[i] = p.x; v[i + 1] = p.y; v[i + 2] = p.z;
      }
    } else {
      const x0 = node ? node.position.x : v[0], z0 = node ? node.position.z : v[2];
      const y0 = v[1], y1 = v[v.length - 2];
      for (let i = 0, k = 0; i < v.length; i += 3, k++) {
        v[i] = x0; v[i + 2] = z0;
        v[i + 1] -= (y1 - y0) * ((T[k] - t0) / Math.max(1e-6, t1 - t0));
      }
    }
  }
  return c;
}

// Giros (turn): ni giran ni mueven. Se quita el giro acumulado de la cadera alrededor de la vertical
// (lo gira el motor con la cámara); se conserva todo lo demás (pasos, inclinación del cuerpo).
const NOYAW = new WeakMap();
export function noYawClip(clip, tpl) {
  if (NOYAW.has(clip)) return NOYAW.get(clip);
  const c = clip.clone();
  c.userData = clip.userData;
  const q = new THREE.Quaternion(), tw = new THREE.Quaternion(), rest = new THREE.Quaternion(), restTw = new THREE.Quaternion(), pq = new THREE.Quaternion();
  const twist = (src, axis, out) => { const d = src.x * axis.x + src.y * axis.y + src.z * axis.z; out.set(axis.x * d, axis.y * d, axis.z * d, src.w); if (out.lengthSq() < 1e-10) out.identity(); else out.normalize(); return out; };
  tpl?.updateMatrixWorld?.(true);
  for (const t of c.tracks) {
    if (!/(hips|root)\.quaternion$/i.test(t.name)) continue;
    const node = tpl?.getObjectByName(t.name.slice(0, t.name.lastIndexOf('.')));
    // la vertical del mundo vista desde el padre de la cadera
    const axis = new THREE.Vector3(0, 1, 0);
    if (node?.parent) { node.parent.getWorldQuaternion(pq); axis.applyQuaternion(pq.invert()).normalize(); }
    // se toma como referencia el primer fotograma (así la postura inicial no cambia nada)
    rest.fromArray(t.values, 0);
    twist(rest, axis, restTw);
    const v = t.values;
    for (let i = 0; i < v.length; i += 4) {
      q.fromArray(v, i);
      twist(q, axis, tw);
      // q' = giro del primer fotograma · (giro de este fotograma)⁻¹ · q
      q.premultiply(tw.invert()).premultiply(restTw).normalize();
      q.toArray(v, i);
    }
  }
  NOYAW.set(clip, c);
  return c;
}

// ---------- Adaptar animaciones a otro esqueleto (retarget por nombre de hueso) ----------
// Mixamo nombra los huesos "mixamorig:Hips", "mixamorig9:Hips", "mixamorigHips"… y otros programas "Armature|Hips", "UpperArm.L" o "pelvis".
const CANON_BONES = {
  pelvis: 'hips', hip: 'hips', rootmotion: 'hips',
  spine01: 'spine', spine02: 'spine1', spine03: 'spine2',
  abdomen: 'spine', waist: 'spine', chest: 'spine1', upperchest: 'spine2',
  neck01: 'neck', neck1: 'neck', head01: 'head',
  leftclavicle: 'leftshoulder', rightclavicle: 'rightshoulder',
  leftupperarm: 'leftarm', rightupperarm: 'rightarm',
  leftlowerarm: 'leftforearm', rightlowerarm: 'rightforearm',
  leftwrist: 'lefthand', rightwrist: 'righthand',
  leftthigh: 'leftupleg', rightthigh: 'rightupleg',
  leftupperleg: 'leftupleg', rightupperleg: 'rightupleg',
  leftcalf: 'leftleg', rightcalf: 'rightleg',
  leftshin: 'leftleg', rightshin: 'rightleg',
  leftlowerleg: 'leftleg', rightlowerleg: 'rightleg',
  leftankle: 'leftfoot', rightankle: 'rightfoot',
  leftball: 'lefttoebase', rightball: 'righttoebase',
  lefttoe: 'lefttoebase', righttoe: 'righttoebase',
  lefttoes: 'lefttoebase', righttoes: 'righttoebase',
};
export const boneKey = (n) => {
  let s = String(n).toLowerCase()
    .replace(/^.*mixamorig\d*[:_]?/, '')          // "mixamorig:Hips", "mixamorig9:Hips", "vis_char_001_fbxmixamorigHips"…
    .replace(/^.*[:|]/, '')                        // "Armature|Hips", "rig:Hips"
    .replace(/^(armature|root|skeleton|def|org|mch|cc_base|bip01|j_bip_c|j_bip_l|j_bip_r)[._-]?/, '')
    .replace(/\.\d{3}$/, '')
    .replace(/[._]\d+_?end$/, '_end');
  // lados estilo Blender / Unreal: ".L", "_L", "L_" -> "left..." / "right..."
  if (/[._-]l$/.test(s)) s = 'left' + s.slice(0, -2);
  else if (/[._-]r$/.test(s)) s = 'right' + s.slice(0, -2);
  else if (/^l[._-]/.test(s)) s = 'left' + s.slice(2);
  else if (/^r[._-]/.test(s)) s = 'right' + s.slice(2);
  s = s.replace(/[^a-z0-9]/g, '');
  if (CANON_BONES[s]) return CANON_BONES[s];
  // dedos estilo Unreal/Blender («index_01_l», «thumb.02.R») → como Mixamo («LeftHandIndex1»)
  const fg = /^(left|right)(?:hand)?(thumb|index|middle|ring|pinky)0?([1-4])$/.exec(s);
  if (fg) return `${fg[1]}hand${fg[2]}${fg[3]}`;
  return s;
};

// Nombres de huesos de Mixamo: al importar, los esqueletos humanos se renombran así para que cualquier animación encaje
const MIXAMO_BASE = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'HeadTop_End'];
const MIXAMO_SIDE = ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase', 'Toe_End',
  ...['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].flatMap((f) => [1, 2, 3, 4].map((n) => `Hand${f}${n}`))];
export const MIXAMO_BONES = [...MIXAMO_BASE, ...['Left', 'Right'].flatMap((sd) => MIXAMO_SIDE.map((b) => sd + b))];
const MIXAMO_BY_KEY = new Map(MIXAMO_BONES.map((n) => [boneKey('mixamorig' + n), n]));
// nombre Mixamo para un hueso («thigh_l» → «LeftUpLeg»), o null si no es un hueso humano conocido
export const mixamoName = (n) => MIXAMO_BY_KEY.get(boneKey(n)) || null;

export function retargetClip(clip, template) {
  const nodes = new Map();
  let hips = null;
  template.traverse((o) => {
    if (!o.name) return;
    const k = boneKey(o.name);
    if (!nodes.has(k) || o.isBone) nodes.set(k, o);
    if (!hips && o.isBone && /hips|pelvis/i.test(o.name)) hips = o;
  });
  const tracks = [];
  let matched = 0, total = 0;
  for (const t of clip.tracks) {
    const i = t.name.lastIndexOf('.');
    if (i < 0) continue;
    const node = t.name.slice(0, i), prop = t.name.slice(i + 1);
    total++;
    const target = nodes.get(boneKey(node));
    if (!target) continue;
    matched++;
    const nt = t.clone();
    nt.name = target.name + '.' + prop;
    // la posición de la cadera puede venir en otra escala (cm frente a m)
    if (prop === 'position' && target === hips && Math.abs(hips.position.y) > 1e-6 && Math.abs(nt.values[1]) > 1e-6) {
      const k = hips.position.y / nt.values[1];
      if (k > 3 || k < 0.33) for (let v = 0; v < nt.values.length; v++) nt.values[v] *= k;
    }
    // la escala de los huesos casi nunca hace falta y suele romper modelos de otros programas
    if (prop === 'scale') continue;
    tracks.push(nt);
  }
  const out = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  out.userData = { match: total ? matched / total : 0 };
  return out;
}

// Retarget con corrección de la pose de reposo (como hacen Unity, Godot o Roblox):
// movimiento del hueso en el mundo respecto a su reposo en el origen → mismo movimiento sobre el reposo del destino.
// force = true: siempre; si no, solo cuando los ejes de los huesos difieren entre los dos esqueletos.
export function poseRetarget(clip, src, tpl, force) {
  const keyMap = (root, bonesOnly) => {
    const m = new Map();
    root.traverse((o) => { if (!o.name || (bonesOnly && !o.isBone)) return; const k = boneKey(o.name); if (!m.has(k) || (o.isBone && !m.get(k).isBone)) m.set(k, o); });
    return m;
  };
  const S = keyMap(src, false), T = keyMap(tpl, true);
  src.updateMatrixWorld(true); tpl.updateMatrixWorld(true);
  const tBones = []; tpl.traverse((o) => { if (o.isBone) tBones.push(o); });
  if (!tBones.length) return null;
  // pistas del clip por hueso
  const qTr = new Map(), pTr = new Map();
  for (const t of clip.tracks) {
    const i = t.name.lastIndexOf('.');
    if (i < 0) continue;
    const k = boneKey(t.name.slice(0, i)), prop = t.name.slice(i + 1);
    if (!S.has(k)) continue;
    if (prop === 'quaternion') qTr.set(k, t); else if (prop === 'position') pTr.set(k, t);
  }
  if (!qTr.size) return null;
  // ¿hace falta? compara las rotaciones de reposo locales y la dirección de los huesos comunes
  let mapped = 0, differ = 0;
  for (const b of tBones) {
    const sb = S.get(boneKey(b.name));
    if (!sb) continue;
    mapped++;
    if (sb.quaternion.angleTo(b.quaternion) > 0.17) differ++;
  }
  if (!mapped) return null;
  const restW = (o) => o.getWorldQuaternion(new THREE.Quaternion());
  // orientación de cada personaje (arriba y a la derecha) para que miren al mismo sitio
  const frameOf = (M) => {
    const P = (k) => M.get(k)?.getWorldPosition(new THREE.Vector3());
    const hip = P('hips'), head = P('head') || P('neck') || P('spine2') || P('spine1') || P('spine'), lu = P('leftupleg') || P('leftarm') || P('leftshoulder'), ru = P('rightupleg') || P('rightarm') || P('rightshoulder');
    if (!hip || !head || !lu || !ru) return null;
    const up = head.sub(hip).normalize(), right = ru.sub(lu);
    right.addScaledVector(up, -right.dot(up)).normalize();
    const fwd = new THREE.Vector3().crossVectors(right, up).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, fwd));
  };
  const fS = frameOf(S);
  const fFwd = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)));
  const fT = frameOf(T) || fFwd;
  const align = fS ? fT.clone().multiply(fS.clone().invert()) : new THREE.Quaternion();
  const alignInv = align.clone().invert();
  const turn = fFwd.clone().multiply(fT.clone().invert());
  if (!force && differ / mapped < 0.15 && align.angleTo(new THREE.Quaternion()) < 0.17 && turn.angleTo(new THREE.Quaternion()) < 0.17) {
    // aunque los ejes locales coincidan, si la pose de reposo es distinta (T-pose vs A-pose), hace falta corregirla
    let dirDiff = false;
    for (const k of ['leftarm', 'rightarm', 'leftforearm', 'rightforearm', 'leftupleg', 'rightupleg']) {
      const sb = S.get(k), tb = T.get(k);
      if (!sb || !tb) continue;
      let sc = null; sb.traverse((c) => { if (!sc && c !== sb && S.get(boneKey(c.name)) === c && T.has(boneKey(c.name))) sc = c; });
      if (!sc) continue;
      const tc = T.get(boneKey(sc.name));
      const dS = sc.getWorldPosition(new THREE.Vector3()).sub(sb.getWorldPosition(new THREE.Vector3())).normalize().applyQuaternion(align);
      const dT = tc.getWorldPosition(new THREE.Vector3()).sub(tb.getWorldPosition(new THREE.Vector3())).normalize();
      if (dS.dot(dT) < 0.96) { dirDiff = true; break; }
    }
    if (!dirDiff) return null;
  }
  const srcRestW = new Map(), srcRestInv = new Map();
  for (const [k, o] of S) { const q = restW(o); srcRestW.set(k, q); srcRestInv.set(k, q.clone().invert()); }
  const tgtRestW = new Map(tBones.map((b) => [b, restW(b)]));
  // Pose de reposo distinta (T-pose de Mixamo frente a A-pose u otra): antes de aplicar el movimiento,
  // se gira el reposo de cada hueso del destino para que apunte hacia donde apunta en el origen.
  const wpos = (o) => o.getWorldPosition(new THREE.Vector3());
  for (const b of tBones) {
    const k = boneKey(b.name), sb = S.get(k);
    if (!sb) continue;
    // primer hijo que exista en los dos esqueletos
    let ck = null;
    // en la mano manda el dedo corazón (no el pulgar)
    const pref = /^(left|right)hand$/.test(k) ? [k + 'middle1', k + 'index1', k + 'ring1'] : [];
    for (const pk of pref) if (!ck && S.has(pk) && T.has(pk)) ck = pk;
    if (!ck) sb.traverse((c) => { if (ck || c === sb) return; const kk = boneKey(c.name); if (S.get(kk) === c && T.has(kk)) ck = kk; });
    if (!ck) continue;
    const tc = T.get(ck);
    let isDesc = false; tc.traverseAncestors((a) => { if (a === b) isDesc = true; });
    if (!isDesc) continue;
    const dS = wpos(S.get(ck)).sub(wpos(sb)), dT = wpos(tc).sub(wpos(b));
    if (dS.lengthSq() < 1e-10 || dT.lengthSq() < 1e-10) continue;
    dS.normalize().applyQuaternion(align); dT.normalize();
    // segundo eje para no dejar el hueso girado sobre sí mismo (palma de la mano, cadera)
    const sides = /^(left|right)hand$/.test(k) ? [[k + 'index1', k + 'pinky1'], [k + 'index1', k + 'ring1'], [k + 'index1', k + 'middle1']] : k === 'hips' ? [['leftupleg', 'rightupleg']] : [];
    const side = sides.find((p) => S.has(p[0]) && S.has(p[1]) && T.has(p[0]) && T.has(p[1]));
    let fix = null;
    if (side) {
      const sS = wpos(S.get(side[1])).sub(wpos(S.get(side[0]))).applyQuaternion(align), sT = wpos(T.get(side[1])).sub(wpos(T.get(side[0])));
      const basis = (d, sd) => { const x = sd.clone().addScaledVector(d, -sd.dot(d)); if (x.lengthSq() < 1e-10) return null; x.normalize(); const z = new THREE.Vector3().crossVectors(x, d); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, d, z)); };
      const bS = basis(dS, sS), bT = basis(dT, sT);
      if (bS && bT) fix = bS.multiply(bT.invert());
    }
    if (!fix) { if (dS.dot(dT) > 0.9995) continue; fix = new THREE.Quaternion().setFromUnitVectors(dT, dS); }
    tgtRestW.set(b, fix.multiply(tgtRestW.get(b)));
  }
  // tiempos: los de la pista más larga
  let times = null;
  for (const t of qTr.values()) if (!times || t.times.length > times.length) times = t.times;
  const qi = new Map([...qTr].map(([k, t]) => [k, t.createInterpolant()]));
  const pi = new Map([...pTr].map(([k, t]) => [k, t.createInterpolant()]));
  // orden de los huesos de origen (padres antes que hijos)
  const sOrder = []; src.traverse((o) => { if (o.name && S.get(boneKey(o.name)) === o) sOrder.push(o); });
  const out = new Map(tBones.map((b) => [b, []]));
  const hips = tBones.find((b) => /hips|pelvis/i.test(b.name)) || tBones[0];
  const hk = boneKey(hips.name), sHips = S.get(hk);
  const posOut = [];
  const tmpQ = new THREE.Quaternion(), m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  let hipK = 1;
  if (sHips && pTr.has(hk)) {
    const sy = sHips.getWorldPosition(new THREE.Vector3()).y, ty = hips.getWorldPosition(new THREE.Vector3()).y;
    hipK = Math.abs(sy) > 1e-4 ? ty / sy : 1;
  }
  const prevQ = new Map();
  for (const time of times) {
    // mundo del origen en este instante
    const sW = new Map();
    for (const o of sOrder) {
      const k = boneKey(o.name);
      const local = qi.has(k) ? tmpQ.fromArray(qi.get(k).evaluate(time)).normalize() : o.quaternion;
      const pw = o.parent && sW.has(o.parent) ? sW.get(o.parent) : (o.parent ? restW(o.parent) : new THREE.Quaternion());
      sW.set(o, pw.clone().multiply(local));
    }
    // destino
    const tW = new Map();
    for (const b of tBones) {
      const pw = tW.get(b.parent) || restW(b.parent || b);
      const sb = S.get(boneKey(b.name));
      let w;
      if (sb && sW.has(sb)) {
        const delta = sW.get(sb).clone().multiply(srcRestInv.get(boneKey(b.name)));   // giro respecto al reposo (mundo del origen)
        w = turn.clone().multiply(align).multiply(delta).multiply(alignInv).multiply(tgtRestW.get(b));
      }
      else w = pw.clone().multiply(b.quaternion);
      tW.set(b, w);
      const local = pw.clone().invert().multiply(w).normalize();
      const pq = prevQ.get(b);
      if (pq && pq.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      prevQ.set(b, local);
      out.get(b).push(local.x, local.y, local.z, local.w);
    }
    // posición de la cadera: desplazamiento en el mundo, a la escala del destino
    if (sHips && pi.has(hk)) {
      const lp = v.fromArray(pi.get(hk).evaluate(time));
      const spw = sHips.parent ? sHips.parent.matrixWorld : m4.identity();
      const sWorld = lp.clone().applyMatrix4(spw), sRest = sHips.getWorldPosition(new THREE.Vector3());
      const delta = sWorld.sub(sRest).multiplyScalar(hipK).applyQuaternion(align).applyQuaternion(turn);
      const tWorld = hips.getWorldPosition(new THREE.Vector3()).add(delta);
      const tl = hips.parent ? tWorld.applyMatrix4(hips.parent.matrixWorld.clone().invert()) : tWorld;
      posOut.push(tl.x, tl.y, tl.z);
    }
  }
  const tracks = [];
  for (const b of tBones) if (S.has(boneKey(b.name))) tracks.push(new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', Array.from(times), out.get(b)));
  if (posOut.length) tracks.push(new THREE.VectorKeyframeTrack(hips.name + '.position', Array.from(times), posOut));
  const res = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  res.userData = { match: Math.min(1, mapped / Math.max(1, Math.min(tBones.length, qTr.size))), pose: true };
  return res;
}

const RETARGETED = new WeakMap();   // clip original -> (modo -> clip adaptado)

class ModelCacheClass extends Emitter {
  constructor() {
    super();
    this.files = new Map();     // assetId -> Promise<{scene, clips}>
    this.prepared = new Map();  // modelId -> datos listos para instanciar
    this.pending = new Map();   // modelId -> Promise
    this.keys = new Map();      // modelId -> firma de la configuración
  }

  loadFile(assetId, ext, getBuffer, assets) {
    if (!this.files.has(assetId)) {
      this.files.set(assetId, getBuffer(assetId).then((b) => parseBuffer(b, ext, getBuffer, assets, assetId)).catch((e) => { this.files.delete(assetId); throw e; }));
    }
    return this.files.get(assetId);
  }

  invalidateFile(assetId) { this.files.delete(assetId); }

  // Biblioteca de animaciones del proyecto: todos los personajes pueden usarlas sin importarlas
  setLibrary(list) {
    this.library = (list || []).filter((a) => a?.assetId);
    this.libSig = this.library.map((a) => `${a.id}:${a.assetId}:${a.index}`).join(',');
  }

  signature(model) { return JSON.stringify([this.libSig || '', model.assetId, model.height, model.scale, model.scaleXYZ, model.inPlace, model.kind, model.anims, model.animLoops, model.retarget, model.mirror, model.animFiles.map((a) => a.assetId), model.files?.map((f) => f.assetId), model.handRot, model.handOffset, model.combo, model.animDirs, model.idles, model.idleRandom, model.idleFade, model.animRules, model.upFix]); }

  get(modelId) { return this.prepared.get(modelId) || null; }

  // aplica en vivo los cambios de materiales (sin volver a cargar el modelo)
  async applyMaterials(model, getBuffer) { const d = this.prepared.get(model.id); if (d) await applyMaterialEdits(d.template, model, getBuffer); }

  invalidate(modelId) { this.prepared.delete(modelId); this.pending.delete(modelId); this.keys.delete(modelId); }

  // Carga el modelo y sus animaciones; devuelve los datos listos (con caché)
  prepare(model, getBuffer, assets) {
    const sig = this.signature(model);
    if (this.keys.get(model.id) === sig && (this.prepared.has(model.id) || this.pending.has(model.id))) {
      return this.pending.get(model.id) || Promise.resolve(this.prepared.get(model.id));
    }
    this.keys.set(model.id, sig);
    const p = (async () => {
      const base = await this.loadFile(model.assetId, model.ext, getBuffer, assets);
      const all = [];
      base.clips.forEach((clip, i) => all.push({ key: `${model.assetId}#${i}`, name: clip.name || `Animación ${i + 1}`, clip, file: model.name }));
      for (const f of model.animFiles || []) {
        try {
          const a = await this.loadFile(f.assetId, f.ext, getBuffer, assets);
          a.clips.forEach((clip, i) => all.push({ key: `${f.assetId}#${i}`, name: a.clips.length > 1 ? `${f.name} (${clip.name || i + 1})` : f.name, clip, file: f.name, src: a.scene }));
        } catch (e) { console.warn('Animación no disponible', f.name, e); }
      }
      let tpl = base.scene;
      // orientación (modelos tumbados o mirando hacia otro lado): se gira dentro de un grupo
      if (base.wrap) { base.wrap.remove(tpl); base.wrap = null; }
      const uf = model.upFix;
      if (uf && (uf[0] || uf[1] || uf[2])) {
        const w = new THREE.Group(); w.name = 'Orientación';
        w.rotation.set(uf[0] * DEG, uf[1] * DEG, uf[2] * DEG);
        w.add(tpl); base.wrap = w; tpl = w;
      }
      // materiales editados en el editor de modelos (color, brillo, emisión, texturas…)
      try { await applyMaterialEdits(tpl, model, getBuffer); } catch (e) { console.warn('Materiales', e); }
      tpl.updateMatrixWorld(true);
      const box = visibleBox(tpl);   // solo lo que se ve (algunos GLB traen mallas ocultas de colisión o ayudas)
      const h = Math.max(0.0001, box.max.y - box.min.y);
      // Escala del modelo: altura (personajes) × escala general × escala por ejes.
      const heightScale = model.kind === 'character' ? (model.height || 1.8) / h : 1;
      const k = Math.max(0.0001, Number(model.scale) || 1);
      const a = Array.isArray(model.scaleXYZ) ? model.scaleXYZ : [1, 1, 1];
      const scaleVec = [0, 1, 2].map((i) => Math.max(0.0001, heightScale * k * (Number(a[i]) || 1)));
      const scale = scaleVec[1];
      const fix = (c, src) => {
        // con el esqueleto de origen se corrige la pose de reposo (ejes distintos de cada hueso: Blender, GLB, otros programas)
        let r = null;
        const mode = model.retarget || 'auto';
        // automático: corrige pose/ejes cuando los esqueletos difieren; si ya coinciden (Mixamo T-pose), conserva las pistas exactas
        if (src && src !== tpl && mode !== 'names') r = poseRetarget(c, src, tpl, mode === 'pose');
        if (!r) r = retargetClip(c, tpl);
        if (model.mirror) r = mirroredClip(r, tpl);   // huesos en espejo (lado invertido)
        const out = inPlaceClip(r, tpl);   // siempre en el sitio: el motor mueve al personaje
        out.userData = r.userData;
        return out;
      };
      // las animaciones ya adaptadas se guardan en memoria: cambiar de sección o de asignación no las recalcula
      const rk = (model.retarget || 'auto') + '|ip2|' + model.assetId;
      const fixed = all.map((a) => {
        let m = RETARGETED.get(a.clip);
        if (!m) RETARGETED.set(a.clip, (m = new Map()));
        if (!m.has(rk)) m.set(rk, fix(a.clip, a.src));
        return { ...a, clip: m.get(rk) };
      });
      for (const a of fixed) a.match = a.clip.userData?.match ?? 1;
      // biblioteca compartida: solo para modelos con esqueleto; se adapta a este esqueleto cuando se usa (no antes)
      let hasBones = false;
      tpl.traverse((o) => { if (o.isBone) hasBones = true; });
      if (hasBones && this.library?.length) {
        const files = new Map();
        for (const L of this.library) {
          if (files.has(L.assetId)) continue;
          try { files.set(L.assetId, await this.loadFile(L.assetId, L.ext, getBuffer, assets)); } catch (e) { console.warn('Biblioteca de animaciones:', L.name, e); files.set(L.assetId, null); }
        }
        for (const L of this.library) {
          const f = files.get(L.assetId), raw = f?.clips?.[L.index ?? 0];
          if (!raw) continue;
          let done = null;
          const get = () => {
            if (!done) {
              let m = RETARGETED.get(raw);
              if (!m) RETARGETED.set(raw, (m = new Map()));
              if (!m.has(rk)) m.set(rk, fix(raw, f.scene));
              done = m.get(rk);
            }
            return done;
          };
          const e = { key: 'lib:' + L.id, name: '🎞 ' + L.name, file: L.name, lib: true, src: f.scene };
          Object.defineProperty(e, 'clip', { get, enumerable: true });
          Object.defineProperty(e, 'match', { get: () => get().userData?.match ?? 1, enumerable: true });
          fixed.push(e);
        }
      }
      const fixedBy = Object.fromEntries(fixed.map((a) => [a.key, a]));
      const clips = {};
      // huecos del juego (idle, walk…) y animaciones extra con nombre propio (para self.play('nombre'))
      for (const [slot, key] of Object.entries(model.anims || {})) {
        if (!fixedBy[key]) continue;
        if (ANIM_SLOTS[slot]) clips[slot] = /_turn$/.test(slot) ? noYawClip(fixedBy[key].clip, tpl) : fixedBy[key].clip;
        else { const c = fixedBy[key].clip.clone(); c.userData = { ...fixedBy[key].clip.userData, loop: !!model.animLoops?.[slot] }; clips[slot] = c; }
      }
      const own0 = fixed.find((a) => !a.lib);
      if (!clips.idle && own0) clips.idle = own0.clip;
      // Reposo con variantes: al terminar una, se pasa a la siguiente (o a una al azar).
      // Se guardan como clips con nombre interno «idle», «idle2», «idle3»… y la lista de nombres.
      const idleNames = [];
      if (model.anims?.idle && fixedBy[model.anims.idle]) {
        idleNames.push('idle');
        for (const key of model.idles || []) {
          const e = fixedBy[key];
          if (!e) continue;
          const name = 'idle' + (idleNames.length + 1);
          clips[name] = e.clip;
          idleNames.push(name);
        }
      }
      // combos cuerpo a cuerpo: Golpe 1 = attack, luego combo_2, combo_3…
      (model.combo || []).forEach((key, i) => { if (fixedBy[key]) { const c = fixedBy[key].clip.clone(); c.userData = { ...fixedBy[key].clip.userData }; clips['combo_' + (i + 2)] = c; } });
      // animaciones con lado: la del otro lado se crea en espejo
      for (const slot of DIR_SLOTS) {
        if (!clips[slot]) continue;
        const side = model.animDirs?.[slot] === 'left' ? 'L' : 'R', other = side === 'R' ? 'L' : 'R';
        clips[slot + '_' + side] = clips[slot];
        try { clips[slot + '_' + other] = mirroredClip(clips[slot], tpl); } catch (e) { console.warn('Espejo', slot, e); clips[slot + '_' + other] = clips[slot]; }
      }
      const data = {
        model, template: tpl, scale, scaleVec, yOffset: -box.min.y * scaleVec[1], height: h * scaleVec[1],
        width: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * Math.max(scaleVec[0], scaleVec[2]),
        clips, allClips: fixed, idleNames, idleRandom: !!model.idleRandom,
        idleFade: Number(model.idleFade) || 0.25, animRules: model.animRules || [],
      };
      this.prepared.set(model.id, data);
      this.pending.delete(model.id);
      this.emit('ready', model.id);
      return data;
    })();
    p.catch((e) => { this.pending.delete(model.id); this.keys.delete(model.id); this.emit('error', model, e); });
    this.pending.set(model.id, p);
    return p;
  }

  async prepareAll(project, getBuffer, onProgress = null) {
    this.setLibrary(project.animations);
    const ids = new Set();
    const addModel = (ov) => { if (ov?.modelId) ids.add(ov.modelId); };
    for (const c of project.characters || []) if (c.modelId) ids.add(c.modelId);
    for (const e of project.entities || []) if (e.type === 'model' && e.modelId) ids.add(e.modelId);
    for (const e of project.entities || []) addModel(e.model);
    for (const ov of Object.values(project.modelOverrides || {})) addModel(ov);
    for (const it of project.items || []) addModel(it.model);
    // Las parts pueden usar modelos aunque no haya ninguna entidad en la escena:
    // el modelo de la pieza y los shapes de tipo "Modelo 3D" (base y variantes).
    for (const part of project.parts || []) {
      addModel(part.model);
      for (const s of part.shapes || []) addModel(s.model);
      for (const v of part.variants || []) {
        addModel(v.model);
        for (const s of v.shapes || []) addModel(s.model);
      }
    }
    const out = [];
    const list = [...ids].map((id) => (project.models || []).find((x) => x.id === id)).filter((m) => m?.assetId);
    let done = 0;
    onProgress?.(0, list.length, null);
    for (const m of list) {
      out.push(this.prepare(m, getBuffer, project.assets).catch((e) => console.warn('Modelo no cargado', m.name, e))
        .finally(() => { done++; onProgress?.(done, list.length, m); }));
    }
    await Promise.all(out);
  }

  // Sugiere qué animación va en cada hueco según el nombre del archivo
  autoMap(model, allClips) {
    const anims = { ...(model.anims || {}) };
    for (const [slot, re] of AUTO_MAP) {
      if (anims[slot]) continue;
      const hit = allClips.find((c) => re.test(c.name) && !Object.values(anims).includes(c.key));
      if (hit) {
        anims[slot] = hit.key;
        // lado de la animación según el nombre (left/izquierda); el otro lado se hace en espejo
        if (DIR_SLOTS.has(slot) && /left|izq/i.test(hit.name)) { model.animDirs ??= {}; model.animDirs[slot] = 'left'; }
      }
    }
    return anims;
  }
}

export const ModelCache = new ModelCacheClass();

// Crea una instancia del modelo con su propio esqueleto y mezclador de animaciones
export function instantiateModel(data) {
  const inner = SkeletonUtils.clone(data.template);
  const sv = data.scaleVec || [data.scale, data.scale, data.scale];
  inner.scale.set(inner.scale.x * sv[0], inner.scale.y * sv[1], inner.scale.z * sv[2]);
  inner.position.y = data.yOffset;
  const root = new THREE.Group();
  root.name = data.model.name;
  root.add(inner);
  let hand = null;
  inner.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.isSkinnedMesh) o.frustumCulled = false; }
    if (!hand && o.isBone && /right_?hand$/i.test(o.name)) hand = o;
  });
  const mixer = new THREE.AnimationMixer(inner);
  // Enchufe de la mano derecha (compensa la escala del modelo)
  const socket = new THREE.Group();
  socket.name = 'Mano';
  (hand || root).add(socket);
  root.updateMatrixWorld(true);
  const ws = new THREE.Vector3();
  (hand || root).getWorldScale(ws);
  socket.scale.setScalar(1 / (ws.x || 1));
  const r = data.model.handRot || [90, 0, 0], off = data.model.handOffset || [0, 0, 0];
  socket.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG);
  socket.position.set(off[0] / (ws.x || 1), off[1] / (ws.x || 1), off[2] / (ws.x || 1));
  const rig = { root, parts: {}, handR: socket, height: data.height, isModel: true, mixer, data };
  // no enumerable: así three no intenta copiarlo con JSON si alguien clona el objeto
  Object.defineProperty(root.userData, 'rig', { value: rig, writable: true, configurable: true, enumerable: false });
  // zonas dinámicas pintadas (pelo, ropa, cuerpo…)
  if (data.model.dyn?.paint && Object.keys(data.model.dyn.paint).length) rig.dyn = new DynZones(rig, data.model);
  return rig;
}

// Mismo interfaz que Animator, pero con AnimationMixer
export class MixerAnimator {
  constructor(rig) {
    this.mixer = rig.mixer;
    this.clips = rig.data.clips;
    this.actions = {};
    this.current = null;
    this.oneShot = null;
    // reposo con variantes: [idle, idle2, idle3…]; al terminar una se pasa a la siguiente
    this.idleNames = (rig.data.idleNames || []).filter((n) => this.clips[n]);
    this.idleRandom = !!rig.data.idleRandom;
    this.idleIndex = 0;
    this._idleTracked = null;
    this._idleLastT = undefined;
    this.idleFade = Number(rig.data.idleFade) || 0.25;
    // reglas de animación (sustituir una animación por otra según una condición)
    this.rules = (rig.data.animRules || []).filter((r) => r && r.slot && (r.use || []).length);
    this.state = {};
    this.rulePicks = {};
    this._ruleOn = new Set();
    // giro suave en el sitio (idle_turn / run_turn) para bots que giran con lookAt
    this._turn = null;
  }

  has(name) { return !!this.clips[name]; }
  // la primera que exista de la lista (las variantes que no se han puesto no se usan)
  best(...names) { return names.find((n) => n && this.clips[n]) || names[names.length - 1]; }
  get busy() { return !!this.oneShot; }
  action(name) { return (this.actions[name] ??= this.mixer.clipAction(this.clips[name])); }

  // ¿es una variante de reposo (idle, idle2…)?
  _isIdle(name) { return this.idleNames.length > 1 && name && this.idleNames.includes(name); }

  // estado actual del jugador para evaluar las reglas (salud, movimiento, agua…)
  setState(state) {
    this.state = state || {};
    // cuando una regla acaba de activarse, vuelve a elegir su variante al azar
    for (const r of this.rules) {
      const on = condTrue(r.cond, this.state);
      if (on && !this._ruleOn.has(r.id)) delete this.rulePicks[r.id];
      if (on) this._ruleOn.add(r.id); else this._ruleOn.delete(r.id);
    }
  }

  // resuelve una animación: si una regla activa la sustituye, devuelve la de reemplazo
  _resolve(name) {
    if (!this.rules.length) return name;
    for (const r of this.rules) {
      if (r.slot !== name || !condTrue(r.cond, this.state)) continue;
      const use = (r.use || []).filter(Boolean);
      if (!use.length) continue;
      if (use.length === 1) return use[0];
      let pick = this.rulePicks[r.id];
      if (!pick || !use.includes(pick)) {
        pick = r.random ? use[(Math.random() * use.length) | 0] : use[0];
        this.rulePicks[r.id] = pick;
      }
      return pick;
    }
    return name;
  }

  // multiplicador de velocidad de movimiento por las reglas activas (1 = normal)
  speedMultiplier() {
    let k = 1;
    for (const r of this.rules) if (r.speed != null && condTrue(r.cond, this.state)) k *= Number(r.speed) || 1;
    return k;
  }

  play(name, { restart = false, speed = 1, force = false, fade = 0.2 } = {}) {
    // reglas de animación: sustituir una animación por otra si se cumple su condición
    name = this._resolve(name);
    // con variantes de reposo, «idle» se resuelve a la variante que toca ahora
    if (name === 'idle' && this.idleNames.length > 1) name = this.idleNames[this.idleIndex % this.idleNames.length];
    if (!this.clips[name]) {
      if (name === 'run' && this.clips.walk) return this.play('walk', { restart, speed: speed * 1.5, force });
      return;
    }
    if (this.oneShot && !force) { this.oneShot.back = name; return; }
    // salía de una mezcla: las animaciones mezcladas se desvanecen y entra esta sola
    if (this.mix) {
      for (const [n, m] of Object.entries(this.mix)) if (n !== name) { m.a.stopFading(); m.a.fadeOut(fade); }
      const keep = this.mix[name];
      this.mix = null;
      this.current = null;
      if (keep) { keep.a.stopFading(); keep.a.setEffectiveTimeScale(speed); this.current = name; keep.a.setEffectiveWeight(1); return; }
    }
    const a = this.action(name);
    if (this.current === name && !restart) { a.timeScale = speed; return; }
    if (speed < 0 && !this.actions[name]?.isRunning?.()) a.time = this.clips[name].duration;
    a.reset();
    // las variantes de reposo siempre se reproducen en bucle: el cambio de variante lo decide _idleTick al completar un bucle
    const idleVar = this._isIdle(name);
    a.setLoop(idleVar ? THREE.LoopRepeat : loops(name, this.clips) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !idleVar && !loops(name, this.clips);
    a.timeScale = speed;
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.play();
    const prev = this.current && this.current !== name && this.actions[this.current];
    if (prev) prev.crossFadeTo(a, fade, false);
    else a.fadeIn(0.15);
    if (force) this.oneShot = null;
    this.current = name;
  }

  // Mezcla de varias a la vez (andar + estrafe + giro…): weights = { nombre: { w, ts } }
  // Los pesos cambian suave (fade s) y los pasos van sincronizados (misma fase del ciclo).
  blendTo(weights, fade = 0.2) {
    if (this.oneShot) { let best = null, bw = -1; for (const [n, o] of Object.entries(weights)) if (o.w > bw) { bw = o.w; best = n; } this.oneShot.back = best; this.pendingMix = weights; return; }
    if (!this.mix) {
      this.mix = {};
      // la que sonaba sola entra en la mezcla con su peso actual
      if (this.current && this.actions[this.current]) {
        const a = this.actions[this.current];
        const w = a.getEffectiveWeight();
        a.stopFading();
        this.mix[this.current] = { a, w, target: 0, ts: a.timeScale };
      }
      for (const a of Object.values(this.actions)) if (!this.mix[a.getClip().name] && a.isRunning() && a.getEffectiveWeight() > 0.01) { /* lo que se esté desvaneciendo sigue solo */ }
    }
    this.mixFade = (this.idleNames.length > 1 && weights.idle) ? Math.max(fade, this.idleFade) : fade;
    for (const m of Object.values(this.mix)) m.target = 0;
    let best = null, bw = -1;
    for (const [n0, o] of Object.entries(weights)) {
      // reglas de animación y variantes de reposo
      let n = this._resolve(n0);
      if (n === 'idle' && this.idleNames.length > 1) n = this.idleNames[this.idleIndex % this.idleNames.length];
      if (!this.clips[n]) continue;
      let m = this.mix[n];
      if (!m) {
        const a = this.action(n);
        a.stopFading();
        a.reset();
        a.setLoop(THREE.LoopRepeat, Infinity);
        a.clampWhenFinished = false;
        a.enabled = true;
        a.setEffectiveWeight(0);
        a.play();
        m = this.mix[n] = { a, w: 0, target: 0, ts: o.ts };
      }
      m.target = o.w;
      if (m.ts !== o.ts) { m.ts = o.ts; }
      m.a.setEffectiveTimeScale(o.ts * (this.mixSpeed || 1));
      if (o.w > bw) { bw = o.w; best = n; }
    }
    this.current = best;
  }

  _updateMix(dt) {
    const k = 1 - Math.exp(-dt / Math.max(0.03, (this.mixFade || 0.2) / 3));
    let master = null;
    for (const [n, m] of Object.entries(this.mix)) {
      m.w += (m.target - m.w) * k;
      if (m.target === 0 && m.w < 0.005) { m.a.setEffectiveWeight(0); m.a.stop(); delete this.mix[n]; continue; }
      m.a.setEffectiveWeight(m.w);
      if (!master || m.w > master.w) master = m;
    }
    // pasos sincronizados: las que van en el mismo sentido comparten la fase del ciclo de la principal
    if (master) {
      const md = master.a.getClip().duration || 1, ph = (master.a.time % md) / md;
      for (const m of Object.values(this.mix)) {
        if (m === master || Math.sign(m.ts) !== Math.sign(master.ts) || /turn/.test(m.a.getClip().name)) continue;
        const d = m.a.getClip().duration || 1;
        m.a.time = ph * d;
        m.a.setEffectiveTimeScale(m.ts * d / md);
      }
    }
  }

  playOnce(name, onDone, speed = 1) {
    if (!this.clips[name]) { onDone?.(); return; }
    if (this.mix) { for (const m of Object.values(this.mix)) { m.a.stopFading(); m.a.fadeOut(0.15); } this.mix = null; this.current = null; }
    const back = this.oneShot ? this.oneShot.back : this.current;
    this.oneShot = null;
    this.play(name, { restart: true, speed });
    this.oneShot = { name, back, onDone, t: this.clips[name].duration / speed };
  }

  // Capa de giro en el sitio (idle_turn_L/R, run_turn_L/R): se superpone a la
  // animación actual sin tocar this.current, para que los bots giren suave al mirar.
  setTurn(name, weight) {
    const a = name && this.clips[name] ? this.action(name) : null;
    if (!a || weight <= 0.001) {
      if (this._turn) { const prev = this.actions[this._turn.name]; prev?.setEffectiveWeight(0); prev?.stop(); }
      this._turn = null;
      return;
    }
    this._turn = { name, w: Math.min(1, weight) };
  }

  update(dt) {
    if (this.mix) this._updateMix(dt);
    else if (this.current && this.actions[this.current]) {
      // con giro activo, la animación base baja su peso para dejar sitio al giro
      this.actions[this.current].setEffectiveWeight(this._turn ? 1 - this._turn.w : 1);
    }
    if (this._turn) {
      const a = this.action(this._turn.name);
      if (!a.isRunning()) { a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.clampWhenFinished = false; a.enabled = true; a.setEffectiveWeight(0); a.play(); }
      a.setEffectiveWeight(this._turn.w);
    }
    this.mixer.update(dt);
    if (this.oneShot) {
      this.oneShot.t -= dt;
      if (this.oneShot.t <= 0.05) {
        const o = this.oneShot;
        this.oneShot = null;
        o.onDone?.();
        if (o.back && !this.oneShot) this.play(o.back, { force: true });
      }
    }
    this._idleTick();
  }

  // Reposo con variantes: al completar un bucle de la variante actual, pasa a la siguiente.
  _idleTick() {
    if (this.idleNames.length <= 1) return;
    const cur = this._isIdle(this.current) ? this.current : null;
    if (cur !== this._idleTracked) { this._idleTracked = cur; this._idleLastT = undefined; }
    if (!cur) return;
    const a = this.actions[cur];
    if (!a || !a.isRunning()) { this._idleLastT = undefined; return; }
    const t = a.time;
    if (this._idleLastT !== undefined && t < this._idleLastT - 0.02) this._advanceIdle();
    this._idleLastT = t;
  }

  _advanceIdle() {
    if (this.idleNames.length <= 1) return;
    if (this.idleRandom) {
      let n = this.idleIndex;
      do { n = Math.floor(Math.random() * this.idleNames.length); } while (n === this.idleIndex && this.idleNames.length > 1);
      this.idleIndex = n;
    } else {
      this.idleIndex = (this.idleIndex + 1) % this.idleNames.length;
    }
    this._idleTracked = null;
    this._idleLastT = undefined;
    // fuera de la mezcla (play simple) la siguiente variante entra ya; en mezcla lo hace el siguiente blendTo
    if (!this.mix && this._isIdle(this.current)) this.play('idle', { restart: true, fade: this.idleFade });
  }
}

// Reproduce cualquier animación (para la vista previa del editor)
export function previewClip(rig, clip) {
  if (rig.root.userData.autoRigPose) return;   // en modo huesos se mantiene la T-pose
  rig.mixer.stopAllAction();
  if (!clip) return;
  const a = rig.mixer.clipAction(clip);
  a.reset().setLoop(THREE.LoopRepeat, Infinity).play();
}

// ======================= Materiales y texturas de los modelos =======================
// model.materials = { clave: { color, roughness, metalness, emissive, emissiveIntensity, opacity, transparent, alphaTest,
//   doubleSide, envMapIntensity, shininess, specular, normalScale, pbr, map, emissiveMap, normalMap } }
// Texturas: id de imagen del proyecto, 'none' para quitarla; sin valor = la original del modelo.
const MAT_PROPS = ['color', 'roughness', 'metalness', 'emissive', 'emissiveIntensity', 'opacity', 'transparent', 'alphaTest', 'side', 'envMapIntensity', 'shininess', 'specular', 'normalScale', 'flatShading', 'map', 'emissiveMap', 'normalMap'];
export const TEX_SLOTS = { map: 'Textura (color)', emissiveMap: 'Textura de emisión', normalMap: 'Mapa de relieve (normal)' };

// lista estable de materiales del modelo: [{ key, mat, meshes }]
export function modelMaterials(root) {
  if (MAT_LIST.has(root)) return MAT_LIST.get(root);
  const list = [], seen = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const arr = Array.isArray(o.material) ? o.material : [o.material];
    arr.forEach((m, slot) => {
      if (!m) return;
      if (!seen.has(m)) { const e = { key: (m.name || 'Material') + '#' + list.length, mat: m, meshes: [] }; seen.set(m, e); list.push(e); }
      seen.get(m).meshes.push([o, Array.isArray(o.material) ? slot : -1]);
    });
  });
  MAT_LIST.set(root, list);
  return list;
}

const texCacheM = new Map();
// datos internos fuera de userData: three copia userData con JSON al clonar (con texturas tardaba muchísimo)
const MAT_LIST = new WeakMap(), ORIG = new WeakMap(), PBR = new WeakMap(), TYPED = new WeakMap();
export const hasPbrVersion = (m) => PBR.has(m);
async function loadTex(id, getBuffer, srgb, flipY) {
  const k = id + (srgb ? ':s' : ':l') + (flipY ? ':f' : '');
  if (!texCacheM.has(k)) texCacheM.set(k, (async () => {
    const buf = await getBuffer(id);
    const head = new TextDecoder().decode(new Uint8Array(buf).subarray(0, 200));
    const url = URL.createObjectURL(new Blob([buf], { type: head.includes('<svg') ? 'image/svg+xml' : 'image/png' }));
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const t = new THREE.Texture(img);
    t.flipY = flipY; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4; t.needsUpdate = true;
    return t;
  })());
  return texCacheM.get(k);
}

export async function applyMaterialEdits(root, model, getBuffer) {
  const edits = model.materials || {};
  for (const e of modelMaterials(root)) {
    const o = e.mat;
    if (!ORIG.has(o)) ORIG.set(o, Object.fromEntries(MAT_PROPS.filter((p) => o[p] !== undefined).map((p) => [p, o[p]?.clone ? o[p].clone() : o[p]])));
    const ed = edits[e.key] || {};
    // tipo de material (shader): PBR, Toon, Sin luz, Emisión, Lambert, Phong
    let m = o;
    if (ed.type && ed.type !== materialTypeOf(o)) {
      let cache = TYPED.get(o);
      if (!cache) { cache = {}; TYPED.set(o, cache); }
      if (!cache[ed.type]) cache[ed.type] = convertMaterialType(o, ed.type);
      m = cache[ed.type];
    } else if (ed.pbr && !o.isMeshStandardMaterial) {
      // convertir a material PBR (brillo y metal reales) si el modelo trae uno antiguo (Phong/Lambert/Basic)
      if (!PBR.has(o)) PBR.set(o, new THREE.MeshStandardMaterial({ name: o.name, color: o.color?.clone(), map: o.map, emissive: o.emissive?.clone(), emissiveMap: o.emissiveMap, normalMap: o.normalMap, transparent: o.transparent, opacity: o.opacity, alphaTest: o.alphaTest, side: o.side, roughness: 0.6, metalness: 0 }));
      m = PBR.get(o);
    }
    if (!ORIG.has(m)) ORIG.set(m, Object.fromEntries(MAT_PROPS.filter((p) => m[p] !== undefined).map((p) => [p, m[p]?.clone ? m[p].clone() : m[p]])));
    for (const [mesh, slot] of e.meshes) { if (slot < 0) mesh.material = m; else mesh.material[slot] = m; }
    e.current = m;
    // volver a lo original y aplicar los cambios
    const orig = ORIG.get(m);
    for (const [p, v] of Object.entries(orig)) { if (v?.isColor || v?.isVector2) m[p].copy(v); else m[p] = v; }
    if (ed.color !== undefined && m.color) m.color.set(ed.color);
    if (ed.emissive !== undefined && m.emissive) m.emissive.set(ed.emissive);
    if (ed.specular !== undefined && m.specular) m.specular.set(ed.specular);
    for (const p of ['roughness', 'metalness', 'emissiveIntensity', 'opacity', 'alphaTest', 'envMapIntensity', 'shininess']) if (ed[p] !== undefined && m[p] !== undefined) m[p] = ed[p];
    if (ed.transparent !== undefined) m.transparent = ed.transparent;
    if (ed.doubleSide !== undefined) m.side = ed.doubleSide ? THREE.DoubleSide : (orig.side ?? THREE.FrontSide);
    if (ed.flatShading !== undefined) m.flatShading = ed.flatShading;
    if (ed.normalScale !== undefined && m.normalScale) m.normalScale.set(ed.normalScale, ed.normalScale);
    for (const slot of Object.keys(TEX_SLOTS)) {
      const id = ed[slot];
      if (id === undefined || !(slot in m)) continue;
      if (id === 'none') { m[slot] = null; continue; }
      try {
        const flip = orig.map ? orig.map.flipY : !/\.(glb|gltf)$/i.test(model.name || '') && (model.srcExt || model.ext) !== 'glb' && model.srcExt !== 'gltf';
        m[slot] = await loadTex(id, getBuffer, slot !== 'normalMap', flip);
      } catch (err) { console.warn('Textura', err); }
    }
    // la emisión sin color no se ve: si hay mapa de emisión o intensidad, emisión blanca por defecto
    if (m.emissive && (ed.emissiveMap && ed.emissiveMap !== 'none') && ed.emissive === undefined && m.emissive.getHex() === 0) m.emissive.set('#ffffff');
    // modo mojado: lo del modelo + lo de este material (se copia al clonar el material)
    m.userData.wetCfg = { ...(model.wet || {}), ...(ed.wet || {}) };
    // refracción/deformación de textura: preset o mapa propio por material
    const rc = { ...(model.refract || {}), ...(ed.refract || {}) };
    if (!rc.preset || rc.preset === 'none') rc.k = 0;
    else {
      const pr = REFRACT_PRESETS[rc.preset] || REFRACT_PRESETS.cristal;
      if (rc.k === undefined) rc.k = pr.k;
      if (rc.mode === undefined) rc.mode = pr.mode;
      if (rc.scale === undefined) rc.scale = pr.scale;
      if (rc.chroma === undefined) rc.chroma = pr.chroma;
      if (!rc.tint) rc.tint = pr.tint;
    }
    m.userData.refractCfg = rc;
    if (rc.map && rc.map !== 'none') {
      try {
        const flip = orig.map ? orig.map.flipY : !/\.(glb|gltf)$/i.test(model.name || '') && (model.srcExt || model.ext) !== 'glb' && model.srcExt !== 'gltf';
        setRefractMap(rc.map, await loadTex(rc.map, getBuffer, false, flip));
      } catch (err) { console.warn('Mapa de refracción', err); }
    }
    m.needsUpdate = true;
  }
  // capas de material (óxido, musgo, suciedad…) encima de todo el modelo
  try { applyMaterialLayers(root, model.layers, getBuffer); } catch (err) { console.warn('Capas de material', err); }
}

// ======================= Cambiar el modelo de cualquier elemento =======================
// ov = { modelId, fit: 'size'|'height'|'length'|'none', rot: grados, scale: número, offset: [x,y,z], align: 'bottom'|'center' }
export const FIT_MODES = {
  size: 'Ajustar al tamaño exacto (estirar)',
  height: 'Misma altura (sin deformar)',
  length: 'Mismo largo (sin deformar)',
  none: 'Tamaño real del modelo',
};

// Clave del tipo de elemento para los reemplazos globales (todos los pinos, todas las paredes…)
export function overrideKeyOf(ent) {
  if (ent.type === 'prop') return 'prop:' + ent.prop;
  // Una pieza convertida en Part se identifica por partId, aunque ent.piece
  // conserve el tipo original (muro, suelo…) para la rejilla y la salud.
  if (ent.type === 'build') return 'piece:' + (ent.partId || ent.piece);
  if (ent.type === 'vehicle') return 'vehicle:' + (ent.vehicle?.kind || 'car');
  return null;
}

export function findOverride(project, ent) {
  // 1) modelo fijado en esta entidad, 2) modelo de la Part y su override global,
  // 3) override heredado de la pieza original (proyectos antiguos).
  if (ent.model?.modelId) return ent.model;
  if (ent.type === 'build' && ent.partId) {
    const part = project?.parts?.find((p) => p.id === ent.partId);
    const partKey = 'piece:' + ent.partId;
    const partOverride = project?.modelOverrides?.[partKey];
    if (partOverride?.modelId) return partOverride;
    if (part?.model?.modelId) return part.model;
  }
  const k = overrideKeyOf(ent);
  const ov = (k && project?.modelOverrides?.[k]?.modelId) ? project.modelOverrides[k] : null;
  if (ov) return ov;
  if (ent.type === 'build' && ent.partId && ent.partId !== ent.piece) {
    const legacy = project?.modelOverrides?.['piece:' + ent.piece];
    if (legacy?.modelId) return legacy;
  }
  return null;
}

// Pone el modelo en lugar de la forma original. La forma original queda invisible (sigue sirviendo de colisión).
// Devuelve el rig del modelo o null si el modelo aún no está cargado.
export function applyModelOverride(obj, ov, defaults = {}) {
  const data = ov?.modelId && ModelCache.get(ov.modelId);
  if (!data) return null;
  obj.updateMatrixWorld(true);
  // los adornos de una Part (marcos, pasamanos, modelos extra…) se ven aparte y no estiran el modelo
  const decor = (o) => { for (let q = o; q && q !== obj; q = q.parent) if (q.userData.partDecor) return true; return false; };
  const ref = new THREE.Box3(), _b = new THREE.Box3();
  obj.traverse((o) => {
    if (!o.isMesh || decor(o) || !solidMesh(o, obj)) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    ref.union(_b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
  });
  if (ref.isEmpty()) ref.copy(visibleBox(obj));
  if (ref.isEmpty() || ref.getSize(new THREE.Vector3()).lengthSq() < 1e-8) ref.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  obj.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && !decor(o)) { o.visible = false; o.castShadow = false; o.userData.hiddenByModel = true; } });
  const rig = instantiateModel(data);
  const holder = new THREE.Group();
  holder.name = 'Modelo';
  const inner = rig.root;
  inner.rotation.set(((ov.rotX || 0) * Math.PI) / 180, ((ov.rot ?? defaults.rot ?? 0) * Math.PI) / 180, ((ov.rotZ || 0) * Math.PI) / 180);
  holder.add(inner);
  holder.updateMatrixWorld(true);
  const mb = visibleBox(holder);
  const R = ref.getSize(new THREE.Vector3()), M = mb.getSize(new THREE.Vector3()).max(new THREE.Vector3(1e-4, 1e-4, 1e-4));
  const fit = ov.fit || defaults.fit || 'height';
  const k = ov.scale ?? 1;
  if (fit === 'size') holder.scale.set((R.x / M.x) * k, (R.y / M.y) * k, (R.z / M.z) * k);
  else if (fit === 'length') { const f = (Math.max(R.x, R.y, R.z) / Math.max(M.x, M.y, M.z)) * k; holder.scale.setScalar(f); }
  else if (fit === 'height') holder.scale.setScalar((R.y / M.y) * k);
  else holder.scale.setScalar(k);
  holder.updateMatrixWorld(true);
  const nb = visibleBox(holder), rc = ref.getCenter(new THREE.Vector3()), nc = nb.getCenter(new THREE.Vector3());
  const align = ov.align || defaults.align || 'bottom';
  holder.position.set(rc.x - nc.x, align === 'center' ? rc.y - nc.y : ref.min.y - nb.min.y, rc.z - nc.z);
  const off = ov.offset || [0, 0, 0];
  holder.position.x += off[0] || 0; holder.position.y += off[1] || 0; holder.position.z += off[2] || 0;
  obj.add(holder);
  Object.defineProperty(obj.userData, 'modelOverride', { value: rig, writable: true, configurable: true, enumerable: false });
  return rig;
}

// ======================= Espejo de animaciones (derecha ⇄ izquierda) =======================
// Se calcula en el espacio del personaje: cada hueso toma la orientación de su pareja del otro lado,
// reflejada en el plano del medio del cuerpo, y se corrige con las poses de reposo (vale para cualquier esqueleto).
const MIRROR_CACHE = new WeakMap();
const swapSide = (n) => {
  for (const [a, b] of [['Left', 'Right'], ['left', 'right'], ['LEFT', 'RIGHT']]) {
    if (n.includes(a)) return n.split(a).join(b);
    if (n.includes(b)) return n.split(b).join(a);
  }
  // trozos sueltos l / r / L / R separados por _ . - o espacio (mano.L, L_Hand, Bind_734_l_leg…)
  const sw = { L: 'R', R: 'L', l: 'r', r: 'l' };
  const parts = n.split(/([._ -])/);
  for (let i = 0; i < parts.length; i += 2) if (sw[parts[i]]) { parts[i] = sw[parts[i]]; return parts.join(''); }
  return n;
};


export function mirroredClip(clip, tpl) {
  let byTpl = MIRROR_CACHE.get(clip);
  if (!byTpl) MIRROR_CACHE.set(clip, (byTpl = new WeakMap()));
  if (byTpl.has(tpl)) return byTpl.get(tpl);
  tpl.updateMatrixWorld(true);
  const bones = [];
  tpl.traverse((o) => { if (o.isBone) bones.push(o); });
  const byName = new Map(bones.map((b) => [b.name, b]));
  const san = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
  const bySan = new Map(bones.map((b) => [san(b.name), b]));
  const partner = new Map(bones.map((b) => [b, byName.get(swapSide(b.name)) || b]));
  // eje de lado a lado del cuerpo (de la derecha a la izquierda), sacado de las parejas de huesos
  const tplInvM = new THREE.Matrix4().copy(tpl.matrixWorld).invert();
  const posT = (b) => b.getWorldPosition(new THREE.Vector3()).applyMatrix4(tplInvM);
  const axis = new THREE.Vector3();
  for (const b of bones) { const q = partner.get(b); if (q !== b && /left|Left|LEFT|[._ -][Ll]$|^[Ll][._ -]/.test(b.name)) axis.add(posT(b).sub(posT(q))); }
  if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
  axis.normalize();
  const reflQ = (q) => { const v = new THREE.Vector3(q.x, q.y, q.z), r = axis.clone().multiplyScalar(2 * v.dot(axis)).sub(v); return new THREE.Quaternion(r.x, r.y, r.z, q.w); };
  const hipsB = bones.find((b) => !b.parent?.isBone) || bones[0];
  const center = hipsB ? posT(hipsB) : new THREE.Vector3();
  // orientación global de reposo (respecto a la raíz del modelo) de cada hueso y de lo que no es hueso
  const tplInv = new THREE.Quaternion();
  tpl.getWorldQuaternion(tplInv).invert();
  const Grest = new Map(), staticG = new Map();
  for (const b of bones) Grest.set(b, tplInv.clone().multiply(b.getWorldQuaternion(new THREE.Quaternion())));
  const gOf = (o) => {   // global de un padre que no es hueso (fijo)
    if (!o || o === tpl) return new THREE.Quaternion();
    if (!staticG.has(o)) staticG.set(o, tplInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())));
    return staticG.get(o);
  };
  const C = new Map(bones.map((b) => [b, reflQ(Grest.get(partner.get(b))).invert().multiply(Grest.get(b))]));
  // pistas de rotación por hueso
  const qTracks = new Map(), pTracks = [];
  for (const t of clip.tracks) {
    const pn = THREE.PropertyBinding.parseTrackName(t.name);
    const b = byName.get(pn.nodeName) || bySan.get(san(pn.nodeName));
    if (!b) continue;
    if (pn.propertyName === 'quaternion') qTracks.set(b, t);
    else if (pn.propertyName === 'position') pTracks.push([b, t]);
  }
  const timeSet = new Set();
  for (const t of qTracks.values()) for (const x of t.times) timeSet.add(Math.round(x * 1000) / 1000);
  const times = [...timeSet].sort((a, b) => a - b);
  if (!times.length) return clip;
  const interp = new Map([...qTracks].map(([b, t]) => [b, t.createInterpolant()]));
  const out = new Map(bones.map((b) => [b, new Float32Array(times.length * 4)]));
  const L = new Map(), G = new Map(), M = new Map(), tmp = new THREE.Quaternion();
  times.forEach((tm, fi) => {
    for (const b of bones) {
      const it = interp.get(b);
      if (it) { const v = it.evaluate(tm); L.set(b, new THREE.Quaternion(v[0], v[1], v[2], v[3])); } else L.set(b, b.quaternion.clone());
    }
    for (const b of bones) G.set(b, (b.parent?.isBone ? G.get(b.parent) : gOf(b.parent)).clone().multiply(L.get(b)));
    for (const b of bones) M.set(b, reflQ(G.get(partner.get(b))).multiply(C.get(b)));
    for (const b of bones) {
      const pg = b.parent?.isBone ? M.get(b.parent) : gOf(b.parent);
      tmp.copy(pg).invert().multiply(M.get(b)).normalize();
      out.get(b).set([tmp.x, tmp.y, tmp.z, tmp.w], fi * 4);
    }
  });
  const tracks = [];
  for (const b of bones) if (qTracks.has(b) || qTracks.has(partner.get(b))) tracks.push(new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, out.get(b)));
  // desplazamiento de la cadera: se refleja el lado (eje X del personaje)
  // solo la del hueso más alto que se desplaza (la cadera); las demás son distancias fijas entre huesos
  const depth = (b) => { let d = 0; for (let x = b; x?.parent?.isBone; x = x.parent) d++; return d; };
  const minD = Math.min(...pTracks.map(([b]) => depth(b)));
  for (const [b, t] of pTracks.filter(([bb]) => depth(bb) === minD)) {
    // en el espacio del padre (fijo): se refleja respecto al plano del medio del cuerpo
    const par = b.parent || tpl;
    const toT = new THREE.Matrix4().multiplyMatrices(tplInvM, par.matrixWorld), fromT = toT.clone().invert();
    const vals = new Float32Array(t.values.length), v = new THREE.Vector3();
    for (let i = 0; i < t.values.length; i += 3) {
      v.set(t.values[i], t.values[i + 1], t.values[i + 2]).applyMatrix4(toT);
      v.addScaledVector(axis, -2 * v.clone().sub(center).dot(axis));
      v.applyMatrix4(fromT);
      vals[i] = v.x; vals[i + 1] = v.y; vals[i + 2] = v.z;
    }
    tracks.push(new THREE.VectorKeyframeTrack(partner.get(b).name + '.position', t.times, vals));
  }
  const m = new THREE.AnimationClip(clip.name + ' (espejo)', clip.duration, tracks);
  m.userData = { ...(clip.userData || {}), mirrored: true };
  byTpl.set(tpl, m);
  return m;
}
