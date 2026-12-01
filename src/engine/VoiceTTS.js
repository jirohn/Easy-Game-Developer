// 🗣 Voces IA para los diálogos (Piper, gratis y en tu ordenador, sin clave ni servidor)
// La primera vez descarga el motor (~30 MB) y la voz elegida (~30-75 MB) y los guarda; después funciona sin internet.
// Lo que se genera es un sonido WAV normal del proyecto: el juego exportado no necesita nada de esto.

const ORT_WASM = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm';
const PIPER_BASE = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';
const VOICE_HOSTS = ['https://huggingface.co/rhasspy/piper-voices/resolve/main/', 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/'];

// Voces disponibles (clave → modelo, hablante y tamaño aproximado de la descarga)
export const TTS_VOICES = {
  'es-dave': { name: 'Dave · hombre (España)', model: 'es_ES-davefx-medium', path: 'es/es_ES/davefx/medium/', mb: 63, g: 'm' },
  'es-sharvard-f': { name: 'Sharvard · mujer (España)', model: 'es_ES-sharvard-medium', path: 'es/es_ES/sharvard/medium/', speaker: 1, mb: 76, g: 'f' },
  'es-sharvard-m': { name: 'Sharvard · hombre (España)', model: 'es_ES-sharvard-medium', path: 'es/es_ES/sharvard/medium/', speaker: 0, mb: 76, g: 'm' },
  'es-carl': { name: 'Carl · hombre, ligera (España)', model: 'es_ES-carlfm-x_low', path: 'es/es_ES/carlfm/x_low/', mb: 28, g: 'm' },
  'mx-ald': { name: 'Ald · hombre (México)', model: 'es_MX-ald-medium', path: 'es/es_MX/ald/medium/', mb: 63, g: 'm' },
  'mx-claude': { name: 'Claude · mujer (México)', model: 'es_MX-claude-high', path: 'es/es_MX/claude/high/', mb: 63, g: 'f' },
  'en-amy': { name: 'Amy · mujer (inglés EE. UU.)', model: 'en_US-amy-medium', path: 'en/en_US/amy/medium/', mb: 63, g: 'f' },
  'en-ryan': { name: 'Ryan · hombre (inglés EE. UU.)', model: 'en_US-ryan-medium', path: 'en/en_US/ryan/medium/', mb: 63, g: 'm' },
  'en-alan': { name: 'Alan · hombre (inglés británico)', model: 'en_GB-alan-medium', path: 'en/en_GB/alan/medium/', mb: 63, g: 'm' },
};
export const DEFAULT_VOICE = 'es-dave';

// ---------- caché de descargas (IndexedDB) ----------
let dbP = null;
const db = () => (dbP ||= new Promise((res, rej) => {
  const r = indexedDB.open('egd-tts', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('f');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
const idb = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => { const tx = d.transaction('f', mode); const q = fn(tx.objectStore('f')); tx.oncomplete = () => res(q?.result); tx.onerror = () => rej(tx.error); });
};
const cacheGet = (k) => idb('readonly', (s) => s.get(k)).catch(() => null);
const cachePut = (k, v) => idb('readwrite', (s) => s.put(v, k)).catch(() => null);

const mem = new Map();
// Descarga (con progreso) o lee de la caché
async function fetchCached(urls, onProgress, label) {
  urls = [].concat(urls);
  const key = urls[0];
  if (mem.has(key)) return mem.get(key);
  let buf = await cacheGet(key);
  if (!buf) {
    let err = null;
    for (const url of urls) {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const total = +r.headers.get('content-length') || 0;
        const reader = r.body?.getReader();
        if (!reader) { buf = await r.arrayBuffer(); break; }
        const parts = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value); got += value.length;
          onProgress?.(label, total ? got / total : 0, got);
        }
        const out = new Uint8Array(got);
        let o = 0;
        for (const p of parts) { out.set(p, o); o += p.length; }
        buf = out.buffer;
        break;
      } catch (e) { err = e; }
    }
    if (!buf) throw new Error(`No se pudo descargar ${label} (${err?.message || 'sin conexión'}). La primera vez hace falta internet.`);
    await cachePut(key, buf);
  }
  mem.set(key, buf);
  return buf;
}
const blobUrl = (buf, type) => URL.createObjectURL(new Blob([buf], { type }));

