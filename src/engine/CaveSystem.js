// Cuevas y túneles: el terreno normal es un mapa de alturas (una altura por casilla), así que no puede
// tener huecos por debajo. Donde se excava, esa zona del mapa pasa a ser terreno 3D (vóxeles):
// se calcula «dónde hay roca» con el terreno + las excavaciones y se genera la malla (surface nets).
// Datos del mundo: world.caves = { ops: [[tipo (1 excavar, 2 rellenar), x, y, z, radio]], tunnels: [{ r, pts: [[x,y,z]…] }] }
import * as THREE from 'three';

const C = 8;        // tamaño de un trozo (m)
const CELL = 0.5;   // tamaño de un vóxel (m)
const N = C / CELL; // vóxeles por lado de un trozo
const FLOOR = 0.55; // el suelo del tubo está a r·FLOOR por debajo de su eje

export class CaveSystem {
  constructor(terrain) {
    this.T = terrain;
    this.cols = new Map();     // "cx,cz" -> { prims: [índices], minY, maxY }
    this.prims = [];
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  }

  get world() { return this.T.world; }
  get data() { return this.world.caves; }
  get origin() { return -this.world.size * this.world.tileSize / 2; }
  has() { const d = this.data; return !!d && ((d.ops?.length || 0) + (d.tunnels?.length || 0)) > 0; }
  key(x, z) { const o = this.origin; return Math.floor((x - o) / C) + ',' + Math.floor((z - o) / C); }
  columnAt(x, z) { return this.cols.size > 0 && this.cols.has(this.key(x, z)); }

