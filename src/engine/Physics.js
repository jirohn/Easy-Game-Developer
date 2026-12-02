// Física de objetos de la escena.
//  · Estáticos: no se mueven nunca (lo de siempre).
//  · Dinámicos: caen, ruedan, vuelcan, se apilan, flotan en el agua y se empujan
//    (el jugador al andar contra ellos, los golpes cuerpo a cuerpo, los disparos y los vehículos).
// Cada objeto dinámico es una caja orientada (la de lo que se ve) con masa e inercia de verdad.
// Choca con el terreno, las cuevas, los caminos, las cajas de los objetos estáticos,
// los triángulos de los modelos con colisión exacta y con los demás objetos dinámicos.
import * as THREE from 'three';
import { solidMesh } from './MeshCollider.js';

const V = THREE.Vector3;
export const GRAVITY = 18;
const UP = new V(0, 1, 0);
const DENSITY = { prop: 140, primitive: 160, model: 140, composite: 140, build: 320, pickup: 120 };
const VEH_MASS = { ground: 1200, water: 900, heli: 1600, plane: 1000 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function physicsOf(ent) { return ent?.physics?.mode === 'dynamic' ? ent.physics : null; }
export const vehicleMass = (def) => def?.mass || VEH_MASS[def?.mode] || 1200;

// temporales
const _a = new V(), _b = new V(), _c = new V(), _d = new V(), _e = new V(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _vp = new V(), _vt = new V(), _corr = new V(), _grN = new V();
const _vA = new V(), _vB = new V(), _dl = new V(), _tmpJ = new V(), _tmpR = new V();
const _ax = [new V(), new V(), new V()], _aA = [new V(), new V(), new V()];
const _cp = new V(), _ps = new V(), _vb = new V(), _pn = new V(), _pr = new V(), _fwd = new V(), _dv = new V();
const _vs = [new V(), new V(), new V()], _vvel = new V();
const SIGNS = [[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]];
// puntos para el choque entre dos objetos: esquinas, mitades de aristas y centros de caras (un poco hacia dentro,
// para que dos cajas apoyadas en el mismo suelo, con las caras a la misma altura, también se detecten)
const PAIR_PTS = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) PAIR_PTS.push([x * 0.97, y * 0.97, z * 0.97]);

class Body {
  constructor(h, cfg) {
    const o = h.object;
    this.h = h;
    o.updateMatrixWorld(true);
    // caja de lo que se ve, en el espacio del objeto (sin su escala)
    const inv = o.matrixWorld.clone().invert(), box = new THREE.Box3(), b = new THREE.Box3(), m4 = new THREE.Matrix4();
    o.traverse((m) => {
      if (!solidMesh(m, o)) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.union(b.copy(m.geometry.boundingBox).applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld)));
    });
    if (box.isEmpty()) box.setFromCenterAndSize(new V(0, 0.5, 0), new V(1, 1, 1));
    const s = o.scale, sz = box.getSize(new V()), ctr = box.getCenter(new V());
    this.he = new V(Math.max(0.05, sz.x / 2 * Math.abs(s.x)), Math.max(0.05, sz.y / 2 * Math.abs(s.y)), Math.max(0.05, sz.z / 2 * Math.abs(s.z)));
    this.c0 = ctr.multiply(s);                       // centro de la caja respecto al origen del objeto
    this.q = o.quaternion.clone();
    this.x = o.position.clone().add(this.c0.clone().applyQuaternion(this.q));
    this.v = new V(); this.w = new V();
    this.setConfig(cfg);
    this.R = this.he.length();
    this.sleep = false; this.still = 0; this.supportT = 0; this.soundT = 0;
    this.corners = SIGNS.map(() => new V());
  }

  setConfig(cfg = {}) {
    const he = this.he, vol = 8 * he.x * he.y * he.z;
    this.volume = vol;
    this.mass = cfg.mass > 0 ? cfg.mass : clamp(vol * (DENSITY[this.h.type] || 150), 1, 8000);
    this.invM = 1 / this.mass;
    const m = this.mass, X = 2 * he.x, Y = 2 * he.y, Z = 2 * he.z;
    this.invI = new V(12 / (m * (Y * Y + Z * Z)), 12 / (m * (X * X + Z * Z)), 12 / (m * (X * X + Y * Y)));
    this.e = cfg.bounce ?? 0.2;
    this.mu = cfg.friction ?? 0.6;
    this.h.mass = this.mass;
  }

  // I⁻¹ (en el mundo) · vec
  iinv(vec, out) {
    _q.copy(this.q).invert();
    out.copy(vec).applyQuaternion(_q);
    out.x *= this.invI.x; out.y *= this.invI.y; out.z *= this.invI.z;
    return out.applyQuaternion(this.q);
  }
  pointVel(r, out) { return out.crossVectors(this.w, r).add(this.v); }
  // resistencia a cambiar de velocidad en ese punto y dirección
  kEff(r, n) { const t = this.iinv(_c.crossVectors(r, n), _d); return this.invM + n.dot(_e.crossVectors(t, r)); }
  impulse(J, r) {
    this.v.addScaledVector(J, this.invM);
    if (r) this.w.add(this.iinv(_c.crossVectors(r, J), _d));
    this.wake();
  }
  wake() { this.sleep = false; this.still = 0; }

  pairPoints() {
    const he = this.he;
    this._pp ??= PAIR_PTS.map(() => new V());
    for (let i = 0; i < PAIR_PTS.length; i++) { const s = PAIR_PTS[i]; this._pp[i].set(s[0] * he.x, s[1] * he.y, s[2] * he.z).applyQuaternion(this.q).add(this.x); }
    return this._pp;
  }
  updateCorners() {
    const he = this.he;
    for (let i = 0; i < 8; i++) { const s = SIGNS[i]; this.corners[i].set(s[0] * he.x, s[1] * he.y, s[2] * he.z).applyQuaternion(this.q).add(this.x); }
    return this.corners;
  }
  // punto de la caja más cercano a p (mundo)
  closest(p, out) {
    _q.copy(this.q).invert();
    out.copy(p).sub(this.x).applyQuaternion(_q);
    out.x = clamp(out.x, -this.he.x, this.he.x); out.y = clamp(out.y, -this.he.y, this.he.y); out.z = clamp(out.z, -this.he.z, this.he.z);
    return out.applyQuaternion(this.q).add(this.x);
  }
  // ¿está p dentro de la caja? → { n (hacia fuera, mundo), d (profundidad) } o null
  inside(p, margin = 0) {
    _q.copy(this.q).invert();
    const l = _a.copy(p).sub(this.x).applyQuaternion(_q), he = this.he;
    const px = he.x + margin - Math.abs(l.x), py = he.y + margin - Math.abs(l.y), pz = he.z + margin - Math.abs(l.z);
    if (px <= 0 || py <= 0 || pz <= 0) return null;
    if (!this._inRes) this._inRes = { n: new V(), d: 0 };
    const n = this._inRes.n;
    let d;
    if (px <= py && px <= pz) { n.set(Math.sign(l.x) || 1, 0, 0); d = px; }
    else if (py <= pz) { n.set(0, Math.sign(l.y) || 1, 0); d = py; }
    else { n.set(0, 0, Math.sign(l.z) || 1); d = pz; }
    n.applyQuaternion(this.q);
    this._inRes.d = d;
    return this._inRes;
  }
  sync() {
    const o = this.h.object;
    o.quaternion.copy(this.q);
    o.position.copy(this.x).sub(_b.copy(this.c0).applyQuaternion(this.q));
  }
}

