// 🎙 Voces realistas con emociones (en internet): Gemini TTS (Google) y ElevenLabs.
// Módulo ES sin dependencias: lo usa la interfaz (web) y el proceso principal de Electron (sin CORS),
// que lo carga desde su texto como hace ai.js con AIProtocol.js. fetchFn = fetch del entorno.

export const CLOUD_ENGINES = {
  gemini: { name: 'Gemini (Google) · realista, con emociones', short: 'Gemini', key: 'gemini', keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'aistudio.google.com → Get API key (tiene nivel gratuito)' },
  eleven: { name: 'ElevenLabs · la más expresiva', short: 'ElevenLabs', key: 'elevenlabs', keyUrl: 'https://elevenlabs.io/app/settings/api-keys', keyHint: 'elevenlabs.io → Settings → API Keys (plan gratis con límite al mes)' },
};

// Voces de Gemini (hablan cualquier idioma; el español lo detectan solas)
export const GEMINI_VOICES = [
  ['Kore', 'mujer', 'firme'], ['Aoede', 'mujer', 'desenfadada'], ['Leda', 'mujer', 'juvenil'], ['Zephyr', 'mujer', 'luminosa'],
  ['Callirrhoe', 'mujer', 'tranquila'], ['Autonoe', 'mujer', 'clara'], ['Despina', 'mujer', 'suave'], ['Erinome', 'mujer', 'nítida'],
  ['Laomedeia', 'mujer', 'animada'], ['Achernar', 'mujer', 'dulce'], ['Gacrux', 'mujer', 'madura'], ['Pulcherrima', 'mujer', 'decidida'],
  ['Vindemiatrix', 'mujer', 'amable'], ['Sulafat', 'mujer', 'cálida'],
  ['Puck', 'hombre', 'alegre'], ['Charon', 'hombre', 'narrador'], ['Fenrir', 'hombre', 'excitable'], ['Orus', 'hombre', 'firme'],
  ['Enceladus', 'hombre', 'susurrante'], ['Iapetus', 'hombre', 'claro'], ['Umbriel', 'hombre', 'tranquilo'], ['Algieba', 'hombre', 'suave'],
  ['Algenib', 'hombre', 'ronco'], ['Rasalgethi', 'hombre', 'locutor'], ['Alnilam', 'hombre', 'firme'], ['Schedar', 'hombre', 'sereno'],
  ['Achird', 'hombre', 'cercano'], ['Zubenelgenubi', 'hombre', 'casual'], ['Sadachbia', 'hombre', 'vivo'], ['Sadaltager', 'hombre', 'culto'],
];

// Voces prediseñadas de ElevenLabs (de todas las cuentas; multilingües: hablan español)
export const ELEVEN_PREMADE = [
  ['EXAVITQu4vr4xnSDxMaL', 'Sarah', 'mujer', 'suave'], ['FGY2WhTYpPnrIDTdsKH5', 'Laura', 'mujer', 'animada'], ['XB0fDUnXU5powFXDhCwa', 'Charlotte', 'mujer', 'seductora'],
  ['Xb7hH8MSUJpSbSDYk0k2', 'Alice', 'mujer', 'segura'], ['XrExE9yKIg1WjnnlVkGX', 'Matilda', 'mujer', 'cálida'], ['cgSgspJ2msm6clMCkdW9', 'Jessica', 'mujer', 'expresiva'],
  ['pFZP5JQG7iQjIQuC4Bku', 'Lily', 'mujer', 'cálida'], ['9BWtsMINqrJLrRacOk9x', 'Aria', 'mujer', 'ronca'], ['21m00Tcm4TlvDq8ikWAM', 'Rachel', 'mujer', 'tranquila'],
  ['pNInz6obpgDQGcFmaJgB', 'Adam', 'hombre', 'grave'], ['ErXwobaYiN019PkySvjV', 'Antoni', 'hombre', 'cercano'], ['nPczCjzI2devNBz1zQrb', 'Brian', 'hombre', 'profundo'],
  ['onwK4e9ZLuTAKqWW03F9', 'Daniel', 'hombre', 'autoritario'], ['JBFqnCBsd6RMkjVDRZzb', 'George', 'hombre', 'cálido, mayor'], ['IKne3meq5aSn9XLyUdCD', 'Charlie', 'hombre', 'natural'],
  ['N2lVS1w4EtoT3dr4eOWO', 'Callum', 'hombre', 'intenso'], ['TX3LPaxmHKxFdv7VOQHJ', 'Liam', 'hombre', 'joven'], ['bIHbv24MWmeRgasZH58o', 'Will', 'hombre', 'amable'],
  ['cjVigY5qzO86Huf0OWal', 'Eric', 'hombre', 'tranquilo'], ['iP95p4xoKVk53GoZ742B', 'Chris', 'hombre', 'casual'], ['pqHfZKP75CvOlQylNhV4', 'Bill', 'hombre', 'mayor'],
];

