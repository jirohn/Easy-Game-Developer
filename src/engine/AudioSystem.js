// Audio del juego: música de fondo, efectos de sonido y sonidos/músicas de ejemplo generados por el motor.
// Los sonidos y músicas integrados se sintetizan con código (originales del motor, libres de uso: CC0).
const TAU = Math.PI * 2;

// ======================= Sintetizador =======================
let seedState = 1;
const rnd = () => { seedState = (seedState * 16807) % 2147483647; return seedState / 2147483647; };

function wave(type, p) {
  switch (type) {
    case 'square': return p < 0.5 ? 1 : -1;
    case 'pulse': return p < 0.25 ? 1 : -1;
    case 'saw': return 2 * p - 1;
    case 'tri': return 4 * Math.abs(p - 0.5) - 1;
    default: return Math.sin(TAU * p);
  }
}

// Nota con barrido de frecuencia y envolvente
function tone(d, sr, { start = 0, dur, f0, f1 = f0, type = 'sine', vol = 0.5, attack = 0.004, decay = null, release = 0.02, vib = 0, vibRate = 6, pan = 0, R = null }) {
  const s0 = Math.floor(start * sr), n = Math.floor(dur * sr);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx >= d.length) break;
    const t = i / sr, k = t / dur;
    const f = f0 * Math.pow(f1 / f0, k) + (vib ? Math.sin(TAU * vibRate * t) * vib : 0);
    ph = (ph + f / sr) % 1;
    let v;
    if (type === 'bell') v = Math.sin(TAU * ph) + 0.35 * Math.sin(TAU * ph * 2.76) * Math.exp(-t * 6);
    else if (type === 'pluck') v = (wave('tri', ph) * 0.7 + Math.sin(TAU * ph * 2) * 0.3) * Math.exp(-t * 7);
    else v = wave(type, ph);
    const env = Math.min(1, t / attack) * (decay ? Math.exp(-t / decay) : 1) * Math.min(1, (dur - t) / release);
    const s = v * vol * env;
    if (R) { d[idx] += s * (1 - Math.max(0, pan)); R[idx] += s * (1 + Math.min(0, pan)); } else d[idx] += s;
  }
}

// Ruido filtrado (lp: 0..1, más bajo = más grave) con barrido opcional del filtro
function noise(d, sr, { start = 0, dur, vol = 0.5, decay = null, lp = 1, lp1 = lp, attack = 0.002, bell = false, hp = false, R = null, pan = 0 }) {
  const s0 = Math.floor(start * sr), n = Math.floor(dur * sr);
  let y = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx >= d.length) break;
    const t = i / sr, k = t / dur;
    const a = lp + (lp1 - lp) * k;
    const x = rnd() * 2 - 1;
    y += a * (x - y);
    let v = hp ? y - prev : y;
    prev = y;
    const env = Math.min(1, t / attack) * (decay ? Math.exp(-t / decay) : 1) * (bell ? Math.sin(Math.PI * k) : Math.min(1, (dur - t) / 0.01));
    const s = v * vol * env;
    if (R) { d[idx] += s * (1 - Math.max(0, pan)); R[idx] += s * (1 + Math.min(0, pan)); } else d[idx] += s;
  }
}

