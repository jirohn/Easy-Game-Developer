// Vehículos: terrestres (coche, buggy), acuáticos (lancha) y aéreos (helicóptero, avioneta).
// Se colocan en la Escena; en el juego se sube y se baja con E.
import * as THREE from 'three';
import { getGraphics } from './Graphics.js';
import { rideConfig, rideBones, seatWorld, poseSeated, poseEntering, poseLeaving, poseSnapshot, poseBlend, seatIK, rideAnim, rideTiming } from './VehicleRide.js';

const V = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// mode: ground | water | heli | plane
export const VEHICLE_KINDS = {
  car: { name: 'Coche', mode: 'ground', health: 250, deform: 0.7, color: '#d6332f', maxSpeed: 24, accel: 11, turn: 1.8, climb: 0.7, radius: 1.3, camDist: 8, camHeight: 1.6, grip: 6 , ram: 1, horn: 'b_horn' },
  buggy: { name: 'Buggy todoterreno', mode: 'ground', health: 320, deform: 0.5, color: '#f2a71b', maxSpeed: 19, accel: 14, turn: 2.3, climb: 1.2, radius: 1.2, camDist: 7.5, camHeight: 1.6, grip: 4 , ram: 1.5, horn: 'b_horn' },
  boat: { name: 'Lancha', mode: 'water', health: 200, deform: 0.5, color: '#f4f4f4', maxSpeed: 17, accel: 7, turn: 1.3, radius: 1.5, camDist: 9, camHeight: 1.8, grip: 1.5 , ram: 0.6, horn: 'b_horn_big' },
  helicopter: { name: 'Helicóptero', mode: 'heli', health: 220, deform: 0.6, color: '#2f6fd6', maxSpeed: 18, accel: 8, turn: 1.6, lift: 8, radius: 1.8, camDist: 11, camHeight: 2.4, grip: 2 , ram: 1, horn: 'b_horn' },
  plane: { name: 'Avioneta', mode: 'plane', health: 180, deform: 0.6, color: '#e8e8e8', maxSpeed: 42, accel: 9, turn: 1.0, takeoff: 17, radius: 2.2, camDist: 13, camHeight: 2.6, grip: 3 , ram: 2, horn: 'b_horn' },
};

export const VEHICLE_HELP = {
  ground: 'W acelerar · S frenar/marcha atrás · A/D girar · Espacio freno de mano · F claxon · L luces · E bajar',
  water: 'W acelerar · S atrás · A/D girar · F bocina · L luces · E bajar (solo navega por el agua)',
  heli: 'Shift más gas · Ctrl menos gas (50 % = flotar) · W/S morro abajo/arriba (avanzar/retroceder) · A/D girar · ratón: gira hacia donde miras · E bajar',
  plane: 'Shift más gas · Ctrl menos gas · W/S morro abajo/arriba · A/D girar · ratón: vuela hacia donde apuntas · Espacio frenar en pista · E bajar',
};

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...o });
function mesh(geo, material, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, material);
  m.position.fromArray(pos);
  m.rotation.set(...rot);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function wheel(r, w, pos, list) {
  const g = new THREE.Group();
  g.position.fromArray(pos);
  const tire = mesh(new THREE.CylinderGeometry(r, r, w, 18), mat('#1d1d1f', { roughness: 0.9 }), [0, 0, 0], [0, 0, Math.PI / 2]);
  const rim = mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 10), mat('#b9bec7', { metalness: 0.6 }), [0, 0, 0], [0, 0, Math.PI / 2]);
  g.add(tire, rim);
  list.push(g);
  return g;
}

// Modelo 3D de un vehículo (mira hacia +Z)
export function buildVehicle(kind = 'car', color) {
  const def = VEHICLE_KINDS[kind] || VEHICLE_KINDS.car;
  const c = color || def.color;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const wheels = [];
  const paint = mat(c, { metalness: 0.35, roughness: 0.4 });
  // cristales que dejan ver a quien va dentro
  const glass = mat('#1c2c3c', { metalness: 0.5, roughness: 0.08, transparent: true, opacity: 0.32, depthWrite: false });
  const dark = mat('#2a2d33');
  const light = new THREE.MeshStandardMaterial({ color: '#fff6c8', emissive: '#fff2a0', emissiveIntensity: 0.6 });
  let rotor = null, tailRotor = null, prop = null;

  if (kind === 'buggy') {
    body.add(mesh(new THREE.BoxGeometry(1.5, 0.35, 2.9, 6, 2, 12), paint, [0, 0.75, 0]));
    body.add(mesh(new THREE.BoxGeometry(1.3, 0.3, 0.9), dark, [0, 1.0, -0.3]));
    for (const x of [-0.6, 0.6]) {
      body.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 6), dark, [x, 1.45, 0.25]));
      body.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 6), dark, [x, 1.45, -0.75]));
    }
    body.add(mesh(new THREE.BoxGeometry(1.3, 0.08, 1.1), dark, [0, 2.0, -0.25]));
    body.add(mesh(new THREE.BoxGeometry(0.5, 0.15, 0.1), light, [0, 0.85, 1.45]));
    for (const [x, z] of [[-0.95, 1.05], [0.95, 1.05], [-0.95, -1.05], [0.95, -1.05]]) body.add(wheel(0.5, 0.42, [x, 0.5, z], wheels));
  } else if (kind === 'boat') {
    const hull = new THREE.Shape();
    hull.moveTo(-0.9, -1.9); hull.lineTo(0.9, -1.9); hull.lineTo(0.9, 1.0); hull.lineTo(0, 2.3); hull.lineTo(-0.9, 1.0); hull.closePath();
    const hg = new THREE.ExtrudeGeometry(hull, { depth: 0.6, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
    hg.rotateX(Math.PI / 2);
    hg.translate(0, 0.6, 0);
    body.add(mesh(hg, paint));
    body.add(mesh(new THREE.BoxGeometry(1.75, 0.12, 3.6), mat('#1f5f8a'), [0, 0.05, 0.15]));
    body.add(mesh(new THREE.BoxGeometry(1.2, 0.5, 0.15), glass, [0, 0.95, 0.4], [-0.4, 0, 0]));
    body.add(mesh(new THREE.BoxGeometry(0.5, 0.45, 0.5), dark, [0, 0.75, -1.85]));
  } else if (kind === 'helicopter') {
    const cab = mesh(new THREE.SphereGeometry(1, 20, 14), paint, [0, 1.35, 0.3]);
    cab.scale.set(1.05, 0.95, 1.6);
    body.add(cab);
    body.add(mesh(new THREE.SphereGeometry(0.75, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, [0, 1.35, 1.2], [Math.PI / 2.4, 0, 0]));
    body.add(mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.4, 10), paint, [0, 1.55, -2.4], [Math.PI / 2, 0, 0]));
    body.add(mesh(new THREE.BoxGeometry(0.08, 0.9, 0.6), paint, [0, 1.95, -4.0]));
    body.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8), dark, [0, 2.4, 0.3]));
    for (const x of [-0.8, 0.8]) {
      body.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), dark, [x, 0.1, 0.3], [Math.PI / 2, 0, 0]));
      body.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), dark, [x * 0.85, 0.4, 0.9], [0, 0, x > 0 ? -0.3 : 0.3]));
      body.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), dark, [x * 0.85, 0.4, -0.3], [0, 0, x > 0 ? -0.3 : 0.3]));
    }
    rotor = new THREE.Group();
    rotor.position.set(0, 2.65, 0.3);
    for (const a of [0, Math.PI / 2]) rotor.add(mesh(new THREE.BoxGeometry(0.22, 0.04, 7.5), dark, [0, 0, 0], [0, a, 0]));
    tailRotor = new THREE.Group();
    tailRotor.position.set(0.12, 1.95, -4.1);
    tailRotor.add(mesh(new THREE.BoxGeometry(0.03, 1.2, 0.14), dark));
    body.add(rotor, tailRotor);
  } else if (kind === 'plane') {
    body.add(mesh(new THREE.CylinderGeometry(0.55, 0.35, 5, 14, 14), paint, [0, 1.3, 0], [Math.PI / 2, 0, 0]));
    body.add(mesh(new THREE.SphereGeometry(0.55, 14, 10), paint, [0, 1.3, 2.5]));
    body.add(mesh(new THREE.SphereGeometry(0.45, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, [0, 1.65, 0.9]));
    body.add(mesh(new THREE.BoxGeometry(8, 0.12, 1.3, 24, 1, 4), paint, [0, 1.45, 0.6]));
    body.add(mesh(new THREE.BoxGeometry(2.8, 0.08, 0.7), paint, [0, 1.4, -2.3]));
    body.add(mesh(new THREE.BoxGeometry(0.08, 1.0, 0.8), paint, [0, 1.85, -2.3]));
    for (const x of [-3.2, 3.2]) body.add(mesh(new THREE.BoxGeometry(0.6, 0.13, 1.32), mat('#c0392b'), [x, 1.46, 0.6]));
    prop = new THREE.Group();
    prop.position.set(0, 1.3, 3.05);
    prop.add(mesh(new THREE.BoxGeometry(2.0, 0.16, 0.05), dark), mesh(new THREE.ConeGeometry(0.18, 0.35, 10), mat('#c0392b'), [0, 0, 0.12], [Math.PI / 2, 0, 0]));
    body.add(prop);
    for (const [x, z] of [[-0.9, 0.9], [0.9, 0.9]]) {
      body.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), dark, [x, 0.75, z]));
      body.add(wheel(0.32, 0.2, [x, 0.32, z], wheels));
    }
    body.add(wheel(0.2, 0.12, [0, 0.2, -2.3], wheels));
  } else {
    // coche
    body.add(mesh(new THREE.BoxGeometry(1.85, 0.72, 3.9, 8, 3, 16), paint, [0, 0.62, 0]));
    // cabina abierta (techo y pilares) con cristales: se ve al conductor
    body.add(mesh(new THREE.BoxGeometry(1.6, 0.08, 1.85, 6, 1, 8), paint, [0, 1.46, -0.25]));
    for (const [x, z] of [[-0.76, 0.62], [0.76, 0.62], [-0.76, -1.12], [0.76, -1.12]]) body.add(mesh(new THREE.BoxGeometry(0.08, 0.5, 0.1), paint, [x, 1.22, z]));
    body.add(mesh(new THREE.BoxGeometry(1.5, 0.3, 0.4), dark, [0, 1.05, 0.4]));   // salpicadero
    body.add(mesh(new THREE.BoxGeometry(1.62, 0.46, 1.78, 6, 2, 6), glass, [0, 1.21, -0.25]));
    body.add(mesh(new THREE.BoxGeometry(1.86, 0.18, 0.12), dark, [0, 0.55, 1.96]));
    body.add(mesh(new THREE.BoxGeometry(1.86, 0.18, 0.12), dark, [0, 0.55, -1.96]));
    for (const x of [-0.65, 0.65]) {
      body.add(mesh(new THREE.BoxGeometry(0.35, 0.16, 0.06), light, [x, 0.8, 1.96]));
      body.add(mesh(new THREE.BoxGeometry(0.35, 0.14, 0.06), new THREE.MeshStandardMaterial({ color: '#ff3030', emissive: '#aa0000', emissiveIntensity: 0.5 }), [x, 0.82, -1.96]));
    }
    for (const [x, z] of [[-0.9, 1.25], [0.9, 1.25], [-0.9, -1.25], [0.9, -1.25]]) body.add(wheel(0.38, 0.3, [x, 0.38, z], wheels));
  }
  // caja de colisión (se usa al aparcarlo)
  body.traverse((o) => { if (o.isMesh) o.userData.solid = true; });
  root.userData.vehicle = { kind, body, wheels, rotor, tailRotor, prop, frontWheels: wheels.slice(0, 2) };
  return root;
}

