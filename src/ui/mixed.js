// Controles de edición conjunta: muestran «-» cuando las entidades seleccionadas
// no comparten valor (como el inspector de Unity). Solo aplican si el usuario
// escribe/elige un valor, de modo que el guion nunca se guarda en el proyecto.
import { el, select } from './ui.js';

export const MIXED = '-';

export function commonValue(values, get) {
  if (!values.length) return MIXED;
  const first = get(values[0]);
  return values.every((v) => get(v) === first) ? first : MIXED;
}

export function mixedText(values, get, set, { placeholder = MIXED } = {}) {
  const v = commonValue(values, get);
  const i = el('input', { type: 'text', value: v === MIXED ? '' : v, placeholder });
  i.addEventListener('change', () => { if (i.value !== '') set(i.value); else i.value = MIXED; });
  return i;
}

export function mixedNum(values, get, set, { min, max, step = 0.1 } = {}) {
  const v = commonValue(values, get);
  // text (en vez de number) para que el guion de «valores distintos» sea visible
  const i = el('input', { type: 'text', inputmode: 'decimal', value: v === MIXED ? MIXED : v, placeholder: MIXED, title: min !== undefined || max !== undefined ? `Entre ${min ?? '-∞'} y ${max ?? '∞'}` : '' });
  i.addEventListener('focus', () => { if (i.value === MIXED) i.value = ''; });
  i.addEventListener('blur', () => { if (i.value.trim() === '') i.value = MIXED; });
  i.addEventListener('change', () => {
    let n = parseFloat(i.value);
    if (!isFinite(n)) { i.value = MIXED; return; }
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    set(n);
  });
  return i;
}

export function mixedSelect(options, values, get, set) {
  const v = commonValue(values, get);
  const entries = Array.isArray(options) ? options : Object.entries(options);
  return select([[MIXED, '-'], ...entries], v === MIXED ? MIXED : v, (nv) => { if (nv !== MIXED) set(nv); });
}

export function mixedCheck(values, get, set, label = '') {
  const v = commonValue(values, get);
  const i = el('input', { type: 'checkbox', checked: v === true });
  i.indeterminate = v === MIXED;
  i.addEventListener('change', () => set(i.checked));
  return label ? el('label', { class: 'check' }, i, label) : i;
}

export function mixedColor(values, get, set) {
  const v = commonValue(values, get);
  const txt = el('input', { type: 'text', value: v === MIXED ? MIXED : v, placeholder: '#rrggbb' });
  txt.addEventListener('change', () => {
    if (/^#[0-9a-f]{6}$/i.test(txt.value.trim())) set(txt.value.trim());
    else txt.value = v === MIXED ? MIXED : v;
  });
  const pick = el('input', { type: 'color', value: typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff', title: 'Elegir color para todos' });
  pick.addEventListener('input', () => { txt.value = pick.value; set(pick.value); });
  return el('div', { class: 'mixed-color' }, txt, pick);
}

export function mixedVec3(values, get, set, opts = {}) {
  return el('div', { class: 'vec3' }, [0, 1, 2].map((axis) => mixedNum(values, (e) => get(e)[axis], (v) => set(axis, v), opts)));
}
