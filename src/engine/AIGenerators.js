// Generadores con IA: mapas, objetos de equipo, objetos de escena, personajes y micro-códigos.
// La IA devuelve un plan en JSON y aquí se valida y se aplica con las herramientas del motor.
import { aiChat, extractJSON, extractCode } from './AIService.js';
import { createWorld, generateTerrain, flattenArea, worldToTile, getTile, TILE_TYPES, MIN_H, MAX_H, Terrain } from './TerrainSystem.js';
import { PROPS } from './PropLibrary.js';
import { PREFABS, BUILD_MATERIALS, MODULE } from './BuildSystem.js';
import { PATH_TYPES, createPath } from './PathSystem.js';
import { createEntity, createCharacter, createItem } from './ProjectData.js';
import { DEFAULT_CHAR_PARAMS } from './CharacterBuilder.js';
import { PART_SHAPES, ITEM_SUBTYPES, newPart } from './ItemBuilder.js';
import { checkScript } from './ScriptSystem.js';
import { clamp } from './utils.js';

const num = (v, d = 0, a = -Infinity, b = Infinity) => (Number.isFinite(+v) ? clamp(+v, a, b) : d);
const color = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c : d);
const pick = (v, obj, d) => (v in obj ? v : d);
const SIZES = [16, 24, 32, 48, 64, 96];

// ======================= MAPAS =======================
export const MAP_SYSTEM = `Eres el diseñador de niveles del motor de videojuegos "Easy Game Developer".
Devuelve SOLO un objeto JSON válido (sin comentarios ni texto extra) que describa un mapa 3D.
Coordenadas en metros: el centro del mapa es (0,0); X va de -S a +S y Z de -S a +S, donde S = size (el mapa mide 2*size metros de lado).
La altura (Y) se calcula sola según el terreno. +Z es el "norte".

Esquema (todas las claves son opcionales salvo size y terrain):
{
  "name": "Nombre del mapa",
  "size": 16|24|32|48|64|96,
  "terrain": { "generator": "flat|hills|island|mountains|canyon|sanborondon", "seed": número },
  "style": { "smooth": true, "round": 0-3, "fade": 0-4 },
  "environment": { "sky": "#rrggbb", "mist": 0-1, "sun": 0-6, "ambient": 0-3, "grass": true, "grassHeight": 0.2-1.5, "grassBase": "#rrggbb", "grassTip": "#rrggbb" },
  "features": [
    { "type": "hill", "x": 0, "z": 0, "radius": 10, "height": 6 },
    { "type": "valley", "x": 0, "z": 0, "radius": 8, "depth": 3 },
    { "type": "volcano", "x": 0, "z": 0, "radius": 14, "height": 12, "crater": "lava|water|none" },
    { "type": "lake", "x": 0, "z": 0, "radius": 6, "liquid": "water|lava" },
    { "type": "river", "points": [[x,z],[x,z],...], "width": 4 },
    { "type": "paint", "material": "${Object.keys(TILE_TYPES).join('|')}", "x": 0, "z": 0, "radius": 5 },
    { "type": "flatten", "x0": -5, "z0": -5, "x1": 5, "z1": 5 }
  ],
  "buildings": [ { "prefab": "${Object.keys(PREFABS).join('|')}", "x": 0, "z": 0, "rot": 0|90|180|270, "wall": "${Object.keys(BUILD_MATERIALS).join('|')}", "roof": "tile|wood|metal|stone", "breakable": true } ],
  "paths": [ { "type": "${Object.keys(PATH_TYPES).join('|')}", "points": [[x,z],[x,z]], "width": 2.5 } ],
  "props": [ { "prop": "${Object.keys(PROPS).join('|')}", "x": 0, "z": 0, "rot": 0, "scale": 1 },
             { "scatter": "tree", "count": 20, "area": [x0,z0,x1,z1] } ],
  "characters": [ { "name": "Pirata", "skin": "#rrggbb", "shirt": "#rrggbb", "pants": "#rrggbb", "hair": "#rrggbb", "hairStyle": "none|short|long|helmet|hat|horns", "accessory": "none|cape|backpack", "extra": "#rrggbb", "height": 1.4-2.2 } ],
  "npcs": [ { "name": "Guardia", "character": "nombre de un personaje", "x": 0, "z": 0, "behavior": "dialogo|enemigo|mascota|torreta", "lines": "Frase 1|Frase 2", "vida": 50, "danio": 10 } ],
  "chests": [ { "x": 0, "z": 0, "item": "Espada|Varita de fuego|Poción de vida|Pico|Antorcha|Llave dorada", "cantidad": 1 } ],
  "collectibles": { "counter": "Monedas", "count": 10, "color": "#ffcc33" },
  "goal": { "x": 0, "z": 0, "counter": "Monedas", "min": 5, "message": "¡Nivel completado!" },
  "spawn": { "x": 0, "z": 0 }
}

Reglas: los prefabricados ocupan 8×8 m (la torre de vigilancia también; la muralla 16 m); deja al menos 10 m entre edificios.
Los puentes (woodBridge, stoneBridge, roadBridge) deben ir de orilla a orilla cruzando ríos o barrancos.
Los caminos se unen solos: si el extremo de un camino cae sobre otro se forma un cruce en T; si dos caminos se cruzan, un cruce en X (con pasos de cebra en las carreteras); si un puente empieza o termina exactamente en el extremo de una carretera, quedan unidos sin corte. Haz redes de calles conectadas (avenidas que se cruzan, desvíos y puentes que continúan la carretera).
No pongas edificios, personajes ni la salida dentro del agua. Usa entre 2 y 12 edificios y hasta 8 personajes.
Sé creativo con el tema que pida el usuario (colores del cielo y del césped, materiales, nombres, frases en español).`;