const SFX = {
  // claxon: dos notas a la vez (como un coche de verdad)
  horn: [0.6, (d, sr) => { for (const f of [370, 466]) tone(d, sr, { dur: 0.55, f0: f, type: 'square', vol: 0.09, attack: 0.012, release: 0.05, vib: 1.5, vibRate: 30 }); }],
  horn_big: [1.0, (d, sr) => { for (const f of [146, 185, 220]) tone(d, sr, { dur: 0.95, f0: f, type: 'saw', vol: 0.08, attack: 0.04, release: 0.12, vib: 0.8, vibRate: 5 }); }],
  horn_toy: [0.4, (d, sr) => { tone(d, sr, { dur: 0.16, f0: 620, type: 'square', vol: 0.12 }); tone(d, sr, { start: 0.2, dur: 0.18, f0: 620, type: 'square', vol: 0.12 }); }],
  coin: [0.5, (d, sr) => { tone(d, sr, { dur: 0.08, f0: 988, type: 'square', vol: 0.22 }); tone(d, sr, { start: 0.075, dur: 0.4, f0: 1319, type: 'square', vol: 0.22, decay: 0.12 }); }],
  jump: [0.3, (d, sr) => tone(d, sr, { dur: 0.28, f0: 260, f1: 760, type: 'square', vol: 0.18, decay: 0.22 })],
  hit: [0.25, (d, sr) => { noise(d, sr, { dur: 0.15, vol: 0.7, decay: 0.05, lp: 0.5 }); tone(d, sr, { dur: 0.2, f0: 170, f1: 55, vol: 0.7, decay: 0.07 }); }],
  hurt: [0.4, (d, sr) => tone(d, sr, { dur: 0.36, f0: 540, f1: 150, type: 'saw', vol: 0.25, decay: 0.2, vib: 40, vibRate: 30 })],
  swing: [0.25, (d, sr) => noise(d, sr, { dur: 0.22, vol: 0.6, lp: 0.04, lp1: 0.5, bell: true })],
  shoot: [0.25, (d, sr) => tone(d, sr, { dur: 0.22, f0: 1500, f1: 220, type: 'square', vol: 0.18, decay: 0.1 })],
  magic: [0.8, (d, sr) => { for (let i = 0; i < 10; i++) tone(d, sr, { start: i * 0.05, dur: 0.3, f0: 900 + i * 140, type: 'bell', vol: 0.09, decay: 0.12 }); }],
  explosion: [1.4, (d, sr) => { noise(d, sr, { dur: 1.3, vol: 1, decay: 0.38, lp: 0.6, lp1: 0.02 }); tone(d, sr, { dur: 0.7, f0: 95, f1: 28, vol: 0.7, decay: 0.25 }); }],
  pickup: [0.4, (d, sr) => [523, 659, 784, 1047].forEach((f, i) => tone(d, sr, { start: i * 0.06, dur: 0.12, f0: f, type: 'square', vol: 0.16, decay: 0.08 }))],
  powerup: [0.7, (d, sr) => tone(d, sr, { dur: 0.65, f0: 280, f1: 1400, type: 'square', vol: 0.15, vib: 60, vibRate: 18, decay: 0.5 })],
  break: [0.5, (d, sr) => { [0, 0.05, 0.12, 0.2].forEach((s, i) => noise(d, sr, { start: s, dur: 0.12, vol: 0.6 - i * 0.1, decay: 0.03, lp: 0.35 })); tone(d, sr, { dur: 0.3, f0: 150, f1: 45, vol: 0.6, decay: 0.08 }); }],
  build: [0.2, (d, sr) => { tone(d, sr, { dur: 0.14, f0: 230, f1: 110, vol: 0.6, decay: 0.04 }); noise(d, sr, { dur: 0.03, vol: 0.4, lp: 0.6 }); }],
  click: [0.06, (d, sr) => tone(d, sr, { dur: 0.04, f0: 1800, type: 'square', vol: 0.12, decay: 0.015 })],
  door: [0.8, (d, sr) => { tone(d, sr, { dur: 0.7, f0: 95, f1: 62, type: 'saw', vol: 0.18, vib: 9, vibRate: 11 }); noise(d, sr, { start: 0.62, dur: 0.12, vol: 0.5, decay: 0.03, lp: 0.2 }); }],
  step: [0.1, (d, sr) => noise(d, sr, { dur: 0.08, vol: 0.5, decay: 0.02, lp: 0.12 })],
  splash: [0.6, (d, sr) => noise(d, sr, { dur: 0.55, vol: 0.6, decay: 0.15, lp: 0.45, hp: true })],
  win: [1.6, (d, sr) => [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36], [784, 0.6], [1047, 0.72]].forEach(([f, s], i) => tone(d, sr, { start: s, dur: i === 5 ? 0.8 : 0.2, f0: f, type: 'square', vol: 0.16, decay: i === 5 ? 0.4 : 0.15 }))],
  lose: [1.6, (d, sr) => [392, 370, 349, 294].forEach((f, i) => tone(d, sr, { start: i * 0.3, dur: i === 3 ? 0.8 : 0.3, f0: f, type: 'tri', vol: 0.3, vib: i === 3 ? 6 : 0, decay: 0.4 }))],
  alarm: [1.0, (d, sr) => { for (let i = 0; i < 4; i++) tone(d, sr, { start: i * 0.25, dur: 0.2, f0: i % 2 ? 660 : 880, type: 'square', vol: 0.15 }); }],
  rain: [2, (d, sr) => noise(d, sr, { dur: 2, vol: 0.42, lp: 0.3, lp1: 0.55, attack: 0.08 })],
  thunder: [3, (d, sr) => {
    noise(d, sr, { dur: 2.8, vol: 0.95, decay: 0.75, lp: 0.3, lp1: 0.01, attack: 0.02 });
    tone(d, sr, { dur: 1.2, f0: 85, f1: 26, vol: 0.45, decay: 0.32 });
  }],
};

