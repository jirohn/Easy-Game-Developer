// Zonas dinámicas: partes blandas de un modelo que se mueven solas (pelo, ropa, papada, pechos…).
// En 📦 Modelos se pintan sobre la malla con pinceles. Cada pincel tiene su forma de moverse:
// rigidez (vuelve a su sitio), amortiguación, peso (gravedad), viento, flotar en el agua y movimiento máximo.
//
// Cómo funciona (modo híbrido): la ropa se simula VÉRTICE a VÉRTICE con restricciones de
// tejido (estructura/cizalla/flexión), fricción y autocolisión; el pelo y el cuerpo siguen
// agrupados en «bolitas invisibles» pegadas al hueso (más barato). En la GPU cada vértice
// usa su desplazamiento simulado (ropa) o interpola entre sus dos grupos más cercanos (pelo/cuerpo).
import * as THREE from 'three';
import { filteredCollider, collidableMesh } from './ShapeColliders.js';

const V = THREE.Vector3;
export const MAX_GROUPS = 32;
// Marca del material ya parcheado y de sus uniforms: si otro sistema (mojado,
// refracción…) clona el material, se puede volver a enganchar sin duplicar el shader.
const DYN_U = new WeakMap();
const G = 9.8;
const CLOTH_PIN = 0.06;   // por debajo de esto el vértice está sujeto (cuello/cintura)

// Pinceles básicos (se pueden crear más con otros parámetros)
export const BASE_BRUSHES = [
  { id: 'hair', name: 'Pelo', color: '#ffc63a', stiffness: 5, damping: 2.2, gravity: 1, wind: 1, float: 1, maxDist: 0.25, inertia: 1, inflate: 0.008, wrinkle: 0.3, volume: 0, friction: 0.2 },
  { id: 'cloth', name: 'Ropa', color: '#4aa8ff', stiffness: 14, damping: 4, gravity: 0.7, wind: 0.45, float: 0.6, maxDist: 0.14, inertia: 0.8, inflate: 0.035, wrinkle: 0.7, volume: 0.35, friction: 0.45, vertex: true },
  { id: 'body', name: 'Cuerpo', color: '#ff5f8a', stiffness: 70, damping: 4.5, gravity: 0.25, wind: 0, float: 0.15, maxDist: 0.045, inertia: 1, inflate: 0, wrinkle: 0, volume: 0.9, friction: 0.3 },
];

// ---------- colisión por TIPO dinámico (pelo, ropa, cuerpo, pincel personalizado) ----------
// Cada tipo elige con qué «shapes» choca:
//   part:<clave de malla>  → triángulos no pintados de esa parte del modelo
//   type:<id del pincel>   → triángulos pintados con ese otro tipo dinámico
// El mundo (otros modelos, decorado y suelo) choca siempre si el tipo tiene colisión activada.
// Por defecto: cloth y hair tienen colisión activada para interactuar con el jugador y el entorno.
// El usuario puede desactivarla en el editor si lo desea.
export const COLLISION_DEFAULT = { on: true, radius: 0.06, force: 0.9, targets: [] };
// Excepción: algunos tipos pueden sobreescribir esto en su configuración
export const partTarget = (key) => 'part:' + key;
export const typeTarget = (id) => 'type:' + id;

// tipos que tienen algo pintado (con su índice en la lista de pinceles)
export function dynamicTypesOf(model) {
  const used = new Set();
  for (const p of Object.values(model?.dyn?.paint || {})) {
    if (!p?.b) continue;
    let s;
    try { s = atob(p.b); } catch { continue; }
    const w = p.w ? atob(p.w) : null;
    for (let i = 0; i < s.length; i++) {
      const v = s.charCodeAt(i);
      if (v && (!w || w.charCodeAt(i) > 16)) used.add(v - 1);
    }
  }
  const B = brushesOf(model);
  return [...used].filter((i) => B[i]).sort((a, b) => a - b).map((index) => ({ index, brush: B[index] }));
}

// config antigua por zona → objetivos de la config nueva por tipo.
// Los tipos nuevos empiezan con colisión activada; la fuerza ajusta lo blando del contacto,
// pero la salida de una penetración siempre es completa (la ropa nunca atraviesa).
function legacyCollision(model, brushId, index) {
  const shapes = model?.dyn?.shapes;
  if (!shapes) return null;
  let radius, force;
  const targets = new Set();
  for (const [id, s] of Object.entries(shapes)) {
    const cut = id.lastIndexOf(':');
    if (cut < 0 || Number(id.slice(cut + 1)) - 1 !== index) continue;
    if (radius === undefined) radius = s.radius;
    if (force === undefined) force = s.force;
    for (const key of s.parts || []) targets.add(partTarget(key));
  }
  if (!targets.size && radius === undefined && force === undefined) return null;
  return { on: false, radius: radius ?? COLLISION_DEFAULT.radius, force: force ?? COLLISION_DEFAULT.force, targets: [...targets] };
}

function readCollision(s) {
  return {
    on: !!s?.on,
    radius: Math.max(0.005, Number(s?.radius ?? COLLISION_DEFAULT.radius)),
    force: Math.max(0, Math.min(1, Number(s?.force ?? COLLISION_DEFAULT.force))),
    targets: Array.isArray(s?.targets) ? s.targets.filter((t) => typeof t === 'string') : [],
  };
}

// solo lectura (la simulación no debe crear entradas nuevas en el modelo)
export function readCollisionCfg(model, brushId) {
  return readCollision(model?.dyn?.collision?.[brushId]);
}

export function collisionCfg(model, brushId) {
  model.dyn ??= {};
  model.dyn.collision ??= {};
  if (!model.dyn.collision[brushId]) {
    const index = brushesOf(model).findIndex((b) => b.id === brushId);
    model.dyn.collision[brushId] = legacyCollision(model, brushId, index)
      || { ...COLLISION_DEFAULT, targets: [] };
  }
  return readCollision(model.dyn.collision[brushId]);
}
export function setCollisionCfg(model, brushId, patch) {
  model.dyn ??= {};
  model.dyn.collision ??= {};
  Object.assign(model.dyn.collision[brushId] ??= { ...COLLISION_DEFAULT, targets: [] }, patch);
}

// Objetos que puede elegir un tipo dinámico: partes del modelo y otros tipos dinámicos.
export function collisionTargets(model, root) {
  const parts = dynMeshes(root).map(({ mesh, key }, i) => ({
    id: partTarget(key), kind: 'part', key,
    label: (mesh.name || 'Parte ' + (i + 1)).replace(/_/g, ' '),
  }));
  const types = dynamicTypesOf(model).map(({ index, brush }) => ({
    id: typeTarget(brush.id), kind: 'type', index,
    label: brush.name || 'Pincel ' + (index + 1), color: brush.color,
  }));
  return [...parts, ...types];
}
export const BRUSH_PARAMS = [
  ['stiffness', 'Rigidez (vuelve a su sitio)', 0.5, 200, 0.5],
  ['damping', 'Amortiguación', 0, 20, 0.1],
  ['gravity', 'Peso (gravedad)', 0, 3, 0.05],
  ['inertia', 'Inercia (se queda atrás)', 0, 2, 0.05],
  ['wind', 'Viento', 0, 3, 0.05],
  ['float', 'Flota en el agua', 0, 2, 0.05],
  ['maxDist', 'Movimiento máximo (m)', 0.005, 0.8, 0.005],
  ['inflate', 'Se infla en el agua (m)', 0, 0.3, 0.005],
  ['wrinkle', 'Arrugas (en el agua y al viento)', 0, 1.5, 0.05],
  ['volume', 'Volumen (inflado al moverse)', 0, 1.5, 0.05],
  ['friction', 'Fricción (no resbala sobre el cuerpo)', 0, 1, 0.05],
];
// pinceles guardados antes de existir «inflar» y «arrugas»: la ropa los coge de la ropa básica
export const brushDef = (B, k) => {
  const base = () => BASE_BRUSHES.find((x) => x.id === B.id);
  return B[k] ?? base()?.[k]
    ?? (k === 'volume' ? (B.stiffness >= 40 ? 0.9 : B.float > 0.3 && B.stiffness < 40 && B.stiffness > 8 ? 0.35 : 0)
      : k === 'friction' ? (B.id === 'body' || B.stiffness >= 40 ? 0.3 : 0.4)
      : B.id === 'body' || B.stiffness >= 40 ? 0 : B.float > 0.3 ? (k === 'inflate' ? 0.035 : 0.5) : 0);
};
export const brushesOf = (model) => (model.dyn?.brushes?.length ? model.dyn.brushes : BASE_BRUSHES);

// ---------- guardar lo pintado (base64) ----------
export function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
export function unb64(str, n) { const s = atob(str || ''); const u = new Uint8Array(n); for (let i = 0; i < Math.min(n, s.length); i++) u[i] = s.charCodeAt(i); return u; }

// mallas del modelo en orden fijo (la clave de cada malla: orden:vértices)
export function dynMeshes(root) {
  const out = [];
  root.traverse((o) => { if ((o.isMesh || o.isSkinnedMesh) && !o.userData.dynOverlay && o.geometry?.attributes?.position) out.push({ mesh: o, key: out.length + ':' + o.geometry.attributes.position.count }); });
  return out;
}

// pintura de una malla → { b: pincel+1 por vértice (0 = nada), w: fuerza 0..255 }
export function paintOf(model, key, n) {
  const p = model.dyn?.paint?.[key];
  return { b: p ? unb64(p.b, n) : new Uint8Array(n), w: p ? unb64(p.w, n) : new Uint8Array(n) };
}

// ---------- grupos (una vez por geometría y pintura) ----------
const CACHE = new WeakMap();   // geometry → { sig, groups, attrs }

