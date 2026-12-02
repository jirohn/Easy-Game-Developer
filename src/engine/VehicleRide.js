// Personajes dentro de los vehículos: asientos, entrar por la puerta, sentarse y agarrar el volante.
// Con animación «Sentado» / «Entrar al vehículo» se usan; si no hay, se hace con IK (cinemática inversa):
// caderas en el asiento, pies al suelo del coche y manos en el volante. Con animación, el IK se puede activar con fuerza.
import * as THREE from 'three';
import { boneKey } from './ModelSystem.js';

const V = THREE.Vector3;

// Asientos por defecto de cada vehículo (coordenadas del vehículo: mira hacia +Z, su izquierda es +X)
export const DEFAULT_RIDE = {
  car: { seats: [{ name: 'Conductor', pos: [0.4, 0.62, -0.45], yaw: 0, driver: true, door: [1.45, 0, -0.35] }, { name: 'Copiloto', pos: [-0.4, 0.62, -0.45], yaw: 0, door: [-1.45, 0, -0.35] }], wheel: { pos: [0.4, 1.1, 0.0], radius: 0.17, tilt: 60 } },
  buggy: { seats: [{ name: 'Conductor', pos: [0, 0.92, -0.35], yaw: 0, driver: true, door: [1.3, 0, -0.3] }], wheel: { pos: [0, 1.2, 0.12], radius: 0.17, tilt: 55 } },
  boat: { seats: [{ name: 'Piloto', pos: [0, 0.78, -0.75], yaw: 0, driver: true, door: [1.4, 0, -0.75] }], wheel: { pos: [0, 1.08, -0.25], radius: 0.18, tilt: 50 } },
  helicopter: { seats: [{ name: 'Piloto', pos: [0.32, 0.95, 0.55], yaw: 0, driver: true, door: [1.6, 0, 0.5] }], wheel: { pos: [0.32, 1.05, 0.95], radius: 0.12, tilt: 80 } },
  plane: { seats: [{ name: 'Piloto', pos: [0, 1.05, 0.2], yaw: 0, driver: true, door: [1.4, 0, 0.2] }], wheel: { pos: [0, 1.3, 0.6], radius: 0.15, tilt: 75 } },
};
export const DEFAULT_IK = { hands: true, handsW: 1, legs: true, legsW: 1, hips: true, hipsW: 1, enterTime: 1.1,
  // bajar tiene su propio tiempo; «ajustar» estira o encoge la animación a ese tiempo (si no, se usa lo que dura)
  exitTime: 1.1, enterFit: false, exitFit: false,
  // con animación: entre qué momentos (0..1) el cuerpo pasa de la puerta al asiento (y el IK del asiento entra), y al revés al bajar
  enterFrom: 0.1, enterTo: 0.8, exitFrom: 0.2, exitTo: 0.85, exitHands: 0.3 };
const RIDE_KEYS = ['enterTime', 'exitTime', 'enterFit', 'exitFit', 'enterFrom', 'enterTo', 'exitFrom', 'exitTo', 'exitHands'];
// IK de un asiento + los tiempos de entrar/bajar del vehículo
export const seatIK = (cfg, seat) => ({ ...seat.ik, ...Object.fromEntries(RIDE_KEYS.map((k) => [k, cfg.ik[k]])) });
// lado del vehículo por el que se entra a este asiento (la puerta): 'left' | 'right'
export const seatSide = (seat) => seat.side || ((seat.door?.[0] ?? 1) >= 0 ? 'left' : 'right');
// animación de entrar/bajar del lado del asiento (la del otro lado se hace en espejo); si no, la normal
export function rideAnim(A, base, seat) {
  const n = base + '_' + (seatSide(seat) === 'left' ? 'L' : 'R');
  return A?.has?.(n) ? n : A?.has?.(base) ? base : null;
}
export function rideTiming(A, name, cfg, mode) {
  const T = mode === 'enter' ? cfg.ik.enterTime : (cfg.ik.exitTime ?? cfg.ik.enterTime);
  const fit = mode === 'enter' ? cfg.ik.enterFit : cfg.ik.exitFit;
  const clipD = name ? (A.clips?.[name]?.duration || T) : T;
  if (!name) return { dur: T, speed: 1 };
  return fit ? { dur: T, speed: clipD / Math.max(0.05, T) } : { dur: clipD, speed: 1 };
}
// IK de cada asiento: el conductor lleva las manos al volante; los pasajeros a sus propios puntos (posturas)
export const DEFAULT_SEAT_IK = { hands: true, handsW: 1, legs: true, legsW: 1, hips: true, hipsW: 1 };

