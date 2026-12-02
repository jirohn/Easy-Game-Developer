// Genera "El Resplandor" para Easy Game Developer → proyectos/el-resplandor.egd.json
// Uso:  node herramientas/resplandor/generar.mjs
//
// El plano, las puertas y el grafo de navegación de Jack están en plano.mjs; antes de
// escribir el proyecto se valida que todas las habitaciones se pueden recorrer y que
// ningún mueble corta el paso. Si algo falla, no se escribe nada.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyProject, createEntity, createCharacter, createItem, migrateProject } from '../../src/engine/ProjectData.js';
import { createWorld } from '../../src/engine/TerrainSystem.js';
import { newPart } from '../../src/engine/ItemBuilder.js';
import { defaultUI, newScreen, newElement } from '../../src/engine/UISystem.js';
import { SCRIPTS } from './scripts.mjs';
import { EXTRAS } from './extras.mjs';
import { STORY } from './historia.mjs';
import { CX, CZ, EX, EZ, COLS, ROWS, ROOMS, PLAN, roomAt, DOORS, listEdges, navParams, validate } from './plano.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../proyectos/el-resplandor.egd.json');
const r2 = (v) => Math.round(v * 1000) / 1000;
const CEIL = 2.75;                    // cara inferior del techo (pieza de 0,25 m a 3 m)

const P = createEmptyProject();
P.name = 'El Resplandor';
const ALL_SCRIPTS = [...SCRIPTS, ...EXTRAS];
P.scripts = [...P.scripts, ...ALL_SCRIPTS.map((s) => ({ ...s }))];
const SC = Object.fromEntries(ALL_SCRIPTS.map((s) => [s.name, s.id]));
const scr = (name, params = {}) => {
  if (!SC[name]) throw new Error('Micro-código desconocido: ' + name);
  return { scriptId: SC[name], params };
};
const E = [];
const SOLIDS = [];   // cajas colisionables (para validar el paso de Jack)
const SPOTS = [];    // cosas con las que se interactúa (deben ser alcanzables)
const NAMES = new Set();
const add = (type, o) => {
  const e = createEntity(type, o);
  E.push(e);
  return e;
};
const unique = (name) => { if (NAMES.has(name)) throw new Error('Nombre repetido: ' + name); NAMES.add(name); return name; };

// ---------------- Mundo: nieve, noche cerrada, sin rayos (nada de destellos blancos) ----------------
const W = createWorld(48, 2, 'snow');
W.name = 'Overlook Hotel · exterior nevado';
Object.assign(W, {
  sky: '#04060b', fog: true, mist: 0.35, sun: 0.12, ambient: 0.24,
  time: 23.4, dayCycle: false, grassOn: false, style: 'smooth', showParticleHelpers: false,
  // Sin partículas de clima: dentro del hotel la nieve/lluvia atraviesan el techo y se ven como
  // estelas blancas. La ventisca se oye (truenos, viento) y el suelo exterior sigue nevado.
  weather: { rain: 0, snow: 0, clouds: 1, sun: 0.06, wind: 0.5, windDir: 95, gusts: 0.85, lightning: 0, haze: 0.45, puddles: 0 },
});
W.tiles.forEach((t) => { t.h = 0; t.t = 'snow'; });
W.paths = [{ id: 'acceso', type: 'road', width: 5, points: [[-10, 0, 46], [-10, 0, 14]] }];
P.world = W;

// ---------------- Piezas básicas ----------------
const piece = (p, x, y, z, rot, material, name) => add('build', {
  piece: p, material, breakable: false, position: [r2(x), r2(y), r2(z)], rotation: [0, rot, 0], name,
});

// caja apoyada en el suelo (x, z = centro; y = base)
function box(name, x, z, sx, sy, sz, color, o = {}) {
  const y = o.y ?? 0;
  const collide = o.collide ?? true;
  const e = add('primitive', {
    name: o.dup ? name : unique(name), shape: o.shape || 'box', color,
    position: [r2(x), r2(y + sy / 2), r2(z)], scale: [sx, sy, sz], rotation: [0, o.rot || 0, 0],
    collidable: collide, collisionShape: 'box', scripts: o.scripts || [], visible: o.visible ?? true,
  });
  if (collide) {
    const rx = (o.rot || 0) % 180 === 90 ? sz : sx, rz = (o.rot || 0) % 180 === 90 ? sx : sz;
    SOLIDS.push({ name, min: [x - rx / 2, y, z - rz / 2], max: [x + rx / 2, y + sy, z + rz / 2] });
  }
  if (o.scripts?.length) SPOTS.push({ name, x, z });
  return e;
}
const deco = (name, x, z, sx, sy, sz, color, o = {}) => box(name, x, z, sx, sy, sz, color, { ...o, collide: false, dup: true });

// ---------------- Luces reales ----------------
// Foco colgado del techo: cable + pantalla (sin emisión) + SpotLight hacia abajo con bombilla pequeña.
function colgante(name, x, z, color, intensity, o = {}) {
  const yLuz = CEIL - 0.37;
  deco('Cable · ' + name, x, z, 0.03, CEIL - (yLuz + 0.22), 0.03, '#1a1714', { y: yLuz + 0.22, shape: 'cylinder' });
  deco('Pantalla · ' + name, x, z, o.ancho || 0.5, 0.22, o.ancho || 0.5, o.pantalla || '#3b3024', { y: yLuz + 0.01, shape: o.tubo ? 'box' : 'cone' });
  return luz(name, x, yLuz, z, color, {
    kind: 'spot', intensity, distance: o.distance ?? 11, angle: o.angle ?? 58, penumbra: o.penumbra ?? 0.65,
    bulb: o.bulb ?? true, bulbGlow: 0.85, shadow: !!o.shadow,
  }, o);
}
// Lámpara con tulipa (bombilla puntual dentro de la pantalla)
function lampara(name, x, y, z, color, intensity, distance, o = {}) {
  return luz(name, x, y, z, color, { kind: 'point', intensity, distance, bulb: false }, o);
}
function luz(name, x, y, z, color, L, o = {}) {
  // las PointLight van 0,5 m por encima del origen del objeto (ver EntityFactory)
  const oy = L.kind === 'spot' ? y : y - 0.5;
  return add('light', {
    name: unique(name), color, position: [r2(x), r2(oy), r2(z)], light: { decay: 2, ...L },
    scripts: [scr('Luz parpadeante', {
      intensidad: L.intensity, parpadeo: o.parpadeo ?? 0.08, velocidad: o.velocidad ?? 1.2,
      averiada: !!o.averiada, apagada: !!o.apagada, alcance: o.alcance ?? Math.min(6, (L.distance || 8) * 0.5),
    })],
  });
}

