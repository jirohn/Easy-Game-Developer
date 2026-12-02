// Caminos, carreteras, rampas y puentes basados en curvas
import * as THREE from 'three';
import { uid, clamp } from './utils.js';

export const PATH_TYPES = {
  dirt: { name: 'Camino de tierra', color: '#9a7b55', width: 2.2 },
  gravel: { name: 'Sendero de grava', color: '#b3aa98', width: 1.8 },
  stone: { name: 'Camino empedrado', color: '#9d9a92', width: 2.6 },
  road: { name: 'Carretera', color: '#3d3f44', width: 5, lines: true },
  woodBridge: { name: 'Puente de madera', color: '#a9773f', width: 2.6, bridge: true, rail: '#7a4f2a', pillar: '#6b4426' },
  stoneBridge: { name: 'Puente de piedra', color: '#a7a59d', width: 3.4, bridge: true, rail: '#8c8f96', pillar: '#7c7f86' },
  roadBridge: { name: 'Puente de carretera', color: '#3d3f44', width: 5.4, bridge: true, lines: true, rail: '#c9ccd2', pillar: '#9a9ca3' },
};

export const PATH_MODES = { ground: 'Seguir el terreno', free: 'Alturas libres (rampas y puentes)' };

export function createPath(type = 'dirt', o = {}) {
  const def = PATH_TYPES[type] || PATH_TYPES.dirt;
  return { id: uid('path'), name: def.name, type, width: def.width, mode: def.bridge ? 'free' : 'ground', smooth: true, points: [], ...o };
}

const THICK = 0.4;

export class PathSet {
  constructor(terrain) {
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'Caminos';
    this.meshes = [];
    this.cache = [];
    this.samplesAll = [];
  }

  allSamples() { return this.samplesAll; }

  get list() { return this.terrain.world.paths || []; }

  dispose() {
    for (const m of [...this.group.children]) {
      this.group.remove(m);
      m.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
    }
    this.meshes = [];
    this.cache = [];
    this.samplesAll = [];
    this.junctions = [];
  }

  rebuild() {
    this.dispose();
    const items = [];
    for (const p of this.list) {
      try {
        const def = PATH_TYPES[p.type] || PATH_TYPES.dirt;
        const S = this.sample(p);
        if (S.length >= 2) items.push({ p, def, S, w: p.width || def.width, free: p.mode === 'free' });
      } catch (e) { console.warn('Camino no válido', p?.name, e); }
    }
    this.junctions = this.findJunctions(items);
    for (const it of items) {
      try { this.buildPath(it.p, it.S); } catch (e) { console.warn('Camino no válido', it.p?.name, e); }
    }
    for (const j of this.junctions) if (!j.cont) this.buildJunction(j);
  }

  // ---------- Uniones e intersecciones ----------
  _ground(x, z) { const h = this.terrain.heightAt(x, z); return isFinite(h) ? h : -6; }
  _surfY(it, s) { return it.free ? s.y : this._ground(s.x, s.z) + 0.07; }

  // Punto más cercano de la línea central de un camino
  nearestOn(S, x, z) {
    let best = null;
    for (let i = 0; i < S.length - 1; i++) {
      const a = S[i], b = S[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L, 0, 1);
      const px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { d, x: px, z: pz, y: a.y + (b.y - a.y) * t, i, t, tx: a.tx, tz: a.tz };
    }
    return best;
  }

