// Clima combinable: lluvia, nublado, soleado, viento, rachas, rayos, niebla.
// Todas las capas son números 0..1 (viento 0..1 = brisa..huracán) y se pueden sumar
// unas a otras: el estado final es la mezcla de capas, no un modo único.
// Se controla desde micro-códigos (api.weather) y desde gatillos de la historia.
import * as THREE from 'three';
import { windVector } from './DynZones.js';
import { GRASS_UNIFORMS } from './GrassSystem.js';
import { getGraphics } from './Graphics.js';
import { wetDropSize } from './Wetness.js';
import { loadAssetTexture, dropMaterialId } from './WaterSystem.js';

const V = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const DEG = Math.PI / 180;

// Charcos: la configuración vive en CADA tipo de lluvia/nieve (world.rainTypes /
// world.snowTypes), nunca en la capa global del clima. Así cada tipo puede tener
// su tinte, onda, secado, expansión y viscosidad propios, aunque lluevan a la vez.
export const PUDDLE_DEFAULTS = {
  wave: 0.35, waveSpeed: 0.85, tint: '#b7dbe8',
  dry: 1.5, spread: 0.5, viscosity: 0.8,
};
export const PUDDLE_FIELDS = Object.keys(PUDDLE_DEFAULTS);
// Compatibilidad con proyectos antiguos que guardaban estos valores en Clima.
const LEGACY_PUDDLE_KEYS = {
  puddlewave: 'wave', puddlewavespeed: 'waveSpeed', puddletint: 'tint',
  puddledry: 'dry', puddlespread: 'spread', puddleviscosity: 'viscosity',
  wave: 'wave', wavespeed: 'waveSpeed', tint: 'tint',
  dry: 'dry', spread: 'spread', viscosity: 'viscosity',
};

export function migratePuddle(raw = {}, legacy = null) {
  const base = { ...PUDDLE_DEFAULTS, ...(legacy || {}) };
  const p = raw && typeof raw === 'object' ? raw : {};
  const out = { ...base };
  for (const key of PUDDLE_FIELDS) {
    if (key === 'tint') continue;
    const v = p[key] ?? p[LEGACY_PUDDLE_KEYS[key]] ?? base[key];
    const n = Number(v);
    if (Number.isFinite(n)) out[key] = n;
  }
  const tint = p.tint ?? p.puddleTint ?? p.tintcharco ?? base.tint;
  if (typeof tint === 'string' && tint.trim()) out.tint = tint.trim();
  out.wave = Math.max(0, Math.min(2, out.wave));
  out.waveSpeed = Math.max(0.05, Math.min(3, out.waveSpeed));
  out.dry = Math.max(0, Math.min(3, out.dry));
  out.spread = Math.max(0, Math.min(3, out.spread));
  out.viscosity = Math.max(0, Math.min(2, out.viscosity));
  return out;
}