function forDisk(world, x, z, r, fn) {
  const S = world.size, ts = world.tileSize, o = -S * ts / 2;
  for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
    const cx = o + (ix + 0.5) * ts, cz = o + (iz + 0.5) * ts, d = Math.hypot(cx - x, cz - z);
    if (d <= r) fn(world.tiles[iz * S + ix], d, cx, cz);
  }
}

function distPoly(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export async function aiGenerateMap(project, prompt) {
  const text = await aiChat(MAP_SYSTEM, `Crea este mapa: ${prompt}`, { maxTokens: 8000 });
  const plan = extractJSON(text);
  return applyMapPlan(project, plan);
}

export function applyMapPlan(project, plan) {
  const size = SIZES.reduce((a, b) => (Math.abs(b - (+plan.size || 32)) < Math.abs(a - (+plan.size || 32)) ? b : a), 32);
  const half = size - 2;
  const cx = (v) => num(v, 0, -half, half);
  const world = createWorld(size, 2);
  world.name = String(plan.name || 'Mapa generado').slice(0, 60);
  const gen = plan.terrain || {};
  generateTerrain(world, pick(gen.generator, { flat: 1, hills: 1, island: 1, mountains: 1, canyon: 1, sanborondon: 1 }, 'island'), Math.round(num(gen.seed, Math.random() * 9999)));

  const st = plan.style || {};
  world.style = st.smooth === false ? 'blocks' : 'smooth';
  world.round = num(st.round, 0.8, 0, 3);
  world.fade = num(st.fade, 1.2, 0, 4);
  const env = plan.environment || {};
  world.sky = color(env.sky, world.sky);
  world.mist = num(env.mist, 0, 0, 1);
  world.sun = num(env.sun, 2.4, 0, 6);
  world.ambient = num(env.ambient, 1, 0, 3);
  world.grassOn = env.grass !== false;
  world.grassHeight = num(env.grassHeight, 0.55, 0.15, 1.6);
  world.grassBase = color(env.grassBase, '#2f7d32');
  world.grassTip = color(env.grassTip, '#b7e35a');

  // ---- relieve y agua ----
  const L = (m) => Math.round(m / 0.5);
  for (const f of (plan.features || []).slice(0, 40)) {
    const x = cx(f.x), z = cx(f.z), r = num(f.radius, 8, 2, size);
    if (f.type === 'hill' || f.type === 'volcano') {
      const H = num(f.height, 6, 0.5, 20);
      forDisk(world, x, z, r, (t, d) => {
        if (TILE_TYPES[t.t]?.liquid && t.h < 0) t.t = 'grass';
        t.h = clamp(Math.max(t.h, 0) + L(H * 0.5 * (1 + Math.cos(Math.PI * d / r))), MIN_H, MAX_H);
        if (f.type === 'volcano' && d < r * 0.55) t.t = d < r * 0.3 ? 'volcanic' : 'picon';
      });
      if (f.type === 'volcano' && f.crater !== 'none') {
        const cr = r * 0.18;
        let top = 0;
        forDisk(world, x, z, cr * 1.6, (t) => { top = Math.max(top, t.h); });
        forDisk(world, x, z, cr, (t) => { t.h = top - 3; t.t = f.crater === 'water' ? 'water' : 'lava'; });
      }
    } else if (f.type === 'valley') {
      const D = num(f.depth, 3, 0.5, 15);
      forDisk(world, x, z, r, (t, d) => { t.h = clamp(t.h - L(D * 0.5 * (1 + Math.cos(Math.PI * d / r))), MIN_H, MAX_H); });
    } else if (f.type === 'lake') {
      let lo = Infinity;
      forDisk(world, x, z, r, (t) => { if (!TILE_TYPES[t.t]?.liquid) lo = Math.min(lo, t.h); });
      const lvl = clamp((isFinite(lo) ? lo : 0) - 1, -1, MAX_H);
      const liq = f.liquid === 'lava' ? 'lava' : 'water';
      forDisk(world, x, z, r, (t) => { t.t = liq; t.h = lvl; t.m = 'block'; });
    } else if (f.type === 'river' && Array.isArray(f.points) && f.points.length > 1) {
      const pts = f.points.slice(0, 20).map(([a, b]) => [cx(a), cx(b)]), w = num(f.width, 4, 2, 16);
      const S = world.size, o = -S;
      for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
        const t = world.tiles[iz * S + ix], d = distPoly(o + (ix + 0.5) * 2, o + (iz + 0.5) * 2, pts);
        if (d < w / 2) { t.t = 'water'; t.h = clamp(Math.min(t.h - 3, 0), -1, MAX_H); t.m = 'block'; }
        else if (d < w / 2 + 3 && !TILE_TYPES[t.t]?.liquid) t.h = Math.max(0, t.h - Math.round(3 * (1 - (d - w / 2) / 3)));
      }
    } else if (f.type === 'paint' && TILE_TYPES[f.material]) {
      forDisk(world, x, z, r, (t) => { if (!TILE_TYPES[t.t]?.liquid || TILE_TYPES[f.material].liquid) t.t = f.material; });
    } else if (f.type === 'flatten') {
      flattenArea(world, cx(Math.min(f.x0, f.x1)), cx(Math.min(f.z0, f.z1)), cx(Math.max(f.x0, f.x1)), cx(Math.max(f.z0, f.z1)), { feather: 2 });
    }
  }

  // ---- explanadas para edificios ----
  const C = MODULE.cell;
  const buildings = (plan.buildings || []).slice(0, 16).filter((b) => PREFABS[b.prefab]).map((b) => {
    const x = Math.round(cx(b.x) / C) * C, z = Math.round(cx(b.z) / C) * C;
    const ext = b.prefab === 'wall' ? 9 : 5;
    const lvl = flattenArea(world, x - ext, z - ext, x + ext, z + ext, { feather: 2 });
    return { ...b, x, z, y: Math.max(0, lvl) * 0.5, ext };
  });
  delete world.grass;

  // ---- terreno definitivo para medir alturas ----
  const terrain = new Terrain(world);
  const H = (x, z) => { const h = terrain.heightAt(x, z); return isFinite(h) ? h : 0; };
  const wet = (x, z) => { const t = terrain.tileAt(x, z); return !t || TILE_TYPES[t.t]?.liquid; };
  const blocked = (x, z) => buildings.some((b) => Math.abs(x - b.x) < b.ext + 1 && Math.abs(z - b.z) < b.ext + 1);
  // Busca tierra firme cerca de (x, z) si el punto cae en el agua o dentro de un edificio
  const land = (x, z) => {
    if (!wet(x, z) && !blocked(x, z)) return [x, z];
    for (let r = 2; r < half * 2; r += 2) for (let a = 0; a < 16; a++) {
      const nx = clamp(x + Math.cos(a * Math.PI / 8) * r, -half, half), nz = clamp(z + Math.sin(a * Math.PI / 8) * r, -half, half);
      if (!wet(nx, nz) && !blocked(nx, nz)) return [nx, nz];
    }
    return [x, z];
  };

  const entities = [];
  const add = (type, o) => { const e = createEntity(type, o); entities.push(e); return e; };

  for (const b of buildings) {
    const opts = b.prefab === 'tower' ? { rot: b.rot || 0, material: pick(b.wall, BUILD_MATERIALS, 'wood'), roof: pick(b.roof, BUILD_MATERIALS, 'tile'), breakable: b.breakable !== false }
      : { rot: b.rot || 0, wall: pick(b.wall, BUILD_MATERIALS, 'plaster'), material: pick(b.wall, BUILD_MATERIALS, 'stone'), roof: pick(b.roof, BUILD_MATERIALS, 'tile'), breakable: b.breakable !== false };
    const prefix = `${String(b.name || PREFABS[b.prefab].name).slice(0, 30)} ${entities.length} · `;
    for (const spec of PREFABS[b.prefab].make(b.x, b.y, b.z, { ...opts, name: prefix })) add('build', spec);
  }

  // ---- caminos y puentes ----
  world.paths = [];
  for (const p of (plan.paths || []).slice(0, 20)) {
    if (!PATH_TYPES[p.type] || !Array.isArray(p.points) || p.points.length < 2) continue;
    const pts = p.points.slice(0, 16).map(([a, b]) => [cx(a), cx(b)]);
    const def = PATH_TYPES[p.type];
    let points;
    if (def.bridge) {
      const y0 = H(...pts[0]) + 0.15, y1 = H(...pts[pts.length - 1]) + 0.15;
      points = pts.map(([x, z], i) => [x, y0 + (y1 - y0) * (i / (pts.length - 1)), z]);
    } else points = pts.map(([x, z]) => [x, H(x, z), z]);
    world.paths.push(createPath(p.type, { name: String(p.name || def.name).slice(0, 40), width: num(p.width, def.width, 0.8, 12), points }));
  }
  const nearPath = (x, z) => world.paths.some((p) => distPoly(x, z, p.points.map((q) => [q[0], q[2]])) < (p.width || 2) / 2 + 1.5);

  // ---- personajes ----
  const chars = project.characters;
  for (const c of (plan.characters || []).slice(0, 10)) {
    if (!c?.name || chars.some((x) => x.name === c.name)) continue;
    const params = {};
    for (const k of ['skin', 'shirt', 'pants', 'hair', 'extra', 'shoes', 'eyes']) if (c[k]) params[k] = color(c[k], DEFAULT_CHAR_PARAMS[k]);
    if (c.hairStyle) params.hairStyle = pick(c.hairStyle, { none: 1, short: 1, long: 1, helmet: 1, hat: 1, horns: 1 }, 'short');
    if (c.accessory) params.accessory = pick(c.accessory, { none: 1, cape: 1, backpack: 1 }, 'none');
    if (c.height) params.height = num(c.height, 1.8, 0.8, 3);
    chars.push(createCharacter(String(c.name).slice(0, 30), params));
  }
  const charId = (n) => (chars.find((c) => c.name === n) || chars[Math.min(1, chars.length - 1)]).id;
  const SCRIPT = { dialogo: 'preset_dialogo', enemigo: 'preset_enemigo', mascota: 'preset_mascota', torreta: 'preset_torreta', cartel: 'preset_cartel' };
  for (const n of (plan.npcs || []).slice(0, 12)) {
    const [x, z] = land(cx(n.x), cx(n.z));
    const beh = pick(n.behavior, SCRIPT, 'dialogo');
    const params = beh === 'dialogo' ? { lineas: String(n.lines || 'Hola, viajero.') } : beh === 'enemigo' ? { vida: num(n.vida, 50, 1, 1000), danio: num(n.danio, 10, 0, 100) } : beh === 'torreta' ? { vida: num(n.vida, 40, 1, 1000), danio: num(n.danio, 8, 0, 100) } : {};
    add('npc', { name: String(n.name || 'Personaje').slice(0, 30), characterId: charId(n.character), position: [x, H(x, z), z], rotation: [0, num(n.rot, 0), 0], scripts: [{ scriptId: SCRIPT[beh], params }] });
  }

  // ---- decorado ----
  let propCount = 0;
  const putProp = (key, x, z, rot, scale) => {
    if (propCount >= 400 || !PROPS[key] || wet(x, z) || blocked(x, z) || nearPath(x, z)) return;
    const s = num(scale, 1, 0.3, 4);
    add('prop', { name: PROPS[key].name, prop: key, position: [x, H(x, z), z], rotation: [0, num(rot, Math.random() * 360), 0], scale: [s, s, s] });
    propCount++;
  };
  for (const p of (plan.props || []).slice(0, 120)) {
    if (p.scatter) {
      const [x0, z0, x1, z1] = (Array.isArray(p.area) ? p.area : [-half, -half, half, half]).map(cx);
      for (let i = 0, tries = 0; i < num(p.count, 10, 0, 200) && tries < 1500; tries++) {
        const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0);
        const before = propCount;
        putProp(p.scatter, x, z, Math.random() * 360, (p.scale || 1) * (0.8 + Math.random() * 0.4));
        if (propCount > before) i++;
      }
    } else putProp(p.prop, cx(p.x), cx(p.z), p.rot, p.scale);
  }

  // ---- cofres, coleccionables, meta y salida ----
  const findItem = (n) => project.items.find((i) => i.name.toLowerCase() === String(n || '').toLowerCase());
  for (const c of (plan.chests || []).slice(0, 10)) {
    const [x, z] = land(cx(c.x), cx(c.z)), it = findItem(c.item) || project.items[0];
    if (!it) continue;
    add('prop', { name: 'Cofre', prop: 'chest', position: [x, H(x, z), z], scripts: [{ scriptId: 'preset_cofre', params: { objeto: it.name, cantidad: num(c.cantidad, 1, 1, 99) } }] });
  }
  const col = plan.collectibles;
  if (col && num(col.count, 0) > 0) {
    const counter = String(col.counter || 'Monedas').slice(0, 20);
    for (let i = 0, tries = 0; i < num(col.count, 8, 1, 50) && tries < 2000; tries++) {
      const x = (Math.random() * 2 - 1) * half * 0.9, z = (Math.random() * 2 - 1) * half * 0.9;
      if (wet(x, z) || blocked(x, z)) continue;
      add('primitive', { name: counter.replace(/s$/, ''), shape: 'cylinder', color: color(col.color, '#ffcc33'), position: [x, H(x, z) + 1, z], rotation: [0, 0, 90], scale: [0.7, 0.12, 0.7], collidable: false, scripts: [{ scriptId: 'preset_moneda', params: { contador: counter, valor: 1 } }] });
      i++;
    }
  }
  if (plan.goal) {
    const [x, z] = land(cx(plan.goal.x), cx(plan.goal.z));
    add('trigger', { name: 'Meta', color: '#33d17a', position: [x, H(x, z) + 1, z], scale: [3, 2, 3], scripts: [{ scriptId: 'preset_meta', params: { contador: String(plan.goal.counter || 'Monedas'), minimo: num(plan.goal.min, 0, 0, 999), mensaje: String(plan.goal.message || '¡Nivel completado!') } }] });
  }
  const [sx, sz] = land(cx(plan.spawn?.x), cx(plan.spawn?.z));
  entities.unshift(createEntity('spawn', { name: 'Inicio', position: [sx, H(sx, sz), sz] }));
  terrain.dispose();

  project.world = world;
  project.entities = entities;
  if (plan.name) project.name = world.name;
  return `Mapa «${world.name}»: ${size}×${size} casillas, ${buildings.length} edificios, ${world.paths.length} caminos, ${propCount} decorados, ${entities.filter((e) => e.type === 'npc').length} personajes.`;
}

