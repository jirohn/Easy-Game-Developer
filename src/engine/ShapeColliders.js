// Colisión de los shapes dinámicos contra los triángulos reales de cualquier malla.
// Cada malla cercana se guarda en su espacio local con una rejilla: consultar un punto
// solo mira las celdas de alrededor. Las mallas con esqueleto se recalculan al moverse.
import * as THREE from 'three';
import { solidMesh, closestPointTri } from './MeshCollider.js';

const V = THREE.Vector3;
const _v = new V(), _p = new V(), _h = new V(), _q = [0, 0, 0];
const CELL = 0.1;    // celdas ajustadas al radio de contacto (0.06 m): pocas celdas por barrido
// Clave numérica de celda (gx,gy,gz en ±2048). Evita crear un string por celda en cada consulta.
const cellKey = (x, y, z) => (x * 65536 + y) * 65536 + z;
const CACHE = new WeakMap();    // malla → Map(clave de filtro, colisionador)
const SKIN = new WeakMap();     // malla → vértices con huesos del último frame
const BASE = new WeakMap();     // malla → Map(frame, triángulos/rejilla sin filtrar)

// Un Uint8Array de fuerzas también vale como filtro (compatibilidad con el código anterior).
function asFilter(f) {
  if (!f) return null;
  if (f instanceof Uint8Array || Array.isArray(f)) {
    const w = f;
    return (a, b, c) => !(w[a] > 32 || w[b] > 32 || w[c] > 32);
  }
  return f;
}

// Colisionador compartido: un mismo filtro de una malla solo se calcula una vez.
export function filteredCollider(mesh, key, filter = null) {
  let byKey = CACHE.get(mesh);
  if (!byKey) CACHE.set(mesh, (byKey = new Map()));
  let col = byKey.get(key);
  if (!col) { col = new ShapeCollider(mesh, filter); byKey.set(key, col); }
  else col.setFilter(filter);
  return col;
}

// Mundo: sin filtro, compartido por todos los modelos dinámicos.
export function sharedCollider(mesh, skip = null) {
  return filteredCollider(mesh, skip ? 'skip' : 'world', skip);
}

// Vértices ya skinneados, compartidos por todos los filtros de la misma malla/frame.
function skinnedPositions(mesh, frame) {
  const count = mesh.geometry.attributes.position.count;
  const prev = SKIN.get(mesh);
  if (prev && prev.frame === frame && prev.data.length === count * 3) return prev.data;
  const data = prev && prev.data.length === count * 3 ? prev.data : new Float32Array(count * 3);
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i < count; i++) {
    _v.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, _v);
    data[i * 3] = _v.x; data[i * 3 + 1] = _v.y; data[i * 3 + 2] = _v.z;
  }
  SKIN.set(mesh, { frame, data });
  return data;
}

// Geometría local sin filtrar + rejilla. Un único objeto por malla (estática) o frame.
function buildBase(mesh, frame, skinned) {
  let byKey = BASE.get(mesh);
  if (!byKey) BASE.set(mesh, (byKey = new Map()));
  const key = skinned ? frame : 'static';
  let base = byKey.get(key);
  if (base) return base;
  for (const k of byKey.keys()) if (k !== key && k !== 'static') byKey.delete(k);
  const geo = mesh.geometry, pos = geo?.attributes?.position;
  if (!pos) {
    base = { t: new Float32Array(0), count: 0, triIndex: new Uint32Array(0), grid: new Map(), box: new THREE.Box3(), cell: CELL };
    byKey.set(key, base);
    return base;
  }
  mesh.updateWorldMatrix(true, false);
  const idx = geo.index, n = idx ? idx.count : pos.count;
  const maxTri = Math.floor(n / 3);
  const a = new Float32Array(maxTri * 9);
  const ids = new Uint32Array(maxTri * 3);
  const data = skinned ? skinnedPositions(mesh, frame) : null;
  let c = 0, k = 0;
  for (let t = 0; t + 2 < n; t += 3) {
    const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
    let ok = true;
    for (let k = 0; k < 3; k++) {
      const i = k === 0 ? i0 : k === 1 ? i1 : i2;
      const x = data ? data[i * 3] : pos.getX(i);
      const y = data ? data[i * 3 + 1] : pos.getY(i);
      const z = data ? data[i * 3 + 2] : pos.getZ(i);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { ok = false; break; }
      a[c++] = x; a[c++] = y; a[c++] = z;
    }
    if (!ok) { c -= 9; continue; }
    ids[k++] = i0; ids[k++] = i1; ids[k++] = i2;
  }
  base = {
    t: a.subarray(0, c), count: k / 3, triIndex: ids.subarray(0, k),
    grid: new Map(), box: new THREE.Box3(), cell: CELL
  };
  regridBase(base);
  byKey.set(key, base);
  return base;
}

