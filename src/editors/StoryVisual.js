// Historia fácil (que hasta un niño pueda hacer juegos): todo lo de la Historia se edita de tres maneras
//   🧩 Visual: fichas con desplegables y casillas (como bloques de Scratch apilados)
//   🔗 Nodos: cajas unidas con flechas (cuando… → si… → entonces…)
//   { } Código: el JSON de siempre
// Las tres cambian los mismos datos.
import { el, row, button, num, text, check, select, hint, textarea, vec3, searchSelect } from '../ui/ui.js';
import { STORY_EVENTS } from '../engine/StorySystem.js';
import { BUILTIN_SOUNDS } from '../engine/AudioSystem.js';
import { voiceButtons } from '../ui/VoiceUI.js';

// ---------- catálogo con nombres fáciles ----------
// campo: [clave, etiqueta, tipo, valor por defecto]
export const ACTIONS = {
  dialog: { icon: '💬', name: 'Diálogo con opciones', cat: 'Hablar', f: [['speaker', 'Quién habla', 'who', ''], ['text', 'Qué dice (una línea)', 'long', '¡Hola!'], ['lines', 'Líneas del diálogo', 'lines', null], ['options', 'Respuestas', 'options', []]] },
  say: { icon: '🗨️', name: 'Subtítulo', cat: 'Hablar', f: [['speaker', 'Quién', 'who', ''], ['text', 'Texto', 'long', '…'], ['secs', 'Segundos', 'num', 3]] },
  title: { icon: '🔠', name: 'Título grande', cat: 'Hablar', f: [['text', 'Título', 'text', 'Capítulo 1'], ['sub', 'Debajo', 'text', ''], ['secs', 'Segundos', 'num', 3]] },
  toast: { icon: '🔔', name: 'Aviso pequeño', cat: 'Hablar', f: [['text', 'Texto', 'text', '¡Bien!'], ['secs', 'Segundos', 'num', 2.5]] },
  cinematic: { icon: '🎬', name: 'Ver una cinemática', cat: 'Historia', f: [['id', 'Cinemática', 'cinematic', '']] },
  startQuest: { icon: '📜', name: 'Empezar misión', cat: 'Historia', f: [['id', 'Misión', 'quest', '']] },
  completeQuest: { icon: '✅', name: 'Completar misión', cat: 'Historia', f: [['id', 'Misión', 'quest', '']] },
  failQuest: { icon: '❌', name: 'Fallar misión', cat: 'Historia', f: [['id', 'Misión', 'quest', '']] },
  progress: { icon: '📈', name: 'Avanzar un objetivo', cat: 'Historia', f: [['quest', 'Misión', 'quest', ''], ['objective', 'Objetivo (id)', 'text', 'o1'], ['amount', 'Cuánto', 'num', 1]] },
  chapter: { icon: '📖', name: 'Ir a un capítulo', cat: 'Historia', f: [['id', 'Capítulo', 'chapter', '']] },
  nextChapter: { icon: '⏭️', name: 'Siguiente capítulo', cat: 'Historia', f: [] },
  enableTrigger: { icon: '⚡', name: 'Activar gatillo', cat: 'Historia', f: [['id', 'Gatillo', 'trigger', '']] },
  disableTrigger: { icon: '🔌', name: 'Desactivar gatillo', cat: 'Historia', f: [['id', 'Gatillo', 'trigger', '']] },
  setFlag: { icon: '🚩', name: 'Poner una marca', cat: 'Datos', f: [['flag', 'Marca', 'text', 'visto'], ['value', 'Encendida', 'bool', true]] },
  addCounter: { icon: '➕', name: 'Sumar a un contador', cat: 'Datos', f: [['name', 'Contador', 'counter', 'Monedas'], ['value', 'Cuánto', 'num', 1]] },
  setCounter: { icon: '🔢', name: 'Poner un contador', cat: 'Datos', f: [['name', 'Contador', 'counter', 'Monedas'], ['value', 'Valor', 'num', 0]] },
  relation: { icon: '🤝', name: 'Cambiar la amistad', cat: 'Datos', f: [['a', 'Con quién', 'who', ''], ['value', 'Cuánto (+/-)', 'num', 5]] },
  giveItem: { icon: '🎁', name: 'Dar un objeto', cat: 'Jugador', f: [['item', 'Objeto', 'item', ''], ['qty', 'Cuántos', 'num', 1]] },
  removeItem: { icon: '🧺', name: 'Quitar un objeto', cat: 'Jugador', f: [['item', 'Objeto', 'item', ''], ['qty', 'Cuántos', 'num', 1]] },
  heal: { icon: '❤️', name: 'Curar', cat: 'Jugador', f: [['amount', 'Vida', 'num', 25]] },
  damage: { icon: '💥', name: 'Hacer daño', cat: 'Jugador', f: [['amount', 'Daño', 'num', 10]] },
  teleport: { icon: '🌀', name: 'Llevar al jugador a…', cat: 'Jugador', f: [['to', 'A dónde', 'place', '']] },
  anim: { icon: '🎞️', name: 'Reproducir animación', cat: 'Jugador', f: [['target', 'Quién', 'who', 'player'], ['name', 'Animación', 'text', ''], ['once', 'Una sola vez', 'bool', true]] },
  show: { icon: '👁️', name: 'Mostrar', cat: 'Mundo', f: [['target', 'Qué', 'thing', '']] },
  hide: { icon: '🙈', name: 'Esconder', cat: 'Mundo', f: [['target', 'Qué', 'thing', '']] },
  destroy: { icon: '🗑️', name: 'Romper / quitar', cat: 'Mundo', f: [['target', 'Qué', 'thing', '']] },
  mark: { icon: '🔶', name: 'Marcar en pantalla', cat: 'Mundo', f: [['target', 'Qué', 'thing', ''], ['label', 'Texto', 'text', '¡Aquí!']] },
  unmark: { icon: '⬜', name: 'Quitar marca', cat: 'Mundo', f: [['target', 'Qué', 'thing', '']] },
  time: { icon: '🕐', name: 'Cambiar la hora', cat: 'Mundo', f: [['hour', 'Hora (0-24)', 'num', 12]] },
  weather: { icon: '🌦️', name: 'Cambiar el clima', cat: 'Mundo', f: [['preset', 'Clima', ['lluvia:Lluvia', 'tormenta:Tormenta', 'huracan:Huracán', 'nublado:Nublado', 'soleado:Soleado', 'niebla:Niebla', 'despejado:Despejado', ':A medida'], 'lluvia'], ['secs', 'Segundos de cambio', 'num', 2], ['rain', 'Lluvia (0-1)', 'num', 0], ['clouds', 'Nublado (0-1)', 'num', 0], ['wind', 'Viento (0-1)', 'num', 0], ['lightning', 'Rayos (0-1)', 'num', 0], ['haze', 'Niebla (0-1)', 'num', 0], ['sun', 'Sol (0-2)', 'num', 1]] },
  lightning: { icon: '⚡', name: 'Un rayo ahora', cat: 'Mundo', f: [] },
  sound: { icon: '🔊', name: 'Sonido', cat: 'Mundo', f: [['name', 'Sonido', 'sound', '']] },
  music: { icon: '🎵', name: 'Música', cat: 'Mundo', f: [['name', 'Música (vacío = parar)', 'sound', '']] },
  message: { icon: '📨', name: 'Mensaje a un objeto', cat: 'Avanzado', f: [['target', 'A quién', 'thing', ''], ['msg', 'Mensaje', 'text', 'hola']] },
  emit: { icon: '📣', name: 'Lanzar un evento propio', cat: 'Avanzado', f: [['event', 'Evento', 'text', 'miEvento']] },
  runScript: { icon: '⚙️', name: 'Usar un micro-código', cat: 'Avanzado', f: [['script', 'Micro-código', 'script', ''], ['target', 'En', 'thing', ''], ['hook', 'Función', 'text', 'onTrigger']] },
  script: { icon: '🧪', name: 'Código JavaScript', cat: 'Avanzado', f: [['code', 'Código', 'long', 'api.toast("hola")']] },
  wait: { icon: '⏳', name: 'Esperar', cat: 'Control', f: [['secs', 'Segundos', 'num', 1]] },
  if: { icon: '❓', name: 'Si… entonces… si no…', cat: 'Control', f: [['cond', 'Si', 'conds', []], ['then', 'Entonces', 'actions', []], ['else', 'Si no', 'actions', []]] },
  random: { icon: '🎲', name: 'Al azar', cat: 'Control', f: [['options', 'Una de estas', 'randoms', [[], []]]] },
  save: { icon: '💾', name: 'Guardar partida', cat: 'Control', f: [] },
  win: { icon: '🏆', name: 'Ganar', cat: 'Control', f: [['text', 'Texto', 'text', '¡Has ganado!']] },
  lose: { icon: '💀', name: 'Perder', cat: 'Control', f: [['text', 'Texto', 'text', 'Has perdido']] },
};

