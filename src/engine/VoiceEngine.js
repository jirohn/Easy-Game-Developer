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
  key = String(key || '').trim();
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
export const voiceSig = (v, text, emotion) => JSON.stringify([v.engine, v.voice, v.style || '', +(v.speed ?? 1), +(v.pitch ?? 1), emotion || '', speakableText(text)]);

// ¿Hace falta descargar algo antes? (solo la voz básica)
export async function needsDownload(v) { return v.engine === 'piper' || !v.engine ? !(await voiceReady(v.voice)) : false; }

let actx = null;
async function durationOf(buf) {
  try { actx ||= new AudioContext(); return (await actx.decodeAudioData(buf.slice(0))).duration; } catch { return 0; }
}
const b64ToBuf = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

// Genera una frase → { buf, ext, duration }
export async function speak(text, v, { emotion = '', onProgress } = {}) {
  const engine = v.engine || 'piper';
  if (engine === 'piper') {
    const r = await piperSynth(text, { voice: v.voice, pitch: v.pitch, speed: v.speed, onProgress });
    return { buf: r.wav, ext: 'wav', duration: r.duration };
  }
  const key = voiceKey(engine);
  if (!key) throw new Error(`Falta la clave de ${CLOUD_ENGINES[engine].short}: pulsa «🔑 Claves de voz»`);
  const clean = speakableText(text);
  if (!clean) throw new Error('No hay texto que leer');
  onProgress?.('Generando la voz…', 1, 0);
  const req = { engine, key, text: clean, voice: v.voice, style: v.style || '', emotion, speed: v.speed ?? 1, accent: voiceAccent() };
  const r = typeof window !== 'undefined' && window.egd?.voiceTTS ? await window.egd.voiceTTS(req) : await cloudTTS(fetch, req);
  if (r?.error) throw new Error(r.error);
  const buf = b64ToBuf(r.b64);
  return { buf, ext: r.ext, duration: await durationOf(buf) };
}

// Voces disponibles de un motor → [[id, texto]]
const listCache = {};
export async function voiceChoices(engine, { force = false } = {}) {
  if (engine === 'piper' || !engine) return Object.entries(TTS_VOICES).map(([k, x]) => [k, x.name]);
  if (engine === 'gemini') return GEMINI_VOICES.map(([id, g, d]) => [id, `${id} · ${g}, ${d}`]);
  if (listCache[engine] && !force) return listCache[engine];
  const key = voiceKey(engine);
  if (!key) return [];
  const req = { engine, key };
  const r = typeof window !== 'undefined' && window.egd?.voiceList ? await window.egd.voiceList(req) : { voices: await cloudVoices(fetch, req) };
  if (r?.error) throw new Error(r.error);
  return (listCache[engine] = (r.voices || []).map((x) => [x.id, `${x.name}${x.gender ? ' · ' + x.gender : ''}${x.accent ? ', ' + x.accent : ''}${x.desc ? ' (' + x.desc + ')' : ''}`]));
}
