// Línea de tiempo de las cinemáticas (como un editor de vídeo):
// pistas de cámara (con su camino y su enfoque), caminos de personajes (invisibles, como las carreteras),
// manos/pies/mirada con IK (siguiendo un camino, quietos en un punto o agarrados a otro personaje),
// animaciones, diálogos, fundidos y acciones. Cada pista tiene «clips» con inicio y fin en segundos.
import * as THREE from 'three';
import { rideBones, twoBoneIK } from './VehicleRide.js';
import { boneKey } from './ModelSystem.js';
import { uid } from './utils.js';

const V = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = (k, t) => (k === 'linear' ? t : k === 'in' ? t * t : k === 'out' ? 1 - (1 - t) * (1 - t) : t * t * (3 - 2 * t));

export const TRACK_TYPES = {
  camera: { name: 'Cámara', icon: '🎥', color: '#e0a030' },
  actor: { name: 'Camino de personaje', icon: '🚶', color: '#4aa8ff' },
  ik: { name: 'Mano / pie / mirada (IK)', icon: '✋', color: '#ff7aa8' },
  anim: { name: 'Animación', icon: '💃', color: '#9b7aff' },
  say: { name: 'Diálogo', icon: '💬', color: '#5fd38d' },
  fade: { name: 'Fundido', icon: '🌓', color: '#888888' },
  event: { name: 'Acciones', icon: '⚡', color: '#ffd23f' },
  step: { name: 'Títulos, sonidos y más', icon: '🎬', color: '#c07850' },
};
// lo que puede hacer un clip de la pista 🎬 (los mismos «pasos» de siempre)
export const STEP_KINDS = {
  title: 'Título en pantalla', sound: 'Sonido', music: 'Música', shake: 'Temblor de cámara',
  choice: 'Pregunta (espera respuesta)', letterbox: 'Bandas negras', wait: 'Pausa', action: 'Acciones (espera a que acaben)',
};
export function stepLabel(st = {}) {
  switch (st.type) {
    case 'title': return '🎬 ' + (st.text || '');
    case 'sound': return '🔊 ' + (st.name || '');
    case 'music': return '🎵 ' + (st.name || 'parar música');
    case 'shake': return '📳 temblor';
    case 'choice': return '❓ ' + (st.text || 'pregunta');
    case 'letterbox': return st.on === false ? 'sin bandas' : 'bandas negras';
    case 'action': return `⚡ ${st.actions?.length || 0} acciones`;
    default: return st.type || '?';
  }
}
export const LIMBS = { handR: 'Mano derecha', handL: 'Mano izquierda', footR: 'Pie derecho', footL: 'Pie izquierdo', look: 'Mirada (cabeza)' };
export const ATTACH_BONES = { head: 'Cabeza', neck: 'Cuello', spine2: 'Pecho', spine: 'Barriga', hips: 'Cadera', lefthand: 'Mano izq.', righthand: 'Mano der.', leftshoulder: 'Hombro izq.', rightshoulder: 'Hombro der.', leftforearm: 'Antebrazo izq.', rightforearm: 'Antebrazo der.' };
export const IK_MODES = { path: 'Seguir un camino', point: 'Quieta en un punto', attach: 'Agarrada a otro personaje' };
export const LOOK_MODES = { actor: 'Un personaje u objeto', path: 'Un camino', point: 'Un punto fijo', ahead: 'Hacia donde va' };

export function newTrack(type, extra = {}) {
  const t = { id: uid('trk'), type, name: TRACK_TYPES[type].name, clips: [], ...extra };
  if (type === 'ik') { t.limb ??= 'handR'; t.target ??= 'player'; }
  if (type === 'actor' || type === 'anim') t.target ??= 'player';
  return t;
}

