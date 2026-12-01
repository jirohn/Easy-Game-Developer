// 🎙 Motor de voces de EGD: elige entre la voz básica en tu PC (Piper) y las realistas con emociones
// (Gemini o ElevenLabs, en internet, con tu clave guardada solo en este ordenador).
import { synthesize as piperSynth, piperDefault, speakerHash, looksFemale, TTS_VOICES, speakableText, voiceReady } from './VoiceTTS.js';
import { cloudTTS, cloudVoices, CLOUD_ENGINES, GEMINI_VOICES, EMOTIONS, ACCENTS } from './VoiceCloud.js';
import { loadAISettings, saveAISettings } from './AIService.js';

export { EMOTIONS, CLOUD_ENGINES, GEMINI_VOICES, TTS_VOICES, ACCENTS };
export const voiceAccent = () => prefs().accent ?? 'es';
export function setVoiceAccent(a) { const p = prefs(); p.accent = a; savePrefs(p); }

export const ENGINES = {
  gemini: '✨ Gemini (Google) · realista, con emociones',
  eleven: '✨ ElevenLabs · la más expresiva',
  piper: '🖥 Básica en tu PC (Piper, sin internet)',
};

const listCache = {};
// ---------- claves y motor preferido (solo en este ordenador) ----------
const KEY = 'egd-voice';
function prefs() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }
function savePrefs(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* nada */ } }
export function voiceKey(engine) {
  if (engine === 'gemini') return loadAISettings().keys?.gemini || prefs().gemini || '';
  if (engine === 'eleven') return prefs().elevenlabs || '';
  return '';
}
export function setVoiceKey(engine, key) {
  key = String(key || '').replace(/\s+/g, '');   // sin espacios ni saltos de línea al pegar
  if (key !== voiceKey(engine)) delete listCache[engine];
  if (engine === 'gemini') { const s = loadAISettings(); s.keys = { ...(s.keys || {}), gemini: key }; saveAISettings(s); }
  else if (engine === 'eleven') { const p = prefs(); p.elevenlabs = key; savePrefs(p); }
}
export function preferredEngine() {
  const p = prefs().engine;
  if (p && (p === 'piper' || voiceKey(p))) return p;
  return voiceKey('gemini') ? 'gemini' : voiceKey('eleven') ? 'eleven' : 'piper';
}
export function setPreferredEngine(e) { const p = prefs(); p.engine = e; savePrefs(p); }

// ---------- voz de cada personaje ----------
const norm = (s) => String(s || '').trim().toLowerCase();
const G_F = ['Kore', 'Aoede', 'Leda', 'Sulafat', 'Achernar', 'Gacrux', 'Callirrhoe', 'Despina'];
const G_M = ['Charon', 'Algenib', 'Puck', 'Orus', 'Iapetus', 'Umbriel', 'Sadaltager', 'Achird'];

// Voz de quien habla: la elegida (project.voices) o una por defecto distinta para cada nombre
export function voiceOf(project, speaker) {
  const saved = project.voices?.[norm(speaker)];
  if (saved) return { engine: 'piper', speed: 1, pitch: 1, style: '', ...saved };
  const eng = preferredEngine();
  if (eng === 'piper') return { ...piperDefault(speaker), style: '' };
  const h = speakerHash(speaker), fem = looksFemale(speaker);
  if (eng === 'gemini') { const pool = fem ? G_F : G_M; return { engine: 'gemini', voice: pool[h % pool.length], speed: 1, pitch: 1, style: '' }; }
  return { engine: 'eleven', voice: '', speed: 1, pitch: 1, style: '' };
}
export function setVoiceOf(project, speaker, v) {
  project.voices ??= {};
  project.voices[norm(speaker)] = { engine: v.engine || 'piper', voice: v.voice || '', pitch: v.pitch ?? 1, speed: v.speed ?? 1, style: v.style || '' };
}

// Firma de cómo se generó una línea (para saber si hay que rehacerla)
export const voiceSig = (v, text, emotion, maxDur = 0) => JSON.stringify([v.engine, v.voice, v.style || '', +(v.speed ?? 1), +(v.pitch ?? 1), emotion || '', speakableText(text), Math.round((maxDur || 0) * 10) / 10]);

