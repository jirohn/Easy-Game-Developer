// Zonas de agarre por objeto: el jugador se engancha a un punto local del objeto con
// una mano (la más cercana si la zona admite las dos), la mano llega hasta el agarre y
// después recorre un rail de puntos con posición y rotación, como los railes de cámara.
import * as THREE from 'three';
import { rideBones, twoBoneIK } from './VehicleRide.js';

const V = THREE.Vector3;
const Q = THREE.Quaternion;
const clamp = THREE.MathUtils.clamp;
const MODES = new Set(['once', 'loop', 'pingpong']);
export const railMode = (g) => (MODES.has(g?.railMode) ? g.railMode : 'once');

// Punto de agarre en coordenadas del mundo (el punto se guarda local al objeto)
export function gripWorld(obj, grip, out = new V()) {
  obj?.updateMatrixWorld?.(true);
  out.fromArray(grip?.pos || [0, 0, 0]);
  return obj ? out.applyMatrix4(obj.matrixWorld) : out;
}

// Curva suave de los puntos del rail (Catmull-Rom, igual que los railes de cámara)
export function gripCurve(grip) {
  const pts = (grip?.rail || []).map((p) => new V().fromArray(p.pos || [0, 0, 0]));
  if (pts.length < 2) return new THREE.LineCurve3(pts[0] || new V(), pts[0] || new V());
  return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
}

const eulerQ = (rot) => new Q().setFromEuler(new THREE.Euler(rot?.[0] || 0, rot?.[1] || 0, rot?.[2] || 0, 'YXZ'));

// Posición local y rotación de la mano en un instante del rail
export function gripSample(grip, t, out = new V(), outQ = new Q(), obj = null) {
  const rail = grip?.rail || [];
  const u = clamp(t || 0, 0, 1);
  if (rail.length < 2) out.fromArray(grip?.pos || [0, 0, 0]);
  else gripCurve(grip).getPoint(u, out);
  if (rail.length === 1) outQ.copy(eulerQ(rail[0].rot));
  else if (rail.length > 1) {
    const f = u * (rail.length - 1);
    const i = Math.min(rail.length - 2, Math.floor(f));
    outQ.copy(eulerQ(rail[i].rot)).slerp(eulerQ(rail[i + 1].rot), f - i);
  } else outQ.identity();
  if (obj) {
    obj.updateMatrixWorld?.(true);
    out.applyMatrix4(obj.matrixWorld);
    outQ.premultiply(obj.getWorldQuaternion(new Q()));
  }
  return { pos: out, rot: outQ };
}

function handWorld(bones, side, out = new V()) {
  const arm = side === 'left' ? bones?.armL : bones?.armR;
  return arm?.[2]?.getWorldPosition?.(out) || null;
}

// Elige una mano; gana la que esté más cerca y nunca se usan las dos a la vez.
function pickHand(game, grip, point, bones) {
  if (grip.hand === 'left' || grip.hand === 'right') return grip.hand;
  const taken = new Set([...game._grips.values()].filter((s) => !s.done).map((s) => s.hand));
  const p = game.p;
  // El agarre a la derecha del jugador se coge con la mano derecha, y a la
  // izquierda con la izquierda: así los brazos no se cruzan.
  const right = new V(-Math.cos(p.facing || 0), 0, Math.sin(p.facing || 0));
  const toGrip = point.clone().sub(p.pos);
  const gripRight = toGrip.dot(right) > 0;
  const preferred = gripRight ? 'right' : 'left';
  if (!taken.has(preferred)) return preferred;
  const other = preferred === 'right' ? 'left' : 'right';
  if (!taken.has(other)) return other;
  // si ambas están ocupadas no se puede agarrar ahora
  return null;
}

function fire(game, h, grip, when, side) {
  const data = { grip: grip.id, name: grip.name, object: h.name, hand: side, when };
  if (when === 'grab') {
    if (grip.trigger) game.story?.emit(grip.trigger, data);
    if (grip.actions?.length) game.story?.run(grip.actions, data);
    for (const s of h.scripts || []) s.call?.('onGrip', h, grip, side);
  } else {
    if (grip.endTrigger) game.story?.emit(grip.endTrigger, data);
    for (const s of h.scripts || []) s.call?.('onGripEnd', h, grip, side);
  }
}

// La mano ya ha llegado al punto: ahora empieza el recorrido del rail.
function startRail(game, h, g, st) {
  st.phase = 'rail';
  st.t = 0;
  st.dir = 1;
  st.done = false;
  st.ended = false;
  fire(game, h, g, 'grab', st.hand);
}

function finishRail(game, h, g, st) {
  if (!st.ended) {
    st.ended = true;
    fire(game, h, g, 'end', st.hand);
  }
  st.phase = 'done';
  st.done = true;
}

