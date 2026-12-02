// Generador de sonidos y música: todo se sintetiza en el propio ordenador (gratis y sin conexión).
// - Efectos estilo «sfxr»: onda + tono que sube/baja + vibrato + envolvente + ruido + filtros.
// - Música: acordes, bajo, arpegio/melodía y batería sintetizados, en bucle.
// La IA (la que tengas configurada en EGD) solo escribe la «receta» en JSON; el sonido lo hace este archivo.

const R = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (Number.isFinite(+v) ? +v : d);

// ---------- Efectos ----------
export const SFX_PRESETS = {
  jump: { name: '🦘 Salto' },
  coin: { name: '🪙 Moneda' },
  laser: { name: '🔫 Láser' },
  shot: { name: '💥 Disparo' },
  explosion: { name: '💣 Explosión' },
  hit: { name: '🥊 Golpe' },
  powerup: { name: '⭐ Power-up' },
  blip: { name: '🔘 Clic / menú' },
  hurt: { name: '🤕 Daño' },
  step: { name: '👣 Paso' },
  magic: { name: '🔮 Magia' },
  door: { name: '🚪 Puerta' },
};

// Receta por defecto (todos los campos que entiende el sintetizador)
export function sfxDefaults() {
  return {
    wave: 'square',      // square | saw | sine | triangle | noise
    freq: 440,           // Hz al empezar
    freqEnd: 440,        // Hz al terminar (deslizamiento)
    curve: 1,            // 1 lineal, >1 cae rápido al principio
    vibrato: 0,          // profundidad (0–1)
    vibratoRate: 8,      // Hz
    arp: 1,              // multiplica el tono a mitad (1 = nada, 2 = octava arriba)
    arpAt: 0.5,          // cuándo (0–1)
    attack: 0.005,
    sustain: 0.08,
    decay: 0.15,
    punch: 0,            // golpe de volumen al empezar (0–1)
    noise: 0,            // mezcla de ruido (0–1)
    lowpass: 1,          // 0–1 (1 = sin filtro)
    lowpassEnd: 1,
    highpass: 0,         // 0–1
    duty: 0.5,           // ancho de pulso de la onda cuadrada
    repeat: 0,           // repeticiones (0 = ninguna)
    repeatGap: 0.08,
    bitcrush: 0,         // 0–1 (sonido «8 bits»)
    volume: 0.7,
  };
}

