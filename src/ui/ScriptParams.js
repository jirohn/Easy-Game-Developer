// Variables públicas de los micro-códigos en el inspector (como en Unity): cada tipo con su control
import { el, row, num, text, textarea, check, color, vec3, slider, select, hint, searchSelect } from './ui.js';
import { getScriptParams } from '../engine/ScriptSystem.js';
import { BUILTIN_SOUNDS } from '../engine/AudioSystem.js';

const IMG = /^(png|jpe?g|webp|gif|svg)$/i;
const refOptions = (P, type, self) => {
  switch (type) {
    case 'entity': return (P.entities || []).filter((e) => e !== self).map((e) => [e.id, `${e.name} · ${e.type}`]);
    case 'item': return (P.items || []).map((i) => [i.id, i.name]);
    case 'sound': return [...(P.audio?.custom || []).map((c) => [c.name, '🎭 ' + c.name]), ...BUILTIN_SOUNDS.map((x) => [x.id, x.name]), ...(P.sounds || []).map((x) => [x.id, x.name])];
    case 'character': return (P.characters || []).map((c) => [c.id, c.name]);
    case 'model': return (P.models || []).map((m) => [m.id, m.name]);
    case 'image': return Object.entries(P.assets || {}).filter(([, a]) => IMG.test(a.ext || '')).map(([id, a]) => [id, a.name || id]);
    case 'script': return (P.scripts || []).map((s) => [s.id, s.name]);
    default: return [];
  }
};
const NONE = { entity: '— ningún objeto —', item: '— ningún objeto de equipo —', sound: '— ningún sonido —', character: '— ningún personaje —', model: '— ningún modelo —', image: '— ninguna imagen —', script: '— ningún micro-código —' };

// code: el micro-código · values: valores guardados en el objeto · set(key, valor) · self: la entidad (para no elegirse a sí misma)
export function scriptParamsUI(project, code, values, set, { self = null } = {}) {
  const out = [];
  const list = getScriptParams(code);
  for (const p of list) {
    if (p.type === 'header') { out.push(el('div', { class: 'section-title param-header' }, p.value)); continue; }
    const cur = values?.[p.key] ?? p.value;
    const s = (v) => set(p.key, v);
    let input;
    switch (p.type) {
      case 'number': input = num(cur, s, { step: p.step ?? 0.1, min: p.min, max: p.max }); break;
      case 'int': input = num(cur, (v) => s(Math.round(v)), { step: 1, min: p.min, max: p.max }); break;
      case 'range': input = slider(cur, (v, done) => { if (done) s(v); }, { min: p.min, max: p.max, step: p.step || 0.01 }); break;
      case 'bool': input = check(!!cur, s); break;
      case 'color': input = color(cur, (v, done) => { if (done) s(v); }); break;
      case 'vec3': input = vec3(Array.isArray(cur) ? cur : [0, 0, 0], s, { step: p.step ?? 0.1 }); break;
      case 'choice': {
        const opts = (p.options || []).map((o) => (Array.isArray(o) ? o : [o, String(o)]));
        input = select(opts.map(([v, l]) => [String(v), l]), String(cur), (v) => s((opts.find(([o]) => String(o) === v) || [v])[0]));
        break;
      }
      case 'textArea': input = textarea(String(cur ?? ''), s, { rows: p.rows || 3 }); break;
      case 'entity': case 'item': case 'sound': case 'character': case 'model': case 'image': case 'script':
        input = searchSelect([['', NONE[p.type]], ...refOptions(project, p.type, self)], cur || '', s); break;
      default: input = text(String(cur ?? ''), s);
    }
    const r = row(p.label || p.key, input);
    if (p.tip) r.title = p.tip;
    out.push(r);
  }
  if (!list.length) out.push(hint('Sin variables públicas.'));
  return out;
}