// Emociones de cada frase: texto para Gemini (estilo) y etiqueta de audio para ElevenLabs v3/v4
export const EMOTIONS = {
  '': { name: '😐 Normal', g: '', e: '' },
  happy: { name: '😄 Alegre', g: 'alegre y sonriente', e: '[happy]' },
  excited: { name: '🤩 Emocionado', g: 'muy emocionado y con energía', e: '[excited]' },
  sad: { name: '😢 Triste', g: 'triste, con la voz algo quebrada', e: '[sad]' },
  angry: { name: '😠 Enfadado', g: 'enfadado, tenso y cortante', e: '[angry]' },
  scared: { name: '😨 Asustado', g: 'asustado, con miedo y respiración agitada', e: '[scared]' },
  nervous: { name: '😬 Nervioso', g: 'nervioso, dudando un poco', e: '[nervous]' },
  whisper: { name: '🤫 Susurrando', g: 'susurrando en voz muy baja', e: '[whispers]' },
  shout: { name: '📢 Gritando', g: 'gritando con fuerza', e: '[shouting]' },
  tired: { name: '🥱 Cansado', g: 'agotado, despacio y con desgana', e: '[tired]' },
  sarcastic: { name: '🙄 Sarcástico', g: 'con sarcasmo e ironía', e: '[sarcastic]' },
  serious: { name: '🧐 Serio', g: 'serio y grave', e: '[serious]' },
  tender: { name: '🥰 Cariñoso', g: 'con ternura y cariño', e: '[tender]' },
  mysterious: { name: '🕯 Misterioso', g: 'misterioso, intrigante y pausado', e: '[mysterious]' },
  laugh: { name: '😂 Riendo', g: 'riéndose mientras habla', e: '[laughs]' },
  cry: { name: '😭 Llorando', g: 'llorando, entre sollozos', e: '[crying]' },
  pain: { name: '🤕 Dolorido', g: 'con dolor, quejándose', e: '[in pain]' },
};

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
// PCM 16 bits → WAV
function pcmToWav(pcm, rate = 24000) {
  const n = pcm.byteLength, v = new DataView(new ArrayBuffer(44 + n));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n, true);
  new Uint8Array(v.buffer, 44).set(new Uint8Array(pcm));
  return v.buffer;
}

async function errText(r, who = '') {
  let t = '', status = '';
  try {
    t = await r.text();
    const j = JSON.parse(t);
    status = j.detail?.status || j.error?.status || '';
    t = j.error?.message || j.detail?.message || (typeof j.detail === 'string' ? j.detail : '') || j.message || t;
  } catch { /* texto plano */ }
  const s = r.status, msg = String(t || '').slice(0, 220);
  if (who === 'eleven' && (/permission/i.test(status + msg))) {
    const perm = /voices_read/i.test(msg) ? 'Voces (leer)' : /models_read/i.test(msg) ? 'Modelos (leer)' : /text_to_speech/i.test(msg) ? 'Texto a voz' : '';
    return `a tu clave le falta un permiso${perm ? ` («${perm}»)` : ''}. En elevenlabs.io → Settings → API Keys, edita la clave y activa «Text to Speech» y «Voices: Read» (o crea una sin restricciones). (${s})`;
  }
  if (s === 401 || s === 403) return `la clave no es válida o no tiene permiso (${s})${msg ? ': ' + msg : ''}. Revisa que la has copiado entera, sin espacios.`;
  if (s === 429) return 'has llegado al límite de uso por ahora; espera un poco o revisa tu plan (429)';
  return `error ${s}${msg ? ': ' + msg : ''}`;
}