// pasos de las cinemáticas (la lista de siempre)
export const STEPS = {
  camera: { icon: '🎥', name: 'Cámara', f: [['to', 'Ir a', 'place', ''], ['look', 'Mirar a', 'place', 'player'], ['duration', 'Segundos', 'num', 3], ['ease', 'Movimiento', ['smooth:Suave', 'linear:Constante', 'in:Acelera', 'out:Frena'], 'smooth'], ['wait', 'Esperar a que acabe', 'bool', true]] },
  orbit: { icon: '🔄', name: 'Girar alrededor', f: [['around', 'De', 'thing', 'player'], ['radius', 'Distancia', 'num', 6], ['height', 'Altura', 'num', 3], ['from', 'Desde (°)', 'num', 0], ['to', 'Hasta (°)', 'num', 180], ['duration', 'Segundos', 'num', 5], ['wait', 'Esperar a que acabe', 'bool', true]] },
  say: { icon: '🗨️', name: 'Alguien habla', f: [['speaker', 'Quién', 'who', ''], ['text', 'Qué dice', 'long', '…']] },
  choice: { icon: '💬', name: 'Pregunta con respuestas', f: [['speaker', 'Quién', 'who', ''], ['text', 'Pregunta', 'long', '¿Qué hacemos?'], ['options', 'Respuestas', 'options', []]] },
  actor: { icon: '🚶', name: 'Mover a un personaje', f: [['target', 'Quién', 'who', 'player'], ['moveTo', 'A dónde', 'place', ''], ['speed', 'Velocidad', 'num', 2.2], ['anim', 'Animación', 'text', ''], ['wait', 'Esperar a que llegue', 'bool', true]] },
  title: { icon: '🔠', name: 'Título grande', f: [['text', 'Título', 'text', ''], ['sub', 'Debajo', 'text', ''], ['duration', 'Segundos', 'num', 3]] },
  fade: { icon: '🌓', name: 'Fundido', f: [['to', 'Hasta (1 = negro)', 'num', 1], ['duration', 'Segundos', 'num', 1]] },
  wait: { icon: '⏳', name: 'Esperar', f: [['duration', 'Segundos', 'num', 1]] },
  shake: { icon: '📳', name: 'Temblor', f: [['strength', 'Fuerza', 'num', 0.25], ['duration', 'Segundos', 'num', 0.6]] },
  letterbox: { icon: '🎞️', name: 'Bandas de cine', f: [['on', 'Puestas', 'bool', true]] },
  sound: { icon: '🔊', name: 'Sonido', f: [['name', 'Sonido', 'sound', '']] },
  music: { icon: '🎵', name: 'Música', f: [['name', 'Música', 'sound', '']] },
  action: { icon: '⚡', name: 'Hacer cosas', f: [['actions', 'Acciones', 'actions', []]] },
};