// ---------- motor ----------
let ortP = null, phonP = null;
async function loadOrt(onProgress) {
  return (ortP ||= (async () => {
    const wasm = await fetchCached(ORT_WASM, onProgress, 'el motor de voz');
    const ort = await import('./vendor/ort.wasm.bundle.min.mjs');
    ort.env.wasm.numThreads = 1;               // sin aislamiento entre orígenes no hay hilos
    ort.env.wasm.wasmPaths = { wasm: blobUrl(wasm, 'application/wasm') };
    return ort;
  })().catch((e) => { ortP = null; throw e; }));
}
async function loadPhonemizer(onProgress) {
  return (phonP ||= (async () => {
    const [w, d] = await Promise.all([fetchCached(PIPER_BASE + '.wasm', onProgress, 'el lector de texto'), fetchCached(PIPER_BASE + '.data', onProgress, 'los diccionarios')]);
    const { createPiperPhonemize } = await import('./vendor/piper_phonemize.mjs');
    return { create: createPiperPhonemize, wasm: blobUrl(w, 'application/wasm'), data: blobUrl(d, 'application/octet-stream') };
  })().catch((e) => { phonP = null; throw e; }));
}

const sessions = new Map();
async function loadVoice(key, onProgress) {
  const V = TTS_VOICES[key] || TTS_VOICES[DEFAULT_VOICE];
  if (sessions.has(V.model)) return { V, ...(await sessions.get(V.model)) };
  const p = (async () => {
    const ort = await loadOrt(onProgress);
    const urls = (f) => VOICE_HOSTS.map((h) => h + V.path + f);
    const [model, cfg] = await Promise.all([
      fetchCached(urls(V.model + '.onnx'), onProgress, `la voz «${V.name}» (~${V.mb} MB)`),
      fetchCached(urls(V.model + '.onnx.json'), null, 'la configuración de la voz'),
    ]);
    const config = JSON.parse(new TextDecoder().decode(cfg));
    const session = await ort.InferenceSession.create(model);
    return { ort, session, config };
  })();
  sessions.set(V.model, p);
  p.catch(() => sessions.delete(V.model));
  return { V, ...(await p) };
}

