// Modelo de datos del proyecto (todo se guarda en JSON)
import { uid, clone } from './utils.js';
import { createWorld, generateTerrain, heightAtWorld } from './TerrainSystem.js';
import { PRESET_SCRIPTS } from './presets.js';
import { DEFAULT_CHAR_PARAMS, defaultAnimations } from './CharacterBuilder.js';
import { newPart } from './ItemBuilder.js';
import { ensureEmitter, newEmitter } from './ParticleSystem.js';
import { createPath } from './PathSystem.js';
import { BUILD_MATERIALS, BUILD_PIECES } from './BuildSystem.js';
import { defaultAudio } from './AudioSystem.js';
import { defaultUI, defaultApp } from './UISystem.js';
import { migrateStory, defaultStory } from './StorySystem.js';
import { defaultWeather, defaultRainTypes, defaultSnowTypes, migrateRainTypes, migrateSnowTypes, SNOW_LEGACY_FIELDS } from './WeatherSystem.js';
import { migratePaint } from './PaintSystem.js';
import { normalizePrefab } from './PrefabSystem.js';
export { defaultStory };

export const PROJECT_FORMAT = 'egd-project';
export const MAP_FORMAT = 'egd-map';

export const ENTITY_TYPES = {
  primitive: { name: 'Primitiva', icon: '■' },
  prop: { name: 'Decorado', icon: '🌲' },
  build: { name: 'Pieza modular', icon: '🧱' },
  model: { name: 'Modelo 3D', icon: '📦' },
  composite: { name: 'Objeto compuesto', icon: '🧩' },
  npc: { name: 'Personaje', icon: '🧍' },
  pickup: { name: 'Recogible', icon: '✦' },
  light: { name: 'Luz', icon: '💡' },
  spawn: { name: 'Inicio jugador', icon: '⚑' },
  trigger: { name: 'Zona', icon: '▢' },
  vehicle: { name: 'Vehículo', icon: '🚗' },
  particles: { name: 'Emisor de partículas', icon: '✦' },
  sound: { name: 'Sonido ambiente', icon: '🔊' },
};

export function createEntity(type, o = {}) {
  const base = {
    id: uid('ent'),
    name: ENTITY_TYPES[type]?.name || 'Objeto',
    type,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: '#c8c8c8',
    collidable: type === 'primitive' || type === 'prop' || type === 'npc' || type === 'build',
    active: true,
    visible: true,
    scripts: [],
    props: { health: 0 },
  };
  if (type === 'primitive') base.shape = 'box';
  if (type === 'prop') base.prop = 'tree';
  if (type === 'light') { base.color = '#ffd9a0'; base.light = { intensity: 30, distance: 14 }; }
  if (type === 'trigger') { base.color = '#33d17a'; base.scale = [2, 2, 2]; }
  if (type === 'pickup') base.props.qty = 1;
  if (type === 'vehicle') { base.collidable = true; base.vehicle = { kind: 'car' }; }
  if (type === 'particles') { base.collidable = false; base.emitters = [newEmitter({ pos: [0, 0, 0] })]; }
  // sonido que suena en un sitio: más fuerte cuanto más cerca está el jugador
  if (type === 'sound') { base.collidable = false; base.sound = { ref: '', volume: 1, distance: 18, loop: true, autoplay: true }; }
  base.grips = [];
  const data = clone(o);
  const ent = { ...base, ...data, props: { ...base.props, ...(data.props || {}) }, id: data.id || base.id };
  if (type === 'build') {
    ent.piece ??= 'wall';
    ent.material ??= 'wood';
    ent.breakable ??= true;
    ent.variant ??= '';
    if (!data.name) ent.name = `${BUILD_PIECES[ent.piece]?.name || 'Pieza'} (${BUILD_MATERIALS[ent.material]?.name || ''})`;
    syncBuildHealth(ent);
  }
  return ent;
}