// Detección, llegada de la mano y avance del rail. Se llama antes de aplicar el IK.
export function updateGrips(game, dt) {
  const p = game.p;
  game._grips ??= new Map();
  if (!p || !game.playerRig || p.climb || game.vehicles?.driving || game.story?.cin || game.ended) {
    if (game._grips.size) for (const st of game._grips.values()) st.done = true;
    return;
  }
  game._gripBones ??= rideBones(game.playerRig);
  const bones = game._gripBones;
  const stepDt = dt || 0.016;
  const chest = new V(p.pos.x, p.pos.y + (p.height || 1.8) * 0.6, p.pos.z);
  const world = new V(), pos = new V(), quat = new Q();
  for (const h of game.handles) {
    if (h.destroyed || !h.data?.grips?.length) continue;
    for (const g of h.data.grips) {
      if (g.enabled === false) continue;
      const key = `${h.id}|${g.id}`;
      let st = game._grips.get(key);
      gripWorld(h.object, g, world);
      const near = world.distanceTo(chest) <= (g.reach || 1.8);
      if (!near) {
        // Al alejarse se suelta. En loop/pingpong el final llega aquí; en «una vez»
        // ya se habrá lanzado al terminar el rail.
        if (st) { if (!st.ended) finishRail(game, h, g, st); game._grips.delete(key); }
        continue;
      }
      if (!st) {
        if (g.oneShot && game._gripUsed?.has(key)) continue;
        const hand = pickHand(game, g, world, bones);
        if (!hand) continue;                       // las dos manos ya están ocupadas
        if ([...game._grips.values()].some((s) => s.hand === hand && !s.done)) continue;
        st = {
          h, g, hand, phase: 'reach', t: 0, dir: 1, reachT: 0, w: 0,
          done: false, ended: false, target: world.clone(), rot: new Q(),
        };
        game._grips.set(key, st);
        (game._gripUsed ??= new Set()).add(key);
      }
      if (st.phase === 'done') { st.target.copy(world); continue; }
      if (st.phase === 'hold') {
        // La mano se queda en el último punto del rail hasta soltarse o hasta
        // que pase el tiempo configurado.
        gripSample(g, 1, pos, quat, h.object);
        st.target.copy(pos);
        st.rot.copy(quat);
        const releaseOnEnd = g.releaseOnEnd !== false;
        const delay = Math.max(0, g.releaseDelay || 0);
        if (releaseOnEnd && st.holdT !== Infinity) {
          st.holdT += stepDt;
          if (st.holdT >= delay) finishRail(game, h, g, st);
        }
        continue;
      }
      if (st.phase === 'reach') {
        // La mano va primero al punto de agarre; el rail no empieza hasta tocarlo.
        st.target.copy(world);
        gripSample(g, 0, pos, quat, h.object);
        st.rot.copy(quat);
        const hand = handWorld(bones, st.hand);
        const tol = Math.max(0.12, (g.reach || 1.8) * 0.07);
        st.reachT += stepDt;
        if (bones.proc || !hand || hand.distanceTo(world) <= tol || st.reachT > 1.4) {
          startRail(game, h, g, st);
          // Sin rail solo hay llegada al punto: se avisa del agarre y del final.
          if ((g.rail || []).length < 2) finishRail(game, h, g, st);
        }
        continue;
      }
      const rail = g.rail || [];
      if (rail.length < 2) {
        st.phase = 'hold';
        st.holdT = (g.releaseOnEnd !== false) ? 0 : Infinity;
        st.t = 1;
        continue;
      }
      const step = stepDt / Math.max(0.05, g.duration || 1.2);
      const mode = railMode(g);
      if (mode === 'loop') {
        st.t += step;
        if (st.t >= 1) st.t -= Math.floor(st.t);
      } else if (mode === 'pingpong') {
        st.t += step * st.dir;
        if (st.t >= 1) { st.t = 1; st.dir = -1; }
        else if (st.t <= 0) { st.t = 0; st.dir = 1; }
      } else {
        st.t = Math.min(1, st.t + step);
        if (st.t >= 1) {
          st.t = 1;
          gripSample(g, 1, pos, quat, h.object);
          st.target.copy(pos);
          st.rot.copy(quat);
          // Si se suelta al terminar, espera los segundos configurados; si no,
          // se queda agarrado hasta que el jugador se aleje.
          st.phase = 'hold';
          st.holdT = (g.releaseOnEnd !== false) ? 0 : Infinity;
          continue;
        }
      }
      gripSample(g, st.t, pos, quat, h.object);
      st.target.copy(pos);
      st.rot.copy(quat);
    }
  }
}

// Mueve la mano del jugador a los puntos de agarre (IK de dos huesos + rotación)
export function applyGripIK(game, dt) {
  if (!game._grips?.size || !game.playerRig) return;
  const bones = game._gripBones ??= rideBones(game.playerRig);
  const p = game.p;
  const fwd = new V(Math.sin(p.facing || 0), 0, Math.cos(p.facing || 0));
  for (const st of game._grips.values()) {
    const active = st.phase !== 'done' && !st.done;
    st.w = THREE.MathUtils.lerp(st.w, active ? 1 : 0, 1 - Math.exp(-11 * (dt || 0.016)));
    const arm = st.hand === 'left' ? bones.armL : bones.armR;
    if (bones.proc) {
      if (arm) {
        const shoulderPos = arm.getWorldPosition(new V());
        const dir = st.target.clone().sub(shoulderPos);
        if (dir.lengthSq() > 1e-6) {
          dir.normalize();
          const parentQ = arm.parent ? arm.parent.getWorldQuaternion(new Q()) : new Q();
          const targetQ = parentQ.clone().invert().multiply(new Q().setFromUnitVectors(new V(0, -1, 0), dir));
          arm.quaternion.slerp(targetQ, st.w);
        }
      }
      continue;
    }
    if (!arm?.[0] || !arm[1] || !arm[2]) continue;
    const pole = st.target.clone().addScaledVector(fwd, -0.45).add(new V(0, -0.5, 0));
    twoBoneIK(arm[0], arm[1], arm[2], st.target, pole, st.w);
    // la rotación del punto del rail se aplica a la mano (en coordenadas del mundo)
    const parentQ = arm[2].parent ? arm[2].parent.getWorldQuaternion(new Q()) : new Q();
    arm[2].quaternion.slerp(parentQ.invert().multiply(st.rot), st.w);
  }
}

export function releaseGrips(game) {
  if (game._grips) game._grips.clear();
  if (game._gripUsed) game._gripUsed.clear();
  game._gripBones = null;
}