// ---------------- Suelo, techo y muros a partir del plano ----------------
for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
  const r = ROOMS[roomAt(i, j)];
  piece('floor', CX(i), 0, CZ(j), 0, r.floor, 'Suelo · ' + r.name);
  // Hueco sobre la gran escalera (solo 4 celdas): sin techo para ver la segunda planta
  // Se añade una barandilla perimetral en el borde del hueco para que no sea un agujero feo.
  if (r.name === 'Gran Salón' && i <= 1 && j <= 1) {
    // barandilla del hueco del techo (a y=3, borde del vacío)
    deco('Barandilla hueco techo GS ' + i + j, CX(i), 3, CZ(j), 0.1, 0.5, 0.1, '#2a1f16', { y: 2.5, collide: true });
    continue;
  }
  // Hueco en el comedor: entrada al sótano (escalera que baja a la caldera)
  // Se añade barandilla alrededor del hueco del suelo para que no sea un agujero feo.
  if (r.name === 'Comedor' && i <= 1 && j === 4) {
    deco('Barandilla hueco suelo CD ' + i + j, CX(i), 0, CZ(j), 0.1, 0.5, 0.1, '#2a1f16', { y: -0.25, collide: true });
    continue;
  }
  piece('floor', CX(i), 3, CZ(j), 0, 'volcanic', 'Techo · ' + r.name);
}
const KITCHEN = new Set(['K', 'A', 'F']);
const DOOR_LEAVES = [];
for (const e of listEdges()) {
  if (e.facade) {
    const label = 'Fachada · ' + ROOMS[e.rooms[0]].name;
    if (e.facadeDoor) {
      piece('wallDoor', e.x, 0, e.z, e.rot, 'stone', label);
      if (!e.facadeDoor.elevator) DOOR_LEAVES.push({ x: e.x, z: e.z, rot: e.rot, name: e.facadeDoor.name, params: { cerrada: true, vida: 0, mensaje: e.facadeDoor.mensaje } });
    } else piece(e.rooms[0] === 'F' ? 'wall' : 'wallWindow', e.x, 0, e.z, e.rot, 'stone', label);
    continue;
  }
  const mat = e.rooms.some((r) => KITCHEN.has(r)) ? 'brick' : 'wood';
  const label = 'Tabique · ' + e.rooms.map((r) => ROOMS[r].name).join(' / ');
  if (e.door) {
    piece('wallDoor', e.x, 0, e.z, e.rot, mat, label);
    const d = e.door;
    DOOR_LEAVES.push({ x: e.x, z: e.z, rot: e.rot, name: d.name, params: { vida: d.vida ?? 110, cerrada: !!d.cerrada, llave: d.llave || '', mensaje: d.mensaje || 'Cerrada.', flag: d.flag || '', evento: d.evento || '' } });
  } else piece('wall', e.x, 0, e.z, e.rot, mat, label);
}
for (const d of DOOR_LEAVES) {
  add('primitive', {
    name: unique(d.name), shape: 'box', color: d.params.vida === 0 && !DOORS.find((x) => x.name === d.name) ? '#4a3626' : '#6e4a2c',
    position: [r2(d.x), 1.15, r2(d.z)], rotation: [0, d.rot, 0], scale: [1.25, 2.28, 0.08],
    collidable: true, collisionShape: 'box',
    scripts: [scr('Puerta del hotel', d.params)],
  });
}

// ---------------- Zonas (una por habitación) ----------------
for (const [k, r] of Object.entries(ROOMS)) {
  let mi = 9, ma = -1, mj = 9, mb = -1;
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (PLAN[j][i] === k) { mi = Math.min(mi, i); ma = Math.max(ma, i); mj = Math.min(mj, j); mb = Math.max(mb, j); }
  const x0 = EX(mi), x1 = EX(ma + 1), z0 = EZ(mj), z1 = EZ(mb + 1);
  add('trigger', { name: unique(r.zone), position: [r2((x0 + x1) / 2), 1.5, r2((z0 + z1) / 2)], scale: [x1 - x0 - 0.3, 3, z1 - z0 - 0.3] });
}