export function newClip(type, start, end, extra = {}) {
  const c = { id: uid('clp'), start: +start.toFixed(2), end: +end.toFixed(2), ...extra };
  switch (type) {
    case 'camera': Object.assign(c, { path: c.path || [], ease: 'smooth', fov: 50, look: { mode: 'actor', target: 'player', offset: [0, 1.5, 0] } }, extra); break;
    case 'actor': Object.assign(c, { path: c.path || [], anim: 'walk', endAnim: 'idle', ground: true }, extra); break;
    case 'ik': Object.assign(c, { mode: 'path', path: c.path || [], point: null, attach: { target: '', bone: 'head', offset: [0, 0, 0.1] }, blend: 0.4, hold: false }, extra); break;
    case 'anim': Object.assign(c, { anim: 'idle', once: false }, extra); break;
    case 'say': Object.assign(c, { speaker: '', text: '…' }, extra); break;
    case 'fade': Object.assign(c, { to: 1, color: '#000000' }, extra); break;
    case 'event': Object.assign(c, { actions: [] }, extra); break;
    case 'step': Object.assign(c, { step: { type: 'title', text: 'Título', sub: '', duration: 3 } }, extra); break;
  }
  return c;
}

export function migrateTimeline(tl) {
  tl ??= {};
  tl.duration ??= 10;
  tl.tracks ??= [];
  for (const t of tl.tracks) { t.id ??= uid('trk'); t.clips ??= []; for (const c of t.clips) c.id ??= uid('clp'); }
  return tl;
}

// ---------- caminos (curvas suaves por los puntos) ----------
const CURVES = new WeakMap();
export function pathCurve(pts) {
  if (!pts?.length) return null;
  const c = CURVES.get(pts);
  const key = JSON.stringify(pts);
  if (c && c.key === key) return c.curve;
  const v = pts.map((p) => new V(p[0], p[1], p[2]));
  let curve;
  if (v.length === 1) curve = { getPointAt: () => v[0].clone(), getTangentAt: () => new V(0, 0, 1), getLength: () => 0 };
  else if (v.length === 2) curve = new THREE.LineCurve3(v[0], v[1]);
  else curve = new THREE.CatmullRomCurve3(v, false, 'centripetal');
  CURVES.set(pts, { key, curve });
  return curve;
}
export const pathAt = (pts, u) => pathCurve(pts)?.getPointAt(clamp(u, 0, 1)) || null;

// puntos de un clip en el mundo: si el camino va «pegado» a un personaje (rel), los puntos son
// desplazamientos desde él y se mueven con él
export function clipPath(c, pos, key = 'path') {
  const pts = key === 'look' ? c.look?.path : c.path;
  if (!pts?.length) return pts;
  const ref = key === 'look' ? c.look?.rel : c.rel;
  let out = pts;
  if (ref) { const b = pos?.(ref); if (b) out = pts.map((p) => [p[0] + b.x, p[1] + b.y, p[2] + b.z]); }
  if (key === 'path' && c._from) out = [c._from, ...out];
  return out;
}

// clip activo de una pista en el tiempo t (o el último que ya terminó, para mantener su final)
export function activeClip(track, t) {
  let cur = null, last = null;
  for (const c of track.clips) {
    if (t >= c.start && t <= c.end) cur = c;
    else if (c.end < t && (!last || c.end > last.end)) last = c;
  }
  return { cur, last };
}
export const clipU = (c, t) => (c.end > c.start ? clamp((t - c.start) / (c.end - c.start), 0, 1) : 1);

// cámara en el tiempo t. ctx.pos(ref) → posición de un personaje/objeto; ctx.headY(ref) opcional
export function evalCamera(track, t, ctx) {
  const { cur, last } = activeClip(track, t);
  const c = cur || last;
  if (!c || !c.path?.length) return null;
  const u = cur ? ease(c.ease || 'smooth', clipU(c, t)) : 1;
  const path = clipPath(c, ctx.pos);
  const pos = pathAt(path, u);
  const L = c.look || {};
  let look = null;
  const off = new V().fromArray(L.offset || [0, 0, 0]);
  if (L.mode === 'actor' && L.target) { const p = ctx.pos(L.target); if (p) look = p.add(off); }
  else if (L.mode === 'path' && L.path?.length) look = pathAt(clipPath(c, ctx.pos, 'look'), u);
  else if (L.mode === 'point' && L.point) look = new V().fromArray(L.point);
  if (!look) {
    // hacia donde va el camino
    const t2 = pathCurve(path).getTangentAt ? pathCurve(path).getTangentAt(clamp(u, 0, 1)) : new V(0, 0, 1);
    look = pos.clone().addScaledVector(t2.lengthSq() > 0 ? t2.normalize() : new V(0, 0, 1), 10);
  }
  return { pos, look, fov: c.fov || 0 };
}