// puntos por defecto de manos y pies de un asiento (coordenadas del vehículo)
export function seatTargets(seat) {
  const a = ((seat.yaw || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const R = ([x, y, z]) => [seat.pos[0] + x * c + z * s, seat.pos[1] + y, seat.pos[2] - x * s + z * c].map((v) => Math.round(v * 1000) / 1000);
  const ik = seat.ik || {};
  return {
    handL: ik.handL || R([0.16, 0.08, 0.34]), handR: ik.handR || R([-0.16, 0.08, 0.34]),
    footL: ik.footL || R([0.12, -0.34, 0.55]), footR: ik.footR || R([-0.12, -0.34, 0.55]),
  };
}

// Configuración de un tipo de vehículo (la del proyecto encima de la de por defecto)
export function rideConfig(project, kind) {
  const d = DEFAULT_RIDE[kind] || DEFAULT_RIDE.car;
  const own = project?.vehicleRide?.[kind] || {};
  const gik = { ...DEFAULT_IK, ...(own.ik || {}) };
  return {
    seats: (own.seats || d.seats).map((s) => ({ ...s, ik: { ...DEFAULT_SEAT_IK, ...(s.driver && own.ik ? own.ik : {}), ...(s.ik || {}) } })),
    wheel: { ...d.wheel, ...(own.wheel || {}) },
    ik: gik,
    lights: { ...(own.lights || {}) },
  };
}

// ---------- Huesos del personaje ----------
export function rideBones(rig) {
  if (!rig.isModel) {
    const P = rig.parts || {};
    return { proc: true, hips: P.hips, legL: P.legL, legR: P.legR, armL: P.armL, armR: P.armR, torso: P.torso };
  }
  const m = new Map();
  rig.root.traverse((o) => { if (o.isBone) { const k = boneKey(o.name); if (!m.has(k)) m.set(k, o); } });
  const g = (k) => m.get(k) || null;
  return {
    proc: false, hips: g('hips'),
    legL: [g('leftupleg'), g('leftleg'), g('leftfoot')], legR: [g('rightupleg'), g('rightleg'), g('rightfoot')],
    armL: [g('leftarm'), g('leftforearm'), g('lefthand')], armR: [g('rightarm'), g('rightforearm'), g('righthand')],
  };
}

const wp = (o) => o.getWorldPosition(new V());

// gira un hueso (en el mundo) para que la dirección "from" pase a apuntar a "to"; w = fuerza
function aimBone(bone, from, to, w) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const local = parent.invert().multiply(q.multiply(world));
  bone.quaternion.slerp(local, w);
  bone.updateMatrixWorld(true);
}

// IK de dos huesos (brazo o pierna): a = hombro/cadera, b = codo/rodilla, c = mano/pie
export function twoBoneIK(a, b, c, target, pole, w = 1) {
  if (!a || !b || !c || w <= 0) return;
  a.updateMatrixWorld(true);
  const pa = wp(a), pb = wp(b), pc = wp(c);
  const la = pa.distanceTo(pb), lb = pb.distanceTo(pc);
  const toT = target.clone().sub(pa);
  const d = Math.min(la + lb - 1e-4, Math.max(Math.abs(la - lb) + 1e-4, toT.length()));
  const dir = toT.normalize();
  // plano de la articulación: hacia el polo (rodilla hacia delante, codo hacia abajo/atrás)
  const pv = pole.clone().sub(pa);
  const n = pv.addScaledVector(dir, -pv.dot(dir));
  if (n.lengthSq() < 1e-8) n.copy(pb.clone().sub(pa)).addScaledVector(dir, -pb.clone().sub(pa).dot(dir));
  n.normalize();
  const cosA = Math.min(1, Math.max(-1, (la * la + d * d - lb * lb) / (2 * la * d)));
  const A = Math.acos(cosA);
  const elbow = pa.clone().addScaledVector(dir, Math.cos(A) * la).addScaledVector(n, Math.sin(A) * la);
  const end = pa.clone().addScaledVector(dir, d);
  aimBone(a, pb.clone().sub(pa), elbow.clone().sub(pa), w);
  const pb2 = wp(b), pc2 = wp(c);
  aimBone(b, pc2.clone().sub(pb2), end.clone().sub(pb2), w);
}

// Puntos del vehículo en el mundo
export function seatWorld(vehicleObj, cfg, seat) {
  vehicleObj.updateMatrixWorld(true);
  const q = vehicleObj.getWorldQuaternion(new THREE.Quaternion());
  const L = (a) => vehicleObj.localToWorld(new V().fromArray(a));
  const yawQ = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), ((seat.yaw || 0) * Math.PI) / 180);
  const rot = q.clone().multiply(yawQ);
  const fwd = new V(0, 0, 1).applyQuaternion(rot), left = new V(1, 0, 0).applyQuaternion(rot), up = new V(0, 1, 0).applyQuaternion(q);
  const w = cfg.wheel;
  const wc = L(w.pos);
  // plano del volante: inclinado (tilt) respecto a la vertical, mirando al conductor
  const tilt = ((w.tilt ?? 60) * Math.PI) / 180;
  const wUp = up.clone().multiplyScalar(Math.sin(tilt)).addScaledVector(fwd, -Math.cos(tilt)).normalize();
  const T = seatTargets(seat);
  return { pos: L(seat.pos), door: L(seat.door || [1.4, 0, 0]), rot, fwd, left, up, wheel: wc, wheelLeft: left.clone(), wheelUp: wUp, wheelR: w.radius ?? 0.18,
    driver: !!seat.driver, handL: L(T.handL), handR: L(T.handR), footL: L(T.footL), footR: L(T.footR), customFeet: !!(seat.ik?.footL || seat.ik?.footR) };
}

