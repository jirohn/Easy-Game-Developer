// Movimientos avanzados del jugador: animaciones de movimiento con variantes (estrafe, giros, armas, nadar),
// trepar bordes (y salir del agua) con IK de manos, agarrarse a la orilla nadando y salto de cabeza al agua.
import * as THREE from 'three';
import { rideBones, twoBoneIK } from './VehicleRide.js';

const V = THREE.Vector3;
export const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const best = (A, ...names) => (A.best ? A.best(...names) : names.find((n) => A.has?.(n)) || names[names.length - 1]);

// ---------- Movimiento: qué animación toca ----------
// st: { moving, running, swimming, onGround, armed: null|'melee'|'gun', side: null|'R'|'L', back, turn: velocidad de giro }
export function locomotion(A, st) {
  const turnDir = st.turn > 0 ? 'L' : 'R';
  const turning = Math.abs(st.turn) > 0.5;
  if (st.swimming) {
    if (st.moving) return st.side ? [best(A, `swim_strafe_${st.side}`, 'swim', 'walk'), 1] : [best(A, 'swim', 'walk'), st.back ? -1 : 1];
    return [turning ? best(A, `swim_turn_${turnDir}`, 'swim_idle', 'idle') : best(A, 'swim_idle', 'idle'), 1];
  }
  if (!st.onGround) return ['jump', 1];
  // 🧎 agachado: andar agachado (adelante / atrás / de lado) y girar agachado; si faltan, las normales
  if (st.crouch && A.has('crouch_idle')) {
    if (st.moving) {
      if (st.side && A.has(`crouch_strafe_${st.side}`)) return [`crouch_strafe_${st.side}`, 1];
      if (st.back && A.has('crouch_back')) return ['crouch_back', 1];
      return [best(A, 'crouch_walk', 'walk'), st.back ? -1 : 1];
    }
    return [turning ? best(A, `crouch_turn_${turnDir}`, 'crouch_idle') : 'crouch_idle', 1];
  }
  if (st.moving) {
    const base = st.running ? best(A, st.armed === 'gun' ? 'run_gun' : st.armed === 'melee' ? 'run_melee' : 'run', 'run') : 'walk';
    if (st.side) return [best(A, `${st.running ? 'run' : 'walk'}_strafe_${st.side}`, st.running ? `walk_strafe_${st.side}` : null, base), 1];
    // cambio de dirección brusco corriendo: girar corriendo (si la hay)
    if (st.running && Math.abs(st.turn) > 2.6) return [best(A, `run_turn_${turnDir}`, base), 1];
    return [base, st.back ? -1 : 1];
  }
  // girar en el sitio: solo con autogiro (el personaje gira con la cámara)
  return [turning && st.idleTurn ? best(A, `idle_turn_${turnDir}`, 'idle') : 'idle', 1];
}