export class Physics {
  constructor(game) {
    this.game = game;
    this.bodies = [];
    this._awake = [];
    this._pairsOut = [];
    this._grRes = { y: 0, n: UP };
    for (const h of game.handles) { const cfg = physicsOf(h.data); if (cfg) this.add(h, cfg); }
  }

  add(h, cfg = {}) {
    if (h.body || h.type === 'npc' || h.type === 'vehicle') return h.body || null;
    h.body = new Body(h, cfg);
    this.bodies.push(h.body);
    return h.body;
  }
  remove(h) { if (!h.body) return; this.bodies = this.bodies.filter((b) => b !== h.body); h.body = null; }

  // golpe en un punto (o en el centro): J en kg·m/s
  impulse(h, J, point = null) {
    const b = h?.body;
    if (!b) return;
    b.impulse(J, point ? _tmpR.subVectors(point, b.x) : null);
  }

  update(dt) {
    if (!this.bodies.length) return;
    this.bodies = this.bodies.filter((b) => !b.h.destroyed && b.h.body === b);
    const g = this.game;
    this.half = (g.terrain.size * g.terrain.ts) / 2 - 0.3;
    this._player(dt);
    this._vehicle(dt);
    const n = dt > 0.05 ? 5 : dt > 0.022 ? 3 : 2, sdt = dt / n;
    const awake = this._awake;
    for (let i = 0; i < n; i++) {
      // 1) fuerzas y contactos con el mundo, 2) contactos entre objetos, 3) se resuelven todos juntos, 4) se mueven
      awake.length = 0;
      for (let bi = 0; bi < this.bodies.length; bi++) { const b = this.bodies[bi]; if (!b.sleep) { awake.push(b); this._prepare(b, sdt); } }
      const pairs = this._pairs();
      if (pairs.length) {
        awake.length = 0;
        for (let bi = 0; bi < this.bodies.length; bi++) if (!this.bodies[bi].sleep) awake.push(this.bodies[bi]);
      }
      for (let it = 0; it < 6; it++) {
        for (let bi = 0; bi < awake.length; bi++) this._solveStatic(awake[bi], it);
        for (let pi = 0; pi < pairs.length; pi++) this._solvePair(pairs[pi], it);
      }
      for (let bi = 0; bi < awake.length; bi++) this._correct(awake[bi]);
      for (let pi = 0; pi < pairs.length; pi++) this._correctPair(pairs[pi]);
      for (let bi = 0; bi < awake.length; bi++) this._integrate(awake[bi], sdt);
    }
    for (const b of this.bodies) {
      b.sync();
      if (b.sleep) { this._checkSupport(b, dt); continue; }
      // reposo: se duerme (deja de calcularse) hasta que algo lo toque
      if (b.v.lengthSq() < 0.04 && b.w.lengthSq() < 0.06) { b.still += dt; if (b.still > 0.6) { b.sleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
      else b.still = 0;
      // cayó fuera del mundo
      if (b.x.y < -200) b.h.destroy?.();
    }
  }

  // ---------- un objeto contra el mundo estático ----------
  _prepare(b, dt) {
    const g = this.game, h = b.h;
    b.v.y -= GRAVITY * dt;
    b.impactMax = 0;
    const C = b.updateCorners();
    // flota: empuje del agua por cada esquina sumergida (si pesa menos que el agua que desaloja, flota)
    const W = g.terrain.water;
    if (W?.surfaceAt) {
      let sub = 0;
      for (const c of C) {
        const s = W.surfaceAt(c.x, c.z);
        if (s === null || s === undefined || c.y >= s) continue;
        const f = clamp((s - c.y) / (2 * b.he.y), 0, 1);
        sub += f / 8;
        const F = 1000 * (b.volume / 8) * f * GRAVITY * dt;
        _tmpJ.set(0, Math.min(F, b.mass * GRAVITY * dt * 3), 0);
        _tmpR.subVectors(c, b.x);
        b.impulse(_tmpJ, _tmpR);
      }
      if (sub > 0) { b.v.multiplyScalar(Math.exp(-2.2 * sub * dt)); b.w.multiplyScalar(Math.exp(-1.8 * sub * dt)); }
    }
    const contacts = b.contacts || (b.contacts = []);
    contacts.length = 0;
    for (const c of C) {
      const gr = this._ground(c.x, c.z, c.y + 0.6, h);
      if (c.y < gr.y + 0.002) contacts.push({ p: c.clone(), n: gr.n.clone(), d: gr.y - c.y });
      // paredes: cajas de los objetos estáticos
      for (const col of g._colliders) {
        if (col.h === h || col.h.body) continue;
        const bx = col.box;
        if (c.x <= bx.min.x || c.x >= bx.max.x || c.z <= bx.min.z || c.z >= bx.max.z || c.y <= bx.min.y || c.y >= bx.max.y) continue;
        if (bx.max.y - c.y < 0.6) continue;   // encima: ya lo hace el suelo
        const dx0 = c.x - bx.min.x, dx1 = bx.max.x - c.x, dz0 = c.z - bx.min.z, dz1 = bx.max.z - c.z, dy0 = c.y - bx.min.y;
        const m = Math.min(dx0, dx1, dz0, dz1, dy0);
        const n = m === dx0 ? new V(-1, 0, 0) : m === dx1 ? new V(1, 0, 0) : m === dz0 ? new V(0, 0, -1) : m === dz1 ? new V(0, 0, 1) : new V(0, -1, 0);
        contacts.push({ p: c.clone(), n, d: Math.min(m, 0.5) });
      }
      // paredes de los modelos con colisión exacta
      for (const mc of g._meshColliders || []) {
        if (mc.h === h || mc.h.body) continue;
        const cl = mc.mc.closest(c.x, c.y, c.z, 0.05);
        if (!cl || cl.d < 1e-5) continue;
        const n = new V(c.x - cl.x, c.y - cl.y, c.z - cl.z).divideScalar(cl.d);
        if (Math.abs(n.y) > 0.6) continue;
        contacts.push({ p: c.clone(), n, d: 0.05 - cl.d });
      }
      // techo y paredes de las cuevas
      const CV = g.terrain.caves;
      if (CV?.columnAt(c.x, c.z) && CV.solidAt(c.x, c.y, c.z) && c.y > gr.y + 0.3) {
        const n = new V(b.x.x - c.x, b.x.y - c.y, b.x.z - c.z).normalize();
        contacts.push({ p: c.clone(), n, d: 0.05 });
      }
      // borde del mapa
      if (Math.abs(c.x) > this.half) contacts.push({ p: c.clone(), n: new V(-Math.sign(c.x), 0, 0), d: Math.abs(c.x) - this.half });
      if (Math.abs(c.z) > this.half) contacts.push({ p: c.clone(), n: new V(0, 0, -Math.sign(c.z)), d: Math.abs(c.z) - this.half });
    }
    for (const c of contacts) { c.r = new V().subVectors(c.p, b.x); c.k = b.kEff(c.r, c.n); }
  }

  _solveStatic(b, it) {
    const vp = _vp, t = _vt, list = b.contacts;
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      b.pointVel(c.r, vp);
      const vn = vp.dot(c.n);
      if (vn >= 0) continue;
      if (it === 0) b.impactMax = Math.max(b.impactMax || 0, -vn);
      const e = it === 0 && vn < -2 ? b.e : 0;
      const jn = -(1 + e) * vn / c.k;
      this._apply(b, c.n, jn, c.r);
      // rozamiento
      b.pointVel(c.r, vp);
      t.copy(vp).addScaledVector(c.n, -vp.dot(c.n));
      const vt = t.length();
      if (vt > 1e-4) {
        t.divideScalar(vt);
        const jt = Math.min(vt / b.kEff(c.r, t), b.mu * jn);
        this._apply(b, t, -jt, c.r);
      }
    }
  }
  _apply(b, dir, j, r) { if (b.sleep) return; b.v.addScaledVector(dir, j * b.invM); b.w.add(b.iinv(_c.crossVectors(r, dir).multiplyScalar(j), _d)); }

  // sacar de dentro (sin sumar dos veces lo mismo si varias esquinas empujan igual)
  _correct(b) {
    const corr = _corr.set(0, 0, 0);
    const list = b.contacts;
    if (list) for (let i = 0; i < list.length; i++) { const c = list[i]; const need = c.d - 0.004 - corr.dot(c.n); if (need > 0) corr.addScaledVector(c.n, need); }
    if (corr.lengthSq() > 0.16) corr.setLength(0.4);
    b.x.addScaledVector(corr, 0.8);
    this._impact(b, b.impactMax || 0);
  }

  _integrate(b, dt) {
    b.x.addScaledVector(b.v, dt);
    const w = b.w;
    _q.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(b.q);
    b.q.set(b.q.x + _q.x, b.q.y + _q.y, b.q.z + _q.z, b.q.w + _q.w).normalize();
    b.v.multiplyScalar(Math.exp(-0.05 * dt));
    b.w.multiplyScalar(Math.exp((b.contacts?.length || b.touching ? -1.6 : -0.2) * dt));
    b.touching = false;
    // límites de velocidad (que nada atraviese paredes)
    const vl = b.v.length(); if (vl > 60) b.v.multiplyScalar(60 / vl);
    const wl = b.w.length(); if (wl > 25) b.w.multiplyScalar(25 / wl);
  }

  _impact(b, speed) {
    const g = this.game;
    if (speed < 3.5 || g.time - b.soundT < 0.25) return;
    b.soundT = g.time;
    const d = g.p ? b.x.distanceTo(g.p.pos) : 0;
    if (d < 30) g.audio?.event('hit', { volume: clamp(speed / 14, 0.15, 0.8) * (1 - d / 30) });
    // un golpe muy fuerte daña lo que tiene vida
    if (speed > 9 && b.h.health > 0) b.h.damage((speed - 9) * Math.sqrt(b.mass) * 0.6);
  }

  // suelo bajo (x, z): terreno, cuevas, caminos, cimas de objetos estáticos y modelos (no los dinámicos)
  _ground(x, z, maxY, self) {
    const g = this.game, T = g.terrain;
    let y, fromTerrain = true;
    if (T.caves?.columnAt(x, z)) { y = T.groundAt(x, z, maxY - 0.45); fromTerrain = false; } else y = T.heightAt(x, z);
    for (const sf of g._surfaces(x, z)) if (sf.y <= maxY && sf.y > y) { y = sf.y; fromTerrain = false; }
    for (const c of g._colliders) {
      if (c.h === self || c.h.body) continue;
      const bx = c.box;
      if (x > bx.min.x && x < bx.max.x && z > bx.min.z && z < bx.max.z && bx.max.y <= maxY && bx.max.y > y) { y = bx.max.y; fromTerrain = false; }
    }
    for (const c of g._meshColliders || []) {
      if (c.h === self || c.h.body) continue;
      const gy = c.mc.groundBelow(x, z, maxY, y);
      if (gy > y) { y = gy; fromTerrain = false; }
    }
    let n = UP;
    if (fromTerrain) {
      const e = 0.5;
      n = _grN.set(T.heightAt(x - e, z) - T.heightAt(x + e, z), 2 * e, T.heightAt(x, z - e) - T.heightAt(x, z + e)).normalize();
    }
    this._grRes.y = y; this._grRes.n = n;
    return this._grRes;
  }

  // ---------- objetos dinámicos entre sí ----------
  _pairs() {
    const B = this.bodies, out = this._pairsOut;
    out.length = 0;
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      for (let j = i + 1; j < B.length; j++) {
        const b = B[j];
        if (a.sleep && b.sleep) continue;
        if (a.x.distanceToSquared(b.x) > (a.R + b.R) ** 2) continue;
        const n0 = out.length;
        this._boxBox(a, b, out);
        this._boxBox(b, a, out);
        if (out.length > n0) {
          a.touching = b.touching = true;
          // lo que estaba quieto solo se despierta si el otro llega con fuerza; si no, hace de suelo firme
          if (a.sleep && !b.sleep && (b.v.lengthSq() > 0.16 || b.w.lengthSq() > 0.25)) { a.wake(); if (a.contacts) a.contacts.length = 0; a.impactMax = 0; }
          if (b.sleep && !a.sleep && (a.v.lengthSq() > 0.16 || a.w.lengthSq() > 0.25)) { b.wake(); if (b.contacts) b.contacts.length = 0; b.impactMax = 0; }
          // los puntos de una misma pareja se reparten la corrección
          const k = out.length - n0;
          for (let q = n0; q < out.length; q++) out[q].shareN = k;
        }
      }
    }
    return out;
  }