// ---------- en el juego ----------
export class TimelinePlayer {
  constructor(story, def) {
    this.S = story; this.g = story.game;
    this.tl = migrateTimeline(def.timeline);
    this.t = 0;
    this.done = false;
    this.fired = new Set();
    this.running = [];
    this.bones = new Map();
    this.actors = new Set();
    for (const tr of this.tl.tracks) if (tr.target && ['actor', 'anim', 'ik'].includes(tr.type)) { const h = this._h(tr.target); if (h) { h._cine = true; this.actors.add(h); } }
  }

  _h(ref) { return this.S._find(ref); }
  _pos(ref) {
    const h = this._h(ref);
    if (!h) return null;
    return (h === this.g.playerHandle ? this.g.p.pos : h.position).clone();
  }

  update(dt) {
    if (this.done) return true;
    // pasos que siguen (temblores, títulos…); una pregunta para el tiempo hasta que se responde
    let blocked = false;
    this.running = this.running.filter((r) => { const d = r.task.update(dt); if (d) r.task.finish?.(); else if (r.block) blocked = true; return !d; });
    // una pregunta o acción que nunca termina no puede dejar la cinemática parada para siempre
    this._blockT = blocked ? (this._blockT || 0) + dt : 0;
    if (blocked && this._blockT > 180) { for (const r of this.running) r.task.finish?.(); this.running = []; blocked = false; this._blockT = 0; }
    if (blocked && !this.skipping) return false;
    this.t += dt;
    const t = this.t, g = this.g, S = this.S, c = S.cin, skip = this.skipping;
    for (const tr of this.tl.tracks) {
      if (tr.muted) continue;
      switch (tr.type) {
        case 'camera': {
          const cam = evalCamera(tr, t, { pos: (r) => this._pos(r) });
          if (cam && c) c.cam = cam;
          break;
        }
        case 'actor': {
          const h = this._h(tr.target); if (!h) break;
          const { cur, last } = activeClip(tr, t);
          const k = cur || last; if (!k?.path?.length) break;
          const u = cur ? clipU(k, t) : 1;
          // «desde donde esté»: el primer punto es donde está el personaje al empezar el clip
          if (k.fromCurrent && !this.fired.has('from:' + k.id)) { this.fired.add('from:' + k.id); const p0 = this._pos(tr.target); k._from = p0 ? p0.toArray() : null; }
          const path = clipPath(k, (r) => this._pos(r));
          const p = pathAt(path, u), tan = pathCurve(path).getTangentAt?.(clamp(u, 0.001, 0.999)) || new V(0, 0, 1);
          if (k.ground !== false) p.y = g.groundBelow(p.x, p.z, p.y + 1.5);
          const yaw = Math.atan2(tan.x, tan.z);
          const anim = cur ? (k.anim || 'walk') : (k.endAnim || 'idle');
          if (h === g.playerHandle) { g.p.pos.copy(p); g.p.vel?.set(0, 0, 0); if (k.face !== 'keep' && cur) g.p.facing = yaw; g._cineAnim = anim; }
          else { h.position.copy(p); if (k.face !== 'keep' && cur) h.object.rotation.y = yaw; if (h._cineAnimNow !== anim) { h._cineAnimNow = anim; h.play(anim); } }
          break;
        }
        case 'anim': {
          const h = this._h(tr.target); if (!h) break;
          for (const k of tr.clips) {
            if (t >= k.start && !this.fired.has(k.id)) {
              this.fired.add(k.id);
              if (skip && k.once) continue;
              if (h === g.playerHandle) { if (k.once) g.playerAnim?.playOnce(k.anim); else g._cineAnim = k.anim; }
              else if (k.once) h.playOnce(k.anim); else { h._cineAnimNow = k.anim; h.play(k.anim); }
            }
          }
          break;
        }
        case 'say':
          for (const k of tr.clips) if (t >= k.start && !this.fired.has(k.id)) { this.fired.add(k.id); if (skip) continue; if (k.sound) (S.voice ? S.voice(k.sound) : S.api.sound.play(k.sound)); S.say(k.speaker, k.text, Math.max(0.5, k.end - k.start)); if (k.anim) this._h(k.speaker)?.playOnce?.(k.anim); }
          break;
        case 'fade': {
          const f = S.dom?.fade; if (!f) break;
          for (const k of tr.clips) {
            if (t < k.start) continue;
            if (!this.fired.has(k.id)) { this.fired.add(k.id); k._o0 = +f.style.opacity || 0; if (k.color) f.style.background = k.color; }
            f.style.opacity = String(k._o0 + ((k.to ?? 1) - k._o0) * clipU(k, t));
          }
          break;
        }
        case 'event':
          for (const k of tr.clips) if (t >= k.start && !this.fired.has(k.id)) { this.fired.add(k.id); S.run(k.actions || [], { cinematic: S.cin?.def.id }); }
          break;
        case 'step':
          for (const k of tr.clips) {
            if (t < k.start || this.fired.has(k.id) || !k.step) continue;
            this.fired.add(k.id);
            const st = k.step;
            // al saltar la cinemática solo cuentan la música y las acciones (para no perder el progreso)
            if (skip && !['music', 'action', 'letterbox'].includes(st.type)) continue;
            if (skip && st.type === 'action') { S.run(st.actions || [], { cinematic: S.cin?.def.id }); continue; }
            const dur = st.type === 'shake' || st.type === 'title' ? Math.max(0.1, k.end - k.start) : st.duration;
            const task = S._startStep({ ...st, duration: dur });
            if (task) this.running.push({ task, block: st.type === 'choice' || st.type === 'action' });
          }
          break;
      }
    }
    if (t >= (this.tl.duration || 0)) this.done = true;
    return this.done;
  }