// ---------- Movimiento mezclado (como un «blend tree»): adelante/atrás, estrafe y giro a la vez ----------
// st además lleva lx, lz: dirección del movimiento respecto a donde mira el personaje (derecha, delante).
// Devuelve { nombre: { w: peso, ts: velocidad (negativa = hacia atrás) } } o null si no se puede mezclar.
export function locomotionBlend(A, st) {
  if (!A.blendTo || !st.onGround && !st.swimming) return null;
  const W = {};
  const add = (n, w, ts = 1) => { if (!n || !A.has(n) || w <= 0.001) return; const o = (W[n] ??= { w: 0, ts }); o.w += w; o.ts = ts; };
  const turnDir = st.turn > 0 ? 'L' : 'R';
  const lx = st.lx ?? 0, lz = st.lz ?? 1;
  if (st.swimming) {
    if (st.moving) {
      const tw = A.has(`swim_turn_${turnDir}`) ? Math.min(0.45, Math.max(0, (Math.abs(st.turn) - 0.5) / 3)) : 0;
      const side = A.has(`swim_strafe_${lx > 0 ? 'R' : 'L'}`) ? lx * lx : 0;
      add(best(A, 'swim', 'walk'), (1 - side) * (1 - tw), lz < -0.3 ? -1 : 1);
      add(`swim_strafe_${lx > 0 ? 'R' : 'L'}`, side * (1 - tw));
      add(`swim_turn_${turnDir}`, tw);
    } else {
      const tw = A.has(`swim_turn_${turnDir}`) ? Math.min(1, Math.max(0, (Math.abs(st.turn) - 0.3) / 1.5)) : 0;
      add(best(A, 'swim_idle', 'idle'), 1 - tw);
      add(`swim_turn_${turnDir}`, tw);
    }
    return Object.keys(W).length ? W : null;
  }
  if (st.crouch && A.has('crouch_idle')) {
    if (st.moving) {
      const sideName = A.has(`crouch_strafe_${lx > 0 ? 'R' : 'L'}`) ? `crouch_strafe_${lx > 0 ? 'R' : 'L'}` : '';
      const turnName = `crouch_turn_${turnDir}`;
      const tw = A.has(turnName) ? Math.min(0.35, Math.max(0, (Math.abs(st.turn) - 0.6) / 3)) : 0;
      const ws = sideName ? lx * lx : 0;
      const backs = lz < -0.1 && A.has('crouch_back');
      add(backs ? 'crouch_back' : best(A, 'crouch_walk', 'walk'), (1 - ws) * (1 - tw), lz < -0.1 && !backs ? -1 : 1);
      add(sideName, ws * (1 - tw));
      add(turnName, tw);
    } else {
      const tw = A.has(`crouch_turn_${turnDir}`) ? Math.min(1, Math.max(0, (Math.abs(st.turn) - 0.3) / 1.4)) : 0;
      add('crouch_idle', 1 - tw);
      add(`crouch_turn_${turnDir}`, tw);
    }
    return Object.keys(W).length ? W : null;
  }
  if (st.moving) {
    const run = st.running;
    const base = run ? best(A, st.armed === 'gun' ? 'run_gun' : st.armed === 'melee' ? 'run_melee' : 'run', 'run', 'walk') : 'walk';
    const sideName = best(A, `${run ? 'run' : 'walk'}_strafe_${lx > 0 ? 'R' : 'L'}`, run ? `walk_strafe_${lx > 0 ? 'R' : 'L'}` : null, '');
    const turnName = run ? `run_turn_${turnDir}` : `idle_turn_${turnDir}`;
    // girar mientras anda/corre: se mezcla el giro encima (más cuanto más rápido gira)
    const tw = A.has(turnName) ? Math.min(run ? 0.5 : 0.35, Math.max(0, (Math.abs(st.turn) - 0.6) / 3)) : 0;
    const ws = sideName && A.has(sideName) ? lx * lx : 0;   // de lado
    add(base, (1 - ws) * (1 - tw), lz < -0.1 ? -1 : 1);       // delante o (al revés) hacia atrás
    add(sideName, ws * (1 - tw));
    add(turnName, tw);
    return Object.keys(W).length ? W : null;
  }
  // quieto: reposo y, con autogiro, el giro en el sitio mezclado según lo rápido que gira
  const tw = st.idleTurn && A.has(`idle_turn_${turnDir}`) ? Math.min(1, Math.max(0, (Math.abs(st.turn) - 0.3) / 1.4)) : 0;
  add('idle', 1 - tw);
  add(`idle_turn_${turnDir}`, tw);
  return Object.keys(W).length ? W : null;
}

