// Proyecto completo: la Isla de San Borondón (la isla legendaria de Canarias que aparece y desaparece entre la bruma)
import { createWorld, generateTerrain, flattenArea, heightAtWorld, getTile, worldToTile, TILE_TYPES, SB_RAVINE, SB_VOLCANO } from './TerrainSystem.js';
import { createEntity, createCharacter, createItem, defaultItems, defaultBuilding, PROJECT_FORMAT } from './ProjectData.js';
import { createPath } from './PathSystem.js';
import { prefabHouse, prefabHouse2, prefabWatchtower } from './BuildSystem.js';
import { ensureGrassString, setGrassLevel } from './GrassSystem.js';
import { PRESET_SCRIPTS } from './presets.js';
import { newPart } from './ItemBuilder.js';
import { defaultAudio } from './AudioSystem.js';
import { defaultUI, defaultApp } from './UISystem.js';

export function createSanBorondonProject() {
  const world = createWorld(48, 2);
  Object.assign(world, { name: 'Isla de San Borondón', sky: '#cfe2ee', mist: 0.45, sun: 2.7, ambient: 1.1, round: 0.9, fade: 1.4, grassHeight: 0.6 });
  generateTerrain(world, 'sanborondon', 3);

  // Explanadas: pueblo, ermita y torre
  const village = flattenArea(world, -34, 0, -10, 30, { type: 'grass' });
  const chapel = flattenArea(world, -34, -10, -22, 0, { level: village, feather: 2 });
  const towerPad = flattenArea(world, 12, 8, 28, 22, { feather: 3 });
  const H = (lv) => lv * 0.5;
  const gy = (x, z) => Math.max(0, heightAtWorld(world, x, z));

  // Costa al sur del pueblo para el muelle
  let coastZ = null;
  for (let z = 30; z < 47; z += 1) {
    const t = getTile(world, worldToTile(world, -22, z).ix, worldToTile(world, -22, z).iz);
    if (t && TILE_TYPES[t.t]?.liquid) { coastZ = z; break; }
  }
  coastZ ??= 44;

  // ---------- Personajes y objetos ----------
  const hero = createCharacter('Explorador', { shirt: '#2f6b8a', pants: '#3b3226', accessory: 'backpack', hairStyle: 'short' });
  const villager = createCharacter('Aldeano', { shirt: '#e8dcc0', pants: '#4a3a2a', hairStyle: 'hat', extra: '#c9a227', skin: '#c98e5a' });
  const fisher = createCharacter('Pescador', { shirt: '#3b6fd8', pants: '#2d2d3a', hairStyle: 'hat', extra: '#e8dcc0', skin: '#b97a4a' });
  const pirate = createCharacter('Pirata', { shirt: '#8a1f1f', pants: '#1f1f24', hairStyle: 'hat', extra: '#1f1f24', skin: '#d9a066', height: 1.75 });
  const items = defaultItems();
  items.push(createItem('tool', { name: 'Catalejo', subtype: 'other', description: 'Para ver San Borondón a lo lejos.', parts: [
    newPart({ shape: 'cylinder', size: [0.09, 0.45, 0.09], pos: [0, 0.2, 0], color: '#c9a227', metal: true }),
    newPart({ shape: 'cylinder', size: [0.07, 0.25, 0.07], pos: [0, 0.5, 0], color: '#8a6a3a', metal: true }),
  ] }));
  const I = (n) => items.find((i) => i.name === n).id;
  const scripts = PRESET_SCRIPTS.map((p) => ({ id: p.id, name: p.name, description: p.description, code: p.code }));

  const E = [];
  const add = (type, o) => { const e = createEntity(type, o); E.push(e); return e; };

  // ---------- Construcciones modulares ----------
  const vy = H(village), ty = H(towerPad), cy = H(chapel);
  const builds = [
    ...prefabHouse(-28, vy, 12, { rot: 90, wall: 'plaster', roof: 'tile', name: 'Casa del pozo · ' }),
    ...prefabHouse(-28, vy, 24, { rot: 90, wall: 'plaster', roof: 'tile', name: 'Casa de la palmera · ' }),
    ...prefabHouse2(-16, vy, 12, { rot: -90, wall: 'plaster', roof: 'tile', name: 'Casa del balcón · ' }),
    ...prefabHouse(-16, vy, 24, { rot: -90, wall: 'volcanic', roof: 'tile', name: 'Casa de piedra · ' }),
    ...prefabHouse(-28, cy, -4, { rot: 0, wall: 'plaster', roof: 'tile', floor: 'volcanic', breakable: false, name: 'Ermita (irrompible) · ' }),
    ...prefabWatchtower(20, ty, 16, { rot: 0, material: 'wood', roof: 'tile', name: 'Torre · ' }),
  ];
  for (const b of builds) add('build', b);

  // La hierba no crece bajo los suelos construidos
  ensureGrassString(world);
  for (const b of builds) {
    if (b.piece !== 'floor' || b.position[1] > 6) continue;
    for (const dx of [-1.5, -0.5, 0.5, 1.5]) for (const dz of [-1.5, -0.5, 0.5, 1.5]) {
      const { ix, iz } = worldToTile(world, b.position[0] + dx, b.position[2] + dz);
      if (ix >= 0 && iz >= 0 && ix < world.size && iz < world.size) setGrassLevel(world, iz * world.size + ix, 0);
    }
  }

  // ---------- Caminos, muelle y puente ----------
  const pierY = 0.6;
  world.paths = [
    createPath('woodBridge', { name: 'Muelle', width: 3, points: [[-22, gy(-22, coastZ - 3) + 0.1, coastZ - 3], [-22, pierY, coastZ + 4], [-22, pierY, coastZ + 12]] }),
    coastZ > 36
      ? createPath('dirt', { name: 'Camino del puerto', points: [[-22, gy(-22, coastZ - 3), coastZ - 3], [-22, gy(-22, (coastZ + 26) / 2), (coastZ + 26) / 2], [-22, vy, 29]] })
      : null,
    createPath('stone', { name: 'Calle Real', width: 3.4, points: [[-22, gy(-22, Math.min(29, coastZ - 3)), Math.min(29, coastZ - 3)], [-22, vy, 18], [-22, vy, 2]] }),
    createPath('stone', { name: 'Calle de la ermita', points: [[-22, vy, 2], [-26, vy, 1.5], [-30, cy, 0.8]] }),
    createPath('stone', { name: 'Calle del barranco', points: [[-21, vy, 18], [-14, vy, 18], [-9, gy(-9, 18), 18]] }),
    createPath('stoneBridge', { name: 'Puente del barranco', points: [[-9, gy(-9, 18) + 0.15, 18], [11, gy(11, 18) + 0.15, 18]] }),
    createPath('gravel', { name: 'Sendero de la torre', points: [[11, gy(11, 18), 18], [14, gy(14, 12), 12], [17, ty, 10]] }),
    createPath('gravel', { name: 'Sendero del volcán', points: [[24, ty, 8], [18, gy(18, 0), 0], [14, gy(14, -6), -6], [10.5, gy(10.5, -10), -10]] }),
  ].filter(Boolean);

  // ---------- Personajes, objetos y lógica ----------
  add('spawn', { name: 'Inicio (muelle)', position: [-22, gy(-22, coastZ - 4), coastZ - 4], rotation: [0, 180, 0] });
  add('npc', { name: 'Pescador', characterId: fisher.id, position: [-19.5, gy(-19.5, coastZ - 4), coastZ - 4], rotation: [0, -90, 0], scripts: [{ scriptId: 'preset_dialogo', params: { lineas: '¡Bienvenido a San Borondón, la isla que aparece y desaparece entre la bruma!|Solo se deja ver unos pocos días al año...|Busca 6 conchas sagradas y sube al lago del cráter.' } }] });
  add('npc', { name: 'Aldeano', characterId: villager.id, position: [-21, vy, 14], rotation: [0, 90, 0], scripts: [{ scriptId: 'preset_dialogo', params: { lineas: 'La torre de vigilancia está al otro lado del barranco.|Con el pico sacas madera y piedra. Construye con Z, X, C y V.|Las casas se pueden romper... ¡pero la ermita no!' } }] });
  for (const [x, z] of [[14, -2], [6, 2], [24, 26], [-2, -18]]) {
    if (gy(x, z) > 0.2) add('npc', { name: 'Pirata', characterId: pirate.id, position: [x, gy(x, z), z], scripts: [{ scriptId: 'preset_enemigo', params: { vida: 50, recompensa: 'Puntos', valor: 25 } }] });
  }
  add('prop', { name: 'Cofre del vigía', prop: 'chest', position: [22, ty + 12, 14], rotation: [0, -90, 0], scripts: [{ scriptId: 'preset_cofre', params: { objeto: 'Catalejo' } }] });
  add('prop', { name: 'Cofre del pueblo', prop: 'chest', position: [-24.5, vy, 26], rotation: [0, 90, 0], scripts: [{ scriptId: 'preset_cofre', params: { objeto: 'Poción de vida', cantidad: 2 } }] });
  const lake = SB_VOLCANO;
  add('trigger', { name: 'Corazón de San Borondón', color: '#58d0ff', position: [lake[0], gy(lake[0], lake[1]) + 1, lake[1]], scale: [5, 3, 5], scripts: [{ scriptId: 'preset_meta', params: { contador: 'Conchas', minimo: 6, mensaje: '¡Has descubierto el corazón de San Borondón!' } }] });
  let shells = 0;
  for (const [x, z] of [[-26, -12], [-12, 4], [-4, 30], [14, 28], [26, 10], [18, -6], [-8, -20], [30, -4], [-36, 10], [0, -28], [4, 36], [-18, 34], [-38, -6], [34, 14]]) {
    if (shells >= 8 || gy(x, z) <= 0.05) continue;
    add('primitive', { name: 'Concha sagrada', shape: 'sphere', color: '#f7c6d6', position: [x, gy(x, z) + 0.6, z], scale: [0.55, 0.3, 0.55], collidable: false, scripts: [{ scriptId: 'preset_moneda', params: { contador: 'Conchas', valor: 1 } }, { scriptId: 'preset_flotar', params: { altura: 0.15 } }] });
    shells++;
  }
  add('prop', { name: 'Drago milenario', prop: 'drago', position: [-22, vy, 6], scale: [1.4, 1.4, 1.4] });
  for (const z of [10, 22]) add('prop', { name: 'Farola', prop: 'lamp', position: [-20.2, vy, z] });
  add('prop', { name: 'Barril', prop: 'barrel', position: [-24.6, vy, 17] });
  add('prop', { name: 'Caja', prop: 'crate', position: [-24.6, vy, 19], scripts: [{ scriptId: 'preset_rompible', params: { soltar: 'Poción de vida' } }] });

  // ---------- Vegetación y rocas repartidas ----------
  const avoid = [[-36, -12, -8, 32], [10, 6, 30, 24]];
  const nearPath = (x, z) => world.paths.some((p) => p.points.some(([px, , pz], i) => {
    const q = p.points[i + 1];
    if (!q) return Math.hypot(x - px, z - pz) < 4;
    const dx = q[0] - px, dz = q[2] - pz, L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - px) * dx + (z - pz) * dz) / L));
    return Math.hypot(x - px - dx * t, z - pz - dz * t) < (p.width || 2) + 2;
  }));
  let seed = 99;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < world.tiles.length; i++) {
    const t = world.tiles[i];
    const x = -48 + ((i % 48) + 0.5) * 2 + (rnd() - 0.5), z = -48 + (((i / 48) | 0) + 0.5) * 2 + (rnd() - 0.5);
    if (avoid.some(([a, b, c, d]) => x > a && x < c && z > b && z < d) || nearPath(x, z)) continue;
    const r = rnd(), y = heightAtWorld(world, x, z);
    let prop = null;
    if ((t.t === 'sand' || t.t === 'blacksand') && t.h >= 0 && r < 0.07) prop = 'palm';
    else if (t.t === 'grass' && t.h >= 5 && t.h <= 14 && r < 0.1) prop = 'pine';
    else if (t.t === 'grass' && t.h < 5 && r < 0.045) prop = r < 0.012 ? 'drago' : 'tree';
    else if (t.t === 'grass' && r < 0.07) prop = 'bush';
    else if ((t.t === 'volcanic' || t.t === 'picon' || t.t === 'stone') && r < 0.05) prop = r < 0.015 ? 'bigrock' : 'rock';
    if (prop && isFinite(y)) add('prop', { name: prop === 'palm' ? 'Palmera' : prop === 'pine' ? 'Pino canario' : prop === 'drago' ? 'Drago' : prop === 'bush' ? 'Arbusto' : 'Roca', prop, position: [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)], rotation: [0, Math.round(rnd() * 360), 0] });
  }

  const B = defaultBuilding();
  const audio = { ...defaultAudio(), music: 'b_m_borondon' };
  const app = defaultApp('Isla de San Borondón');
  Object.assign(app.splash, { bg: '#cfe2ee', textColor: '#1f4f6b', text: 'Isla de San Borondón' });
  app.iconBg = '#2f6b8a';
  app.iconText = 'SB';
  const ui = defaultUI('Isla de San Borondón');
  ui.screens[0].bg = '#1f4f6b';
  ui.screens[0].elements[1].text = 'La isla que aparece y desaparece entre la bruma';
  return {
    format: PROJECT_FORMAT,
    version: 1,
    name: 'Isla de San Borondón',
    world,
    entities: E,
    characters: [hero, villager, fisher, pirate],
    items,
    scripts,
    audio,
    ui,
    app,
    sounds: [],
    player: { characterId: hero.id, maxHealth: 100, speed: 5.5, jump: 8.5, building: B, startItems: [{ itemId: I('Espada'), qty: 1 }, { itemId: I('Pico'), qty: 1 }, { itemId: I('Varita de fuego'), qty: 1 }, { itemId: I('Poción de vida'), qty: 2 }] },
  };
}
