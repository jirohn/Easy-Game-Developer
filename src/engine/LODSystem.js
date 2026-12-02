// Versiones simplificadas para la distancia (LOD: «nivel de detalle»).
//
// Un modelo 3D importado puede traer cientos de miles de triángulos. De cerca hacen falta;
// a 50 metros ocupa unos pocos píxeles y la tarjeta gráfica los dibuja igual (también en las sombras).
// Aquí, al jugar, cada malla con muchos triángulos recibe dos versiones más ligeras
// (≈40 % y ≈12 % de los triángulos) y se cambia de una a otra según lo grande que se ve en pantalla.
//
// - Las versiones simplificadas comparten los vértices del original (solo cambian los triángulos):
//   casi no gastan memoria y valen igual para personajes con huesos y animaciones.
// - Se calculan poco a poco (una malla por fotograma) y se guardan: volver a jugar no las repite,
//   y todas las copias del mismo modelo comparten las mismas versiones.
// - La física sigue usando la malla completa (userData.egdLod0), así que se choca igual que siempre.
// - Simplificador: meshoptimizer (Arseny Kapoulkine, licencia MIT) — vendor/meshopt_simplifier.module.js
import * as THREE from 'three';
import { MeshoptSimplifier } from './vendor/meshopt_simplifier.module.js';

const MIN_TRIS = 3000;              // por debajo no merece la pena
// [fracción de triángulos buscada, error permitido (relativo al tamaño de la malla)]
const LEVELS = [[0.4, 0.015], [0.12, 0.06]];
// tamaño en pantalla (fracción de media pantalla) por debajo del cual se pasa al nivel siguiente
const SWITCH = [0.28, 0.09];
const HYST = 1.15;                  // margen para no parpadear justo en el límite
const SKIP_TYPES = new Set(['trigger', 'light', 'spawn', 'particles', 'pickup']);

const BUILT = new WeakMap();        // geometría original → [geo nivel 1, geo nivel 2] (o null si no se puede)
let ready = false;
const readyP = MeshoptSimplifier.supported ? MeshoptSimplifier.ready.then(() => { ready = true; }).catch(() => {}) : Promise.resolve();

const trisOf = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

// Índices para geometrías sin índice: los vértices en la misma posición se unen (para poder simplificar).
// Devuelve índices «compactos» (0..n-1), sus posiciones y la tabla para volver a los vértices originales:
// el simplificador trata como costura dos vértices en el mismo sitio, aunque uno no se use.
function weld(g) {
  const pos = g.attributes.position, n = pos.count;
  g.computeBoundingBox();
  const s = g.boundingBox.getSize(new THREE.Vector3());
  const q = 1e5 / Math.max(s.x, s.y, s.z, 1e-6);
  const map = new Map(), idx = new Uint32Array(n), back = [], p = [];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = Math.round(x * q) + ',' + Math.round(y * q) + ',' + Math.round(z * q);
    let r = map.get(k);
    if (r === undefined) { r = back.length; map.set(k, r); back.push(i); p.push(x, y, z); }
    idx[i] = r;
  }
  return { idx, pos: new Float32Array(p), back: Uint32Array.from(back) };
}

function positionsOf(g) {
  const p = g.attributes.position;
  if (!p.isInterleavedBufferAttribute && p.array instanceof Float32Array && p.itemSize === 3 && !p.normalized) return p.array;
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { out[i * 3] = p.getX(i); out[i * 3 + 1] = p.getY(i); out[i * 3 + 2] = p.getZ(i); }
  return out;
}

// Crea los niveles simplificados de una geometría (o null si no se puede o no reduce nada)
export function buildLods(g) {
  if (BUILT.has(g)) return BUILT.get(g);
  let out = null;
  try {
    if (ready && g?.attributes?.position && trisOf(g) >= MIN_TRIS) {
      const dr = g.drawRange;
      const fullRange = dr.start === 0 && (dr.count === Infinity || dr.count >= (g.index ? g.index.count : g.attributes.position.count));
      if (fullRange) {
        let pos, all, back = null;
        if (g.index) { pos = positionsOf(g); all = Uint32Array.from(g.index.array); }
        else { const w = weld(g); pos = w.pos; all = w.idx; back = w.back; }
        const total = all.length;
        // con varios materiales (grupos) se simplifica cada trozo por separado, así no se mezclan
        const groups = g.groups.length ? g.groups.map((x) => ({ start: x.start, count: Math.min(x.count, total - x.start), materialIndex: x.materialIndex })) : [{ start: 0, count: total, materialIndex: 0 }];
        const levels = [];
        let prev = total;
        for (const [ratio, err] of LEVELS) {
          const parts = [], newGroups = [];
          let at = 0;
          for (const gr of groups) {
            if (gr.count < 3) continue;
            const src = all.subarray(gr.start, gr.start + gr.count - (gr.count % 3));
            const target = Math.max(3, Math.floor((src.length * ratio) / 3) * 3);
            let [ind] = MeshoptSimplifier.simplify(src, pos, 3, target, err);
            if (ind.length < 3) ind = src;   // el trozo desaparecería: se deja entero
            parts.push(ind);
            newGroups.push({ start: at, count: ind.length, materialIndex: gr.materialIndex });
            at += ind.length;
          }
          if (at > prev * 0.8) break;      // apenas reduce: no merece otro nivel
          const merged = new Uint32Array(at);
          let o = 0;
          for (const p of parts) { merged.set(p, o); o += p.length; }
          if (back) for (let i = 0; i < merged.length; i++) merged[i] = back[merged[i]];   // de vuelta a los vértices originales
          const lg = new THREE.BufferGeometry();
          for (const [k, a] of Object.entries(g.attributes)) lg.setAttribute(k, a);   // mismos vértices (compartidos)
          lg.morphAttributes = g.morphAttributes;
          lg.morphTargetsRelative = g.morphTargetsRelative;
          lg.setIndex(new THREE.BufferAttribute(g.attributes.position.count > 65535 ? merged : new Uint16Array(merged), 1));
          if (g.groups.length) for (const x of newGroups) lg.addGroup(x.start, x.count, x.materialIndex);
          if (!g.boundingSphere) g.computeBoundingSphere();
          if (!g.boundingBox) g.computeBoundingBox();
          lg.boundingSphere = g.boundingSphere.clone();
          lg.boundingBox = g.boundingBox.clone();
          lg.name = (g.name || 'malla') + ` (LOD ${levels.length + 1})`;
          lg.userData = { egdLodOf: g };
          levels.push(lg);
          prev = at;
        }
        if (levels.length) out = levels;
      }
    }
  } catch (e) { console.warn('LOD: no se pudo simplificar', g?.name, e); out = null; }
  if (ready) BUILT.set(g, out);
  return out;
}