// ---------- Bordes (muros, rocas, orillas, cualquier cosa sólida) ----------
// Busca un borde delante: desde la altura fromY, algo que suba entre minUp y maxUp, con sitio encima para estar de pie
export function findLedge(g, pos, yaw, { fromY = pos.y, minUp = 0.9, maxUp = 2.3, reach = 1.0, radius = 0.3 } = {}) {
  const fwd = new V(Math.sin(yaw), 0, Math.cos(yaw)), right = new V(-Math.cos(yaw), 0, Math.sin(yaw));
  const top = (d) => g.groundBelow(pos.x + fwd.x * d, pos.z + fwd.z * d, fromY + maxUp + 0.25);
  let prev = radius * 0.5, hit = -1;
  for (let d = radius; d <= reach + 1e-6; d += 0.1) {
    const y = top(d);
    if (y - fromY >= minUp) { hit = d; break; }
    prev = d;
  }
  if (hit < 0) return null;
  // borde exacto (entre el último punto bajo y el primero alto)
  let a = prev, b = hit;
  for (let i = 0; i < 5; i++) { const m = (a + b) / 2; if (top(m) - fromY >= minUp) b = m; else a = m; }
  const y = top(b + 0.12);
  const up = y - fromY;
  if (up < minUp || up > maxUp) return null;
  // sitio para quedarse de pie arriba (nada más alto justo encima) y suelo más o menos llano
  const stand = b + 0.45;
  const ys = g.groundBelow(pos.x + fwd.x * stand, pos.z + fwd.z * stand, y + 2.1);
  if (ys < y - 0.35 || ys > y + 0.7 || ys - fromY > maxUp + 0.4) return null;   // llano o subiendo un poco (orillas redondeadas)
  return {
    y, d: b, fwd, right,
    edge: new V(pos.x + fwd.x * b, y, pos.z + fwd.z * b),
    top: new V(pos.x + fwd.x * stand, ys, pos.z + fwd.z * stand),
  };
}

// ---------- IK de las manos en el borde ----------
export function handsOnLedge(rig, bones, ledge, wL, wR) {
  if (!ledge || (wL <= 0 && wR <= 0)) return;
  const up = new V(0, 1, 0);
  if (bones.proc) {
    // personaje de piezas: brazos arriba hacia delante
    if (bones.armL) bones.armL.rotation.x = THREE.MathUtils.lerp(bones.armL.rotation.x, -2.7, wL);
    if (bones.armR) bones.armR.rotation.x = THREE.MathUtils.lerp(bones.armR.rotation.x, -2.7, wR);
    return;
  }
  const spread = 0.22;
  for (const [arm, w, s] of [[bones.armL, wL, -1], [bones.armR, wR, 1]]) {
    if (!arm?.[0] || w <= 0) continue;
    const target = ledge.edge.clone().addScaledVector(ledge.right, spread * s).addScaledVector(ledge.fwd, 0.06).addScaledVector(up, 0.03);
    const sh = arm[0].getWorldPosition(new V());
    const pole = sh.clone().addScaledVector(ledge.right, 0.5 * s).addScaledVector(up, -0.4).addScaledVector(ledge.fwd, -0.3);
    twoBoneIK(arm[0], arm[1], arm[2], target, pole, w);
  }
}

// ---------- Trepar ----------
export function startClimb(game, ledge, { water = false } = {}) {
  const p = game.p, A = game.playerAnim;
  const has = A.has?.('climb');
  const clipDur = has ? (A.clips?.climb?.duration || 1.2) : 0;
  const up = ledge.y - p.pos.y;
  const dur = has ? Math.min(2.6, Math.max(0.7, clipDur)) : 0.55 + Math.min(0.6, up * 0.3);
  // el cuerpo queda pegado a la pared (no dentro)
  const start = ledge.edge.clone().addScaledVector(ledge.fwd, -0.36); start.y = p.pos.y;
  p.climb = { t: 0, dur, from: p.pos.clone(), start, ledge, water, bones: rideBones(game.playerRig) };
  p.vel.set(0, 0, 0);
  p.facing = Math.atan2(ledge.fwd.x, ledge.fwd.z);
  if (has) A.play('climb', { force: true, restart: true, speed: clipDur / dur });
  else A.play('jump', { force: true, restart: true });
  if (water) { game.audio?.event('splash'); game.terrain.water?.splash?.(p.pos.x, p.pos.z, { size: 0.5, mass: 30, speed: 2 }); }
}

