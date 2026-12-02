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

// centro de la sección del cuerpo que corta un plano perpendicular a «d» en «p»
// (para dejar codos, muñecas, rodillas y tobillos en el medio del brazo o la pierna)
function sectionCenter(pts, p, d, R, eps, filter = null) {
  let n = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const R2 = R * R;
  for (const q of pts) {
    if (filter && !filter(q)) continue;
    const rx = q.x - p.x, ry = q.y - p.y, rz = q.z - p.z;
    const t = rx * d.x + ry * d.y + rz * d.z;
    if (t > eps || t < -eps) continue;
    const px = rx - d.x * t, py = ry - d.y * t, pz = rz - d.z * t;
    if (px * px + py * py + pz * pz > R2) continue;
    n++;
    if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    if (q.z < z0) z0 = q.z; if (q.z > z1) z1 = q.z;
  }
  if (n < 4) return p.clone();
  const c = new V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  // solo se corrige dentro del plano (el punto no se desliza a lo largo del brazo o la pierna)
  const off = c.sub(p);
  off.addScaledVector(d, -off.dot(d));
  return p.clone().add(off);
}

// colocación automática según las proporciones del cuerpo y la forma del modelo
// facing: +1 mira a +Z (la izquierda del personaje queda en +X), -1 mira a -Z (al revés)
export function guessMarkers(root, facing = 1) {
  const pts = worldVertices(root);
  const box = new THREE.Box3().setFromPoints(pts);
  const H = Math.max(0.01, box.max.y - box.min.y), y0 = box.min.y, cx = (box.min.x + box.max.x) / 2;
  let cz = (box.min.z + box.max.z) / 2;
  const at = (k) => y0 + H * k;
  const F = facing;
  // ancho del torso a la altura del pecho
  let chestW = 0;
  for (const p of pts) if (Math.abs(p.y - at(0.72)) < H * 0.03 && Math.abs(p.x - cx) < H * 0.2) chestW = Math.max(chestW, Math.abs(p.x - cx));
  chestW = chestW || H * 0.11;
  // entrepierna: bajando por el centro, donde deja de haber cuerpo (las piernas se separan)
  let crotch = null;
  const strip = H * 0.02, slab = H * 0.007;
  for (let k = 0.6; k > 0.3; k -= 0.01) {
    const yy = at(k);
    let c = 0;
    for (const p of pts) if (Math.abs(p.y - yy) < slab && Math.abs(p.x - cx) < strip) { c++; if (c > 2) break; }
    if (c <= 2) { crotch = yy + H * 0.01; break; }
  }
  const hipsY = crotch != null ? Math.min(at(0.6), Math.max(at(0.45), crotch + H * 0.045)) : at(0.53);
  // la punta de cada mano: lo más alejado del centro por encima de la cintura
  const tip = (s) => { let b = null; for (const p of pts) if (p.y > at(0.45) && (p.x - cx) * s > 0 && (!b || (p.x - cx) * s > (b.x - cx) * s)) b = p; return b ? b.clone() : new V(cx + s * H * 0.45, at(0.8), cz); };
  // la punta de cada pie: lo más adelantado cerca del suelo
  const toe = (s) => { let b = null; for (const p of pts) if (p.y < at(0.06) && (p.x - cx) * s > 0 && (!b || p.z * F > b.z * F)) b = p; return b ? b.clone() : new V(cx + s * H * 0.08, y0, cz + F * H * 0.08); };
  // centro de la pierna a una altura (solo vértices de ese lado y cerca de la cadera: sin las manos)
  const legAt = (s, yy, fb) => {
    let n = 0, xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity;
    for (const p of pts) {
      const dx = (p.x - cx) * s;
      if (Math.abs(p.y - yy) > H * 0.01 || dx < H * 0.004 || dx > Math.max(chestW * 1.3, H * 0.16)) continue;
      n++; xa = Math.min(xa, p.x); xb = Math.max(xb, p.x); za = Math.min(za, p.z); zb = Math.max(zb, p.z);
    }
    return n >= 4 ? new V((xa + xb) / 2, yy, (za + zb) / 2) : fb;
  };
  // profundidad del torso (la caja puede estar desplazada por un arma o una mochila)
  const bz = depthAt(pts, cx, at(0.72), (box.min.z + box.max.z) / 2, H * 0.03, H);
  const M = {};
  M.head = new V(cx, box.max.y, bz);
  cz = bz;
  M.neck = new V(cx, at(0.87), cz);
  M.chest = new V(cx, at(0.72), cz);
  M.hips = new V(cx, hipsY, cz);
  const limbR = H * 0.09, limbEps = H * 0.012;
  for (const [s0, L] of [[1, 'L'], [-1, 'R']]) {
    const s = s0 * F;
    // brazo: hombro → codo → muñeca → punta, con las proporciones humanas
    const t = tip(s), sh = new V(cx + s * chestW * 0.85, at(0.815), cz);
    const d = t.clone().sub(sh).normalize();
    const side = (q) => (q.x - cx) * s > chestW * 0.6;   // nada del torso
    const wrist = sectionCenter(pts, sh.clone().lerp(t, 0.77), d, limbR * 0.8, limbEps, side);
    const elbow = sectionCenter(pts, sh.clone().lerp(wrist, 0.56), d, limbR, limbEps, side);
    M['shoulder' + L] = sh;
    M['hand' + L] = t;
    M['wrist' + L] = wrist;
    M['elbow' + L] = elbow;
    // pierna: tobillo sobre el centro de la espinilla, rodilla en el centro del muslo/espinilla
    const tp = toe(s);
    const ankY = at(0.05);
    const shin = legAt(s, at(0.1), new V(cx + s * chestW * 0.45, at(0.1), cz));
    const ankle = new V(shin.x, ankY, shin.z);
    const upY = hipsY - H * 0.04;
    const kneeY = ankY + (upY - ankY) * 0.47;
    const knee = legAt(s, kneeY, new V(cx + (tp.x - cx) * 0.85, kneeY, cz));
    M['toe' + L] = tp;
    M['ankle' + L] = ankle;
    M['knee' + L] = knee;
  }
  return M;
}