// Coloca al personaje sentado. k = 0..1 (para la transición al entrar), sitAnim: tiene animación de sentado
export function poseSeated(rig, bones, S, ik, { sitAnim = false, handsOn = 1 } = {}) {
  const root = rig.root;
  root.quaternion.copy(S.rot);
  root.updateMatrixWorld(true);
  const hipsW = sitAnim ? ik.hipsW * (ik.hips ? 1 : 0) : 1;
  const legsW = sitAnim ? (ik.legs ? ik.legsW : 0) : 1;
  const handsW = (sitAnim ? (ik.hands ? ik.handsW : 0) : (ik.hands ? Math.max(ik.handsW, 0.001) : 0)) * handsOn;
  if (bones.proc) {
    // personaje por piezas: piernas hacia delante, brazos al volante
    const b = bones;
    if (b.legL) b.legL.rotation.x = -1.4 * (sitAnim ? legsW : 1);
    if (b.legR) b.legR.rotation.x = -1.4 * (sitAnim ? legsW : 1);
    // cadera en el asiento
    root.position.copy(S.pos);
    root.updateMatrixWorld(true);
    const hw = wp(b.hips);
    root.position.add(S.pos.clone().sub(hw));
    root.updateMatrixWorld(true);
    for (const [arm, side] of [[b.armL, 1], [b.armR, -1]]) {
      if (!arm || handsW <= 0) continue;
      const target = S.driver ? S.wheel.clone().addScaledVector(S.wheelLeft, side * S.wheelR * 0.9) : (side > 0 ? S.handL : S.handR).clone();
      const sh = wp(arm);
      const down = new V(0, -1, 0).applyQuaternion(arm.getWorldQuaternion(new THREE.Quaternion()));
      aimBone(arm, down, target.sub(sh), handsW);
    }
    return;
  }
  const b = bones;
  // cadera en el asiento
  root.position.copy(S.pos);
  root.updateMatrixWorld(true);
  // (la cadera siempre se pone en el asiento; con IK de cadera desactivado se respeta la altura de la animación)
  if (b.hips) {
    const hw = wp(b.hips);
    const off = S.pos.clone().sub(hw);
    if (sitAnim && !(hipsW > 0)) off.addScaledVector(S.up, -off.dot(S.up));
    root.position.add(off);
    root.updateMatrixWorld(true);
  }
  // piernas: pies en el suelo del vehículo, rodillas hacia delante y arriba
  if (legsW > 0) {
    for (const [leg, side] of [[b.legL, 1], [b.legR, -1]]) {
      if (!leg[0]) continue;
      const hipP = wp(leg[0]);
      // pies: los puntos del asiento (postura) o delante, apoyados en el suelo del vehículo
      const foot = S.customFeet || !S.driver ? (side > 0 ? S.footL : S.footR).clone() : hipP.clone().addScaledVector(S.fwd, 0.55).addScaledVector(S.up, -0.34).addScaledVector(S.left, side * 0.04);
      const knee = hipP.clone().addScaledVector(S.fwd, 1).addScaledVector(S.up, 0.6);
      twoBoneIK(leg[0], leg[1], leg[2], foot, knee, legsW);
    }
  }
  // manos en el volante
  if (handsW > 0) {
    for (const [arm, side] of [[b.armL, 1], [b.armR, -1]]) {
      if (!arm[0]) continue;
      const target = S.driver ? S.wheel.clone().addScaledVector(S.wheelLeft, side * S.wheelR * 0.95).addScaledVector(S.wheelUp, S.wheelR * 0.25) : (side > 0 ? S.handL : S.handR).clone();
      const elbow = wp(arm[0]).addScaledVector(S.up, -0.6).addScaledVector(S.left, side * 0.35).addScaledVector(S.fwd, -0.2);
      twoBoneIK(arm[0], arm[1], arm[2], target, elbow, handsW);
    }
  }
}