export function sfxPreset(kind) {
  const p = sfxDefaults();
  switch (kind) {
    case 'jump': Object.assign(p, { wave: pick(['square', 'square', 'triangle']), freq: R(260, 420), freqEnd: R(650, 900), curve: 0.7, sustain: R(0.05, 0.1), decay: R(0.12, 0.2), duty: R(0.3, 0.5) }); break;
    case 'coin': Object.assign(p, { wave: pick(['square', 'sine', 'triangle']), freq: R(900, 1300), freqEnd: 0, arp: pick([1.25, 1.33, 1.5]), arpAt: R(0.15, 0.3), sustain: R(0.05, 0.1), decay: R(0.2, 0.35), punch: 0.4 }); p.freqEnd = p.freq; break;
    case 'laser': Object.assign(p, { wave: pick(['saw', 'square', 'sine']), freq: R(1200, 2200), freqEnd: R(150, 400), curve: 2, sustain: R(0.04, 0.08), decay: R(0.08, 0.16), duty: R(0.1, 0.4), vibrato: R(0, 0.2) }); break;
    case 'shot': Object.assign(p, { wave: 'noise', freq: R(500, 900), freqEnd: 80, curve: 2.5, noise: 1, sustain: 0.02, decay: R(0.15, 0.25), punch: 0.8, lowpass: R(0.5, 0.8), lowpassEnd: 0.15 }); break;
    case 'explosion': Object.assign(p, { wave: 'noise', freq: R(120, 260), freqEnd: 30, curve: 1.5, noise: 1, attack: 0.002, sustain: R(0.1, 0.2), decay: R(0.6, 1.1), punch: 1, lowpass: R(0.4, 0.6), lowpassEnd: 0.05, volume: 0.9 }); break;
    case 'hit': Object.assign(p, { wave: pick(['noise', 'square']), freq: R(180, 320), freqEnd: R(60, 100), curve: 2, noise: 0.6, sustain: 0.01, decay: R(0.08, 0.14), punch: 0.9, lowpass: 0.5, lowpassEnd: 0.2 }); break;
    case 'powerup': Object.assign(p, { wave: pick(['square', 'triangle', 'saw']), freq: R(250, 400), freqEnd: R(900, 1400), curve: 0.9, vibrato: R(0.05, 0.2), vibratoRate: R(10, 18), sustain: R(0.25, 0.4), decay: R(0.15, 0.3), repeat: pick([0, 1, 2]), repeatGap: 0.12 }); break;
    case 'blip': Object.assign(p, { wave: pick(['square', 'sine']), freq: R(600, 1100), sustain: 0.02, decay: R(0.04, 0.08), duty: 0.5 }); p.freqEnd = p.freq; break;
    case 'hurt': Object.assign(p, { wave: pick(['square', 'saw']), freq: R(400, 600), freqEnd: R(120, 200), curve: 1.4, noise: R(0.1, 0.35), sustain: 0.05, decay: R(0.18, 0.3), punch: 0.5, lowpass: 0.8 }); break;
    case 'step': Object.assign(p, { wave: 'noise', freq: R(180, 300), freqEnd: 90, noise: 1, attack: 0.001, sustain: 0.005, decay: R(0.05, 0.09), lowpass: R(0.18, 0.3), lowpassEnd: 0.1, volume: 0.6 }); break;
    case 'magic': Object.assign(p, { wave: pick(['sine', 'triangle']), freq: R(600, 900), freqEnd: R(1500, 2400), curve: 0.8, vibrato: R(0.2, 0.45), vibratoRate: R(5, 9), attack: 0.08, sustain: R(0.3, 0.5), decay: R(0.4, 0.7), noise: 0.05, repeat: 0 }); break;
    case 'door': Object.assign(p, { wave: 'saw', freq: R(70, 110), freqEnd: R(50, 70), noise: 0.3, attack: 0.05, sustain: R(0.35, 0.6), decay: 0.25, vibrato: R(0.1, 0.3), vibratoRate: R(14, 24), lowpass: 0.35, lowpassEnd: 0.25 }); break;
    default: {
      const k = pick(Object.keys(SFX_PRESETS));
      return sfxPreset(k);
    }
  }
  return p;
}

// Una receta cualquiera (de la IA o editada) a valores seguros
export function cleanSfx(o = {}) {
  const d = sfxDefaults(), p = { ...d };
  p.wave = ['square', 'saw', 'sine', 'triangle', 'noise'].includes(o.wave) ? o.wave : d.wave;
  p.freq = clamp(num(o.freq, d.freq), 20, 8000);
  p.freqEnd = clamp(num(o.freqEnd, p.freq), 20, 8000);
  p.curve = clamp(num(o.curve, 1), 0.2, 5);
  p.vibrato = clamp(num(o.vibrato, 0), 0, 1);
  p.vibratoRate = clamp(num(o.vibratoRate, 8), 0.5, 40);
  p.arp = clamp(num(o.arp, 1), 0.25, 4);
  p.arpAt = clamp(num(o.arpAt, 0.5), 0, 1);
  p.attack = clamp(num(o.attack, d.attack), 0.001, 2);
  p.sustain = clamp(num(o.sustain, d.sustain), 0, 4);
  p.decay = clamp(num(o.decay, d.decay), 0.01, 4);
  p.punch = clamp(num(o.punch, 0), 0, 1);
  p.noise = clamp(num(o.noise, p.wave === 'noise' ? 1 : 0), 0, 1);
  p.lowpass = clamp(num(o.lowpass, 1), 0.02, 1);
  p.lowpassEnd = clamp(num(o.lowpassEnd, p.lowpass), 0.02, 1);
  p.highpass = clamp(num(o.highpass, 0), 0, 0.95);
  p.duty = clamp(num(o.duty, 0.5), 0.05, 0.95);
  p.repeat = Math.round(clamp(num(o.repeat, 0), 0, 6));
  p.repeatGap = clamp(num(o.repeatGap, 0.08), 0.02, 1);
  p.bitcrush = clamp(num(o.bitcrush, 0), 0, 1);
  p.volume = clamp(num(o.volume, 0.7), 0.05, 1);
  return p;
}