// Zona de agarre de un objeto: punto local donde la mano se engancha, mano preferida
// y un rail opcional (puntos con posición y rotación) que la mano recorre al agarrar.
export function newGrip(o = {}) {
  return {
    id: uid('grp'), name: 'Agarre', pos: [0, 0, 0], hand: 'auto', reach: 1.8, multi: true,
    trigger: '', endTrigger: '', actions: [], rail: [], railMode: 'once', duration: 1.2, releaseOnEnd: true, releaseDelay: 0, oneShot: false, enabled: true,
    ...clone(o),
  };
}

// La vida de una pieza depende de su material; las irrompibles tienen vida 0
export function syncBuildHealth(ent) {
  ent.props.health = ent.breakable ? BUILD_MATERIALS[ent.material]?.hp || 100 : 0;
}

export function defaultBuilding() {
  return { enabled: true, requireMaterials: true, cost: 10, harvest: true, startMaterials: { Madera: 40, Piedra: 0, Metal: 0 } };
}

export function createCharacter(name = 'Personaje', params = {}) {
  return { id: uid('chr'), name, params: { ...DEFAULT_CHAR_PARAMS, ...params }, animations: defaultAnimations() };
}

export function createItem(category = 'weapon', o = {}) {
  const defaults = {
    weapon: { name: 'Nueva arma', subtype: 'melee', stats: { damage: 20, range: 2.2, cooldown: 0.5, speed: 22 } },
    consumable: { name: 'Nuevo consumible', subtype: 'potion', stats: { heal: 25, cooldown: 0.6 } },
    tool: { name: 'Nueva herramienta', subtype: 'pickaxe', stats: { power: 10, range: 2, cooldown: 0.5 } },
  }[category];
  return {
    id: uid('itm'), category, description: '', scriptId: '', scriptParams: {},
    parts: [newPart({ shape: 'box', size: [0.1, 0.6, 0.1], pos: [0, 0.2, 0], color: '#bbbbbb' })],
    ...clone(defaults), ...clone(o),
  };
}

function defaultItems() {
  return [
    createItem('weapon', { name: 'Espada', description: 'Espada básica de acero.', stats: { damage: 25, range: 2.3, cooldown: 0.5 }, parts: [
      newPart({ shape: 'cylinder', size: [0.06, 0.22, 0.06], pos: [0, 0, 0], color: '#6b4426' }),
      newPart({ shape: 'box', size: [0.32, 0.05, 0.08], pos: [0, 0.12, 0], color: '#e6c14a', metal: true }),
      newPart({ shape: 'box', size: [0.08, 0.85, 0.025], pos: [0, 0.56, 0], color: '#dfe6ee', metal: true }),
    ] }),
    createItem('weapon', { name: 'Varita de fuego', subtype: 'ranged', description: 'Lanza proyectiles mágicos.', stats: { damage: 18, range: 30, cooldown: 0.45, speed: 24 }, parts: [
      newPart({ shape: 'cylinder', size: [0.05, 0.6, 0.05], pos: [0, 0.2, 0], color: '#5a3b8a' }),
      newPart({ shape: 'sphere', size: [0.14, 0.14, 0.14], pos: [0, 0.55, 0], color: '#ff7a1a', glow: true }),
    ] }),
    createItem('consumable', { name: 'Poción de vida', description: 'Recupera 40 de vida.', stats: { heal: 40, cooldown: 0.6 }, parts: [
      newPart({ shape: 'sphere', size: [0.22, 0.22, 0.22], pos: [0, 0.12, 0], color: '#e0314b', glow: true }),
      newPart({ shape: 'cylinder', size: [0.07, 0.1, 0.07], pos: [0, 0.26, 0], color: '#cfe8ff' }),
      newPart({ shape: 'cylinder', size: [0.08, 0.04, 0.08], pos: [0, 0.32, 0], color: '#8a5f31' }),
    ] }),
    createItem('tool', { name: 'Pico', subtype: 'pickaxe', description: 'Rompe rocas y cajas.', stats: { power: 15, range: 2, cooldown: 0.55 }, parts: [
      newPart({ shape: 'cylinder', size: [0.05, 0.7, 0.05], pos: [0, 0.25, 0], color: '#8a5f31' }),
      newPart({ shape: 'box', size: [0.55, 0.08, 0.08], pos: [0, 0.6, 0], rot: [0, 0, 8], color: '#9aa1a8', metal: true }),
    ] }),
    createItem('tool', { name: 'Antorcha', subtype: 'torch', description: 'Ilumina a tu alrededor.', stats: { cooldown: 0.3, lightColor: '#ffb347', lightIntensity: 25 }, parts: [
      newPart({ shape: 'cylinder', size: [0.05, 0.5, 0.05], pos: [0, 0.15, 0], color: '#6b4426' }),
      newPart({ shape: 'cone', size: [0.14, 0.22, 0.14], pos: [0, 0.48, 0], color: '#ffb347', glow: true }),
    ] }),
    createItem('tool', { name: 'Llave dorada', subtype: 'key', description: 'Abre puertas cerradas.', stats: { cooldown: 0.3 }, parts: [
      newPart({ shape: 'cylinder', size: [0.16, 0.03, 0.16], pos: [0, 0.3, 0], rot: [90, 0, 0], color: '#e6c14a', metal: true }),
      newPart({ shape: 'box', size: [0.04, 0.3, 0.03], pos: [0, 0.1, 0], color: '#e6c14a', metal: true }),
      newPart({ shape: 'box', size: [0.08, 0.04, 0.03], pos: [0.05, 0, 0], color: '#e6c14a', metal: true }),
    ] }),
  ];
}