function kmeans(pts, k) {
  // empieza con los puntos más separados entre sí y afina unas vueltas
  const C = [pts[(pts.length / 2) | 0].clone()];
  const d = new Float32Array(pts.length).fill(Infinity);
  while (C.length < k) {
    let bi = 0, bd = -1;
    for (let i = 0; i < pts.length; i++) { d[i] = Math.min(d[i], pts[i].distanceToSquared(C[C.length - 1])); if (d[i] > bd) { bd = d[i]; bi = i; } }
    C.push(pts[bi].clone());
  }
  const lab = new Int32Array(pts.length);
  for (let it = 0; it < 6; it++) {
    for (let i = 0; i < pts.length; i++) { let b = 0, bd = Infinity; for (let c = 0; c < C.length; c++) { const q = pts[i].distanceToSquared(C[c]); if (q < bd) { bd = q; b = c; } } lab[i] = b; }
    const S = C.map(() => new V()), N = new Int32Array(C.length);
    for (let i = 0; i < pts.length; i++) { S[lab[i]].add(pts[i]); N[lab[i]]++; }
    for (let c = 0; c < C.length; c++) if (N[c]) C[c].copy(S[c]).divideScalar(N[c]);
  }
  return C;
}

export function buildGroups(mesh, model, key) {
  const geo = mesh.geometry, n = geo.attributes.position.count;
  const raw = model.dyn?.paint?.[key];
  const sig = raw ? sigOf(raw) + ':' + JSON.stringify(brushesOf(model).map((b) => b.id)) : '';
  const c = CACHE.get(geo);
  if (c && c.sig === sig) return c;
  if (!raw) { CACHE.set(geo, { sig, groups: [] }); return CACHE.get(geo); }
  const { b, w } = paintOf(model, key, n);
  const pos = geo.attributes.position, P = (i) => new V().fromBufferAttribute(pos, i);
  const brushes = brushesOf(model);
  // vértices pintados por pincel
  const by = new Map();
  for (let i = 0; i < n; i++) if (b[i] && w[i]) { const k = b[i] - 1; if (!by.has(k)) by.set(k, []); by.get(k).push(i); }
  const total = [...by.values()].reduce((s, a) => s + a.length, 0);
  const groups = [];
  const vi = new Float32Array(n * 2), vw = new Float32Array(n * 3);
  const skinI = geo.attributes.skinIndex, skinW = geo.attributes.skinWeight;
  for (const [bk, ids] of by) {
    if (!brushes[bk]) continue;
    // cuántos grupos: más vértices, más grupos (el pelo largo se mueve por partes)
    const k = Math.max(1, Math.min(MAX_GROUPS - groups.length - (by.size - 1), Math.round(MAX_GROUPS * ids.length / total), Math.ceil(ids.length / 120)));
    if (k <= 0) continue;
    const pts = ids.map(P);
    const C = kmeans(pts, Math.min(k, pts.length));
    const g0 = groups.length;
    for (const cpos of C) groups.push({ center: cpos, brush: bk, bone: -1, votes: new Map() });
    // cada vértice: sus dos grupos más cercanos
    for (let j = 0; j < ids.length; j++) {
      const i = ids[j], p = pts[j];
      let a = -1, ad = Infinity, bb = -1, bd = Infinity;
      for (let g = g0; g < groups.length; g++) {
        const q = p.distanceTo(groups[g].center);
        if (q < ad) { bb = a; bd = ad; a = g; ad = q; } else if (q < bd) { bb = g; bd = q; }
      }
      if (bb < 0) { bb = a; bd = ad; }
      let wa = 1 / (ad + 1e-4), wb = 1 / (bd + 1e-4);
      // si el segundo está mucho más lejos, casi todo del primero
      if (bd > ad * 3) wb *= 0.2;
      const s = wa + wb; wa /= s; wb /= s;
      vi[i * 2] = a; vi[i * 2 + 1] = bb;
      vw[i * 3] = wa; vw[i * 3 + 1] = wb; vw[i * 3 + 2] = w[i] / 255;
      // hueso que más mueve a este grupo
      if (skinI) for (let q = 0; q < 4; q++) { const bi = skinI.getComponent(i, q), bw = skinW.getComponent(i, q); if (bw > 0) groups[a].votes.set(bi, (groups[a].votes.get(bi) || 0) + bw); }
    }
  }
  for (const g of groups) {
    let best = -1, bw = -1;
    for (const [bi, v] of g.votes) if (v > bw) { bw = v; best = bi; }
    g.bone = best; delete g.votes;
  }
  // normales suavizadas (los vértices repetidos en las costuras comparten normal): al hincharse la tela no se abre
  const nrm = geo.attributes.normal, sn = new Float32Array(n * 3);
  if (nrm) {
    const acc = new Map(), keyOf = (i) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    // solo lo pintado se desplaza (el resto tiene fuerza 0): no hace falta tocar toda la malla (en modelos grandes tardaba segundos)
    const used = [];
    for (let i = 0; i < n; i++) {
      if (!(b[i] && w[i])) continue;
      used.push(i);
      const k = keyOf(i); const a = acc.get(k) || [0, 0, 0]; a[0] += nrm.getX(i); a[1] += nrm.getY(i); a[2] += nrm.getZ(i); acc.set(k, a);
    }
    for (const i of used) { const a = acc.get(keyOf(i)), L = Math.hypot(a[0], a[1], a[2]) || 1; sn[i * 3] = a[0] / L; sn[i * 3 + 1] = a[1] / L; sn[i * 3 + 2] = a[2] / L; }
  }
  geo.setAttribute('aDynN', new THREE.BufferAttribute(sn, 3));
  // lo de arriba (cuello, raíz del pelo) está sujeto; lo de abajo (el bajo de la camisa, las puntas) queda libre
  const fr = new Float32Array(n);
  // «arriba» en el espacio de la malla (muchos modelos vienen girados por dentro)
  mesh.updateWorldMatrix(true, false);
  const M = mesh.isSkinnedMesh ? mesh.matrixWorld.clone().multiply(mesh.bindMatrix) : mesh.matrixWorld;
  const e = M.elements, up = new V(e[1], e[5], e[9]).normalize();
  const hOf = (i) => pos.getX(i) * up.x + pos.getY(i) * up.y + pos.getZ(i) * up.z;
  const gPos = (g) => g.center.x * up.x + g.center.y * up.y + g.center.z * up.z;
  for (const [bk, ids] of by) {
    // las zonas del cuerpo se mueven enteras; el pelo y la tela son mucho más sensibles abajo que arriba
    const B = brushes[bk];
    const grad = B && (B.id === 'hair' || B.id === 'cloth' || brushDef(B, 'inflate') > 0.005);
    const gs = groups.filter((g) => g.brush === bk);
    if (!grad) {
      for (const i of ids) fr[i] = 1;
      for (const g of gs) g.free = 1;
      continue;
    }
    let y0 = Infinity, y1 = -Infinity;
    for (const i of ids) { const y = hOf(i); if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const H = Math.max(1e-6, y1 - y0);
    for (const i of ids) {
      const t = Math.max(0, Math.min(1, 1 - (hOf(i) - y0) / H));   // 0 arriba (raíz), 1 abajo (puntas/bajo)
      fr[i] = 0.03 + 0.97 * Math.pow(t, 1.75);
    }
    for (const g of gs) {
      const t = Math.max(0, Math.min(1, 1 - (gPos(g) - y0) / H));
      g.free = 0.05 + 0.95 * Math.pow(t, 1.4);
    }
  }
  geo.setAttribute('aDynF', new THREE.BufferAttribute(fr, 1));
  geo.setAttribute('aDynI', new THREE.BufferAttribute(vi, 2));
  geo.setAttribute('aDynW', new THREE.BufferAttribute(vw, 3));
  const out = { sig, groups };
  CACHE.set(geo, out);
  return out;
}
// ---------- ropa por vértice (modo realista) ----------
// Cada vértice pintado con el pincel de ropa es una partícula con restricciones de
// tejido (estructura, cizalla y flexión), en vez de un grupo de k-means. El shader
// sigue aplicando el esqueleto encima: aquí solo se calcula el desplazamiento local.
function buildClothField(mesh, model, key) {
  if (model.dyn?.vertexCloth === false) return null;
  const geo = mesh.geometry, pos = geo.attributes.position, n = pos?.count || 0;
  const { b, w } = paintOf(model, key, n);
  const brushes = brushesOf(model);
  const painted = [], paintedStrength = [], paintedFree = [];
  const fa = geo.attributes.aDynF;
  for (let i = 0; i < n; i++) {
    const bi = (b[i] | 0) - 1;
    if (bi < 0 || !w[i]) continue;
    const B = brushes[bi];
    if (!B || !(B.id === 'cloth' || B.vertex)) continue;
    painted.push(i); paintedStrength.push(w[i] / 255); paintedFree.push(fa ? fa.getX(i) : 1);
  }
  if (painted.length < 4) return null;
  // Una prenda densa tiene >1000 vértices: simular todos a 120 Hz bloquea el juego.
  // Se simula una muestra y el desplazamiento se reparte a los vértices cercanos.
  const stride = Math.max(1, Math.ceil(painted.length / 400));
  const allIds = painted, ids = [], strength = [], free = [];
  for (let j = 0; j < allIds.length; j += stride) { ids.push(allIds[j]); strength.push(paintedStrength[j]); free.push(paintedFree[j]); }
  if (ids[ids.length - 1] !== allIds[allIds.length - 1]) { const j = allIds.length - 1; ids.push(allIds[j]); strength.push(paintedStrength[j]); free.push(paintedFree[j]); }
  const idxOf = new Int32Array(n).fill(-1);
  for (let j = 0; j < ids.length; j++) idxOf[ids[j]] = j;
  if (ids.length < 4) return null;
  const m = ids.length, rest = new Float32Array(m * 3);
  for (let j = 0; j < m; j++) {
    const i = ids[j], o = j * 3;
    rest[o] = pos.getX(i); rest[o + 1] = pos.getY(i); rest[o + 2] = pos.getZ(i);
  }
  // Cada vértice pintado toma el movimiento del vértice simulado más cercano.
  const mapAll = new Uint16Array(allIds.length);
  for (let a = 0; a < allIds.length; a++) {
    const i = allIds[a], x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let best = 0, bd = Infinity;
    for (let j = 0; j < m; j++) {
      const o = j * 3, dx = x - rest[o], dy = y - rest[o + 1], dz = z - rest[o + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = j; }
    }
    mapAll[a] = best;
  }
  // Protección: si el modelo venía con la altura degenerada, buildGroups deja toda
  // la prenda «sujeta» y no hay gravedad/viento visible. Fuerza un gradiente con la
  // altura local de la malla para que siempre haya vértices libres.
  let maxFree = 0;
  for (let j = 0; j < m; j++) maxFree = Math.max(maxFree, free[j]);
  if (maxFree < CLOTH_PIN * 2) {
    let y0 = Infinity, y1 = -Infinity;
    for (let j = 0; j < m; j++) { const y = rest[j * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const H = Math.max(1e-6, y1 - y0);
    for (let j = 0; j < m; j++) {
      const t = Math.max(0, Math.min(1, 1 - (rest[j * 3 + 1] - y0) / H));
      free[j] = 0.03 + 0.97 * Math.pow(t, 1.75);
    }
  }
  // hueso dominante de cada vértice: la ropa sigue al esqueleto como la piel
  const bone = new Int32Array(m).fill(-1), skinI = geo.attributes.skinIndex, skinW = geo.attributes.skinWeight;
  if (skinI) for (let j = 0; j < m; j++) {
    const i = ids[j]; let best = -1, bw = 0;
    for (let q = 0; q < 4; q++) { const v = skinW.getComponent(i, q); if (v > bw) { bw = v; best = skinI.getComponent(i, q); } }
    bone[j] = best;
  }
  // aristas estructurales (los triángulos reales de la prenda)
  const E = [], seen = new Set();
  const edge = (a, c) => {
    if (a === c) return;
    const ia = idxOf[a], ic = idxOf[c];
    if (ia < 0 || ic < 0) return;
    const k = ia < ic ? ia * 1048576 + ic : ic * 1048576 + ia;
    if (seen.has(k)) return;
    seen.add(k); E.push(ia, ic);
  };
  const gi = geo.index, nt = Math.floor((gi ? gi.count : n) / 3);
  for (let t = 0; t < nt; t++) {
    const a = gi ? gi.getX(t * 3) : t * 3, c = gi ? gi.getX(t * 3 + 1) : t * 3 + 1, d = gi ? gi.getX(t * 3 + 2) : t * 3 + 2;
    edge(a, c); edge(c, d); edge(d, a);
  }
  // Al muestrear la prenda, muchos triángulos ya no tienen dos vértices simulados:
  // se añaden vecinos espaciales para que la tela siga siendo un tejido cohesivo.
  if (E.length < m * 2) {
    const edgeSim = (a, c) => {
      if (a === c) return;
      const ia = Math.min(a, c), ic = Math.max(a, c), k = ia * 1048576 + ic;
      if (seen.has(k)) return;
      seen.add(k); E.push(ia, ic);
    };
    for (let a = 0; a < m; a++) {
      const best = [];
      for (let c = 0; c < m; c++) {
        if (c === a) continue;
        const oa = a * 3, oc = c * 3;
        const d2 = (rest[oa] - rest[oc]) ** 2 + (rest[oa + 1] - rest[oc + 1]) ** 2 + (rest[oa + 2] - rest[oc + 2]) ** 2;
        if (best.length < 4) { best.push([d2, c]); best.sort((x, y) => x[0] - y[0]); }
        else if (d2 < best[3][0]) { best[3] = [d2, c]; best.sort((x, y) => x[0] - y[0]); }
      }
      for (const [, c] of best) edgeSim(a, c);
    }
  }
  if (E.length < 6) return null;
  // flexión: vecinos a 2 saltos (evita que la tela se doble como papel)
  const nb = Array.from({ length: m }, () => []);
  for (let e = 0; e < E.length; e += 2) { nb[E[e]].push(E[e + 1]); nb[E[e + 1]].push(E[e]); }
  const BD = [], bseen = new Set(seen);
  for (let a = 0; a < m; a++) {
    const list = nb[a];
    if (list.length < 2) continue;
    let made = 0;
    for (let x = 0; x < list.length && made < 3; x++) for (let y = x + 1; y < list.length && made < 3; y++) {
      const c = list[x], d = list[y], k = c < d ? c * 1048576 + d : d * 1048576 + c;
      if (bseen.has(k)) continue;
      bseen.add(k); BD.push(c, d); made++;
    }
  }
  const dlen = (a, c) => Math.hypot(rest[a * 3] - rest[c * 3], rest[a * 3 + 1] - rest[c * 3 + 1], rest[a * 3 + 2] - rest[c * 3 + 2]);
  const eRest = new Float32Array(E.length / 2), bRest = new Float32Array(BD.length / 2);
  for (let e = 0, i = 0; e < E.length; e += 2, i++) eRest[i] = dlen(E[e], E[e + 1]);
  for (let e = 0, i = 0; e < BD.length; e += 2, i++) bRest[i] = dlen(BD[e], BD[e + 1]);
  // atributos que lee el shader: 1 = este vértice usa simulación por vértice
  let onA = geo.attributes.aDynPV, offA = geo.attributes.aDynPVOff;
  if (!onA) { onA = new THREE.BufferAttribute(new Float32Array(n), 1); geo.setAttribute('aDynPV', onA); }
  if (!offA) { offA = new THREE.BufferAttribute(new Float32Array(n * 3), 3); geo.setAttribute('aDynPVOff', offA); }
  onA.array.fill(0); offA.array.fill(0);
  for (let j = 0; j < allIds.length; j++) onA.array[allIds[j]] = 1;
  onA.needsUpdate = true; offA.needsUpdate = true;
  // matrices de hueso reutilizables (no se crea ni una por frame)
  const bm = {}, bm0 = {}, bmInv = {}, used = [];
  for (let j = 0; j < m; j++) { const bi = bone[j]; if (bi >= 0 && !bm[bi]) { bm[bi] = new THREE.Matrix4(); bmInv[bi] = new THREE.Matrix4(); used.push(bi); } }
  if (mesh.isSkinnedMesh) {
    const sk = mesh.skeleton;
    if (sk) for (const bi of used) bm0[bi] = new THREE.Matrix4().multiplyMatrices(sk.boneInverses[bi], mesh.bindMatrix);
  }
  return {
    ids, allIds, mapAll, strength, free, rest, bone, bm, bm0, bmInv, used, onA, offA,
    edges: Int32Array.from(E), eRest, bends: Int32Array.from(BD), bRest,
    brush: brushes.find((B) => B.id === 'cloth' || B.vertex) || BASE_BRUSHES[1],
    p: new Float32Array(m * 3), v: new Float32Array(m * 3),
    anchor: new Float32Array(m * 3), prevAnchor: new Float32Array(m * 3),
    cn: new Float32Array(m * 3), age: new Float32Array(m),   // lado del último contacto
    init: false,
  };
}

// Hash de TODA la cadena (antes miraba 1 de cada 7 caracteres: un retoque pequeño no cambiaba la firma y la tela usaba grupos viejos).
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length; }
// La pintura se guarda como un objeto nuevo en cada cambio: la firma se calcula una vez por objeto.
const SIGS = new WeakMap();
function sigOf(raw) {
  let v = SIGS.get(raw);
  if (v === undefined) { v = raw.b.length + ':' + (raw.w || '').length + ':' + hashStr(raw.b || '') + hashStr(raw.w || ''); SIGS.set(raw, v); }
  return v;
}

// Firma de la pintura: entra en la clave del colisionador para que un repintado no use triángulos viejos.
function paintSig(raw) { return raw ? sigOf(raw) : ''; }

// Filtro de triángulos. 'unpainted' = parte no dinámica; 'brush' = triángulos pintados con un tipo.
// Un triángulo mixto pertenece al tipo con más fuerza, para que no choque dos veces consigo mismo.
function makePaintFilter(raw, count, mode, brush) {
  if (!raw) return null;
  const b = unb64(raw.b, count), w = unb64(raw.w, count);
  const dom = new Int16Array(count).fill(-1);
  for (let i = 0; i < count; i++) if (b[i] && w[i] > 32) dom[i] = b[i] - 1;
  return (i0, i1, i2) => {
    if (mode === 'unpainted') return dom[i0] < 0 && dom[i1] < 0 && dom[i2] < 0;
    let bw = 0;
    for (const i of [i0, i1, i2]) if (dom[i] === brush && w[i] > bw) bw = w[i];
    if (!bw) return false;
    for (const i of [i0, i1, i2]) if (dom[i] >= 0 && dom[i] !== brush && w[i] > bw) return false;
    return true;
  };
}

// ---------- el material: desplaza los vértices pintados ----------
function patchMaterial(mat, u, inPlace = false) {
  // Un clon de mojado/refracción conserva el parche: su clave lleva «|dyn».
  if (DYN_U.get(mat) === u || String(mat.customProgramCacheKey?.()).includes('|dyn')) {
    DYN_U.set(mat, u);
    return mat;   // idempotente: nunca dos veces el mismo parche
  }
  const m = inPlace ? mat : mat.clone();
  DYN_U.set(m, u);
  const prev = mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ? mat.onBeforeCompile : null;
  const prevKey = mat.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  m.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.uDynOff = u.uDynOff;
    sh.uniforms.uDynInf = u.uDynInf;
    sh.uniforms.uDynWr = u.uDynWr;
    sh.uniforms.uDynVol = u.uDynVol;
    sh.uniforms.uDynT = u.uDynT;
    sh.uniforms.uDynS = u.uDynS;
    sh.vertexShader = `attribute vec2 aDynI; attribute vec3 aDynW; attribute vec3 aDynN; attribute float aDynF; attribute float aDynPV; attribute vec3 aDynPVOff; uniform vec3 uDynOff[${MAX_GROUPS}]; uniform float uDynInf[${MAX_GROUPS}]; uniform float uDynWr[${MAX_GROUPS}]; uniform float uDynVol[${MAX_GROUPS}]; uniform float uDynT; uniform float uDynS;\n` + sh.vertexShader.replace('#include <project_vertex>', `
      {
        int ga = int(aDynI.x + 0.5), gb = int(aDynI.y + 0.5);
        vec3 nrm = aDynN;
        #ifdef USE_SKINNING
          nrm = (skinMatrix * vec4(nrm, 0.0)).xyz;
        #endif
        nrm = normalize(nrm + vec3(1e-5));
        // aDynPV=1: la ropa se simuló vértice a vértice; si no, se interpola entre grupos
        vec3 off = aDynPV > 0.5 ? aDynPVOff : (uDynOff[ga] * aDynW.x + uDynOff[gb] * aDynW.y) * aDynW.z * aDynF;
        // volumen: lo blando no se hunde hacia dentro al moverse y se abomba un poco (como si estuviera lleno)
        float vol = (uDynVol[ga] * aDynW.x + uDynVol[gb] * aDynW.y);
        if (vol > 0.0) {
          float dn = dot(off, nrm);
          off -= nrm * min(dn, 0.0) * min(vol, 1.0) * 0.85;
          off += nrm * length(off) * 0.45 * vol;
        }
        transformed += off;
        // la tela se hincha (hacia fuera de la piel) y se arruga en pliegues que se mueven despacio
        float inf = (uDynInf[ga] * aDynW.x + uDynInf[gb] * aDynW.y) * aDynW.z * aDynF;
        float wr = (uDynWr[ga] * aDynW.x + uDynWr[gb] * aDynW.y) * aDynW.z * aDynF;
        if (inf > 0.0 || wr > 0.0) {
          vec3 q = transformed * uDynS * 26.0;
          float f = sin(q.y * 1.7 + sin(q.x * 1.3 + uDynT * 0.7) * 1.6 + uDynT * 0.9) * 0.55
                  + sin(q.x * 2.9 - q.z * 2.3 + uDynT * 1.3) * 0.3
                  + sin((q.y + q.z) * 4.7 - uDynT * 1.7) * 0.15;
          transformed += nrm * ((inf * (0.7 + 0.45 * f)) + wr * (f * 0.5 + 0.5) * 0.012) / max(uDynS, 1e-5);
        }
      }
      #include <project_vertex>`);
  };
  m.customProgramCacheKey = () => prevKey() + '|dyn';
  return m;
}

// ---------- el sistema de un modelo ----------
export const DYN_ACTIVE = new Set();
let DYN_FRAME = 0;   // un solo contador para todos los modelos: la malla compartida se refresca una vez
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new V(), _p = new V(), _c = new V();
// Scratch del bucle caliente: ni un Vector3/Quaternion nuevo por grupo, subpaso o frame.
const _ws = new V(), _a = new V(), _av = new V(), _off = new V(), _dir = new V(), _relDown = new V(), _gd = new V();
const _qA = new THREE.Quaternion(), _relQ = new THREE.Quaternion(), _tq = new THREE.Quaternion(), _rootQ = new THREE.Quaternion();
const _size = new V(), _center = new V(), NO_WIND = new V();
const _hit = {}, _best = {};   // resultados reutilizados al buscar el triángulo más cercano
const EMPTY_SET = new Set();
const COL_CELL = 0.5;   // rejilla de colisionadores en el mundo
const colCellKey = (gx, gy, gz) => ((gx + 512) * 1024 + (gy + 512)) * 1024 + (gz + 512);
const _cs = { p: new V(), v: new V(), hint: new V() };   // estado temporal para colisionar cada vértice de ropa
const _ca = new V(), _cv = new V(), _cd = new V();
const DOWN = new V(0, -1, 0), UP = new V(0, 1, 0);
// LOD: a partir de 25 m se bajan los subpasos; a partir de 80 m se pausa la simulación.
const _camPos = new V(), _zonePos = new V(), _lodSphere = new THREE.Sphere();
const _frustum = new THREE.Frustum(), _vp = new THREE.Matrix4();
const LOD_NEAR2 = 25 * 25, LOD_FAR2 = 80 * 80;

export class DynZones {
  static LOD = { clothStepHz: 60, maxSub: 1, syncHz: 5 };
  constructor(rig, model) {
    this.rig = rig; this.model = model;
    this.meshes = [];
    this.colliders = new Map();   // clave de colisionador → { col, target }
    this._filters = new Map();    // filtros estables por objetivo (evita reconstruir a 20 Hz)
    this._active = new Map();     // tipos con colisión activa, se limpia cada frame
    this._cfgCache = new Map();   // id → { sig, cfg }: la config se relee solo si cambia
    this._meshByKey = new Map(); this._indexById = new Map();
    this._colCache = new Map();
    this._hasBrush = new Map();
    this._found = []; this._stack = [];
    this._fieldAge = 0;
    this._fieldReady = false;
    this.rebuild();
    DYN_ACTIVE.add(this);
  }

  // (re)hace los grupos con la pintura actual del modelo
  rebuild() {
    const model = this.model, root = this.rig.root;
    root.updateWorldMatrix(true, true);
    this.restBox = new THREE.Box3().setFromObject(root);
    this.restSphere = new THREE.Sphere();
    if (!this.restBox.isEmpty()) {
      this.restBox.applyMatrix4(_m2.copy(root.matrixWorld).invert());   // guardada en local
      this.restBox.getBoundingSphere(this.restSphere);                 // para el LOD por frustum
    }
    // la malla no cambia mientras el modelo está cargado: se mapea una vez, no 20 veces por segundo
    this._meshByKey = new Map(dynMeshes(root).map(({ mesh, key }) => [key, mesh]));
    this._indexById = new Map(brushesOf(model).map((b, i) => [b.id, i]));
    // deshace lo anterior
    this._restoreMats();
    this.meshes = [];
    // los colisionadores se rehacen solos al cambiar la pintura (la firma va en su clave)
    this.colliders.clear();
    this._colCache.clear();
    this._hasBrush.clear();
    this._filters.clear();
    this.typeIds = [];
    this._fieldReady = false;
    if (!model.dyn?.paint) return;
    for (const { mesh, key } of dynMeshes(root)) {
      if (!model.dyn.paint[key]) continue;
      // buildGroups también genera aDynF (qué partes están sujetas): la ropa por vértice lo reuse.
      const { groups } = buildGroups(mesh, model, key);
      const cloth = buildClothField(mesh, model, key);
      if (!groups.length && !cloth) continue;
      if (!cloth) {
        const on = mesh.geometry.attributes.aDynPV;
        if (on) { on.array.fill(0); on.needsUpdate = true; }
      }
      const u = { uDynOff: { value: Array.from({ length: MAX_GROUPS }, () => new V()) }, uDynInf: { value: new Array(MAX_GROUPS).fill(0) }, uDynWr: { value: new Array(MAX_GROUPS).fill(0) }, uDynVol: { value: new Array(MAX_GROUPS).fill(0) }, uDynT: { value: 0 }, uDynS: { value: 1 } };
      const orig = mesh.material;
      mesh.material = Array.isArray(orig) ? orig.map((m) => patchMaterial(m, u)) : patchMaterial(orig, u);
      // el hueso de cada grupo y dónde está el grupo respecto a él (en la postura de origen)
      const st = groups.map((g) => {
        const s = { g, p: new V(), v: new V(), init: false, rest: g.center.clone(), bone: null, bm: null };
        if (mesh.isSkinnedMesh && g.bone >= 0 && mesh.skeleton?.bones[g.bone]) {
          s.bone = mesh.skeleton.bones[g.bone];
          s.bm = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[g.bone], mesh.bindMatrix);
        }
        return s;
      });
      this.meshes.push({ mesh, orig, u, st, cloth });
    }
    const B = brushesOf(model);
    this.typeIds = [...new Set(this.meshes.flatMap((d) => d.st.map((s) => B[s.g.brush]?.id).filter(Boolean)))];
  }

  // devuelve los materiales originales y libera los clones con el parche (antes se quedaban en la GPU)
  _restoreMats() {
    for (const d of this.meshes) {
      const cur = Array.isArray(d.mesh.material) ? d.mesh.material : [d.mesh.material];
      const orig = Array.isArray(d.orig) ? d.orig : [d.orig];
      d.mesh.material = d.orig;
      for (const m of cur) if (m && !orig.includes(m)) m.dispose?.();
    }
  }

  dispose() {
    this._restoreMats();
    for (const d of this.meshes) {
      // sin esto, los offsets de la ropa seguirían aplicados al restaurar el material
      const f = d.cloth;
      if (f) { f.onA.array.fill(0); f.onA.needsUpdate = true; f.offA.array.fill(0); f.offA.needsUpdate = true; }
    }
    this.meshes = [];
    this.colliders.clear();
    this._colCache.clear();
    this._cfgCache.clear();
    this._active.clear();
    DYN_ACTIVE.delete(this);
  }

  // Otros sistemas (mojado, refracción…) clonan los materiales al entrar en juego.
  // El parche de zonas dinámicas se reengancha aquí sin perder sus uniforms ni los suyos.
  rebindMaterials() {
    for (const d of this.meshes) {
      const fix = (m) => (!m ? m : patchMaterial(m, d.u, true));
      d.mesh.material = Array.isArray(d.mesh.material) ? d.mesh.material.map(fix) : fix(d.mesh.material);
    }
  }

  _filterFor(key, make) {
    if (!this._filters.has(key)) this._filters.set(key, make());
    return this._filters.get(key);
  }

  // Objetivos elegidos por cada tipo activo (partes no dinámicas y otros tipos) + el mundo.
  // Todo se comparte por malla/filtro y se topa para que abrir un modelo nunca congele.
  syncColliders(env, scale, active, frame) {
    const root = this.rig.root;
    const sc = scale || 1;
    const box = this.restBox;
    if (box.isEmpty()) _size.set(1, 1, 1); else box.getSize(_size);
    const reach = 2.5 * sc + Math.max(_size.x, _size.y, _size.z) * 0.75 * sc;
    if (box.isEmpty()) root.getWorldPosition(_center); else box.getCenter(_center).applyMatrix4(root.matrixWorld);
    const meshByKey = this._meshByKey, indexById = this._indexById;
    const next = this.colliders;
    next.clear();
    let used = 0;
    const add = (mesh, target, filter, key, canonical) => {
      if (!mesh || used >= 96 || !collidableMesh(mesh, root)) return;
      const dk = mesh.id + '|' + canonical;
      let entry = next.get(dk);
      if (entry) { if (!entry.targets.includes(target)) entry.targets.push(target); return; }
      const col = filteredCollider(mesh, key, filter);
      col.refresh(frame);
      entry = this._colCache.get(dk);
      if (!entry) this._colCache.set(dk, (entry = { col: null, target: null, targets: null }));
      entry.col = col; entry.target = target; entry.targets = [target];
      next.set(dk, entry);
      used++;
    };

    // 1) triángulos elegidos: parte no pintada (part:…) o zona de otro tipo (type:…)
    for (const cfg of active.values()) {
      for (const target of cfg.targets) {
        if (used >= 20) break;
        if (target.startsWith('part:')) {
          const key = target.slice(5);
          const mesh = meshByKey.get(key);
          if (!mesh) continue;
          const raw = this.model.dyn?.paint?.[key];
          const sig = paintSig(raw);
          const ck = 'u|' + mesh.id + '|' + sig;
          const filter = this._filterFor(ck, () => makePaintFilter(raw, mesh.geometry.attributes.position.count, 'unpainted'));
          add(mesh, target, filter, ck, 'u|' + sig);
        } else if (target.startsWith('type:')) {
          const id = target.slice(5);
          if (id === cfg.id) continue;   // un tipo nunca choca contra sí mismo
          const bi = indexById.get(id);
          if (bi === undefined) continue;
          for (const [key, raw] of Object.entries(this.model.dyn?.paint || {})) {
            if (used >= 20) break;
            const mesh = meshByKey.get(key);
            if (!mesh) continue;
            const n = mesh.geometry.attributes.position.count;
            const sig = paintSig(raw);
            // decodificar toda la pintura a 5-20 Hz era caro: se recuerda por firma
            const hk = key + '|' + bi + '|' + sig;
            let has = this._hasBrush.get(hk);
            if (has === undefined) { has = !!raw.b && unb64(raw.b, n).includes(bi + 1); this._hasBrush.set(hk, has); }
            if (!has) continue;
            const ck = 'b' + bi + '|' + mesh.id + '|' + sig;
            const filter = this._filterFor(ck, () => makePaintFilter(raw, n, 'brush', bi));
            add(mesh, target, filter, ck, 'b' + bi + '|' + sig);
          }
        }
      }
    }

    // 2) el cuerpo del jugador aunque sea este mismo modelo: el cilindro de env.player
    //    es solo un refuerzo; la ropa debe chocar con sus triángulos sin pintar.
    //    Va antes que el mundo para que el tope nunca se lo coma (en el juego el
    //    pelo tiene decenas de part:… ocupando huecos).
    const prig = env.playerRig?.root || env.playerRig;
    if (prig === root) {
      let pn = 0;
      for (const { mesh, key } of dynMeshes(root)) {
        if (pn++ >= 10 || used >= 60) break;
        const raw = this.model.dyn?.paint?.[key];
        const sig = paintSig(raw);
        const ck = raw ? 'u|' + mesh.id + '|' + sig : 'w|' + mesh.id;
        const filter = raw
          ? this._filterFor(ck, () => makePaintFilter(raw, mesh.geometry.attributes.position.count, 'unpainted'))
          : null;
        add(mesh, 'world', filter, ck, raw ? 'u|' + sig : 'w');
      }
    }

    // 3) mundo: siempre, menos este modelo (se corta su rama para no recorrerlo dos veces)
    const found = this._found, stack = this._stack;
    found.length = 0; stack.length = 0;
    for (const r of env.collideRoots || []) stack.push(r);
    let nf = 0;
    while (stack.length) {
      const node = stack.pop();
      if (!node || node === root) continue;
      if (node.isMesh && collidableMesh(node, env.collideRoots?.[0] || node)) {
        const geo = node.geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const c = _c.copy(geo.boundingSphere.center).applyMatrix4(node.matrixWorld);
        node.getWorldScale(_s);
        const rad = geo.boundingSphere.radius * Math.max(Math.abs(_s.x), Math.abs(_s.y), Math.abs(_s.z));
        const d = c.distanceTo(_center) - rad;
        if (d <= reach) {
          const e = found[nf] || (found[nf] = { mesh: null, d: 0 });
          e.mesh = node; e.d = d; nf++;
        }
      }
      for (const child of node.children || []) stack.push(child);
    }
    found.length = nf;
    found.sort((a, b) => a.d - b.d);
    // clave única por malla: si todas usaran 'world' se sobrescribían entre sí y
    // solo quedaba la última (la más lejana), así que la ropa no chocaba con nada cercano
    for (let i = 0, n = Math.min(10, found.length); i < n; i++) add(found[i].mesh, 'world', null, 'w|' + found[i].mesh.id, 'w');

    // Lista ya filtrada por los targets activos: evita repetir Set.has() por vértice.
    const list = [];
    for (const e of next.values()) {
      if (e.target === 'world') { list.push(e); continue; }
      let ok = false;
      for (const t of e.targets) {
        for (const cfg of active.values()) {
          if (cfg.targetSet?.has(t) || cfg.targets?.includes(t)) { ok = true; break; }
        }
        if (ok) break;
      }
      if (ok) list.push(e);
    }
    this._activeList = list;

    // Rejilla de colisionadores: cada vértice solo consulta las celdas cercanas
    // en vez de recorrer los 78 shapes del cuerpo completo.
    const grid = this._colGrid || (this._colGrid = new Map());
    grid.clear();
    const always = this._colAlways || (this._colAlways = []);
    always.length = 0;
    for (let i = 0; i < list.length; i++) {
      const wb = list[i].col.worldBox;
      if (!wb || wb.isEmpty()) { always.push(list[i]); continue; }
      const x0 = Math.floor((wb.min.x - 0.12) / COL_CELL), x1 = Math.floor((wb.max.x + 0.12) / COL_CELL);
      const y0 = Math.floor((wb.min.y - 0.12) / COL_CELL), y1 = Math.floor((wb.max.y + 0.12) / COL_CELL);
      const z0 = Math.floor((wb.min.z - 0.12) / COL_CELL), z1 = Math.floor((wb.max.z + 0.12) / COL_CELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 64) { always.push(list[i]); continue; }
      for (let gz = z0; gz <= z1; gz++) for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
        const k = colCellKey(gx, gy, gz);
        let bucket = grid.get(k);
        if (!bucket) grid.set(k, (bucket = []));
        bucket.push(i);
      }
    }

    this._fieldReady = true;
  }

  // Separa un grupo (o un vértice de ropa) de los triángulos cercanos y del suelo.
  // La fuerza configura lo blando del contacto, pero NUNCA permite penetración:
  // si ya está dentro de un shape se saca por completo hasta la superficie.
  collide(s, cfg, env, scale, brush) {
    if (!cfg?.on || cfg.force <= 0) return;
    const r = Math.max(0.005, cfg.radius !== undefined ? cfg.radius : 0.06) * (scale || 1);
    const k = Math.min(1, cfg.force !== undefined ? cfg.force : 0.9);
    // La fricción frena el deslizamiento, pero no lo bloquea: un shape largo debe
    // poder arrastrar la tela lateralmente sin que quede pegada ni salte de lado.
    const fr = brush ? Math.min(0.95, Math.max(0, brushDef(brush, 'friction') ?? 0.4)) : 0;
    s.hit = false;
    const contact = (nx, ny, nz, pen) => {
      s.p.x += nx * pen; s.p.y += ny * pen; s.p.z += nz * pen;
      const vn = s.v.x * nx + s.v.y * ny + s.v.z * nz;
      if (vn < 0) { s.v.x -= nx * vn; s.v.y -= ny * vn; s.v.z -= nz * vn; }
      if (fr > 0) {
        const damp = 1 - fr * 0.15;
        s.v.x *= damp; s.v.y *= damp; s.v.z *= damp;
      }
      s.nx = nx; s.ny = ny; s.nz = nz; s.hit = true;
    };
    // Colisión con el jugador: empuje radial firme (la ropa no se mete en el cuerpo).
    if (env?.player?.pos) {
      const pr = Math.max(0.005, env.player.radius || 0.35);
      const reach = pr + r;
      const dx = s.p.x - env.player.pos.x, dz = s.p.z - env.player.pos.z;
      const pd = Math.hypot(dx, dz);
      if (pd < reach) {
        const nx = pd > 1e-6 ? dx / pd : 1, nz = pd > 1e-6 ? dz / pd : 0;
        contact(nx, 0, nz, reach - pd);   // salida completa, sin importar cfg.force
      }
    }
    const hint = s.hint && (s.hint.x || s.hint.y || s.hint.z) ? s.hint : null;
    let best = null, bestScore = Infinity;
    let px = s.p.x, py = s.p.y, pz = s.p.z;
    const check = (col) => {
      if (col.worldRadius > 0) {
        const wb = col.worldBox;
        if (px + r < wb.min.x || px - r > wb.max.x || py + r < wb.min.y || py - r > wb.max.y || pz + r < wb.min.z || pz - r > wb.max.z) return;
        const dx = px - col.worldCenter.x, dy = py - col.worldCenter.y, dz = pz - col.worldCenter.z;
        const rr = col.worldRadius + r;
        if (dx * dx + dy * dy + dz * dz > rr * rr) return;
      }
      const q = col.closest(px, py, pz, r, _hit, true, hint);
      if (!q) return;
      if (q.inside) {
        // Salida COMPLETA inmediata. Si varios shapes se solapan, sacar de uno no puede
        // dejar el vértice dentro de otro: se sigue consultando con la posición ya
        // corregida. Elegir solo «el mejor» dejaba puntos atrapados entre mallas.
        contact(q.nx, q.ny, q.nz, q.d + r);
        px = s.p.x; py = s.p.y; pz = s.p.z;
        return;
      }
      // Fuera: solo cuenta si está a menos de r; el más cercano se suaviza con force.
      if (q.d >= r) return;
      const score = 1e6 + (r - q.d);
      if (score < bestScore) {
        bestScore = score;
        best = _best;
        _best.d = q.d; _best.nx = q.nx; _best.ny = q.ny; _best.nz = q.nz;
      }
    };
    const list = this._activeList;
    if (list && this._colGrid) {
      const stamp = this._colStamp && this._colStamp.length >= list.length ? this._colStamp : (this._colStamp = new Int32Array(list.length));
      const gen = (this._colGen = (this._colGen || 0) + 1);
      const gx = Math.floor(px / COL_CELL), gy = Math.floor(py / COL_CELL), gz = Math.floor(pz / COL_CELL);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const bucket = this._colGrid.get(colCellKey(gx + dx, gy + dy, gz + dz));
        if (!bucket) continue;
        for (const i of bucket) { if (stamp[i] === gen) continue; stamp[i] = gen; check(list[i].col); }
      }
      for (const e of this._colAlways) check(e.col);
    } else {
      for (const e of this.colliders.values()) check(e.col);
    }
    if (best) { contact(best.nx, best.ny, best.nz, (r - best.d) * k); px = s.p.x; py = s.p.y; pz = s.p.z; }
    if (env.groundAt) {
      const gy = env.groundAt(s.p.x, s.p.z, s.p.y);
      if (gy !== null && gy !== undefined && s.p.y < gy + r) { s.p.y = gy + r; if (s.v.y < 0) s.v.y = 0; }
    }
  }

  // Ropa realista: cada vértice pintado es una partícula con restricciones de tejido
  // (estructura, cizalla y flexión), colisión dura, fricción y autocolisión ligera.
  // El resultado se escribe en aDynPVOff (espacio local) para que el shader lo aplique
  // después del esqueleto; el pelo y el cuerpo siguen usando el sistema de grupos.
  stepCloth(d, dt, env, scale, steps, h, active) {
    const f = d.cloth;
    if (!f) return;
    const mesh = d.mesh, M = mesh.matrixWorld, invM = _m2.copy(M).invert();
    const m = f.ids.length, p = f.p, v = f.v, anchor = f.anchor, rest = f.rest, fr = f.free;
    const B = f.brush, cfg = active.get(B.id), sk = mesh.isSkinnedMesh ? mesh.skeleton : null;
    const sc = scale || 1, sub = Math.min(DynZones.LOD.maxSub, steps), hh = Math.min(h, 0.012);
    const idt = 1 / Math.max(1e-4, dt), wind = env.wind || NO_WIND;
    const stiff = Math.max(1, B.stiffness || 14), damp = Math.max(0, B.damping || 4);
    const grav = G * 0.35 * (B.gravity ?? 1);
    const rCol = Math.max(0.005, cfg?.radius ?? COLLISION_DEFAULT.radius) * sc;
    // Anclas: dónde estaría cada vértice si la prenda fuera rígida (con su hueso).
    if (sk && f.used.length) {
      _m.multiplyMatrices(M, mesh.bindMatrixInverse);
      for (const bi of f.used) if (sk.bones[bi]) {
        f.bm[bi].multiplyMatrices(_m, sk.bones[bi].matrixWorld).multiply(f.bm0[bi]);
        // El shader aplica el offset DESPUÉS del skinning: hay que convertir el
        // empuje del mundo al espacio de cada hueso, no al de la malla.
        f.bmInv[bi].copy(f.bm[bi]).invert();
      }
    }
    let jumped = false;
    for (let j = 0; j < m; j++) {
      const o = j * 3, bi = f.bone[j];
      _ca.set(rest[o], rest[o + 1], rest[o + 2]).applyMatrix4(bi >= 0 && sk?.bones[bi] ? f.bm[bi] : M);
      anchor[o] = _ca.x; anchor[o + 1] = _ca.y; anchor[o + 2] = _ca.z;
      if (f.init && !jumped) {
        const jx = _ca.x - f.prevAnchor[o], jy = _ca.y - f.prevAnchor[o + 1], jz = _ca.z - f.prevAnchor[o + 2];
        if (jx * jx + jy * jy + jz * jz > 4) jumped = true;   // se ha teletransportado (más de 2 m en un fotograma)
      }
      if (!f.init) {
        p[o] = _ca.x; p[o + 1] = _ca.y; p[o + 2] = _ca.z;
        v[o] = 0; v[o + 1] = 0; v[o + 2] = 0;
      }
    }
    if (!f.init) { f.prevAnchor.set(anchor); f.init = true; }
    else if (jumped) { p.set(anchor); v.fill(0); f.prevAnchor.set(anchor); f.cn.fill(0); }   // la tela viaja con él en vez de salir disparada
    // El recuerdo del lado de contacto se apaga si lleva tiempo sin tocar nada.
    for (let j = 0; j < m; j++) {
      f.age[j] += dt;
      if (f.age[j] > 0.4) { f.cn[j * 3] = 0; f.cn[j * 3 + 1] = 0; f.cn[j * 3 + 2] = 0; }
    }
    const collideVertex = (j) => {
      // También los vértices sujetos: si el shape llega al cuello/cintura, la tela
      // se aparta igual. Al siguiente frame vuelven a su ancla y vuelven a separarse.
      if (!cfg) return;
      const o = j * 3;
      _cs.p.set(p[o], p[o + 1], p[o + 2]);
      _cs.v.set(v[o], v[o + 1], v[o + 2]);
      _cs.hint.set(f.cn[o], f.cn[o + 1], f.cn[o + 2]);
      this.collide(_cs, cfg, env, scale, B);
      p[o] = _cs.p.x; p[o + 1] = _cs.p.y; p[o + 2] = _cs.p.z;
      v[o] = _cs.v.x; v[o + 1] = _cs.v.y; v[o + 2] = _cs.v.z;
      if (_cs.hit) {
        f.cn[o] = _cs.nx; f.cn[o + 1] = _cs.ny; f.cn[o + 2] = _cs.nz;
        f.age[j] = 0;
      }
    };
    const E = f.edges, eR = f.eRest, BD = f.bends, bR = f.bRest;
    // 1) integración, restricciones y colisión, subpaso a subpaso
    for (let t = 0; t < sub; t++) {
      for (let j = 0; j < m; j++) {
        const o = j * 3;
        if (fr[j] < CLOTH_PIN) {   // cuello/cintura sujetos: no se sueltan del cuerpo
          p[o] = anchor[o]; p[o + 1] = anchor[o + 1]; p[o + 2] = anchor[o + 2];
          v[o] = 0; v[o + 1] = 0; v[o + 2] = 0;
          continue;
        }
        const avx = (anchor[o] - f.prevAnchor[o]) * idt;
        const avy = (anchor[o + 1] - f.prevAnchor[o + 1]) * idt;
        const avz = (anchor[o + 2] - f.prevAnchor[o + 2]) * idt;
        const wy = env.waterAt ? env.waterAt(p[o], p[o + 2]) : null;
        const inWater = wy !== null && wy !== undefined && p[o + 1] < wy;
        const k = stiff * (0.28 + 1.0 * (1 - fr[j]));
        const wGain = 0.3 + fr[j];
        let ax = (anchor[o] - p[o]) * k + avx * damp * 0.55;
        let ay = (anchor[o + 1] - p[o + 1]) * k + avy * damp * 0.55 - grav * (inWater ? 1 - Math.min(1, B.float || 0) : 1);
        let az = (anchor[o + 2] - p[o + 2]) * k + avz * damp * 0.55;
        if (inWater) {
          ay += grav * (B.float || 0);
          const wd = damp + 5 * Math.max(0.3, B.float || 0);
          ax -= v[o] * wd; ay -= v[o + 1] * wd; az -= v[o + 2] * wd;
        } else {
          const wf = (B.wind || 0) * 0.25 * wGain;
          ax += wind.x * wf - v[o] * damp;
          ay += wind.y * wf - v[o + 1] * damp;
          az += wind.z * wf - v[o + 2] * damp;
        }
        v[o] += ax * hh; v[o + 1] += ay * hh; v[o + 2] += az * hh;
        p[o] += v[o] * hh; p[o + 1] += v[o + 1] * hh; p[o + 2] += v[o + 2] * hh;
      }
      // 2) dos vueltas de restricciones: estirar se corrige fuerte; comprimir se deja arrugar
      for (let it = 0; it < 1; it++) {
        for (let e = 0; e < E.length; e += 2) {
          const ia = E[e], ic = E[e + 1], a = ia * 3, c = ic * 3;
          // Asimetría: lo de arriba (fr bajo) cede poco; lo de abajo (fr alto) sigue
          // el movimiento. Así un tirón arriba baja por toda la prenda y un tirón
          // abajo apenas mueve el cuello, como en la vida real.
          const wa = fr[ia] >= CLOTH_PIN ? 0.15 + 0.85 * fr[ia] : 0, wc = fr[ic] >= CLOTH_PIN ? 0.15 + 0.85 * fr[ic] : 0, ws = wa + wc;
          if (!ws) continue;
          const dx = p[c] - p[a], dy = p[c + 1] - p[a + 1], dz = p[c + 2] - p[a + 2];
          const d = Math.hypot(dx, dy, dz);
          if (d < 1e-7) continue;
          const diff = (d - eR[e >> 1] * sc) / d;
          const kk = (diff > 0 ? 0.6 : 0.2) / ws;
          p[a] += dx * diff * kk * wa; p[a + 1] += dy * diff * kk * wa; p[a + 2] += dz * diff * kk * wa;
          p[c] -= dx * diff * kk * wc; p[c + 1] -= dy * diff * kk * wc; p[c + 2] -= dz * diff * kk * wc;
        }
        for (let e = 0; e < BD.length; e += 2) {
          const ia = BD[e], ic = BD[e + 1], a = ia * 3, c = ic * 3;
          // Asimetría: lo de arriba (fr bajo) cede poco; lo de abajo (fr alto) sigue
          // el movimiento. Así un tirón arriba baja por toda la prenda y un tirón
          // abajo apenas mueve el cuello, como en la vida real.
          const wa = fr[ia] >= CLOTH_PIN ? 0.15 + 0.85 * fr[ia] : 0, wc = fr[ic] >= CLOTH_PIN ? 0.15 + 0.85 * fr[ic] : 0, ws = wa + wc;
          if (!ws) continue;
          const dx = p[c] - p[a], dy = p[c + 1] - p[a + 1], dz = p[c + 2] - p[a + 2];
          const d = Math.hypot(dx, dy, dz);
          if (d < 1e-7) continue;
          const diff = (d - bR[e >> 1] * sc) / d;
          const kk = (diff > 0 ? 0.08 : 0.02) / ws;
          p[a] += dx * diff * kk * wa; p[a + 1] += dy * diff * kk * wa; p[a + 2] += dz * diff * kk * wa;
          p[c] -= dx * diff * kk * wc; p[c + 1] -= dy * diff * kk * wc; p[c + 2] -= dz * diff * kk * wc;
        }
      }
      // 3) colisión dura al final: ninguna restricción puede dejar un vértice dentro
      for (let j = 0; j < m; j++) collideVertex(j);
    }
    // 4) autocolisión ligera: la tela no se atraviesa a sí misma
    const doSelf = ((this._selfTick = (this._selfTick || 0) + 1) % 3) === 0;
    const selfDone = doSelf && this._selfCollide(f, rCol);
    if (selfDone) for (let j = 0; j < m; j++) collideVertex(j);
    f.prevAnchor.set(anchor);
    // 5) «Movimiento máximo»: casilla opcional por modelo. Si está marcada, la
    // prenda no se aleja más de B.maxDist de su ancla; si no, se desliza sin tope.
    if (this.model?.dyn?.clothMaxDist) {
      for (let j = 0; j < m; j++) {
        if (fr[j] < CLOTH_PIN) continue;
        const o = j * 3;
        const max = Math.max(0.04, (B.maxDist || 0.14) * (0.8 + 1.6 * fr[j]) * sc);
        const dx = p[o] - anchor[o], dy = p[o + 1] - anchor[o + 1], dz = p[o + 2] - anchor[o + 2];
        const L = Math.hypot(dx, dy, dz);
        if (L > max) {
          const s2 = max / L;
          p[o] = anchor[o] + dx * s2; p[o + 1] = anchor[o + 1] + dy * s2; p[o + 2] = anchor[o + 2] + dz * s2;
          v[o] *= 0.5; v[o + 1] *= 0.5; v[o + 2] *= 0.5;
          // El tope no puede ganar a la colisión: si al limitar vuelve a caer dentro
          // de un shape, se vuelve a sacar por completo.
          collideVertex(j);
        }
      }
    }
    // valores rotos (NaN/infinito) en un vértice: se recoloca en su sitio en vez de dejar la prenda invisible para siempre
    for (let j = 0; j < m; j++) {
      const o = j * 3;
      if (!Number.isFinite(p[o] + p[o + 1] + p[o + 2] + v[o] + v[o + 1] + v[o + 2])) {
        p[o] = anchor[o]; p[o + 1] = anchor[o + 1]; p[o + 2] = anchor[o + 2]; v[o] = 0; v[o + 1] = 0; v[o + 2] = 0;
      }
    }
    // 6) a la GPU: mundo → espacio del hueso (el shader lo aplica tras el skinning),
    // sin atenuar para que lo visible no penetre aunque el personaje esté animado.
    for (let a = 0; a < f.allIds.length; a++) {
      const j = f.mapAll[a], o = j * 3, oi = f.allIds[a] * 3, bi = f.bone[j];
      _cd.set(p[o] - anchor[o], p[o + 1] - anchor[o + 1], p[o + 2] - anchor[o + 2]);
      worldToLocalDir(bi >= 0 && sk?.bones[bi] ? f.bmInv[bi] : invM, _cd, _cv);
      // Sin atenuar: si se pintó con poca fuerza, la corrección de colisión también
      // debe llegar entera al vértice visible, o la ropa seguiría atravesando el shape.
      f.offA.array[oi] = _cv.x;
      f.offA.array[oi + 1] = _cv.y;
      f.offA.array[oi + 2] = _cv.z;
    }
    f.offA.needsUpdate = true;
  }

  // Rejilla 3D barata: solo compara vértices de celdas vecinas; devuelve si se ejecutó.
  _selfCollide(f, minD) {
    const m = f.ids.length;
    if (m < 8 || m > 4000 || minD <= 0) return false;
    const p = f.p, v = f.v, fr = f.free, c = Math.max(0.02, minD * 1.5);
    const grid = f.grid || (f.grid = new Map());
    let moved = false;
    grid.clear();
    const key = (gx, gy, gz) => ((gx + 512) * 1024 + (gy + 512)) * 1024 + (gz + 512);
    for (let j = 0; j < m; j++) {
      const o = j * 3;
      if (fr[j] < CLOTH_PIN) continue;
      const gx = Math.floor(p[o] / c), gy = Math.floor(p[o + 1] / c), gz = Math.floor(p[o + 2] / c);
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        const cell = grid.get(key(gx + x, gy + y, gz + z));
        if (!cell) continue;
        for (const q of cell) {
          if (fr[q] < CLOTH_PIN) continue;
          const b = q * 3;
          const dx = p[o] - p[b], dy = p[o + 1] - p[b + 1], dz = p[o + 2] - p[b + 2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= minD * minD || d2 < 1e-10) continue;
          const d = Math.sqrt(d2);
          const wA = 0.15 + 0.85 * fr[j], wB = 0.15 + 0.85 * fr[q], ws = wA + wB;
          const pen = (minD - d) / d;
          moved = true;
          p[o] += dx * pen * wA / ws; p[o + 1] += dy * pen * wA / ws; p[o + 2] += dz * pen * wA / ws;
          p[b] -= dx * pen * wB / ws; p[b + 1] -= dy * pen * wB / ws; p[b + 2] -= dz * pen * wB / ws;
          const vn = ((v[o] - v[b]) * dx + (v[o + 1] - v[b + 1]) * dy + (v[o + 2] - v[b + 2]) * dz) / d;
          if (vn < 0) {
            const n = vn / ws;
            v[o] -= dx / d * n * wA; v[o + 1] -= dy / d * n * wA; v[o + 2] -= dz / d * n * wA;
            v[b] += dx / d * n * wB; v[b + 1] += dy / d * n * wB; v[b + 2] += dz / d * n * wB;
          }
        }
      }
      const k = key(gx, gy, gz);
      let cell = grid.get(k);
      if (!cell) grid.set(k, (cell = []));
      cell.push(j);
    }
    return moved;
  }

  // env: { wind, waterAt(x,z), groundAt(x,z,y), collideRoots: [escena], scale, camera }
  // lod: 0 = completo, 1 = lejos/fuera de pantalla (mitad de subpasos), 2 = pausado
  step(dt, env = {}, frame, lod = 0) {
    if (!this.meshes.length || dt <= 0) return;
    if (lod >= 2) { this._paused = true; return; }
    if (this._paused) {   // vuelve a la vista: se reinicia sin tirones
      this._paused = false;
      for (const d of this.meshes) {
        for (const s of d.st) s.init = false;
        if (d.cloth) d.cloth.init = false;
      }
    }
    const brushes = brushesOf(this.model);
    this.rig.root.updateMatrixWorld(true);
    this.rig.root.getWorldQuaternion(_rootQ);
    const steps = Math.max(1, Math.min(6, Math.ceil(dt * DynZones.LOD.clothStepHz) >> lod));
    const h = Math.min(dt, 0.1) / steps;
    const wind = env.wind || NO_WIND, windK = Math.min(1, wind.length() / 6);
    const scale = env.scale || 1;
    const active = this._active;
    active.clear();
    for (const id of this.typeIds || []) {
      // releer la config creaba un objeto y un Set por tipo y frame: solo se hace si cambia
      const raw = this.model?.dyn?.collision?.[id];
      const sig = raw ? `${raw.on}|${raw.force}|${raw.radius}|${(raw.targets || []).join(',')}` : '';
      let e = this._cfgCache.get(id);
      if (!e || e.sig !== sig) {
        // Si el modelo nunca abrió el panel de colisiones no hay entrada guardada:
        // usar los defaults (on:true) en vez de readCollisionCfg, que devuelve off.
        const raw = this.model?.dyn?.collision?.[id];
        const cfg = raw ? readCollision(raw) : { ...COLLISION_DEFAULT, targets: [] };
        cfg.id = id; cfg.targetSet = new Set(cfg.targets);
        e = { sig, cfg };
        this._cfgCache.set(id, e);
      }
      const cfg = e.cfg;
      if (cfg.on && cfg.force > 0) active.set(id, cfg);
    }
    const needCol = active.size > 0;
    if (needCol) {
      // los triángulos cercanos se refrescan a 20 Hz (10 Hz si está lejos; la simulación va a 120 Hz)
      this._fieldAge = (this._fieldAge || 0) + dt;
      const period = 1 / (DynZones.LOD.syncHz >> lod);
      if (!this._fieldReady || this._fieldAge >= period) { this.syncColliders(env, scale, active, frame); this._fieldAge = 0; }
    } else this._fieldReady = false;
    this.t = (this.t || 0) + dt;
    for (const d of this.meshes) {
      const mesh = d.mesh, M = mesh.matrixWorld;
      const inv = _m2.copy(M).invert();
      d.u.uDynT.value = this.t;
      d.u.uDynS.value = mesh.getWorldScale(_ws).x || 1;
      if (d.cloth) this.stepCloth(d, dt, env, scale, steps, h, active);
      for (let i = 0; i < d.st.length; i++) {
        const s = d.st[i], B = brushes[s.g.brush] || BASE_BRUSHES[0], cfg = active.get(B.id);
        if (d.cloth && (B.id === 'cloth' || B.vertex)) continue;   // esa ropa ya va por vértice
        // dónde estaría el grupo si fuera rígido (pegado a su hueso)
        if (s.bone) {
          _m.multiplyMatrices(mesh.bindMatrixInverse, s.bone.matrixWorld).premultiply(M).multiply(s.bm);
          // lo mismo que en la ropa por vértice: el shader mueve el vértice ya
          // skinneado, así que el empuje se convierte con la matriz del hueso.
          (s.mInv ||= new THREE.Matrix4()).copy(_m).invert();
        } else { _m.copy(M); s.mInv = inv; }
        const anchor = _p.copy(s.rest).applyMatrix4(_m);
        // giro del hueso respecto a la malla (en el mundo) + la inclinación de todo el personaje
        _m.decompose(_s, _q, _ws);
        _qA.copy(_q);
        M.decompose(_s, _q, _ws);
        _relQ.copy(_rootQ).multiply(_qA.multiply(_q.invert()));
        // la forma de partida (la primera postura) es la de reposo: así no se deforma estando quieto
        if (!s.init) { s.p.copy(anchor); s.v.set(0, 0, 0); s.init = true; s.prevA = new V().copy(anchor); s.q0i = new THREE.Quaternion().copy(_relQ).invert(); }
        // velocidad del ancla: con poca inercia el grupo la sigue más
        const av = _av.subVectors(anchor, s.prevA);
        // teletransporte o valores rotos: se recoloca y se olvida la velocidad (si no, el grupo sale disparado)
        if (av.lengthSq() > 4 || !Number.isFinite(s.p.x + s.p.y + s.p.z + s.v.x + s.v.y + s.v.z)) { s.p.copy(anchor); s.v.set(0, 0, 0); av.set(0, 0, 0); }
        else av.divideScalar(Math.max(1e-4, dt));
        s.prevA.copy(anchor);
        const f = s.g.free ?? 1;
        const grad = B.id === 'hair' || B.id === 'cloth' || brushDef(B, 'inflate') > 0.005;
        // arriba (f≈0) ofrece más resistencia y se mueve poco; abajo (f≈1) es más blando y reacciona antes al viento e inercia
        const k = grad ? B.stiffness * (1.85 - 1.2 * f) : B.stiffness;
        const c = B.damping;
        const windGain = grad ? (0.2 + 1.2 * f) : 1;
        const maxGain = grad ? (0.2 + 0.95 * f) : 1;
        _relDown.copy(DOWN).applyQuaternion(_tq.copy(_relQ).multiply(s.q0i));   // «abajo» de la postura de origen, girado como el hueso
        for (let t = 0; t < steps; t++) {
          const wy = env.waterAt ? env.waterAt(s.p.x, s.p.z) : null;
          const inWater = wy !== null && wy !== undefined && s.p.y < wy;
          s.wet = inWater;
          const a = _a.subVectors(anchor, s.p).multiplyScalar(k);
          // peso: solo la diferencia con cómo cuelga en la postura original (en reposo no se deforma)
          a.addScaledVector(_gd.subVectors(DOWN, _relDown), G * 0.35 * B.gravity * (inWater ? 1 - Math.min(1, B.float) : 1));
          if (inWater) {
            // en el agua flota hacia arriba y todo va frenado (amortiguación global del agua)
            a.addScaledVector(UP, G * 0.35 * B.float);
            a.addScaledVector(s.v, -(c + 5 * Math.max(0.3, B.float)));
          } else {
            a.addScaledVector(wind, B.wind * 0.25 * windGain);
            a.addScaledVector(s.v, -c);
          }
          // inercia: el amortiguador frena respecto al cuerpo (si es poca, sigue al cuerpo)
          a.addScaledVector(av, c * (1 - Math.min(1, B.inertia * windGain)));
          s.v.addScaledVector(a, h);
          // To de la tela no puede saltarse la banda de colisión en un subpaso:
          // así nunca atraviesa un shape de lado a lado aunque reciba un golpe fuerte.
          if (cfg) {
            const lim = Math.max(0.02, (cfg.radius || 0.06) * (scale || 1)) / Math.max(1e-5, h) * 0.9;
            const sp2 = s.v.lengthSq();
            if (sp2 > lim * lim) s.v.multiplyScalar(lim / Math.sqrt(sp2));
          }
          s.p.addScaledVector(s.v, h);
          if (cfg) this.collide(s, cfg, env, scale, B);
          // movimiento máximo
          const L = _off.subVectors(s.p, anchor).length(), max = B.maxDist * maxGain * scale * (s.wet && brushDef(B, 'inflate') > 0.02 ? 0.45 : 1);   // la ropa en el agua sube un poco y sobre todo se hincha
          if (L > max) {
            _off.multiplyScalar(max / L);
            s.p.copy(anchor).add(_off);
            const n = _off.normalize(), vn = s.v.dot(n);
            if (vn > 0) s.v.addScaledVector(n, -vn);
            if (cfg) this.collide(s, cfg, env, scale, B);
          }
        }
        // en el agua la tela se llena: se hincha poco a poco (y al salir se deshincha más despacio, pegada y arrugada)
        const infT = s.wet ? brushDef(B, 'inflate') * scale : 0;
        s.inf = (s.inf || 0) + (infT - (s.inf || 0)) * Math.min(1, dt * (s.wet ? 1.2 : 0.45));
        const wrT = brushDef(B, 'wrinkle') * (s.wet ? 1 : 0.15 + windK * 0.6);
        s.wr = (s.wr ?? wrT) + (wrT - (s.wr ?? wrT)) * Math.min(1, dt * 0.8);
        d.u.uDynInf.value[i] = s.inf;
        d.u.uDynWr.value[i] = s.wr;
        d.u.uDynVol.value[i] = brushDef(B, 'volume');
        // desplazamiento en el espacio de la malla
        worldToLocalDir(s.mInv || inv, _dir.subVectors(s.p, anchor), d.u.uDynOff.value[i]);
      }
    }
  }
}