  // puntos de A metidos en B → contactos
  _boxBox(A, B, out) {
    const qi = _qi.copy(B.q).invert();
    const dl = _dl.subVectors(A.x, B.x).applyQuaternion(qi);
    _ax[0].set(1, 0, 0).applyQuaternion(B.q); _ax[1].set(0, 1, 0).applyQuaternion(B.q); _ax[2].set(0, 0, 1).applyQuaternion(B.q);
    _aA[0].set(A.he.x, 0, 0).applyQuaternion(A.q); _aA[1].set(0, A.he.y, 0).applyQuaternion(A.q); _aA[2].set(0, 0, A.he.z).applyQuaternion(A.q);
    let k = 0, best = -1;
    for (let i = 0; i < 3; i++) {
      const extA = Math.abs(_aA[0].dot(_ax[i])) + Math.abs(_aA[1].dot(_ax[i])) + Math.abs(_aA[2].dot(_ax[i]));
      const r = Math.abs(dl.getComponent(i)) / (B.he.getComponent(i) + extA);
      if (r > best) { best = r; k = i; }
    }
    const sg = Math.sign(dl.getComponent(k)) || 1, hk = B.he.getComponent(k);
    const nBase = _ax[k].multiplyScalar(sg);                       // de B hacia A
    for (const c of A.pairPoints()) {
      if (!B.inside(c, 0.002)) continue;
      const l = _b.copy(c).sub(B.x).applyQuaternion(qi);
      const d = hk - sg * l.getComponent(k);
      if (d <= -0.002) continue;
      const n = nBase.clone();
      const ra = new V().subVectors(c, A.x), rb = new V().subVectors(c, B.x);
      out.push({ A, B, n, d: Math.min(d, 0.3), ra, rb, k: (A.sleep ? 0 : A.kEff(ra, n)) + (B.sleep ? 0 : B.kEff(rb, n)) });
    }
  }