// qué se puede comprobar
export const CONDS = {
  flag: { icon: '🚩', name: 'La marca está encendida', f: [['flag', 'Marca', 'text', 'visto'], ['is', 'Encendida', 'bool', true]] },
  counter: { icon: '🔢', name: 'El contador llega a', f: [['counter', 'Contador', 'counter', 'Monedas'], ['gte', 'Al menos', 'num', 1]] },
  quest: { icon: '📜', name: 'Una misión está…', f: [['quest', 'Misión', 'quest', ''], ['state', 'Está', ['done:Hecha', 'active:En marcha', 'failed:Fallada', 'inactive:Sin empezar'], 'done']] },
  item: { icon: '🎒', name: 'Tiene un objeto', f: [['item', 'Objeto', 'item', ''], ['qty', 'Cuántos', 'num', 1]] },
  chapter: { icon: '📖', name: 'Estamos en el capítulo', f: [['chapter', 'Capítulo', 'chapter', '']] },
  relation: { icon: '🤝', name: 'Amistad con alguien', f: [['relation', 'Con', 'who', ''], ['gte', 'Al menos', 'num', 10]] },
  night: { icon: '🌙', name: 'Es de noche', f: [['night', 'De noche', 'bool', true]] },
  weather: { icon: '🌧️', name: 'El clima está…', f: [['weather', 'Clima', ['rain:Lluvia', 'clouds:Nublado', 'wind:Viento', 'lightning:Rayos', 'haze:Niebla', 'sun:Sol'], 'rain'], ['gte', 'Al menos (0-1)', 'num', 0.5]] },
  random: { icon: '🎲', name: 'Probabilidad', f: [['random', 'Probabilidad (0-1)', 'num', 0.5]] },
  code: { icon: '🧪', name: 'Código', f: [['code', 'return …', 'long', 'return true']] },
};
export const condKind = (c) => Object.keys(CONDS).find((k) => c && c[k] !== undefined) || 'flag';

export const OBJECTIVES = {
  talk: { icon: '🗣️', name: 'Hablar con', t: 'who' }, collect: { icon: '🧲', name: 'Recoger', t: 'item' }, item: { icon: '🎒', name: 'Tener en la mochila', t: 'item' },
  reach: { icon: '📍', name: 'Llegar a', t: 'thing' }, kill: { icon: '⚔️', name: 'Derrotar a', t: 'thing' }, counter: { icon: '🔢', name: 'Contador llega a', t: 'counter' },
  mark: { icon: '🔭', name: 'Marcar con prismáticos', t: 'thing' }, craft: { icon: '🔨', name: 'Fabricar', t: 'item' }, repair: { icon: '🛠️', name: 'Reparar', t: 'thing' },
  flag: { icon: '🚩', name: 'Marca encendida', t: 'text' }, event: { icon: '📣', name: 'Evento propio', t: 'text' },
};