// Transición al entrar: de la puerta al asiento (agachándose), u = 0..1
export function poseEntering(rig, bones, S, ik, u, { enterAnim = false, sitAnim = false } = {}) {
  const root = rig.root;
  const e = u * u * (3 - 2 * u);
  if (u < 0.35 && !enterAnim) {
    // de pie junto a la puerta, mirando al asiento
    const k = u / 0.35;
    const toSeat = S.pos.clone().sub(S.door); toSeat.y = 0;
    const yaw = Math.atan2(toSeat.x, toSeat.z);
    root.position.copy(S.door);
    root.quaternion.setFromAxisAngle(new V(0, 1, 0), yaw).slerp(S.rot, k * 0.5);
    root.updateMatrixWorld(true);
    // manos hacia el marco de la puerta
    if (!bones.proc && ik.hands) {
      const frame = S.door.clone().lerp(S.pos, 0.6).addScaledVector(S.up, 1.25);
      twoBoneIK(bones.armL[0], bones.armL[1], bones.armL[2], frame, wp(bones.armL[0]).addScaledVector(S.up, -0.5), Math.sin(k * Math.PI) * 0.8);
    }
    return;
  }
  if (enterAnim) {
    // con animación: empieza de pie en la puerta (lo que haga la animación) y, entre «desde» y «hasta»,
    // pasa al asiento a la vez que entra el IK (cadera al asiento, manos al volante, pies)
    const toSeat = S.pos.clone().sub(S.door); toSeat.y = 0;
    root.position.copy(S.door);
    root.quaternion.setFromAxisAngle(new V(0, 1, 0), Math.atan2(toSeat.x, toSeat.z));
    root.updateMatrixWorld(true);
    const door = poseSnapshot(rig);
    const m = smooth((u - (ik.enterFrom ?? 0.1)) / Math.max(0.01, (ik.enterTo ?? 0.8) - (ik.enterFrom ?? 0.1)));
    poseSeated(rig, bones, S, ik, { sitAnim: true, handsOn: smooth(m * 1.4 - 0.4) });
    poseBlend(rig, door, m);
    return;
  }
  // se mete: el cuerpo pasa de la puerta al asiento y baja hasta sentarse
  const k = (u - 0.35) / 0.65;
  poseSeated(rig, bones, S, ik, { sitAnim, handsOn: Math.max(0, k * 1.4 - 0.4) });
  if (!enterAnim) {
    const target = root.position.clone();
    const start = S.door.clone();
    const mid = start.clone().lerp(target, 0.5); mid.y = Math.max(start.y, target.y) + 0.15;
    // curva: puerta → arriba → asiento
    const a = start.clone().lerp(mid, k), bq = mid.clone().lerp(target, k);
    root.position.copy(a.lerp(bq, k));
    root.updateMatrixWorld(true);
  }
}