// Sintetiza la receta a un Float32Array (mono)
export function renderSfx(o, sr = 44100) {
  const p = cleanSfx(o);
  const one = p.attack + p.sustain + p.decay;
  const total = one * (p.repeat + 1) + p.repeatGap * p.repeat + 0.02;
  const n = Math.min(Math.ceil(total * sr), sr * 12);
  const out = new Float32Array(n);
  let phase = 0, noiseVal = 0, noiseT = 0, lp = 0, hp = 0, prevIn = 0;
  const period = one + p.repeatGap;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const rep = Math.min(p.repeat, Math.floor(t / period));
    const lt = t - rep * period;
    if (lt > one) { out[i] = 0; continue; }
    const k = lt / one;
    // envolvente
    let env;
    if (lt < p.attack) env = lt / p.attack;
    else if (lt < p.attack + p.sustain) env = 1 + p.punch * (1 - (lt - p.attack) / Math.max(1e-4, p.sustain));
    else env = Math.pow(1 - (lt - p.attack - p.sustain) / p.decay, 1.6);
    env = Math.max(0, env);
    // tono
    let f = p.freq + (p.freqEnd - p.freq) * Math.pow(k, p.curve);
    if (p.arp !== 1 && k >= p.arpAt) f *= p.arp;
    if (p.vibrato) f *= 1 + Math.sin(2 * Math.PI * p.vibratoRate * lt) * p.vibrato * 0.25;
    f *= 1 + rep * 0.06;   // cada repetición un poco más aguda
    phase = (phase + f / sr) % 1;
    let s;
    switch (p.wave) {
      case 'saw': s = 2 * phase - 1; break;
      case 'sine': s = Math.sin(2 * Math.PI * phase); break;
      case 'triangle': s = 1 - 4 * Math.abs(phase - 0.5); break;
      case 'noise': s = 0; break;
      default: s = phase < p.duty ? 0.8 : -0.8;
    }
    // ruido «de muestreo» a la frecuencia actual (suena más grave cuando baja el tono)
    noiseT += f / sr * 8;
    if (noiseT >= 1) { noiseT -= 1; noiseVal = Math.random() * 2 - 1; }
    s = s * (1 - p.noise) + noiseVal * p.noise;
    // filtros
    const cut = p.lowpass + (p.lowpassEnd - p.lowpass) * k;
    const a = Math.min(1, cut * cut * 1.2);
    lp += (s - lp) * a;
    s = lp;
    if (p.highpass > 0) { hp = 0.999 * (hp + s - prevIn) * (1 - p.highpass * 0.5) ; prevIn = s; s = hp; }
    if (p.bitcrush > 0) { const steps = Math.round(64 - p.bitcrush * 58); s = Math.round(s * steps) / steps; }
    out[i] = s * env * p.volume;
  }
  return normalize(out, 0.9);
}