// qué datos tiene cada evento (para elegir «cuál»)
export const EVENT_FILTER = {
  pickup: ['item', 'Qué objeto', 'item'], interact: ['name', 'Con qué', 'thing'], enter: ['zone', 'Qué zona', 'thing'], exit: ['zone', 'Qué zona', 'thing'],
  death: ['name', 'Quién', 'thing'], counter: ['name', 'Contador', 'counter'], flag: ['flag', 'Marca', 'text'], questStart: ['quest', 'Misión', 'quest'],
  questComplete: ['quest', 'Misión', 'quest'], questFail: ['quest', 'Misión', 'quest'], objective: ['quest', 'Misión', 'quest'], cinematicStart: ['id', 'Cinemática', 'cinematic'],
  cinematicEnd: ['id', 'Cinemática', 'cinematic'], chapterStart: ['chapter', 'Capítulo', 'chapter'], craft: ['item', 'Qué', 'item'], repair: ['name', 'Qué', 'thing'],
  mark: ['name', 'Qué', 'thing'], dialogChoice: ['speaker', 'Quién', 'who'],
  weather: ['type', 'Qué clima', 'text'], lightning: ['type', 'Qué clima', 'text'],
};
const EVENT_ICON = { start: '▶️', chapterStart: '📖', storyEnd: '🏁', questStart: '📜', questComplete: '✅', questFail: '❌', objective: '🎯', cinematicStart: '🎬', cinematicEnd: '🎬', pickup: '🧲', interact: '👆', enter: '🚪', exit: '🚪', death: '💀', counter: '🔢', flag: '🚩', relation: '🤝', mark: '🔭', craft: '🔨', repair: '🛠️', hour: '🕐', night: '🌙', day: '☀️', weather: '🌦️', lightning: '⚡', dialogChoice: '💬', timer: '⏱️', '*': '✳️' };
export const eventLabel = (on) => `${EVENT_ICON[on] || '✳️'} ${(STORY_EVENTS[on] || on || '').replace(/\s*\{.*\}/, '')}`;

// ---------- campos ----------
// ctx: { P (proyecto), S (historia), change(label) }
function opts(ctx, type) {
  const P = ctx.P, S = ctx.S;
  const ents = (P.entities || []).filter((e) => e.name && e.type !== 'spawn');
  switch (type) {
    case 'who': return [['', '—'], ['player', '🧍 Jugador'], ...ents.filter((e) => e.type === 'npc').map((e) => [e.name, '🧑 ' + e.name])];
    case 'thing': return [['', '—'], ['player', '🧍 Jugador'], ...ents.map((e) => [e.name, (e.type === 'npc' ? '🧑 ' : e.type === 'trigger' ? '🟨 ' : '📦 ') + e.name])];
    case 'item': return [['', '—'], ...(P.items || []).map((i) => [i.name, '🎒 ' + i.name])];
    case 'quest': return [['', '—'], ...S.quests.map((q) => [q.id, '📜 ' + (q.name || q.id)])];
    case 'cinematic': return [['', '—'], ...S.cinematics.map((q) => [q.id, '🎬 ' + (q.name || q.id)])];
    case 'chapter': return [['', '—'], ...S.chapters.map((q) => [q.id, '📖 ' + (q.name || q.id)])];
    case 'trigger': return [['', '—'], ...S.triggers.map((q) => [q.id, '⚡ ' + (q.name || q.id)])];
    case 'script': return [['', '—'], ...(P.scripts || []).map((s) => [s.name, '⚙️ ' + s.name])];
    case 'sound': return [['', '—'], ...(P.audio?.custom || []).map((c) => [c.name, '🎭 ' + c.name]), ...BUILTIN_SOUNDS.map((s) => [s.id, '🔊 ' + s.name]), ...(P.sounds || []).map((s) => [s.name || s.id, '🎵 ' + (s.name || s.id)])];
    default: return null;
  }
}
const keep = (list, v) => (v && !list.some(([k]) => k === v) ? [...list, [v, v]] : list);