export { defaultItems };

export function createDefaultProject() {
  const world = createWorld(32, 2);
  world.name = 'Mapa principal';
  generateTerrain(world, 'island', 7);
  // estanque con puente
  for (let iz = 14; iz <= 17; iz++) for (let ix = 21; ix <= 22; ix++) world.tiles[iz * 32 + ix] = { t: 'water', h: -1, m: 'block', d: 0, r: 2 };
  const at = (x, z, dy = 0) => [x, Math.max(0, heightAtWorld(world, x, z)) + dy, z];

  const scripts = PRESET_SCRIPTS.map((p) => ({ id: p.id, name: p.name, description: p.description, code: p.code }));
  const hero = createCharacter('Héroe', { shirt: '#3b6fd8', accessory: 'cape', extra: '#c0392b' });
  const goblin = createCharacter('Goblin', { skin: '#6fbf4a', shirt: '#7a5534', pants: '#4a3a2a', hairStyle: 'horns', height: 1.35, headSize: 1.25 });
  const villager = createCharacter('Aldeano', { shirt: '#c9a227', pants: '#5b4a3a', hairStyle: 'hat', extra: '#a9773f', skin: '#d9a066' });
  const items = defaultItems();
  const I = (n) => items.find((i) => i.name === n).id;

  const entities = [
    createEntity('spawn', { name: 'Inicio', position: at(0, 0) }),
    ...[[4, 3], [-5, 4], [6, -5], [-3, -6], [9, 1]].map(([x, z], i) => createEntity('primitive', {
      name: 'Moneda ' + (i + 1), shape: 'cylinder', color: '#ffcc33', position: at(x, z, 1), rotation: [0, 0, 90], scale: [0.7, 0.12, 0.7],
      collidable: false, scripts: [{ scriptId: 'preset_moneda', params: {} }],
    })),
    createEntity('npc', { name: 'Goblin', characterId: goblin.id, position: at(9, 8), scripts: [{ scriptId: 'preset_enemigo', params: {} }] }),
    createEntity('npc', { name: 'Aldeano', characterId: villager.id, position: at(-4, 2), rotation: [0, 120, 0], scripts: [{ scriptId: 'preset_dialogo', params: {} }] }),
    createEntity('prop', { name: 'Cofre', prop: 'chest', position: at(-8, -3), rotation: [0, 60, 0], scripts: [{ scriptId: 'preset_cofre', params: { objeto: 'Llave dorada' } }] }),
    createEntity('prop', { name: 'Farola', prop: 'lamp', position: at(-6.5, -4.5) }),
    createEntity('prop', { name: 'Muro', prop: 'wall', position: at(-2, -10) }),
    createEntity('prop', { name: 'Muro', prop: 'wall', position: at(2, -10) }),
    createEntity('primitive', { name: 'Puerta', shape: 'box', color: '#7a4f2a', position: at(0, -10, 1), scale: [2, 2, 0.3], scripts: [{ scriptId: 'preset_puerta', params: { llave: 'Llave dorada' } }] }),
    createEntity('trigger', { name: 'Meta', color: '#33d17a', position: at(0, -13, 1), scale: [3, 2, 3], scripts: [{ scriptId: 'preset_meta', params: { minimo: 5 } }] }),
    createEntity('pickup', { name: 'Poción', itemId: I('Poción de vida'), position: at(3, -3) }),
    createEntity('pickup', { name: 'Pico', itemId: I('Pico'), position: at(-2, 6) }),
    createEntity('prop', { name: 'Caja rompible', prop: 'crate', position: at(5, 7), scripts: [{ scriptId: 'preset_rompible', params: { soltar: 'Poción de vida' } }] }),
    ...[[-10, 6], [-12, -2], [10, -8], [15, 9], [-7, 11], [3, 12], [-13, 3]].map(([x, z], i) => createEntity('prop', {
      name: 'Árbol', prop: i % 2 ? 'pine' : 'tree', position: at(x, z), rotation: [0, i * 47, 0],
    })),
    ...[[7, -2], [-9, -8], [11, 10]].map(([x, z]) => createEntity('prop', { name: 'Roca', prop: 'rock', position: at(x, z) })),
  ];

  const gy = (x, z) => Math.max(0, heightAtWorld(world, x, z));
  world.paths = [
    createPath('stone', { name: 'Camino a la puerta', points: [[0, gy(0, 1.5), 1.5], [-1, gy(-1, -3), -3], [0, gy(0, -8.5), -8.5]] }),
    createPath('woodBridge', { name: 'Puente del estanque', points: [[11, gy(11, -7) + 0.1, -7], [11, gy(11, 7) + 0.1, 7]] }),
  ];

  return {
    format: PROJECT_FORMAT,
    version: 1,
    name: 'Mi primer juego',
    world,
    entities,
    characters: [hero, goblin, villager],
    items,
    scripts,
    player: { characterId: hero.id, maxHealth: 100, speed: 5, jump: 8, building: defaultBuilding(), startItems: [{ itemId: I('Espada'), qty: 1 }, { itemId: I('Varita de fuego'), qty: 1 }, { itemId: I('Pico'), qty: 1 }, { itemId: I('Poción de vida'), qty: 2 }] },
  };
}