  _solvePair(c, it) {
    const { A, B, n, ra, rb } = c;
    const rel = A.pointVel(ra, _vA).sub(B.pointVel(rb, _vB)).dot(n);
    if (rel >= 0 || c.k <= 0) return;
    const e = it === 0 && rel < -2 ? Math.min(A.e, B.e) : 0;
    const j = -(1 + e) * rel / c.k;
    this._apply(A, n, j, ra); this._apply(B, n, -j, rb);
    const t = A.pointVel(ra, _vA).sub(B.pointVel(rb, _vB));
    t.addScaledVector(n, -t.dot(n));
    const vt = t.length();
    if (vt > 1e-4) {
      t.divideScalar(vt);
      const jt = Math.min(vt / ((A.sleep ? 0 : A.kEff(ra, t)) + (B.sleep ? 0 : B.kEff(rb, t))), Math.min(A.mu, B.mu) * j);
      this._apply(A, t, -jt, ra); this._apply(B, t, jt, rb);
    }
    if (it === 0) A.impactMax = Math.max(A.impactMax || 0, -rel);
  }

  _correctPair(c) {
    const { A, B, n } = c;
    if (A.sleep && B.sleep) return;
    const d = Math.max(0, c.d - 0.004), wa = A.sleep ? 0 : B.sleep ? 1 : A.invM / (A.invM + B.invM);
    const share = 0.8 / Math.max(1, (c.shareN || 4) / 2);
    A.x.addScaledVector(n, d * wa * share);
    B.x.addScaledVector(n, -d * (1 - wa) * share);
  }