// Líneas de un diálogo: cada una con su personaje y su voz. Los diálogos antiguos
// que tenían una sola frase en «text» se pasan solos a la primera línea.
function linesEditor(ctx, obj, key, label) {
  const L = (obj[key] ??= []);
  const base = obj.speaker || '';
  if (!L.length && typeof obj.text === 'string' && obj.text) { L.push({ text: obj.text, speaker: base }); obj.text = ''; }
  for (let i = 0; i < L.length; i++) if (typeof L[i] === 'string') L[i] = { text: L[i], speaker: base };
  const who = opts(ctx, 'who') || [['', '—']];
  const talk = (line, i) => el('div', { class: 'sv-card sv-opt' },
    el('div', { class: 'sv-head' }, el('b', {}, `Línea ${i + 1}`), el('span', { class: 'spacer' }),
      i > 0 ? button('↑', () => { [L[i - 1], L[i]] = [L[i], L[i - 1]]; ctx.change('Orden'); ctx.rerender?.(); }, 'small', 'Subir') : null,
      i < L.length - 1 ? button('↓', () => { [L[i + 1], L[i]] = [L[i], L[i + 1]]; ctx.change('Orden'); ctx.rerender?.(); }, 'small', 'Bajar') : null,
      button('🗑', () => { L.splice(i, 1); ctx.change('Línea'); ctx.rerender?.(); }, 'small', 'Borrar')),
    row('Quién habla', searchSelect([...keep(who, line.speaker), ['✎', '✎ Escribir otro…']], line.speaker || base, (v) => {
      if (v === '✎') { const n = prompt('Quién habla', line.speaker || base); if (n !== null) { line.speaker = n; ctx.change('Quién habla'); ctx.rerender?.(); } return; }
      line.speaker = v; ctx.change('Quién habla');
    })),
    row('Texto', textarea(line.text || '', (v) => { line.text = v; ctx.change('Línea'); }, { rows: 2 })),
    ctx.app ? voiceButtons(ctx.app, line, { onChange: () => ctx.rerender?.() }) : null);
  return el('div', { class: 'sv-sub' }, el('div', { class: 'sv-sub-t' }, label),
    ...L.map((line, i) => {
      if (!line.speaker && base) line.speaker = base;
      return talk(line, i);
    }),
    el('div', { class: 'btn-row' }, button('+ Añadir línea', () => { L.push({ text: '', speaker: base }); ctx.change('Línea'); ctx.rerender?.(); }, 'small primary', 'Añade otra frase al diálogo (cada una puede ser de un personaje distinto)')));
}

// un campo según su tipo
export function field(ctx, obj, [key, label, type, def]) {
  const set = (v) => { obj[key] = v; ctx.change(label); };
  const cur = obj[key] ?? def;
  if (Array.isArray(type)) return row(label, select(type.map((o) => o.split(':')), cur, set));
  const o = opts(ctx, type);
  if (o) {
    // lista de cosas del juego (y se puede escribir otro nombre)
    const sel = searchSelect([...keep(o, cur).filter(([v]) => v === ''), ['✎', '✎ Escribir otro…'], ...keep(o, cur).filter(([v]) => v !== '')], cur || '', (v) => { if (v === '✎') { const n = prompt(label, cur || ''); if (n !== null) set(n); ctx.rerender?.(); } else set(v); });
    return row(label, sel);
  }
  switch (type) {
    case 'num': return row(label, num(cur, set, { step: 0.5 }));
    case 'bool': return row('', check(!!cur, set, label));
    case 'long': return row(label, textarea(cur ?? '', set, { rows: 2 }));
    case 'counter': case 'text': return row(label, text(cur ?? '', set));
    case 'place': {
      // un sitio: un objeto/personaje o un punto x y z
      const isPt = Array.isArray(cur);
      const wrap = el('div', { class: 'sv-place' },
        select([['obj', 'Un objeto'], ['pt', 'Un punto']], isPt ? 'pt' : 'obj', (v) => { obj[key] = v === 'pt' ? [0, 1, 0] : ''; ctx.change(label); ctx.rerender?.(); }),
        isPt ? vec3(cur, set, { step: 0.5 }) : select(keep(opts(ctx, 'thing'), cur), cur || '', set));
      return row(label, wrap);
    }
    case 'actions': return el('div', { class: 'sv-sub' }, el('div', { class: 'sv-sub-t' }, label), actionList(ctx, (obj[key] ??= [])));
    case 'conds': return el('div', { class: 'sv-sub' }, el('div', { class: 'sv-sub-t' }, label), condList(ctx, (obj[key] ??= [])));
    case 'options': {
      const L = (obj[key] ??= []);
      return el('div', { class: 'sv-sub' }, el('div', { class: 'sv-sub-t' }, label),
        ...L.map((op, i) => el('div', { class: 'sv-card sv-opt' },
          el('div', { class: 'sv-head' }, el('b', {}, `Respuesta ${i + 1}`), el('span', { class: 'spacer' }), button('🗑', () => { L.splice(i, 1); ctx.change('Respuesta'); ctx.rerender(); }, 'small')),
          row('Texto', text(op.text || '', (v) => { op.text = v; ctx.change('Respuesta'); })),
          el('div', { class: 'sv-sub-t' }, 'Si la elige'), actionList(ctx, (op.actions ??= [])))),
        button('+ Respuesta', () => { L.push({ text: 'Vale', actions: [] }); ctx.change('Respuesta'); ctx.rerender(); }, 'small'));
    }
    case 'lines': return linesEditor(ctx, obj, key, label);
    case 'randoms': {
      const L = (obj[key] ??= [[], []]);
      return el('div', { class: 'sv-sub' }, el('div', { class: 'sv-sub-t' }, label),
        ...L.map((lst, i) => el('div', { class: 'sv-card sv-opt' }, el('div', { class: 'sv-head' }, el('b', {}, `🎲 Opción ${i + 1}`), el('span', { class: 'spacer' }), button('🗑', () => { L.splice(i, 1); ctx.change('Azar'); ctx.rerender(); }, 'small')), actionList(ctx, lst))),
        button('+ Opción', () => { L.push([]); ctx.change('Azar'); ctx.rerender(); }, 'small'));
    }
    default: return row(label, text(String(cur ?? ''), set));
  }
}

