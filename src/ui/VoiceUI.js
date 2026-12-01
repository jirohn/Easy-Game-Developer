// 🗣 Botones y ajustes de «Convertir a voz» para los subtítulos de la historia y las cinemáticas
import { el, row, button, select, slider, hint } from './ui.js';
import { withLoading } from './Loading.js';
import { AssetStore } from '../engine/AssetStore.js';
import { uid } from '../engine/utils.js';
import { TTS_VOICES, synthesize, voiceOf, setVoiceOf, voiceReady, speakableText } from '../engine/VoiceTTS.js';

let ctx = null;
let current = null;
// Oír un WAV (con Web Audio: también funciona con la política de seguridad de la app)
export async function playWav(buf) {
  try {
    ctx ||= new AudioContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const ab = await ctx.decodeAudioData(buf.slice(0));
    try { current?.stop(); } catch { /* ya parado */ }
    const s = ctx.createBufferSource();
    s.buffer = ab; s.connect(ctx.destination); s.start();
    current = s;
    return ab.duration;
  } catch (e) { console.warn('Voz', e); return 0; }
}
export function stopVoice() { try { current?.stop(); } catch { /* nada */ } current = null; }

export const soundOf = (app, id) => (app.project.sounds || []).find((s) => s.id === id);

// La primera vez avisa de la descarga (motor + voz)
async function okToDownload(key) {
  if (await voiceReady(key)) return true;
  const V = TTS_VOICES[key];
  return confirm(`🗣 Voces IA (gratis, en tu ordenador)\n\nLa primera vez hay que descargar el motor de voz (~30 MB) y la voz «${V?.name}» (~${V?.mb || 60} MB). Se guardan y después funciona sin internet.\n\n¿Descargar ahora?`);
}

// Progreso de la descarga en la pantalla de carga (sin repintar en cada trocito)
function progressTo(L) {
  let last = 0;
  return (label, f) => {
    const now = performance.now();
    if (now - last < 120 && f < 1) return;
    last = now;
    L.step(label === 'Generando la voz…' ? label : `Descargando ${label}… ${Math.round(f * 100)}%`, label === 'Generando la voz…' ? null : f);
  };
}

// Quita el sonido de voz anterior de una línea (si lo generó la voz IA y nadie más lo usa)
function dropOld(app, id, keepRefs = 1) {
  const P = app.project, s = soundOf(app, id);
  if (!s?.tts) return;
  const refs = JSON.stringify(P.story || {}).split(`"${id}"`).length - 1;
  if (refs > keepRefs) return;
  P.sounds = P.sounds.filter((x) => x !== s);
  if (s.assetId) delete P.assets?.[s.assetId];
}

// Genera la voz de UNA línea y la guarda como sonido del proyecto. Devuelve { id, duration } o null
async function makeVoice(app, speaker, text, onProgress) {
  const v = voiceOf(app.project, speaker);
  const { wav, duration } = await synthesize(text, { ...v, onProgress });
  const assetId = uid('ast');
  await AssetStore.put(assetId, wav);
  const name = `🗣 ${speaker ? speaker + ': ' : ''}${speakableText(text).slice(0, 40)}`;
  app.project.assets ??= {};
  app.project.assets[assetId] = { name: name + '.wav', ext: 'wav', size: wav.byteLength };
  const snd = { id: uid('snd'), name, kind: 'sfx', assetId, ext: 'wav', volume: 1, duration, tts: { ...v, text: speakableText(text), speaker: speaker || '' } };
  app.project.sounds ??= [];
  app.project.sounds.push(snd);
  return { id: snd.id, duration, wav };
}

// line: objeto con { speaker, text, sound } (clip «Diálogo» de la línea de tiempo o paso «Alguien habla»)
// fit(duración): opcional, alarga el clip si la voz dura más que el subtítulo
export async function voiceLine(app, line, { fit, label = 'Convertir a voz' } = {}) {
  if (!speakableText(line.text)) { app.toast?.('Escribe primero el texto del subtítulo'); return null; }
  const v = voiceOf(app.project, line.speaker);
  if (!(await okToDownload(v.voice))) return null;
  try {
    const r = await withLoading('🗣 ' + label, async (L) => makeVoice(app, line.speaker, line.text, progressTo(L)));
    const old = line.sound;
    line.sound = r.id;
    if (old && old !== r.id) dropOld(app, old, 0);
    fit?.(r.duration);
    app.commit('Voz del diálogo');
    playWav(r.wav);
    return r;
  } catch (e) { alert('No se pudo generar la voz: ' + e.message); return null; }
}

// el subtítulo dura al menos lo que la voz (pasos «Alguien habla» y acciones «Subtítulo»)
function fitTalk(l, d) {
  const need = Math.ceil((d + 0.3) * 10) / 10;
  if (l.do === 'say') l.secs = Math.max(l.secs ?? 0, need);
  else if (l.type === 'say') l.duration = Math.max(l.duration ?? 0, need);
}