  // Busca dónde se tocan los caminos: extremos que llegan a otro camino (T o continuación) y cruces (X)
  findJunctions(items) {
    const raw = [];
    const add = (x, z, y, members) => raw.push({ x, z, y, members });
    for (let i = 0; i < items.length; i++) {
      const A = items[i];
      // extremos de A sobre otro camino
      for (const [k, end] of [[0, A.S[0]], [A.S.length - 1, A.S[A.S.length - 1]]]) {
        const ya = this._surfY(A, end);
        for (let j = 0; j < items.length; j++) {
          if (j === i) continue;
          const B = items[j], n = this.nearestOn(B.S, end.x, end.z);
          if (!n || n.d > Math.max(0.9, B.w / 2)) continue;
          const yb = B.free ? n.y : this._ground(n.x, n.z) + 0.07;
          if (Math.abs(ya - yb) > 1.3) continue;
          const bEnd = Math.hypot(n.x - B.S[0].x, n.z - B.S[0].z) < 1.2 || Math.hypot(n.x - B.S[B.S.length - 1].x, n.z - B.S[B.S.length - 1].z) < 1.2;
          const inA = k === 0 ? { x: A.S[0].tx, z: A.S[0].tz } : { x: -A.S[k].tx, z: -A.S[k].tz };
          add(n.x, n.z, Math.max(ya, yb), [{ it: A, end: true, tx: inA.x, tz: inA.z }, { it: B, end: bEnd, tx: n.tx, tz: n.tz }]);
        }
      }
      // cruces en X
      for (let j = i + 1; j < items.length; j++) {
        const B = items[j];
        for (let a = 0; a < A.S.length - 1; a++) {
          const p0 = A.S[a], p1 = A.S[a + 1];
          for (let b = 0; b < B.S.length - 1; b++) {
            const q0 = B.S[b], q1 = B.S[b + 1];
            const d = (p1.x - p0.x) * (q1.z - q0.z) - (p1.z - p0.z) * (q1.x - q0.x);
            if (Math.abs(d) < 1e-9) continue;
            const t = ((q0.x - p0.x) * (q1.z - q0.z) - (q0.z - p0.z) * (q1.x - q0.x)) / d;
            const u = ((q0.x - p0.x) * (p1.z - p0.z) - (q0.z - p0.z) * (p1.x - p0.x)) / d;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            const x = p0.x + (p1.x - p0.x) * t, z = p0.z + (p1.z - p0.z) * t;
            // cerca de un extremo ya lo trata la búsqueda de extremos (T o continuación)
            const nearEnd = (it) => Math.hypot(x - it.S[0].x, z - it.S[0].z) < 1.2 || Math.hypot(x - it.S[it.S.length - 1].x, z - it.S[it.S.length - 1].z) < 1.2;
            if (nearEnd(A) || nearEnd(B)) continue;
            const ya = A.free ? p0.y + (p1.y - p0.y) * t : this._ground(x, z) + 0.07;
            const yb = B.free ? q0.y + (q1.y - q0.y) * u : this._ground(x, z) + 0.07;
            if (Math.abs(ya - yb) > 1.3) continue;   // un camino pasa por encima del otro (paso elevado)
            add(x, z, Math.max(ya, yb), [{ it: A, end: false, tx: p0.tx, tz: p0.tz }, { it: B, end: false, tx: q0.tx, tz: q0.tz }]);
          }
        }
      }
    }
    // juntar las que están en el mismo sitio
    const J = [];
    for (const r of raw) {
      const m = J.find((j) => Math.hypot(j.x - r.x, j.z - r.z) < 2.2);
      if (m) {
        for (const mb of r.members) {
          const ex = m.members.find((x) => x.it === mb.it);
          if (!ex) m.members.push(mb); else ex.end = ex.end && mb.end;
        }
        m.y = Math.max(m.y, r.y);
      } else J.push({ ...r, members: [...r.members] });
    }
    const PRIO = { road: 5, roadBridge: 5, stone: 3, stoneBridge: 3, woodBridge: 2, gravel: 2, dirt: 1 };
    for (const j of J) {
      const ws = j.members.map((m) => m.it.w), maxW = Math.max(...ws);
      // continuación: dos caminos unidos extremo con extremo
      j.cont = j.members.length === 2 && j.members.every((m) => m.end);
      const [m1, m2] = j.members;
      const sin = Math.abs(m1.tx * m2.tz - m1.tz * m2.tx);
      j.r = j.cont ? 0 : (maxW / 2) / Math.max(0.5, sin) + 0.6;
      // brazos: un camino que atraviesa tiene dos (±), uno que termina aquí tiene uno
      j.arms = [];
      for (const m of j.members) {
        let d = { x: m.tx, z: m.tz };
        if (m.end) {
          const S = m.it.S, a = S[0], b = S[S.length - 1];
          const startHere = Math.hypot(a.x - j.x, a.z - j.z) < Math.hypot(b.x - j.x, b.z - j.z);
          const s0 = startHere ? S[Math.min(3, S.length - 1)] : S[Math.max(0, S.length - 4)];
          const l = Math.hypot(s0.x - j.x, s0.z - j.z) || 1;
          d = { x: (s0.x - j.x) / l, z: (s0.z - j.z) / l };
          j.arms.push({ ...d, w: m.it.w });
        } else { j.arms.push({ ...d, w: m.it.w }, { x: -d.x, z: -d.z, w: m.it.w }); }
      }
      const top = j.members.reduce((a, m) => ((PRIO[m.it.p.type] || 0) > (PRIO[a.it.p.type] || 0) ? m : a), j.members[0]);
      j.color = top.it.def.color;
      j.free = j.members.every((m) => m.it.free);
      j.paths = j.members.map((m) => m.it.p.id);
    }
    return J;
  }