// Posiciones de las luces calculadas a partir del vehículo (malla original o modelo 3D reemplazante)
export function vehicleLightDefaults(object, kind = 'car') {
  object.updateMatrixWorld(true);
  const inv = object.matrixWorld.clone().invert(), box = new THREE.Box3(), b = new THREE.Box3();
  object.traverse((m) => { if (m.isMesh && m.visible && !m.isSkinnedMesh && m.userData.solid !== false) { m.geometry.computeBoundingBox?.(); b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).applyMatrix4(inv); box.union(b); } });
  const r3 = (v) => Math.round(v * 1000) / 1000;
  if (box.isEmpty()) return { head: [[0, 0.8, 2]], tail: [], beam: 9, lens: 0.09 };
  const sz = box.getSize(new V()), sx = object.scale.x || 1;
  const air = kind === 'helicopter' || kind === 'plane';
  const y = box.min.y + Math.min(0.75, sz.y * (air ? 0.45 : 0.3));
  const xs = air || sz.x < 1 ? [0] : [-sz.x * 0.33, sz.x * 0.33];
  return {
    head: xs.map((x) => [r3(x), r3(y), r3(box.max.z + 0.01)]),
    tail: air ? [] : xs.map((x) => [r3(x), r3(y + 0.05), r3(box.min.z - 0.01)]),
    beam: r3(9 / sx), lens: r3(0.09 / sx),
  };
}

// Lo ajustado en la pestaña 🚗 Vehículos se aplica al juego y a la vista previa
export function vehicleLights(project, kind, object) {
  const def = vehicleLightDefaults(object, kind);
  const own = project?.vehicleRide?.[kind]?.lights || {};
  const pts = (k) => (Array.isArray(own[k]) && own[k].length ? own[k] : def[k]).map((p) => [...p]);
  const head = pts('head'), tail = pts('tail');
  return { head, tail, beam: own.beam ?? def.beam, lens: own.lens ?? def.lens, mode: own.mode || 'auto', front: new V(...(head[0] || [0, 0.8, 2])) };
}

// ======================= Conducción =======================
// game: PlayMode. Usa game.terrain, game._colliders, game.keys, game.touchMove, game.p…
export class VehicleController {
  constructor(game) { this.game = game; this.active = null; this.knocks = []; }

  get driving() { return !!this.active; }

  canEnter(h) { return h && !h.destroyed && h.type === 'vehicle' && !this.active && !this.leaving && !h.wrecked; }

  enter(h, seatIdx = null) {
    if (!this.canEnter(h)) { if (h?.wrecked) this.game.toast('Este vehículo está destrozado'); return false; }
    this.initHandle(h);
    const g = this.game, def = { ...(VEHICLE_KINDS[h.data.vehicle?.kind] || VEHICLE_KINDS.car), ...(h.data.vehicle || {}) };
    const o = h.object;
    this.active = { h, def, speed: 0, yaw: o.rotation.y, vy: 0, pitch: 0, roll: 0, throttle: 0, vel: new V(), lastCamInput: 0, wasCol: h.collidable, spin: 0, enterT: g.time, aim: 'keys' };
    // aviones y helicópteros: la cámara puede mirar más arriba (para apuntar con el ratón)
    if (def.mode === 'heli' || def.mode === 'plane') { this._savedPitch = [g._pitchMin, g._pitchMax]; g._pitchMin = -1.2; g._pitchMax = 1.3; g.camPitch = 0.2; }
    h.collidable = false;
    h.driver = g.playerHandle;
    // el personaje se ve dentro: entra por la puerta y se sienta al volante (animación o IK)
    const kind = h.data.vehicle?.kind || 'car';
    const cfg = rideConfig(g.project, kind);
    const seat = (seatIdx !== null && cfg.seats[seatIdx]) || cfg.seats.find((s) => s.driver) || cfg.seats[0];
    // de pasajero no se conduce
    this.active.passenger = !!seat && !seat.driver;
    if (this.active.passenger) h.driver = null;
    const A = g.playerAnim;
    // la postura que tenía (andando, quieto, saltando…) se funde con la de entrar
    const snap = poseSnapshot(g.playerRig);
    this.handoff = null;
    if (seat) {
      // animación de entrar del lado de la puerta de este asiento (la del otro lado, en espejo)
      const enterName = rideAnim(A, 'enter', seat), hasEnter = !!enterName, hasSit = !!A?.has?.('sit');
      const tm = rideTiming(A, enterName, cfg, 'enter');
      this.ride = { cfg, seat, t: 0, hasEnter, hasSit, bones: rideBones(g.playerRig), dur: tm.dur, blend: { snap, t: 0, dur: 0.4 } };
      if (hasEnter) A.playOnce(enterName, () => {}, tm.speed); else A.play(hasSit ? 'sit' : 'idle', { force: true });
      g.playerRig.root.visible = g.camMode !== 'first';
    } else { this.ride = null; g.playerRig.root.visible = false; }
    g.p.vel.set(0, 0, 0);
    this.prevCamDist = g.camDist;
    g.camDist = def.camDist;
    g.toast(this.active.passenger ? `Vas de pasajero en ${def.name || h.name} · E para bajar` : `${def.name || h.name}: ${VEHICLE_HELP[def.mode]}`, 5);
    g.audio?.event('door');
    h.scripts.forEach((s) => s.call('onVehicleEnter', h, g.playerHandle));
    return true;
  }