  _bonesOf(h) {
    const rig = h === this.g.playerHandle ? this.g.playerRig : h.rig;
    if (!rig?.isModel) return null;
    if (!this.bones.has(rig)) {
      const b = rideBones(rig), map = new Map();
      rig.root.traverse((o) => { if (o.isBone) { const k = boneKey(o.name); if (!map.has(k)) map.set(k, o); } });
      b.byKey = map; b.head = map.get('head'); b.rig = rig;
      this.bones.set(rig, b);
    }
    return this.bones.get(rig);
  }

  _facing(h) { return h === this.g.playerHandle ? this.g.p.facing : h.object.rotation.y; }

  // dónde va la mano/pie en el tiempo t
  _ikTarget(k, u) {
    if (k.mode === 'point' && k.point) return new V().fromArray(k.point);
    if (k.mode === 'attach' && k.attach?.target) {
      const h = this._h(k.attach.target); if (!h) return null;
      const B = this._bonesOf(h);
      const bone = B?.byKey.get(k.attach.bone || 'head');
      const base = bone ? bone.getWorldPosition(new V()) : this._pos(k.attach.target).add(new V(0, 1.5, 0));
      const off = new V().fromArray(k.attach.offset || [0, 0, 0]).applyAxisAngle(new V(0, 1, 0), this._facing(h));
      return base.add(off);
    }
    if (k.path?.length) return pathAt(k.path, u);
    return null;
  }

