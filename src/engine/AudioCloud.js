// 🔊 Sonidos y música con IA en la nube: ElevenLabs (efectos de sonido) y Suno (música).
// Módulo ES sin dependencias: lo usa la interfaz (web) y el proceso principal de Electron (sin CORS),
// que lo carga desde su texto como hace ai.js con AIProtocol.js. fetchFn = fetch del entorno.

export const SFX_ENGINES = {
  eleven: { name: 'ElevenLabs · efectos de sonido', short: 'ElevenLabs', keyUrl: 'https://elevenlabs.io/app/settings/api-keys', keyHint: 'elevenlabs.io → Settings → API Keys' },
};

export const MUSIC_ENGINES = {
  suno: { name: 'Suno · música', short: 'Suno', keyUrl: 'https://suno.com', keyHint: 'Token de la API de Suno (o de un proxy compatible)' },
};

// Suno no publica una API oficial con clave simple: usamos su endpoint con un token Bearer.
// La base se puede cambiar por un proxy compatible (p. ej. un servidor propio o api.suno.work).
export const SUNO_BASE = 'https://studio-api-prod.suno.com';

const b64ToBuf = (b64) => {
  if (typeof Buffer !== 'undefined') { const b = Buffer.from(b64, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  const s = atob(b64), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
};
const bufToB64 = (buf) => {
  if (typeof Buffer !== 'undefined') return Buffer.from(buf).toString('base64');
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

async function errText(r, who = '') {
  let t = '', msg = '';
  try {
    t = await r.text();
    const j = JSON.parse(t);
    msg = j.error?.message || j.detail?.message || (typeof j.detail === 'string' ? j.detail : '') || j.message || t;
  } catch { msg = t; }
  const s = r.status;
  if (s === 401 || s === 403) return `la clave no es válida o no tiene permiso (${s})${msg ? ': ' + String(msg).slice(0, 160) : ''}. Revisa que la has copiado entera, sin espacios.`;
  if (s === 429) return 'has llegado al límite de uso por ahora; espera un poco o revisa tu plan (429)';
  if (s === 402) return 'la cuenta no tiene saldo o el plan no lo incluye (402)';
  return `error ${s}${msg ? ': ' + String(msg).slice(0, 180) : ''}`;
}

// ---------- ElevenLabs: texto → efecto de sonido ----------
// https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert
export async function elevenSfx(fetchFn, req = {}) {
  const { key, text, duration, loop, promptInfluence, onStatus } = req;
  if (!key) throw new Error('Falta la clave de ElevenLabs');
  const clean = String(text || '').trim();
  if (!clean) throw new Error('Describe el efecto de sonido que quieres');
  onStatus?.('ElevenLabs está creando el efecto… (puede tardar unos segundos)');
  const u = new URL('https://api.elevenlabs.io/v1/sound-generation');
  u.searchParams.set('output_format', 'mp3_44100_128');
  const body = { text: clean };
  if (duration) body.duration_seconds = clamp(+duration, 0.5, 30);
  if (loop) body.loop = true;
  if (promptInfluence != null) body.prompt_influence = clamp(+promptInfluence, 0, 1);
  const r = await fetchFn(u.toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'xi-api-key': key, accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('ElevenLabs: ' + await errText(r, 'eleven'));
  const buf = await r.arrayBuffer();
  if (!buf || buf.byteLength < 256) throw new Error('ElevenLabs devolvió un audio vacío');
  return { b64: bufToB64(buf), ext: 'mp3' };
}

// ---------- ElevenLabs: texto → música (Eleven Music) ----------
// https://elevenlabs.io/docs/api-reference/music/compose
export async function elevenMusic(fetchFn, req = {}) {
  const { key, prompt, instrumental, durationMs, onStatus } = req;
  if (!key) throw new Error('Falta la clave de ElevenLabs');
  const clean = String(prompt || '').trim();
  if (!clean) throw new Error('Describe la música que quieres');
  onStatus?.('ElevenLabs está componiendo… (puede tardar hasta 1 min)');
  const u = new URL('https://api.elevenlabs.io/v1/music');
  u.searchParams.set('output_format', 'mp3_44100_128');
  const body = { prompt: clean };
  if (instrumental) body.force_instrumental = true;
  if (durationMs) body.music_length_ms = Math.min(600000, Math.max(3000, +durationMs));
  const r = await fetchFn(u.toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'xi-api-key': key, accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('ElevenLabs: ' + await errText(r, 'eleven'));
  const buf = await r.arrayBuffer();
  if (!buf || buf.byteLength < 256) throw new Error('ElevenLabs devolvió un audio vacío');
  return { b64: bufToB64(buf), ext: 'mp3' };
}

// ---------- Suno: texto → música ----------
// Genera (POST /api/generate/v2/) y espera hasta que el audio esté listo (GET /api/feed/?ids=…).
export async function sunoMusic(fetchFn, req = {}) {
  const { key, prompt, title, tags, instrumental, baseUrl, onStatus } = req;
  if (!key) throw new Error('Falta la clave de Suno');
  const clean = String(prompt || '').trim();
  if (!clean) throw new Error('Describe la música que quieres');
  const base = String(baseUrl || SUNO_BASE).replace(/\/+$/, '');
  const auth = { authorization: 'Bearer ' + key };
  const genBody = { gpt_description_prompt: clean, make_instrumental: instrumental !== false, mv: 'chirp-v3-5' };
  if (title) genBody.title = String(title).slice(0, 80);
  if (tags) genBody.tags = String(tags).slice(0, 120);
  onStatus?.('Enviando la petición a Suno…');
  const r = await fetchFn(base + '/api/generate/v2/', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...auth },
    body: JSON.stringify(genBody),
  });
  if (!r.ok) throw new Error('Suno: ' + await errText(r, 'suno'));
  const j = await r.json().catch(() => ({}));
  const ids = ((j.clips || j.data || [])).map((c) => (typeof c === 'string' ? c : c.id)).filter(Boolean);
  if (!ids.length) throw new Error('Suno no devolvió ninguna canción');
  // esperar a que esté lista (normalmente 10-60 s)
  onStatus?.('Suno está componiendo… puede tardar ~1 min');
  for (let i = 0; i < 90; i++) {
    await sleep(3000);
    onStatus?.(`Suno está componiendo… ${Math.round((i + 1) * 3)} s`);
    const st = await fetchFn(base + '/api/feed/?ids=' + encodeURIComponent(ids.join(',')), { headers: auth });
    if (!st.ok) throw new Error('Suno: ' + await errText(st, 'suno'));
    const sj = await st.json().catch(() => ({}));
    const clips = sj.clips || sj || [];
    const ready = clips.find((c) => c.audio_url && /complete|streaming/.test(String(c.status || '')));
    if (ready) {
      onStatus?.('Suno terminó; descargando el audio…');
      const ar = await fetchFn(ready.audio_url);
      if (!ar.ok) throw new Error('No se pudo descargar la música de Suno (' + ar.status + ')');
      const buf = await ar.arrayBuffer();
      if (!buf || buf.byteLength < 256) throw new Error('Suno devolvió un audio vacío');
      return { b64: bufToB64(buf), ext: 'mp3' };
    }
    if (clips.some((c) => c.status === 'error')) throw new Error('Suno no pudo generar la música');
  }
  throw new Error('Suno tardó demasiado en generar la música; inténtalo de nuevo');
}