// Estilo para Gemini: forma de hablar del personaje + emoción de la frase + velocidad
export const ACCENTS = { es: 'de España', canarias: 'canario', andaluz: 'andaluz', mx: 'mexicano', ar: 'argentino', latam: 'latinoamericano neutro', '': '(ninguno: lo decide la voz)' };
export function geminiStyle({ style = '', emotion = '', speed = 1, accent = '', hurry = 0 } = {}) {
  const parts = [];
  if (style) parts.push(style);
  if (accent && ACCENTS[accent] && !/acento/i.test(style)) parts.push('hablando en español con acento ' + ACCENTS[accent]);
  const E = EMOTIONS[emotion];
  if (E?.g) parts.push(E.g);
  else if (emotion && !E) parts.push(emotion);               // emoción escrita a mano
  // hay que caber en el tiempo del subtítulo: más deprisa y sin pausas largas
  if (hurry > 0) parts.push(`hablando ${hurry > 1.35 ? 'muy deprisa' : 'deprisa'} y sin pausas largas`);
  else if (speed >= 1.15) parts.push('hablando deprisa'); else if (speed <= 0.85) parts.push('hablando despacio');
  return parts.join(', ');
}

// ---------- Gemini TTS ----------
const GEMINI_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview'];
async function geminiTTS(fetchFn, { key, text, voice = 'Kore', style = '', model }) {
  if (!key) throw new Error('Falta la clave de Gemini (⚙ IA o 🎙 Voces)');
  let last = '';
  for (const m of model ? [model] : GEMINI_MODELS) {
    const content = { type: 'text', text, ...(style ? { annotations: [{ type: 'speech_metadata', style }] } : {}) };
    const r = await fetchFn('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ model: m, input: [{ type: 'user_input', content: [content] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice }] } }),
    });
    if (!r.ok) {
      last = await errText(r);
      if (r.status === 401 || r.status === 403 || r.status === 429) break;
      continue;   // ese modelo no está: el siguiente
    }
    const j = await r.json();
    let data = j.output_audio?.data || null, mime = j.output_audio?.mime_type || '';
    if (!data) {
      for (const st of j.steps || j.outputs || []) for (const c of st.content || [st]) if ((c.type === 'audio' || /audio/.test(c.mime_type || '')) && c.data) { data = c.data; mime = c.mime_type || mime; }
    }
    if (!data) { last = 'la respuesta no trae audio'; continue; }
    let buf = b64ToBuf(data);
    const head = new Uint8Array(buf, 0, 4);
    if (!(head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46)) buf = pcmToWav(buf, +(/rate=(\d+)/.exec(mime)?.[1]) || 24000);   // PCM sin cabecera
    return { buf, ext: 'wav', model: m };
  }
  // modelo antiguo por si la API nueva no está disponible en la cuenta
  const r = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: style ? `Lee el siguiente texto ${style}:\n${text}` : text }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    }),
  });
  if (!r.ok) throw new Error('Gemini: ' + (last || await errText(r)));
  const j = await r.json();
  const p = j.candidates?.[0]?.content?.parts?.find((x) => x.inlineData?.data);
  if (!p) throw new Error('Gemini: la respuesta no trae audio');
  return { buf: pcmToWav(b64ToBuf(p.inlineData.data), +(/rate=(\d+)/.exec(p.inlineData.mimeType || '')?.[1]) || 24000), ext: 'wav', model: 'gemini-2.5-flash-preview-tts' };
}