  // Formas: excavaciones (esferas), rellenos, tramos de túnel (suelo plano) y bocas verticales
  computeColumns() {
    this.cols = new Map();
    this.prims = [];
    if (!this.has()) return;
    const d = this.data, o = this.origin, ext = this.world.size * this.world.tileSize;
    for (const t of d.tunnels || []) {
      const r = t.r || 1.5;
      const raw = t.pts || [], mouths = [];
      // El túnel se excava exactamente donde se dibujó (como antes): no se bajan
      // los puntos automaticamente. Solo se abre una boca vertical en los extremos
      // que hayan quedado cubiertos por roca, para que se pueda entrar caminando.
      let P = raw.map((p, i) => {
        const h = this.T.heightAt?.(p[0], p[2]);
        if ((i === 0 || i === raw.length - 1) && Number.isFinite(h) && h > -50) {
          const floor = p[1] - r * FLOOR;
          if (floor < h - 0.1) mouths.push({ x: p[0], z: p[2], floor, top: h + 0.05 });
        }
        return [...p];
      });
      // curvas suaves: el túnel pasa por todos los puntos con una curva (como los caminos)
      if (P.length > 2 && t.smooth !== false) {
        const curve = new THREE.CatmullRomCurve3(P.map((p) => new THREE.Vector3(...p)));
        const segs = Math.min(400, Math.ceil(curve.getLength() / Math.max(0.8, r * 0.6)));
        P = curve.getPoints(segs).map((v) => [v.x, v.y, v.z]);
      }
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1];
        this.prims.push({ k: 3, a, b, r, bb: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r] });
      }
      const sr = Math.min(r * 0.75, 1.1);
      for (const m of mouths) this.prims.push({ k: 4, c: [m.x, m.floor, m.z], r: sr, top: m.top,
        bb: [m.x - sr, m.floor - 0.1, m.z - sr, m.x + sr, m.top + 0.1, m.z + sr] });
    }
    for (const op of d.ops || []) {
      const [k, x, y, z, r] = op;
      this.prims.push({ k, c: [x, y, z], r, bb: [x - r, y - r, z - r, x + r, y + r, z + r] });
    }
    const M = CELL * 2;
    this.prims.forEach((p, i) => {
      const cx0 = Math.max(0, Math.floor((p.bb[0] - M - o) / C)), cx1 = Math.min(Math.ceil(ext / C) - 1, Math.floor((p.bb[3] + M - o) / C));
      const cz0 = Math.max(0, Math.floor((p.bb[2] - M - o) / C)), cz1 = Math.min(Math.ceil(ext / C) - 1, Math.floor((p.bb[5] + M - o) / C));
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
        const k = cx + ',' + cz;
        let c = this.cols.get(k);
        if (!c) { c = { cx, cz, prims: [], minY: Infinity, maxY: -Infinity }; this.cols.set(k, c); }
        c.prims.push(i);
        c.minY = Math.min(c.minY, p.bb[1]); c.maxY = Math.max(c.maxY, p.bb[4]);
      }
    });
  }

  // > 0 roca, < 0 aire (h = altura del terreno normal en esa columna)
  sdf(x, y, z, h, list) {
    let s = h - y;
    for (const i of list) {
      const p = this.prims[i], b = p.bb;
      if (x < b[0] || y < b[1] || z < b[2] || x > b[3] || y > b[4] || z > b[5]) continue;
      if (p.k === 3) {
        // túnel: tubo con el suelo plano
        const a = p.a, e = p.b;
        const vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2];
        const L2 = vx * vx + vy * vy + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy + (z - a[2]) * vz) / L2));
        const px = a[0] + vx * t, py = a[1] + vy * t, pz = a[2] + vz * t;
        const dist = Math.hypot(x - px, y - py, z - pz);
        const air = Math.max(dist - p.r, (py - p.r * FLOOR) - y);
        s = Math.min(s, air);
      } else if (p.k === 4) {
        // boca vertical: aire desde el suelo del túnel hasta la superficie
        const dr = Math.hypot(x - p.c[0], z - p.c[2]) - p.r;
        s = Math.min(s, Math.max(dr, p.c[1] - y, y - p.top));
      } else {
        const dist = Math.hypot(x - p.c[0], y - p.c[1], z - p.c[2]);
        s = p.k === 1 ? Math.min(s, dist - p.r) : Math.max(s, p.r - dist);
      }
    }
    return s;
  }

  hAt(x, z) { const h = this.T.heightAt(x, z); return isFinite(h) ? h : -60; }

  solidAt(x, y, z) {
    const c = this.cols.get(this.key(x, z));
    const h = this.hAt(x, z);
    if (!c) return y < h;
    return this.sdf(x, y, z, h, c.prims) > 0;
  }

  // Suelo para alguien con los pies en feetY (sube escalones de "step"; si delante hay pared, la devuelve alta)
  groundAt(x, z, feetY, step = 0.45) {
    const c = this.cols.get(this.key(x, z));
    if (!c) return this.T.heightAt(x, z);
    const h = this.hAt(x, z);
    const solid = (y) => this.sdf(x, y, z, h, c.prims) > 0;
    let y = feetY + step;
    if (solid(y)) {
      // pared o escalón demasiado alto: altura de lo que hay delante
      let up = y;
      for (let i = 0; i < 40 && solid(up); i++) up += 0.1;
      return up;
    }
    // baja hasta encontrar roca
    let lo = null;
    for (let i = 0; i < 400; i++) { y -= 0.1; if (solid(y)) { lo = y; break; } if (y < -80) break; }
    if (lo === null) return -Infinity;
    let a = lo, b = lo + 0.1;
    for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (solid(m)) a = m; else b = m; }
    return (a + b) / 2;
  }

  // ¿choca el cuerpo (cabeza / pecho) con la roca de una cueva?
  bodyBlocked(x, z, feetY, height) {
    if (!this.columnAt(x, z)) return false;
    return this.solidAt(x, feetY + height - 0.08, z) || this.solidAt(x, feetY + height * 0.55, z);
  }

  dispose() {
    for (const m of this.meshes || []) { m.parent?.remove(m); m.geometry.dispose(); }
    this.meshes = [];
  }

  // Malla de todas las columnas con cuevas
  build(TILE_TYPES, tileAt) {
    this.dispose();
    if (!this.cols.size) return [];
    const o = this.origin;
    const rock = new THREE.Color('#6c6258'), rockDeep = new THREE.Color('#463f3a'), tmp = new THREE.Color();
    const out = [];
    for (const col of this.cols.values()) {
      const x0 = o + col.cx * C, z0 = o + col.cz * C;
      // alturas del terreno en la columna (con un vóxel de margen)
      const D = N + 3;
      const H = new Float32Array(D * D);
      let hMin = Infinity, hMax = -Infinity;
      for (let k = 0; k < D; k++) for (let i = 0; i < D; i++) {
        const h = this.hAt(x0 + (i - 1) * CELL, z0 + (k - 1) * CELL);
        H[k * D + i] = h; hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
      }
      const yLo = Math.floor((Math.min(hMin, col.minY) - 1.5) / C), yHi = Math.floor((Math.max(hMax, col.maxY) + 1.5) / C);
      const pos = [], nrm = [], clr = [], idx = [];
      for (let cy = yLo; cy <= yHi; cy++) {
        const y0 = cy * C;
        // muestras de densidad
        const V = new Float32Array(D * D * D);
        let any = false, pos0 = false, neg0 = false;
        for (let k = 0; k < D; k++) for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
          const v = this.sdf(x0 + (i - 1) * CELL, y0 + (j - 1) * CELL, z0 + (k - 1) * CELL, H[k * D + i], col.prims);
          V[i + D * (j + D * k)] = v;
          if (v > 0) pos0 = true; else neg0 = true;
        }
        any = pos0 && neg0;
        if (!any) continue;
        // un vértice por celda con cambio de signo (surface nets)
        const CN = D - 1;
        const cellV = new Int32Array(CN * CN * CN).fill(-1);
        const at = (i, j, k) => V[i + D * (j + D * k)];
        const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
        const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
        const cv = new Float32Array(8);
        for (let k = 0; k < CN; k++) for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
          let mask = 0;
          for (let c = 0; c < 8; c++) { const q = corners[c]; cv[c] = at(i + q[0], j + q[1], k + q[2]); if (cv[c] > 0) mask |= 1 << c; }
          if (mask === 0 || mask === 255) continue;
          let sx = 0, sy = 0, sz = 0, n = 0;
          for (const [a, b] of edges) {
            const va = cv[a], vb = cv[b];
            if ((va > 0) === (vb > 0)) continue;
            const t = va / (va - vb), A = corners[a], B = corners[b];
            sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; n++;
          }
          const px = x0 + (i - 1 + sx / n) * CELL, py = y0 + (j - 1 + sy / n) * CELL, pz = z0 + (k - 1 + sz / n) * CELL;
          // normal: hacia el aire (contra el gradiente de la roca)
          const gx = (cv[1] - cv[0] + cv[3] - cv[2] + cv[5] - cv[4] + cv[7] - cv[6]);
          const gy = (cv[2] - cv[0] + cv[3] - cv[1] + cv[6] - cv[4] + cv[7] - cv[5]);
          const gz = (cv[4] - cv[0] + cv[5] - cv[1] + cv[6] - cv[2] + cv[7] - cv[3]);
          const gl = Math.hypot(gx, gy, gz) || 1;
          const nx = -gx / gl, ny = -gy / gl, nz = -gz / gl;
          cellV[i + CN * (j + CN * k)] = pos.length / 3;
          pos.push(px, py, pz); nrm.push(nx, ny, nz);
          // color: césped/arena arriba (si es la superficie de siempre), roca en las paredes y más oscura dentro
          const h = H[(k + 1 > D - 1 ? D - 1 : k + 1) * D + Math.min(D - 1, i + 1)];
          const below = h - py;
          const def = TILE_TYPES[tileAt(px, pz)?.t];
          if (ny > 0.55 && below < 0.4 && def) tmp.set(def.top);
          else tmp.copy(rock).lerp(rockDeep, Math.min(1, Math.max(0, below / 4)));
          const vary = 0.9 + ((Math.sin(px * 3.1 + py * 1.7 + pz * 2.3) * 43758.5453) % 1 + 1) % 1 * 0.18;
          clr.push(tmp.r * vary, tmp.g * vary, tmp.b * vary);
        }
        // caras: una por arista de la cuadrícula que cruza la superficie
        const cell = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= CN || j >= CN || k >= CN) ? -1 : cellV[i + CN * (j + CN * k)];
        // cada triángulo mira hacia el aire (se comprueba uno a uno)
        const tri = (a, b, c, dir, axis) => {
          const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
          const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
          const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
          if (n[axis] * dir < 0) idx.push(a, c, b); else idx.push(a, b, c);
        };
        const quad = (a, b, c, d, dir, axis) => {
          if (a < 0 || b < 0 || c < 0 || d < 0) return;
          tri(a, b, c, dir, axis); tri(a, c, d, dir, axis);
        };
        for (let k = 1; k <= N + 1; k++) for (let j = 1; j <= N + 1; j++) for (let i = 1; i <= N + 1; i++) {
          const v0 = at(i, j, k);
          if (i <= N) { const v1 = at(i + 1, j, k); if ((v0 > 0) !== (v1 > 0)) quad(cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k), v0 > 0 ? 1 : -1, 0); }
          if (j <= N) { const v1 = at(i, j + 1, k); if ((v0 > 0) !== (v1 > 0)) quad(cell(i - 1, j, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i - 1, j, k), v0 > 0 ? 1 : -1, 1); }
          if (k <= N) { const v1 = at(i, j, k + 1); if ((v0 > 0) !== (v1 > 0)) quad(cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k), v0 > 0 ? 1 : -1, 2); }
        }
      }
      if (!idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(clr, 3));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.mat);
      m.castShadow = m.receiveShadow = true;
      m.userData.cave = true;
      out.push(m);
    }
    this.meshes = out;
    return out;
  }
}