const _s = new THREE.Sphere(), _cam = new THREE.Vector3();

export class LODManager {
  constructor() {
    this.meshes = new Set();   // mallas con niveles (o pendientes)
    this.queue = [];           // mallas esperando a que se calculen sus niveles
    this.seen = new WeakSet();
    this.bias = 1;
    this.stats = { meshes: 0, savedTris: 0 };
  }

  get ready() { return ready; }
  whenReady() { return readyP; }

  // Busca mallas con muchos triángulos en las entidades (los modelos llegan poco a poco)
  scan(handles) {
    if (!ready) return;
    for (const h of handles) {
      if (h.destroyed || SKIP_TYPES.has(h.type) || !h.object) continue;
      h.object.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || this.seen.has(o)) return;
        if (o.userData.egdBatched || o.userData.noLod) return;
        const g = o.geometry;
        if (!g?.attributes?.position || g.userData?.egdLodOf || trisOf(g) < MIN_TRIS) return;
        this.seen.add(o);
        this.queue.push(o);
      });
    }
  }

  // Calcula los niveles de unas pocas mallas por fotograma (sin tirones)
  _work() {
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < 6) {
      const m = this.queue.shift();
      if (!m.parent || m.userData.egdBatched) continue;
      const lods = buildLods(m.geometry);
      if (!lods) continue;
      m.userData.egdLod0 = m.geometry;
      m.userData.egdLods = lods;
      m.userData.egdLodLevel = 0;
      this.meshes.add(m);
    }
  }

  // Elige el nivel de cada malla según lo grande que se ve
  update(camera, enabled = true) {
    if (!ready) return;
    this._work();
    const k = 1 / Math.tan((camera.fov * Math.PI) / 360);
    const cam = camera.getWorldPosition(_cam);
    let saved = 0, n = 0;
    for (const m of this.meshes) {
      if (!m.parent || m.userData.egdBatched) { this._set(m, 0); if (!m.parent) this.meshes.delete(m); continue; }
      let lvl = 0;
      if (enabled) {
        const g0 = m.userData.egdLod0;
        if (!g0.boundingSphere) g0.computeBoundingSphere();
        _s.copy(g0.boundingSphere).applyMatrix4(m.matrixWorld);
        const d = Math.max(0.01, _s.center.distanceTo(cam) - _s.radius);
        const size = (_s.radius * k) / d;   // ≈ fracción de media pantalla que ocupa
        const cur = m.userData.egdLodLevel || 0;
        const lods = m.userData.egdLods;
        for (let i = 0; i < lods.length; i++) {
          const lim = SWITCH[i] * this.bias * (cur > i ? HYST : 1 / HYST);
          if (size < lim) lvl = i + 1; else break;
        }
      }
      this._set(m, lvl);
      if (lvl) { saved += trisOf(m.userData.egdLod0) - trisOf(m.geometry); }
      n++;
    }
    this.stats.meshes = n;
    this.stats.savedTris = Math.round(saved);
  }

  _set(m, lvl) {
    if ((m.userData.egdLodLevel || 0) === lvl) return;
    m.userData.egdLodLevel = lvl;
    m.geometry = lvl ? m.userData.egdLods[lvl - 1] : m.userData.egdLod0;
  }

  // Devuelve todas las mallas a su versión completa (al salir del juego o desactivarlo)
  dispose() {
    for (const m of this.meshes) {
      if (m.userData.egdLod0) m.geometry = m.userData.egdLod0;
      delete m.userData.egdLod0; delete m.userData.egdLods; delete m.userData.egdLodLevel;
    }
    this.meshes.clear();
    this.queue.length = 0;
  }
}