// ---------- ElevenLabs ----------
let elevenModel = null;
async function bestElevenModel(fetchFn, key) {
  if (elevenModel) return elevenModel;
  try {
    const r = await fetchFn('https://api.elevenlabs.io/v1/models', { headers: { 'xi-api-key': key } });
    if (r.ok) {
      const ids = (await r.json()).filter((m) => m.can_do_text_to_speech !== false).map((m) => m.model_id);
      elevenModel = ['eleven_v4', 'eleven_v3', 'eleven_multilingual_v2'].find((x) => ids.includes(x)) || ids.find((x) => /multilingual/.test(x)) || ids[0];
    }
  } catch { /* sin lista */ }
  return elevenModel || 'eleven_v3';   // sin permiso para ver la lista: el de las emociones
}
async function elevenTTS(fetchFn, req) {
  try { return await elevenOnce(fetchFn, req, await bestElevenModel(fetchFn, req.key)); }
  catch (e) {
    // ese modelo no está en el plan: el multilingüe de siempre
    if (!elevenModel && /model/i.test(e.message) && !/permiso/.test(e.message)) { elevenModel = 'eleven_multilingual_v2'; return elevenOnce(fetchFn, req, elevenModel); }
    throw e;
  }
}
async function elevenOnce(fetchFn, { key, text, voice, emotion = '', speed = 1, stability }, model) {
  if (!key) throw new Error('Falta la clave de ElevenLabs (🎙 Voces)');
  if (!voice) throw new Error('Elige una voz de ElevenLabs');
  const tagged = /v3|v4/.test(model);
  const E = EMOTIONS[emotion];
  const tag = tagged ? (E ? E.e : emotion ? `[${emotion}]` : '') : '';
  const r = await fetchFn(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'xi-api-key': key, accept: 'audio/mpeg' },
    body: JSON.stringify({
      text: (tag ? tag + ' ' : '') + text, model_id: model,
      voice_settings: { stability: stability ?? (tagged ? 0.5 : 0.45), similarity_boost: 0.75, style: tagged ? undefined : 0.4, use_speaker_boost: true, speed: Math.min(1.2, Math.max(0.7, speed || 1)) },
    }),
  });
  if (!r.ok) throw new Error('ElevenLabs: ' + await errText(r, 'eleven'));
  return { buf: await r.arrayBuffer(), ext: 'mp3', model };
}

// Petición común: { engine, key, text, voice, style, emotion, speed } → { b64, ext, model }
export async function cloudTTS(fetchFn, req) {
  const out = req.engine === 'eleven'
    ? await elevenTTS(fetchFn, req)
    : await geminiTTS(fetchFn, { ...req, style: geminiStyle(req) });
  return { b64: bufToB64(out.buf), ext: out.ext, model: out.model };
}

// Voces de la cuenta de ElevenLabs → [{ id, name, gender, accent, desc, preview }]
export async function cloudVoices(fetchFn, { engine, key }) {
  if (engine !== 'eleven') return GEMINI_VOICES.map(([id, g, d]) => ({ id, name: id, gender: g, desc: d }));
  if (!key) throw new Error('Falta la clave de ElevenLabs');
  const r = await fetchFn('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
  if (!r.ok) {
    const why = await errText(r, 'eleven');
    // sin permiso para leer las voces de la cuenta: las prediseñadas (hablan español) siguen funcionando
    if (r.status === 401 || r.status === 403) return ELEVEN_PREMADE.map(([id, name, g, d]) => ({ id, name, gender: g, desc: d, note: why }));
    throw new Error('ElevenLabs: ' + why);
  }
  const j = await r.json();
  return (j.voices || []).map((v) => ({
    id: v.voice_id, name: v.name,
    gender: v.labels?.gender === 'female' ? 'mujer' : v.labels?.gender === 'male' ? 'hombre' : '',
    accent: v.labels?.accent || '', desc: v.labels?.description || v.labels?.descriptive || v.labels?.use_case || '',
  }));
}