  exit(force = false) {
    const a = this.active;
    if (!a) return;
    const g = this.game, h = a.h, o = h.object;
    if (!force && (a.def.mode === 'plane' || a.def.mode === 'heli')) {
      const ground = this._groundProbe(o.position.x, o.position.z, o.position.y + 0.5);
      if (o.position.y - ground > 3 && Math.abs(a.speed) > 4) { g.toast('Aterriza antes de bajarte'); return; }
    }
    // salir por el lado izquierdo, o donde haya hueco
    const side = new V(Math.cos(a.yaw), 0, -Math.sin(a.yaw));
    const out = [side.clone().multiplyScalar(-(a.def.radius + 0.9)), side.clone().multiplyScalar(a.def.radius + 0.9), new V(Math.sin(a.yaw), 0, Math.cos(a.yaw)).multiplyScalar(-(a.def.radius + 2.2))];
    let spot = o.position.clone().add(out[0]);
    // se baja por la puerta de su asiento
    if (this.ride?.seat?.door) { o.updateMatrixWorld(true); const dp = o.localToWorld(new V().fromArray(this.ride.seat.door)); out.unshift(dp.sub(o.position)); spot = o.position.clone().add(out[0]); }
    for (const d of out) {
      const pnt = o.position.clone().add(d);
      const gy = this._groundProbe(pnt.x, pnt.z, o.position.y + 1);
      // dentro de un túnel: que haya sitio (no meterse en la pared)
      if (Math.abs(gy - o.position.y) > 1.2 || this._caveBlocked(pnt.x, pnt.z, gy, 1.7)) continue;
      if (!g._colliders.some((c) => c.box.containsPoint(new V(pnt.x, gy + 1, pnt.z)))) { spot = pnt; break; }
    }
    if (this._caveBlocked(spot.x, spot.z, o.position.y, 1.7)) spot = o.position.clone().add(new V(Math.sin(a.yaw), 0, Math.cos(a.yaw)).multiplyScalar(-(a.def.radius + 1.2)));
    spot.y = g.groundBelow(spot.x, spot.z, o.position.y + 1.2) + 0.05;
    const A = g.playerAnim;
    if (!force && this.ride) {
      // bajada animada: con la animación «Bajar del vehículo» o, si no hay, la entrada al revés (IK)
      const r = this.ride, exitName = rideAnim(A, 'exit', r.seat), hasExit = !!exitName;
      const tm = rideTiming(A, exitName, r.cfg, 'exit');
      this.leaving = { h, cfg: r.cfg, seat: r.seat, bones: r.bones, hasExit, hasSit: r.hasSit, t: 0,
        dur: tm.dur,
        from: g.p.pos.clone(), spot, snap: poseSnapshot(g.playerRig), yaw: a.yaw };
      if (hasExit) A.play(exitName, { force: true, speed: tm.speed });
      this.ride = null;
    } else {
    g.p.pos.copy(spot);
    g.p.vel.set(0, 0, 0);
    g.p.facing = a.yaw;
    g.playerRig.root.visible = true;
    }
    // al bajar: de pie y mirando hacia donde mira el vehículo
    if (this.ride) {
      g.playerRig.root.quaternion.identity();
      if (this.ride.bones.proc) { const b = this.ride.bones; for (const p of [b.legL, b.legR, b.armL, b.armR]) p?.rotation.set(0, 0, 0); }
      this.ride = null;
      g.playerAnim?.play('idle', { force: true });
    }
    g.camDist = this.prevCamDist || 6;
    if (this._savedPitch) { [g._pitchMin, g._pitchMax] = this._savedPitch; g.camPitch = clamp(g.camPitch, g._pitchMin, g._pitchMax); this._savedPitch = null; }
    h.collidable = a.wasCol;
    h.driver = null;
    h._boxKey = null;
    // al aparcar, el vehículo vuelve a estar recto
    if (a.def.mode !== 'plane' && a.def.mode !== 'heli') o.rotation.set(0, a.yaw, 0);
    this.active = null;
    g.audio?.event('door');
    h.scripts.forEach((s) => s.call('onVehicleExit', h, g.playerHandle));
  }