// ======================= PIEZAS (equipo y objetos de escena) =======================
const PARTS_DOC = `Cada pieza: { "shape": "${Object.keys(PART_SHAPES).join('|')}", "size": [ancho, alto, fondo] en metros, "pos": [x,y,z] en metros, "rot": [x,y,z] en grados, "color": "#rrggbb", "metal": true|false, "glow": true|false }.
Las esferas y cilindros usan size como diámetros (un cilindro de size [0.1, 1, 0.1] es un palo de 1 m). Los conos apuntan a +Y.`;

export function cleanParts(parts, max = 40, lim = 20) {
  return (Array.isArray(parts) ? parts : []).slice(0, max).map((p) => newPart({
    shape: pick(p.shape, PART_SHAPES, 'box'),
    size: [0, 1, 2].map((i) => num(p.size?.[i], 0.2, 0.005, lim)),
    pos: [0, 1, 2].map((i) => num(p.pos?.[i], 0, -lim, lim)),
    rot: [0, 1, 2].map((i) => num(p.rot?.[i], 0, -360, 360)),
    color: color(p.color, '#cccccc'), metal: !!p.metal, glow: !!p.glow,
  }));
}

export const ITEM_SYSTEM = `Diseñas objetos de equipo para un videojuego 3D low-poly. Devuelve SOLO JSON:
{ "name": "...", "category": "weapon|consumable|tool",
  "subtype": "melee|ranged (armas) · potion|food (consumibles) · pickaxe|torch|key|other (herramientas)",
  "description": "...",
  "stats": { armas: "damage" 5-100, "range" (melee 1.5-4, ranged 10-60), "cooldown" 0.1-3, "speed" 10-60 · consumibles: "heal" 5-100 · herramientas: "power", "range", "cooldown", "lightColor" },
  "parts": [ 2 a 20 piezas ] }
El objeto se modela de pie: la empuñadura en el origen (0,0,0) y el objeto crece hacia +Y (la hoja de una espada hacia arriba). Tamaño realista (una espada mide ~1 m, una poción ~0.3 m).
${PARTS_DOC}`;