// ---------- Fundidos entre posturas ----------
// Guarda la postura actual del personaje (raíz + todos los huesos) para fundirla con la siguiente
export function poseSnapshot(rig) {
  const parts = new Set(Object.values(rig.parts || {}));
  const list = [];
  rig.root.traverse((o) => { if (o !== rig.root && (o.isBone || parts.has(o))) list.push([o, o.quaternion.clone(), o.position.clone()]); });
  return { pos: rig.root.position.clone(), quat: rig.root.quaternion.clone(), list };
}
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
// w = 0 → postura guardada, 1 → postura nueva (la que ya tiene el personaje este fotograma)
export function poseBlend(rig, snap, w) {
  if (!snap || w >= 1) return;
  w = smooth(w);
  const root = rig.root, q = new THREE.Quaternion();
  root.position.lerpVectors(snap.pos, root.position.clone(), w);
  q.copy(root.quaternion); root.quaternion.copy(snap.quat).slerp(q, w);
  for (const [o, sq, sp] of snap.list) {
    q.copy(o.quaternion); o.quaternion.copy(sq).slerp(q, w);
    o.position.lerpVectors(sp, o.position.clone(), w);
  }
  root.updateMatrixWorld(true);
}

// orientación mirando hacia fuera del vehículo (del asiento a la puerta)
export function outwardYaw(S) {
  const d = S.door.clone().sub(S.pos); d.y = 0;
  return Math.atan2(d.x, d.z);
}

// De pie junto a la puerta (antes de entrar o después de bajar)
export function poseStanding(rig, S, { outward = true } = {}) {
  const d = S.door.clone().sub(S.pos); d.y = 0;
  const yaw = outward ? Math.atan2(d.x, d.z) : Math.atan2(-d.x, -d.z);
  rig.root.position.copy(S.door);
  rig.root.quaternion.setFromAxisAngle(new V(0, 1, 0), yaw);
  rig.root.updateMatrixWorld(true);
}

// Bajar del vehículo, u = 0..1. Sin animación: la entrada al revés. Con animación «Bajar»:
// empieza sentado (cadera en el asiento) y termina de pie en la puerta mirando hacia fuera.
export function poseLeaving(rig, bones, S, ik, u, { exitAnim = false, sitAnim = false } = {}) {
  if (!exitAnim) { poseEntering(rig, bones, S, ik, 1 - u, { enterAnim: false, sitAnim }); return; }
  const root = rig.root;
  // de pie en la puerta mirando hacia fuera con lo que haga la animación…
  root.position.copy(S.door);
  root.quaternion.setFromAxisAngle(new V(0, 1, 0), outwardYaw(S));
  root.updateMatrixWorld(true);
  const door = poseSnapshot(rig);
  // …y sentado con IK; entre «desde» y «hasta» pasa de uno a otro. Las manos sueltan el volante antes.
  const m = smooth((u - (ik.exitFrom ?? 0.2)) / Math.max(0.01, (ik.exitTo ?? 0.85) - (ik.exitFrom ?? 0.2)));
  const free = Math.max(0, 1 - u / Math.max(0.02, ik.exitHands ?? 0.3));
  poseSeated(rig, bones, S, { ...ik, handsW: (ik.handsW ?? 1) * free }, { sitAnim: true, handsOn: free });
  poseBlend(rig, door, 1 - m);
}
