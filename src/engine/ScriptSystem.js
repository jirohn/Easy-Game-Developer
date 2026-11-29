import * as THREE from 'three';
// Sistema de micro-códigos: pequeños scripts JS con eventos (hooks)
export const HOOKS = ['onStart', 'onUpdate', 'onInteract', 'onTouch', 'onEnter', 'onExit', 'onUse', 'onEquip', 'onUnequip', 'onDamage', 'onDeath', 'onMessage', 'onVehicleEnter', 'onVehicleExit', 'onStory', 'onTrigger', 'onWeather', 'onLightning'];

const cache = new Map();

// ---------- Variables públicas (como en Unity) ----------
// En el micro-código:  const params = { velocidad: rango(5, 0, 20), color: color('#ff8800'), objetivo: objeto(), … }
// Cada una se ve en el inspector de la Escena con su control (deslizador, color, vector, lista, objeto de la escena…).
const P = (type) => (value, ...rest) => ({ __egd: type, value, ...(rest[rest.length - 1] && typeof rest[rest.length - 1] === 'object' && !Array.isArray(rest[rest.length - 1]) ? rest.pop() : {}), args: rest });
export const PARAM_HELPERS = {
  range: (value, min = 0, max = 10, step, o = {}) => ({ __egd: 'range', value, min, max, step: typeof step === 'number' ? step : (max - min) / 100, ...(typeof step === 'object' ? step : o) }),
  int: (value = 0, o = {}) => ({ __egd: 'int', value: Math.round(value), ...o }),
  color: (value = '#ffffff', o = {}) => ({ __egd: 'color', value, ...o }),
  vec3: (x = 0, y = 0, z = 0, o = {}) => ({ __egd: 'vec3', value: [x, y, z], ...o }),
  choice: (value, options = [], o = {}) => ({ __egd: 'choice', value, options, ...o }),
  entity: (o = {}) => ({ __egd: 'entity', value: '', ...o }),
  item: (o = {}) => ({ __egd: 'item', value: '', ...o }),
  sound: (o = {}) => ({ __egd: 'sound', value: '', ...o }),
  character: (o = {}) => ({ __egd: 'character', value: '', ...o }),
  model: (o = {}) => ({ __egd: 'model', value: '', ...o }),
  image: (o = {}) => ({ __egd: 'image', value: '', ...o }),
  script: (o = {}) => ({ __egd: 'script', value: '', ...o }),
  textArea: (value = '', o = {}) => ({ __egd: 'textArea', value, ...o }),
  header: (value = '') => ({ __egd: 'header', value }),
};
// alias en español
Object.assign(PARAM_HELPERS, {
  rango: PARAM_HELPERS.range, entero: PARAM_HELPERS.int, opciones: PARAM_HELPERS.choice, objeto: PARAM_HELPERS.entity,
  equipo: PARAM_HELPERS.item, sonido: PARAM_HELPERS.sound, personaje: PARAM_HELPERS.character, modelo: PARAM_HELPERS.model,
  imagen: PARAM_HELPERS.image, microcodigo: PARAM_HELPERS.script, textoLargo: PARAM_HELPERS.textArea, titulo: PARAM_HELPERS.header,
});
void P;
const HELPER_NAMES = Object.keys(PARAM_HELPERS);

export function compile(code) {
  if (cache.has(code)) return cache.get(code);
  // el código del usuario va en una función interior: puede usar los mismos nombres para sus variables sin chocar
  const body = `"use strict";\nconst { ${HELPER_NAMES.join(', ')} } = __P;\nreturn (function () {\n${code}\n;return { params: (typeof params !== 'undefined') ? params : {}, ${HOOKS.map((h) => `${h}: (typeof ${h} === 'function') ? ${h} : null`).join(', ')} };\n})();`;
  const f = new Function('api', '__P', body);
  const factory = (api) => f(api, PARAM_HELPERS);
  cache.set(code, factory);
  return factory;
}

// Lista ordenada de variables públicas: [{ key, type, value, …opciones }]
export function getScriptParams(code) {
  let raw = {};
  try { raw = compile(code)(stub).params || {}; } catch { return []; }
  return Object.entries(raw).map(([key, v]) => {
    if (v && typeof v === 'object' && v.__egd) return { key, type: v.__egd, ...v };
    if (typeof v === 'number') return { key, type: Number.isInteger(v) ? 'number' : 'number', value: v };
    if (typeof v === 'boolean') return { key, type: 'bool', value: v };
    if (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number')) return { key, type: 'vec3', value: v };
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) return { key, type: 'color', value: v };
    return { key, type: 'string', value: v == null ? '' : String(v) };
  });
}

// Valor que recibe el micro-código en self.params (objetos de la escena → el objeto, vectores → Vector3…)
function resolveParams(raw, overrides, api) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const o = overrides?.[k];
    if (v && typeof v === 'object' && v.__egd) {
      const val = o ?? v.value;
      switch (v.__egd) {
        case 'header': break;
        case 'vec3': { const a = Array.isArray(val) ? val : [0, 0, 0]; out[k] = new THREE.Vector3(+a[0] || 0, +a[1] || 0, +a[2] || 0); break; }
        case 'int': out[k] = Math.round(+val || 0); break;
        case 'range': out[k] = +val; break;
        case 'entity':
          // se busca al usarlo (el objeto puede crearse después)
          Object.defineProperty(out, k, { enumerable: true, configurable: true, get: () => (val ? api.findById?.(val) ?? null : null) });
          break;
        case 'item': out[k] = val ? (api.getItem?.(val) ?? val) : null; break;
        default: out[k] = val === '' && ['sound', 'character', 'model', 'image', 'script'].includes(v.__egd) ? null : val;
      }
    } else out[k] = o ?? v;
  }
  for (const [k, o] of Object.entries(overrides || {})) if (!(k in out) && !(raw && k in raw)) out[k] = o;
  return out;
}

const stub = new Proxy(function () {}, { get: () => stub, apply: () => stub });

// Comprueba un micro-código sin ejecutarlo en el juego
export function checkScript(code) {
  try {
    const inst = compile(code)(stub);
    return { ok: true, params: inst.params || {}, hooks: HOOKS.filter((h) => inst[h]) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export function getScriptDefaults(code) {
  // valores sencillos (para la IA y para lo que ya existía)
  return Object.fromEntries(getScriptParams(code).filter((p) => p.type !== 'header').map((p) => [p.key, p.value]));
}

// Una instancia de micro-código ligada a una entidad (cada instancia tiene su propio estado)
export class ScriptInstance {
  constructor(def, handle, api, overrides = {}, logger = console) {
    this.def = def;
    this.handle = handle;
    this.logger = logger;
    this.dead = false;
    try {
      this.hooks = compile(def.code)(api);
      this.params = resolveParams(this.hooks.params || {}, overrides, api);
    } catch (e) {
      this.dead = true;
      this.hooks = {};
      this.params = { ...overrides };
      logger.error(`[${def.name}] Error de compilación: ${e.message}`);
    }
  }

  has(hook) { return !this.dead && typeof this.hooks[hook] === 'function'; }

  call(hook, ...args) {
    if (!this.has(hook)) return undefined;
    try {
      this.handle.params = this.params;
      return this.hooks[hook](...args);
    } catch (e) {
      this.dead = true;
      this.logger.error(`[${this.def.name}] Error en ${hook} (${this.handle.name}): ${e.message} — micro-código desactivado`);
      return undefined;
    }
  }
}