  // después de las animaciones: manos, pies y mirada
  late() {
    const t = this.t;
    for (const tr of this.tl.tracks) {
      if (tr.type !== 'ik' || tr.muted) continue;
      const h = this._h(tr.target); if (!h) continue;
      const B = this._bonesOf(h); if (!B) continue;
      const { cur, last } = activeClip(tr, t);
      const k = cur || (last?.hold ? last : null);
      if (!k) continue;
      const u = cur ? clipU(k, t) : 1;
      // entra y sale suave (salvo si se queda agarrado al final)
      const bl = Math.max(0.01, k.blend ?? 0.4);
      const w = cur ? clamp(Math.min((t - k.start) / bl, k.hold ? 1 : (k.end - t) / bl), 0, 1) : 1;
      const target = this._ikTarget(k, u);
      if (!target || w <= 0) continue;
      B.rig.root.updateMatrixWorld(true);
      const yaw = this._facing(h), fwd = new V(Math.sin(yaw), 0, Math.cos(yaw)), right = new V(-Math.cos(yaw), 0, Math.sin(yaw)), up = new V(0, 1, 0);
      if (tr.limb === 'look') { lookAtBone(B.head, target, fwd, w); continue; }
      const chain = { handL: B.armL, handR: B.armR, footL: B.legL, footR: B.legR }[tr.limb];
      if (!chain?.[0]) continue;
      const root = chain[0].getWorldPosition(new V());
      const side = /L$/.test(tr.limb) ? -1 : 1;
      // codos hacia abajo y atrás, rodillas hacia delante
      const pole = /hand/.test(tr.limb) ? root.clone().addScaledVector(up, -0.5).addScaledVector(fwd, -0.4).addScaledVector(right, 0.3 * side) : root.clone().addScaledVector(fwd, 0.8).addScaledVector(up, -0.3);
      twoBoneIK(chain[0], chain[1], chain[2], target, pole, w);
    }
  }

  // al terminar (o saltarla): cada personaje acaba al final de su camino
  finish() {
    const g = this.g;
    if (!this.done) { this.skipping = true; this.t = this.tl.duration || 0; this.update(0); }
    for (const r of this.running) r.task.finish?.();
    this.running = [];
    this.done = true;
    for (const h of this.actors) { h._cine = false; h._cineAnimNow = null; }
    g._cineAnim = null;
  }
}

// la cabeza mira hacia un punto (sin pasarse de 70°)
function lookAtBone(head, target, fwd, w) {
  if (!head) return;
  const hp = head.getWorldPosition(new V());
  const want = target.clone().sub(hp).normalize();
  const ang = fwd.angleTo(want);
  if (ang > 1.22) want.copy(fwd).lerp(want, 1.22 / ang).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(fwd.clone().normalize(), want);
  const world = head.getWorldQuaternion(new THREE.Quaternion());
  const parent = head.parent ? head.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const local = parent.invert().multiply(q.multiply(world));
  head.quaternion.slerp(local, w);
  head.updateMatrixWorld(true);
}