// menú para añadir: botones agrupados por tema
export function adder(ctx, catalog, onPick, label = '+ Añadir acción') {
  const box = el('div', { class: 'sv-adder' });
  const openMenu = () => {
    if (box.querySelector('.sv-menu')) { box.querySelector('.sv-menu').remove(); return; }
    const cats = {};
    for (const [k, a] of Object.entries(catalog)) (cats[a.cat || 'Pasos'] ??= []).push([k, a]);
    const menu = el('div', { class: 'sv-menu' }, ...Object.entries(cats).map(([c, list]) => el('div', {}, el('div', { class: 'sv-menu-cat' }, c),
      el('div', { class: 'sv-menu-grid' }, ...list.map(([k, a]) => button(`${a.icon} ${a.name}`, () => { menu.remove(); onPick(k); }, 'small'))))));
    box.append(menu);
  };
  box.append(button(label, openMenu, 'small primary'));
  return box;
}

export function newOf(catalog, k, extra = {}) {
  const a = catalog[k], o = {};
  for (const [key, , , def] of a.f) if (def !== undefined && def !== '') o[key] = JSON.parse(JSON.stringify(def));
  return { ...o, ...extra };
}

// una ficha (acción, paso o condición) con su tipo, sus campos y botones de mover/borrar
function card(ctx, list, i, catalog, kindKey) {
  const a = list[i];
  const k = kindKey === 'cond' ? condKind(a) : a[kindKey];
  const D = catalog[k] || { icon: '❔', name: k, f: [] };
  // los diálogos antiguos tenían una sola frase en «text»: se pasa a una línea
  // (así se ven sus botones de voz y se pueden añadir más personajes)
  if (k === 'dialog') {
    a.lines ??= [];
    if (!a.lines.length && typeof a.text === 'string' && a.text) { a.lines.push({ text: a.text, speaker: a.speaker || '' }); a.text = ''; }
  }
  const head = el('div', { class: 'sv-head' },
    el('span', { class: 'sv-icon' }, D.icon),
    select(Object.entries(catalog).map(([kk, d]) => [kk, `${d.icon} ${d.name}`]), k, (v) => {
      list[i] = kindKey === 'cond' ? newOf(catalog, v) : newOf(catalog, v, { [kindKey]: v });
      ctx.change('Cambiar tipo'); ctx.rerender();
    }),
    el('span', { class: 'spacer' }),
    i > 0 ? button('↑', () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; ctx.change('Orden'); ctx.rerender(); }, 'small', 'Subir') : null,
    i < list.length - 1 ? button('↓', () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; ctx.change('Orden'); ctx.rerender(); }, 'small', 'Bajar') : null,
    button('🗑', () => { list.splice(i, 1); ctx.change('Borrar'); ctx.rerender(); }, 'small', 'Borrar'));
  // 🗣 los subtítulos y preguntas se pueden convertir a voz (los diálogos, línea a línea)
  const talk = ctx.app && (k === 'say' || k === 'choice') ? voiceButtons(ctx.app, a, { onChange: () => ctx.rerender?.() }) : null;
  return el('div', { class: 'sv-card sv-' + (kindKey === 'cond' ? 'cond' : kindKey === 'type' ? 'step' : 'act') }, head, ...D.f.map((f) => field(ctx, a, f)), talk);
}
export { card };