function legacyPuddle(weather) {
  if (!weather || typeof weather !== 'object') return null;
  const out = {};
  for (const [oldKey, key] of Object.entries(LEGACY_PUDDLE_KEYS)) {
    if (!oldKey.startsWith('puddle')) continue;
    const v = weather[oldKey];
    if (v === undefined) continue;
    out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

// Nieve: misma capa combinable que la lluvia. En Clima solo viven la intensidad
// global (`snow`) y el tipo elegido (`snowType`); TODO lo demás (cantidad de
// copos, tamaño, caída, color, manto y charco al derretirse) pertenece al tipo,
// igual que pasa con las gotas de lluvia.
export const SNOW_DEFAULTS = { snow: 0, snowType: 'copo' };
export const SNOW_FIELDS = Object.keys(SNOW_DEFAULTS).filter((k) => k !== 'snowType');
export const WEATHER_FIELDS = ['rain', 'clouds', 'sun', 'wind', 'windDir', 'gusts', 'lightning', 'haze', 'puddles', ...SNOW_FIELDS];
// Campos que antes vivían en Clima. Siguen aceptándose en api.weather.set(...)
// por compatibilidad, pero se aplican al tipo de nieve activo y ya no se guardan.
export const SNOW_LEGACY_FIELDS = ['snowFallSpeed', 'snowSize', 'snowDrops', 'snowBuild', 'snowSpread', 'snowMelt'];
const FIELD_MAX = { sun: 2, gusts: 2, snow: 1 };

export function defaultWeather() {
  // puddles: cuánto se acumula el agua en el suelo (0 = no se forman charcos).
  // El tinte/onda/secado/expansión/viscosidad NO están aquí: pertenecen a cada
  // tipo de lluvia/nieve (rainTypes[].puddle / snowTypes[].puddle).
  // snow: intensidad de nevada; el resto de opciones están en cada snowTypes[].
  // rainType / snowType: estilos seleccionados (ver RAIN_TYPES y SNOW_TYPES)
  return { rain: 0, clouds: 0, sun: 1, wind: 0, windDir: 45, gusts: 0.5, lightning: 0, haze: 0, puddles: 1, rainType: 'agua', ...SNOW_DEFAULTS };
}

// Tipos de lluvia que se pueden crear y seleccionar en 🌦️ Clima. Cada tipo
// controla cantidad de gotas, tamaño, color, material y textura. Se pueden
// añadir tipos propios al proyecto (world.rainTypes) y cambiar en caliente.
// Presets de material para las gotas: mismo vocabulario que el editor de modelos
// (color, textura, normal, brillo, dureza/metal, emisión y opacidad).
export const RAIN_MATERIAL_PRESETS = {
  agua: { name: 'Agua (cristal)', color: '#bfe6f5', roughness: 0.18, metalness: 0.05, emissive: '#000000', emissiveIntensity: 0, normalScale: 0.6, opacity: 0.95 },
  radioactiva: { name: 'Radioactiva', color: '#a6ff4d', roughness: 0.3, metalness: 0.1, emissive: '#6cff2a', emissiveIntensity: 1.2, normalScale: 0.8, opacity: 0.96 },
  lava: { name: 'Lava', color: '#ff8b3d', roughness: 0.62, metalness: 0.15, emissive: '#ff5a12', emissiveIntensity: 1.6, normalScale: 1.1, opacity: 0.98 },
  plasma: { name: 'Plasma', color: '#d59bff', roughness: 0.24, metalness: 0.35, emissive: '#9b4cff', emissiveIntensity: 1.4, normalScale: 0.7, opacity: 0.9 },
};

export const RAIN_TYPES = [
  { ...RAIN_MATERIAL_PRESETS.agua, id: 'agua', name: 'Lluvia', drops: 1, size: 1, dropSize: 0, stretched: true, stretch: 3, fallSpeed: 13, material: 'agua', texture: null, normalMap: null, emissiveMap: null,
    puddle: { wave: 0.35, waveSpeed: 0.85, tint: '#b7dbe8', dry: 1.5, spread: 0.5, viscosity: 0.8 } },
  { ...RAIN_MATERIAL_PRESETS.radioactiva, id: 'radioactiva', name: 'Lluvia radioactiva', drops: 1.15, size: 1.2, dropSize: 0, stretched: true, stretch: 3.2, fallSpeed: 12, material: 'radioactiva', texture: null, normalMap: null, emissiveMap: null,
    puddle: { wave: 0.9, waveSpeed: 1.6, tint: '#a8ff5b', dry: 0.7, spread: 1.4, viscosity: 0.4 } },
  { ...RAIN_MATERIAL_PRESETS.lava, id: 'lava', name: 'Lluvia de lava', drops: 0.8, size: 1.35, dropSize: 0, stretched: true, stretch: 2.4, fallSpeed: 9, material: 'lava', texture: null, normalMap: null, emissiveMap: null,
    puddle: { wave: 0.15, waveSpeed: 0.3, tint: '#ff7a35', dry: 0.25, spread: 0.8, viscosity: 1.9 } },
  { ...RAIN_MATERIAL_PRESETS.plasma, id: 'plasma', name: 'Lluvia de plasma', drops: 1.1, size: 1.1, dropSize: 0, stretched: true, stretch: 2.8, fallSpeed: 11, material: 'plasma', texture: null, normalMap: null, emissiveMap: null,
    puddle: { wave: 1.2, waveSpeed: 2.1, tint: '#d49bff', dry: 2.2, spread: 1.1, viscosity: 0.25 } },
];

// Copos realistas: tamaño en metros y velocidad terminal (m/s). Cada tipo lleva
// TODA su configuración (incluida la nieve que deja al caer); en Clima solo se
// elige el tipo y la intensidad de la nevada. Se crean más en «❄️ Tipos de nieve».
export const SNOW_TYPES = [
  { id: 'copo', name: 'Copo clásico', drops: 1, flakeSize: 0.014, fallSpeed: 1.2, color: '#f7fbff', opacity: 0.92, texture: null,
    build: 1, spread: 1, melt: 1, height: 0.16,
    puddle: { wave: 0.25, waveSpeed: 0.6, tint: '#cfe6f2', dry: 1.2, spread: 0.6, viscosity: 1 } },
  { id: 'fina', name: 'Nieve fina', drops: 1.6, flakeSize: 0.007, fallSpeed: 0.8, color: '#eaf4ff', opacity: 0.85, texture: null,
    build: 0.6, spread: 1.4, melt: 1.5, height: 0.09,
    puddle: { wave: 0.4, waveSpeed: 0.9, tint: '#dcefff', dry: 2, spread: 1.2, viscosity: 0.5 } },
  { id: 'grande', name: 'Copo grande', drops: 0.7, flakeSize: 0.026, fallSpeed: 1.6, color: '#ffffff', opacity: 0.95, texture: null,
    build: 1.4, spread: 0.7, melt: 0.7, height: 0.24,
    puddle: { wave: 0.2, waveSpeed: 0.5, tint: '#e8f4ff', dry: 0.8, spread: 0.4, viscosity: 1.5 } },
];
export const SNOW_TYPE_DEFAULTS = SNOW_TYPES[0];
export const SNOW_TYPE_FIELDS = ['drops', 'flakeSize', 'fallSpeed', 'color', 'opacity', 'texture', 'build', 'spread', 'melt', 'height'];
const SNOW_TYPE_ALIASES = {
  velocidadnieve: 'fallSpeed', snowfallspeed: 'fallSpeed', caida: 'fallSpeed',
  tamañocopo: 'flakeSize', tamaniocopo: 'flakeSize', snowsize: 'flakeSize',
  cantidadcopos: 'drops', snowdrops: 'drops',
  acumulacion: 'build', snowbuild: 'build',
  expansionnieve: 'spread', snowspread: 'spread',
  deshielo: 'melt', snowmelt: 'melt',
  alturanieve: 'height', snowheight: 'height',
};

// Los antiguos ajustes globales se trasladan al tipo que estuviera seleccionado
// (o al primero si no había selección), para que el proyecto no pierda su look.
function legacySnowStyle(legacy, id) {
  if (!legacy || typeof legacy !== 'object') return null;
  const key = String(legacy.snowType ?? legacy.tipoNieve ?? '').toLowerCase();
  const chosen = !key || String(id).toLowerCase() === key || String(SNOW_TYPES.find((t) => t.id === id)?.name || '').toLowerCase() === key;
  if (!chosen) return null;
  const out = {};
  for (const [k, v] of Object.entries(legacy)) {
    const lower = String(k).toLowerCase();
    const field = SNOW_TYPE_ALIASES[lower] || (SNOW_TYPE_FIELDS.includes(k) ? k : null);
    if (field && v !== undefined && v !== null) out[field] = v;
  }
  return Object.keys(out).length ? out : null;
}

function migrateSnowType(raw, legacy = null, presets = false, index = 0) {
  const def = SNOW_TYPES.find((b) => b.id === raw.id) || SNOW_TYPES[0];
  const style = legacySnowStyle(legacy, raw.id ?? def.id);
  const t = { ...def, ...raw };
  if (style) for (const [k, v] of Object.entries(style)) {
    if (presets || raw[k] === undefined) t[k] = v;
  }
  if (!t.id) t.id = 'copo' + (index + 1);
  t.name ||= t.id;
  t.drops = Math.max(0, num(t.drops, 1));
  t.flakeSize = clamp(num(t.flakeSize, 0.014), 0.002, 0.12);
  t.fallSpeed = clamp(num(t.fallSpeed, 1.2), 0.05, 12);
  t.color ||= '#f7fbff';
  t.opacity = clamp(num(t.opacity, 0.92), 0, 1);
  t.texture ||= null;
  t.build = clamp(num(t.build, 1), 0, 5);
  t.spread = clamp(num(t.spread, 1), 0, 5);
  t.melt = clamp(num(t.melt, 1), 0, 5);
  t.height = clamp(num(t.height, 0.16), 0.02, 0.4);
  t.puddle = migratePuddle(raw.puddle, legacyPuddle(legacy));
  return t;
}

export function defaultSnowTypes(legacy = null) { return SNOW_TYPES.map((t) => migrateSnowType(t, legacy, true)); }
export function migrateSnowTypes(list, legacy = null) {
  if (!Array.isArray(list)) return defaultSnowTypes(legacy);
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    out.push(migrateSnowType(raw, legacy, false, out.length));
  }
  return out.length ? out : defaultSnowTypes(legacy);
}

// api.weather.set({ snowSize: ... }) y el agente IA siguen pudiendo ajustar el
// tipo activo con los nombres de siempre; se convierten a campos del tipo.
export function snowTypePatchFrom(patch = {}) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    const lower = String(k).toLowerCase();
    const field = SNOW_TYPE_ALIASES[lower] || (SNOW_TYPE_FIELDS.includes(k) ? k : null);
    if (field && v !== undefined && field !== 'puddle') out[field] = v;
  }
  return out;
}