// ---------- Música: secuenciador sencillo ----------
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const SONGS = {
  aventura: { bpm: 132, key: 60, scale: 'major', prog: [0, 4, 5, 3], lead: 'square', bass: 'tri', drums: 'chip', arp: true, seed: 3 },
  isla: { bpm: 96, key: 65, scale: 'major', prog: [0, 5, 3, 4], lead: 'pluck', bass: 'tri', drums: 'soft', pad: true, seed: 7, swing: true },
  batalla: { bpm: 150, key: 57, scale: 'minor', prog: [0, 5, 6, 4], lead: 'saw', bass: 'saw', drums: 'rock', arp: true, seed: 11, eighthBass: true },
  misterio: { bpm: 70, key: 62, scale: 'minor', prog: [0, 3, 5, 4], lead: 'bell', bass: 'sine', drums: 'none', pad: true, seed: 5, sparse: true },
  menu: { bpm: 100, key: 67, scale: 'major', prog: [0, 3, 1, 4], lead: 'tri', bass: 'tri', drums: 'soft', pad: true, arp: true, seed: 9 },
  borondon: { bpm: 108, key: 62, scale: 'major', prog: [0, 3, 4, 0, 5, 3, 4, 4], lead: 'pluck', bass: 'tri', drums: 'soft', pad: true, arp: true, seed: 21, swing: true },
};