// Lo que dura el subtítulo en pantalla (0 = espera al jugador, sin límite)
export function talkDuration(l) {
  const auto = Math.min(9, Math.max(2, 1.6 + String(l.text || '').length * 0.055));
  if (l.start != null && l.end != null) return Math.max(0.3, l.end - l.start);   // clip de la línea de tiempo
  if (l.do === 'say') return l.secs ?? auto;                                       // acción «Subtítulo»
  if (l.type === 'say') return (l.duration ?? auto) + 0.05;                        // paso «Alguien habla»
  return 0;                                                                        // diálogos y preguntas: los pasa el jugador
}

// ¿Hace falta descargar algo antes? (solo la voz básica)
export async function needsDownload(v) { return v.engine === 'piper' || !v.engine ? !(await voiceReady(v.voice)) : false; }

let actx = null;
async function durationOf(buf) {
  try { actx ||= new AudioContext(); return (await actx.decodeAudioData(buf.slice(0))).duration; } catch { return 0; }
}
const b64ToBuf = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

// ---------- ajustar la voz al tiempo del subtítulo ----------
async function decodeMono(buf) {
  actx ||= new AudioContext();
  const ab = await actx.decodeAudioData(buf.slice(0));
  const n = ab.length, out = new Float32Array(n);
  for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ab.numberOfChannels; }
  return { pcm: out, rate: ab.sampleRate };
}
// quita el silencio del principio y del final (dejando un respiro)
function trimSilence(x, rate) {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const th = Math.max(0.004, peak * 0.03), keep = Math.round(rate * 0.04);
  let a = 0, b = x.length - 1;
  while (a < b && Math.abs(x[a]) < th) a++;
  while (b > a && Math.abs(x[b]) < th) b--;
  return x.subarray(Math.max(0, a - keep), Math.min(x.length, b + keep * 2));
}
// WSOLA: más rápido (rate > 1) sin cambiar el tono de la voz
export function timeStretch(x, rate, sr) {
  if (Math.abs(rate - 1) < 0.01) return x;
  const N = Math.round(sr * 0.03) & ~1, Hs = N / 2, Ha = Hs * rate, tol = Math.round(sr * 0.008);
  const outLen = Math.ceil(x.length / rate) + N, y = new Float32Array(outLen), wsum = new Float32Array(outLen);
  const w = new Float32Array(N);
  for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  let prev = 0;
  for (let k = 0; ; k++) {
    const target = Math.round(k * Ha), o = k * Hs;
    if (target + N + tol >= x.length || o + N >= outLen) break;
    let best = target;
    if (k > 0) {
      const nat = prev + Hs;
      let bestC = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = target + d;
        if (p < 0 || p + N >= x.length) continue;
        let c = 0;
        for (let i = 0; i < N; i += 4) c += x[nat + i] * x[p + i];
        if (c > bestC) { bestC = c; best = p; }
      }
    }
    for (let i = 0; i < N; i++) { y[o + i] += x[best + i] * w[i]; wsum[o + i] += w[i]; }
    prev = best;
  }
  let end = outLen;
  while (end > 0 && wsum[end - 1] < 1e-3) end--;
  for (let i = 0; i < end; i++) if (wsum[i] > 1e-3) y[i] /= wsum[i];
  return y.subarray(0, end);
}
function wavOf(pcm, rate) {
  const fade = Math.min(pcm.length >> 1, Math.round(rate * 0.008));
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0, p = 44; i < pcm.length; i++, p += 2) {
    const e = Math.min(1, i / fade || 1, (pcm.length - 1 - i) / fade || 1);
    v.setInt16(p, Math.max(-1, Math.min(1, pcm[i] * e)) * 32767, true);
  }
  return v.buffer;
}

