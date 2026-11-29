// Generador de huesos (como el auto-rig de Mixamo):
// con los puntos del cuerpo colocados (cabeza, cuello, torso, cintura, hombros, codos, muñecas, manos,
// rodillas, tobillos y pies) crea un esqueleto humano con los nombres de Mixamo, reparte los pesos de la piel
// automáticamente y lo guarda como un GLB nuevo, listo para las animaciones de Mixamo.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { visibleBox } from './MeshCollider.js';

const V = THREE.Vector3;

// puntos que coloca el usuario (side: 1 izquierda del personaje = +X, -1 derecha, 0 centro)
export const RIG_MARKERS = [
  { id: 'head', name: 'Cabeza (arriba)', side: 0 },
  { id: 'neck', name: 'Cuello / barbilla', side: 0 },
  { id: 'chest', name: 'Torso (pecho)', side: 0 },
  { id: 'hips', name: 'Cintura (cadera)', side: 0 },
  { id: 'shoulderL', name: 'Hombro izq.', side: 1 }, { id: 'shoulderR', name: 'Hombro der.', side: -1 },
  { id: 'elbowL', name: 'Codo izq.', side: 1 }, { id: 'elbowR', name: 'Codo der.', side: -1 },
  { id: 'wristL', name: 'Muñeca izq.', side: 1 }, { id: 'wristR', name: 'Muñeca der.', side: -1 },
  { id: 'handL', name: 'Mano izq. (punta)', side: 1 }, { id: 'handR', name: 'Mano der. (punta)', side: -1 },
  { id: 'kneeL', name: 'Rodilla izq.', side: 1 }, { id: 'kneeR', name: 'Rodilla der.', side: -1 },
  { id: 'ankleL', name: 'Tobillo izq.', side: 1 }, { id: 'ankleR', name: 'Tobillo der.', side: -1 },
  { id: 'toeL', name: 'Pie izq. (punta)', side: 1 }, { id: 'toeR', name: 'Pie der. (punta)', side: -1 },
];
export const mirrorId = (id) => (/L$/.test(id) ? id.slice(0, -1) + 'R' : /R$/.test(id) ? id.slice(0, -1) + 'L' : null);

// mallas visibles en el mundo (posición de cada vértice ya colocada)
export function worldVertices(root) {
  const out = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o.isMesh || o.isSkinnedMesh) || !o.visible || o.userData.dynOverlay || !o.geometry?.attributes?.position) return;
    const P = o.geometry.attributes.position, v = new V();
    for (let i = 0; i < P.count; i++) {
      if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(P, i);
      v.applyMatrix4(o.matrixWorld);
      if (isFinite(v.x) && isFinite(v.y) && isFinite(v.z)) out.push(v.clone());
    }
  });
  return out;
}

// ¿hacia dónde mira el modelo? Los pies salen hacia delante de las piernas: +1 = mira a +Z, -1 = a -Z
export function detectFacing(root) {
  const pts = worldVertices(root);
  const box = new THREE.Box3().setFromPoints(pts);
  const H = box.max.y - box.min.y, y0 = box.min.y;
  let kz = 0, kn = 0, fmin = Infinity, fmax = -Infinity;
  for (const p of pts) {
    if (Math.abs(p.y - (y0 + H * 0.25)) < H * 0.04) { kz += p.z; kn++; }
    if (p.y < y0 + H * 0.05) { fmin = Math.min(fmin, p.z); fmax = Math.max(fmax, p.z); }
  }
  if (!kn || !isFinite(fmin)) return 1;
  kz /= kn;
  return fmax - kz >= kz - fmin ? 1 : -1;
}

