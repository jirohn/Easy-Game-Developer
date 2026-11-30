// Vista previa en GIF de una animación de la biblioteca.
// Si el archivo trae un personaje (malla con esqueleto) se dibuja ese; si solo trae huesos (las animaciones
// «sin piel» de Mixamo), un maniquí de palos con esos mismos huesos. Los GIF se guardan para no repetirlos.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { GIFEncoder, quantize, applyPalette } from './vendor/gifenc.bundle.js';

const SIZE = 128, BG = 0x1d2430;
let R = null;
function renderer() {
  if (!R) {
    R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    R.setPixelRatio(1);
    R.setSize(SIZE, SIZE, false);
    R.outputColorSpace = THREE.SRGBColorSpace;
  }
  return R;
}

// ---------- caché (IndexedDB) ----------
let dbp = null;
const db = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('egd-anim-gifs', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('gifs');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
async function cacheGet(key) {
  try { const d = await db(); return await new Promise((res) => { const q = d.transaction('gifs').objectStore('gifs').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch { return null; }
}
async function cachePut(key, val) {
  try { const d = await db(); await new Promise((res) => { const t = d.transaction('gifs', 'readwrite'); t.objectStore('gifs').put(val, key); t.oncomplete = res; t.onerror = res; }); } catch { /* sin caché */ }
}

const toDataURL = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return 'data:image/gif;base64,' + btoa(s);
};

// Maniquí de palos: un cilindro entre cada hueso animado y su padre, y una bola en cada articulación
function stickFigure(root, clip) {
  const names = new Set(clip.tracks.map((t) => t.name.slice(0, t.name.lastIndexOf('.'))));
  const nodes = [];
  root.traverse((o) => { if (o.isBone || names.has(o.name)) nodes.push(o); });
  const set = new Set(nodes);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const n of nodes) box.expandByPoint(n.getWorldPosition(new THREE.Vector3()));
  const h = Math.max(0.01, box.max.y - box.min.y);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffb347, roughness: 0.6 });
  const joint = new THREE.SphereGeometry(h * 0.025, 8, 6), limb = new THREE.CylinderGeometry(h * 0.018, h * 0.018, 1, 6);
  limb.translate(0, 0.5, 0);
  const g = new THREE.Group();
  const parts = [];
  for (const n of nodes) {
    const j = new THREE.Mesh(joint, mat); g.add(j);
    let p = n.parent;
    while (p && !set.has(p)) p = p.parent;
    const l = p ? new THREE.Mesh(limb, mat) : null;
    if (l) g.add(l);
    parts.push({ n, p, j, l });
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
  const update = () => {
    root.updateMatrixWorld(true);
    for (const x of parts) {
      x.n.getWorldPosition(a);
      x.j.position.copy(a);
      if (x.l) {
        x.p.getWorldPosition(b);
        d.subVectors(a, b);
        const len = d.length();
        x.l.visible = len > 1e-5;
        x.l.position.copy(b);
        x.l.scale.set(1, Math.max(1e-5, len), 1);
        if (len > 1e-5) x.l.quaternion.setFromUnitVectors(up, d.normalize());
      }
    }
  };
  return { group: g, update };
}

let queue = Promise.resolve();

// GIF (data URL) de un clip. key = para la caché (p. ej. «assetId#3»)
export function animGif(key, srcScene, clip) {
  const job = queue.then(async () => {
    const hit = key ? await cacheGet(key) : null;
    if (hit) return hit;
    const url = makeGif(srcScene, clip);
    if (key && url) await cachePut(key, url);
    return url;
  });
  queue = job.catch(() => null);
  return job;
}

function makeGif(srcScene, clip) {
  const r = renderer();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(2, 4, 3); scene.add(sun);
  const root = SkeletonUtils.clone(srcScene);
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  scene.add(root);
  let meshes = 0;
  root.traverse((o) => { if ((o.isSkinnedMesh || o.isMesh) && o.visible) meshes++; });
  const mixer = new THREE.AnimationMixer(root);
  const act = mixer.clipAction(clip); act.play();
  const fig = meshes ? null : stickFigure(root, clip);
  if (fig) scene.add(fig.group);
  const dur = Math.max(0.1, clip.duration);
  const N = Math.max(8, Math.min(30, Math.round(dur * 10)));
  // encuadre: caja de todo el movimiento (muestreado), y la cámara sigue a la figura en horizontal
  const box = new THREE.Box3(), tmp = new THREE.Box3();
  const measure = () => (fig ? tmp.setFromObject(fig.group) : tmp.setFromObject(root));
  const centers = [];
  for (let i = 0; i < N; i++) {
    mixer.setTime((i / N) * dur);
    fig?.update();
    root.updateMatrixWorld(true);
    measure();
    if (!tmp.isEmpty()) { centers.push(tmp.getCenter(new THREE.Vector3())); const c = centers[centers.length - 1]; box.union(tmp.clone().translate(new THREE.Vector3(-c.x, 0, -c.z))); }
    else centers.push(new THREE.Vector3());
  }
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.y, size.x, size.z) || 1;
  const cam = new THREE.PerspectiveCamera(30, 1, span * 0.01, span * 100);
  const dist = (span * 0.62) / Math.tan((15 * Math.PI) / 180);
  const cy = (box.min.y + box.max.y) / 2;
  const gif = GIFEncoder();
  const c2 = document.createElement('canvas'); c2.width = SIZE; c2.height = SIZE;
  const g2 = c2.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < N; i++) {
    mixer.setTime((i / N) * dur);
    fig?.update();
    const c = centers[i];
    cam.position.set(c.x + dist * 0.45, cy + span * 0.12, c.z + dist * 0.9);
    cam.lookAt(c.x, cy, c.z);
    r.render(scene, cam);
    g2.clearRect(0, 0, SIZE, SIZE);
    g2.drawImage(r.domElement, 0, 0, SIZE, SIZE);
    const rgba = g2.getImageData(0, 0, SIZE, SIZE).data;
    const palette = quantize(rgba, 64);
    gif.writeFrame(applyPalette(rgba, palette), SIZE, SIZE, { palette, delay: Math.round((dur / N) * 1000) });
  }
  gif.finish();
  mixer.stopAllAction();
  if (fig) fig.group.traverse((o) => o.geometry?.dispose());
  return toDataURL(gif.bytes());
}

// GIF ya hecho (o null)
export const cachedGif = (key) => cacheGet(key);