export function createEmptyProject() {
  const world = createWorld(32, 2);
  world.name = 'Mapa principal';
  const hero = createCharacter('Héroe');
  return {
    format: PROJECT_FORMAT, version: 1, name: 'Nuevo juego', world,
    entities: [createEntity('spawn', { name: 'Inicio', position: [0, 0, 0] })],
    characters: [hero], items: defaultItems(),
    scripts: PRESET_SCRIPTS.map((p) => ({ id: p.id, name: p.name, description: p.description, code: p.code })),
    player: { characterId: hero.id, maxHealth: 100, speed: 5, jump: 8, building: defaultBuilding(), startItems: [] },
  };
}

// Completa campos que falten (proyectos antiguos o editados a mano)
export function migrateProject(p) {
  if (!p || typeof p !== 'object') throw new Error('El archivo no es un proyecto válido');
  if (!p.world || !Array.isArray(p.world.tiles)) throw new Error('El proyecto no contiene un mapa válido');
  p.format = PROJECT_FORMAT;
  p.version ??= 1;
  p.animations ??= [];   // 🎞 biblioteca de animaciones compartida por todos los personajes
  p.name ??= 'Mi juego';
  migrateWorld(p.world);
  p.entities ??= [];
  p.characters ??= [];
  p.items ??= [];
  p.scripts ??= [];
  // plantillas nuevas del motor que aún no están en el proyecto (no toca las que ya tienes)
  for (const ps of PRESET_SCRIPTS) if (!p.scripts.some((x) => x.id === ps.id)) p.scripts.push({ id: ps.id, name: ps.name, description: ps.description, code: ps.code });
  p.models ??= [];
  for (const m of p.models) { m.animFiles ??= []; m.files ??= []; }   // .gltf: .bin y texturas aparte
  // Modelos reutilizables hechos de piezas (se colocan como entidades "composite").
  p.prefabs = Array.isArray(p.prefabs) ? p.prefabs.map((x) => normalizePrefab(x)) : [];
  p.agentChats = Array.isArray(p.agentChats) ? p.agentChats : [];      // chats del Agente IA (por proyecto)
  p.agentChatActive ??= '';
  p.assets ??= {};
  p.sounds ??= [];
  p.modelOverrides ??= {};
  p.audio = { ...defaultAudio(), ...(p.audio || {}) };
  p.audio.events = { ...defaultAudio().events, ...(p.audio.events || {}) };
  p.ui ??= defaultUI(p.name);
  p.ui.hud = { health: true, hotbar: true, counters: true, crosshair: true, touch: true, ...(p.ui.hud || {}) };
  p.ui.screens ??= [];
  // proyectos antiguos: botón de opciones gráficas en la pausa
  const pause = p.ui.screens.find((x) => x.role === 'pause');
  if (pause && !pause.elements.some((e) => e.action === 'options')) {
    const btns = pause.elements.filter((e) => e.type === 'button');
    const last = btns.reduce((m, e) => Math.max(m, e.y), 40);
    const tpl = btns.find((e) => e.action !== 'resume') || btns[0];
    if (tpl) pause.elements.push({ ...tpl, id: uid('uie'), name: 'Opciones gráficas', text: 'Opciones gráficas', action: 'options', target: '', y: Math.min(93, last + 11) });
  }
  // historia: capítulos, misiones, cinemáticas y gatillos
  p.story = migrateStory(p.story);
  p.app = { ...defaultApp(p.name), ...(p.app || {}) };
  p.app.splash = { ...defaultApp(p.name).splash, ...(p.app.splash || {}) };
  p.app.splash.enabled ??= true;   // los juegos lo traen activado salvo que el usuario lo quite
  if (!p.characters.length) p.characters.push(createCharacter('Héroe'));
  p.entities.forEach(migrateEntity);
  p.characters.forEach((c) => { c.params = { ...DEFAULT_CHAR_PARAMS, ...c.params }; c.animations ??= defaultAnimations(); });
  p.items.forEach((i) => { i.parts ??= []; i.stats ??= {}; i.scriptParams ??= {}; });
  p.player ??= {};
  p.player.characterId ??= p.characters[0].id;
  p.player.maxHealth ??= 100;
  p.player.speed ??= 5;
  p.player.jump ??= 8;
  p.player.startItems ??= [];
  p.player.building = { ...defaultBuilding(), ...(p.player.building || {}) };
  return p;
}