export function defaultRainTypes(legacy = null) { return RAIN_TYPES.map((t) => ({ ...t, puddle: migratePuddle(t.puddle, legacy) })); }
export function migrateRainTypes(list, legacy = null) {
  const base = defaultRainTypes(legacy);
  if (!Array.isArray(list)) return base;
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const matching = base.find((b) => b.id === raw.id);
    const preset = RAIN_MATERIAL_PRESETS[raw.material || matching?.material || 'agua'] || RAIN_MATERIAL_PRESETS.agua;
    const t = { ...preset, ...matching, ...raw };
    if (!t.id) t.id = 'tipo' + (out.length + 1);
    t.name ||= t.id;
    // Cantidad libre: el usuario pone el valor que quiera, sin techo.
    t.drops = Math.max(0, Number(t.drops ?? 1));
    if (!Number.isFinite(t.drops)) t.drops = 1;
    t.size = clamp(Number(t.size ?? 1) || 1, 0.2, 4);
    t.dropSize = Math.max(0, Number(t.dropSize ?? 0));
    if (!Number.isFinite(t.dropSize)) t.dropSize = 0;
    t.stretched = t.stretched !== false;
    t.stretch = clamp(Number(t.stretch ?? 3) || 3, 0, 20);
    t.fallSpeed = clamp(Number(t.fallSpeed ?? 13) || 13, 0.1, 60);
    t.color ||= '#bfe6f5';
    t.material = t.material || 'agua';
    t.roughness = clamp(Number(t.roughness ?? preset.roughness) || 0, 0, 1);
    t.metalness = clamp(Number(t.metalness ?? preset.metalness) || 0, 0, 1);
    t.emissiveIntensity = clamp(Number(t.emissiveIntensity ?? preset.emissiveIntensity) || 0, 0, 10);
    t.normalScale = clamp(Number(t.normalScale ?? preset.normalScale) || 0, 0, 3);
    t.opacity = clamp(Number(t.opacity ?? preset.opacity) || 0, 0, 1);
    t.texture ||= null; t.normalMap ||= null; t.emissiveMap ||= null;
    t.emissive ||= '#000000';
    t.puddle = migratePuddle(raw.puddle, legacy);
    out.push(t);
  }
  return out.length ? out : base;
}

export function migrateWeather(w) {
  const out = { ...defaultWeather(), ...(w && typeof w === 'object' ? w : {}) };
  // Los antiguos campos de estilo ya no son una segunda configuración: se
  // migraron al tipo activo (ver migrateSnowTypes) y aquí solo estorban.
  for (const k of SNOW_LEGACY_FIELDS) delete out[k];
  return out;
}

// Presets listos para el inspector y para api.weather.preset(...)
export const WEATHER_PRESETS = {
  despejado: { rain: 0, clouds: 0, sun: 1, wind: 0, gusts: 0.5, lightning: 0, haze: 0, puddles: 0 },
  soleado: { rain: 0, clouds: 0, sun: 1.6, wind: 0.1, gusts: 0.3, lightning: 0, haze: 0, puddles: 0 },
  nublado: { rain: 0, clouds: 0.85, sun: 0.6, wind: 0.15, gusts: 0.4, lightning: 0, haze: 0.15, puddles: 0 },
  lluvia: { rain: 0.75, clouds: 0.85, sun: 0.45, wind: 0.25, gusts: 0.5, lightning: 0, haze: 0.35, puddles: 1 },
  tormenta: { rain: 1, clouds: 1, sun: 0.25, wind: 0.75, gusts: 0.9, lightning: 0.8, haze: 0.6, puddles: 1 },
  huracan: { rain: 1, clouds: 1, sun: 0.15, wind: 1, gusts: 1, lightning: 0.6, haze: 0.8, puddles: 1 },
  niebla: { rain: 0, clouds: 0.5, sun: 0.6, wind: 0.05, gusts: 0.2, lightning: 0, haze: 1, puddles: 0 },
  nevada: { rain: 0, snow: 0.8, clouds: 0.9, sun: 0.5, wind: 0.2, gusts: 0.35, lightning: 0, haze: 0.35, puddles: 0 },
  ventisca: { rain: 0, snow: 1, clouds: 1, sun: 0.3, wind: 0.9, gusts: 1, lightning: 0, haze: 0.7, puddles: 0 },
};

