// Colisión exacta con la malla de un modelo (sus triángulos): se puede entrar en una torre,
// subir sus escaleras, andar por sus suelos y chocar con sus paredes y techos.
// Los triángulos se guardan en una rejilla 3D (celdas de 1 m) para buscar rápido solo los cercanos.
import * as THREE from 'three';

const CELL = 1;

// ¿Esta malla debe chocar? Solo lo que se ve: nada oculto, ni transparente del todo, ni efectos (luces, haces, partículas)
export function solidMesh(m, root) {
  if (!m.isMesh || m.isSprite || !m.geometry?.attributes?.position) return false;
  for (let p = m; p && p !== root.parent; p = p.parent) if ((p.visible === false && !p.userData.egdBatched) || p.userData.noCollide || p.userData.hiddenByModel) return false;   // en lote: no se dibuja sola pero sigue siendo sólida
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  if (!mats.some((x) => x && x.visible !== false && !(x.transparent && x.opacity < 0.05) && x.blending !== THREE.AdditiveBlending && x.colorWrite !== false)) return false;
  return true;
}

// Caja de lo que se ve del objeto (Box3.setFromObject cuenta también lo invisible: daba choques con «nada»)
export function visibleBox(obj, target = new THREE.Box3()) {
  target.makeEmpty();
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3();
  obj.traverse((m) => {
    if (!solidMesh(m, obj)) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
    target.union(b);
  });
  if (target.isEmpty()) target.setFromCenterAndSize(obj.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0.01, 0.01, 0.01));
  return target;
}

// ¿La malla es una caja alineada con los ejes del mundo? (entonces su caja de colisión es exacta y rápida)
// Una pared con hueco de puerta, un cilindro o un modelo propio no lo son: chocan con sus triángulos.
const _bm = new THREE.Vector3();
export function boxLikeMesh(m) {
  const geo = m.userData.egdLod0 || m.geometry;
  const pos = geo?.attributes?.position;
  if (!pos) return false;
  const tris = (geo.index ? geo.index.count : pos.count) / 3;
  if (tris > 12) return false;
  // girada 0/90/180/270° (cada eje del objeto apunta a un eje del mundo)
  const e = m.matrixWorld.elements;
  for (const c of [0, 4, 8]) {
    _bm.set(e[c], e[c + 1], e[c + 2]);
    const l = _bm.length();
    if (l < 1e-6) return false;
    const mx = Math.max(Math.abs(_bm.x), Math.abs(_bm.y), Math.abs(_bm.z)) / l;
    if (mx < 0.999) return false;
  }
  if (!geo.boundingBox) geo.computeBoundingBox();
  const b = geo.boundingBox, E = 1e-3;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const onX = Math.abs(x - b.min.x) < E || Math.abs(x - b.max.x) < E;
    const onY = Math.abs(y - b.min.y) < E || Math.abs(y - b.max.y) < E;
    const onZ = Math.abs(z - b.min.z) < E || Math.abs(z - b.max.z) < E;
    if (!(onX && onY && onZ)) return false;   // todos los vértices en las esquinas de la caja
  }
  return true;
}