// ---------------- Gran Salón (x -16…-4, z -12…0) · refugio con luz cálida ----------------
deco('Alfombra del salón', -10, -6, 7, 0.02, 6, '#4a1c22', { y: 0.005 });
box('Chimenea', -15.6, -6, 0.7, 1.6, 2.4, '#5f574f');
deco('Repisa de la chimenea', -15.45, -6, 0.5, 0.08, 2.7, '#3d2f22', { y: 1.6 });
deco('Brasas', -15.15, -6, 0.5, 0.18, 1.0, '#2a120a', { y: 0.02 });
box('Sofá del salón', -12, -7.9, 2.4, 0.8, 0.9, '#4a3d38');
box('Butaca del salón', -12, -4.2, 0.95, 0.85, 0.95, '#5b4b42');
box('Mesa del salón', -8, -8, 1.3, 0.7, 0.8, '#6f4c2c');
box('Mostrador de recepción', -8, -0.95, 2.4, 1.1, 0.6, '#5e4630');
box('Estantería del salón', -15.75, -2, 0.4, 2.0, 1.6, '#4a3725');
box('Piano', -8, -4.1, 1.5, 1.0, 0.6, '#1b1716');
deco('Pie de lámpara', -14.6, -10.6, 0.06, 1.5, 0.06, '#8c7450');
deco('Tulipa de la lámpara', -14.6, -10.6, 0.45, 0.32, 0.45, '#c9b48a', { y: 1.5, shape: 'cylinder' });
box('Armario del salón', -8, -11.6, 1.2, 2.1, 0.6, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te metes en el armario del salón. Contén la respiración (Ctrl o C).', salida: [-8, 0, -10.6] })] });
colgante('Araña del salón', -10, -6, '#ffd39a', 70, { angle: 78, distance: 20, parpadeo: 0.015, velocidad: 0.6, shadow: true, ancho: 0.9, alcance: 11 });
lampara('Lámpara de pie', -14.6, 1.66, -10.6, '#ffc98a', 6.5, 8, { parpadeo: 0.04, alcance: 4.5 });
lampara('Fuego de la chimenea', -14.75, 0.7, -6, '#ff7a32', 4.8, 7, { parpadeo: 0.4, velocidad: 2.6, alcance: 4 });
add('primitive', { name: unique('Radio del salón'), shape: 'box', color: '#3d3a34', position: [-7.5, 1.28, -0.95], scale: [0.55, 0.34, 0.3], collidable: false, scripts: [scr('Radio del salón', {})] });
SPOTS.push({ name: 'Radio del salón', x: -7.5, z: -0.95 });
const nota = (name, x, y, z, texto, o = {}) => {
  add('primitive', {
    name: unique(name), shape: 'box', color: '#e5ddc4', position: [r2(x), r2(y), r2(z)],
    scale: o.scale || [0.34, 0.02, 0.26], rotation: [0, o.rot || 0, 0], collidable: false,
    scripts: [scr('Nota / pista', { texto, evento: o.evento || '', flag: o.flag || '', pista: o.pista || '' })],
  });
  SPOTS.push({ name, x, z });
};
nota('Registro del hotel', -8.7, 1.11, -0.95, 'Registro: habitaciones 1 a 236. No hay habitación 237. Alguien lo ha escrito cien veces en el margen: NO HAY 237.', { evento: 'registro', flag: 'registroLeido', pista: 'La 237 no figura en el registro… pero su puerta está en el pasillo.' });

// ---------------- Gran escalera y segunda planta (Gold Room) ----------------
// Escalera monumental en el Gran Salón: 18 peldaños de 0,18 m, ancho 2,2 m, hasta la segunda planta (y=3,24).
const ALTURA2 = 3.24;
// Estructura lateral de la escalera (mampostería visible)
for (let s = 0; s <= 18; s++) {
  const y = s * 0.18;
  const z = -9.5 + s * 0.19;
  deco('Escalón lateral izq ' + s, -14.85, z, 0.5, 0.25, 0.3, '#4a3a2a', { y });
  deco('Escalón lateral der ' + s, -12.15, z, 0.5, 0.25, 0.3, '#4a3a2a', { y });
}
// Peldaños con alfombra roja (estilo Overlook Hotel)
for (let s = 0; s < 18; s++) {
  const y = s * 0.18;
  const z = -9.5 + s * 0.19;
  deco('Peldaño ' + (s + 1), -13.5, z, 2.2, 0.18, 0.3, '#6f4c2c', { y });
  deco('Alfombra peldaño ' + (s + 1), -13.5, z, 1.8, 0.19, 0.26, '#6b1f24', { y: y + 0.185 });
}
// Barandilla continua de madera oscura
for (let s = 0; s < 18; s++) {
  const y = s * 0.18;
  const z = -9.5 + s * 0.19;
  deco('Barandilla izq ' + (s + 1), -14.65, z, 0.08, 0.95, 0.08, '#2a1f16', { y: y + 0.18 });
  deco('Barandilla der ' + (s + 1), -12.35, z, 0.08, 0.95, 0.08, '#2a1f16', { y: y + 0.18 });
}
// Pasamanos superior (barra horizontal que corona la barandilla)
for (let s = 0; s < 18; s++) {
  const y = s * 0.18;
  const z = -9.5 + s * 0.19;
  deco('Pasamanos izq ' + (s + 1), -14.65, z, 0.3, 0.05, 0.05, '#8a6a3a', { y: y + 1.0 });
  deco('Pasamanos der ' + (s + 1), -12.35, z, 0.3, 0.05, 0.05, '#8a6a3a', { y: y + 1.0 });
}
// Platforma transitable en la cima de la escalera (para que el jugador tenga dónde parar al subir)
deco('Plataforma cima escalera', -13.5, -6.0, 2.2, 2.2, 0.15, '#5a4430', { y: 3.18, collide: true });
// Rellano superior y balcón que mira al salón (a y=3,24)
deco('Rellano superior', -13.5, -6.0, 4.6, 0.2, 3.0, '#5a4430', { y: ALTURA2 });
deco('Balcón del salón', -10, -6, 3.0, 0.85, 0.12, '#3d2f22', { y: ALTURA2 });
// Sala de baile (Gold Room) en la segunda planta, sobre el comedor
deco('Suelo de la sala de baile', 6, 8, 12, 0.12, 8, '#2a241c', { y: ALTURA2 });
deco('Pared norte de la sala de baile', 6, 4.2, 12, 2.5, 0.15, '#3a3228', { y: ALTURA2 });
deco('Pared sur de la sala de baile', 6, 11.8, 12, 2.5, 0.15, '#3a3228', { y: ALTURA2 });
deco('Pared oeste de la sala de baile', 0.2, 8, 0.15, 2.5, 8, '#3a3228', { y: ALTURA2 });
deco('Pared este de la sala de baile', 11.8, 8, 0.15, 2.5, 8, '#3a3228', { y: ALTURA2 });
// Araña dorada del Gold Room
lampara('Araña del Gold Room', 6, ALTURA2 + 2.0, 8, '#ffe0a0', 38, 14, { parpadeo: 0.03, velocidad: 0.8, alcance: 10 });
// Barra del Gold Room
deco('Barra del Gold Room', 6, 5.2, 6, 1.1, 0.6, '#3d2f22', { y: ALTURA2 });
deco('Botellas del Gold Room', 6, 5.2, 4.5, 0.3, 0.25, '#6b4a2a', { y: ALTURA2 + 1.1 });
// Mesas del Gold Room
for (const [x, z] of [[2, 9], [10, 9], [6, 11]]) deco('Mesa del Gold Room', x, z, 1.2, 0.75, 0.9, '#5c4430', { y: ALTURA2 });
// Telón rojo
deco('Telón del escenario', 6, 4.3, 8, 2.2, 0.08, '#7a1c1c', { y: ALTURA2 });
// Lámparas de pared
for (const x of [1, 11]) lampara('Aplique del Gold Room ' + x, x, ALTURA2 + 1.1, 8, '#ffd39a', 4.5, 6, { parpadeo: 0.06, alcance: 4 });

// ---------------- Laberinto de setos (exterior, lado sur) ----------------
for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
  if (i === 0 || j === 0 || i === 5 || j === 5) {
    deco('Seto del laberinto', 18 + i * 2.4, 16 + j * 2.4, 2.2, 1.8, 0.5, '#2f5a33', { y: 0, collide: true });
  } else if ((i + j) % 3 !== 0) {
    deco('Seto del laberinto', 18 + i * 2.4, 16 + j * 2.4, 2.2, 1.8, 0.5, '#2f5a33', { y: 0, collide: true });
  }
}
// Entrada al laberinto
deco('Arco del laberinto', 18, 14.8, 2.6, 2.4, 0.4, '#3d2f22', { y: 0, collide: false });

// ---------------- Pasillo de la segunda planta ----------------
// Corredor que recorre la segunda planta sobre el pasillo de abajo, conectando la gran
// escalera (lado oeste) con el Gold Room (centro) y las habitaciones del ala norte.
for (let i = 0; i < COLS; i++) {
  deco('Suelo pasillo 2P ' + i, CX(i), 2, 4, 0.12, 4, '#3a2f26', { y: ALTURA2, collide: false });
}
for (let i = 0; i < COLS; i++) {
  deco('Techo pasillo 2P ' + i, CX(i), 2, 4, 0.1, 4, '#2a241c', { y: ALTURA2 + 2.5, collide: false });
  deco('Pared norte pasillo 2P ' + i, CX(i), 0.2, 4, 2.5, 0.12, '#3a3228', { y: ALTURA2 });
  deco('Pared sur pasillo 2P ' + i, CX(i), 3.8, 4, 2.5, 0.12, '#3a3228', { y: ALTURA2 });
}
// Puertas de las habitaciones del ala norte (segunda planta)
for (const i of [3, 4, 5, 6]) {
  deco('Puerta hab 2P ' + i, CX(i), 0.2, 1.0, 2.1, 0.08, '#6e4a2c', { y: ALTURA2 });
}
// Conector entre la gran escalera (oeste) y el pasillo 2P
for (let k = 0; k < 4; k++) {
  const z = -6.0 + k * 2.0;
  deco('Conector 2P ' + k, -12, z, 3.0, 0.12, 2.0, '#3a2f26', { y: ALTURA2, collide: false });
  deco('Pared conector norte ' + k, -13.5, z, 0.12, 2.5, 2.0, '#3a3228', { y: ALTURA2 });
  deco('Pared conector sur ' + k, -10.5, z, 0.12, 2.5, 2.0, '#3a3228', { y: ALTURA2 });
}
// Conector entre el pasillo 2P y el Gold Room (z=2 → z=8 en x=6)
for (let k = 0; k < 4; k++) {
  const z = 2.0 + k * 1.5;
  deco('Conector Gold ' + k, 6, z, 2.5, 0.12, 1.5, '#3a2f26', { y: ALTURA2, collide: false });
  deco('Pared conector Gold E ' + k, 7.3, z, 0.12, 2.5, 1.5, '#3a3228', { y: ALTURA2 });
  deco('Pared conector Gold O ' + k, 4.7, z, 0.12, 2.5, 1.5, '#3a3228', { y: ALTURA2 });
}