// En juego, mojado y refracción clonan materiales: vuelve a enganchar el shader de zonas dinámicas.
export function rebindDynMaterials(rig) {
  rig?.dyn?.rebindMaterials();
}

// dirección en el mundo → vector en el espacio local de la malla (con su escala). Escribe en `out`.
function worldToLocalDir(inv, v, out) {
  const e = inv.elements;
  return out.set(e[0] * v.x + e[4] * v.y + e[8] * v.z, e[1] * v.x + e[5] * v.y + e[9] * v.z, e[2] * v.x + e[6] * v.y + e[10] * v.z);
}

// lo llama el juego y el editor cada fotograma. Con env.camera se aplica LOD por distancia/frustum.
export function stepDynZones(dt, env = {}) {
  const frame = ++DYN_FRAME;
  const cam = env.camera;
  if (cam) {
    cam.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_vp.multiplyMatrices(cam.projectionMatrix, _m2.copy(cam.matrixWorld).invert()));
    cam.getWorldPosition(_camPos);
  }
  // Obtener información del jugador para colisión de la tela
  let player = env.player;
  const playerRoot = env.playerRig?.root || (env.playerRig?.isObject3D ? env.playerRig : null);
  if (!player && playerRoot?.isObject3D) {
    player = { pos: new V(), radius: 0.35 };
    playerRoot.getWorldPosition(player.pos);
  }
  // Añadir player al env para que colide sea accesible
  if (player) {
    env.player = player;
  }
  for (const z of DYN_ACTIVE) {
    // si el modelo ya no está en ninguna escena, se olvida
    let o = z.rig.root; while (o.parent) o = o.parent;
    if (!o.isScene) { z.detached = (z.detached || 0) + dt; if (z.detached > 20) DYN_ACTIVE.delete(z); continue; }
    z.detached = 0;
    // En primera persona el cuerpo se oculta, pero su ropa/pelo debe seguir
    // simulándose: solo se salta lo que no sea el rig del jugador.
    const isPlayer = !!playerRoot && z.rig.root === playerRoot;
    if (!z.rig.root.visible && !isPlayer) continue;
    let lod = 0;
    // El jugador siempre a detalle completo: nunca se pausa por LOD aunque la
    // cámara esté en primera persona, muy cerca o el cuerpo esté fuera de pantalla.
    if (cam && !isPlayer) {
      const root = z.rig.root;
      const d2 = root.getWorldPosition(_zonePos).distanceToSquared(_camPos);
      if (d2 > LOD_FAR2) { z.step(dt, env, frame, 2); continue; }
      if (d2 > LOD_NEAR2) lod = 1;
      else if (z.restSphere) {
        _lodSphere.copy(z.restSphere).applyMatrix4(root.matrixWorld);
        if (!_frustum.intersectsSphere(_lodSphere)) lod = 1;
      }
    }
    z.step(dt, env, frame, lod);
  }
}

// viento del mundo (dirección en grados, fuerza 0..1) con rachas
export function windVector(world, t) {
  const W = world?.wind || {};
  const str = (W.strength ?? 0.25) * 6, dir = (W.dir ?? 45) * Math.PI / 180;
  const gust = 0.55 + 0.3 * Math.sin(t * 1.3) + 0.15 * Math.sin(t * 3.7 + 1.1) + (W.gusts ?? 0.5) * 0.4 * Math.max(0, Math.sin(t * 0.45));
  return new V(Math.sin(dir), 0, Math.cos(dir)).multiplyScalar(str * gust);
}