const ALIASES = {
  lluvia: 'rain', rain: 'rain', lluvias: 'rain',
  nieve: 'snow', snow: 'snow', nevada: 'snow', copos: 'snow',
  velocidadnieve: 'snowFallSpeed', snowfallspeed: 'snowFallSpeed', caida: 'snowFallSpeed',
  tamañocopo: 'snowSize', tamaniocopo: 'snowSize', snowsize: 'snowSize',
  cantidadcopos: 'snowDrops', snowdrops: 'snowDrops',
  acumulacion: 'snowBuild', snowbuild: 'snowBuild',
  expansionnieve: 'snowSpread', snowspread: 'snowSpread',
  deshielo: 'snowMelt', snowmelt: 'snowMelt',
  nublado: 'clouds', cloudy: 'clouds', nubes: 'clouds', clouds: 'clouds',
  soleado: 'sun', sunny: 'sun', sol: 'sun', sun: 'sun',
  viento: 'wind', wind: 'wind', vientos: 'wind',
  direccion: 'windDir', dirección: 'windDir', dir: 'windDir', winddir: 'windDir',
  rachas: 'gusts', gusts: 'gusts', racha: 'gusts',
  rayos: 'lightning', lightning: 'lightning', rayo: 'lightning',
  niebla: 'haze', bruma: 'haze', haze: 'haze', fog: 'haze',
  charcos: 'puddles', charco: 'puddles', puddles: 'puddles', agua: 'puddles',
  onda: 'puddleWave', reacciononda: 'puddleWave', wave: 'puddleWave', puddlewave: 'puddleWave',
  velocidadonda: 'puddleWaveSpeed', wavespeed: 'puddleWaveSpeed', puddlewavespeed: 'puddleWaveSpeed',
  tinte: 'puddleTint', tintcharco: 'puddleTint', tint: 'puddleTint', puddletint: 'puddleTint',
  secado: 'puddleDry', dry: 'puddleDry', puddledry: 'puddleDry',
  expansion: 'puddleSpread', expansioncharco: 'puddleSpread', spread: 'puddleSpread', puddlespread: 'puddleSpread',
  viscosidad: 'puddleViscosity', viscosity: 'puddleViscosity', puddleviscosity: 'puddleViscosity',
};

const PRESET_ALIASES = {
  despejado: 'despejado', clear: 'despejado', soleado: 'soleado', sunny: 'soleado',
  nublado: 'nublado', cloudy: 'nublado', lluvia: 'lluvia', rain: 'lluvia',
  tormenta: 'tormenta', storm: 'tormenta', huracan: 'huracan', huracán: 'huracan', hurricane: 'huracan',
  niebla: 'niebla', fog: 'niebla',
  nevada: 'nevada', snow: 'nevada', nieve: 'nevada', ventisca: 'ventisca', blizzard: 'ventisca',
};

const FLASH_CSS = `
.egd-weather-flash{position:absolute;inset:0;background:#e8f2ff;opacity:0;pointer-events:none;z-index:5;mix-blend-mode:screen}
`;

export class WeatherSystem {
  constructor(game) {
    this.game = game;
    this.state = migrateWeather(game.project?.world?.weather);
    this.from = { ...this.state };
    this.target = { ...this.state };
    this.duration = 0;
    this.elapsed = 0;
    this.flash = 0;
    this._flashAge = -1;
    this._strikeIn = this._nextStrike();
    this._rainAcc = 0;
    this._snowAcc = 0;
    this._waterAcc = 0;
    this._t = 0;
    this._wind = new V();
    this._extra = new V();
    this._rainPending = null;
    this._rainHandle = null;
    this._dom = null;
    this._dirty = true;
    this._styleCache = { rainKey: '', rain: null, snowKey: '', snow: null };
    this._initDom();
    this._apply();
  }

  // ---------- Estado ----------
  snapshot() { return { ...this.state }; }

  rainTypes() { return this.game.project?.world?.rainTypes || defaultRainTypes(); }

  rainType(id) {
    const key = String(id ?? '').toLowerCase();
    const list = this.rainTypes();
    const all = [...list, ...RAIN_TYPES];
    const def = all.find((t) => String(t.id).toLowerCase() === key || String(t.name).toLowerCase() === key) || list[0];
    return def?.id || 'agua';
  }

  // Texturas del material de la lluvia: color, relieve y emisión. Se cargan una vez
  // por tipo y no vuelven a pedirse en cada fotograma.
  _styleTex(field, id) {
    this._texState ||= {};
    const key = id || '';
    if (this._texState[field] === key) return this._texState[field + 'Tex'] || null;
    this._texState[field] = key;
    this._texState[field + 'Tex'] = null;
    if (id) loadAssetTexture(this.game.project?.world, id, { repeat: false })
      .then((tex) => { if (this._texState[field] === key) { this._texState[field + 'Tex'] = tex; this._apply(); } })
      .catch(() => {});
    return null;
  }

