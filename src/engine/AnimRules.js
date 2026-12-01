// Reglas de animación: sustituyen una animación por otra (o por varias, al azar) cuando
// se cumple una condición, y pueden aplicar efectos (p. ej. velocidad de movimiento).
// Se editan en 📦 Modelos → 🎬 Animaciones → «Reglas de animación».
import { uid } from './utils.js';

// condiciones disponibles (kind → etiqueta)
export const RULE_CONDS = [
  ['health', 'Vida (health)'],
  ['moving', 'En movimiento'],
  ['running', 'Corriendo'],
  ['crouching', 'Agachado'],
  ['onGround', 'En el suelo'],
  ['swimming', 'En el agua'],
  ['armed', 'Con arma en la mano'],
];

// condiciones numéricas (necesitan operador y valor)
export const NUM_CONDS = new Set(['health']);

export const COND_OPS = [
  ['<', 'menor que'], ['<=', 'menor o igual'], ['>', 'mayor que'], ['>=', 'mayor o igual'], ['==', 'igual a'], ['!=', 'distinto de'],
];

const OPS = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '==': (a, b) => a === b, '!=': (a, b) => a !== b };

// ¿se cumple la condición con este estado? state = { health, moving, running, onGround, swimming, armed }
export function condTrue(cond, state) {
  if (!cond || !cond.kind) return true;
  const v = state?.[cond.kind];
  if (NUM_CONDS.has(cond.kind)) {
    const op = OPS[cond.op] || OPS['<'];
    return op(Number(v) || 0, Number(cond.value) || 0);
  }
  return !!v;
}

export function newAnimRule(o = {}) {
  return { id: uid('rule'), slot: '', use: [], random: true, cond: { kind: 'health', op: '<', value: 50 }, speed: null, ...o };
}