// colocación automática según las proporciones del cuerpo y la forma del modelo
// facing: +1 mira a +Z (la izquierda del personaje queda en +X), -1 mira a -Z (al revés)
export function guessMarkers(root, facing = 1) {
  const pts = worldVertices(root);
  const box = new THREE.Box3().setFromPoints(pts);
  const H = box.max.y - box.min.y, y0 = box.min.y, cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const at = (k) => y0 + H * k;
  const F = facing;
  // ancho del torso a la altura del pecho
  let chestW = 0;
  for (const p of pts) if (Math.abs(p.y - at(0.72)) < H * 0.03 && Math.abs(p.x - cx) < H * 0.2) chestW = Math.max(chestW, Math.abs(p.x - cx));
  chestW = chestW || H * 0.11;
  // la punta de cada mano: lo más alejado del centro por encima de la cintura
  const tip = (s) => { let b = null; for (const p of pts) if (p.y > at(0.45) && (p.x - cx) * s > 0 && (!b || (p.x - cx) * s > (b.x - cx) * s)) b = p; return b ? b.clone() : new V(cx + s * H * 0.45, at(0.8), cz); };
  // la punta de cada pie: lo más adelantado cerca del suelo
  const toe = (s) => { let b = null; for (const p of pts) if (p.y < at(0.06) && (p.x - cx) * s > 0 && (!b || p.z * F > b.z * F)) b = p; return b ? b.clone() : new V(cx + s * H * 0.08, y0, cz + F * H * 0.08); };
  const M = {};
  M.head = new V(cx, box.max.y, cz);
  M.neck = new V(cx, at(0.87), cz);
  M.chest = new V(cx, at(0.72), cz);
  M.hips = new V(cx, at(0.53), cz);
  for (const [s0, L] of [[1, 'L'], [-1, 'R']]) {
    const s = s0 * F;
    const t = tip(s), sh = new V(cx + s * chestW * 0.85, at(0.815), cz);
    M['shoulder' + L] = sh;
    M['hand' + L] = t;
    M['wrist' + L] = sh.clone().lerp(t, 0.84);
    M['elbow' + L] = sh.clone().lerp(t, 0.46);
    const tp = toe(s);
    M['toe' + L] = tp;
    M['ankle' + L] = new V(tp.x, at(0.045), cz);
    M['knee' + L] = new V(cx + (tp.x - cx) * 0.85, at(0.28), cz);
  }
  return M;
}

// profundidad: cada punto en el medio del cuerpo (entre por delante y por detrás)
export function centerDepth(root, M) {
  const meshes = [];
  root.traverse((o) => { if ((o.isMesh || o.isSkinnedMesh) && o.visible && !o.userData.dynOverlay) meshes.push(o); });
  const ray = new THREE.Raycaster();
  const box = visibleBox(root);
  const H = Math.max(0.1, box.max.y - box.min.y);
  for (const [k, p] of Object.entries(M)) {
    if (/^toe/.test(k)) continue;
    ray.set(new V(p.x, p.y, box.max.z + H * 0.5), new V(0, 0, -1));
    const hits = ray.intersectObjects(meshes, false);
    // busca la primera entrada y la salida real del volumen del cuerpo (evita capas finas de ropa/pelo)
    if (hits.length >= 2) {
      const z0 = hits[0].point.z;
      const exit = hits.find((h, idx) => idx > 0 && Math.abs(z0 - h.point.z) > H * 0.01) || hits[1];
      p.z = (z0 + exit.point.z) / 2;
    } else if (hits.length === 1) p.z = hits[0].point.z - H * 0.02;
  }
  return M;
}