  _rainStyle() {
    const list = this.rainTypes();
    const type = [...list, ...RAIN_TYPES].find((t) => t.id === this.state.rainType) || list[0] || RAIN_TYPES[0];
    const preset = RAIN_MATERIAL_PRESETS[type.material] || RAIN_MATERIAL_PRESETS.agua;
    const tMap = this._styleTex('map', type.texture);
    const tNorm = this._styleTex('normal', type.normalMap);
    const tEmit = this._styleTex('emissive', type.emissiveMap);
    const p = type.puddle;
    const cKey = `${type.id}|${type.drops}|${type.size}|${type.dropSize}|${type.stretched}|${type.stretch}|${type.fallSpeed}|${type.color}|${type.emissive}|${type.emissiveIntensity}|${type.roughness}|${type.metalness}|${type.normalScale}|${type.opacity}|${type.material}|${tMap?.uuid || ''}|${tNorm?.uuid || ''}|${tEmit?.uuid || ''}|${p?.wave}|${p?.waveSpeed}|${p?.tint}|${p?.dry}|${p?.spread}|${p?.viscosity}`;
    if (this._styleCache.rainKey === cKey && this._styleCache.rain) return this._styleCache.rain;
    this._styleCache.rainKey = cKey;
    return (this._styleCache.rain = {
      id: type.id, drops: Math.max(0, Number(type.drops) || 0),
      size: clamp(Number(type.size) || 1, 0.2, 4),
      dropSize: Math.max(0, Number(type.dropSize) || 0),
      stretched: type.stretched !== false,
      stretch: clamp(Number(type.stretch) || 3, 0, 20),
      fallSpeed: clamp(Number(type.fallSpeed ?? 13) || 13, 0.1, 60),
      color: new THREE.Color(type.color || preset.color),
      emissive: new THREE.Color(type.emissive || preset.emissive),
      emissiveIntensity: clamp(Number(type.emissiveIntensity ?? preset.emissiveIntensity) || 0, 0, 10),
      roughness: clamp(Number(type.roughness ?? preset.roughness) || 0, 0, 1),
      metalness: clamp(Number(type.metalness ?? preset.metalness) || 0, 0, 1),
      normalScale: clamp(Number(type.normalScale ?? preset.normalScale) || 0, 0, 3),
      opacity: clamp(Number(type.opacity ?? preset.opacity) || 0, 0, 1),
      material: dropMaterialId(type.material),
      texture: tMap,
      normalTexture: tNorm,
      emissiveTexture: tEmit,
      // Cada tipo lleva su propio charco: viaja con cada gota hasta el suelo.
      puddle: migratePuddle(type.puddle, legacyPuddle(this.game.project?.world?.weather)),
    });
  }

  snowTypes() { return this.game.project?.world?.snowTypes || defaultSnowTypes(); }

  snowType(id) {
    const key = String(id ?? '').toLowerCase();
    const all = [...this.snowTypes(), ...SNOW_TYPES];
    const def = all.find((t) => String(t.id).toLowerCase() === key || String(t.name).toLowerCase() === key) || this.snowTypes()[0];
    return def?.id || 'copo';
  }

  _snowStyle() {
    const list = this.snowTypes();
    const type = [...list, ...SNOW_TYPES].find((t) => t.id === this.state.snowType || t.name === this.state.snowType) || list[0] || SNOW_TYPES[0];
    const tSnow = this._styleTex('snow', type.texture);
    const p = type.puddle;
    const cKey = `${type.id}|${type.drops}|${type.flakeSize}|${type.fallSpeed}|${type.color}|${type.opacity}|${type.build}|${type.spread}|${type.melt}|${type.height}|${tSnow?.uuid || ''}|${p?.wave}|${p?.waveSpeed}|${p?.tint}|${p?.dry}|${p?.spread}|${p?.viscosity}`;
    if (this._styleCache.snowKey === cKey && this._styleCache.snow) return this._styleCache.snow;
    this._styleCache.snowKey = cKey;
    return (this._styleCache.snow = {
      id: type.id,
      drops: Math.max(0, num(type.drops, 1)),
      size: clamp(num(type.flakeSize, 0.014), 0.002, 0.12),
      fallSpeed: clamp(num(type.fallSpeed, 1.2), 0.05, 12),
      color: new THREE.Color(type.color || '#f7fbff'),
      opacity: clamp(num(type.opacity, 0.92), 0, 1),
      material: 0,
      texture: tSnow,
      build: clamp(num(type.build, 1), 0, 5),
      spread: clamp(num(type.spread, 1), 0, 5),
      melt: clamp(num(type.melt, 1), 0, 5),
      height: clamp(num(type.height, 0.16), 0.02, 0.4),
      // El charco que deja este tipo al derretirse (solo cuando deja de nevar).
      puddle: migratePuddle(type.puddle, legacyPuddle(this.game.project?.world?.weather)),
    });
  }

  level(name) {
    const lower = String(name ?? '').toLowerCase();
    const key = ALIASES[lower] || name;
    if (this.state[key] !== undefined) return this.state[key];
    const typeKey = SNOW_TYPE_ALIASES[lower] || (SNOW_TYPE_FIELDS.includes(name) ? name : null);
    return typeKey ? (this._snowStyle()[typeKey] ?? 0) : 0;
  }

  normalizePatch(patch = {}) {
    const out = {};
    for (const [k, raw] of Object.entries(patch)) {
      const key = ALIASES[String(k).toLowerCase()] || k;
      if (!WEATHER_FIELDS.includes(key)) continue;
      if (key === 'puddleTint') {
        if (typeof raw === 'string' && raw.trim()) out[key] = raw.trim();
        continue;
      }
      let v = raw === true ? 1 : raw === false ? 0 : +raw;
      if (!Number.isFinite(v)) continue;
      if (key === 'windDir') v = ((v % 360) + 360) % 360;
      else v = clamp(v, 0, FIELD_MAX[key] ?? 1);
      out[key] = v;
    }
    return out;
  }

  // Los antiguos campos globales de charco (puddleTint, onda…) ahora editan el
  // charco del tipo de lluvia activo. La configuración sigue viviendo en el tipo.
  _puddlePatchFrom(patch = {}) {
    const out = {};
    for (const [k, raw] of Object.entries(patch)) {
      let key = ALIASES[String(k).toLowerCase()] || k;
      if (key.startsWith('puddle')) key = key.charAt(6).toLowerCase() + key.slice(7);
      if (!PUDDLE_FIELDS.includes(key)) continue;
      out[key] = raw;
    }
    return out;
  }