export async function aiGenerateItem(project, prompt) {
  return itemFromJSON(project, extractJSON(await aiChat(ITEM_SYSTEM, prompt, { maxTokens: 3000 })));
}

// Crea (o reemplaza, si ya hay uno con ese nombre) un objeto de equipo a partir del JSON de la IA
export function itemFromJSON(project, j) {
  const category = pick(j.category, { weapon: 1, consumable: 1, tool: 1 }, 'weapon');
  const stats = {};
  for (const [k, v] of Object.entries(j.stats || {})) stats[k] = k === 'lightColor' ? color(v, '#ffb347') : num(v, 0, 0, 1000);
  const item = createItem(category, {
    name: String(j.name || 'Objeto IA').slice(0, 40), subtype: pick(j.subtype, ITEM_SUBTYPES[category], Object.keys(ITEM_SUBTYPES[category])[0]),
    description: String(j.description || '').slice(0, 300), stats: { ...createItem(category).stats, ...stats }, parts: cleanParts(j.parts, 24, 3),
  });
  if (!item.parts.length) item.parts = createItem(category).parts;
  const old = project.items.findIndex((i) => i.name.toLowerCase() === item.name.toLowerCase());
  if (old >= 0) { item.id = project.items[old].id; project.items[old] = item; } else project.items.push(item);
  return item;
}