// ficha de un objetivo de misión
export function objectiveCard(ctx, objs, i) {
  const o = objs[i], D = OBJECTIVES[o.type] || OBJECTIVES.talk;
  return el('div', { class: 'sv-card sv-cond' },
    el('div', { class: 'sv-head' }, el('span', { class: 'sv-icon' }, D.icon),
      select(Object.entries(OBJECTIVES).map(([k, d]) => [k, `${d.icon} ${d.name}`]), o.type || 'talk', (v) => { o.type = v; o.target = ''; ctx.change('Objetivo'); ctx.rerender(); }),
      el('span', { class: 'spacer' }),
      button('🗑', () => { objs.splice(i, 1); ctx.change('Borrar objetivo'); ctx.rerender(); }, 'small')),
    field(ctx, o, ['target', D.name, D.t, '']),
    ['collect', 'item', 'kill', 'counter', 'craft'].includes(o.type) ? row('Cuántos', num(o.amount || 1, (v) => { o.amount = v; ctx.change('Cantidad'); }, { step: 1 })) : null,
    row('Texto en pantalla', text(o.text || '', (v) => { o.text = v; ctx.change('Texto'); })),
    row('', check(!!o.mark, (v) => { o.mark = v; ctx.change('Marca'); }, 'Rombo en pantalla sobre el objetivo')));
}

// ajustes de arriba de cada cosa (los nodos «cabeza»)
export function headForm(kind, it, ctx, part = 'head') {
  const f = visualForm(kind, it, ctx);
  const blocks = [...f.children];
  if (part === 'reward') return el('div', { class: 'sv-wrap' }, blocks.find((b) => /PREMIO/.test(b.firstChild.textContent)) || '');
  // solo los bloques sin listas largas
  return el('div', { class: 'sv-wrap' }, ...blocks.filter((b) => /Gatillo|CUANDO|Capítulo|Misión|Cinemática/.test(b.firstChild.textContent)));
}

export function actionList(ctx, list) {
  return el('div', { class: 'sv-list' }, ...list.map((_, i) => card(ctx, list, i, ACTIONS, 'do')),
    adder(ctx, ACTIONS, (k) => { list.push(newOf(ACTIONS, k, { do: k })); ctx.change('Añadir'); ctx.rerender(); }));
}
export function stepList(ctx, list) {
  return el('div', { class: 'sv-list' }, ...list.map((_, i) => card(ctx, list, i, STEPS, 'type')),
    adder(ctx, STEPS, (k) => { list.push(newOf(STEPS, k, { type: k })); ctx.change('Añadir'); ctx.rerender(); }, '+ Añadir paso'));
}
export function condList(ctx, list) {
  return el('div', { class: 'sv-list' }, ...list.map((_, i) => card(ctx, list, i, CONDS, 'cond')),
    adder(ctx, CONDS, (k) => { list.push(newOf(CONDS, k)); ctx.change('Añadir'); ctx.rerender(); }, '+ Añadir condición'),
    list.length ? hint('Tienen que cumplirse todas.') : null);
}

// ---------- 🧩 modo visual de cada cosa ----------
const block = (title, cls, ...kids) => el('div', { class: 'sv-block ' + cls }, el('div', { class: 'sv-block-t' }, title), ...kids);