function migrateWorld(w) {
  w.name ??= 'Mapa principal';
  w.sky ??= '#8ec9ff';
  w.fog ??= true;
  w.sun ??= 2.4;
  w.ambient ??= 1;
  w.tileSize ??= 2;
  w.size ??= Math.round(Math.sqrt(w.tiles.length));
  w.style ??= 'smooth';
  w.round ??= 0.8;
  w.fade ??= 1.2;
  w.paths ??= [];
  if (!(w._floorTiles instanceof Set)) w._floorTiles = new Set();
  w.mist ??= 0;
  w.showParticleHelpers ??= true;
  // Los ajustes antiguos (charcos y copos) vivían en weather: se migran al tipo
  // correspondiente y el clima se queda solo con la intensidad global y el tipo.
  const legacyWeather = w.weather || null;
  w.weather = { ...defaultWeather(), ...(legacyWeather || {}) };
  w.rainTypes = w.rainTypes ? migrateRainTypes(w.rainTypes, legacyWeather) : defaultRainTypes(legacyWeather);
  w.snowTypes = w.snowTypes ? migrateSnowTypes(w.snowTypes, legacyWeather) : defaultSnowTypes(legacyWeather);
  for (const k of SNOW_LEGACY_FIELDS) delete w.weather[k];
  w.grassOn ??= true;
  w.grassHeight ??= 0.55;
  w.grassBase ??= '#2f7d32';
  w.grassTip ??= '#b7e35a';
}