const OBJECT_SYSTEM = `Modelas objetos 3D low-poly para colocar en un mapa (muebles, fuentes, carros, estatuas, puestos de mercado, barcos pequeños...).
Devuelve SOLO JSON: { "name": "...", "collidable": true|false, "parts": [ 3 a 40 piezas ] }
El origen (0,0,0) es el centro del objeto a nivel del suelo; +Y es arriba. Medidas realistas en metros. Usa colores con personalidad.
${PARTS_DOC}`;

export async function aiGenerateObject(prompt) {
  const j = extractJSON(await aiChat(OBJECT_SYSTEM, prompt, { maxTokens: 5000 }));
  const parts = cleanParts(j.parts, 60, 30);
  if (!parts.length) throw new Error('La IA no devolvió piezas');
  return { name: String(j.name || 'Objeto IA').slice(0, 40), parts, collidable: j.collidable !== false };
}

// ======================= PERSONAJES =======================
export const CHAR_SYSTEM = `Diseñas personajes low-poly. Devuelve SOLO JSON:
{ "name": "...", "height": 0.8-3, "bodyWidth": 0.6-1.8, "headSize": 0.6-1.8, "armLength": 0.6-1.5, "legLength": 0.6-1.5,
  "headShape": "box|sphere", "hairStyle": "none|short|long|helmet|hat|horns", "accessory": "none|cape|backpack",
  "skin": "#rrggbb", "hair": "#rrggbb", "shirt": "#rrggbb", "pants": "#rrggbb", "shoes": "#rrggbb", "eyes": "#rrggbb", "extra": "#rrggbb (capa/casco/sombrero)" }`;