  // Edita el charco de un tipo concreto (o del activo si no se da id).
  patchTypePuddle(kind = 'rain', id = null, patch = {}) {
    const isSnow = String(kind).toLowerCase().startsWith('s') || String(kind).toLowerCase().startsWith('n');
    const field = isSnow ? 'snowTypes' : 'rainTypes';
    const list = this.game.project?.world?.[field] || (isSnow ? defaultSnowTypes() : defaultRainTypes());
    const type = list.find((t) => t.id === id) || list[0];
    if (!type || !Object.keys(patch).length) return null;
    const before = JSON.stringify(type.puddle || {});
    type.puddle = migratePuddle({ ...(type.puddle || {}), ...patch }, legacyPuddle(this.game.project?.world?.weather));
    if (JSON.stringify(type.puddle) !== before) {
      this._puddleKey = ''; this._snowPuddleKey = ''; this._dirty = true;
      this.game.commit?.(isSnow ? 'Tipo de nieve' : 'Tipo de lluvia');
      this._emit('type', { kind: field, id: type.id, puddle: { ...type.puddle } });
    }
    this._apply();
    return { ...type.puddle };
  }

  // rainType(id) / snowType(id) siguen devolviendo el id; con un segundo objeto
  // permiten configurar el tipo (incluido su charco) desde api.weather. En nieve
  // TODAS las opciones se guardan en el tipo, nunca en la capa global del clima.
  setType(kind, id, patch = {}) {
    const isSnow = String(kind).toLowerCase().startsWith('s') || String(kind).toLowerCase().startsWith('n');
    const field = isSnow ? 'snowTypes' : 'rainTypes';
    const list = this.game.project?.world?.[field] || (isSnow ? defaultSnowTypes() : defaultRainTypes());
    const key = isSnow ? this.snowType(id) : this.rainType(id);
    const type = list.find((t) => t.id === key || String(t.name).toLowerCase() === String(key).toLowerCase());
    if (!type) return null;
    if (patch.puddle) this.patchTypePuddle(kind, key, patch.puddle);
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'puddle' || k === 'id') continue;
      type[isSnow ? (SNOW_TYPE_ALIASES[String(k).toLowerCase()] || k) : k] = v;
    }
    this._puddleKey = ''; this._snowPuddleKey = ''; this._snowKey = ''; this._dirty = true;
    this.game.commit?.(isSnow ? 'Tipo de nieve' : 'Tipo de lluvia');
    this._apply();
    return key;
  }

  // Cambia varias capas a la vez. Los valores no mencionados siguen como estaban.
  set(patch = {}, secs = 1) {
    const p = this.normalizePatch(patch);
    const puddlePatch = this._puddlePatchFrom(patch);
    if (Object.keys(puddlePatch).length) this.patchTypePuddle('rain', this.state.rainType, puddlePatch);
    const rawType = patch.rainType ?? patch.tipoLluvia ?? patch.tipo_de_lluvia;
    if (rawType !== undefined) {
      const id = this.rainType(rawType);
      if (id !== this.state.rainType) {
        this.state.rainType = id;
        this._rainTexture = null;
        p.rainType = id;
      }
    }
    const rawSnow = patch.snowType ?? patch.tipoNieve ?? patch.tipo_de_nieve;
    if (rawSnow !== undefined) {
      const id = this.snowType(rawSnow);
      if (id !== this.state.snowType) { this.state.snowType = id; p.snowType = id; }
    }
    // Compatibilidad: los antiguos ajustes globales de copos ahora editan el
    // tipo de nieve seleccionado (el clima lleva solo `snow` y `snowType`).
    const snowTypePatch = snowTypePatchFrom(patch);
    if (Object.keys(snowTypePatch).length) this.setType('snow', this.state.snowType, snowTypePatch);
    if (!Object.keys(p).length) return this.snapshot();
    this.from = { ...this.state };
    Object.assign(this.target, p);
    this.duration = Math.max(0, +secs || 0);
    this.elapsed = 0;
    if (this.duration === 0) {
      Object.assign(this.state, this.target);
      this.from = { ...this.state };
      this._apply();
    }
    if (p.lightning > 0 && this._strikeIn > 60) this._strikeIn = this._nextStrike();
    this._emit('set', { ...p, secs: this.duration });
    return this.snapshot();
  }

  preset(name, secs = 2) {
    const key = PRESET_ALIASES[String(name ?? '').toLowerCase()];
    if (!key) { this.game.log?.warn?.('[clima] preset desconocido: ' + name); return this.snapshot(); }
    this._emit('preset', { preset: key, secs });
    return this.set(WEATHER_PRESETS[key], secs);
  }

  despejar(secs = 2) { return this.preset('despejado', secs); }
  clear(secs = 2) { return this.despejar(secs); }
  reset(secs = 0) { return this.despejar(secs); }

  // Un rayo inmediato (con flash y trueno), sin depender de la intensidad de rayos.
  strike() {
    this._flashAge = 0;
    this.flash = 1;
    this._emit('lightning', {});
    const delay = 0.25 + Math.random() * 1.6;
    this.game.timers?.push({ t: delay, fn: () => this.game.audio?.play('Trueno', { volume: 0.5 + Math.random() * 0.35, throttle: 0 }) });
    return true;
  }

  // ---------- Bucle ----------
  update(dt) {
    dt = clamp(+dt || 0, 0, 0.1);
    this._t += dt;
    let needApply = this._dirty || this.flash > 0 || this._lastFlash > 0;
    if (this.duration > 0) {
      this.elapsed = Math.min(this.duration, this.elapsed + dt);
      const u = this.elapsed / this.duration;
      const k = u * u * (3 - 2 * u);
      for (const f of WEATHER_FIELDS) {
        // el tinte es un color, no una capa numérica: cambia directamente
        this.state[f] = typeof this.target[f] === 'string' ? this.target[f] : this.from[f] + (this.target[f] - this.from[f]) * k;
      }
      if (u >= 1) this.duration = 0;
      needApply = true;
    }
    if (needApply) {
      this._dirty = false;
      this._apply();
    } else if (this.state.wind > 0.001) {
      this._extraWind();
      this.game.terrain?.water?.splashes?.wind?.set(this._extra.x * 0.05, this._extra.z * 0.05);
      if (GRASS_UNIFORMS.wind) GRASS_UNIFORMS.wind.value.set(this._extra.x * 0.035, this._extra.z * 0.035);
    }

    const rain = this.state.rain;
    if (rain > 0.01) {
      const density = getGraphics().particles || 1;
      this._rainAcc += dt * (18 + 250 * rain) * rain * density;
      const style = this._rainStyle();
      if (style.drops <= 0) {
        this._rainAcc = 0;
      } else {
        // «drops» es un valor libre: multiplica directamente la cantidad. Solo se
        // limita al hueco real que queda en el buffer de gotas (tope técnico).
        const S = this.game.terrain?.water?.splashes;
        const free = S && Number.isFinite(S.count) ? Math.max(0, (S.MAX || 4000) - S.count) : Infinity;
        const n = Math.min(free, Math.floor(this._rainAcc * style.drops));
        this._rainAcc = Math.max(0, this._rainAcc - n / style.drops);
        if (this._rainAcc > 2) this._rainAcc = 2;   // no acumular deuda imposible
        if (n > 0) this._spawnRain(n, style);
      }
      this._rippleWater(dt);
    } else this._rainAcc = 0;

    const snow = this.state.snow;
    if (snow > 0.01) {
      const density = getGraphics().particles || 1;
      this._snowAcc += dt * (6 + 90 * snow) * snow * density;
      const style = this._snowStyle();
      if (style.drops <= 0) {
        this._snowAcc = 0;
      } else {
        const S = this.game.terrain?.water?.splashes;
        const free = S && Number.isFinite(S.count) ? Math.max(0, (S.MAX || 4000) - S.count) : Infinity;
        const n = Math.min(free, Math.floor(this._snowAcc * style.drops));
        this._snowAcc = Math.max(0, this._snowAcc - n / style.drops);
        if (this._snowAcc > 2) this._snowAcc = 2;
        if (n > 0) this._spawnSnow(n, style);
      }
    } else this._snowAcc = 0;

    this._updateLightning(dt);
    if (this.flash > 0 || this._lastFlash > 0) { this._lastFlash = this.flash; this._apply(); }
    this._updateAudio();
    if (this._dom) {
      const op = clamp(this.flash * 0.62, 0, 0.75);
      if (op !== this._domOp) { this._domOp = op; this._dom.style.opacity = String(op); }
    }
  }

  // Viento total (el del mundo + el del clima) para pelo, ropa y zonas dinámicas.
  windVector(t = this._t, out = this._wind) {
    out.copy(windVector(this.game.project?.world, t));
    this._extraWind(t);
    return out.add(this._extra);
  }

  _extraWind(t = this._t, out = this._extra) {
    const s = this.state, dir = (s.windDir || 0) * DEG;
    const gust = 0.55 + 0.25 * Math.sin(t * 1.2) + 0.12 * Math.sin(t * 3.1 + 0.7) + s.gusts * 0.45 * Math.max(0, Math.sin(t * 0.5));
    const speed = s.wind * 18 * gust;
    return out.set(Math.sin(dir) * speed, 0, Math.cos(dir) * speed);
  }

  _apply() {
    const s = this.state;
    // La lluvia alimenta directamente los charcos y el mojado del suelo.
    const S = this.game.terrain?.water?.splashes;
    if (S) {
      S.rain = s.rain;
      S.puddleK = s.puddles ?? 1;
      const rs = (S.rainStyle = this._rainStyle());
      const pc = rs.puddle;
      const key = `${rs.id}|${pc.wave}|${pc.waveSpeed}|${pc.tint}|${pc.dry}|${pc.spread}|${pc.viscosity}`;
      if (key !== this._puddleKey) { this._puddleKey = key; S.setPuddleCfg?.(pc); }
      S.snow = s.snow;
      const ss = (S.snowStyle = this._snowStyle());
      const skey = `${ss.id}|${ss.build}|${ss.spread}|${ss.melt}|${ss.height}`;
      if (skey !== this._snowKey) { this._snowKey = skey; S.setSnowCfg?.({ build: ss.build, spread: ss.spread, melt: ss.melt, height: ss.height }); }
      const sp = ss.puddle;
      const spKey = `${ss.id}|${sp.wave}|${sp.waveSpeed}|${sp.tint}|${sp.dry}|${sp.spread}|${sp.viscosity}`;
      if (spKey !== this._snowPuddleKey) { this._snowPuddleKey = spKey; S.setSnowPuddleCfg?.(sp); }
      this._extraWind();
      S.wind?.set(this._extra.x * 0.05, this._extra.z * 0.05);
    }
    const env = this.game.env;
    if (!env) return;
    const ew = (env.weather ??= {});
    const changed = ew.rain !== s.rain || ew.snow !== s.snow || ew.clouds !== s.clouds || ew.sun !== s.sun || ew.wind !== s.wind || ew.haze !== s.haze || ew.flash !== this.flash;
    ew.rain = s.rain; ew.snow = s.snow; ew.clouds = s.clouds; ew.sun = s.sun;
    ew.wind = s.wind; ew.haze = s.haze; ew.flash = this.flash;
    if (changed && !env.fogLocked) env.setTime(env.time);
    if (GRASS_UNIFORMS.wind) {
      GRASS_UNIFORMS.wind.value.set(this._extra.x * 0.035, this._extra.z * 0.035);
    }
  }

  // En el juego se genera a la altura del jugador; el editor mira desde muy
  // arriba y necesita generar desde el suelo para que lluvia y nieve lleguen.
  _spawnBase(cam) {
    const y = this.game.spawnBaseY;
    return Number.isFinite(y) ? y : cam.y;
  }

  _spawnRain(n, style = this._rainStyle()) {
    const S = this.game.terrain?.water?.splashes;
    const cam = this.game.camera?.position || this.game.p?.pos;
    if (!S || !cam || this.game._under) return;
    const baseY = this._spawnBase(cam);
    const r = this.state.rain, w = this._extra;
    const rainSize = 0.85 + r * 0.5;
    // dropSize = 0 → tamaño automático según intensidad; > 0 → tamaño literal en metros.
    const sizeAt = (jitter) => style.dropSize > 0 ? style.dropSize * jitter : wetDropSize(rainSize * style.size);
    // stretched=false → streak 0 (gota redonda); si no, billboard alargado.
    const streakAt = () => style.stretched === false ? 0 : style.stretch * (0.8 + Math.random() * 0.4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 22;
      // mismas gotas refractivas que dejan los modelos al gotear (Wetness.drip)
      S.drop(
        cam.x + Math.cos(a) * d, baseY + 9 + Math.random() * 8, cam.z + Math.sin(a) * d,
        w.x * 0.35 + (Math.random() - 0.5) * 0.5,
        -style.fallSpeed * (0.85 + Math.random() * 0.3),
        w.z * 0.35 + (Math.random() - 0.5) * 0.5,
        sizeAt(0.85 + Math.random() * 0.5),
        3, streakAt(), style,
      );
    }
  }

  // Copos: caen despacio, derivan con el viento y al aterrizar alimentan el
  // campo de nieve (en el suelo) o la capa del objeto/techo que los recibe.
  _spawnSnow(n, style = this._snowStyle()) {
    const S = this.game.terrain?.water?.splashes;
    const cam = this.game.camera?.position || this.game.p?.pos;
    if (!S || !cam || this.game._under) return;
    const baseY = this._spawnBase(cam), w = this._extra;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 24;
      S.flake(
        cam.x + Math.cos(a) * d, baseY + 11 + Math.random() * 8, cam.z + Math.sin(a) * d,
        w.x * 0.5 + (Math.random() - 0.5) * 0.35,
        -style.fallSpeed * (0.85 + Math.random() * 0.3),
        w.z * 0.5 + (Math.random() - 0.5) * 0.35,
        style.size * (0.75 + Math.random() * 0.5),
        style,
      );
    }
  }

  _rippleWater(dt) {
    const W = this.game.terrain?.water, cam = this.game.camera?.position;
    if (!W?.surfaceAt || !cam) return;
    this._waterAcc += dt * (1 + this.state.rain * 6);
    if (this._waterAcc < 1) return;
    this._waterAcc = 0;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 14;
      const x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
      if (W.surfaceAt(x, z) != null) W.disturb(x, z, 0.25, 0.004 + this.state.rain * 0.012);
    }
  }

  _nextStrike() {
    const r = clamp(this.target.lightning, 0, 1);
    return r <= 0 ? 1e9 : 1.5 + Math.random() * (30 - 26 * r);
  }

  _updateLightning(dt) {
    if (this.state.lightning <= 0.001 && this._flashAge < 0) { this.flash = 0; return; }
    this._strikeIn -= dt;
    if (this._strikeIn <= 0) { this.strike(); this._strikeIn = this._nextStrike(); }
    if (this._flashAge < 0) return;
    this._flashAge += dt;
    const a = this._flashAge;
    this.flash = a < 0.06 ? 1 : a < 0.13 ? 0.12 : a < 0.2 ? 0.8 : Math.max(0, 1 - (a - 0.2) / 0.32);
    if (a > 0.52) { this.flash = 0; this._flashAge = -1; }
  }

  _updateAudio() {
    const A = this.game.audio, rain = this.state.rain;
    if (rain > 0.02 && A?.ctx && !this._rainPending && !this._rainHandle) {
      this._rainPending = A.play('Lluvia', { loop: true, volume: 0.001, throttle: 0 })
        .then((h) => { this._rainHandle = h || null; return h; })
        .catch(() => null)
        .finally(() => { this._rainPending = null; });
    } else if (rain <= 0.02 && (this._rainHandle || this._rainPending)) {
      try { this._rainHandle?.stop?.(); } catch { /* ya parado */ }
      this._rainHandle = null;
      this._rainPending = null;
    }
    const g = this._rainHandle?.gain?.gain;
    if (g) g.setTargetAtTime?.(rain * 0.3, A.ctx.currentTime, 0.4);
  }

  _emit(type, data = {}) {
    const g = this.game, state = this.snapshot();
    const info = { type, ...data, state };
    g.story?.emit('weather', info);
    if (type === 'lightning') g.story?.emit('lightning', info);
    for (const h of g.handles || []) {
      if (h.destroyed || !h.hasHook?.('onWeather')) continue;
      h.scripts.forEach((s) => s.call('onWeather', h, type, data.value ?? state[type] ?? 0, state));
    }
    if (type === 'lightning') {
      for (const h of g.handles || []) {
        if (h.destroyed || !h.hasHook?.('onLightning')) continue;
        h.scripts.forEach((s) => s.call('onLightning', h, info));
      }
    }
  }

  _initDom() {
    if (typeof document === 'undefined' || !this.game.root) return;
    if (!document.getElementById('egd-weather-css')) {
      const st = document.createElement('style');
      st.id = 'egd-weather-css';
      st.textContent = FLASH_CSS;
      document.head.appendChild(st);
    }
    const d = document.createElement('div');
    d.className = 'egd-weather-flash';
    this.game.root.appendChild(d);
    this._dom = d;
  }

  dispose() {
    try { this._rainHandle?.stop?.(); } catch { /* nada */ }
    this._rainHandle = null;
    this._rainPending = null;
    this._dom?.remove();
    this._dom = null;
    if (GRASS_UNIFORMS.wind) GRASS_UNIFORMS.wind.value.set(0, 0);
  }
}