// Profundidad del cuerpo en (x, y): los vértices cercanos se agrupan por capas a lo largo de Z y se toma
// el grupo que contiene el punto (o el más cercano). Así un bate, una mochila o el pelo no lo sacan del cuerpo.
function depthAt(pts, x, y, z, r, H) {
  let zs = [];
  for (let k = 0; k < 3 && zs.length < 4; k++, r *= 2) {
    zs = [];
    for (const q of pts) if (Math.abs(q.x - x) < r && Math.abs(q.y - y) < r) zs.push(q.z);
  }
  if (zs.length < 2) return z;
  zs.sort((a, b) => a - b);
  // la piel solo tiene vértices por fuera: delante y detrás del cuerpo hay un hueco que no debe partirlo,
  // pero un objeto separado (un arma, una bolsa) sí queda en otro grupo
  const gap = H * 0.15, groups = [];
  let g0 = zs[0], prev = zs[0], n = 1;
  for (let i = 1; i < zs.length; i++) {
    if (zs[i] - prev > gap) { groups.push({ a: g0, b: prev, n }); g0 = zs[i]; n = 0; }
    prev = zs[i]; n++;
  }
  groups.push({ a: g0, b: prev, n });
  // con muy pocos vértices un grupo no cuenta (un adorno suelto)
  const big = groups.filter((g) => g.n >= Math.max(2, zs.length * 0.08));
  const list = big.length ? big : groups;
  let best = null, bd = Infinity;
  for (const g of list) {
    const d = z < g.a ? g.a - z : z > g.b ? z - g.b : 0;
    if (d < bd - 1e-6 || (Math.abs(d - bd) < 1e-6 && g.n > best.n)) { bd = d; best = g; }
  }
  return (best.a + best.b) / 2;
}