  // Entrada: [-1..1]
  input() {
    const g = this.game, k = g.keys, tm = g.touchMove;
    let fwd = 0, steer = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) fwd += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) fwd -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) steer += 1;
    if (k.has('KeyD') || k.has('ArrowRight')) steer -= 1;
    if (tm.x || tm.y) { fwd += tm.y; steer -= tm.x; }
    const up = k.has('Space') || g.touchJumpHeld;
    const down = k.has('ShiftLeft') || k.has('ShiftRight') || k.has('ControlLeft') || g.touchDownHeld;
    // aire: Shift más gas, Control menos gas (se queda donde lo dejas) · W/S morro abajo/arriba
    const gasUp = k.has('ShiftLeft') || k.has('ShiftRight') || g.touchJumpHeld;
    const gasDown = k.has('ControlLeft') || k.has('ControlRight') || g.touchDownHeld;
    const keysPitch = k.has('KeyW') || k.has('KeyS') || k.has('ArrowUp') || k.has('ArrowDown');
    const keysYaw = k.has('KeyA') || k.has('KeyD') || k.has('ArrowLeft') || k.has('ArrowRight');
    const keysDir = keysPitch || k.has('KeyA') || k.has('KeyD') || k.has('ArrowLeft') || k.has('ArrowRight');
    return { fwd: clamp(fwd, -1, 1), steer: clamp(steer, -1, 1), up, down, gasUp, gasDown, pitch: clamp(fwd, -1, 1), keysPitch, keysDir, keysYaw, brake: k.has('Space') };
  }

  update(dt) {
    const a = this.active;
    if (!a) return;
    const g = this.game, h = a.h, o = h.object, d = a.def, inp = a.passenger ? { fwd: 0, steer: 0, up: false, down: false, pitch: 0 } : this.input();
    // un micro-código puede dejarlo sin motor (por ejemplo, sin gasolina): self.vars.sinMotor = true
    if (h.vars.sinMotor) { inp.fwd = 0; inp.up = false; inp.gasUp = false; if (a.def.mode === 'heli' || a.def.mode === 'plane') a.throttle = Math.max(0, (a.throttle || 0) - dt * 0.5); }
    if (h.destroyed) { this.active = null; this.ride = null; g.playerRig.root.quaternion.identity(); g.playerRig.root.visible = true; return; }
    const pos = o.position;
    const half = (g.terrain.size * g.terrain.ts) / 2 - d.radius;

    if (d.mode === 'ground' || d.mode === 'water') this._drive(a, inp, dt, half);
    else if (d.mode === 'heli') this._heli(a, inp, dt, half);
    else if (d.mode === 'plane') this._plane(a, inp, dt, half);

    if (d.mode === 'plane' && a.q) o.quaternion.copy(a.q);   // el avión puede ponerse en cualquier postura
    else {
      o.rotation.set(0, a.yaw, 0, 'YXZ');
      o.rotation.x = a.pitch;   // pitch > 0 = morro abajo en el dibujo
      o.rotation.z = a.roll;
    }
    // suspensión (solo se ve: cabeceo al acelerar/frenar y balanceo en las curvas)
    if (d.mode === 'ground') { o.rotation.x += a.visPitch || 0; o.rotation.z += a.visRoll || 0; }
    // animación: ruedas, rotores y hélice
    const vis = o.userData.vehicle;
    if (vis) {
      for (const w of vis.wheels) w.children.forEach((c) => { c.rotation.x += (a.speed * dt) / 0.4; });
      for (const w of vis.frontWheels) if (d.mode === 'ground') w.rotation.y = inp.steer * 0.45;
      if (vis.rotor) vis.rotor.rotation.y += dt * 30 * (a.spin || 0);
      if (vis.tailRotor) vis.tailRotor.rotation.x += dt * 40 * (a.spin || 0);
      if (vis.prop) vis.prop.rotation.z += dt * (8 + 50 * (a.spin || 0));
    }
    // el jugador va dentro
    g.p.pos.copy(pos);
    g.p.facing = a.yaw;
    g.playerRig.root.position.copy(pos);
    this._runOver(a, dt);
    this.updateRide(dt);
    // la cámara se coloca detrás si no se mueve el ratón
    const airMouse = (d.mode === 'heli' || d.mode === 'plane') && a.aim === 'mouse';
    if (!airMouse && Math.abs(a.speed) > 2 && g.time - (g._camInputAt || -9) > 1.2) g.camYaw = lerpAngle(g.camYaw, a.yaw + (a.speed < 0 ? Math.PI : 0), 1 - Math.exp(-2.2 * dt));
  }

  // ---------- Coche / buggy / lancha: inercia, agarre (derrapes), pendientes, saltos y suspensión ----------
  _drive(a, inp, dt, half) {
    const g = this.game, h = a.h, o = h.object, d = a.def, pos = o.position, water = d.mode === 'water';
    a.vel ??= new V(Math.sin(a.yaw) * a.speed, 0, Math.cos(a.yaw) * a.speed);
    a.susp ??= { p: 0, r: 0, vp: 0, vr: 0, y: 0, vy: 0 };
    a.yawRate ??= 0;
    const f = new V(Math.sin(a.yaw), 0, Math.cos(a.yaw)), r = new V(-Math.cos(a.yaw), 0, Math.sin(a.yaw));
    let vF = a.vel.dot(f), vR = a.vel.dot(r);
    const air = !water && a.airborne;
    const G = 22;
    let longAcc = 0;
    if (!air) {
      // motor y frenos: la fuerza baja cuanto más rápido vas (como un motor de verdad)
      const top = d.maxSpeed, acc = d.accel;
      if (inp.fwd > 0) longAcc += acc * inp.fwd * clamp(1 - (vF / top) ** 2, 0, 1) * (vF < 0 ? 2.2 : 1);
      else if (inp.fwd < 0) longAcc += vF > 0.6 ? -acc * 2.4 * -inp.fwd : -acc * 0.7 * -inp.fwd * clamp(1 - (vF / (top * 0.4)) ** 2, 0, 1);
      // rozamiento al rodar y del aire (en el agua frena más)
      longAcc -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, (water ? 1.6 : 0.5) + 0.0035 * vF * vF * (acc / 10));
      if (inp.up && !water) longAcc -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, 9);   // freno de mano
      // la pendiente empuja hacia abajo
      if (!water) longAcc -= G * Math.sin(-a.pitch) * 0.85;
      vF += longAcc * dt;
      // dirección (modelo de bicicleta): girar depende de la velocidad, y a alta velocidad gira menos
      const steerMax = 0.6 / (1 + Math.abs(vF) / 14);
      const wheelbase = Math.max(1.6, d.radius * 1.9);
      const yawT = (vF / wheelbase) * Math.tan(inp.steer * steerMax) * (d.turn / 1.8) * (water ? 0.8 : 1);
      a.yawRate = damp(a.yawRate, yawT, water ? 2.2 : 9, dt);
      // agarre lateral: las ruedas no dejan deslizar de lado (con freno de mano o poco agarre, derrapa)
      const grip = (d.grip ?? 6) * (inp.up && !water ? 0.18 : 1) * (water ? 0.7 : 1);
      vR *= Math.exp(-grip * dt);
    } else {
      a.yawRate *= Math.exp(-0.5 * dt);
    }
    a.yaw = wrapAngle(a.yaw + a.yawRate * dt);
    const f2 = new V(Math.sin(a.yaw), 0, Math.cos(a.yaw)), r2 = new V(-Math.cos(a.yaw), 0, Math.sin(a.yaw));
    const latAcc = vF * a.yawRate;
    a.vel.copy(f2).multiplyScalar(vF).addScaledVector(r2, vR);
    a.speed = vF;
    a.slip = Math.abs(vR);
    let nx = clamp(pos.x + a.vel.x * dt, -half, half), nz = clamp(pos.z + a.vel.z * dt, -half, half);
    const sg = Math.sign(vF || 1), dir = f2;
    if (water) {
      const ok = (x, z) => g.terrain.liquidAt(x, z) && g.terrain.heightAt(x, z) < g.terrain.heightAt(x, z, { liquidSurface: true }) - 0.3;
      if (ok(nx, nz) && ok(nx + dir.x * d.radius * sg, nz + dir.z * d.radius * sg)) { pos.x = nx; pos.z = nz; }
      else { this.crash(h, new V(pos.x + dir.x * d.radius * sg, pos.y + 0.5, pos.z + dir.z * d.radius * sg), Math.abs(vF), null); a.vel.multiplyScalar(-0.2); a.speed = a.vel.dot(f2); }
      const surf = g.terrain.heightAt(pos.x, pos.z, { liquidSurface: true });
      pos.y = damp(pos.y, surf - 0.25 + Math.sin(g.time * 2.4) * 0.06, 8, dt);
      // la proa se levanta al acelerar y se inclina hacia dentro al girar
      a.pitch = damp(a.pitch, -clamp(vF / d.maxSpeed, -0.3, 1) * 0.12 - longAcc * 0.004, 3, dt);
      a.roll = damp(a.roll, clamp(-latAcc * 0.02, -0.25, 0.25), 3, dt);
      return;
    }
    const probe = (x, z) => this._groundProbe(x, z, pos.y + d.climb);
    const gNew = probe(nx, nz), front = probe(nx + dir.x * d.radius * sg, nz + dir.z * d.radius * sg);
    const hitC = this._hits(nx, nz, pos.y, d.radius * 0.8);
    const hit = hitC && !this._hits(pos.x, pos.z, pos.y, d.radius * 0.8);
    const roof = this._caveBlocked(nx + dir.x * d.radius * 0.6 * sg, nz + dir.z * d.radius * 0.6 * sg, Math.max(pos.y, gNew), 1.3) && !this._caveBlocked(pos.x, pos.z, pos.y, 1.3);
    if ((!air && (gNew > pos.y + d.climb || front > pos.y + d.climb + 0.4)) || hit || roof) {
      const pt = hit ? hitC.box.clampPoint(new V(pos.x, pos.y + 0.7, pos.z), new V()) : new V(pos.x + dir.x * d.radius * sg, pos.y + 0.7, pos.z + dir.z * d.radius * sg);
      // choque: el golpe va según la velocidad contra lo que choca; rebota un poco
      const n = new V(pos.x - pt.x, 0, pos.z - pt.z);
      const into = n.lengthSq() > 1e-4 ? -a.vel.dot(n.normalize()) : Math.abs(vF);
      this.crash(h, pt, Math.max(Math.abs(into), Math.abs(vF) * 0.5), hit ? hitC.h : null);
      if (n.lengthSq() > 1e-4 && into > 0) a.vel.addScaledVector(n, into * 1.3); else a.vel.multiplyScalar(-0.25);
      a.vel.multiplyScalar(0.6);
      a.speed = a.vel.dot(f2);
      a.susp.vp += clamp(vF * 0.05, -0.6, 0.6);
    } else { pos.x = nx; pos.z = nz; }
    // vertical: sigue el suelo; si el suelo cae más rápido que la gravedad (cambio de rasante, rampa), sale volando
    const ground = probe(pos.x, pos.z);
    a.vy ??= 0;
    if (a.airborne) {
      a.vy -= G * dt;
      pos.y += a.vy * dt;
      if (pos.y <= ground) {
        // aterrizaje: la suspensión se comprime; si es muy fuerte, golpe
        if (a.vy < -11) this.crash(h, new V(pos.x, ground, pos.z), -a.vy * 0.7, null);
        a.susp.vy += a.vy * 0.06;
        a.susp.vp += a.pitch * 0.5;
        pos.y = ground; a.vy = 0; a.airborne = false;
      }
    } else {
      const prevY = pos.y;
      const fall = prevY + a.vyG * dt - ground;
      if (a.vyG !== undefined && fall > 0.18 && Math.abs(vF) > 6) { a.airborne = true; a.vy = a.vyG; pos.y = prevY + a.vy * dt; }
      else { a.vyG = clamp((ground - prevY) / Math.max(dt, 1e-4), -25, 25); pos.y = ground; }
    }
    // inclinación del terreno bajo las ruedas
    const fx = dir.x, fz = dir.z, L = Math.max(1.1, d.radius * 1.05);
    if (!a.airborne) {
      const hf = probe(pos.x + fx * L, pos.z + fz * L), hb = probe(pos.x - fx * L, pos.z - fz * L);
      const hr = probe(pos.x + fz * 0.9, pos.z - fx * 0.9), hl = probe(pos.x - fz * 0.9, pos.z + fx * 0.9);
      a.tPitch = -Math.atan2(hf - hb, L * 2);
      a.tRoll = Math.atan2(hr - hl, 1.8);
    } else a.tPitch = damp(a.tPitch || 0, 0.15 * Math.sign(-a.vy), 0.8, dt);
    // suspensión: muelle y amortiguador (se hunde al frenar, se levanta al acelerar, se inclina en las curvas)
    const S = a.susp, soft = 1 / Math.max(0.5, d.grip ?? 6) * 6;
    const tp = clamp(longAcc * 0.006 * soft, -0.09, 0.09), tr = clamp(latAcc * 0.007 * soft, -0.1, 0.1);
    S.vp += ((tp - S.p) * 120 - S.vp * 14) * dt; S.p += S.vp * dt;
    S.vr += ((tr - S.r) * 110 - S.vr * 13) * dt; S.r += S.vr * dt;
    S.vy += ((0 - S.y) * 160 - S.vy * 15) * dt; S.y += S.vy * dt;
    a.pitch = damp(a.pitch, (a.tPitch || 0), a.airborne ? 2 : 10, dt) ;
    a.roll = damp(a.roll, (a.tRoll || 0), 10, dt);
    a.visPitch = S.p; a.visRoll = S.r; a.visY = clamp(S.y, -0.15, 0.1);
    if (g.terrain.liquidAt(pos.x, pos.z) && pos.y < g.terrain.heightAt(pos.x, pos.z, { liquidSurface: true }) - 0.4) a.vel.multiplyScalar(Math.exp(-3 * dt));
  }

  // ---------- Gas (Shift sube, Control baja; se queda donde lo dejas) y apuntar con el ratón ----------
  _airControls(a, inp, dt) {
    const g = this.game;
    a.throttle = clamp((a.throttle || 0) + (inp.gasUp ? 0.55 : 0) * dt - (inp.gasDown ? 0.55 : 0) * dt, 0, 1);
    // si mueves el ratón, el aparato va hacia donde apuntas (se cancelan W A S D); al tocar W A S D vuelve el teclado
    if (inp.keysDir) a.aim = 'keys';
    else if ((g._camInputAt || -9) > (a.enterT ?? 0) && g._camInputAt !== a._camSeen) a.aim = 'mouse';
    a._camSeen = g._camInputAt;
    return a.aim === 'mouse';
  }

  // ---------- Helicóptero: el rotor empuja hacia donde apunta; inclinar el morro = avanzar ----------
  _heli(a, inp, dt, half) {
    const g = this.game, h = a.h, d = a.def, pos = h.object.position, G = 18;
    a.vel ??= new V();
    const mouse = this._airControls(a, { ...inp, keysDir: inp.keysYaw }, dt);
    const ground = this._groundProbe(pos.x, pos.z, pos.y + 0.5);
    const onGround = pos.y <= ground + 0.05;
    a.spin = damp(a.spin || 0, Math.max(a.throttle > 0.02 ? 0.35 : 0, a.throttle * 1.6), 1.2, dt);
    // morro: W abajo (avanza), S arriba (atrás). Mientras lo mantienes se inclina más; si te pasas, pierdes altura y te estrellas
    const inv = d.invertPitch ? -1 : 1;
    const pitchIn = inp.pitch * inv;
    let yawIn = inp.steer;
    // con el ratón gira hacia donde miras (W/S siguen inclinando el morro)
    if (mouse) yawIn = clamp(wrapAngle(g.camYaw - a.yaw) * 2.5, -1, 1);
    const MAX = 1.0;
    if (pitchIn) a.pitch = clamp(a.pitch + pitchIn * 0.75 * dt, -MAX, MAX);
    else a.pitch = damp(a.pitch, 0, 1.4, dt);             // suelta: se nivela solo
    if (onGround && a.pitch < 0) a.pitch = damp(a.pitch, 0, 6, dt);
    a.yaw = wrapAngle(a.yaw + yawIn * d.turn * dt * (onGround ? 0.4 : 1) * clamp(a.spin, 0, 1));
    a.roll = damp(a.roll, -yawIn * 0.08 * a.spin, 3, dt);
    // fuerzas: empuje del rotor (gas 50 % = se mantiene en el aire), gravedad y rozamiento del aire
    const T = a.throttle * 2 * G * clamp(a.spin, 0, 1);
    const fwd = new V(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    const acc = fwd.clone().multiplyScalar(T * Math.sin(a.pitch));
    acc.y = T * Math.cos(a.pitch) * Math.cos(a.roll) - G;
    const kh = (2 * G * 0.5 * Math.sin(0.45)) / Math.max(4, d.maxSpeed);
    acc.x -= a.vel.x * kh; acc.z -= a.vel.z * kh; acc.y -= a.vel.y * 0.9;
    a.vel.addScaledVector(acc, dt);
    if (onGround) {
      if (a.vel.y < 0) a.vel.y = 0;
      a.vel.x *= Math.exp(-4 * dt); a.vel.z *= Math.exp(-4 * dt);
    }
    let nx = clamp(pos.x + a.vel.x * dt, -half, half), nz = clamp(pos.z + a.vel.z * dt, -half, half);
    const hsp = Math.hypot(a.vel.x, a.vel.z);
    const hc = this._hits(nx, nz, pos.y, d.radius * 0.6, 2.4);
    if (hc && !this._hits(pos.x, pos.z, pos.y, d.radius * 0.6, 2.4)) { this.crash(h, hc.box.clampPoint(new V(pos.x, pos.y + 1.4, pos.z), new V()), hsp, hc.h); a.vel.x *= -0.3; a.vel.z *= -0.3; }
    else if (this._caveBlocked(nx, nz, pos.y, 2.2) && !this._caveBlocked(pos.x, pos.z, pos.y, 2.2)) { this.crash(h, new V(nx, pos.y + 1.4, nz), hsp, null); a.vel.x *= -0.3; a.vel.z *= -0.3; }
    else { pos.x = nx; pos.z = nz; }
    if (a.vel.y > 0 && g.terrain.caves?.columnAt(pos.x, pos.z) && g.terrain.caves.solidAt(pos.x, pos.y + 2.4 + a.vel.y * dt, pos.z)) a.vel.y = 0;
    const gH = this._groundProbe(pos.x, pos.z, pos.y + 0.5);
    let ny = pos.y + a.vel.y * dt;
    if (ny <= gH) {
      // tocar el suelo muy rápido o muy inclinado: se estrella
      const bad = -a.vel.y > 7 || (Math.abs(a.pitch) > 0.45 && hsp > 4) || hsp > 12;
      if (bad) this.crash(h, new V(pos.x + fwd.x * 1.5 * Math.sign(a.pitch), gH, pos.z + fwd.z * 1.5 * Math.sign(a.pitch)), Math.max(-a.vel.y, hsp * 0.8 + Math.abs(a.pitch) * 10), null);
      ny = gH; a.vel.y = 0;
    }
    pos.y = Math.min(ny, 160);
    a.speed = a.vel.dot(fwd);
  }

  // ---------- Avión: vuelo libre (loopings, toneles, vuelo invertido) ----------
  // La orientación es un cuaternión: W/S giran el morro sobre las alas y A/D alabean sin límite.
  // Las alas inclinadas hacen girar (la sustentación tira hacia su lado). Lento = pérdida: el morro cae.
  _plane(a, inp, dt, half) {
    const g = this.game, h = a.h, d = a.def, pos = h.object.position, G = 18;
    const Q = THREE.Quaternion, X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1);
    a.q ??= new Q().setFromAxisAngle(Y, a.yaw);
    const mouse = this._airControls(a, inp, dt);
    const ground = this._groundProbe(pos.x, pos.z, pos.y + 0.5);
    const onGround = pos.y <= ground + 0.05;
    const nose = Z.clone().applyQuaternion(a.q), up = Y.clone().applyQuaternion(a.q);
    const ctrl = clamp(a.speed / Math.max(1, d.takeoff), 0, 1.2);
    const lift = clamp((a.speed - d.takeoff * 0.7) / (d.takeoff * 0.4), 0, 1);
    // empuje y resistencia: a fondo, en llano, llega a su velocidad máxima; subiendo pierde velocidad, en picado gana
    const thrust = d.accel * 1.3 * a.throttle;
    const drag = (d.accel * 1.3) / (d.maxSpeed * d.maxSpeed);
    a.speed = Math.max(0, a.speed + (thrust - drag * a.speed * a.speed - G * nose.y * (onGround ? 0 : 0.9) - (onGround ? 0.8 + (inp.brake ? 6 : 0) : 0)) * dt);
    // mandos: W morro abajo, S morro arriba (sin límite: loopings), A/D alabear (sin límite: toneles)
    const inv = d.invertPitch ? -1 : 1;
    let pitchIn = -inp.pitch * inv, rollIn = inp.steer;
    const leftH = new V(nose.z, 0, -nose.x); if (leftH.lengthSq() < 1e-6) leftH.set(1, 0, 0); leftH.normalize();
    const bank = up.dot(leftH);                                  // > 0: alas inclinadas a la izquierda
    if (mouse) {
      // apuntar: el morro va hacia donde mira la cámara (alabea hacia el objetivo y tira del morro)
      const cp = g.camPitch - 0.2;
      const aim = new V(Math.sin(g.camYaw) * Math.cos(cp), -Math.sin(cp), Math.cos(g.camYaw) * Math.cos(cp));
      const t = aim.applyQuaternion(a.q.clone().invert());       // en ejes del avión (x izq, y arriba, z delante)
      pitchIn = clamp(Math.atan2(t.y, Math.max(0.05, t.z)) * 2.5, -1, 1);
      const off = Math.acos(clamp(t.z, -1, 1));
      rollIn = off > 0.12 ? clamp(Math.atan2(t.x, Math.max(0.05, t.y)) * 1.6, -1, 1) : clamp(-bank * 2, -1, 1);
      if (t.z < 0) pitchIn = 1;                                   // detrás: media vuelta tirando del morro
    }
    if (onGround) {
      // en pista: rueda recto, gira con A/D y solo levanta el morro con velocidad de despegue
      a.yaw = wrapAngle(Math.atan2(nose.x, nose.z) + rollIn * d.turn * dt * clamp(a.speed / 6, 0, 1) * 0.9);
      const want = a.speed > d.takeoff * 0.9 && pitchIn > 0 ? 0.22 : 0;
      a.pitch = damp(Math.max(0, Math.asin(clamp(nose.y, -1, 1))), want, 2, dt);
      a.q.setFromEuler(new THREE.Euler(-a.pitch, a.yaw, 0, 'YXZ'));
    } else {
      const rate = Math.min(1, ctrl);
      a.q.multiply(new Q().setFromAxisAngle(X, -pitchIn * 1.3 * rate * dt));   // cabeceo
      a.q.multiply(new Q().setFromAxisAngle(Z, -rollIn * 2.4 * rate * dt));    // alabeo
      // las alas inclinadas hacen girar el rumbo
      const yawRate = clamp(bank * G / Math.max(8, a.speed), -1.6, 1.6) * lift;
      a.q.premultiply(new Q().setFromAxisAngle(Y, yawRate * dt));
      // en pérdida el morro cae hacia el suelo
      if (lift < 1) {
        const axis = new V().crossVectors(nose, new V(0, -1, 0));
        if (axis.lengthSq() > 1e-6) a.q.premultiply(new Q().setFromAxisAngle(axis.normalize(), (1 - lift) * 1.1 * dt));
      }
      // borde del mapa: gira solo hacia el centro
      if (Math.abs(pos.x) > half - 12 || Math.abs(pos.z) > half - 12) {
        const want = Math.atan2(-pos.x, -pos.z), cur = Math.atan2(nose.x, nose.z);
        a.q.premultiply(new Q().setFromAxisAngle(Y, wrapAngle(want - cur) * (1 - Math.exp(-1.6 * dt))));
        if (!a.edgeWarn) { g.toast('Límite del mapa'); a.edgeWarn = true; }
      } else a.edgeWarn = false;
      a.q.normalize();
    }
    const n2 = Z.clone().applyQuaternion(a.q), u2 = Y.clone().applyQuaternion(a.q);
    a.yaw = Math.atan2(n2.x, n2.z);
    a.pitch = Math.asin(clamp(n2.y, -1, 1));
    a.roll = Math.atan2(-u2.dot(new V(n2.z, 0, -n2.x).normalize()), u2.y);
    a.spin = a.throttle;
    // las alas solo sostienen hacia su «arriba»: de lado o boca abajo el avión cae si no tiras del morro
    a.sinkV = damp(a.sinkV || 0, onGround ? 0 : (1 - lift) * 14 + lift * (1 - Math.max(0, u2.y)) * 5, 1.5, dt);
    let nx = clamp(pos.x + n2.x * a.speed * dt, -half, half), nz = clamp(pos.z + n2.z * a.speed * dt, -half, half);
    let ny = pos.y + (n2.y * a.speed * (onGround && a.pitch <= 0.01 ? 0 : 1) - a.sinkV) * dt;
    const pc = this._hits(nx, nz, ny, d.radius * 0.5, 2);
    if (pc && !this._hits(pos.x, pos.z, pos.y, d.radius * 0.5, 2)) { this.crash(h, pc.box.clampPoint(new V(pos.x, pos.y + 1.3, pos.z), new V()), a.speed, pc.h); if (a.speed > 12) a.throttle *= 0.3; a.speed = 0; }
    else { pos.x = nx; pos.z = nz; }
    const gNew = this._groundProbe(pos.x, pos.z, ny + 0.5);
    if (ny <= gNew) {
      // tomar tierra: suave, recto y con las ruedas abajo va bien; en picado, de lado o boca abajo, se estrella
      const vyDown = -(n2.y * a.speed - a.sinkV);
      if (!onGround && (a.pitch < -0.15 || vyDown > 7 || u2.y < 0.8) && a.speed > 6) { this.crash(h, new V(pos.x + n2.x * 2, gNew, pos.z + n2.z * 2), Math.max(vyDown * 1.5, a.speed * (0.4 - a.pitch), u2.y < 0.3 ? 30 : 0), null); a.speed *= 0.3; }
      ny = gNew;
      // ya en el suelo: ruedas abajo
      a.q.setFromEuler(new THREE.Euler(-Math.max(0, a.pitch), a.yaw, 0, 'YXZ'));
      a.sinkV = 0;
    }
    pos.y = Math.min(ny, 220);
  }

  // personaje en el asiento (o entrando)
  updateRide(dt) {
    const r = this.ride, g = this.game, a = this.active;
    if (!r || !a) return;
    const rig = g.playerRig;
    rig.root.visible = g.camMode !== 'first';
    r.t += dt;
    const A = g.playerAnim;
    if (r.t >= r.dur && !r.seated) { r.seated = true; A?.play(r.hasSit ? 'sit' : 'idle', { force: true }); }
    A?.update(dt);
    const S = seatWorld(a.h.object, r.cfg, r.seat);
    const ik = seatIK(r.cfg, r.seat);
    if (!r.seated) poseEntering(rig, r.bones, S, ik, Math.min(1, r.t / r.dur), { enterAnim: r.hasEnter, sitAnim: r.hasSit });
    else poseSeated(rig, r.bones, S, ik, { sitAnim: r.hasSit });
    // fundido desde la postura que tenía antes de entrar
    if (r.blend) { r.blend.t += dt; poseBlend(rig, r.blend.snap, r.blend.t / r.blend.dur); if (r.blend.t >= r.blend.dur) r.blend = null; }
  }

  // bajándose del vehículo (el jugador aún no se mueve)
  updateLeave(dt) {
    const l = this.leaving, g = this.game;
    if (!l) return;
    const rig = g.playerRig, A = g.playerAnim, h = l.h;
    if (h.destroyed) { this.finishLeave(); return; }
    rig.root.visible = g.camMode !== 'first';
    l.t += dt;
    const u = Math.min(1, l.t / l.dur);
    // sin animación de bajar: sentado → de pie (reposo) al llegar a la puerta
    if (!l.hasExit && u > 0.55 && !l.stood) { l.stood = true; A?.play('idle', { force: true }); }
    A?.update(dt);
    const S = seatWorld(h.object, l.cfg, l.seat);
    poseLeaving(rig, l.bones, S, seatIK(l.cfg, l.seat), u, { exitAnim: l.hasExit, sitAnim: l.hasSit });
    // fundido desde la postura sentada / conduciendo
    const bw = l.t / 0.3;
    if (bw < 1) poseBlend(rig, l.snap, bw);
    // la cámara acompaña al personaje
    const e = u * u * (3 - 2 * u);
    g.p.pos.lerpVectors(l.from, l.spot, e);
    if (u >= 1) this.finishLeave();
  }

  finishLeave() {
    const l = this.leaving, g = this.game, rig = g.playerRig;
    if (!l) return;
    this.leaving = null;
    g.p.pos.copy(l.spot);
    g.p.vel.set(0, 0, 0);
    // mira hacia donde ha quedado el personaje
    const e = new THREE.Euler().setFromQuaternion(rig.root.quaternion, 'YXZ');
    g.p.facing = l.hasExit ? e.y : l.yaw;
    rig.root.visible = true;
    // lo siguiente que haga (reposo, andar, saltar…) se funde con la postura de bajar
    this.handoff = { snap: poseSnapshot(rig), t: 0, dur: 0.35 };
    if (l.bones.proc) { const b = l.bones; for (const p of [b.legL, b.legR, b.armL, b.armR]) p?.rotation.set(0, 0, 0); }
    g.playerAnim?.play('idle', { force: true });
  }

  // después de mover al jugador: termina el fundido de la bajada
  afterPlayer(dt) {
    const hd = this.handoff;
    if (!hd) return;
    const root = this.game.playerRig.root;
    root.rotation.set(0, root.rotation.y, 0);
    hd.t += dt;
    poseBlend(this.game.playerRig, hd.snap, hd.t / hd.dur);
    if (hd.t >= hd.dur) this.handoff = null;
  }

  // ---------- Daños y deformación ----------
  // Configuración: vehicle.health (vida), vehicle.deform (0 = nada … 1 = mucho), vehicle.damage (multiplicador)
  conf(h) {
    const kind = h.data.vehicle?.kind || 'car', kd = VEHICLE_KINDS[kind] || VEHICLE_KINDS.car, v = h.data.vehicle || {};
    return { health: v.health ?? kd.health ?? 250, deform: v.deform ?? kd.deform ?? 0.6, damage: v.damage ?? 1,
      ram: v.ram ?? kd.ram ?? 1, horn: v.horn || kd.horn || 'b_horn',
      lights: v.lights || rideConfig(this.game.project, kind).lights?.mode || 'auto' };
  }

  initHandle(h) {
    if (h._vehInit) return;
    h._vehInit = true;
    const c = this.conf(h);
    if (!(h.health > 0)) { h.health = c.health; h.maxHealth = c.health; }
    this._buildLights(h);
  }

  // ---------- Luces (se encienden al anochecer) ----------
  // Las esferas y los conos solo existen en el editor (🚗 Vehículos) como guía para colocarlos.
  // En el juego no se crea ninguna malla: el coche ya lleva sus faros en el diseño,
  // aquí solo se emite luz con focos reales (y un punto rojo en los pilotos).
  _buildLights(h) {
    const cfg = vehicleLights(this.game.project, h.data.vehicle?.kind || 'car', h.object);
    h._lights = { head: cfg.head, tail: cfg.tail, beam: cfg.beam, front: cfg.front, on: false, mode: null };
  }

  // luces: auto (de noche), on, off · L las cambia en el vehículo que conduces
  toggleLights() {
    const a = this.active;
    if (!a?.h._lights) return;
    const L = a.h._lights, cur = L.mode || this.conf(a.h).lights;
    L.mode = cur === 'on' ? 'off' : cur === 'off' ? 'auto' : 'on';
    this.game.toast(`Luces: ${{ on: 'encendidas', off: 'apagadas', auto: 'automáticas (de noche)' }[L.mode]}`, 1.5);
  }

  _updateLights() {
    const g = this.game, night = g.env?.nightK ?? 0;
    const cheap = getGraphics().quality === 'minimal';
    if (!this._spots && !cheap) {
      // dos focos de verdad y dos pilotos para los vehículos encendidos más cercanos (el número de luces no cambia nunca)
      this._spots = [0, 1].map(() => { const s = new THREE.SpotLight('#fff2d0', 0, 28, 0.55, 0.6, 1.4); s.castShadow = false; g.scene.add(s, s.target); return s; });
      this._tails = [0, 1].map(() => { const l = new THREE.PointLight('#ff2a2a', 0, 6, 2); g.scene.add(l); return l; });
    }
    const lit = [];
    for (const h of g.handles) {
      const L = h._lights;
      if (h.type !== 'vehicle' || h.destroyed || !L) continue;
      const mode = L.mode || this.conf(h).lights;
      const on = !h.wrecked && (mode === 'on' || (mode === 'auto' && night > 0.35));
      L.on = on;
      if (on) lit.push([h, h.object.position.distanceToSquared(g.camera.position), on ? (mode === 'on' ? Math.max(0.5, night) : night) : 0]);
    }
    lit.sort((a, b) => a[1] - b[1]);
    if (cheap && this._spots) [...this._spots, ...this._tails].forEach((s) => { s.intensity = 0; });
    if (cheap || !this._spots) return;
    this._spots.forEach((s, i) => {
      const e = lit[i];
      const L = e?.[0]._lights;
      const p = L?.head[i] || L?.head[0];
      if (!e || !p) { s.intensity = 0; return; }
      const o = e[0].object;
      o.updateMatrixWorld(true);
      s.position.copy(o.localToWorld(new V(...p)));
      s.target.position.copy(o.localToWorld(new V(...p).add(new V(0, -1.4, 8))));
      s.distance = Math.max(6, (L.beam || 9) * 2.4);
      s.intensity = 60 * Math.max(0.4, e[2]);
    });
    this._tails.forEach((l, i) => {
      const e = lit[i];
      const L = e?.[0]._lights;
      const p = L?.tail[i] || L?.tail[0];
      if (!e || !p) { l.intensity = 0; return; }
      l.position.copy(e[0].object.localToWorld(new V(...p)));
      l.intensity = 5 * Math.max(0.4, e[2]);
    });
  }

  // ---------- Claxon (F) ----------
  horn() {
    const a = this.active, g = this.game;
    if (!a || (this._hornT && g.time - this._hornT < 0.45)) return;
    this._hornT = g.time;
    g.audio?.play(this.conf(a.h).horn, { volume: 0.9 });
    a.h.scripts.forEach((s) => s.call('onHorn', a.h, g.playerHandle));
    // los personajes cercanos se enteran
    for (const n of g.handles) if (n.type === 'npc' && !n.destroyed && n.position.distanceTo(a.h.position) < 18) n.scripts.forEach((s) => s.call('onHorn', n, a.h));
  }

  // ---------- Atropellos: daño según la velocidad y el poder destructor ----------
  _runOver(a, dt) {
    const g = this.game, h = a.h, p = h.object.position, c = this.conf(h);
    const sp = a._lp ? Math.hypot(p.x - a._lp.x, p.y - a._lp.y, p.z - a._lp.z) / Math.max(dt, 1e-4) : 0;
    (a._lp ??= new V()).copy(p);
    a.realSpeed = sp;
    if (sp < 2.5) return;
    const fwd = new V(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    for (const n of g.handles) {
      if (n === h || n.destroyed || n.type !== 'npc') continue;
      const d = new V(n.position.x - p.x, 0, n.position.z - p.z);
      if (d.length() > a.def.radius * 0.9 + 0.45 || n.position.y > p.y + 2.2 || n.position.y < p.y - 1.5) continue;
      if (n._ranT && g.time - n._ranT < 0.8) continue;
      n._ranT = g.time;
      const dmg = Math.max(0, sp - 2) * 2.6 * c.ram;
      const push = (d.lengthSq() > 1e-4 ? d.normalize() : fwd.clone()).addScaledVector(fwd, 0.8).normalize();
      // salta por los aires (más cuanto más rápido y más destructor)
      const f = Math.min(1.8, 0.4 + c.ram * 0.4);
      this.knocks.push({ h: n, v: push.multiplyScalar(sp * 0.55 * f).setY(Math.min(9, 2 + sp * 0.22 * f)), t: 0, spin: (Math.random() - 0.5) * 8 });
      if (dmg > 0 && n.health > 0) n.damage(dmg, h);
      g.audio?.event('hit');
      g.shake?.(Math.min(0.3, sp / 70));
      h.scripts?.forEach((s) => s.call('onRunOver', h, n, dmg));
      // el golpe frena (menos a los vehículos destructores)
      a.speed *= c.ram >= 2 ? 0.96 : 0.82;
    }
  }

  _updateKnocks(dt) {
    const g = this.game;
    for (const k of this.knocks) {
      const n = k.h;
      k.t += dt;
      if (n.destroyed) { k.done = true; continue; }
      if (k.rock !== undefined) {
        // vehículo golpeado: se desliza un poco y se balancea sobre la suspensión
        n.position.addScaledVector(k.v, dt);
        k.v.multiplyScalar(Math.exp(-5 * dt));
        n.object.rotation.z = k.rock * Math.sin(k.t * 14) * Math.exp(-k.t * 4);
        if (k.t > 1.2) { n.object.rotation.z = 0; k.done = true; }
        continue;
      }
      k.v.y -= 18 * dt;
      n.position.addScaledVector(k.v, dt);
      n.object.rotation.y += k.spin * dt;
      const gy = g.groundBelow(n.position.x, n.position.z, n.position.y + 1, n);
      if (n.position.y <= gy && k.v.y < 0) { n.position.y = gy; k.v.multiplyScalar(0.35); k.v.y = 0; if (k.v.lengthSq() < 0.3 || k.t > 3) k.done = true; }
    }
    this.knocks = this.knocks.filter((k) => !k.done);
  }

  // Choque en el punto "pt" (mundo) a "speed" m/s; "other" = lo que se ha golpeado
  crash(h, pt, speed, other) {
    const g = this.game, c = this.conf(h);
    if (speed < 3.5 || (h._crashT && g.time - h._crashT < 0.25)) return;
    h._crashT = g.time;
    const dmg = Math.max(0, speed - 3.5) * 3.2 * c.damage;
    this.deform(h, pt, Math.min(1, speed / 22));
    g.audio?.event(speed > 16 ? 'explosion' : 'hit');
    g.shake?.(Math.min(0.6, speed / 40));
    this._sparks(pt, speed);
    if (h.driver) g.damagePlayer(Math.max(0, (speed - 9) * 1.2));
    if (other && other.type === 'vehicle' && other !== h) { this.initHandle(other); this.deform(other, pt, Math.min(1, speed / 22) * Math.min(1.6, 0.5 + c.ram * 0.5)); this.applyDamage(other, Math.max(0, speed - 3.5) * 3.2 * 0.8 * c.ram * this.conf(other).damage); }
    else if (other && other.health > 0 && other.type !== 'vehicle') other.damage?.(Math.max(0, speed - 3.5) * 3.2 * 0.5 * c.ram, h);
    this.applyDamage(h, dmg);
  }

  applyDamage(h, n) {
    this.initHandle(h);
    if (h.wrecked || n <= 0) return;
    h.health = Math.max(0, h.health - n);
    h.scripts?.forEach((s) => s.call('onDamage', h, n));
    if (h.health <= 0) this.wreck(h);
  }

  // Abolla la carrocería alrededor del punto del golpe (la forma se queda deformada)
  deform(h, ptWorld, strength) {
    const c = this.conf(h);
    if (c.deform <= 0) return;
    const root = h.object;
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert();
    const P = ptWorld.clone().applyMatrix4(inv);           // punto del golpe en el espacio del vehículo
    const box = new THREE.Box3();
    root.traverse((o) => { if (o.isMesh && o.visible && !o.isSkinnedMesh) box.expandByObject(o); });
    box.applyMatrix4(inv);
    const center = box.getCenter(new V());
    const R = 0.7 + strength * 0.9;                          // radio de la abolladura (m)
    const depth = strength * c.deform * 0.55;                // hundimiento máximo por golpe
    const maxTotal = 0.25 + c.deform * 0.75;                 // deformación acumulada máxima
    const rel = new THREE.Matrix4(), relInv = new THREE.Matrix4(), v = new V(), dir = new V(), n3 = new THREE.Matrix3();
    root.traverse((o) => {
      if (!o.isMesh || !o.visible || o.isSkinnedMesh || !o.geometry?.attributes?.position) return;
      rel.multiplyMatrices(inv, o.matrixWorld);
      relInv.copy(rel).invert();
      n3.setFromMatrix4(relInv);
      if (!o.userData.ownGeo) { o.geometry = o.geometry.clone(); o.userData.ownGeo = true; }
      const pos = o.geometry.attributes.position;
      o.geometry.userData.orig ??= pos.array.slice();
      const orig = o.geometry.userData.orig;
      let changed = false;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(rel);
        const d = v.distanceTo(P);
        if (d > R) continue;
        const f = Math.pow(1 - d / R, 2) * (0.75 + 0.5 * Math.sin(i * 12.9898) ** 2);
        dir.subVectors(center, P).normalize().multiplyScalar(depth * f);
        dir.applyMatrix3(n3);
        let x = pos.getX(i) + dir.x, y = pos.getY(i) + dir.y, z = pos.getZ(i) + dir.z;
        const ox = orig[i * 3], oy = orig[i * 3 + 1], oz = orig[i * 3 + 2];
        const dx = x - ox, dy = y - oy, dz = z - oz, L = Math.hypot(dx, dy, dz);
        if (L > maxTotal) { const k = maxTotal / L; x = ox + dx * k; y = oy + dy * k; z = oz + dz * k; }
        pos.setXYZ(i, x, y, z);
        changed = true;
      }
      if (changed) { pos.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere(); }
    });
  }

  // Sin vida: queda quemado y humeando; el conductor sale despedido
  wreck(h) {
    if (h.wrecked) return;
    h.wrecked = true;
    const g = this.game;
    if (this.active?.h === h) { this.exit(true); g.damagePlayer(35); }
    g.audio?.event('explosion');
    g.shake?.(0.6);
    h.object.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      o.material = mats.map((m) => { const c = m.clone(); if (c.color) c.color.multiplyScalar(0.18); if (c.emissive) c.emissive.setRGB(0, 0, 0); return c; });
      if (!Array.isArray(o.material) || o.material.length === 1) o.material = o.material[0];
    });
    const p = h.object.position;
    for (let i = 0; i < 3; i++) this.deform(h, new V(p.x + (Math.random() - 0.5) * 3, p.y + 1, p.z + (Math.random() - 0.5) * 3), 0.8);
    this._sparks(new V(p.x, p.y + 1, p.z), 30);
    h.scripts?.forEach((s) => s.call('onDeath', h));
  }

  _sparks(pt, speed) {
    const g = this.game, n = Math.min(24, Math.round(speed));
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: Math.random() < 0.5 ? '#ffd060' : '#ff8a2a' }));
      m.position.copy(pt);
      g.scene.add(m);
      g.particles.push({ m, v: new V((Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6), r: new V(), life: 0.3 + Math.random() * 0.4 });
    }
  }

  // Humo y fuego de los vehículos dañados (cada fotograma, para todos)
  tick(dt) {
    const g = this.game;
    this.smoke ??= [];
    this._updateKnocks(dt);
    for (const h of g.handles) if (h.type === 'vehicle' && !h._vehInit) this.initHandle(h);
    this._updateLights();
    for (const h of g.handles) {
      if (h.type !== 'vehicle' || h.destroyed) continue;
      this.initHandle(h);
      const frac = h.maxHealth > 0 ? h.health / h.maxHealth : 1;
      if (frac > 0.4 && !h.wrecked) continue;
      h._smokeT = (h._smokeT || 0) - dt;
      if (h._smokeT > 0) continue;
      h._smokeT = h.wrecked ? 0.08 : 0.25 + frac * 0.4;
      const p = h.object.position, yaw = h.object.rotation.y;
      const front = new V(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(h.wrecked ? 0 : 1.2);
      const fire = h.wrecked || frac < 0.15;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 7, 5), new THREE.MeshBasicMaterial({ color: fire && Math.random() < 0.4 ? '#ff7a20' : frac < 0.2 || h.wrecked ? '#2a2a2a' : '#8c8c8c', transparent: true, opacity: 0.6, depthWrite: false }));
      m.position.set(p.x + front.x + (Math.random() - 0.5) * 0.4, p.y + 1.1, p.z + front.z + (Math.random() - 0.5) * 0.4);
      g.scene.add(m);
      this.smoke.push({ m, life: 1.6 + Math.random(), v: 0.9 + Math.random() * 0.8 });
    }
    for (const s of this.smoke) {
      s.life -= dt;
      s.m.position.y += s.v * dt;
      s.m.scale.multiplyScalar(1 + dt * 0.9);
      s.m.material.opacity = Math.max(0, Math.min(0.6, s.life * 0.35));
      if (s.life <= 0) { g.scene.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); }
    }
    this.smoke = this.smoke.filter((s) => s.life > 0);
    // barra de vida del vehículo que conduces
    const hud = g.hud?.vehbar;
    if (hud) {
      const a = this.active;
      hud.style.display = a ? 'block' : 'none';
      if (a) {
        const f = a.h.maxHealth > 0 ? a.h.health / a.h.maxHealth : 1; hud.firstChild.style.width = Math.round(f * 100) + '%'; hud.firstChild.style.background = f < 0.25 ? '#ff4d4d' : f < 0.5 ? '#ffb020' : '#4fd17a';
        const air = a.def.mode === 'heli' || a.def.mode === 'plane';
        hud.lastChild.textContent = `${a.h.name} · ${Math.round(f * 100)}%` + (air ? ` · Gas ${Math.round((a.throttle || 0) * 100)}% · ${Math.round(Math.abs(a.speed) * 3.6)} km/h${a.aim === 'mouse' ? ' · 🖱' : ''}` : ` · ${Math.round(Math.abs(a.speed) * 3.6)} km/h`);
      }
    }
  }

  // Suelo bajo el vehículo. Dentro de cuevas y túneles se usa el suelo de la cueva (no la montaña de encima)
  _groundProbe(x, z, maxY) {
    const g = this.game, C = g.terrain.caves;
    let y = C?.columnAt(x, z) ? C.groundAt(x, z, maxY - 0.5, 0.5) : g.terrain.heightAt(x, z);
    if (!isFinite(y)) y = g.terrain.heightAt(x, z);
    for (const sf of g._surfaces(x, z)) if (sf.y <= maxY && sf.y > y) y = sf.y;
    return y;
  }

  _caveBlocked(x, z, y, height) {
    const C = this.game.terrain.caves;
    return !!C?.columnAt(x, z) && (C.solidAt(x, y + height, z) || C.solidAt(x, y + height * 0.6, z));
  }

  _hits(x, z, y, r, height = 1.4) {
    for (const c of this.game._colliders) {
      if (c.h === this.active?.h || c.h.body) continue;   // los objetos dinámicos se apartan (física), no frenan en seco
      const b = c.box;
      if (x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && y + 0.6 < b.max.y && y + height > b.min.y) return c;
    }
    // objetos con colisión exacta (su forma): se choca con lo que se ve
    for (const c of this.game._meshColliders || []) {
      if (c.h === this.active?.h || c.h.body) continue;
      const mc = c.mc;
      for (const k of [0.75, 0.5]) if (mc.sphereHit(x, y + height * k, z, r * 0.8)) return { h: c.h, box: mc.box };
    }
    return null;
  }

  // Datos para los micro-códigos
  info() {
    const a = this.active;
    if (!a) return null;
    return { name: a.h.name, kind: a.h.data.vehicle?.kind || 'car', speed: Math.abs(a.speed), throttle: a.throttle, altitude: a.h.position.y - this.game.terrain.heightAt(a.h.position.x, a.h.position.z), handle: a.h };
  }
}

function lerpAngle(a, b, t) { return a + wrapAngle(b - a) * t; }