function renderSong(def, sr = 32000) {
  seedState = def.seed * 7919 + 1;
  const beat = 60 / def.bpm, bar = beat * 4;
  const bars = def.prog.length >= 8 ? def.prog.length : def.prog.length * 2;
  const len = bars * bar;
  const L = new Float32Array(Math.ceil(len * sr)), R = new Float32Array(L.length);
  const sc = SCALES[def.scale];
  const deg = (dg, oct = 0) => def.key + sc[((dg % 7) + 7) % 7] + 12 * (Math.floor(dg / 7) + oct);
  const pent = def.scale === 'major' ? [0, 1, 2, 4, 5] : [0, 2, 3, 4, 6];
  let lastNote = 2;
  for (let b = 0; b < bars; b++) {
    const root = def.prog[b % def.prog.length], t0 = b * bar;
    const chord = [deg(root), deg(root + 2), deg(root + 4)];
    // bajo
    const steps = def.eighthBass ? 8 : 4;
    for (let s = 0; s < steps; s++) {
      const n = deg(root, -2) + (s % 4 === 2 && !def.eighthBass ? 7 : 0);
      tone(L, sr, { start: t0 + s * bar / steps, dur: bar / steps * 0.9, f0: mtof(n), type: def.bass, vol: 0.22, decay: 0.35, R, pan: 0 });
    }
    // colchón armónico
    if (def.pad) for (const n of chord) tone(L, sr, { start: t0, dur: bar, f0: mtof(n - 12), type: 'tri', vol: 0.045, attack: 0.35, release: 0.3, R, pan: 0 });
    // arpegio
    if (def.arp) for (let s = 0; s < 8; s++) tone(L, sr, { start: t0 + s * beat / 2, dur: beat / 2 * 0.8, f0: mtof(chord[s % 3] + 12), type: def.lead === 'saw' ? 'pulse' : 'square', vol: 0.045, decay: 0.12, R, pan: 0.5 });
    // melodía
    const per = def.sparse ? 2 : 4;
    for (let s = 0; s < per; s++) {
      if (rnd() < (def.sparse ? 0.4 : 0.22) && !(b === bars - 1 && s === per - 1)) continue;
      let note;
      if (b === bars - 1 && s === per - 1) note = deg(0, 1);
      else {
        lastNote = Math.max(0, Math.min(pent.length * 2 - 1, lastNote + Math.round((rnd() - 0.5) * 4)));
        const p = pent[lastNote % pent.length] + 7 * Math.floor(lastNote / pent.length);
        note = rnd() < 0.5 ? chord[Math.floor(rnd() * 3)] + 12 : deg(p, 1);
      }
      const st = t0 + s * (bar / per) + (def.swing && s % 2 ? beat * 0.12 : 0);
      const dur = (bar / per) * (rnd() < 0.3 ? 0.5 : 0.95);
      tone(L, sr, { start: st, dur, f0: mtof(note), type: def.lead, vol: def.lead === 'saw' ? 0.07 : 0.1, decay: def.lead === 'bell' ? 0.8 : 0.5, vib: def.lead === 'square' ? 3 : 0, R, pan: -0.35 });
      if (rnd() < 0.3 && dur > beat) tone(L, sr, { start: st + dur / 2, dur: dur / 2, f0: mtof(note + (rnd() < 0.5 ? 2 : -1)), type: def.lead, vol: 0.06, decay: 0.3, R, pan: -0.35 });
    }
    // batería
    if (def.drums !== 'none') {
      for (let q = 0; q < 4; q++) {
        const t = t0 + q * beat;
        if (q === 0 || q === 2 || (def.drums === 'rock' && q === 3)) tone(L, sr, { start: t, dur: 0.18, f0: 130, f1: 42, vol: def.drums === 'soft' ? 0.35 : 0.55, decay: 0.08, R, pan: 0 });
        if ((q === 1 || q === 3) && def.drums !== 'soft') noise(L, sr, { start: t, dur: 0.15, vol: 0.28, decay: 0.05, lp: 0.6, R, pan: 0 });
        if (def.drums === 'soft' && (q === 1 || q === 3)) noise(L, sr, { start: t, dur: 0.06, vol: 0.12, decay: 0.02, lp: 0.9, hp: true, R, pan: 0.1 });
        for (const h of [0, 0.5]) noise(L, sr, { start: t + h * beat, dur: 0.04, vol: def.drums === 'soft' ? 0.05 : 0.08, decay: 0.012, lp: 0.95, hp: true, R, pan: -0.2 });
      }
    }
  }
  // limitador suave
  for (const ch of [L, R]) for (let i = 0; i < ch.length; i++) ch[i] = Math.tanh(ch[i] * 1.2) * 0.9;
  return { sr, channels: [L, R] };
}

// ======================= Catálogo integrado =======================
export const BUILTIN_SOUNDS = [
  { id: 'b_coin', name: 'Moneda', kind: 'sfx', gen: 'coin' },
  { id: 'b_jump', name: 'Salto', kind: 'sfx', gen: 'jump' },
  { id: 'b_hit', name: 'Golpe', kind: 'sfx', gen: 'hit' },
  { id: 'b_hurt', name: 'Daño', kind: 'sfx', gen: 'hurt' },
  { id: 'b_swing', name: 'Espadazo', kind: 'sfx', gen: 'swing' },
  { id: 'b_shoot', name: 'Disparo láser', kind: 'sfx', gen: 'shoot' },
  { id: 'b_magic', name: 'Magia', kind: 'sfx', gen: 'magic' },
  { id: 'b_explosion', name: 'Explosión', kind: 'sfx', gen: 'explosion' },
  { id: 'b_pickup', name: 'Recoger objeto', kind: 'sfx', gen: 'pickup' },
  { id: 'b_powerup', name: 'Potenciador', kind: 'sfx', gen: 'powerup' },
  { id: 'b_break', name: 'Romper', kind: 'sfx', gen: 'break' },
  { id: 'b_build', name: 'Construir', kind: 'sfx', gen: 'build' },
  { id: 'b_click', name: 'Clic de menú', kind: 'sfx', gen: 'click' },
  { id: 'b_door', name: 'Puerta', kind: 'sfx', gen: 'door' },
  { id: 'b_step', name: 'Paso', kind: 'sfx', gen: 'step' },
  { id: 'b_splash', name: 'Chapuzón', kind: 'sfx', gen: 'splash' },
  { id: 'b_win', name: 'Victoria', kind: 'sfx', gen: 'win' },
  { id: 'b_lose', name: 'Derrota', kind: 'sfx', gen: 'lose' },
  { id: 'b_alarm', name: 'Alarma', kind: 'sfx', gen: 'alarm' },
  { id: 'b_horn', name: 'Claxon', kind: 'sfx', gen: 'horn' },
  { id: 'b_horn_big', name: 'Bocina grave (barco/camión)', kind: 'sfx', gen: 'horn_big' },
  { id: 'b_horn_toy', name: 'Bocina de juguete', kind: 'sfx', gen: 'horn_toy' },
  { id: 'b_rain', name: 'Lluvia', kind: 'sfx', gen: 'rain' },
  { id: 'b_thunder', name: 'Trueno', kind: 'sfx', gen: 'thunder' },
  { id: 'b_m_aventura', name: 'Música: Aventura (chiptune)', kind: 'music', song: 'aventura' },
  { id: 'b_m_isla', name: 'Música: Isla tranquila', kind: 'music', song: 'isla' },
  { id: 'b_m_borondon', name: 'Música: San Borondón', kind: 'music', song: 'borondon' },
  { id: 'b_m_batalla', name: 'Música: Batalla', kind: 'music', song: 'batalla' },
  { id: 'b_m_misterio', name: 'Música: Misterio', kind: 'music', song: 'misterio' },
  { id: 'b_m_menu', name: 'Música: Menú', kind: 'music', song: 'menu' },
];