export class MeshCollider {
  // filter(m): opcional, solo las mallas que deben entrar (las demás chocan de otra forma)
  constructor(obj, filter = null) {
    obj.updateMatrixWorld(true);
    const tris = [];
    obj.traverse((m) => {
      if (!solidMesh(m, obj) || (filter && !filter(m))) return;
      const geo = m.userData.egdLod0 || m.geometry;   // con LOD activo: siempre la malla completa
      const pos = geo.attributes.position, idx = geo.index;
      const n = idx ? idx.count : pos.count;
      const v = new THREE.Vector3();
      for (let t = 0; t + 2 < n; t += 3) {
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m.matrixWorld);
          tris.push(v.x, v.y, v.z);
        }
      }
    });
    this.t = new Float32Array(tris);
    this.count = this.t.length / 9;
    this.box = new THREE.Box3();
    this.grid = new Map();
    const T = this.t;
    for (let i = 0; i < this.count; i++) {
      const o = i * 9;
      const x0 = Math.min(T[o], T[o + 3], T[o + 6]), x1 = Math.max(T[o], T[o + 3], T[o + 6]);
      const y0 = Math.min(T[o + 1], T[o + 4], T[o + 7]), y1 = Math.max(T[o + 1], T[o + 4], T[o + 7]);
      const z0 = Math.min(T[o + 2], T[o + 5], T[o + 8]), z1 = Math.max(T[o + 2], T[o + 5], T[o + 8]);
      this.box.expandByPoint(new THREE.Vector3(x0, y0, z0)).expandByPoint(new THREE.Vector3(x1, y1, z1));
      for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++)
        for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++)
          for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
            const k = gx + ',' + gy + ',' + gz;
            let a = this.grid.get(k);
            if (!a) this.grid.set(k, (a = []));
            a.push(i);
          }
    }
    this.stamp = new Uint32Array(this.count);
    this.frame = 1;
  }

  near(minx, miny, minz, maxx, maxy, maxz, fn) {
    if (maxx < this.box.min.x || minx > this.box.max.x || maxz < this.box.min.z || minz > this.box.max.z || maxy < this.box.min.y || miny > this.box.max.y) return false;
    const f = ++this.frame;
    for (let gz = Math.floor(minz / CELL); gz <= Math.floor(maxz / CELL); gz++)
      for (let gy = Math.floor(miny / CELL); gy <= Math.floor(maxy / CELL); gy++)
        for (let gx = Math.floor(minx / CELL); gx <= Math.floor(maxx / CELL); gx++) {
          const a = this.grid.get(gx + ',' + gy + ',' + gz);
          if (!a) continue;
          for (const i of a) { if (this.stamp[i] === f) continue; this.stamp[i] = f; if (fn(i)) return true; }
        }
    return false;
  }

  // ¿toca una esfera algún triángulo?
  sphereHit(cx, cy, cz, r) {
    const T = this.t, r2 = r * r;
    return this.near(cx - r, cy - r, cz - r, cx + r, cy + r, cz + r, (i) => {
      const o = i * 9;
      return distSqPointTri(cx, cy, cz, T[o], T[o + 1], T[o + 2], T[o + 3], T[o + 4], T[o + 5], T[o + 6], T[o + 7], T[o + 8]) < r2;
    });
  }

  // punto de la superficie más cercano a (cx,cy,cz) dentro del radio r → { d, x, y, z } o null (física de objetos)
  closest(cx, cy, cz, r) {
    const T = this.t;
    let best = r * r, out = null;
    this.near(cx - r, cy - r, cz - r, cx + r, cy + r, cz + r, (i) => {
      const o = i * 9;
      const d2 = distSqPointTri(cx, cy, cz, T[o], T[o + 1], T[o + 2], T[o + 3], T[o + 4], T[o + 5], T[o + 6], T[o + 7], T[o + 8]);
      if (d2 < best) { best = d2; out = { d: Math.sqrt(d2), x: _Q[0], y: _Q[1], z: _Q[2] }; }
      return false;
    });
    return out;
  }

  // suelo más alto bajo (x, z) entre yMin e yTop (para andar por los pisos y las escaleras del modelo)
  groundBelow(x, z, yTop, yMin) {
    const T = this.t;
    let best = -Infinity;
    this.near(x - 0.01, yMin, z - 0.01, x + 0.01, yTop, z + 0.01, (i) => {
      const o = i * 9;
      const ax = T[o], ay = T[o + 1], az = T[o + 2], bx = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-10) return false;
      const w1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, w2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den, w3 = 1 - w1 - w2;
      if (w1 < -1e-4 || w2 < -1e-4 || w3 < -1e-4) return false;
      const y = ay * w1 + by * w2 + cy * w3;
      if (y <= yTop && y >= yMin && y > best) best = y;
      return false;
    });
    return best;
  }

  // ¿corta el segmento a→b algún triángulo? (proyectiles, cámara) → distancia 0..1 o -1
  segment(ax, ay, az, bx, by, bz) {
    const T = this.t;
    let best = -1;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    this.near(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz), (i) => {
      const o = i * 9;
      const t = rayTri(ax, ay, az, dx, dy, dz, T[o], T[o + 1], T[o + 2], T[o + 3], T[o + 4], T[o + 5], T[o + 6], T[o + 7], T[o + 8]);
      if (t >= 0 && t <= 1 && (best < 0 || t < best)) best = t;
      return false;
    });
    return best;
  }
}

function rayTri(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

// distancia² de un punto a un triángulo (Ericson, «Real-Time Collision Detection»)
// out ([x,y,z] o {x,y,z}) recibe el punto más cercano: lo usan también las zonas dinámicas.
const _Q = [0, 0, 0];
export function closestPointTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out = _Q) {
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let qx, qy, qz;
  if (d1 <= 0 && d2 <= 0) { qx = ax; qy = ay; qz = az; }
  else {
    const bpx = px - bx, bpy = py - by, bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { qx = bx; qy = by; qz = bz; }
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); qx = ax + abx * v; qy = ay + aby * v; qz = az + abz * v; }
      else {
        const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
        const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { qx = cx; qy = cy; qz = cz; }
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = ax + acx * w; qy = ay + acy * w; qz = az + acz * w; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); qx = bx + (cx - bx) * w; qy = by + (cy - by) * w; qz = bz + (cz - bz) * w; }
            else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; qx = ax + abx * v + acx * w; qy = ay + aby * v + acy * w; qz = az + abz * v + acz * w; }
          }
        }
      }
    }
  }
  if (Array.isArray(out)) { out[0] = qx; out[1] = qy; out[2] = qz; }
  else { out.x = qx; out.y = qy; out.z = qz; }
  const ex = px - qx, ey = py - qy, ez = pz - qz;
  return ex * ex + ey * ey + ez * ez;
}

export const distSqPointTri = (px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) =>
  closestPointTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz);