  // dormido: si le quitan lo que tenía debajo, se despierta y cae
  _checkSupport(b, dt) {
    b.supportT -= dt;
    if (b.supportT > 0) return;
    b.supportT = 0.4;
    const C = b.updateCorners();
    let low = C[0];
    for (const c of C) if (c.y < low.y) low = c;
    const gr = this._ground(low.x, low.z, low.y + 0.3, b.h);
    if (low.y - gr.y < 0.08) return;
    for (const o of this.bodies) if (o !== b && o.inside(low, 0.1)) return;
    b.wake();
  }

  // ---------- el jugador empuja al andar contra ellos ----------
  _player(dt) {
    const g = this.game, p = g.p;
    if (!p || g.vehicles?.driving || g.vehicles?.leaving) return;
    const mv = p.moveVel;
    if (!mv || mv.lengthSq() < 0.05) return;
    const cp = _cp, s = _ps, vb = _vb;
    for (const b of this.bodies) {
      const dx = b.x.x - p.pos.x, dz = b.x.z - p.pos.z;
      if (dx * dx + dz * dz > (b.R + p.radius + 0.4) ** 2) continue;
      s.set(p.pos.x, clamp(b.x.y, p.pos.y + 0.35, p.pos.y + p.height - 0.2), p.pos.z);
      b.closest(s, cp);
      if (cp.y >= p.pos.y + p.height || cp.y < p.pos.y + 0.12) continue;   // está encima o debajo
      const hx = cp.x - p.pos.x, hz = cp.z - p.pos.z, hd = Math.hypot(hx, hz);
      if (hd > p.radius + 0.25) continue;
      const n = hd > 1e-3 ? _pn.set(hx / hd, 0, hz / hd) : _pn.set(mv.x, 0, mv.z).normalize();
      const want = mv.x * n.x + mv.z * n.z;
      if (want <= 0.2) continue;
      const r = _pr.subVectors(cp, b.x);
      const rel = want - b.pointVel(r, vb).dot(n);
      if (rel <= 0) continue;
      // fuerza de una persona: lo ligero sale disparado, lo pesado apenas se mueve
      const j = Math.min(rel / b.kEff(r, n), 2200 * dt);
      b.impulse(_tmpJ.copy(n).multiplyScalar(j), r);
    }
  }