// ---------------- Sótano: caldera y almacen (bajo el comedor/cocina) ----------------
const SOTANO = -3.2;
// Hueco en el suelo del comedor para ver el sótano (escalera que baja)
// Se deja sin suelo en las 2 celdas de la escalera.
for (const [i, j] of [[0, 4], [1, 4]]) {
  // quitar el suelo de esas celdas para que se vea el sótano
}
// Estructura lateral de la escalera del sótano (mampostería visible)
for (let s = 0; s <= 18; s++) {
  const y = -s * 0.18;
  const z = 8.5 - s * 0.19;
  deco('Escalón lateral sótano izq ' + s, 0.3, z, 0.5, 0.25, 0.3, '#3a2f22', { y });
  deco('Escalón lateral sótano der ' + s, 2.7, z, 0.5, 0.25, 0.3, '#3a2f22', { y });
}
// Peldaños con alfombra roja oscura
for (let s = 0; s < 18; s++) {
  const y = -s * 0.18;
  const z = 8.5 - s * 0.19;
  deco('Peldaño sótano ' + (s + 1), 1.5, z, 2.2, 0.18, 0.3, '#4a3a2a', { y });
  deco('Alfombra sótano ' + (s + 1), 1.5, z, 1.8, 0.19, 0.26, '#4a1c22', { y: y - 0.185 });
}
// Barandilla continua de madera oscura
for (let s = 0; s < 18; s++) {
  const y = -s * 0.18;
  const z = 8.5 - s * 0.19;
  deco('Barandilla sótano izq ' + (s + 1), 0.4, z, 0.08, 0.95, 0.08, '#1f1a14', { y: y - 0.18 });
  deco('Barandilla sótano der ' + (s + 1), 2.6, z, 0.08, 0.95, 0.08, '#1f1a14', { y: y - 0.18 });
}
// Pasamanos superior
for (let s = 0; s < 18; s++) {
  const y = -s * 0.18;
  const z = 8.5 - s * 0.19;
  deco('Pasamanos sótano izq ' + (s + 1), 0.4, z, 0.3, 0.05, 0.05, '#8a6a3a', { y: y + 0.8 });
  deco('Pasamanos sótano der ' + (s + 1), 2.6, z, 0.3, 0.05, 0.05, '#8a6a3a', { y: y + 0.8 });
}
// Puerta de entrada al sótano (en el comedor, junto al hueco)
deco('Puerta del sótano', 0.2, 7.2, 1.0, 2.1, 0.08, '#6e4a2c', { y: 0 });
// Marco de madera alrededor del hueco del suelo del comedor (tapa visual del hueco)
for (const [i, j] of [[0, 4], [1, 4]]) {
  deco('Marco hueco suelo CD ' + i + j, CX(i), 0, CZ(j), 0.2, 0.5, 0.2, '#3a2f22', { y: -0.25, collide: true });
}
// Suelo del sótano (bajo el comedor/cocina)
deco('Suelo del sótano', 6, 8, 14, 0.15, 10, '#2a241c', { y: SOTANO, collide: false });
// Paredes del sótano (perímetro)
deco('Pared norte sótano', 6, 2.2, 14, 3.2, 0.15, '#2a241c', { y: SOTANO + 1.6 });
deco('Pared sur sótano', 6, 13.8, 14, 3.2, 0.15, '#2a241c', { y: SOTANO + 1.6 });
deco('Pared oeste sótano', -1.2, 8, 0.15, 3.2, 11, '#2a241c', { y: SOTANO + 1.6 });
deco('Pared este sótano', 13.2, 8, 0.15, 3.2, 11, '#2a241c', { y: SOTANO + 1.6 });
// Caldera principal (bajo el comedor)
box('Caldera', 2, 8, 2.6, 2.0, 2.0, '#3a3028', { y: SOTANO + 0.15 });
deco('Puerta de la caldera', 2, 6.7, 0.05, 1.6, 0.9, '#2a2018', { y: SOTANO + 0.15 });
deco('Tubería horizontal', -9, 8, 6, 0.18, 0.18, '#4a4038', { y: SOTANO + 1.6, shape: 'cylinder', rot: 90 });
deco('Tubería vertical', -6, 8, 0.18, 3.2, 0.18, '#4a4038', { y: SOTANO + 0.15, shape: 'cylinder' });
// Válvulas
for (const x of [-9, -6, -3]) deco('Válvula ' + x, x, 10, 0.35, 0.35, 0.35, '#8a6a3a', { y: SOTANO + 1.4, shape: 'cylinder' });
// Estanterías de almacen
deco('Estantería del sótano 1', 0, 5, 0.4, 2.0, 2.0, '#3a2f22', { y: SOTANO + 0.15 });
deco('Estantería del sótano 2', 0, 11, 0.4, 2.0, 2.0, '#3a2f22', { y: SOTANO + 0.15 });
// Cajas en el sótano
for (const [x, z] of [[2, 6], [4, 9], [8, 5], [10, 10]]) deco('Caja del sótano', x, z, 0.9, 0.7, 0.9, '#5c4430', { y: SOTANO + 0.15 });
// Luz roja de la caldera
lampara('Luz de la caldera', 2, SOTANO + 1.8, 8, '#ff6a32', 4.0, 8, { parpadeo: 0.3, velocidad: 1.2, alcance: 5 });
// Luz fría del sótano
colgante('Luz del sótano', 4, 8, '#cfe8d6', 12, { angle: 70, distance: 12, parpadeo: 0.1, velocidad: 1.0, ancho: 0.6, alcance: 8 });