function regridBase(base) {
  const T = base.t, N = base.count, box = base.box;
  box.makeEmpty();
  if (!N) return;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < T.length; i += 3) {
    const x = T[i], y = T[i + 1], z = T[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  box.min.set(x0, y0, z0); box.max.set(x1, y1, z1);
  // terrenos y mallas gigantes: celdas más grandes para no crear millones de entradas
  base.cell = Math.max(CELL, Math.max(x1 - x0, y1 - y0, z1 - z0) / 128);
  const cell = base.cell;
  for (let i = 0; i < N; i++) {
    const o = i * 9;
    const ax = Math.min(T[o], T[o + 3], T[o + 6]), bx = Math.max(T[o], T[o + 3], T[o + 6]);
    const ay = Math.min(T[o + 1], T[o + 4], T[o + 7]), by = Math.max(T[o + 1], T[o + 4], T[o + 7]);
    const az = Math.min(T[o + 2], T[o + 5], T[o + 8]), bz = Math.max(T[o + 2], T[o + 5], T[o + 8]);
    for (let gz = Math.floor(az / cell); gz <= Math.floor(bz / cell); gz++)
      for (let gy = Math.floor(ay / cell); gy <= Math.floor(by / cell); gy++)
        for (let gx = Math.floor(ax / cell); gx <= Math.floor(bx / cell); gx++) {
          const k = cellKey(gx, gy, gz);
          let bucket = base.grid.get(k);
          if (!bucket) base.grid.set(k, (bucket = []));
          bucket.push(i);
        }
  }
}

export class ShapeCollider {
  constructor(mesh, filter = null) {
    this.mesh = mesh;
    this.filter = asFilter(filter);           // (i0,i1,i2) → ¿choca este triángulo?
    const g = mesh.geometry;
    this.skinned = !!(mesh.isSkinnedMesh && g?.attributes?.skinIndex && g?.attributes?.skinWeight && mesh.skeleton?.bones?.length);
    this.t = new Float32Array(0);             // triángulos en coordenadas locales de la malla
    this.count = 0;
    this.grid = new Map();
    this.box = new THREE.Box3();
    this.cell = CELL;
    this.stamp = new Uint32Array(0);
    this.frame = 1;
    this.scale = 1;
    this._lastFrame = -1;
    this.invMatrix = new THREE.Matrix4();
    this.invFrame = -1;
    this.worldCenter = new THREE.Vector3();
    this.worldRadius = 0;
    this.worldBox = new THREE.Box3();
    this.rebuild();
  }

  setFilter(filter) {
    filter = asFilter(filter);
    if (filter === this.filter) return;
    this.filter = filter;
    this.rebuild(this._lastFrame);
  }

  // alias usado por el código antiguo
  setSkip(skip) { this.setFilter(skip); }

  // Vértices ya skinneados: se comparten entre todos los filtros de la misma malla/frame.
  skinnedPositions(mesh, frame) { return skinnedPositions(mesh, frame); }

  // Antes cada filtro reconstruía todos sus triángulos y su rejilla: con decenas de
  // objetivos eso era cientos de reconstrucciones por segundo. Ahora la geometría
  // sin filtrar se calcula una vez por malla/frame y los filtros se aplican al consultar.
  rebuild(frame = this._lastFrame) {
    const base = buildBase(this.mesh, this.skinned ? frame : undefined, this.skinned);
    this.t = base.t;
    this.count = base.count;
    this.triIndex = base.triIndex;
    this.grid = base.grid;
    this.box = base.box;
    this.cell = base.cell;
    this.stamp = new Uint32Array(base.count);
    this.frame = 1;
  }

  // Llamado antes de consultar: en mallas animadas se recalculan los triángulos.
  refresh(frame) {
    // un mismo frame puede tener muchos shapes: la malla/filtro se actualiza una sola vez
    if (frame !== undefined && this._lastFrame === frame) return;
    this._lastFrame = frame === undefined ? this._lastFrame + 1 : frame;
    const m = this.mesh;
    m.updateWorldMatrix(true, false);
    const e = m.matrixWorld.elements;
    const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
    this.axisLen = [sx, sy, sz];
    this.scale = Math.max(1e-6, Math.min(sx, sy, sz));
    // Invertir matrixWorld por cada vértice costaba más que la búsqueda de triángulos.
    this.invMatrix.copy(m.matrixWorld).invert();
    this.invFrame = this._lastFrame;
    if (this.skinned) this.rebuild(this._lastFrame);
    // Esfera envolvente en el mundo: descarta colisionadores lejanos antes de
    // transformar el punto, recorrer la rejilla o invertir matrices.
    if (this.count) {
      this.box.getCenter(this.worldCenter).applyMatrix4(m.matrixWorld);
      const hx = (this.box.max.x - this.box.min.x) * sx * 0.5;
      const hy = (this.box.max.y - this.box.min.y) * sy * 0.5;
      const hz = (this.box.max.z - this.box.min.z) * sz * 0.5;
      this.worldRadius = Math.hypot(hx, hy, hz);
      const b = this.box, wb = this.worldBox;
      wb.makeEmpty();
      for (let i = 0; i < 8; i++) {
        _v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld);
        wb.expandByPoint(_v);
      }
    } else { this.worldRadius = 0; this.worldBox.makeEmpty(); }
  }

  near(px, py, pz, r, fn) {
    const b = this.box;
    if (px + r < b.min.x || px - r > b.max.x || py + r < b.min.y || py - r > b.max.y || pz + r < b.min.z || pz - r > b.max.z) return false;
    const cell = this.cell, f = ++this.frame, st = this.stamp, filter = this.filter, ids = this.triIndex;
    for (let gz = Math.floor((pz - r) / cell); gz <= Math.floor((pz + r) / cell); gz++)
      for (let gy = Math.floor((py - r) / cell); gy <= Math.floor((py + r) / cell); gy++)
        for (let gx = Math.floor((px - r) / cell); gx <= Math.floor((px + r) / cell); gx++) {
          const bucket = this.grid.get(cellKey(gx, gy, gz));
          if (!bucket) continue;
          for (const i of bucket) {
            if (st[i] === f) continue; st[i] = f;
            const o = i * 3;
            if (filter && !filter(ids[o], ids[o + 1], ids[o + 2])) continue;
            if (fn(i)) return true;
          }
        }
    return false;
  }

  // Punto de la superficie más cercano. Devuelve la normal hacia FUERA y marca
  // out.inside cuando el punto está detrás de esa cara (dentro del shape).
  // deep=true amplía la búsqueda a todo el volumen: si la ropa ya entró más de `r`,
  // hay que seguir encontrando la salida en vez de dejarla atravesar el objeto.
  // hint = normal del contacto anterior: mantiene el mismo lado de la tela cuando
  // un shape largo pasa de un lado a otro, en vez de saltar a la cara más cercana.
  closest(x, y, z, r, out = {}, deep = false, hint = null) {
    if (!this.count) return null;
    if (this.worldRadius > 0) {
      const dx = x - this.worldCenter.x, dy = y - this.worldCenter.y, dz = z - this.worldCenter.z;
      const rr = this.worldRadius + r;
      if (dx * dx + dy * dy + dz * dz > rr * rr) return null;
    }
    if (this.invFrame !== this._lastFrame) {
      this.invMatrix.copy(this.mesh.matrixWorld).invert();
      this.invFrame = this._lastFrame;
    }
    _p.set(x, y, z).applyMatrix4(this.invMatrix);
    if (hint) _h.set(hint.x, hint.y, hint.z).transformDirection(this.invMatrix);
    const T = this.t, lr = r / this.scale;
    const b = this.box;
    const insideBox = _p.x >= b.min.x && _p.x <= b.max.x && _p.y >= b.min.y && _p.y <= b.max.y && _p.z >= b.min.z && _p.z <= b.max.z;
    let best = Infinity, bi = -1;
    // Antes, `deep` ponía sr = diagonal de la caja: en un cuerpo con miles de
    // triángulos eso recorría toda la rejilla por vértice y congelaba el juego.
    // Ahora se mira primero la vecindad y solo se amplía unas celdas.
    const scan = (sr) => {
      best = Infinity; bi = -1;
      this.near(_p.x, _p.y, _p.z, sr, (i) => {
        const o = i * 9;
        const d2 = closestPointTri(_p.x, _p.y, _p.z, T[o], T[o + 1], T[o + 2], T[o + 3], T[o + 4], T[o + 5], T[o + 6], T[o + 7], T[o + 8], _q);
        const ax = T[o], ay = T[o + 1], az = T[o + 2];
        const ux = T[o + 3] - ax, uy = T[o + 4] - ay, uz = T[o + 5] - az;
        const vx = T[o + 6] - ax, vy = T[o + 7] - ay, vz = T[o + 8] - az;
        let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
        const fl = Math.hypot(fx, fy, fz);
        if (fl < 1e-9) { fx = 0; fy = 1; fz = 0; } else { fx /= fl; fy /= fl; fz /= fl; }
        const facing = fx * (_p.x - _q[0]) + fy * (_p.y - _q[1]) + fz * (_p.z - _q[2]);
        let score = d2;
        if (hint) {
          const align = fx * _h.x + fy * _h.y + fz * _h.z;
          const opposed = align < -0.1;
          if (facing < 0) score = (-facing) + (opposed ? 2 * sr : 0);
          else score = d2 * (opposed ? 1.5 : 1);
        }
        if (score < best) { best = score; bi = i; }
        return false;
      });
    };
    scan(lr);
    if (bi < 0) {
      if (!deep || !insideBox) return null;
      // Último recurso: si el vértice está bien dentro, salir hasta la cara de la
      // caja que lo contiene. La caja envuelve todos los triángulos, así que es
      // imposible quedarse dentro; cuesta seis comparaciones en vez de miles.
      const L = this.axisLen || [1, 1, 1];
      const cand = [
        [-1, 0, 0, (_p.x - b.min.x) * L[0]], [1, 0, 0, (b.max.x - _p.x) * L[0]],
        [0, -1, 0, (_p.y - b.min.y) * L[1]], [0, 1, 0, (b.max.y - _p.y) * L[1]],
        [0, 0, -1, (_p.z - b.min.z) * L[2]], [0, 0, 1, (b.max.z - _p.z) * L[2]]
      ];
      let e = cand[0];
      for (let i = 1; i < cand.length; i++) if (cand[i][3] < e[3]) e = cand[i];
      _v.set(e[0], e[1], e[2]).transformDirection(this.mesh.matrixWorld).normalize();
      out.nx = _v.x; out.ny = _v.y; out.nz = _v.z;
      out.d = e[3] + r; out.inside = true; out.tri = -1;
      out.x = x + _v.x * out.d; out.y = y + _v.y * out.d; out.z = z + _v.z * out.d;
      out.mesh = this.mesh;
      return out;
    }
    const o = bi * 9;
    closestPointTri(_p.x, _p.y, _p.z, T[o], T[o + 1], T[o + 2], T[o + 3], T[o + 4], T[o + 5], T[o + 6], T[o + 7], T[o + 8], _q);
    _v.set(_q[0], _q[1], _q[2]).applyMatrix4(this.mesh.matrixWorld);
    out.x = _v.x; out.y = _v.y; out.z = _v.z; out.mesh = this.mesh; out.tri = bi;
    const nx = x - _v.x, ny = y - _v.y, nz = z - _v.z;
    const d = Math.hypot(nx, ny, nz);
    // normal geométrica de la cara: en una malla cerrada apunta hacia fuera
    const ax = T[o], ay = T[o + 1], az = T[o + 2];
    const ux = T[o + 3] - ax, uy = T[o + 4] - ay, uz = T[o + 5] - az;
    const vx = T[o + 6] - ax, vy = T[o + 7] - ay, vz = T[o + 8] - az;
    _v.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx).transformDirection(this.mesh.matrixWorld);
    if (_v.lengthSq() < 1e-12) _v.set(0, 1, 0);
    _v.normalize();
    const fx = _v.x, fy = _v.y, fz = _v.z;
    const facing = fx * nx + fy * ny + fz * nz;
    if (facing < 0) {
      // El punto está detrás de la cara (dentro): salir por la normal de la cara,
      // nunca por nx/ny/nz, que en ese caso apunta hacia el interior.
      out.nx = fx; out.ny = fy; out.nz = fz;
      out.d = -facing;          // distancia firme hasta el plano de la cara
      out.inside = true;
    } else {
      if (d > 1e-8) { out.nx = nx / d; out.ny = ny / d; out.nz = nz / d; }
      else { out.nx = fx; out.ny = fy; out.nz = fz; }
      out.d = d;
      out.inside = false;
    }
    return out;
  }
}

// ¿Se puede usar esta malla como obstáculo? Se excluyen efectos, overlay de pintura y mallas enormes
// sin rejilla útil (el terreno se resuelve con groundAt).
export function collidableMesh(m, root) {
  if (!solidMesh(m, root) || m.userData.dynOverlay || m.userData.noCollide) return false;
  const geo = m.geometry;
  const n = geo.index ? geo.index.count : geo.attributes.position.count;
  return n >= 3 && n / 3 <= 15000;
}