  // ---------- el vehículo que conduces los arrolla ----------
  _vehicle(dt) {
    const g = this.game, a = g.vehicles?.active;
    if (!a) { this._vlp = null; return; }
    const o = a.h.object, pos = o.position;
    const vel = this._vlp ? _vvel.subVectors(pos, this._vlp).divideScalar(Math.max(dt, 1e-4)) : _vvel.set(0, 0, 0);
    (this._vlp ??= new V()).copy(pos);
    if (vel.lengthSq() < 0.25) return;
    const mveh = vehicleMass(a.def), rad = a.def.radius || 2;
    const rv = clamp(rad * 0.5, 0.7, 1.6);
    const fwd = _fwd.set(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    const hy = Math.min(1.2, a.def.camHeight * 0.35 || 0.8);
    _vs[0].copy(pos).addScaledVector(fwd, rad * -0.55); _vs[0].y += hy;
    _vs[1].copy(pos); _vs[1].y += hy;
    _vs[2].copy(pos).addScaledVector(fwd, rad * 0.55); _vs[2].y += hy;
    const cp = _cp, vb = _vb;
    for (const b of this.bodies) {
      if (b.x.distanceToSquared(pos) > (b.R + rad + 1) ** 2) continue;
      for (let si = 0; si < 3; si++) {
        const s = _vs[si];
        b.closest(s, cp);
        const dv = _dv.subVectors(cp, s), d = dv.length();
        if (d >= rv) continue;
        const n = d > 1e-3 ? _pn.copy(dv).divideScalar(d) : _pn.copy(fwd);
        const r = _pr.subVectors(cp, b.x);
        const rel = vel.dot(n) - b.pointVel(r, vb).dot(n);
        if (rel > 0) {
          const j = rel * (1 + b.e * 0.5) / (b.kEff(r, n) + 1 / mveh);
          b.impulse(_tmpJ.copy(n).multiplyScalar(j), r);
          // el vehículo pierde lo que le ha dado
          const loss = (j / mveh) * Math.max(0, n.dot(fwd));
          a.speed -= Math.sign(a.speed || 1) * loss;
          a.vel?.addScaledVector(n, -j / mveh);
          if (rel > 7) g.vehicles.crash(a.h, cp.clone(), rel * Math.min(1, b.mass / mveh) * 1.5, b.h);
          this._impact(b, rel);
        }
        b.x.addScaledVector(n, (rv - d) * 0.9);
      }
    }
  }
}
