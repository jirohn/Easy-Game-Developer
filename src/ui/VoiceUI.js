// 🗣 Botones y ajustes de «Convertir a voz» para los subtítulos de la historia y las cinemáticas
import { el, row, button, select, slider, hint, text, searchSelect } from './ui.js';
import { withLoading } from './Loading.js';
import { AssetStore } from '../engine/AssetStore.js';
import { uid } from '../engine/utils.js';
import { speakableText, TTS_VOICES } from '../engine/VoiceTTS.js';
import { ENGINES, EMOTIONS, CLOUD_ENGINES, voiceOf, setVoiceOf, voiceSig, speak, needsDownload, voiceChoices, voiceKey, setVoiceKey, preferredEngine, setPreferredEngine, ACCENTS, voiceAccent, setVoiceAccent } from '../engine/VoiceEngine.js';

let ctx = null;
let current = null;
// Oír un audio (con Web Audio: también funciona con la política de seguridad de la app)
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

// La primera vez (voz básica) avisa de la descarga; con las realistas, que haya clave
async function ready(app, v) {
  if (v.engine && v.engine !== 'piper') {
    if (voiceKey(v.engine)) return true;
    openVoiceKeys(app, { engine: v.engine });
    return false;
  }
  if (!(await needsDownload(v))) return true;
  const V = TTS_VOICES[v.voice];
  return confirm(`🗣 Voz básica (gratis, en tu ordenador)\n\nLa primera vez hay que descargar el motor de voz (~30 MB) y la voz «${V?.name}» (~${V?.mb || 60} MB). Se guardan y después funciona sin internet.\n\n¿Descargar ahora?\n\n(Para voces realistas con emociones, usa Gemini o ElevenLabs: «🔑 Claves de voz».)`);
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
function dropOld(app, id, keepRefs = 0) {
  const P = app.project, s = soundOf(app, id);
  if (!s?.tts) return;
  const refs = JSON.stringify(P.story || {}).split(`"${id}"`).length - 1;
  if (refs > keepRefs) return;
  P.sounds = P.sounds.filter((x) => x !== s);
  if (s.assetId) delete P.assets?.[s.assetId];
}

// Genera la voz de UNA línea y la guarda como sonido del proyecto
async function makeVoice(app, line, onProgress) {
  const v = voiceOf(app.project, line.speaker);
  const { buf, ext, duration } = await speak(line.text, v, { emotion: line.emotion || '', onProgress });
  const assetId = uid('ast');
  await AssetStore.put(assetId, buf);
  const speaker = line.speaker || '';
  const name = `🗣 ${speaker ? speaker + ': ' : ''}${speakableText(line.text).slice(0, 40)}`;
  app.project.assets ??= {};
  app.project.assets[assetId] = { name: name + '.' + ext, ext, size: buf.byteLength };
  const snd = { id: uid('snd'), name, kind: 'sfx', assetId, ext, volume: 1, duration, tts: { ...v, emotion: line.emotion || '', text: speakableText(line.text), speaker, sig: voiceSig(v, line.text, line.emotion) } };
  app.project.sounds ??= [];
  app.project.sounds.push(snd);
  return { id: snd.id, duration, wav: buf };
}

// el subtítulo dura al menos lo que la voz (pasos «Alguien habla» y acciones «Subtítulo»)
function fitTalk(l, d) {
  const need = Math.ceil((d + 0.3) * 10) / 10;
  if (l.do === 'say') l.secs = Math.max(l.secs ?? 0, need);
  else if (l.type === 'say') l.duration = Math.max(l.duration ?? 0, need);
}

// line: { speaker, text, sound, emotion } (clip «Diálogo» o paso «Alguien habla»)
export async function voiceLine(app, line, { fit, label = 'Convertir a voz' } = {}) {
  if (!speakableText(line.text)) { app.toast?.('Escribe primero el texto del subtítulo'); return null; }
  const v = voiceOf(app.project, line.speaker);
  if (!(await ready(app, v))) return null;
  try {
    const r = await withLoading('🗣 ' + label, async (L) => makeVoice(app, line, progressTo(L)));
    const old = line.sound;
    line.sound = r.id;
    if (old && old !== r.id) dropOld(app, old);
    (fit || ((d) => fitTalk(line, d)))(r.duration);
    app.commit('Voz del diálogo');
    playWav(r.wav);
    return r;
  } catch (e) { alert('No se pudo generar la voz: ' + e.message); return null; }
}

// ¿La voz de esta línea está al día? (texto, emoción y voz del personaje)
const upToDate = (app, l) => { const s = soundOf(app, l.sound); return !!s?.tts && (s.tts.sig ? s.tts.sig === voiceSig(voiceOf(app.project, l.speaker), l.text, l.emotion) : s.tts.text === speakableText(l.text)); };

// Varias líneas de golpe (las que no tienen voz o la tienen desfasada; todas si all = true)
export async function voiceMany(app, lines, { all = false, fit } = {}) {
  const todo = lines.filter((l) => speakableText(l.text) && (all || !upToDate(app, l)));
  if (!todo.length) { app.toast?.(all ? 'No hay diálogos con texto' : 'Todos los diálogos ya tienen su voz al día'); return 0; }
  // claves y descargas antes de empezar
  const vs = todo.map((l) => voiceOf(app.project, l.speaker));
  for (const e of new Set(vs.map((v) => v.engine).filter((e) => e !== 'piper'))) if (!voiceKey(e)) { openVoiceKeys(app, { engine: e }); return 0; }
  const miss = [];
  for (const v of vs) if (v.engine === 'piper' && (await needsDownload(v)) && !miss.includes(v.voice)) miss.push(v.voice);
  if (miss.length && !confirm(`🗣 Se van a descargar ${miss.length} voz(es) básicas: ${miss.map((k) => `«${TTS_VOICES[k]?.name}» (~${TTS_VOICES[k]?.mb} MB)`).join(', ')} (y el motor, ~30 MB, si falta). Se guardan para siempre.\n\n¿Seguir?`)) return 0;
  let n = 0;
  try {
    await withLoading(`🗣 Voces para ${todo.length} diálogo(s)`, async (L) => {
      for (const l of todo) {
        const pr = progressTo(L);
        await L.step(`(${n + 1}/${todo.length}) ${l.speaker ? l.speaker + ': ' : ''}${speakableText(l.text).slice(0, 50)}`, n / todo.length);
        const r = await makeVoice(app, l, (lab, f) => { if (lab !== 'Generando la voz…') pr(lab, f); });
        const old = l.sound;
        l.sound = r.id;
        if (old && old !== r.id) dropOld(app, old);
        (fit || fitTalk)(l, r.duration);
        n++;
      }
    });
  } catch (e) { alert(`Se generaron ${n} voces, pero falló una: ${e.message}`); }
  if (n) { app.commit(`Voces de ${n} diálogo(s)`); app.toast?.(`🗣 ${n} diálogo(s) con voz`); }
  return n;
}

// Botones (y emoción) que salen en cada subtítulo
export function voiceButtons(app, line, { fit, onChange } = {}) {
  const has = soundOf(app, line.sound);
  const isTts = !!has?.tts;
  const stale = isTts && !upToDate(app, line);
  const done = () => onChange?.();
  const v = voiceOf(app.project, line.speaker);
  const emo = v.engine === 'piper'
    ? null
    : el('div', { class: 'voice-emo' }, el('span', { class: 'hint' }, 'Emoción'),
      select(Object.entries(EMOTIONS).map(([k, x]) => [k, x.name]), line.emotion || '', (x) => { line.emotion = x || undefined; app.commit('Emoción'); done(); }));
  return el('div', { class: 'voice-line' }, emo,
    el('div', { class: 'btn-row voice-btns' },
      button(isTts ? (stale ? '🔁 Rehacer voz (ha cambiado)' : '🔁 Rehacer voz') : '🗣 Convertir a voz', async () => { if (await voiceLine(app, line, { fit })) done(); }, 'small' + (isTts && !stale ? '' : ' primary'), 'Lee este subtítulo con la voz de quien habla y lo guarda como sonido'),
      has ? button('▶ Oír', async () => { try { playWav(await AssetStore.get(has.assetId, app.project.assets?.[has.assetId])); } catch (e) { alert(e.message); } }, 'small') : null,
      has ? button('✖', () => { const id = line.sound; line.sound = undefined; dropOld(app, id); app.commit('Quitar voz'); done(); }, 'small', 'Quitar la voz de este subtítulo') : null));
}

// Ajustes de la voz de un personaje (valen para todas sus líneas)
export function voiceSettings(app, speaker, { onChange } = {}) {
  const v = { ...voiceOf(app.project, speaker) };
  const who = speaker || 'narrador';
  const save = (redo) => { setVoiceOf(app.project, speaker, v); app.commit('Voz de ' + who); if (redo) onChange?.(); };
  const box = el('div', { class: 'voice-set' });
  const voiceRow = el('div');
  const fillVoices = async (force = false) => {
    voiceRow.replaceChildren(row(`Voz de ${who}`, el('span', { class: 'hint' }, 'Cargando voces…')));
    let opts = [];
    try { opts = await voiceChoices(v.engine, { force }); } catch (e) { voiceRow.replaceChildren(hint('No se pudieron leer las voces: ' + e.message)); return; }
    if (!opts.length) { voiceRow.replaceChildren(hint(`Pon tu clave de ${CLOUD_ENGINES[v.engine]?.short || ''} en «🔑 Claves de voz» para ver sus voces.`)); return; }
    if (!opts.some(([k]) => k === v.voice)) { v.voice = opts[0][0]; setVoiceOf(app.project, speaker, v); }
    voiceRow.replaceChildren(...[row(`Voz de ${who}`, searchSelect(opts, v.voice, (x) => { v.voice = x; save(true); })),
      v.engine === 'eleven' ? button('↻ Actualizar la lista', () => fillVoices(true), 'small', 'Vuelve a leer las voces de tu cuenta de ElevenLabs (incluidas las clonadas o de la biblioteca)') : null].filter(Boolean));
  };
  const test = button('▶ Probar', async () => {
    if (!(await ready(app, v))) return;
    try {
      const r = await withLoading('🗣 Probando la voz', async (L) => speak(`Hola, soy ${speaker || 'el narrador'}. ¿Qué tal suena mi voz?`, v, { onProgress: progressTo(L) }));
      playWav(r.buf);
    } catch (e) { alert('No se pudo generar la voz: ' + e.message); }
  }, 'small', 'Oír cómo suena (no cambia nada)');
  box.append(
    row('Motor de voz', select(Object.entries(ENGINES), v.engine || 'piper', (x) => { v.engine = x; v.voice = ''; save(true); })),
    voiceRow,
    v.engine === 'gemini' ? row('Forma de hablar', text(v.style || '', (x) => { v.style = x; save(); }, { placeholder: 'p. ej. hombre mayor, voz ronca, acento andaluz' })) : null,
    row('Velocidad', slider(v.speed ?? 1, (x, d) => { v.speed = x; if (d) save(); }, { min: 0.6, max: 1.6, step: 0.05 })),
    v.engine === 'piper' ? row('Tono', slider(v.pitch ?? 1, (x, d) => { v.pitch = x; if (d) save(); }, { min: 0.7, max: 1.4, step: 0.02 })) : null,
    el('div', { class: 'btn-row' }, test, button('🔑 Claves de voz', () => openVoiceKeys(app, { engine: v.engine === 'piper' ? 'gemini' : v.engine, onSave: () => onChange?.() }), 'small')),
    hint(v.engine === 'piper'
      ? 'Voz básica: gratis y sin internet, pero suena robótica. Para voces realistas con emociones elige Gemini o ElevenLabs.'
      : 'La voz es de cada personaje y vale para todos sus subtítulos; la emoción se elige en cada subtítulo. Si cambias algo, pulsa «🔁 Rehacer voz» (o «🗣 Voces» arriba).'));
  fillVoices();
  return box;
}

// Ventana para pegar las claves (se guardan solo en este ordenador)
export function openVoiceKeys(app, { engine = 'gemini', onSave } = {}) {
  const wrap = el('div', { class: 'modal-wrap' });
  const close = () => wrap.remove();
  const inputs = {};
  const block = (id) => {
    const E = CLOUD_ENGINES[id];
    const inp = el('input', { type: 'password', class: 'gal-search', value: voiceKey(id), placeholder: id === 'gemini' ? 'AIza…' : 'sk_…', style: { width: '100%' } });
    inputs[id] = inp;
    return el('div', { class: 'voice-keyblock' + (id === engine ? ' on' : '') },
      el('b', {}, E.name),
      inp,
      el('div', { class: 'hint' }, 'Consíguela en ', el('a', { href: '#', onclick: (e) => { e.preventDefault(); if (window.egd?.openExternal) window.egd.openExternal(E.keyUrl); else window.open(E.keyUrl, '_blank'); } }, E.keyHint)));
  };
  const def = select(Object.entries(ENGINES), preferredEngine(), () => {});
  const acc = select(Object.entries(ACCENTS).map(([k, x]) => [k, k ? 'Español ' + x : x]), voiceAccent(), () => {});
  wrap.append(el('div', { class: 'modal', style: { width: 'min(520px, 94vw)' } },
    el('h2', {}, '🔑 Voces realistas'),
    el('p', { class: 'hint' }, 'Las voces realistas (con emociones: alegre, triste, enfadado, susurrando…) se generan en internet con tu propia cuenta. La clave se guarda solo en este ordenador, nunca en el proyecto. Lo generado queda en el proyecto como audio normal: el juego no necesita internet.'),
    block('gemini'), block('eleven'),
    row('Motor para personajes nuevos', def),
    row('Acento (Gemini)', acc),
    el('div', { class: 'btn-row', style: { justifyContent: 'flex-end' } },
      button('Cancelar', close, 'small'),
      button('Guardar', () => { setVoiceKey('gemini', inputs.gemini.value); setVoiceKey('eleven', inputs.eleven.value); setPreferredEngine(def.value); setVoiceAccent(acc.value); close(); app.toast?.('🔑 Claves de voz guardadas en este ordenador'); onSave?.(); }, 'small primary'))));
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  document.body.append(wrap);
  setTimeout(() => inputs[engine]?.focus(), 30);
}
