// Modelos y texturas comprimidos.
//
// 1) Carga de GLB comprimidos: Draco y meshopt (geometría) y KTX2/Basis (texturas que la tarjeta gráfica
//    lee comprimidas). Muchos modelos de Sketchfab o exportados desde Blender vienen así y antes no se abrían.
// 2) Tamaño máximo de las texturas según la calidad: una textura de 4096×4096 gasta ~90 MB de memoria
//    gráfica; a 2048 gasta ~22 MB y de lejos se ve igual. En móvil es la diferencia entre ir o cerrarse.
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Carpeta de los decodificadores (draco/, basis/) en el editor, la app instalada y los juegos exportados
function libsURL(sub) {
  if (globalThis.EGD_THREE_LIBS) return new URL(globalThis.EGD_THREE_LIBS + sub, location.href).href;   // versión web (todo en un archivo)
  const tries = [
    () => new URL('../libs/' + sub, import.meta.resolve('three/addons/loaders/GLTFLoader.js')).href,
    () => new URL('../../node_modules/three/examples/jsm/libs/' + sub, import.meta.url).href,   // editor (src/engine)
    () => new URL('../lib/three/addons/libs/' + sub, import.meta.url).href,                    // juego exportado (game/engine)
  ];
  for (const t of tries) { try { return t(); } catch { /* siguiente */ } }
  return 'lib/three/addons/libs/' + sub;
}

let draco = null, ktx2 = null, ktxRenderer = null;

// Lo que pide un GLB (sin abrirlo entero): la lista «extensionsUsed» del JSON
export function glbExtensions(buffer) {
  try {
    const u8 = new Uint8Array(buffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let json;
    if (dv.getUint32(0, true) === 0x46546c67) {          // 'glTF' binario
      const len = dv.getUint32(12, true);
      json = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + len)));
    } else json = JSON.parse(new TextDecoder().decode(u8));
    return json.extensionsUsed || [];
  } catch { return []; }
}

// Prepara un GLTFLoader para leer cualquier GLB comprimido
export function setupCompressedGLTF(loader, buffer) {
  loader.setMeshoptDecoder(MeshoptDecoder);
  const used = buffer ? glbExtensions(buffer) : [];
  if (used.includes('KHR_draco_mesh_compression')) {
    draco ??= new DRACOLoader().setDecoderPath(libsURL('draco/gltf/'));
    loader.setDRACOLoader(draco);
  }
  if (used.includes('KHR_texture_basisu')) {
    if (!ktx2) {
      ktx2 = new KTX2Loader().setTranscoderPath(libsURL('basis/'));
      // solo hace falta saber qué formatos comprimidos admite esta tarjeta gráfica
      try {
        ktxRenderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false });
        ktx2.detectSupport(ktxRenderer);
      } catch (e) { console.warn('KTX2: no se pudo comprobar la tarjeta gráfica', e); }
    }
    loader.setKTX2Loader(ktx2);
  }
  return loader;
}

// ---------- Tamaño máximo de texturas ----------
const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'displacementMap',
  'lightMap', 'specularMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
  'transmissionMap', 'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap', 'anisotropyMap', 'specularIntensityMap', 'specularColorMap'];

const sizeOf = (img) => [img?.naturalWidth || img?.videoWidth || img?.width || 0, img?.naturalHeight || img?.videoHeight || img?.height || 0];

async function shrinkImage(img, max) {
  if (!img) return null;
  if (img instanceof HTMLImageElement && !(img.complete && img.naturalWidth)) {
    // texturas de FBX/OBJ: aún cargando
    try { await Promise.race([img.decode(), new Promise((_, r) => setTimeout(() => r(new Error('tiempo')), 15000))]); } catch { return null; }
  }
  const [w, h] = sizeOf(img);
  if (!w || !h || Math.max(w, h) <= max) return null;
  const k = max / Math.max(w, h);
  const nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
  if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
    return createImageBitmap(img, { resizeWidth: nw, resizeHeight: nh, resizeQuality: 'high' });
  }
  const c = document.createElement('canvas');
  c.width = nw; c.height = nh;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, nw, nh);
  return c;
}

// Reduce las texturas de un modelo que pasen de `max` píxeles de lado. Devuelve cuántas cambió.
export async function limitTextures(root, max) {
  if (!root || !max || max >= 16384) return 0;
  const done = new Map();   // imagen original → reducida (varias texturas pueden compartir imagen)
  const textures = new Set();
  root.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m) continue;
      for (const k of TEX_KEYS) { const t = m[k]; if (t?.isTexture && !t.isCompressedTexture && !t.isDataTexture && !t.isRenderTargetTexture) textures.add(t); }
    }
  });
  let n = 0;
  for (const t of textures) {
    const img = t.image;
    if (!img) continue;
    let p = done.get(img);
    if (p === undefined) { p = shrinkImage(img, max).catch(() => null); done.set(img, p); }
    const small = await p;
    if (!small) continue;
    t.image = small;
    t.needsUpdate = true;
    t.userData.egdShrunk = sizeOf(img);
    n++;
  }
  return n;
}

// memoria gráfica aproximada de las texturas de un modelo (con mipmaps), en bytes
export function textureMemory(root) {
  const seen = new Set();
  let bytes = 0;
  root?.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m) continue;
      for (const k of TEX_KEYS) {
        const t = m[k];
        if (!t?.isTexture || seen.has(t.image)) continue;
        seen.add(t.image);
        const [w, h] = sizeOf(t.image);
        bytes += w * h * 4 * 1.33;
      }
    }
  });
  return bytes;
}
