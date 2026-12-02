// 🎛 Orquestación de audio con IA (efectos ElevenLabs y música Suno) en la interfaz.
// Gestiona las claves (solo en este ordenador) y llama al proceso principal (o directamente en el navegador).
import { voiceKey, setVoiceKey } from './VoiceEngine.js';
import { elevenSfx, elevenMusic, sunoMusic, SUNO_BASE, SFX_ENGINES, MUSIC_ENGINES } from './AudioCloud.js';

export { SFX_ENGINES, MUSIC_ENGINES, SUNO_BASE };

const KEY = 'egd-audio-ai';
const prefs = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* nada */ } };

// Clave de ElevenLabs (la misma que usan las voces)
export const elevenKey = () => voiceKey('eleven');
export const setElevenKey = (k) => setVoiceKey('eleven', k);

// Clave y base de Suno (la base se puede cambiar por un proxy compatible)
export const sunoKey = () => prefs().suno || '';
export const setSunoKey = (k) => { const p = prefs(); p.suno = String(k || '').replace(/\s+/g, ''); savePrefs(p); };
export const sunoBase = () => prefs().sunoBase || SUNO_BASE;
export const setSunoBase = (b) => { const p = prefs(); p.sunoBase = String(b || '').replace(/\/+$/, '') || SUNO_BASE; savePrefs(p); };

const b64ToBuf = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

async function call(name, req, onStatus) {
  if (typeof window !== 'undefined' && window.egd?.[name]) {
    const off = onStatus && window.egd.onAudioProgress ? window.egd.onAudioProgress((d) => onStatus(d.text)) : null;
    try {
      const r = await window.egd[name](req);
      if (r?.error) throw new Error(r.error);
      return r;
    } finally { off?.(); }
  }
  const r = name === 'audioSfx'
    ? await elevenSfx(fetch, { ...req, onStatus })
    : req.engine === 'eleven' ? await elevenMusic(fetch, { ...req, onStatus }) : await sunoMusic(fetch, { ...req, onStatus });
  return r;
}

// Efecto de sonido con ElevenLabs → { buf: ArrayBuffer, ext }
export async function genSfxEleven({ text, duration = null, loop = false, promptInfluence = 0.5, onStatus } = {}) {
  if (!elevenKey()) throw new Error('Falta la clave de ElevenLabs (🔑 Claves de audio)');
  const r = await call('audioSfx', { key: elevenKey(), text, duration, loop, promptInfluence }, onStatus);
  return { buf: b64ToBuf(r.b64), ext: r.ext };
}

// Música con Suno → { buf: ArrayBuffer, ext }
export async function genMusicSuno({ prompt, title = '', tags = '', instrumental = true, onStatus } = {}) {
  if (!sunoKey()) throw new Error('Falta la clave de Suno (🔑 Claves de audio)');
  const r = await call('audioMusic', { key: sunoKey(), prompt, title, tags, instrumental, baseUrl: sunoBase() }, onStatus);
  return { buf: b64ToBuf(r.b64), ext: r.ext };
}

// Música con ElevenLabs (Eleven Music) → { buf: ArrayBuffer, ext }
export async function genMusicEleven({ prompt, instrumental = true, durationMs = null, onStatus } = {}) {
  if (!elevenKey()) throw new Error('Falta la clave de ElevenLabs (🔑 Claves de audio)');
  const r = await call('audioMusic', { key: elevenKey(), prompt, instrumental, durationMs, engine: 'eleven' }, onStatus);
  return { buf: b64ToBuf(r.b64), ext: r.ext };
}