// ---------- esqueleto con nombres de Mixamo ----------
const N = (s) => 'mixamorig' + s;
export function buildSkeleton(M) {
  const P = {};
  const L = (a, b, t) => a.clone().lerp(b, t);
  P.Hips = M.hips.clone();
  P.Spine = L(M.hips, M.chest, 0.33);
  P.Spine1 = L(M.hips, M.chest, 0.66);
  P.Spine2 = M.chest.clone();
  P.Neck = L(M.chest, M.neck, 0.6).setX(M.neck.x);
  P.Head = M.neck.clone();
  P.HeadTop_End = M.head.clone();
  for (const s of ['L', 'R']) {
    const side = s === 'L' ? 'Left' : 'Right';
    const sh = M['shoulder' + s];
    P[side + 'Shoulder'] = new V(P.Spine2.x + (sh.x - P.Spine2.x) * 0.25, P.Spine2.y + (sh.y - P.Spine2.y) * 0.9, P.Spine2.z + (sh.z - P.Spine2.z) * 0.5);
    P[side + 'Arm'] = sh.clone();
    P[side + 'ForeArm'] = M['elbow' + s].clone();
    P[side + 'Hand'] = M['wrist' + s].clone();
    P[side + 'HandMiddle1'] = L(M['wrist' + s], M['hand' + s], 0.45);
    P[side + 'HandMiddle4'] = M['hand' + s].clone();
    const knee = M['knee' + s];
    P[side + 'UpLeg'] = new V(L(M.hips, knee, 1).x * 0.9 + M.hips.x * 0.1, M.hips.y - (M.hips.y - knee.y) * 0.08, M.hips.z);
    P[side + 'Leg'] = knee.clone();
    P[side + 'Foot'] = M['ankle' + s].clone();
    const toe = M['toe' + s];
    P[side + 'ToeBase'] = new V(L(M['ankle' + s], toe, 0.62).x, Math.min(M['ankle' + s].y, toe.y + (M['ankle' + s].y - toe.y) * 0.35), L(M['ankle' + s], toe, 0.62).z);
    P[side + 'Toe_End'] = toe.clone();
  }
  // jerarquía
  const parent = {
    Spine: 'Hips', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Spine2', Head: 'Neck', HeadTop_End: 'Head',
  };
  for (const side of ['Left', 'Right']) {
    Object.assign(parent, {
      [side + 'Shoulder']: 'Spine2', [side + 'Arm']: side + 'Shoulder', [side + 'ForeArm']: side + 'Arm', [side + 'Hand']: side + 'ForeArm',
      [side + 'HandMiddle1']: side + 'Hand', [side + 'HandMiddle4']: side + 'HandMiddle1',
      [side + 'UpLeg']: 'Hips', [side + 'Leg']: side + 'UpLeg', [side + 'Foot']: side + 'Leg', [side + 'ToeBase']: side + 'Foot', [side + 'Toe_End']: side + 'ToeBase',
    });
  }
  // hijo principal de cada hueso para orientar su eje +Y a lo largo del hueso (como Mixamo)
  const mainChild = { Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', Head: 'HeadTop_End' };
  for (const side of ['Left', 'Right']) {
    Object.assign(mainChild, {
      [side + 'Shoulder']: side + 'Arm', [side + 'Arm']: side + 'ForeArm', [side + 'ForeArm']: side + 'Hand',
      [side + 'Hand']: side + 'HandMiddle1', [side + 'HandMiddle1']: side + 'HandMiddle4',
      [side + 'UpLeg']: side + 'Leg', [side + 'Leg']: side + 'Foot', [side + 'Foot']: side + 'ToeBase', [side + 'ToeBase']: side + 'Toe_End',
    });
  }
  const W = {};
  const bones = {}, list = [];
  const order = ['Hips', ...Object.keys(parent)];
  const boneOrient = (k) => {
    const ch = mainChild[k];
    if (!ch || !P[ch]) return W[parent[k]] ? W[parent[k]].clone() : new THREE.Quaternion();
    const yAxis = P[ch].clone().sub(P[k]);
    if (yAxis.lengthSq() < 1e-10) return W[parent[k]] ? W[parent[k]].clone() : new THREE.Quaternion();
    yAxis.normalize();
    const refZ = Math.abs(yAxis.z) > 0.9 ? new V(0, 1, 0) : new V(0, 0, 1);
    const xAxis = new V().crossVectors(yAxis, refZ).normalize();
    const zAxis = new V().crossVectors(xAxis, yAxis).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  };
  for (const k of order) { const b = new THREE.Bone(); b.name = N(k); bones[k] = b; list.push(b); W[k] = boneOrient(k); }
  for (const k of order) {
    const b = bones[k];
    if (parent[k]) {
      const pk = parent[k], pInv = W[pk].clone().invert();
      bones[pk].add(b);
      b.position.copy(P[k]).sub(P[pk]).applyQuaternion(pInv);
      b.quaternion.copy(pInv).multiply(W[k]);
    } else {
      b.position.copy(P[k]);
      b.quaternion.copy(W[k]);
    }
  }
  return { bones, list, P, parent };
}

// segmentos de cada hueso (para repartir los pesos)
function segments(S) {
  const P = S.P, seg = [];
  const add = (k, a, b, side = 0, r = 1) => seg.push({ k, i: S.list.indexOf(S.bones[k]), a, b, side, r });
  add('Hips', P.LeftUpLeg, P.RightUpLeg, 0, 1);
  add('Spine', P.Hips, P.Spine1);
  add('Spine1', P.Spine1, P.Spine2);
  add('Spine2', P.Spine2, P.Neck);
  add('Neck', P.Neck, P.Head, 0, 0.8);
  add('Head', P.Head, P.HeadTop_End, 0, 1.2);
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    add(side + 'Shoulder', P[side + 'Shoulder'], P[side + 'Arm'], s, 0.7);
    add(side + 'Arm', P[side + 'Arm'], P[side + 'ForeArm'], s);
    add(side + 'ForeArm', P[side + 'ForeArm'], P[side + 'Hand'], s);
    add(side + 'Hand', P[side + 'Hand'], P[side + 'HandMiddle1'], s);
    add(side + 'HandMiddle1', P[side + 'HandMiddle1'], P[side + 'HandMiddle4'], s);
    add(side + 'UpLeg', P[side + 'UpLeg'], P[side + 'Leg'], s);
    add(side + 'Leg', P[side + 'Leg'], P[side + 'Foot'], s);
    add(side + 'Foot', P[side + 'Foot'], P[side + 'ToeBase'], s);
    add(side + 'ToeBase', P[side + 'ToeBase'], P[side + 'Toe_End'], s);
  }
  return seg;
}