// devuelve true mientras dure
export function updateClimb(game, dt) {
  const p = game.p, c = p.climb;
  if (!c) return false;
  c.t += dt;
  const u = Math.min(1, c.t / c.dur);
  const L = c.ledge;
  // 1) se acerca a la pared y sube hasta el borde · 2) pasa por encima y se pone de pie
  const k1 = smooth(u / 0.6), k2 = smooth((u - 0.55) / 0.45);
  const pos = c.from.clone().lerp(c.start, smooth(u / 0.25));
  pos.y = THREE.MathUtils.lerp(c.from.y, L.y, k1);
  if (k2 > 0) pos.lerp(L.top, k2);
  p.pos.copy(pos);
  if (u >= 1) {
    p.pos.copy(L.top);
    p.climb = null; p.onGround = true; p.swimming = false; p.diving = false; p.vel.set(0, 0, 0);
    game.playerAnim.play('idle', { force: true });
    return false;
  }
  return true;
}

// manos en el borde mientras se trepa (se sueltan al final)
export function climbIK(game) {
  const c = game.p.climb;
  if (!c) return;
  const u = c.t / c.dur;
  const w = u < 0.12 ? smooth(u / 0.12) : 1 - smooth((u - 0.6) / 0.25);
  handsOnLedge(game.playerRig, c.bones, c.ledge, w, w);
}

// ---------- Salto de cabeza ----------
// ¿El salto acaba en agua profunda? (simula la trayectoria)
export function landsInWater(game, pos, vel) {
  const T = game.terrain, G = 22;
  const x0 = pos.x, y0 = pos.y, z0 = pos.z;
  for (let t = 0.05; t < 2.5; t += 0.05) {
    const x = x0 + vel.x * t, z = z0 + vel.z * t, y = y0 + vel.y * t - 0.5 * G * t * t;
    const liq = T.liquidAt(x, z);
    const floor = T.heightAt(x, z);
    const surf = liq ? T.heightAt(x, z, { liquidSurface: true }) : -Infinity;
    if (y <= Math.max(floor, surf)) {
      if (liq && !liq.damage && surf - floor > 1.5 && surf > floor && y <= surf + 0.01) return { x, z, surf, floor };
      return null;
    }
    // choca contra algo sólido por el camino
    if (game.groundBelow(x, z, y + 0.3) > y) return null;
  }
  return null;
}

export function startDive(game) {
  const p = game.p, A = game.playerAnim;
  p.dive = { phase: 'air', t: 0 };
  A.play(best(A, 'dive', 'jump'), { force: true, restart: true });
}

// Inclinación del cuerpo durante el salto de cabeza (gira sobre el centro del cuerpo)
export function applyPitch(game, dt) {
  const p = game.p, root = game.playerRig.root;
  let target = 0;
  const d = p.dive;
  if (d) {
    const hs = Math.hypot(p.moveVel?.x || 0, p.moveVel?.z || 0);
    if (d.phase === 'air') target = Math.min(2.5, Math.max(0.25, Math.atan2(-p.vel.y + 3, Math.max(0.5, hs)) + 0.35));
    else if (d.phase === 'under') target = 1.75;
    else target = THREE.MathUtils.lerp(1.4, 0.15, Math.min(1, d.t / 1.2));
  }
  p.pitch = THREE.MathUtils.lerp(p.pitch || 0, target, 1 - Math.exp(-(d ? 7 : 5) * dt));
  root.rotation.order = 'YXZ';
  root.rotation.x = p.pitch;
  // gira sobre el centro del cuerpo, no sobre los pies
  if (Math.abs(p.pitch) > 1e-3) {
    const h = p.height * 0.5;
    const c = new V(0, h, 0), r = c.clone().applyEuler(new THREE.Euler(p.pitch, root.rotation.y, 0, 'YXZ'));
    root.position.y += h - r.y;
    root.position.x -= r.x; root.position.z -= r.z;
  }
}