function migrateEntity(e) {
  e.grips ??= [];
  for (const g of e.grips) {
    g.id ??= uid('grp');
    g.name ??= 'Agarre';
    g.pos = Array.isArray(g.pos) ? g.pos : [0, 0, 0];
    g.hand ??= 'auto';
    g.reach ??= 1.8;
    g.multi ??= true;
    g.trigger ??= '';
    g.endTrigger ??= '';
    g.actions = Array.isArray(g.actions) ? g.actions : [];
    g.railMode ??= 'once';
    g.duration ??= 1.2;
    g.releaseOnEnd ??= true;
    g.releaseDelay ??= 0;
    g.oneShot ??= false;
    g.enabled ??= true;
    g.rail = Array.isArray(g.rail) ? g.rail.map((p) => {
      const q = Array.isArray(p) ? { pos: p } : (p || {});
      q.pos = Array.isArray(q.pos) ? q.pos : [0, 0, 0];
      q.rot = Array.isArray(q.rot) ? q.rot : [0, 0, 0];
      return q;
    }) : [];
  }
  e.id ??= uid('ent');
  e.position ??= [0, 0, 0];
  e.rotation ??= [0, 0, 0];
  e.scale ??= [1, 1, 1];
  e.scripts ??= [];
  e.props ??= { health: 0 };
  e.color ??= '#c8c8c8';
  e.active ??= true;
  e.visible ??= true;
  if (e.type === 'build') {
    e.piece ??= 'wall'; e.material ??= 'wood'; e.breakable ??= true; e.variant ??= '';
  }
  if (e.paint) e.paint = migratePaint(e.paint);
  if (e.type === 'particles') {
    if (e.emitter && !e.emitters) e.emitters = [e.emitter];
    delete e.emitter;
    e.emitters ??= [];
    e.emitters.forEach(ensureEmitter);
  }
}

// ---------- Mapas en JSON ----------
export function mapToJSON(project) {
  return JSON.stringify({
    format: MAP_FORMAT,
    version: 1,
    name: project.world.name || 'Mapa',
    world: project.world,
    entities: project.entities,
  }, null, 2);
}

export function applyMapJSON(project, json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const world = data.world || (Array.isArray(data.tiles) ? data : null);
  if (!world || !Array.isArray(world.tiles)) throw new Error('El archivo no es un mapa válido');
  migrateWorld(world);
  if (data.name) world.name = data.name;
  project.world = world;
  project.entities = (data.entities || []).map((e) => { migrateEntity(e); return e; });
  if (!project.entities.some((e) => e.type === 'spawn')) project.entities.push(createEntity('spawn', { name: 'Inicio', position: [0, Math.max(0, heightAtWorld(world, 0, 0)), 0] }));
  return project;
}