// ---------- de la lista de pasos (cinemáticas antiguas o hechas en JSON) a la línea de tiempo ----------
// posOf(ref) → dónde está ese personaje/objeto en la escena (para los puntos «junto a Marcial»)
export function stepsToTimeline(steps = [], posOf = () => null) {
  const tracks = {}, order = [];
  const T = (key, type, extra = {}) => { if (!tracks[key]) { tracks[key] = newTrack(type, extra); order.push(key); } return tracks[key]; };
  const r2 = (v) => Math.round(v * 100) / 100;
  const refOf = (p) => (typeof p === 'string' ? p : p && !Array.isArray(p) && p.at ? p.at : null);
  const offOf = (p) => (typeof p === 'string' ? [0, 0, 0] : [...(p.offset || [0, 0, 0])].map((v, i) => v + (i === 1 ? p.y || 0 : 0)));
  const abs = (p) => {
    if (Array.isArray(p)) return p.map((v) => +v || 0);
    const ref = refOf(p); if (!ref) return [0, 0, 0];
    const b = posOf(ref), o = offOf(p);
    return b ? [r2(b.x + o[0]), r2(b.y + o[1]), r2(b.z + o[2])] : o;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let t = 0, end = 0;
  let cam = null; // { pos, look } como en el juego (referencias tal cual)
  let lastCam = null;
  const camClip = (start, len, p0, p1, l0, l1, ease, extra = {}) => {
    const tr = T('camera', 'camera');
    const c = newClip('camera', start, start + Math.max(0.05, len), { ease: ease || 'smooth', fov: 0, path: [], ...extra });
    const r0 = refOf(p0), r1 = refOf(p1);
    if (r0 && r0 === r1) { c.rel = r0; c.path = same(p0, p1) ? [offOf(p0)] : [offOf(p0), offOf(p1)]; }
    else { const a = abs(p0), b = abs(p1); c.path = same(a, b) ? [a] : [a, b]; }
    const q0 = refOf(l0), q1 = refOf(l1);
    if (q1 && (q0 === q1 || !l0)) c.look = { mode: 'actor', target: q1 === 'player' ? 'player' : q1, offset: offOf(l1) };
    else { const a = abs(l0 ?? l1), b = abs(l1 ?? l0); c.look = same(a, b) ? { mode: 'point', point: a } : { mode: 'path', path: [a, b] }; }
    tr.clips.push(c);
    lastCam = c;
    return c;
  };
  for (const s of steps) {
    if (!s || !s.type) continue;
    const dur = Math.max(0, +(s.duration ?? 0));
    let len = 0, blocks = s.wait !== false;
    switch (s.type) {
      case 'camera': {
        const p0 = s.from ?? cam?.pos ?? null, l0 = s.lookFrom ?? (s.from !== undefined && s.look !== undefined ? s.look : cam?.look ?? null);
        const p1 = s.to ?? s.from ?? p0, l1 = s.look ?? l0;
        len = dur;
        // un corte (sin duración) seguido de un movimiento que empieza en el mismo sitio → un solo clip
        if (s.from === undefined && lastCam && Math.abs(lastCam.start - t) < 0.02 && lastCam._cut && p0 && p1) {
          const cut = lastCam, tr = T('camera', 'camera');
          const c = camClip(t, len, p0, p1, l0, l1, s.ease);
          tr.clips = tr.clips.filter((x) => x !== c);
          cut.end = r2(t + Math.max(0.05, len));
          cut.path = c.path; cut.look = c.look; cut.ease = c.ease;
          if (c.rel) cut.rel = c.rel; else delete cut.rel;
          delete cut._cut; lastCam = cut;
        } else if (p0 || p1) {
          const c = camClip(t, len, p0 || p1, p1 || p0, l0, l1, s.ease);
          if (!len) c._cut = true;
        }
        cam = { pos: p1 ?? p0, look: l1 ?? l0 };
        break;
      }
      case 'orbit': {
        len = dur || 0;
        const around = s.around || 'player', r = s.radius ?? 8, h = s.height ?? 3, a0 = (s.from ?? 0) * Math.PI / 180, a1 = (s.to ?? 90) * Math.PI / 180;
        const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 0.4) + 1), path = [];
        for (let i = 0; i < n; i++) { const a = a0 + (a1 - a0) * i / (n - 1); path.push([r2(Math.sin(a) * r), h, r2(Math.cos(a) * r)]); }
        T('camera', 'camera').clips.push(newClip('camera', t, t + Math.max(0.05, len), { rel: around, path, ease: s.ease || 'smooth', fov: 0, look: { mode: 'actor', target: around, offset: [0, s.lookHeight ?? 1.2, 0] } }));
        cam = { pos: { at: around, offset: path[n - 1] }, look: { at: around, offset: [0, s.lookHeight ?? 1.2, 0] } };
        break;
      }
      case 'say': {
        len = s.duration ?? Math.max(2, Math.min(9, 1.6 + String(s.text || '').length * 0.055));
        T('say', 'say').clips.push(newClip('say', t, t + len, { speaker: s.speaker || '', text: s.text || '', ...(s.anim ? { anim: s.anim } : {}), ...(s.sound ? { sound: s.sound } : {}) }));
        break;
      }
      case 'fade':
        len = dur || 0.8;
        T('fade', 'fade').clips.push(newClip('fade', t, t + len, { to: s.to ?? 1, ...(s.color ? { color: s.color } : {}) }));
        break;
      case 'title':
        len = dur || 3;
        T('title', 'step', { name: '🎬 Títulos' }).clips.push(newClip('step', t, t + len, { step: { type: 'title', text: s.text || '', sub: s.sub || '' } }));
        break;
      case 'shake':
        len = dur || 0.6;
        T('shake', 'step', { name: '📳 Temblores' }).clips.push(newClip('step', t, t + len, { step: { type: 'shake', strength: s.strength ?? 0.25 } }));
        break;
      case 'sound': case 'music': {
        const st = { ...s }; delete st.wait; delete st.duration;
        T('audio', 'step', { name: '🔊 Sonido y música' }).clips.push(newClip('step', t, t + 0.4, { step: st }));
        blocks = false;
        break;
      }
      case 'letterbox':
        T('misc', 'step', { name: '🎬 Otros' }).clips.push(newClip('step', t, t + 0.3, { step: { type: 'letterbox', on: s.on !== false } }));
        blocks = false;
        break;
      case 'wait': len = dur || 1; break;
      case 'choice': {
        const st = { ...s }; delete st.wait;
        T('choice', 'step', { name: '❓ Preguntas' }).clips.push(newClip('step', t, t + 0.5, { step: st }));
        len = 0.5;
        break;
      }
      case 'action':
        if (s.await || s.wait !== undefined) {
          T('misc', 'step', { name: '🎬 Otros' }).clips.push(newClip('step', t, t + 0.3, { step: { type: 'action', actions: s.actions || [] } }));
          len = 0.3;
        } else { T('event', 'event').clips.push(newClip('event', t, t + 0.3, { actions: s.actions || [] })); blocks = false; }
        break;
      case 'actor': {
        const who = s.target || 'player';
        if (s.anim) T('anim:' + who, 'anim', { target: who, name: 'Animación' }).clips.push(newClip('anim', t, t + Math.max(0.5, dur || 1), { anim: s.anim, once: !!s.once }));
        if (s.moveTo !== undefined || s.teleport !== undefined) {
          const dest = s.moveTo !== undefined ? abs(s.moveTo) : abs(s.teleport);
          const from = s.teleport !== undefined ? abs(s.teleport) : null;
          let d = dur;
          if (!d && s.moveTo !== undefined) { const b = from || (posOf(who) ? posOf(who).toArray() : dest); d = Math.max(0.5, Math.hypot(dest[0] - b[0], dest[2] - b[2]) / (s.speed ?? 2.2)); }
          const path = s.moveTo !== undefined ? (from ? [from, dest] : [dest]) : [dest];
          T('actor:' + who, 'actor', { target: who, name: 'Camino' }).clips.push(newClip('actor', t, t + Math.max(0.1, d || 0.1), { path, anim: s.walkAnim || 'walk', endAnim: s.endAnim || 'idle', ground: s.ground !== false, ...(s.moveTo !== undefined && !from ? { fromCurrent: true } : {}) }));
          len = s.moveTo !== undefined ? d : 0;
        } else len = dur;
        if (!len) blocks = false;
        break;
      }
      default:
        T('misc', 'step', { name: '🎬 Otros' }).clips.push(newClip('step', t, t + 0.3, { step: { ...s } }));
        blocks = false;
    }
    end = Math.max(end, t + len, t + 0.4);
    if (blocks) t += len;
  }
  // cada clip de cámara dura hasta que empieza el siguiente (como en el juego, la cámara se queda quieta)
  const tl = { duration: Math.max(1, Math.ceil((Math.max(end, t) + 0.5) * 2) / 2), tracks: order.map((k) => tracks[k]) };
  for (const tr of tl.tracks) for (const c of tr.clips) { delete c._cut; c.start = r2(c.start); c.end = r2(Math.min(tl.duration, c.end)); }
  return tl;
}