// Sonidos que el juego reproduce solo en cada evento (se cambian en la pestaña Audio)
import { condTrue } from './AnimRules.js';

// Condiciones para las reglas de sonido (las mismas que las de animación y alguna más)
export const SOUND_CONDS = [
  ['health', 'Vida (health)'], ['moving', 'En movimiento'], ['running', 'Corriendo'], ['crouching', 'Agachado'], ['onGround', 'En el suelo'],
  ['swimming', 'En el agua'], ['armed', 'Con arma en la mano'], ['night', 'De noche'], ['driving', 'Conduciendo'], ['always', 'Siempre'],
];
export const SOUND_RULE_WHEN = {
  event: 'Al hacer algo (saltar, atacar…)',
  start: 'Al empezar a cumplirse',
  while: 'Mientras se cumpla (en bucle)',
};
export function newSoundRule(o = {}) {
  return { id: 'srule_' + Math.random().toString(36).slice(2, 9), when: 'event', event: 'jump', cond: { kind: 'health', op: '<', value: 30 }, sound: '', replace: true, volume: 1, cooldown: 0, ...o };
}
export function newCustomSound(o = {}) {
  return { id: 'csnd_' + Math.random().toString(36).slice(2, 9), name: 'mi_sonido', sounds: [], random: true, volume: 1, ...o };
}
const condOk = (c, st) => (!c || !c.kind || c.kind === 'always' ? true : condTrue(c, st));

export const SOUND_EVENTS = {
  jump: 'Saltar', coin: 'Sumar a un contador', pickup: 'Recoger objeto', attack: 'Atacar', shoot: 'Disparar',
  hit: 'Golpear algo', hurt: 'Recibir daño', break: 'Romper algo', build: 'Construir', door: 'Abrir puerta',
  win: 'Victoria', lose: 'Derrota', click: 'Botón de menú',
};

export function defaultAudio() {
  return {
    music: 'b_m_aventura', menuMusic: 'b_m_menu', musicVolume: 0.5, sfxVolume: 0.8,
    events: { jump: 'b_jump', coin: 'b_coin', pickup: 'b_pickup', attack: 'b_swing', shoot: 'b_magic', hit: 'b_hit', hurt: 'b_hurt', break: 'b_break', build: 'b_build', door: 'b_door', win: 'b_win', lose: 'b_lose', click: 'b_click' },
  };
}