// ---------------- Despacho de Jack (x -4…0, z -12…0) ----------------
box('Escritorio de Jack', -0.75, -9, 0.8, 0.78, 1.6, '#4b3322');
deco('Silla de Jack', -1.45, -9, 0.5, 0.9, 0.5, '#2f2318');
box('Estantería del despacho', -0.3, -4.5, 0.4, 2.0, 1.6, '#4a3725');
box('Armario del despacho', -3.6, -11.2, 0.6, 2.1, 1.2, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te encierras en el armario del despacho. Huele a tabaco y a tinta.', salida: [-2.6, 0, -11.2] })] });
for (let k = 0; k < 6; k++) deco('Folios por el suelo', -2.8 + (k % 3) * 0.5, -7.5 + Math.floor(k / 3) * 0.6, 0.3, 0.01, 0.22, '#e3dccb', { y: 0.01, rot: k * 37 });
add('primitive', { name: unique('Máquina de escribir'), shape: 'box', color: '#2f2c28', position: [-0.75, 0.9, -9], scale: [0.5, 0.22, 0.45], collidable: false, scripts: [scr('Máquina de escribir', {})] });
SPOTS.push({ name: 'Máquina de escribir', x: -0.75, z: -9 });
deco('Flexo', -0.55, -8.1, 0.05, 0.45, 0.05, '#2b2b2b', { y: 0.78 });
luz('Flexo del despacho', -0.6, 1.25, -8.6, '#ffd8a0', { kind: 'spot', intensity: 1.4, distance: 5, angle: 50, penumbra: 0.6, bulb: true, bulbGlow: 0.7 }, { parpadeo: 0.06, alcance: 2.5 });
nota('Hoja en la máquina', -1.2, 0.79, -9.6, 'Cientos de hojas con la misma frase, una y otra vez: «Todo funciona y nada funciona».', { pista: 'Jack escribe sin parar. Falta algo que poner en esa máquina.' });

// ---------------- Pasillo (z 0…4) ----------------
deco('Alfombra del pasillo', 0, 2, 31, 0.02, 2.4, '#5b1f27', { y: 0.005 });
box('Armario del pasillo oeste', -6, 3.6, 1.2, 2.1, 0.55, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te escondes en el armario del pasillo. No respires.', salida: [-6, 0, 2.4] })] });
box('Armario del pasillo este', 2, 0.42, 1.2, 2.1, 0.55, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te encoges entre sábanas viejas. Calla.', salida: [2, 0, 1.6] })] });
box('Consola del pasillo', 7, 3.65, 1.6, 0.85, 0.4, '#4b3827');
deco('Jarrón roto', 7.4, 3.65, 0.3, 0.45, 0.3, '#8c4238', { y: 0.85 });
box('Banco del pasillo', -14, 3.65, 1.6, 0.65, 0.45, '#4b3827');
colgante('Lámpara del pasillo oeste', -10, 2, '#e8c99a', 22, { parpadeo: 0.12, velocidad: 1.4, distance: 12, angle: 70 });
colgante('Lámpara del pasillo central', 0, 2, '#d9c3a0', 18, { parpadeo: 0.25, velocidad: 1.9, distance: 12, angle: 70 });
colgante('Lámpara del pasillo este', 10, 2, '#b9c2cf', 12, { parpadeo: 0.6, velocidad: 3.2, averiada: true, distance: 11, angle: 70 });

// ---------------- Ascensor (extremo este) ----------------
for (const [n, z] of [['Puerta del ascensor (izquierda)', 1.675], ['Puerta del ascensor (derecha)', 2.325]]) {
  add('primitive', { name: unique(n), shape: 'box', color: '#8a7a55', position: [16, 1.15, z], scale: [0.07, 2.28, 0.64], collidable: true, collisionShape: 'box' });
}
deco('Suelo de la cabina', 17.2, 2, 2.2, 0.1, 2.2, '#3a2b1e', { y: -0.1 });
deco('Techo de la cabina', 17.2, 2, 2.3, 0.1, 2.3, '#2c2620', { y: 2.4 });
deco('Fondo de la cabina', 18.35, 2, 0.1, 2.5, 2.3, '#5a3f2a');
deco('Lateral de la cabina norte', 17.2, 0.85, 2.3, 2.5, 0.1, '#5a3f2a');
deco('Lateral de la cabina sur', 17.2, 3.15, 2.3, 2.5, 0.1, '#5a3f2a');
lampara('Luz de la cabina', 17.3, 2.25, 2, '#e8ffe0', 2.6, 4, { apagada: true, parpadeo: 0.05, alcance: 2 });
add('trigger', { name: unique('Zona: Cabina'), position: [17.3, 1.5, 2], scale: [1.6, 3, 1.6] });
add('primitive', { name: unique('Ascensor'), shape: 'box', color: '#6d6a5e', position: [15.82, 1.3, 3.15], scale: [0.08, 0.32, 0.2], collidable: false, scripts: [scr('Ascensor del Overlook', {})] });
SPOTS.push({ name: 'Ascensor', x: 15.82, z: 3.15 });
nota('Aviso del ascensor', 15.82, 1.75, 0.8, 'SOLO BAJA. No sube. No vuelve a subir.', { rot: 90, scale: [0.02, 0.3, 0.4], pista: 'El ascensor bajará cuando todo esté listo.' });

// ---------------- Habitación 237 (x 0…8, z -8…0) y su baño (z -12…-8) ----------------
box('Cama de la 237', 4, -4, 1.6, 0.55, 2.0, '#6a625a');
box('Mesilla de la 237', 0.65, -5, 0.5, 0.6, 0.5, '#5c4430');
box('Silla de la 237', 7.3, -4, 0.55, 0.9, 0.55, '#5b4636');
deco('Tulipa de la 237', 0.65, -5, 0.3, 0.26, 0.3, '#8a4b4b', { y: 0.82, shape: 'cylinder' });
lampara('Lámpara de la 237', 0.65, 0.95, -5, '#ff9a86', 1.6, 6, { parpadeo: 0.25, velocidad: 1.7, alcance: 2.5 });
nota('Diario de la 237', 0.65, 0.61, -4.85, 'La niña me sonríe desde el espejo del baño. Pero yo no soy ella. Mira dos veces y te dará la llave.', { flag: 'diario237', pista: 'El espejo del baño de la 237. Hay que mirarlo dos veces.' });
box('Bañera de la 237', 1.4, -11.3, 1.8, 0.62, 0.8, '#bfc6c2');
box('Lavabo de la 237', 7.65, -10.5, 0.45, 0.85, 0.6, '#c8cfcc');
add('primitive', { name: unique('Espejo de la 237'), shape: 'box', color: '#9fb0b8', position: [7.84, 1.55, -10.5], scale: [0.04, 0.9, 0.7], collidable: false, scripts: [scr('Espejo de la 237', {})] });
SPOTS.push({ name: 'Espejo de la 237', x: 7.84, z: -10.5 });
colgante('Fluorescente de la 237', 4, -10, '#cfe8d6', 6, { tubo: true, ancho: 0.9, pantalla: '#d7dcd8', angle: 70, parpadeo: 0.55, velocidad: 2.8 });

// ---------------- Suite (x 8…16, z -8…0) y baño (z -12…-8) ----------------
box('Cama de la suite', 12, -4, 2.0, 0.55, 2.1, '#6d6258');
box('Sofá de la suite', 15.4, -5, 0.9, 0.8, 2.2, '#4c4040');
box('Armario de la suite', 8.45, -7.2, 0.6, 2.1, 1.2, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te metes en el armario de la suite. Calla.', salida: [9.4, 0, -7.2] })] });
nota('Carta sin enviar', 12.3, 0.57, -4.4, 'Jack dice que solo quería que nos quedáramos. Ya no sabe estarse quieto. Si lees esto, el agua de la bañera guarda lo que escribí.', { pista: 'La bañera de la suite esconde algo. Necesitas una válvula para el grifo.' });
colgante('Lámpara de la suite', 12, -4, '#f0caa0', 12, { parpadeo: 0.06 });
box('Bañera', 15.25, -10, 0.9, 0.62, 1.9, '#d6dbd8', { scripts: [scr('Bañera de la suite', {})] });
deco('Agua de la bañera', 15.25, -10, 0.74, 0.03, 1.72, '#4a0f16', { y: 0.55, visible: false });
box('Lavabo de la suite', 9.0, -11.5, 0.6, 0.85, 0.45, '#c8cfcc');
colgante('Luz del baño de la suite', 12, -10, '#b8c8d0', 5, { parpadeo: 0.35, velocidad: 2.2 });

// ---------------- Comedor (x -16…-4, z 4…12) ----------------
box('Mesa del comedor oeste', -12, 8, 1.6, 0.75, 1.6, '#5b3d26');
box('Mesa del comedor este', -8, 8, 1.6, 0.75, 1.6, '#5b3d26');
for (const [x, z] of [[-12, 6.9], [-12, 9.1], [-8, 6.9], [-8, 9.1]]) deco('Silla del comedor', x, z, 0.45, 0.9, 0.45, '#3e2a1a');
box('Aparador del comedor', -15.7, 8, 0.5, 1.0, 2.0, '#4a3725');
colgante('Lámpara del comedor', -10, 8, '#f2c890', 11, { angle: 64, parpadeo: 0.1 });

// ---------------- Cocina (x -4…4, z 4…12) ----------------
box('Isla de la cocina', 0, 8, 1.6, 0.9, 1.0, '#8f8b80');
box('Encimera de la cocina', -1, 11.65, 3.0, 0.95, 0.6, '#9b978c');
box('Fregadero', 2.6, 11.65, 1.1, 0.9, 0.6, '#aeb4b5');
box('Fogones', -3.6, 6.5, 0.6, 0.95, 1.4, '#3a3a3a');
box('Armario de la cocina', 3.65, 7, 0.6, 2.1, 1.1, '#5b5b56', { scripts: [scr('Escondite (armario)', { mensaje: 'Te encierras en la alacena. El metal está helado.', salida: [2.6, 0, 7] })] });
nota('Receta de la cocina', 0.3, 0.91, 8, 'La cámara se cerró sola cuando llegó la nieve. La manivela del candado está en la despensa, en el estante del fondo.', { pista: 'Manivela → despensa. Candado → junto a la puerta de la cámara.' });
colgante('Fluorescente de la cocina', 0, 8, '#e2eef5', 10, { tubo: true, ancho: 1.0, pantalla: '#d0d6da', angle: 72, parpadeo: 0.2, velocidad: 2.4 });

// ---------------- Despensa (x 4…8, z 4…12) · sin luz: hace falta la linterna ----------------
box('Estantería de la despensa', 4.35, 6.5, 0.5, 2.0, 2.4, '#5c4430');
box('Estantería del fondo', 7.65, 10.5, 0.5, 2.0, 2.4, '#5c4430');
deco('Latas', 4.4, 6.5, 0.3, 0.2, 2.0, '#7d6b4c', { y: 1.0 });
add('primitive', { name: unique('Manivela'), shape: 'box', color: '#8a8d94', position: [7.25, 1.05, 10.5], scale: [0.35, 0.08, 0.12], collidable: false, scripts: [scr('Recoger objeto', { item: 'Manivela', cantidad: 1, mensaje: 'Has cogido la manivela oxidada.', flag: 'manivelaCogida', pista: 'El candado de la cámara está junto a su puerta, en la despensa.' })] });
SPOTS.push({ name: 'Manivela', x: 7.25, z: 10.5 });
add('primitive', { name: unique('Candado de la cámara'), shape: 'box', color: '#7d858e', position: [7.8, 1.2, 7.0], scale: [0.1, 0.25, 0.18], collidable: false, scripts: [scr('Cámara frigorífica', {})] });
SPOTS.push({ name: 'Candado de la cámara', x: 7.8, z: 7.0 });

// ---------------- Cámara frigorífica (x 8…16, z 4…12) ----------------
box('Bloque de hielo', 12, 8, 1.2, 1.2, 1.2, '#c4dbe6');
box('Estante de la cámara', 15.6, 10.4, 0.6, 1.8, 2.4, '#7d858e');
box('Reses colgadas', 15.6, 6, 0.6, 2.0, 1.4, '#6b3b3b');
add('primitive', { name: unique('Válvula'), shape: 'cylinder', color: '#b08a3a', position: [15.2, 1.0, 10.4], scale: [0.22, 0.06, 0.22], collidable: false, scripts: [scr('Recoger objeto', { item: 'Válvula', cantidad: 1, mensaje: 'Una válvula de latón. Todavía gira.', flag: 'valvulaCogida', evento: 'valvula', pista: 'La válvula encaja en el grifo de la bañera de la suite.' })] });
SPOTS.push({ name: 'Válvula', x: 15.2, z: 10.4 });
nota('Nota congelada', 12, 1.21, 8, 'El frío lo conserva todo. También los gritos. La válvula está en el estante del fondo.', { pista: 'La válvula está en el estante del fondo de la cámara.' });
colgante('Luz de la cámara', 12, 8, '#9fc8f0', 9, { tubo: true, ancho: 0.9, pantalla: '#c0c8d0', angle: 70, parpadeo: 0.25, velocidad: 1.5 });

// ---------------- Linterna de Wendy: SpotLight real con sombras, sigue a la cámara ----------------
add('light', {
  name: unique('Linterna de Wendy'), color: '#fff0d2', position: [0, -30, 0],
  light: { kind: 'spot', intensity: 0, distance: 18, angle: 24, penumbra: 0.55, decay: 2, dir: [0, 0, -1], shadow: true, shadowSize: 1024 },
  scripts: [scr('Linterna de Wendy', { intensidad: 10 })],
});

// ---------------- Exterior ----------------
for (const [x, z] of [[-22, -14], [-20, 10], [22, -10], [24, 14], [-26, 22], [26, 24], [-30, -4], [30, 2]]) add('prop', { prop: 'pine', name: 'Pino nevado', position: [x, 0, z] });
for (const [x, z] of [[-14, 16], [-6, 16], [-14, 24], [-6, 24]]) {
  deco('Farola apagada', x, z, 0.12, 3.2, 0.12, '#1f2226');
  deco('Farol apagado', x, z, 0.35, 0.4, 0.35, '#2a2d31', { y: 3.2 });
}
for (const [x, z] of [[-20, 14], [4, 14]]) add('prop', { prop: 'fence', name: 'Valla cubierta de nieve', position: [x, 0, z] });
// Setos de nieve junto al acceso (insinúan el laberinto de setos del hotel)
for (const [x, z] of [[-16, 18], [-12, 18], [-8, 18], [-4, 18], [-16, 20], [-4, 20], [-16, 16], [-4, 16]]) deco('Seto nevado', x, z, 1.3, 1.5, 1.3, '#2f5a33', { y: 0 });
// Coche enterrado en la nieve
deco('Carrocería', -24, 26, 2.3, 1.1, 1.0, '#2c3842', { y: 0.3 });
deco('Techo del coche', -24, 26, 1.3, 0.7, 0.9, '#3a4754', { y: 1.2 });

// ---------------- Atrezo interior: que el hotel parezca vivido ----------------
deco('Barra del bar', -6.2, -1.9, 1.6, 1.05, 0.5, '#3d2f22');
deco('Botellas del bar', -6.2, -1.9, 1.0, 0.28, 0.22, '#6b4a2a', { y: 1.05 });
deco('Reloj del salón', -8.0, -2.1, 0.42, 0.42, 0.08, '#c9a227', { y: 2.25 });
deco('Espejo del salón', -15.85, -6, 0.05, 1.7, 1.3, '#26303a', { y: 1.4 });
deco('Libros del despacho', -0.2, -4.5, 0.34, 1.3, 0.34, '#5a4326', { y: 1.55 });
deco('Teléfono antiguo', -1.5, -8.2, 0.26, 0.2, 0.2, '#1f1c18', { y: 0.78 });
for (const x of [-12, -4, 4, 12]) deco('Cuadro del pasillo', x, 0.45, 0.85, 1.15, 0.06, '#6b5636', { y: 1.7, rot: 90 });
deco('Armario de la 237', 0.3, -7.4, 0.62, 2.0, 0.5, '#5c4430');
deco('Papel de la 237', 4, -0.45, 3.5, 2.2, 0.03, '#8a5a5a', { y: 1.25 });
deco('Maletas de la suite', 8.9, -6.8, 0.6, 0.42, 0.5, '#4a3725');
deco('Tocador de la suite', 9.2, -2.2, 1.0, 0.78, 0.45, '#4a3725');
deco('Candelabro del comedor', -12, 8, 0.5, 0.38, 0.5, '#c9a227', { y: 0.75, shape: 'cylinder' });
deco('Candelabro del comedor este', -8, 8, 0.5, 0.38, 0.5, '#c9a227', { y: 0.75, shape: 'cylinder' });
deco('Cacerolas colgadas', -3.6, 6.6, 0.4, 0.55, 0.4, '#6b6259', { y: 1.7 });
deco('Cuchillos de la cocina', 0.2, 11.2, 0.5, 0.12, 0.08, '#b9bdc4', { y: 0.95 });
deco('Escarcha del suelo', 12, 8, 1.4, 0.02, 1.4, '#cfe0ea', { y: 0.01 });

// ---------------- Sistemas y personajes ----------------
const sistema = (name, x, scripts) => add('trigger', { name: unique(name), position: [x, -20, 0], scale: [1, 1, 1], scripts });
sistema('Director del Overlook', 0, [scr('Director del Overlook', {}), scr('Noche oscura', {})]);
sistema('Sistema: cordura', 2, [scr('Cordura', {})]);
sistema('Sistema: HUD', 4, [scr('HUD diegético', {})]);
sistema('Sistema: Danny', 6, [scr('Walkie de Danny', {})]);
sistema('Sistema: logros', 8, [scr('Logros del Overlook', {})]);
sistema('Sistema: Misión', 10, [scr('Misión actual', {})]);
sistema('Sistema: Consejos', 12, [scr('Consejos', {})]);
sistema('Sistema: Tensión', 14, [scr('Tensión', {})]);

const wendy = createCharacter('Wendy Torrance', { skin: '#e0b08c', shirt: '#4b6076', pants: '#333a46', shoes: '#2a2520', hair: '#7b3b22', hairStyle: 'long', height: 1.68 });
const jack = createCharacter('Jack', { skin: '#c9a184', shirt: '#3c4a3e', pants: '#2e3230', shoes: '#1e1c1a', hair: '#2a211a', hairStyle: 'short', height: 1.83, bodyWidth: 1.12, eyes: '#d8c08a' });
const danny = createCharacter('Danny Torrance', { skin: '#e3bc9c', shirt: '#8a4141', pants: '#39414c', shoes: '#2a2520', hair: '#9a5a2c', hairStyle: 'short', height: 1.32 });
const gemela = createCharacter('Gemela', { skin: '#e6d8cb', shirt: '#7ea2c4', pants: '#6d88ad', shoes: '#26211d', hair: '#c9a76a', hairStyle: 'long', height: 1.26, bodyWidth: 0.86, eyes: '#b8c4cc' });
P.characters = [wendy, jack, danny, gemela];

const NAV = navParams();
add('npc', {
  name: unique('Jack'), characterId: jack.id, position: [12, 0, 2], rotation: [0, 270, 0],
  scripts: [scr('Jack Torrance', { ...NAV })],
});

// Las gemelas del pasillo: quietas, no chocan con nadie. El susto lo dispara una de ellas
// (la "jefa") cuando Wendy las ve de cerca a partir de la noche 2.
add('npc', { name: unique('Gemela 1'), characterId: gemela.id, position: [-2.2, 0, 3.35], rotation: [0, 270, 0], scripts: [scr('Gemelas', { jefa: true, noche: 2, rango: 8 })] });
add('npc', { name: unique('Gemela 2'), characterId: gemela.id, position: [-1.4, 0, 3.35], rotation: [0, 270, 0], scripts: [scr('Gemelas', { jefa: false })] });

// ---------------- Objetos ----------------
const it = (cat, o) => createItem(cat, o);
P.items = [
  it('tool', { name: 'Llave maestra', subtype: 'key', description: 'Llave maestra del Overlook. La etiqueta dice 237. Abre la suite.', parts: [newPart({ shape: 'box', size: [0.04, 0.26, 0.03], pos: [0, 0.12, 0], color: '#c9a64a', metal: true })] }),
  it('tool', { name: 'Manivela', subtype: 'other', description: 'Hierro oxidado. Abre el candado de la cámara frigorífica.', parts: [newPart({ shape: 'box', size: [0.35, 0.12, 0.12], pos: [0, 0.06, 0], color: '#8a8d94', metal: true })] }),
  it('tool', { name: 'Válvula', subtype: 'other', description: 'Válvula de latón. Encaja en el grifo de la bañera de la suite.', parts: [newPart({ shape: 'cylinder', size: [0.2, 0.08, 0.2], pos: [0, 0.04, 0], color: '#b08a3a', metal: true })] }),
  it('tool', { name: 'Página arrugada', subtype: 'other', description: 'Una página empapada. Es la letra de Wendy: lo que Jack nunca quiso leer.', parts: [newPart({ shape: 'box', size: [0.2, 0.15, 0.02], pos: [0, 0.07, 0], color: '#ded3bb' })] }),
  it('tool', { name: 'Cinta de radio', subtype: 'other', description: 'Una cinta grabada por Danny. Suena en la radio del salón.', parts: [newPart({ shape: 'box', size: [0.22, 0.14, 0.04], pos: [0, 0.07, 0], color: '#2f3440' })] }),
];

// ---------------- Jugador en primera persona ----------------
const SPAWN = [-11, 0.05, -4.6];
add('spawn', { name: 'Inicio: Gran Salón', position: SPAWN, rotation: [0, 145, 0] });
P.player = {
  ...P.player,
  characterId: wendy.id, camera: 'first',
  maxHealth: 100, speed: 4.2, jump: 6.5,
  building: { enabled: false, requireMaterials: true, cost: 10, harvest: false, startMaterials: {} },
  startItems: [],
};

// ---------------- Imagen: calidad cinematográfica (sombras, AA, bloom y viñeta reales) ----------------
// El preset se aplica al exportar y al probar desde el editor (PlayMode usa project.graphics).
P.graphics = {
  quality: 'high',                       // sombras, SMAA, renderScale 1, distancia de dibujo amplia
  toneMapping: 'aces', exposure: 1.45,   // las luces cálidas no se queman en blanco
  saturation: 1.04, contrast: 1.07,
  bloom: 0.28,                           // resplandor suave en bombillas y farolas
  vignette: 0.24, grade: 0.9, sharpen: 0.12,   // viñeta y grano cinematográfico de terror
  shadows: 'high', aa: 'smaa', renderScale: 1, drawDistance: 1.15, ao: false,
  autoQuality: false,                    // la escena es pequeña: no bajar calidad sola
};
P.audio = { ...P.audio, music: 'b_m_misterio', menuMusic: 'b_m_menu', musicVolume: 0.45, sfxVolume: 0.85 };

// ---------------- Interfaz ----------------
const ui = defaultUI('EL RESPLANDOR');
ui.hud = { health: false, hotbar: false, counters: false, crosshair: true, touch: true };
const panel = (name, x, y, w, h, opacity = 0.5, o = {}) => newElement('panel', { name, x, y, w, h, bg: o.bg || '#05070b', opacity, visible: o.visible ?? true, radius: o.radius ?? 1.2 });
const texto = (name, text, x, y, w, h, o = {}) => newElement('text', { name, text, x, y, w, h, color: o.color || '#d8c9a3', fontSize: o.fontSize || 2.4, bold: !!o.bold, align: o.align || 'left', visible: o.visible ?? true });
const barra = (name, label, v, x, y, w, h, fill, o = {}) => newElement('bar', { name, text: label, x, y, w, h, bind: 'var', bindKey: v, max: 100, fill, bg: '#1a1d24cc', radius: 0.6, color: '#f1e6c8', visible: o.visible ?? true });
ui.screens.push(
  newScreen('hud', { name: 'HUD Cordura', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 15, 9.5, 27, 14, 0.42),
    texto('Noche', 'NOCHE 1 / 5', 15, 4.8, 25, 3.6, { fontSize: 2.2, bold: true, color: '#e5d8b8' }),
    barra('Cordura', 'CORDURA · baja a oscuras y cerca de Jack', 'cordura', 15, 9.2, 25, 3, '#c9a227'),
    barra('Linterna', 'LINTERNA (F)', 'bateria', 15, 13.4, 25, 2.4, '#d8d2bf'),
    texto('Aviso', '', 15, 19.5, 27, 4, { fontSize: 2.0, color: '#d1564f' }),
  ] }),
  newScreen('hud', { name: 'HUD Mision', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 24, 89, 44, 12, 0.45),
    texto('Mision', 'MISIÓN', 24, 86.4, 42, 4.2, { fontSize: 2.2, color: '#e5d8b8', bold: true }),
    texto('Pista', 'PISTA: explora y pulsa E', 24, 91.4, 42, 4.2, { fontSize: 1.9, color: '#9aa6b0' }),
  ] }),
  newScreen('hud', { name: 'HUD Walkie', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 74, 90, 46, 10, 0.5),
    texto('Danny', '', 74, 88.4, 44, 5, { fontSize: 2.1, color: '#e9dcc0' }),
    texto('Estado', 'WALKIE · R', 74, 93.4, 44, 3, { fontSize: 1.7, color: '#8fa3ad' }),
  ] }),
  newScreen('hud', { name: 'HUD Inventario', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 50, 16, 52, 10, 0.55, { visible: false }),
    texto('Objetos', '', 50, 14, 50, 4, { fontSize: 2.0, align: 'center' }),
    texto('Pistas', '', 50, 18.4, 50, 4, { fontSize: 1.8, color: '#9aa6b0', align: 'center' }),
  ] }),
  newScreen('hud', { name: 'HUD Consejo', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 50, 74, 62, 8, 0.72, { visible: false, bg: '#120d06' }),
    texto('Texto', '', 50, 74, 60, 7, { fontSize: 2.5, align: 'center', color: '#ffe7a8', bold: true }),
  ] }),
  newScreen('hud', { name: 'HUD Escondite', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Rendija arriba', 50, 21, 100, 42, 0.94, { bg: '#000000', radius: 0, visible: false }),
    panel('Rendija abajo', 50, 79, 100, 42, 0.94, { bg: '#000000', radius: 0, visible: false }),
    texto('Respiracion', '', 50, 64, 70, 4, { fontSize: 2.2, align: 'center' }),
    barra('Aire', 'AIRE', 'aire', 50, 68.5, 26, 2.4, '#8fb3c9', { visible: false }),
  ] }),
  newScreen('hud', { name: 'HUD Pulso', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Pulso', 50, 50, 100, 100, 0.10, { visible: false, bg: '#5e0a0a', radius: 0 }),
    panel('Pulso fuerte', 50, 50, 100, 100, 0.20, { visible: false, bg: '#7a0a0a', radius: 0 }),
  ] }),
);
for (const s of ui.screens) {
  if (s.role === 'main') {
    s.bg = '#05070b'; s.bgOpacity = 0.92; s.music = 'b_m_menu';
    for (const e of s.elements) {
      if (e.name === 'Título') { e.text = 'EL RESPLANDOR'; e.color = '#c9a227'; e.fontSize = 8; }
      if (e.name === 'Subtítulo') { e.text = 'Overlook Hotel · cinco noches · terror psicológico'; e.color = '#9aa6b0'; }
      if (e.type === 'button') { e.bg = '#3a3128'; e.color = '#e5d8b8'; }
    }
  }
  if (s.role === 'pause') {
    s.elements = [
      newElement('text', { name: 'Título', text: 'Pausa', x: 50, y: 16, w: 60, h: 12, fontSize: 8, bold: true, color: '#c9a227' }),
      newElement('button', { name: 'Continuar', text: 'Continuar', y: 30, w: 26, h: 9, action: 'resume', bg: '#c9a227', color: '#111111' }),
      newElement('text', { name: 'Controles', text: 'WASD mover · Shift correr (hace ruido) · E usar · F linterna · R walkie · I objetos · Ctrl o C contener la respiración · Intro saltar cinemática', y: 42, w: 80, h: 8, color: '#d8c9a3', fontSize: 2.2 }),
      newElement('button', { name: 'Opciones gráficas', text: 'Opciones gráficas', y: 54, w: 26, h: 9, action: 'options', bg: '#3a3128', color: '#e5d8b8' }),
      newElement('button', { name: 'Guardar partida', text: 'Guardar partida', y: 66, w: 26, h: 9, action: 'message', target: 'guardar', bg: '#3a3128', color: '#e5d8b8' }),
      newElement('button', { name: 'Menú principal', text: 'Menú principal', y: 78, w: 26, h: 9, action: 'menu', bg: '#3a3128', color: '#e5d8b8' }),
    ];
  }
  if (s.role === 'win') { s.bg = '#05080a'; s.elements[0].text = 'Has salido del Overlook'; s.elements[0].color = '#c9a227'; s.elements[1].text = '{mensaje}'; }
  if (s.role === 'lose') { s.bg = '#120304'; s.elements[0].text = 'El hotel se queda contigo'; s.elements[0].color = '#d1564f'; s.elements[1].text = '{mensaje}'; }
}
P.ui = ui;
P.app = { title: 'El Resplandor', icon: null, iconBg: '#0b0d12', splash: { enabled: true, bg: '#05070b', image: null, text: 'EL RESPLANDOR', textColor: '#c9a227', duration: 2.6, showBar: true } };

// ---------------- Historia ----------------
P.story = STORY;
P.entities = E;

// ---------------- Validación ----------------
const errores = validate({ solids: SOLIDS, spots: SPOTS, spawn: SPAWN });
// los nombres que usa la historia tienen que existir
const usados = JSON.stringify(STORY).match(/"(?:target|at|around)":"([^"]+)"/g) || [];
for (const u of usados) {
  const n = u.split(':"')[1].slice(0, -1);
  if (n !== 'player' && !NAMES.has(n) && !(n in STORY.flags)) errores.push('La historia usa un objeto que no existe: ' + n);
}
for (const s of E.flatMap((e) => e.scripts || [])) if (!P.scripts.find((x) => x.id === s.scriptId)) errores.push('Micro-código perdido: ' + s.scriptId);
if (errores.length) {
  console.error('✗ El plano no es válido:\n  - ' + errores.join('\n  - '));
  process.exit(1);
}

const final = migrateProject(P);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(final));
const luces = final.entities.filter((e) => e.type === 'light').length;
console.log('OK', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB', final.entities.length, 'entidades', luces, 'luces reales', final.scripts.length, 'micro-códigos', STORY.cinematics.length, 'cinemáticas');