  // ¿Está (x,z) dentro de una intersección? (para cortar líneas y barandillas)
  inJunction(x, z, extra = 0) {
    for (const j of this.junctions || []) if (!j.cont && Math.hypot(x - j.x, z - j.z) < j.r + extra) return j;
    return null;
  }

  // Firme de la intersección: la envolvente de los brazos que se juntan (tapa el solape y achaflana las esquinas)
  buildJunction(j) {
    const pts = [];
    for (const a of j.arms) {
      const nx = -a.z, nz = a.x, hw = a.w / 2 + 0.03, L = j.r;
      for (const f of [-hw, hw]) {
        pts.push([j.x + nx * f, j.z + nz * f]);
        pts.push([j.x + a.x * L + nx * f, j.z + a.z * L + nz * f]);
      }
    }
    // envolvente convexa (cadena monótona)
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
    if (hull.length < 3) return;
    // bordes subdivididos para que el firme siga el terreno
    const ring = [];
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8));
      for (let k = 0; k < n; k++) ring.push([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n)]);
    }
    const yAt = (x, z) => (j.free ? j.y + 0.015 : Math.max(this._ground(x, z) + 0.085, j.y - 0.5));
    const pos = [j.x, yAt(j.x, j.z), j.z], idx = [];
    // anillo intermedio (mitad del radio) para seguir mejor el terreno
    for (const [x, z] of ring) { const mx = (x + j.x) / 2, mz = (z + j.z) / 2; pos.push(mx, yAt(mx, mz), mz); }
    for (const [x, z] of ring) pos.push(x, yAt(x, z), z);
    const N = ring.length;
    for (let i = 0; i < N; i++) {
      const i2 = (i + 1) % N, m1 = 1 + i, m2 = 1 + i2, o1 = 1 + N + i, o2 = 1 + N + i2;
      idx.push(0, m2, m1, m1, m2, o1, m2, o2, o1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: j.color, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    mesh.receiveShadow = true;
    mesh.userData.pathId = j.paths[0];
    mesh.userData.junction = true;
    this.group.add(mesh);
    this.meshes.push(mesh);
  }

  // Puntos a lo largo del camino cada ~0,4 m con su dirección
  sample(p) {
    const pts = (p.points || []).map((a) => new THREE.Vector3(a[0], a[1], a[2]));
    if (pts.length < 2) return [];
    let curve;
    if (p.smooth !== false && pts.length > 2) curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    else {
      curve = new THREE.CurvePath();
      for (let i = 0; i < pts.length - 1; i++) curve.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    }
    const len = curve.getLength();
    if (len < 0.05) return [];
    const n = Math.max(2, Math.ceil(len / 0.4));
    const s = curve.getSpacedPoints(n);
    return s.map((q, i) => {
      const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)];
      let tx = b.x - a.x, tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l; tz /= l;
      return { x: q.x, y: q.y, z: q.z, tx, tz, sx: -tz, sz: tx };
    });
  }

  buildPath(p, S = this.sample(p)) {
    const def = PATH_TYPES[p.type] || PATH_TYPES.dirt;
    if (S.length < 2) return;
    const T = this.terrain, w = p.width || def.width, free = p.mode === 'free';
    this.samplesAll.push({ S, hw: w / 2 });
    const ground = (x, z) => { const h = T.heightAt(x, z); return isFinite(h) ? h : -6; };
    const top = new THREE.Color(def.color), side = top.clone().multiplyScalar(0.72);
    const pos = [], col = [], idx = [];
    const vert = (x, y, z, c) => { pos.push(x, y, z); col.push(c.r, c.g, c.b); return pos.length / 3 - 1; };
    const quad = (a, b, c, d) => idx.push(a, b, c, b, d, c);

    // Superficie superior
    const K = free ? 2 : 6;
    const rows = S.map((s) => {
      const r = [];
      for (let k = 0; k <= K; k++) {
        const f = (k / K - 0.5) * w;
        const x = s.x + s.sx * f, z = s.z + s.sz * f;
        const y = free ? s.y : ground(x, z) + 0.07;
        const v = 0.93 + ((Math.sin(x * 12.9 + z * 78.2) * 43758.5) % 1 + 1) % 1 * 0.1;
        r.push(vert(x, y, z, top.clone().multiplyScalar(v)));
      }
      return r;
    });
    for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < K; k++) quad(rows[i][k], rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);

    // Laterales: losa (puente) o terraplén hasta el suelo (rampa)
    if (free) {
      for (const sgn of [-1, 1]) {
        const col0 = [];
        for (const s of S) {
          const x = s.x + s.sx * sgn * w / 2, z = s.z + s.sz * sgn * w / 2;
          const bottom = def.bridge ? s.y - THICK : Math.min(s.y, ground(x, z) - 0.2);
          col0.push([vert(x, s.y, z, side), vert(x, bottom, z, side)]);
        }
        for (let i = 0; i < col0.length - 1; i++) quad(col0[i][0], col0[i + 1][0], col0[i][1], col0[i + 1][1]);
      }
      if (def.bridge) {
        const bot = S.map((s) => [vert(s.x - s.sx * w / 2, s.y - THICK, s.z - s.sz * w / 2, side), vert(s.x + s.sx * w / 2, s.y - THICK, s.z + s.sz * w / 2, side)]);
        for (let i = 0; i < bot.length - 1; i++) quad(bot[i][0], bot[i][1], bot[i + 1][0], bot[i + 1][1]);
      }
      for (const s of [S[0], S[S.length - 1]]) {
        const bl = def.bridge ? s.y - THICK : ground(s.x - s.sx * w / 2, s.z - s.sz * w / 2) - 0.2;
        const br = def.bridge ? s.y - THICK : ground(s.x + s.sx * w / 2, s.z + s.sz * w / 2) - 0.2;
        quad(vert(s.x - s.sx * w / 2, s.y, s.z - s.sz * w / 2, side), vert(s.x + s.sx * w / 2, s.y, s.z + s.sz * w / 2, side),
          vert(s.x - s.sx * w / 2, Math.min(s.y, bl), s.z - s.sz * w / 2, side), vert(s.x + s.sx * w / 2, Math.min(s.y, br), s.z + s.sz * w / 2, side));
      }
    }

    // Líneas de carretera
    if (def.lines) {
      const white = new THREE.Color('#e9e9e9'), yellow = new THREE.Color('#f2c230');
      const lineY = (s, f) => (free ? s.y : ground(s.x + s.sx * f, s.z + s.sz * f) + 0.07) + 0.02;
      const strip = (f, lw, c, dashed) => {
        let dist = 0;
        for (let i = 0; i < S.length - 1; i++) {
          const a = S[i], b = S[i + 1];
          dist += Math.hypot(b.x - a.x, b.z - a.z);
          if (dashed && dist % 3 > 1.6) continue;
          if (this.inJunction((a.x + b.x) / 2, (a.z + b.z) / 2, 0.15)) continue;
          const v = (s) => [vert(s.x + s.sx * (f - lw / 2), lineY(s, f), s.z + s.sz * (f - lw / 2), c), vert(s.x + s.sx * (f + lw / 2), lineY(s, f), s.z + s.sz * (f + lw / 2), c)];
          const [a0, a1] = v(a), [b0, b1] = v(b);
          quad(a0, a1, b0, b1);
        }
      };
      strip(0, 0.14, yellow, true);
      strip(w / 2 - 0.3, 0.12, white, false);
      strip(-(w / 2 - 0.3), 0.12, white, false);
      // pasos de cebra a la entrada de cada intersección
      for (const j of this.junctions || []) {
        if (j.cont || !j.paths.includes(p.id) || j.members.filter((m) => m.it.def.lines).length < 2) continue;
        const R1 = j.r + 0.4, R2 = R1 + 1.8;
        for (let i = 0; i < S.length - 1; i++) {
          const da = Math.hypot(S[i].x - j.x, S[i].z - j.z), db = Math.hypot(S[i + 1].x - j.x, S[i + 1].z - j.z);
          if ((da < R1) === (db < R1)) continue;
          const s = da < R1 ? S[i + 1] : S[i];
          const out = da < R1 ? 1 : -1;      // sentido que se aleja del cruce
          const ax = s.tx * out, az = s.tz * out;
          for (let f = -w / 2 + 0.55; f <= w / 2 - 0.5; f += 0.85) {
            const cx = s.x + s.sx * f, cz = s.z + s.sz * f;
            const y = lineY(s, f);
            const c0 = [cx - s.sx * 0.22, cz - s.sz * 0.22], c1 = [cx + s.sx * 0.22, cz + s.sz * 0.22];
            quad(vert(c0[0], y, c0[1], white), vert(c1[0], y, c1[1], white), vert(c0[0] + ax * (R2 - R1), y, c0[1] + az * (R2 - R1), white), vert(c1[0] + ax * (R2 - R1), y, c1[1] + az * (R2 - R1), white));
          }
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: !free, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    mesh.castShadow = free;
    mesh.receiveShadow = true;
    mesh.userData.pathId = p.id;
    this.group.add(mesh);
    this.meshes.push(mesh);

    // Barandillas y pilares de los puentes
    if (def.bridge) {
      const posts = [], pillars = [];
      let d = 0, nextPost = 0, nextPillar = 2;
      for (let i = 0; i < S.length; i++) {
        if (i > 0) d += Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z);
        const s = S[i];
        if ((d >= nextPost || i === S.length - 1) && !this.inJunction(s.x, s.z, 0.3)) {
          nextPost = d + 1.6;
          for (const sgn of [-1, 1]) posts.push([s.x + s.sx * sgn * (w / 2 - 0.1), s.y, s.z + s.sz * sgn * (w / 2 - 0.1), 0]);
        }
        if (d >= nextPillar && i < S.length - 3) {
          nextPillar = d + 4.5;
          const g = Math.min(ground(s.x, s.z), s.y);
          if (s.y - g > 0.8) pillars.push([s.x, g - 0.5, s.z, s.y - THICK - g + 0.5, Math.atan2(s.tx, s.tz)]);
        }
      }
      const railMat = new THREE.MeshStandardMaterial({ color: def.rail, roughness: 0.8 });
      const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
      if (posts.length) {
        const im = new THREE.InstancedMesh(box, railMat, posts.length);
        posts.forEach(([x, y, z], i) => im.setMatrixAt(i, m4.compose(pv.set(x, y, z), q.identity(), sc.set(0.14, 0.95, 0.14))));
        im.castShadow = true;
        this.group.add(im);
      }
      if (pillars.length) {
        const im = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: def.pillar, roughness: 0.9 }), pillars.length);
        pillars.forEach(([x, y, z, h, a], i) => im.setMatrixAt(i, m4.compose(pv.set(x, y, z), q.setFromAxisAngle(Y, a), sc.set(w * 0.8, h, 0.6))));
        im.castShadow = true;
        im.receiveShadow = true;
        this.group.add(im);
      }
      // pasamanos
      const rp = [], ri = [];
      for (const sgn of [-1, 1]) {
        const base = rp.length / 3;
        S.forEach((s) => {
          const x = s.x + s.sx * sgn * (w / 2 - 0.1), z = s.z + s.sz * sgn * (w / 2 - 0.1);
          rp.push(x, s.y + 0.82, z, x, s.y + 0.98, z);
        });
        for (let i = 0; i < S.length - 1; i++) {
          if (this.inJunction(S[i].x, S[i].z, 0.3) || this.inJunction(S[i + 1].x, S[i + 1].z, 0.3)) continue;
          const a = base + i * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
      rg.setIndex(ri);
      rg.computeVertexNormals();
      const rail = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: def.rail, roughness: 0.8, side: THREE.DoubleSide }));
      rail.castShadow = true;
      this.group.add(rail);
    }

    // Datos para la física (sólo los caminos con alturas libres son superficies propias)
    if (free) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const s of S) { minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z); }
      this.cache.push({ S, hw: w / 2, bridge: !!def.bridge, minX: minX - w, maxX: maxX + w, minZ: minZ - w, maxZ: maxZ + w });
    }
  }

  // Superficies transitables de rampas y puentes en (x, z): [{ y, bottom }]
  surfacesAt(x, z) {
    const out = [];
    for (const c of this.cache) {
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      let best = null, bd = Infinity;
      for (let i = 0; i < c.S.length - 1; i++) {
        const a = c.S[i], b = c.S[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1e-6;
        const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L, 0, 1);
        const px = a.x + dx * t, pz = a.z + dz * t;
        const d = Math.hypot(x - px, z - pz);
        if (d < bd) { bd = d; best = a.y + (b.y - a.y) * t; }
      }
      if (bd <= c.hw && best !== null) out.push({ y: best, bottom: c.bridge ? best - THICK : -Infinity });
    }
    return out;
  }
}