// Texto → números de fonemas (lo hace eSpeak dentro del lector)
async function phonemize(text, lang, onProgress) {
  const P = await loadPhonemizer(onProgress);
  const ids = [];
  let err = '';
  const mod = await P.create({
    print: (line) => { try { ids.push(...JSON.parse(line).phoneme_ids); } catch { /* línea vacía */ } },
    printErr: (m) => { err += m + '\n'; },
    locateFile: (u) => (u.endsWith('.wasm') ? P.wasm : u.endsWith('.data') ? P.data : u),
  });
  mod.callMain(['-l', lang, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
  if (!ids.length) throw new Error('No se pudo leer el texto' + (err ? ': ' + err.trim().split('\n').pop() : ''));
  return ids;
}

// ¿Está todo descargado para esta voz? (para avisar del tamaño antes)
export async function voiceReady(key) {
  const V = TTS_VOICES[key] || TTS_VOICES[DEFAULT_VOICE];
  const has = async (k) => mem.has(k) || !!(await cacheGet(k));
  return (await has(ORT_WASM)) && (await has(PIPER_BASE + '.data')) && (await has(VOICE_HOSTS[0] + V.path + V.model + '.onnx'));
}

// Limpia el texto de un subtítulo para leerlo en voz alta
export function speakableText(t) {
  return String(t || '')
    .replace(/\*([^*]+)\*/g, '$1')            // *énfasis*
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')     // (acotaciones) [ruidos]
    .replace(/[«»"“”]/g, '')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

// Genera la frase: { wav: ArrayBuffer, duration }
// pitch: tono (0.7 grave … 1.4 agudo) · speed: velocidad (0.6 lento … 1.6 rápido)
export async function synthesize(text, { voice = DEFAULT_VOICE, pitch = 1, speed = 1, onProgress } = {}) {
  const clean = speakableText(text);
  if (!clean) throw new Error('No hay texto que leer');
  const { V, ort, session, config } = await loadVoice(voice, onProgress);
  onProgress?.('Generando la voz…', 1, 0);
  const ids = await phonemize(clean, config.espeak?.voice || 'es', onProgress);
  const inf = config.inference || {};
  pitch = Math.min(1.6, Math.max(0.6, +pitch || 1));
  speed = Math.min(2, Math.max(0.5, +speed || 1));
  // para cambiar el tono sin cambiar la duración: se genera más largo y luego se acelera (o al revés)
  const lengthScale = (inf.length_scale ?? 1) / speed * pitch;
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, lengthScale, inf.noise_w ?? 0.8]), [3]),
  };
  if (Object.keys(config.speaker_id_map || {}).length) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(V.speaker || 0)]), [1]);
  const out = await session.run(feeds);
  let pcm = (out.output || Object.values(out)[0]).data;
  const rate = config.audio?.sample_rate || 22050;
  if (Math.abs(pitch - 1) > 0.01) pcm = resample(pcm, pitch);
  pcm = polish(pcm, rate);
  return { wav: toWav(pcm, rate), duration: pcm.length / rate };
}

// remuestreo lineal: factor > 1 → más agudo y más corto
function resample(src, f) {
  const n = Math.floor(src.length / f), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * f, a = x | 0, t = x - a; out[i] = (src[a] || 0) * (1 - t) + (src[a + 1] || 0) * t; }
  return out;
}
// normaliza, suaviza los bordes y deja un respiro al final
function polish(pcm, rate) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const g = peak > 0 ? Math.min(4, 0.89 / peak) : 1;
  const tail = Math.round(rate * 0.12), out = new Float32Array(pcm.length + tail), fade = Math.round(rate * 0.01);
  for (let i = 0; i < pcm.length; i++) {
    const e = Math.min(1, i / fade, (pcm.length - 1 - i) / fade);
    out[i] = pcm[i] * g * Math.max(0, e);
  }
  return out;
}
function toWav(pcm, rate) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0, p = 44; i < pcm.length; i++, p += 2) v.setInt16(p, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return v.buffer;
}

// ---------- voces de los personajes del proyecto ----------
const norm = (s) => String(s || '').trim().toLowerCase();
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const FEMALE = /(a|ía|ina|ela|isa|ita|ora|ura)$/i;   // pista para elegir voz por defecto (se puede cambiar)

// Voz de quien habla: la guardada en project.voices o una por defecto distinta para cada nombre
export function voiceOf(project, speaker) {
  const k = norm(speaker);
  const saved = project.voices?.[k];
  if (saved) return saved;
  const h = hash(k || 'narrador');
  const first = k.split(/\s+/).find((w) => !/^(doña|don|el|la|los|las|sr\.?|sra\.?)$/i.test(w)) || k;
  const fem = /^doña|^la |^sra/i.test(k) || FEMALE.test(first);
  const pool = fem ? ['es-sharvard-f', 'mx-claude'] : ['es-dave', 'es-sharvard-m', 'mx-ald', 'es-carl'];
  return { voice: pool[h % pool.length], pitch: +(0.92 + ((h >>> 8) % 17) / 100).toFixed(2), speed: 1 };
}
export function setVoiceOf(project, speaker, v) {
  project.voices ??= {};
  project.voices[norm(speaker)] = { voice: v.voice || DEFAULT_VOICE, pitch: v.pitch ?? 1, speed: v.speed ?? 1 };
}