function distSeg(p, a, b) {
  const ab = new V().subVectors(b, a), t = Math.max(0, Math.min(1, new V().subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

// Ajuste manual del alcance de cada punto del cuerpo. 1 = influencia normal;
// hacerlo más pequeño reduce la zona que mueve ese hueso y más grande la amplía.
export const MARKER_RADII = RIG_MARKERS.reduce((o, mk) => (o[mk.id] = 1, o), {});
export function markerRadius(radii, id) {
  const v = Number(radii?.[id]);
  return Number.isFinite(v) && v > 0.05 && v < 20 ? v : 1;
}

// Cada hueso toma el alcance del punto del cuerpo que lo define (lado incluido).
const SEG_MARKER = {
  Hips: 'hips', Spine: 'hips', Spine1: 'chest', Spine2: 'chest', Neck: 'neck', Head: 'head',
  Shoulder: 'shoulder', Arm: 'shoulder', ForeArm: 'elbow', Hand: 'wrist', HandMiddle1: 'hand',
  UpLeg: 'knee', Leg: 'knee', Foot: 'ankle', ToeBase: 'toe',
};
const segMarkerId = (k, side) => {
  const base = SEG_MARKER[k.replace(/^(Left|Right)/, '')];
  return base && side ? base + (side > 0 ? 'L' : 'R') : base;
};

// Matriz de pesos sin suavizar: la comparten el generate y la vista previa de influencia.
function weightMatrix(positions, S, cx, H, radii) {
  const seg = segments(S), n = positions.length;
  const W = new Float32Array(n * seg.length);
  const tmp = seg.map(() => 0);
  const sideEps = H * 0.012, softEps = H * 0.008;
  const segR = seg.map((sg) => markerRadius(radii, segMarkerId(sg.k, sg.side)) * sg.r);
  const hipsY = S.P.Hips.y, shW = Math.max(H * 0.08, Math.abs(S.P.LeftArm.x - cx));
  const hipW = Math.max(H * 0.06, Math.abs(S.P.LeftUpLeg.x - cx));
  const isArm = (k) => /Arm|ForeArm|Hand/.test(k);
  const isLeg = (k) => /UpLeg|Leg|Foot|Toe/.test(k);
  for (let v = 0; v < n; v++) {
    const p = positions[v], side = Math.sign(p.x - cx), dx = Math.abs(p.x - cx);
    const inLegZone = p.y < hipsY - H * 0.02 && dx < hipW * 1.4;
    const inArmZone = p.y > hipsY - H * 0.05 && dx > shW * 1.02;
    for (let j = 0; j < seg.length; j++) {
      const sg = seg[j];
      let d = distSeg(p, sg.a, sg.b) / segR[j];
      // del otro lado del cuerpo: mucho más lejos (no se cruza)
      if (sg.side && side && sg.side !== side && dx > sideEps) d *= 6;
      // en A-pose las manos quedan cerca de los muslos: evita que el brazo tire de la pierna o viceversa
      if (inLegZone && isArm(sg.k)) d *= 4;
      if (inArmZone && (isLeg(sg.k) || sg.k === 'Hips' || /Spine/.test(sg.k))) d *= 4;
      tmp[j] = d;
    }
    let mn = Infinity; for (const d of tmp) mn = Math.min(mn, d);
    for (let j = 0; j < seg.length; j++) { const q = (tmp[j] - mn) / Math.max(softEps, mn * 0.35); W[v * seg.length + j] = Math.exp(-(q * q)); }
  }
  return { W, seg, K: seg.length };
}

// Vértices que reciben influencia del punto seleccionado (para dibujar su alcance en el editor).
export function markerCoverage(positions, S, markerId, { cx = 0, H = 1.8, radii = null, max = 30000 } = {}) {
  const { W, seg, K } = weightMatrix(positions, S, cx, H, radii);
  const target = new Set(seg.filter((sg) => segMarkerId(sg.k, sg.side) === markerId).map((sg) => sg.i));
  if (!target.size) return [];
  const out = [], step = Math.max(1, Math.ceil(positions.length / max));
  for (let v = 0; v < positions.length; v += step) {
    let own = 0, all = 0;
    const base = v * K;
    for (let j = 0; j < K; j++) { const w = W[base + j]; all += w; if (target.has(seg[j].i)) own += w; }
    if (all > 0 && own / all >= 0.18) out.push(positions[v]);
  }
  return out;
}

// pesos de la piel: cada vértice a sus huesos más cercanos (sin cruzar de lado ni pegar brazos a caderas en A-pose),
// y luego se suavizan con los vértices vecinos para que no haya cortes
export function skinWeights(positions, index, S, cx, H = 1.8, radii = null) {
  const { W, seg, K } = weightMatrix(positions, S, cx, H, radii);
  const n = positions.length;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  // suavizado con los vecinos (2 pasadas)
  if (index) {
    const nb = Array.from({ length: n }, () => new Set());
    for (let t = 0; t < index.length; t += 3) { const a = index[t], b = index[t + 1], c = index[t + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
    for (let it = 0; it < 2; it++) {
      const W2 = new Float32Array(W.length);
      for (let v = 0; v < n; v++) {
        let c = 1;
        for (let j = 0; j < K; j++) W2[v * K + j] = W[v * K + j];
        for (const u of nb[v]) { c++; for (let j = 0; j < K; j++) W2[v * K + j] += W[u * K + j]; }
        for (let j = 0; j < K; j++) W2[v * K + j] /= c;
      }
      W.set(W2);
    }
  }
  // los 4 más fuertes
  for (let v = 0; v < n; v++) {
    const ids = [...Array(K).keys()].sort((a, b) => W[v * K + b] - W[v * K + a]).slice(0, 4);
    let s = 0; for (const j of ids) s += W[v * K + j];
    for (let q = 0; q < 4; q++) { const j = ids[q]; si[v * 4 + q] = seg[j].i; sw[v * 4 + q] = s > 0 ? W[v * K + j] / s : (q === 0 ? 1 : 0); }
  }
  return { si, sw };
}

// ---------- todo junto: modelo con huesos → GLB ----------
// root: el modelo en la vista (quieto); space: el objeto cuyo espacio será el del archivo (el «inner» del modelo)
export async function autoRig(root, space, markersWorld, { onStep, facing = 1, radii = null } = {}) {
  root.updateMatrixWorld(true);
  const toSpace = space.matrixWorld.clone().invert();
  const M = {};
  for (const [k, p] of Object.entries(markersWorld)) M[k] = p.clone().applyMatrix4(toSpace);
  // si mira hacia atrás, el modelo nuevo se gira para que mire hacia delante (como espera Mixamo)
  if (facing < 0) {
    const c = M.hips.clone();
    const rot = new THREE.Matrix4().makeTranslation(c.x, 0, c.z).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(-c.x, 0, -c.z));
    toSpace.premultiply(rot);
    for (const k of Object.keys(M)) M[k] = markersWorld[k].clone().applyMatrix4(toSpace);
  }
  const S = buildSkeleton(M);
  const out = new THREE.Group();
  out.name = 'Modelo con huesos';
  out.add(S.bones.Hips);
  out.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(S.list);
  const cx = M.hips.x, H = Math.max(0.1, M.head.y - Math.min(M.toeL.y, M.toeR.y, M.ankleL.y, M.ankleR.y));
  const meshes = [];
  root.traverse((o) => { if ((o.isMesh || o.isSkinnedMesh) && o.visible && !o.userData.dynOverlay && o.geometry?.attributes?.position) meshes.push(o); });
  let done = 0;
  for (const o of meshes) {
    await onStep?.(`Pesos de la piel: ${o.name || 'malla'} (${done + 1}/${meshes.length})…`, 0.2 + 0.6 * done / meshes.length);
    const g0 = o.geometry, n = g0.attributes.position.count;
    const geo = new THREE.BufferGeometry();
    // posiciones y normales en el espacio del archivo (en la postura que se ve)
    const rel = new THREE.Matrix4().multiplyMatrices(toSpace, o.matrixWorld), nm = new THREE.Matrix3().getNormalMatrix(rel);
    const pos = new Float32Array(n * 3), nor = g0.attributes.normal ? new Float32Array(n * 3) : null, pts = [];
    const v = new V();
    for (let i = 0; i < n; i++) {
      if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(g0.attributes.position, i);
      v.applyMatrix4(rel); pos.set([v.x, v.y, v.z], i * 3); pts.push(v.clone());
      if (nor) { v.fromBufferAttribute(g0.attributes.normal, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], i * 3); }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (nor) geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    for (const k of ['uv', 'uv1', 'uv2', 'color']) if (g0.attributes[k]) geo.setAttribute(k, g0.attributes[k].clone());
    if (g0.index) geo.setIndex(g0.index.clone());
    for (const gr of g0.groups) geo.addGroup(gr.start, gr.count, gr.materialIndex);
    const { si, sw } = skinWeights(pts, g0.index ? g0.index.array : null, S, cx, H, radii);
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mat = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.name = o.name || 'Malla';
    out.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
    done++;
  }
  await onStep?.('Guardando el modelo (GLB)…', 0.85);
  // texturas sin transparencia en JPG (el archivo pesa mucho menos)
  out.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'specularMap']) {
      const t = m[k];
      if (t?.isTexture && !(k === 'map' && (m.transparent || m.alphaTest > 0))) t.userData.mimeType ??= 'image/jpeg';
    }
  });
  const exp = new GLTFExporter();
  const buffer = await exp.parseAsync(out, { binary: true, onlyVisible: true });
  return { buffer, markers: M };
}