// Varias líneas de golpe (las que no tienen voz, o todas si all = true)
export async function voiceMany(app, lines, { all = false, fit } = {}) {
  const todo = lines.filter((l) => speakableText(l.text) && (all || !soundOf(app, l.sound)?.tts));
  if (!todo.length) { app.toast?.(all ? 'No hay diálogos con texto' : 'Todos los diálogos ya tienen voz'); return 0; }
  const keys = [...new Set(todo.map((l) => voiceOf(app.project, l.speaker).voice))];
  const missing = [];
  for (const k of keys) if (!(await voiceReady(k))) missing.push(TTS_VOICES[k]);
  if (missing.length && !confirm(`🗣 Se van a descargar ${missing.length} voz(es): ${missing.map((m) => `«${m.name}» (~${m.mb} MB)`).join(', ')}${(await voiceReady(keys[0])) ? '' : ' y el motor de voz (~30 MB)'}. Se guardan para siempre.\n\n¿Seguir?`)) return 0;
  let n = 0;
  try {
    await withLoading(`🗣 Voces para ${todo.length} diálogo(s)`, async (L) => {
      for (const l of todo) {
        const pr = progressTo(L);
        await L.step(`(${n + 1}/${todo.length}) ${l.speaker ? l.speaker + ': ' : ''}${speakableText(l.text).slice(0, 50)}`, n / todo.length);
        const r = await makeVoice(app, l.speaker, l.text, (lab, f) => { if (lab !== 'Generando la voz…') pr(lab, f); });
        const old = l.sound;
        l.sound = r.id;
        if (old && old !== r.id) dropOld(app, old, 0);
        (fit || fitTalk)(l, r.duration);
        n++;
      }
    });
  } catch (e) { alert(`Se generaron ${n} voces, pero falló una: ${e.message}`); }
  if (n) { app.commit(`Voces de ${n} diálogo(s)`); app.toast?.(`🗣 ${n} diálogo(s) con voz`); }
  return n;
}

// Botones que salen en cada subtítulo
export function voiceButtons(app, line, { fit, onChange } = {}) {
  const has = soundOf(app, line.sound);
  const isTts = !!has?.tts;
  const stale = isTts && has.tts.text !== speakableText(line.text);
  const done = () => onChange?.();
  return el('div', { class: 'btn-row voice-btns' },
    button(isTts ? (stale ? '🔁 Rehacer voz (texto cambiado)' : '🔁 Rehacer voz') : '🗣 Convertir a voz', async () => { if (await voiceLine(app, line, { fit })) done(); }, 'small' + (isTts && !stale ? '' : ' primary'), 'Lee este subtítulo con la voz de quien habla y lo guarda como sonido'),
    has ? button('▶ Oír', async () => { try { playWav(await AssetStore.get(has.assetId, app.project.assets?.[has.assetId])); } catch (e) { alert(e.message); } }, 'small') : null,
    has ? button('✖', () => { const id = line.sound; line.sound = undefined; dropOld(app, id, 0); app.commit('Quitar voz'); done(); }, 'small', 'Quitar la voz de este subtítulo') : null);
}

// Ajustes de la voz de un personaje (valen para todas sus líneas)
export function voiceSettings(app, speaker, { onChange } = {}) {
  const v = { ...voiceOf(app.project, speaker) };
  const save = (redo) => { setVoiceOf(app.project, speaker, v); app.commit('Voz de ' + (speaker || 'narrador')); if (redo) onChange?.(); };
  const test = button('▶ Probar', async () => {
    if (!(await okToDownload(v.voice))) return;
    try {
      const r = await withLoading('🗣 Probando la voz', async (L) => synthesize(`Hola, soy ${speaker || 'el narrador'}. ¿Qué tal suena mi voz?`, { ...v, onProgress: progressTo(L) }));
      playWav(r.wav);
    } catch (e) { alert('No se pudo generar la voz: ' + e.message); }
  }, 'small', 'Oír cómo suena (no cambia nada)');
  return el('div', { class: 'voice-set' },
    row(`Voz de ${speaker || 'narrador'}`, select(Object.entries(TTS_VOICES).map(([k, x]) => [k, x.name]), v.voice, (x) => { v.voice = x; save(true); })),
    row('Tono', slider(v.pitch ?? 1, (x, d) => { v.pitch = x; if (d) save(); }, { min: 0.7, max: 1.4, step: 0.02 })),
    row('Velocidad', slider(v.speed ?? 1, (x, d) => { v.speed = x; if (d) save(); }, { min: 0.6, max: 1.6, step: 0.05 })),
    el('div', { class: 'btn-row' }, test),
    hint('La voz es de cada personaje: vale para todos sus subtítulos. Si la cambias, pulsa «🔁 Rehacer voz» en sus líneas (o «🗣 Voces para todos» arriba).'));
}