export function visualForm(kind, it, ctx) {
  const W = el('div', { class: 'sv-wrap' });
  const name = row('Nombre', text(it.name || '', (v) => { it.name = v; ctx.change('Nombre'); ctx.renderLeft?.(); }));
  if (kind === 'triggers') {
    const ef = EVENT_FILTER[it.on];
    it.filter ??= {};
    W.append(
      block('Gatillo', 'sv-b-name', name, row('', check(it.once !== false, (v) => { it.once = v; ctx.change('Una vez'); }, 'Solo una vez'))),
      block('⚡ CUANDO…', 'sv-b-when',
        row('Pasa esto', select(Object.keys(STORY_EVENTS).map((k) => [k, eventLabel(k)]), it.on || 'start', (v) => { it.on = v; it.filter = {}; ctx.change('Evento'); ctx.rerender(); })),
        ef ? field(ctx, it.filter, [ef[0], ef[1] + ' (vacío = cualquiera)', ef[2], '']) : null,
        it.on === 'timer' ? row('Cada (s)', num(it.every || 10, (v) => { it.every = v; ctx.change('Tiempo'); })) : null),
      block('❓ SI… (opcional)', 'sv-b-if', condList(ctx, (it.conditions ??= []))),
      block('▶ ENTONCES…', 'sv-b-then', actionList(ctx, (it.actions ??= []))));
  } else if (kind === 'chapters') {
    W.append(
      block('📖 Capítulo', 'sv-b-name', name,
        row('Título en pantalla', text(it.title || '', (v) => { it.title = v; ctx.change('Título'); })),
        row('Debajo', text(it.subtitle || '', (v) => { it.subtitle = v; ctx.change('Subtítulo'); })),
        field(ctx, it, ['spawn', 'El jugador aparece en', 'place', ''])),
      block('▶ AL EMPEZAR…', 'sv-b-then', actionList(ctx, (it.onStart ??= []))));
  } else if (kind === 'quests') {
    const objs = (it.objectives ??= []);
    W.append(
      block('📜 Misión', 'sv-b-name', name,
        row('Qué hay que hacer', textarea(it.description || '', (v) => { it.description = v; ctx.change('Descripción'); }, { rows: 2 })),
        field(ctx, it, ['giver', 'Te la da', 'who', '']),
        row('', check(!!it.autoStart, (v) => { it.autoStart = v; ctx.change('Auto'); }, 'Empieza sola')),
        row('', check(it.sequential !== false, (v) => { it.sequential = v; ctx.change('Orden'); }, 'Objetivos de uno en uno'))),
      block('🎯 OBJETIVOS', 'sv-b-if',
        ...objs.map((o, i) => {
          const c = objectiveCard(ctx, objs, i);
          c.append(el('details', {}, el('summary', {}, 'Al cumplirlo…'), actionList(ctx, (o.onComplete ??= []))));
          return c;
        }),
        button('+ Añadir objetivo', () => { objs.push({ id: 'o' + (objs.length + 1), type: 'talk', target: '', text: '' }); ctx.change('Objetivo'); ctx.rerender(); }, 'small primary')),
      block('🎁 PREMIO', 'sv-b-name', ...rewardRows(ctx, (it.reward ??= {}))),
      block('▶ AL EMPEZAR…', 'sv-b-then', actionList(ctx, (it.onStart ??= []))),
      block('🏁 AL COMPLETARLA…', 'sv-b-then', actionList(ctx, (it.onComplete ??= []))));
  } else if (kind === 'cinematics') {
    W.append(
      block('🎬 Cinemática', 'sv-b-name', name,
        row('', check(it.skippable !== false, (v) => { it.skippable = v; ctx.change('Saltar'); }, 'Se puede saltar (Intro)')),
        row('', check(it.once !== false, (v) => { it.once = v; ctx.change('Una vez'); }, 'Solo una vez'))),
      block('🎞 PASOS (uno detrás de otro)', 'sv-b-if', stepList(ctx, (it.steps ??= []))),
      block('🏁 AL TERMINAR…', 'sv-b-then', actionList(ctx, (it.onEnd ??= []))));
  }
  return W;
}

function rewardRows(ctx, R) {
  R.counters ??= {}; R.items ??= [];
  const rows = [];
  for (const [k, v] of Object.entries(R.counters)) rows.push(el('div', { class: 'sv-inline' }, '➕', text(k, (nv) => { delete R.counters[k]; R.counters[nv] = v; ctx.change('Premio'); ctx.rerender(); }), num(v, (nv) => { R.counters[k] = nv; ctx.change('Premio'); }, { step: 1 }), button('🗑', () => { delete R.counters[k]; ctx.change('Premio'); ctx.rerender(); }, 'small')));
  R.items.forEach((x, i) => rows.push(el('div', { class: 'sv-inline' }, '🎁', select(keep(opts(ctx, 'item'), x.item), x.item || '', (v) => { x.item = v; ctx.change('Premio'); }), num(x.qty || 1, (v) => { x.qty = v; ctx.change('Premio'); }, { step: 1 }), button('🗑', () => { R.items.splice(i, 1); ctx.change('Premio'); ctx.rerender(); }, 'small'))));
  rows.push(el('div', { class: 'btn-row' }, button('+ Contador', () => { R.counters['Monedas' + (Object.keys(R.counters).length || '')] = 10; ctx.change('Premio'); ctx.rerender(); }, 'small'), button('+ Objeto', () => { R.items.push({ item: '', qty: 1 }); ctx.change('Premio'); ctx.rerender(); }, 'small')));
  return rows;
}

// ---------- resumen corto de una ficha (para los nodos) ----------
export function summary(kind, o) {
  if (!o) return '';
  const s = (v) => (v === undefined || v === null || v === '' || typeof v === 'boolean' ? '' : Array.isArray(v) ? `(${v.join(', ')})` : String(v));
  if (kind === 'cond') { const k = condKind(o), D = CONDS[k]; return `${D.icon} ${D.name} ${s(o[D.f[0][0]])}`; }
  const cat = kind === 'step' ? STEPS : ACTIONS, k = kind === 'step' ? o.type : o.do, D = cat[k];
  if (!D) return '❔ ' + k;
  const main = D.f.filter((f) => !['actions', 'conds', 'options', 'randoms', 'bool'].includes(f[2])).slice(0, 2).map((f) => s(o[f[0]])).filter(Boolean).join(' · ');
  return `${D.icon} ${D.name}${main ? ': ' + main : ''}`;
}