export async function aiGenerateCharacter(project, prompt) {
  return characterFromJSON(project, extractJSON(await aiChat(CHAR_SYSTEM, prompt, { maxTokens: 1500 })));
}

export function characterFromJSON(project, j) {
  const d = DEFAULT_CHAR_PARAMS, p = {};
  for (const k of ['height', 'bodyWidth', 'headSize', 'armLength', 'legLength']) p[k] = num(j[k], d[k], k === 'height' ? 0.8 : 0.6, k === 'height' ? 3 : 1.8);
  p.headShape = pick(j.headShape, { box: 1, sphere: 1 }, 'box');
  p.hairStyle = pick(j.hairStyle, { none: 1, short: 1, long: 1, helmet: 1, hat: 1, horns: 1 }, 'short');
  p.accessory = pick(j.accessory, { none: 1, cape: 1, backpack: 1 }, 'none');
  for (const k of ['skin', 'hair', 'shirt', 'pants', 'shoes', 'eyes', 'extra']) p[k] = color(j[k], d[k]);
  const c = createCharacter(String(j.name || 'Personaje IA').slice(0, 30), p);
  const old = project.characters.findIndex((x) => x.name.toLowerCase() === c.name.toLowerCase());
  if (old >= 0) { c.id = project.characters[old].id; c.animations = project.characters[old].animations || c.animations; project.characters[old] = c; } else project.characters.push(c);
  return c;
}