// Una sola generación (sin ajustar)
async function speakOnce(text, v, { emotion = '', onProgress, speed, hurry = 0 } = {}) {
  const engine = v.engine || 'piper';
  if (engine === 'piper') {
    const r = await piperSynth(text, { voice: v.voice, pitch: v.pitch, speed: speed ?? v.speed, onProgress });
    return { buf: r.wav, ext: 'wav' };
  }
  const key = voiceKey(engine);
  if (!key) throw new Error(`Falta la clave de ${CLOUD_ENGINES[engine].short}: pulsa «🔑 Claves de voz»`);
  const clean = speakableText(text);
  if (!clean) throw new Error('No hay texto que leer');
  onProgress?.('Generando la voz…', 1, 0);
  const req = { engine, key, text: clean, voice: v.voice, style: v.style || '', emotion, speed: speed ?? v.speed ?? 1, accent: voiceAccent(), hurry };
  const r = typeof window !== 'undefined' && window.egd?.voiceTTS ? await window.egd.voiceTTS(req) : await cloudTTS(fetch, req);
  if (r?.error) throw new Error(r.error);
  return { buf: b64ToBuf(r.b64), ext: r.ext };
}

// Genera una frase → { buf, ext, duration, squeeze }
// maxDur: lo que dura el subtítulo en pantalla. La voz NUNCA dura más: se quita el silencio, se vuelve a
// generar más deprisa y, si aún sobra, se acelera sin cambiar el tono. squeeze = cuánto se aceleró al final.
export async function speak(text, v, { emotion = '', onProgress, maxDur = 0 } = {}) {
  let r = await speakOnce(text, v, { emotion, onProgress });
  if (!(maxDur > 0)) return { ...r, duration: await durationOf(r.buf), squeeze: 1 };
  const limit = Math.max(0.4, maxDur - 0.12);
  let { pcm, rate } = await decodeMono(r.buf);
  pcm = trimSilence(pcm, rate);
  let dur = pcm.length / rate;
  // 1) que el propio motor hable más deprisa (suena más natural que acelerar después)
  if (dur > limit * 1.04) {
    const need = dur / limit;
    const engine = v.engine || 'piper';
    const base = v.speed ?? 1;
    const opt = engine === 'piper' ? { speed: Math.min(2, base * need * 1.03) }
      : engine === 'eleven' ? { speed: Math.min(1.2, base * need) }
      : { hurry: need };
    if (engine !== 'eleven' || base < 1.2) {
      try {
        onProgress?.('Ajustando la voz al tiempo del subtítulo…', 1, 0);
        const r2 = await speakOnce(text, v, { emotion, ...opt });
        const d2 = await decodeMono(r2.buf);
        const p2 = trimSilence(d2.pcm, d2.rate);
        if (p2.length / d2.rate < dur) { pcm = p2; rate = d2.rate; dur = p2.length / rate; }
      } catch { /* nos quedamos con la primera */ }
    }
  }
  // 2) si aún no cabe, acelerar sin cambiar el tono
  let squeeze = 1;
  if (dur > limit) { squeeze = dur / limit; pcm = timeStretch(pcm, squeeze, rate); dur = pcm.length / rate; }
  return { buf: wavOf(pcm, rate), ext: 'wav', duration: dur, squeeze };
}

// Voces disponibles de un motor → [[id, texto]]
export async function voiceChoices(engine, { force = false } = {}) {
  if (engine === 'piper' || !engine) return Object.entries(TTS_VOICES).map(([k, x]) => [k, x.name]);
  if (engine === 'gemini') return GEMINI_VOICES.map(([id, g, d]) => [id, `${id} · ${g}, ${d}`]);
  if (listCache[engine] && !force) return listCache[engine];
  const key = voiceKey(engine);
  if (!key) return [];
  const req = { engine, key };
  const r = typeof window !== 'undefined' && window.egd?.voiceList ? await window.egd.voiceList(req) : { voices: await cloudVoices(fetch, req) };
  if (r?.error) throw new Error(r.error);
  const list = (r.voices || []).map((x) => [x.id, `${x.name}${x.gender ? ' · ' + x.gender : ''}${x.accent ? ', ' + x.accent : ''}${x.desc ? ' (' + x.desc + ')' : ''}`]);
  list.note = r.voices?.[0]?.note || '';   // sin permiso para ver las voces de la cuenta: aviso
  return (listCache[engine] = list);
}
