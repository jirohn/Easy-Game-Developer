// Reproductor de animaciones por keyframes (rotaciones de piezas del rig)
import { PART_NAMES } from './CharacterBuilder.js';
import { DEG, lerp } from './utils.js';

const smooth = (u) => u * u * (3 - 2 * u);

export function sampleTrack(keys, t) {
  if (!keys || !keys.length) return [0, 0, 0];
  if (t <= keys[0].t) return keys[0].r;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b.t) {
      const u = smooth((t - a.t) / ((b.t - a.t) || 1));
      return [lerp(a.r[0], b.r[0], u), lerp(a.r[1], b.r[1], u), lerp(a.r[2], b.r[2], u)];
    }
  }
  return keys[keys.length - 1].r;
}

export class Animator {
  constructor(rig, clips = []) {
    this.parts = rig.parts;
    this.setClips(clips);
    this.current = null;
    this.time = 0;
    this.speed = 1;
    this.blend = 1;
    this.blendFrom = {};
    this.oneShot = null;
  }

  setClips(clips) {
    this.clips = {};
    for (const c of clips || []) this.clips[c.name] = c;
  }

  has(name) { return !!this.clips[name]; }

  play(name, { restart = false, speed = 1, force = false } = {}) {
    if (!this.clips[name]) return;
    if (this.oneShot && !force) { this.oneShot.back = name; return; }
    if (this.current === name && !restart) { this.speed = speed; return; }
    for (const n of PART_NAMES) {
      const r = this.parts[n]?.rotation;
      if (r) this.blendFrom[n] = [r.x, r.y, r.z];
    }
    if (force) this.oneShot = null;
    this.current = name;
    this.time = 0;
    this.blend = 0;
    this.speed = speed;
  }

  playOnce(name, onDone, speed = 1) {
    if (!this.clips[name]) { onDone?.(); return; }
    const back = this.oneShot ? this.oneShot.back : this.current;
    this.oneShot = null;
    this.play(name, { restart: true, speed });
    this.oneShot = { name, back, onDone };
  }

  update(dt) {
    if (!this.current) return;
    const clip = this.clips[this.current];
    if (!clip) return;
    this.blend = Math.min(1, this.blend + dt / 0.15);
    this.time += dt * this.speed;
    if (this.time >= clip.duration) {
      if (this.oneShot && this.oneShot.name === this.current) {
        const o = this.oneShot;
        this.oneShot = null;
        this.time = clip.duration;
        this.apply(clip, clip.duration);
        o.onDone?.();
        if (o.back && !this.oneShot) this.play(o.back, { force: true });
        return;
      }
      this.time = clip.loop !== false ? this.time % clip.duration : clip.duration;
    }
    this.apply(clip, this.time);
  }

  // Aplica una pose (con mezcla suave desde la animación anterior)
  apply(clip, t, blend = this.blend) {
    for (const n of PART_NAMES) {
      const part = this.parts[n];
      if (!part) continue;
      const r = sampleTrack(clip.tracks?.[n], t);
      let x = r[0] * DEG, y = r[1] * DEG, z = r[2] * DEG;
      const f = this.blendFrom[n];
      if (blend < 1 && f) { x = lerp(f[0], x, blend); y = lerp(f[1], y, blend); z = lerp(f[2], z, blend); }
      part.rotation.set(x, y, z);
    }
  }

  pose(clip, t) { this.apply(clip, t, 1); }
}