// ---------- Música ----------
export const MUSIC_STYLES = {
  calm: { name: '🌅 Tranquila', bpm: [70, 88], scale: 'major', drums: 'soft', lead: 'pluck' },
  adventure: { name: '🗺️ Aventura', bpm: [100, 124], scale: 'major', drums: 'rock', lead: 'lead' },
  tension: { name: '😰 Tensión', bpm: [84, 100], scale: 'minor', drums: 'pulse', lead: 'pad' },
  battle: { name: '⚔️ Batalla', bpm: [132, 156], scale: 'minor', drums: 'fast', lead: 'lead' },
  mystery: { name: '🕯️ Misterio', bpm: [64, 80], scale: 'dorian', drums: 'none', lead: 'pad' },
  chiptune: { name: '👾 Chiptune', bpm: [120, 150], scale: 'major', drums: 'chip', lead: 'chip' },
  horror: { name: '🧟 Terror', bpm: [56, 70], scale: 'phrygian', drums: 'none', lead: 'drone' },
};
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10], pentatonic: [0, 2, 4, 7, 9], blues: [0, 3, 5, 6, 7, 10],
};
const PROGS = {
  major: [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 4, 4], [0, 5, 1, 4]],
  minor: [[0, 5, 2, 6], [0, 3, 4, 4], [0, 6, 5, 4], [0, 5, 3, 4]],
  dorian: [[0, 3, 0, 6], [0, 1, 3, 0]],
  phrygian: [[0, 1, 0, 6], [0, 1, 6, 0]],
  pentatonic: [[0, 3, 4, 0]], blues: [[0, 0, 3, 0, 4, 3, 0, 4]],
};
const NOTE_NAMES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
function noteToMidi(n) {
  if (typeof n === 'number') return n;
  const m = /^([a-gA-G])([#b]?)(-?\d)$/.exec(String(n || '').trim());
  if (!m) return 60;
  return 12 * (+m[3] + 1) + NOTE_NAMES[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Compone una canción (receta) sin IA
export function composeSong(style = 'adventure', { bars = 16, seed = null } = {}) {
  const st = MUSIC_STYLES[style] || MUSIC_STYLES.adventure;
  const scaleName = st.scale;
  const scale = SCALES[scaleName];
  const root = 45 + Math.floor(R(0, 7));   // La2..Mi3 aprox.
  const bpm = Math.round(R(st.bpm[0], st.bpm[1]));
  const prog = pick(PROGS[scaleName] || PROGS.major);
  const deg = (d, oct = 0) => root + scale[((d % scale.length) + scale.length) % scale.length] + 12 * (oct + Math.floor(d / scale.length));
  const tracks = { chords: [], bass: [], lead: [], drums: [] };
  const steps = 16;   // semicorcheas por compás
  // melodía: motivo de 2 compases repetido con variaciones
  const motif = [];
  for (let s = 0; s < steps * 2; s += pick([2, 2, 4, 4, 1, 3])) motif.push([s, Math.floor(R(0, 7)), pick([2, 2, 4, 3])]);
  for (let b = 0; b < bars; b++) {
    const c = prog[b % prog.length];
    const at = b * steps;
    if (st.lead !== 'drone' || b % 2 === 0) tracks.chords.push([at, [deg(c, 1), deg(c + 2, 1), deg(c + 4, 1)], st.lead === 'drone' ? 32 : 16, 0.35]);
    // bajo
    const bassPat = style === 'battle' || style === 'chiptune' ? [0, 2, 4, 6, 8, 10, 12, 14] : style === 'calm' || style === 'mystery' || style === 'horror' ? [0] : [0, 6, 8, 12];
    for (const s of bassPat) tracks.bass.push([at + s, deg(c, -1), style === 'calm' ? 14 : 2, 0.7]);
    // melodía (no en todos los compases: deja respirar)
    if (st.lead !== 'drone' && (b % 8 < 6)) {
      for (const [s, d, len] of motif.filter(([s]) => s >= (b % 2) * steps && s < (b % 2 + 1) * steps)) {
        const v = b % 4 === 3 ? Math.floor(R(-1, 2)) : 0;
        tracks.lead.push([at + s - (b % 2) * steps, deg(c + d + v, 2), len, 0.5]);
      }
    } else if (st.lead === 'drone' && b % 4 === 2) tracks.lead.push([at + 8, deg(c + pick([1, 5, 6]), 2), 8, 0.3]);
    // batería
    const dr = st.drums;
    if (dr !== 'none' && !(b === 0 && style !== 'battle')) {
      for (let s = 0; s < steps; s++) {
        const k = dr === 'rock' ? (s === 0 || s === 8 || s === 10) : dr === 'fast' ? s % 4 === 0 : dr === 'chip' ? s % 8 === 0 : dr === 'pulse' ? s % 8 === 0 : s === 0;
        const sn = dr === 'soft' ? false : dr === 'pulse' ? false : s === 4 || s === 12;
        const hh = dr === 'soft' ? s % 4 === 2 : dr === 'pulse' ? s % 2 === 0 : s % 2 === 0;
        if (k) tracks.drums.push([at + s, 'kick', 1, 0.9]);
        if (sn) tracks.drums.push([at + s, 'snare', 1, 0.7]);
        if (hh) tracks.drums.push([at + s, 'hat', 1, dr === 'soft' ? 0.25 : 0.35]);
      }
    }
  }
  return { bpm, bars, steps, lead: st.lead, tracks };
}

export function cleanSong(o = {}) {
  const bpm = clamp(num(o.bpm, 110), 40, 220);
  const bars = Math.round(clamp(num(o.bars, 16), 1, 64));
  const steps = Math.round(clamp(num(o.steps, 16), 4, 32));
  const T = o.tracks || {};
  const list = (a) => (Array.isArray(a) ? a.filter((x) => Array.isArray(x) && x.length >= 2).slice(0, 4000) : []);
  return {
    bpm, bars, steps, lead: ['lead', 'pluck', 'pad', 'chip', 'drone'].includes(o.lead) ? o.lead : 'lead',
    tracks: { chords: list(T.chords), bass: list(T.bass), lead: list(T.lead), drums: list(T.drums) },
  };
}

// Sintetiza la canción a estéreo (dos Float32Array)
export function renderSong(o, sr = 44100) {
  const song = cleanSong(o);
  const stepDur = 60 / song.bpm / 4;
  const len = song.bars * song.steps * stepDur;
  const n = Math.min(Math.ceil((len + 0.05) * sr), sr * 240);
  const L = new Float32Array(n), Rr = new Float32Array(n);
  const add = (i, v, pan = 0) => { if (i >= 0 && i < n) { L[i] += v * (1 - Math.max(0, pan)); Rr[i] += v * (1 + Math.min(0, pan)); } };
  const voice = (start, dur, midi, vel, kind, pan) => {
    const f = mtof(noteToMidi(midi));
    const i0 = Math.floor(start * sr), len2 = Math.floor(Math.min(dur + 0.3, 8) * sr);
    let ph = 0, ph2 = 0, lp = 0;
    for (let j = 0; j < len2; j++) {
      const t = j / sr;
      let env;
      if (kind === 'pluck' || kind === 'chip') env = Math.exp(-t * (kind === 'chip' ? 6 : 4.5)) * (t < dur ? 1 : Math.exp(-(t - dur) * 20));
      else if (kind === 'pad' || kind === 'drone') env = Math.min(1, t / 0.35) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.3));
      else env = Math.min(1, t / 0.01) * (t < dur ? 0.85 + 0.15 * Math.exp(-t * 6) : Math.max(0, 1 - (t - dur) / 0.08));
      if (env <= 0 && t > dur) break;
      ph = (ph + f / sr) % 1; ph2 = (ph2 + f * 1.004 / sr) % 1;
      let s;
      if (kind === 'chip') s = ph < 0.5 ? 0.5 : -0.5;
      else if (kind === 'bass') s = Math.sin(2 * Math.PI * ph) * 0.8 + (2 * ph - 1) * 0.25;
      else if (kind === 'pad' || kind === 'drone') s = ((2 * ph - 1) + (2 * ph2 - 1)) * 0.3;
      else if (kind === 'pluck') s = (1 - 4 * Math.abs(ph - 0.5)) * 0.7 + Math.sin(4 * Math.PI * ph) * 0.15;
      else s = (2 * ph - 1) * 0.35 + (ph < 0.5 ? 0.18 : -0.18);
      const cut = kind === 'pad' || kind === 'drone' ? 0.08 : kind === 'bass' ? 0.12 : 0.3;
      lp += (s - lp) * cut;
      add(i0 + j, lp * env * vel, pan);
    }
  };
  const drum = (start, kind, vel) => {
    const i0 = Math.floor(start * sr);
    if (kind === 'kick') { let ph = 0; for (let j = 0; j < sr * 0.35; j++) { const t = j / sr; const f = 50 + 110 * Math.exp(-t * 30); ph += f / sr; add(i0 + j, Math.sin(2 * Math.PI * ph) * Math.exp(-t * 9) * vel * 0.9); } }
    else if (kind === 'snare') { let lp = 0; for (let j = 0; j < sr * 0.22; j++) { const t = j / sr; const w = Math.random() * 2 - 1; lp += (w - lp) * 0.6; add(i0 + j, (lp * 0.7 + Math.sin(2 * Math.PI * 190 * t) * 0.3) * Math.exp(-t * 18) * vel * 0.6, 0.1); } }
    else { let prev = 0; for (let j = 0; j < sr * 0.06; j++) { const t = j / sr; const w = Math.random() * 2 - 1; const h = w - prev; prev = w; add(i0 + j, h * Math.exp(-t * 60) * vel * 0.35, -0.2); } }
  };
  const T = song.tracks;
  for (const [s, notes, l = 16, v = 0.35] of T.chords) for (const m of [].concat(notes)) voice(s * stepDur, l * stepDur, m, v * 0.5, song.lead === 'drone' ? 'drone' : 'pad', 0);
  for (const [s, m, l = 2, v = 0.7] of T.bass) voice(s * stepDur, l * stepDur, m, v * 0.8, 'bass', 0);
  for (const [s, m, l = 2, v = 0.5] of T.lead) voice(s * stepDur, l * stepDur, m, v * 0.55, song.lead === 'drone' ? 'pad' : song.lead, 0.15);
  for (const [s, k, , v = 0.8] of T.drums) drum(s * stepDur, k, v);
  // la cola que pasa del final se suma al principio: el bucle no hace «clic»
  const loopN = Math.floor(len * sr);
  for (let i = loopN; i < n; i++) { L[i - loopN] += L[i]; Rr[i - loopN] += Rr[i]; }
  const outL = L.slice(0, loopN), outR = Rr.slice(0, loopN);
  const peak = Math.max(1e-6, ...[outL, outR].map((a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0)));
  const g = 0.85 / peak;
  for (let i = 0; i < loopN; i++) { outL[i] = Math.tanh(outL[i] * g * 1.1) * 0.9; outR[i] = Math.tanh(outR[i] * g * 1.1) * 0.9; }
  return [outL, outR];
}

// ---------- utilidades ----------
function normalize(a, to = 0.9) {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
  if (m > 0) { const g = to / m; for (let i = 0; i < a.length; i++) a[i] *= g; }
  return a;
}

// Canales → archivo WAV (16 bits)
export function encodeWav(channels, sr = 44100) {
  const ch = channels.length, len = channels[0].length;
  const buf = new ArrayBuffer(44 + len * ch * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * ch * 2, true);
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { v.setInt16(o, clamp(channels[c][i], -1, 1) * 32767, true); o += 2; }
  return buf;
}

// Instrucciones para la IA (devuelve solo JSON)
export const SFX_AI_PROMPT = `Eres un diseñador de efectos de sonido para videojuegos. Devuelve SOLO un objeto JSON (sin texto) con la receta para un sintetizador estilo sfxr:
{"name": "nombre corto en español", "wave": "square|saw|sine|triangle|noise", "freq": Hz inicial (20-8000), "freqEnd": Hz final, "curve": 0.2-5 (cómo cambia el tono; >1 cae rápido al principio),
"vibrato": 0-1, "vibratoRate": Hz, "arp": multiplicador de tono a mitad (1 = nada, 1.5 = quinta, 2 = octava), "arpAt": 0-1,
"attack": s, "sustain": s, "decay": s, "punch": 0-1, "noise": 0-1 (mezcla de ruido), "lowpass": 0-1 (1 = sin filtro), "lowpassEnd": 0-1, "highpass": 0-1,
"duty": 0.05-0.95, "repeat": 0-6, "repeatGap": s, "bitcrush": 0-1 (8 bits), "volume": 0-1}
Explosiones y golpes: noise alto y lowpass que baja. Láser: tono que cae rápido. Monedas: arp > 1. Duración total normal 0.1-1.5 s.`;

export const MUSIC_AI_PROMPT = `Eres un compositor de música para videojuegos. Devuelve SOLO un objeto JSON (sin texto) con una canción en bucle para un secuenciador:
{"name": "título corto en español", "bpm": 60-180, "bars": 8-32, "steps": 16, "lead": "lead|pluck|pad|chip|drone",
 "tracks": {
  "chords": [[paso, ["C4","E4","G4"], duración_en_pasos, volumen 0-1], ...],
  "bass":   [[paso, "C2", duración, volumen], ...],
  "lead":   [[paso, "E5", duración, volumen], ...],
  "drums":  [[paso, "kick|snare|hat", 1, volumen], ...]
 }}
Un paso es una semicorchea; cada compás tiene "steps" pasos (el paso 0 es el principio de la canción, el compás 2 empieza en 16…).
Notas en formato inglés con octava (C4 = Do central, A#3, Bb2). Haz una progresión de acordes clara, un bajo que la siga, una melodía con un motivo que se repita y varíe, y batería adecuada al estilo (o ninguna si es ambiente). Que el final enlace con el principio (bucle).`;