// ======================= Motor de audio =======================
export class AudioEngine {
  // getBuffer(assetId) → Promise<ArrayBuffer> para los sonidos importados
  constructor(project, getBuffer) {
    this.project = project;
    this.getBuffer = getBuffer;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = AC ? new AC() : null;
    this.buffers = new Map();
    this.music = null;
    this.musicName = null;
    this.lastPlay = new Map();
    if (!this.ctx) return;
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.musicGain.connect(this.master);
    this.sfxGain.connect(this.master);
    const a = project.audio || defaultAudio();
    this.musicGain.gain.value = a.musicVolume ?? 0.5;
    this.sfxGain.gain.value = a.sfxVolume ?? 0.8;
  }

  unlock() { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); }

  find(ref, depth = 0) {
    if (!ref) return null;
    const r = String(ref).toLowerCase();
    // sonido propio con nombre (varias variantes): elige una
    const cs = (this.project.audio?.custom || []).find((c) => c.id === ref || String(c.name || '').toLowerCase() === r);
    if (cs && depth < 3) {
      const list = (cs.sounds || []).filter(Boolean);
      if (!list.length) return null;
      cs._i = cs.random !== false ? Math.floor(Math.random() * list.length) : ((cs._i ?? -1) + 1) % list.length;
      const d = this.find(list[cs._i], depth + 1);
      return d ? { ...d, volume: (d.volume ?? 1) * (cs.volume ?? 1) } : null;
    }
    const all = [...(this.project.sounds || []), ...BUILTIN_SOUNDS];
    return all.find((s) => s.id === ref) || all.find((s) => s.name.toLowerCase() === r) || all.find((s) => s.name.toLowerCase().includes(r)) || null;
  }

  async buffer(def) {
    if (this.buffers.has(def.id)) return this.buffers.get(def.id);
    const p = (async () => {
      let data;
      if (def.gen) {
        const [len, fn] = SFX[def.gen];
        const sr = 44100, d = new Float32Array(Math.ceil(len * sr));
        seedState = 12345;
        fn(d, sr);
        data = { sr, channels: [d] };
      } else if (def.song) data = renderSong(SONGS[def.song]);
      else {
        const raw = await this.getBuffer(def.assetId);
        return await this.ctx.decodeAudioData(raw.slice(0));
      }
      const b = this.ctx.createBuffer(data.channels.length, data.channels[0].length, data.sr);
      data.channels.forEach((c, i) => b.copyToChannel(c, i));
      return b;
    })();
    this.buffers.set(def.id, p);
    p.catch(() => this.buffers.delete(def.id));
    return p;
  }

  // Precarga (las músicas integradas tardan un momento en generarse)
  preload(refs) { for (const r of refs) { const d = this.find(r); if (d && this.ctx) this.buffer(d).catch(() => {}); } }

  async play(ref, { volume = 1, pitch = 1, loop = false, throttle = 0.04 } = {}) {
    const def = this.find(ref);
    if (!def || !this.ctx) return null;
    const now = this.ctx.currentTime;
    if (now - (this.lastPlay.get(def.id) ?? -1) < throttle) return null;
    this.lastPlay.set(def.id, now);
    try {
      const buf = await this.buffer(def);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = loop;
      src.playbackRate.value = pitch;
      const g = this.ctx.createGain();
      g.gain.value = volume * (def.volume ?? 1);
      src.connect(g).connect(this.sfxGain);
      src.start();
      return { stop: () => { try { src.stop(); } catch { /* ya parado */ } }, gain: g };
    } catch (e) { console.warn('Sonido', def.name, e); return null; }
  }

  async playMusic(ref, { fade = 1, loop = true, volume = 1 } = {}) {
    const def = this.find(ref);
    if (!def || !this.ctx) return;
    if (this.musicName === def.id && this.music) return;
    this.stopMusic(fade);
    this.musicName = def.id;
    try {
      const buf = await this.buffer(def);
      if (this.musicName !== def.id) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = loop;
      const g = this.ctx.createGain();
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(volume * (def.volume ?? 1), t + Math.max(0.01, fade));
      src.connect(g).connect(this.musicGain);
      src.start();
      this.music = { src, g, def, startedAt: t, offset: 0 };
    } catch (e) { console.warn('Música', def.name, e); }
  }

  stopMusic(fade = 1) {
    const m = this.music;
    this.music = null;
    this.musicName = null;
    if (!m || !this.ctx) return;
    const t = this.ctx.currentTime;
    m.g.gain.cancelScheduledValues(t);
    m.g.gain.setValueAtTime(m.g.gain.value, t);
    m.g.gain.linearRampToValueAtTime(0.0001, t + Math.max(0.01, fade));
    try { m.src.stop(t + Math.max(0.01, fade) + 0.05); } catch { /* nada */ }
  }

  pauseMusic() { if (this.music) this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
  resumeMusic() { if (this.music) this.musicGain.gain.setTargetAtTime(this.project.audio?.musicVolume ?? 0.5, this.ctx.currentTime, 0.1); }

  setMusicVolume(v) { if (this.ctx) this.musicGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setSfxVolume(v) { if (this.ctx) this.sfxGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  // Sonido de un evento del juego (según la configuración del proyecto)
  event(name, opts = {}) {
    // reglas «al hacer algo»: pueden sustituir el sonido normal según una condición (p. ej. saltar con poca vida)
    const st = this.stateFn?.() || {};
    let replaced = false;
    for (const r of this.project.audio?.rules || []) {
      if (r.when !== 'event' || r.event !== name || !r.sound || !condOk(r.cond, st)) continue;
      if (!this._cool(r)) continue;
      this.play(r.sound, { throttle: 0.05, volume: r.volume ?? 1, ...opts });
      if (r.replace !== false) replaced = true;
    }
    if (replaced) return;
    const ref = (this.project.audio || defaultAudio()).events?.[name] ?? defaultAudio().events[name];
    if (ref) this.play(ref, { throttle: name === 'hurt' ? 0.35 : 0.05, ...opts });
  }

  _cool(r) {
    const now = this.ctx?.currentTime ?? 0;
    this._ruleT ??= new Map();
    if (r.cooldown > 0 && now - (this._ruleT.get(r.id) ?? -1e9) < r.cooldown) return false;
    this._ruleT.set(r.id, now);
    return true;
  }

  // Reglas «al empezar a cumplirse» y «mientras se cumpla» (las llama el juego en cada fotograma)
  updateRules(state) {
    const rules = this.project.audio?.rules || [];
    if (!rules.length || !this.ctx) return;
    this._prev ??= new Map();
    this._loops ??= new Map();
    for (const r of rules) {
      if (r.when === 'event' || !r.sound) continue;
      const on = condOk(r.cond, state);
      const was = this._prev.get(r.id) || false;
      this._prev.set(r.id, on);
      if (r.when === 'start') { if (on && !was && this._cool(r)) this.play(r.sound, { volume: r.volume ?? 1, throttle: 0.05 }); continue; }
      // mientras: bucle que entra y sale suave
      const L = this._loops.get(r.id);
      if (on && !L) {
        const slot = { pending: true };
        this._loops.set(r.id, slot);
        this.play(r.sound, { volume: 0.0001, loop: true, throttle: 0 }).then((h) => {
          if (!h) { this._loops.delete(r.id); return; }
          slot.h = h; slot.pending = false;
          const t = this.ctx.currentTime, v = (r.volume ?? 1) * (h.def?.volume ?? 1);
          h.gain.gain.cancelScheduledValues(t); h.gain.gain.setValueAtTime(0.0001, t); h.gain.gain.linearRampToValueAtTime(Math.max(0.0001, r.volume ?? 1), t + 0.4);
          if (slot.stop) this._fadeOut(slot);
        });
      } else if (!on && L) { L.stop = true; this._loops.delete(r.id); if (!L.pending) this._fadeOut(L); }
    }
  }

  _fadeOut(slot) {
    const h = slot.h;
    if (!h) return;
    const t = this.ctx.currentTime;
    h.gain.gain.cancelScheduledValues(t); h.gain.gain.setValueAtTime(h.gain.gain.value, t); h.gain.gain.linearRampToValueAtTime(0.0001, t + 0.5);
    setTimeout(() => h.stop(), 600);
  }

  stopRuleLoops() { for (const L of this._loops?.values() || []) { L.stop = true; if (!L.pending) this._fadeOut(L); } this._loops?.clear(); }

  dispose() {
    this.stopRuleLoops?.();
    this.stopMusic(0.05);
    try { this.ctx?.close(); } catch { /* nada */ }
  }
}

export { renderSong, SONGS, SFX };