// ======================= MICRO-CÓDIGOS =======================
export const SCRIPT_SYSTEM = `Escribes "micro-códigos" (JavaScript) para el motor Easy Game Developer. Devuelve SOLO el código dentro de un bloque \`\`\`javascript.
Reglas: sin import, sin async/await, sin DOM ni window. Comentarios en español.
Declara "const params = { ... }" con valores por defecto (números, textos o booleanos): aparecen como campos editables.
Las variables declaradas fuera de las funciones son propias de cada objeto. Lee los parámetros con self.params.nombre.

Eventos que puedes definir:
onStart(self) · onUpdate(self, dt) · onInteract(self, player) (tecla E) · onEnter(self, other) / onExit(self, other) / onTouch(self, other, dt) (other.isPlayer)
onDamage(self, cantidad) · onDeath(self) · onMessage(self, msg, datos) · onVehicleEnter(self, player) / onVehicleExit(self, player) (vehículos)
onWeather(self, tipo, valor, estado) cuando cambia cualquier capa del clima · onLightning(self, datos) cuando cae un rayo
Objetos de equipo (sin self; sus parámetros en player.params): onUse(player, item) al hacer clic · onEquip(player, item) · onUnequip(player, item) · onUpdate(player, item, dt) cada fotograma mientras está equipado

self: name, position (Vector3), rotation, scale, object (three.js), startPosition, params, vars, health, maxHealth, collidable,
  moveTowards(destino, velocidad, dt, enSuelo) → true al llegar, lookAt(objetivo), distanceTo(objetivo), play('walk'|'idle'|...), playOnce('attack'),
  damage(n), heal(n), destroy(), setColor('#ff0000'), setVisible(bool), shoot({damage, speed, color}), send('Nombre', 'mensaje', datos)
player: position, health, maxHealth, isPlayer, damage(n), heal(n), jump(fuerza), teleport(x,y,z), giveItem('Nombre', n), hasItem('Nombre'), removeItem('Nombre'),
  velocity (Vector3, modificable), onGround, push(x,y,z), setVelocity(x,y,z), gravityScale, canJump, speed, forward, inVehicle, vehicle {name, kind, speed, altitude, handle}, enterVehicle('Nombre'), exitVehicle()
api: player, time, vars (globales), toast('texto', segundos), log(...), addCounter('Monedas', 1), getCounter(n), setCounter(n, v), win('msg'), lose('msg'),
  find('Nombre'), findAll('Nombre'), broadcast(msg, datos), spawn({ type:'primitive|prop|npc|pickup', shape, prop, characterName, itemName, position:[x,y,z], scripts:[{script:'Nombre del micro-código', params:{}}] }),
  shoot({damage, speed, color, size}), groundAt(x, z), key('KeyF'), vec(x,y,z), random(a,b), randomInt(a,b), rad(grados), deg(radianes)
  music.play('Nombre', {fade}), music.stop(seg), music.pause(), music.resume(), music.volume(0..1), sound.play('Nombre', {volume, pitch}); self.playSound('Nombre')
  Sonidos integrados: Moneda, Salto, Golpe, Daño, Espadazo, Disparo láser, Magia, Explosión, Recoger objeto, Potenciador, Romper, Construir, Clic de menú, Puerta, Paso, Chapuzón, Victoria, Derrota, Alarma.
  Músicas integradas: Aventura, Isla tranquila, San Borondón, Batalla, Misterio, Menú.
  ui.show('Pantalla', vars), ui.hide('Pantalla'), ui.toggle, ui.isOpen, ui.setText('Pantalla','Elemento','texto'), ui.onClick('Pantalla','Elemento', fn),
  ui.get('Pantalla','Elemento') → {setText, setVisible, setColor, setBackground, setPosition(x%,y%), setValue(v,max), onClick(fn), remove()},
  ui.createScreen({ name, bg:'#000000', bgOpacity:0.6, pauseGame:true }), ui.create('Pantalla', { type:'button|text|panel|bar', text, x, y, w, h (en % de pantalla, x/y = centro), fontSize (en % del alto), color, bg, onClick: fn }),
  ui.set('clave', valor) (rellena {clave} en los textos), water.ripple(x, z, radio, fuerza), water.surfaceAt(x, z), water.isIn(entidad), water.setTide(metros, segundos) (marea: sube/baja toda el agua), water.tide, water.splash(x, z, tamaño, masa, velocidad), water.foam(x, z, radio, cantidad), variables públicas tipadas en params: rango(v,min,max), entero(v), color('#hex'), vec3(x,y,z), opciones(v,[...]), objeto() (objeto de la escena → self.params.x es el objeto), equipo(), sonido(), personaje(), modelo(), imagen(), textoLargo(t), _t1: titulo('Sección'), world.setTime(hora) (hora del día 0-24), world.time, world.setDayCycle(true/false, minutosPorDía), world.isNight, hooks de vehículo onHorn(self, player) y onRunOver(self, víctima, daño), hud.show('health|hotbar|counters|crosshair|touch'), hud.hide(...), hud.ring(0..1 | null, { label, color }) (círculo de la mira: gasolina, recarga…), pause()
   Clima combinable (todas las capas 0..1 menos sun 0..2 y dirección en grados): weather.set({ rain, clouds, sun, wind, windDir, gusts, lightning, haze, puddles, rainType }, segundos). «puddles» es solo la intensidad global de charcos: el tinte, la onda, el secado, la expansión y la viscosidad viven en CADA tipo (api.weather.rainType(id, { puddle: { tint, wave, waveSpeed, dry, spread, viscosity } }), también en snowType); por compatibilidad, los antiguos campos puddleTint, puddleWave, etc. siguen editando el charco del tipo de lluvia activo. El agua para en superficies reales y baja cuesta abajo, nunca a celdas más altas; la lluvia moja a los modelos de arriba abajo. weather.lluvia(v, segs), weather.nublado(v, segs), weather.soleado(v, segs), weather.viento(fuerza, segs, direccion, rachas), weather.rayos(v, segs), weather.niebla(v, segs), weather.tormenta(segs), weather.huracan(segs), weather.preset('lluvia'|'nublado'|'soleado'|'niebla'|'tormenta'|'huracan'|'despejado', segs), weather.despejar(segs), weather.rayo() (flash y trueno), weather.get(), weather.level('rain'), weather.rainTypes(), weather.rainType(id) (tipo de lluvia: drops sin límite, dropSize en metros 0=auto, size factor, stretched y stretch, textura, normal, brillo, dureza y emisión configurables). Nieve (se suma a la lluvia): weather.set({ snow, snowType }, segundos); «snow» es SOLO la cantidad de nevada y «snowType» elige el copo. Todo lo demás vive en el tipo: weather.snowType(id, { drops libre, flakeSize 0.002-0.12, fallSpeed 0.05-12, build 0-5, spread 0-5, melt 0-5, height 0.02-0.4, color, opacity, texture, puddle }) (los antiguos snowSize, snowDrops, snowFallSpeed, snowBuild, snowSpread y snowMelt siguen funcionando en weather.set(...) y se aplican al tipo activo). Los copos caen, pintan nieve donde aterrizan (incluidos tejados y personajes), se extienden suavemente, dejan huellas con normal map procedural al contacto y solo se derriten cuando deja de nevar, mojando desde el contacto hacia abajo y dejando un charco con el puddle de su tipo. weather.nieve(v, segs), weather.nevada(segs), weather.ventisca(segs), weather.snowType(id, patch), weather.snowTypes(), weather.clearSnow(). Varias capas pueden estar activas a la vez: p. ej. api.weather.set({ wind: 1, rain: 1, snow: 0.5, clouds: 1 }, 3). En Historia, cualquier gatillo (timer, enter, dialogChoice, flag…) puede usar la acción { do: 'weather', preset: 'tormenta', secs: 3 } o { do: 'weather', rain: 1, wind: 1, secs: 3 }.
  Vehículos: self.vars.sinMotor = true para dejarlo sin motor. api.key('Space') también funciona con el botón táctil de saltar.
  Los botones con acción "mensaje" llaman a onMessage(self, msg) en todos los micro-códigos.

Ejemplo:
\`\`\`javascript
// Flota y gira
const params = { altura: 0.4, velocidad: 2 };
let t = 0;
function onUpdate(self, dt) {
  t += dt * self.params.velocidad;
  self.position.y = self.startPosition.y + Math.sin(t) * self.params.altura;
  self.object.rotation.y += dt;
}
\`\`\``;

export async function aiGenerateScript(project, prompt) {
  const code = extractCode(await aiChat(SCRIPT_SYSTEM, prompt, { maxTokens: 4000 }));
  const check = checkScript(code);
  if (!check.ok) throw new Error('El código generado tiene un error: ' + check.error);
  const name = (code.match(/^\/\/\s*(.+)$/m)?.[1] || prompt).slice(0, 40);
  const s = { id: 'scr_' + Math.random().toString(36).slice(2, 9), name, description: prompt.slice(0, 200), code };
  project.scripts.push(s);
  return s;
}