// profundidad: cada punto en el medio del cuerpo (entre por delante y por detrás)
export function centerDepth(root, M, pts = null) {
  pts = pts || worldVertices(root);
  if (!pts.length) return M;
  const box = new THREE.Box3().setFromPoints(pts);
  const H = Math.max(0.1, box.max.y - box.min.y);
  for (const [k, p] of Object.entries(M)) {
    if (/^toe/.test(k)) continue;
    // la cabeza se mide un poco por debajo de la coronilla (si no, solo hay pelo)
    const yy = k === 'head' ? p.y - H * 0.05 : p.y;
    p.z = depthAt(pts, p.x, yy, p.z, H * 0.022, H);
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

// segmentos de cada hueso (para repartir los pesos).
// tight: huesos de la punta (manos y pies) que no deben coger lo que hay antes de su articulación
function segments(S) {
  const P = S.P, seg = [];
  const add = (k, a, b, side = 0, r = 1, tight = false) => seg.push({ k, i: S.list.indexOf(S.bones[k]), a, b, side, r, tight });
  add('Hips', P.LeftUpLeg, P.RightUpLeg, 0, 1);
  add('Spine', P.Hips, P.Spine1);
  add('Spine1', P.Spine1, P.Spine2);
  add('Spine2', P.Spine2, P.Neck);
  add('Neck', P.Neck, P.Head, 0, 0.8);
  add('Head', P.Head, P.HeadTop_End, 0, 1.2, true);
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    add(side + 'Shoulder', P[side + 'Shoulder'], P[side + 'Arm'], s, 0.7);
    add(side + 'Arm', P[side + 'Arm'], P[side + 'ForeArm'], s);
    add(side + 'ForeArm', P[side + 'ForeArm'], P[side + 'Hand'], s);
    add(side + 'Hand', P[side + 'Hand'], P[side + 'HandMiddle1'], s, 0.75, true);
    add(side + 'HandMiddle1', P[side + 'HandMiddle1'], P[side + 'HandMiddle4'], s, 0.75, true);
    add(side + 'UpLeg', P[side + 'UpLeg'], P[side + 'Leg'], s);
    add(side + 'Leg', P[side + 'Leg'], P[side + 'Foot'], s);
    add(side + 'Foot', P[side + 'Foot'], P[side + 'ToeBase'], s, 0.75, true);
    add(side + 'ToeBase', P[side + 'ToeBase'], P[side + 'Toe_End'], s, 0.75, true);
  }
  return seg;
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
  const seg = segments(S), n = positions.length, K = seg.length;
  const W = new Float32Array(n * K);
  const tmp = new Float32Array(K);
  const sideEps = H * 0.012, softEps = H * 0.008;
  // datos de cada segmento en números sueltos (rápido: se recalcula en vivo al mover los puntos)
  const ax = new Float32Array(K), ay = new Float32Array(K), az = new Float32Array(K);
  const ux = new Float32Array(K), uy = new Float32Array(K), uz = new Float32Array(K), l2 = new Float32Array(K), len = new Float32Array(K);
  const invR = new Float32Array(K), sSide = new Int8Array(K), arm = new Uint8Array(K), leg = new Uint8Array(K), body = new Uint8Array(K), tight = new Uint8Array(K);
  for (let j = 0; j < K; j++) {
    const sg = seg[j];
    ax[j] = sg.a.x; ay[j] = sg.a.y; az[j] = sg.a.z;
    ux[j] = sg.b.x - sg.a.x; uy[j] = sg.b.y - sg.a.y; uz[j] = sg.b.z - sg.a.z;
    l2[j] = Math.max(1e-9, ux[j] * ux[j] + uy[j] * uy[j] + uz[j] * uz[j]); len[j] = Math.sqrt(l2[j]);
    invR[j] = 1 / Math.max(0.05, markerRadius(radii, segMarkerId(sg.k, sg.side)) * sg.r);
    // el lado real en la vista (vale también si el modelo mira hacia atrás)
    sSide[j] = sg.side ? (Math.sign((sg.a.x + sg.b.x) / 2 - cx) || sg.side) : 0;
    arm[j] = /Arm|ForeArm|Hand/.test(sg.k) ? 1 : 0;
    leg[j] = /UpLeg|Leg|Foot|Toe/.test(sg.k) ? 1 : 0;
    body[j] = sg.k === 'Hips' || /Spine/.test(sg.k) ? 1 : 0;
    tight[j] = sg.tight ? 1 : 0;
  }
  const hipsY = S.P.Hips.y, shW = Math.max(H * 0.08, Math.abs(S.P.LeftArm.x - cx));
  const hipW = Math.max(H * 0.06, Math.abs(S.P.LeftUpLeg.x - cx));
  for (let v = 0; v < n; v++) {
    const p = positions[v], px = p.x, py = p.y, pz = p.z, side = Math.sign(px - cx), dx = Math.abs(px - cx);
    const inLegZone = py < hipsY - H * 0.02 && dx < hipW * 1.4;
    const inArmZone = py > hipsY - H * 0.05 && dx > shW * 1.02;
    let mn = Infinity, mnTight = 0;
    for (let j = 0; j < K; j++) {
      const rx = px - ax[j], ry = py - ay[j], rz = pz - az[j];
      const tr = (rx * ux[j] + ry * uy[j] + rz * uz[j]) / l2[j];
      const t = tr < 0 ? 0 : tr > 1 ? 1 : tr;
      const qx = rx - ux[j] * t, qy = ry - uy[j] * t, qz = rz - uz[j] * t;
      let d = Math.sqrt(qx * qx + qy * qy + qz * qz);
      // manos, pies y cabeza: lo que queda por detrás de su articulación es del hueso anterior
      if (tight[j] && tr < 0) d += -tr * len[j] * 2.5;
      d *= invR[j];
      // del otro lado del cuerpo: mucho más lejos (no se cruza)
      if (sSide[j] && side && sSide[j] !== side && dx > sideEps) d *= 6;
      // en A-pose las manos quedan cerca de los muslos: evita que el brazo tire de la pierna o viceversa
      if (inLegZone && arm[j]) d *= 4;
      if (inArmZone && (leg[j] || body[j])) d *= 4;
      tmp[j] = d;
      if (d < mn) { mn = d; mnTight = tight[j]; }
    }
    // mezcla más estrecha en muñecas y tobillos (si no, la mano «se come» el antebrazo)
    const soft = Math.max(softEps, mn * (mnTight ? 0.2 : 0.35));
    const base = v * K;
    for (let j = 0; j < K; j++) { const q = (tmp[j] - mn) / soft; W[base + j] = q > 4 ? 0 : Math.exp(-(q * q)); }
  }
  return { W, seg, K };
}

// Vértices que reciben influencia del punto seleccionado (para dibujar su alcance en el editor).
export function markerCoverage(positions, S, markerId, { cx = 0, H = 1.8, radii = null, max = 30000 } = {}) {
  const step = Math.max(1, Math.ceil(positions.length / max));
  const sub = step > 1 ? positions.filter((_, i) => i % step === 0) : positions;
  const { W, seg, K } = weightMatrix(sub, S, cx, H, radii);
  const target = new Set(seg.filter((sg) => segMarkerId(sg.k, sg.side) === markerId).map((sg) => sg.i));
  if (!target.size) return [];
  const out = [];
  for (let v = 0; v < sub.length; v++) {
    let own = 0, all = 0;
    const base = v * K;
    for (let j = 0; j < K; j++) { const w = W[base + j]; all += w; if (target.has(seg[j].i)) own += w; }
    if (all > 0 && own / all >= 0.18) out.push(sub[v]);
  }
  return out;
}

// Zonas de todos los huesos a la vez (vista en vivo): color mezclado de cada vértice según sus huesos.
// Con un punto elegido, sus huesos se ven con su color y el resto en gris.
const ZONE_HUES = {
  Hips: 0.08, Spine: 0.12, Spine1: 0.16, Spine2: 0.2, Neck: 0.5, Head: 0.55,
  Shoulder: 0.95, Arm: 0.0, ForeArm: 0.3, Hand: 0.62, HandMiddle1: 0.78,
  UpLeg: 0.85, Leg: 0.4, Foot: 0.7, ToeBase: 0.9,
};
export function boneZones(positions, S, { cx = 0, H = 1.8, radii = null, max = 14000, markerId = null } = {}) {
  const step = Math.max(1, Math.ceil(positions.length / max));
  const sub = step > 1 ? positions.filter((_, i) => i % step === 0) : positions;
  const { W, seg, K } = weightMatrix(sub, S, cx, H, radii);
  const cols = seg.map((sg) => {
    const base = sg.k.replace(/^(Left|Right)/, '');
    const c = new THREE.Color().setHSL(ZONE_HUES[base] ?? 0.5, 0.85, sg.side < 0 ? 0.62 : sg.side > 0 ? 0.5 : 0.56);
    return [c.r, c.g, c.b];
  });
  const target = markerId ? seg.map((sg) => segMarkerId(sg.k, sg.side) === markerId) : null;
  const pos = new Float32Array(sub.length * 3), col = new Float32Array(sub.length * 3);
  let count = 0;
  for (let v = 0; v < sub.length; v++) {
    let r = 0, g = 0, b = 0, all = 0, own = 0;
    const base = v * K;
    for (let j = 0; j < K; j++) {
      const w = W[base + j];
      if (!w) continue;
      all += w;
      if (!target || target[j]) { r += cols[j][0] * w; g += cols[j][1] * w; b += cols[j][2] * w; own += w; }
    }
    if (!all) continue;
    const k = own / all;
    pos[v * 3] = sub[v].x; pos[v * 3 + 1] = sub[v].y; pos[v * 3 + 2] = sub[v].z;
    if (target) {
      // gris para lo que no mueve, color del hueso con la fuerza con la que lo mueve
      const grey = 0.22 * (1 - k);
      col[v * 3] = grey + (own ? r / own : 0) * k; col[v * 3 + 1] = grey + (own ? g / own : 0) * k; col[v * 3 + 2] = grey + (own ? b / own : 0) * k;
      if (k >= 0.18) count++;
    } else { col[v * 3] = r / all; col[v * 3 + 1] = g / all; col[v * 3 + 2] = b / all; }
  }
  return { pos, col, count: target ? count * step : sub.length * step };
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
  // los 4 más fuertes (los muy débiles se quitan: evitan que un hueso lejano tire de la piel)
  const order = [...Array(K).keys()];
  for (let v = 0; v < n; v++) {
    const ids = order.slice().sort((a, b) => W[v * K + b] - W[v * K + a]).slice(0, 4);
    const top = W[v * K + ids[0]];
    let s = 0; for (const j of ids) if (W[v * K + j] >= top * 0.04) s += W[v * K + j];
    for (let q = 0; q < 4; q++) {
      const j = ids[q], w = W[v * K + j] >= top * 0.04 ? W[v * K + j] : 0;
      si[v * 4 + q] = seg[j].i; sw[v * 4 + q] = s > 0 ? w / s : (q === 0 ? 1 : 0);
    }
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
