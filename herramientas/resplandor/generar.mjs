// Genera "El Resplandor" para Easy Game Developer → proyectos/el-resplandor.egd.json
// Uso:  node herramientas/resplandor/generar.mjs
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

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../proyectos/el-resplandor.egd.json');
const r2 = (v) => Math.round(v * 100) / 100;

const P = createEmptyProject();
P.name = 'El Resplandor';
const ALL_SCRIPTS = [...SCRIPTS, ...EXTRAS];
P.scripts = [...P.scripts, ...ALL_SCRIPTS.map((s) => ({ ...s }))];
const SC = Object.fromEntries(ALL_SCRIPTS.map((s) => [s.name, s.id]));
const E = [];
const add = (type, o) => { const e = createEntity(type, o); E.push(e); return e; };
const scr = (name, params = {}) => ({ scriptId: SC[name], params });

// ---------------- Mundo: nieve, noche y ventisca ----------------
const W = createWorld(48, 2, 'snow');
W.name = 'Overlook Hotel · exterior nevado';
Object.assign(W, {
  sky: '#05070d', fog: true, mist: 0.72, sun: 0.04, ambient: 0.12,
  time: 23.4, dayCycle: false, grassOn: false, style: 'smooth',
  weather: { rain: 0, snow: 0.75, clouds: 1, sun: 0.05, wind: 0.55, windDir: 95, gusts: 0.9, lightning: 0.18, haze: 0.7, puddles: 0.15 },
});
W.tiles.forEach((t) => { t.h = 0; t.t = 'snow'; });
W.paths = [{ id: 'acceso', type: 'road', width: 5, points: [[0, 0, 46], [0, 0, 14]] }];
P.world = W;

// ---------------- Planta del hotel (celdas de 4 m, altura 3 m) ----------------
// 8 columnas (x) × 6 filas (z). Pasillo central en j=3 (z=2).
const CX = (i) => -14 + 4 * i;              // -14 … 14
const CZ = (j) => -10 + 4 * j;              // -10 … 10
const EX = (k) => -16 + 4 * k;              // bordes x
const EZ = (k) => -12 + 4 * k;              // bordes z
const DOORS = [];

const piece = (p, x, y, z, rot, material, o = {}) => add('build', {
  piece: p, material, breakable: o.breakable ?? false,
  position: [r2(x), r2(y), r2(z)], rotation: [0, rot, 0],
  name: o.name || `${p} (${material})`, scripts: o.scripts || [],
});
const wall = (p, x, y, z, rot, label, o = {}) => piece(p, x, y, z, rot, o.material || 'wood', {
  breakable: false, name: `${label} · ${p}`, scripts: o.scripts || [],
});
const door = (x, y, z, rot, name, params = {}) => DOORS.push({ x, y, z, rot, name, params });
const box = (name, x, y, z, sx, sy, sz, color, o = {}) => add('primitive', {
  name, shape: 'box', color, position: [r2(x), r2(y + sy / 2), r2(z)],
  scale: [sx, sy, sz], rotation: [0, o.rot || 0, 0],
  collidable: o.collide ?? true, collisionShape: 'box', scripts: o.scripts || [],
});
const zona = (name, x, z, sx, sz, y = 1) => add('trigger', { name, position: [r2(x), y, r2(z)], scale: [sx, 3, sz] });
const luz = (name, x, y, z, color, intensity, distance, o = {}) => add('light', {
  name, color, position: [r2(x), r2(y), r2(z)], light: { intensity, distance },
  scripts: [scr('Luz parpadeante', {
    intensidad: intensity,
    parpadeo: o.parpadeo ?? 0.12,
    velocidad: o.velocidad ?? 1.2,
  })],
});
const recoger = (name, x, y, z, item, mensaje, o = {}) => add('primitive', {
  name, shape: o.shape || 'box', color: o.color || '#c9a227',
  position: [r2(x), r2(y), r2(z)], scale: o.scale || [0.28, 0.18, 0.22],
  collidable: false, scripts: [scr('Recoger objeto', { item, cantidad: 1, mensaje, evento: o.evento || '', flag: o.flag || '', pista: o.pista || '' })],
});
const nota = (name, x, y, z, texto, o = {}) => add('primitive', {
  name, shape: 'box', color: '#e5ddc4', position: [r2(x), r2(y), r2(z)],
  scale: [0.42, 0.3, 0.04], rotation: [0, o.rot || 0, 0], collidable: false,
  scripts: [scr('Nota / pista', { texto, evento: o.evento || '', flag: o.flag || '', pista: o.pista || '' })],
});

// suelos y techos
for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
  piece('floor', CX(i), 0, CZ(j), 0, i <= 2 && j <= 2 ? 'wood' : 'stone', { breakable: false, name: 'Suelo del hotel' });
  piece('floor', CX(i), 3, CZ(j), 0, 'volcanic', { breakable: false, name: 'Techo del hotel' });
}
// alfombra roja del pasillo
add('primitive', { name: 'Alfombra del pasillo', shape: 'box', color: '#5b1f27', position: [0, 0.03, 2], scale: [32, 0.06, 2.8], collidable: false });

// fachadas
for (let i = 0; i < 8; i++) {
  wall('wallWindow', CX(i), 0, EZ(0), 0, 'Fachada norte');
  if (i === 1) { wall('wallDoor', CX(i), 0, EZ(6), 0, 'Entrada principal'); door(CX(i), 0, EZ(6), 0, 'Puerta principal', { vida: 160 }); }
  else if (i === 7) { wall('wallDoor', CX(i), 0, EZ(6), 0, 'Salida de nieve'); door(CX(i), 0, EZ(6), 0, 'Puerta de nieve', { vida: 160 }); }
  else wall('wallWindow', CX(i), 0, EZ(6), 0, 'Fachada sur');
}
for (let j = 0; j < 6; j++) {
  if (j === 3) { wall('wallDoor', EX(0), 0, CZ(j), 90, 'Portal oeste'); door(EX(0), 0, CZ(j), 90, 'Puerta del portal', { vida: 200 }); }
  else wall('wallWindow', EX(0), 0, CZ(j), 90, 'Fachada oeste');
  if (j === 3) { wall('wallDoor', EX(8), 0, CZ(j), 90, 'Ascensor'); door(EX(8), 0, CZ(j), 90, 'Puerta del ascensor', { vida: 300 }); }
  else wall('wallWindow', EX(8), 0, CZ(j), 90, 'Fachada este');
}

// tabiques interiores
for (let i = 0; i < 8; i++) {
  const pasos = { 1: 'Puerta del salón', 3: 'Puerta de la despensa', 4: 'Puerta de la cocina', 5: 'Puerta de la 237', 6: 'Puerta de la suite' };
  if (pasos[i]) { wall('wallDoor', CX(i), 0, EZ(3), 0, 'Tabique pasillo'); door(CX(i), 0, EZ(3), 0, pasos[i], { vida: 110 }); }
  else wall('wall', CX(i), 0, EZ(3), 0, 'Tabique pasillo');
}
for (let i = 0; i < 8; i++) {
  const pasos = { 1: 'Puerta del salón norte', 5: 'Puerta interior 237', 7: 'Puerta del baño' };
  if (pasos[i]) { wall('wallDoor', CX(i), 0, EZ(1), 0, 'Tabique norte'); door(CX(i), 0, EZ(1), 0, pasos[i], { vida: 110 }); }
  else wall('wall', CX(i), 0, EZ(1), 0, 'Tabique norte');
}
for (let i = 0; i < 8; i++) {
  const pasos = { 1: 'Puerta del comedor', 4: 'Puerta de la cocina este', 6: 'Puerta de la cámara' };
  if (pasos[i]) { wall('wallDoor', CX(i), 0, EZ(4), 0, 'Tabique cocina'); door(CX(i), 0, EZ(4), 0, pasos[i], { vida: 110 }); }
  else wall('wall', CX(i), 0, EZ(4), 0, 'Tabique cocina');
}
const tabiqueX = (k, j, paso) => {
  if (paso) { wall('wallDoor', EX(k), 0, CZ(j), 90, 'Tabique'); door(EX(k), 0, CZ(j), 90, paso, { vida: 110 }); }
  else wall('wall', EX(k), 0, CZ(j), 90, 'Tabique');
};
for (let j = 0; j < 6; j++) {
  if (j === 1) tabiqueX(3, j, 'Puerta del salón este');
  else if (j === 3) tabiqueX(3, j, 'Puerta del pasillo oeste');
  else tabiqueX(3, j);
  if (j === 4) tabiqueX(4, j, 'Puerta de la despensa');
  else tabiqueX(4, j);
  tabiqueX(5, j);
  if (j === 4) tabiqueX(6, j, 'Puerta del frigorífico');
  else tabiqueX(6, j);
  tabiqueX(7, j);
}
// hojas de puerta
for (const d of DOORS) add('primitive', {
  name: d.name, shape: 'box', color: '#704b2d', position: [r2(d.x), r2(d.y + 1.15), r2(d.z)],
  rotation: [0, d.rot, 0], scale: [1.25, 2.25, 0.09], collidable: true,
  scripts: [scr('Puerta del hotel', { vida: d.params.vida || 110 })],
});

// ---------------- Zonas ----------------
zona('Zona: Gran Salon', -10, -6, 12, 10);
zona('Zona: Pasillo', 0, 2, 32, 3.2);
zona('Zona: Cocina', 1, 8, 12, 8);
zona('Zona: Frigorifico', 12, 8, 8, 8);
zona('Zona: Habitacion 237', 7, -6, 6, 10);
zona('Zona: Suite', 13, -6, 6, 10);
zona('Zona: Bano final', 13, -9.5, 5, 3);
zona('Zona: Ascensor', 14.5, 2, 3, 3);

// ---------------- Gran Salón ----------------
box('Mostrador de recepción', -14.4, 0, -5, 0.7, 1.2, 4.2, '#5e4630');
box('Sofá del salón', -11.5, 0, -8.6, 2.6, 0.8, 1.0, '#4a3d38');
box('Butaca', -8.4, 0, -8.5, 1.0, 0.85, 1.0, '#5b4b42');
box('Mesa baja', -10, 0, -6.6, 1.6, 0.45, 0.9, '#6f4c2c');
box('Chimenea', -15.2, 0, -9.4, 0.6, 1.6, 2.2, '#6b6259');
box('Lámpara de pie', -13.4, 0, -8.6, 0.16, 1.7, 0.16, '#8c7450');
luz('Luz cálida del salón', -11, 2.4, -7, '#ffcf8a', 95, 14, { parpadeo: 0.04, velocidad: 0.7 });
luz('Lámpara de la recepción', -14.2, 1.7, -5, '#ffd79a', 48, 6, { parpadeo: 0.05 });
luz('Fuego de la chimenea', -15.2, 1.2, -9.4, '#ff8b42', 70, 8, { parpadeo: 0.34, velocidad: 2.4 });
add('primitive', { name: 'Radio del salon', shape: 'box', color: '#3d3a34', position: [-13.7, 1.3, -5], scale: [0.6, 0.35, 0.3], collidable: false, scripts: [scr('Radio del salón', {})] });
nota('Panel de llamadas', -14.9, 1.5, -3, 'ASCENSOR · fuera de servicio. El recepcionista se fue con la llave.', { pista: 'El ascensor está en el extremo este del pasillo.', flag: 'panelLeido' });
box('Armario del salón', -6, 0, -8.5, 1.1, 2.1, 0.55, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te metes en el armario del salón. No respires.', salida: [-5.2, 0, -8.5] })] });

// ---------------- Pasillo ----------------
box('Consola del pasillo', -6, 0, 3.6, 1.8, 0.9, 0.4, '#4b3827');
box('Armario del pasillo', -1.5, 0, 3.5, 1.1, 2.1, 0.55, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te escondes en el armario del pasillo. Contén la respiración.', salida: [-1.5, 0, 2.5] })] });
box('Jarrón roto', 6.2, 0, 3.4, 0.4, 0.5, 0.4, '#8c4238');
luz('Luz tenue del pasillo', 0, 2.5, 2, '#b8a58a', 38, 8, { parpadeo: 0.2, velocidad: 1.6 });
luz('Luz tenue del pasillo este', 10, 2.5, 2, '#a9a08c', 30, 7, { parpadeo: 0.26, velocidad: 1.9 });
luz('Luz moribunda del pasillo norte', 5, 2.4, 2, '#7f8fa0', 12, 4, { parpadeo: 0.72, velocidad: 3.4 });
nota('Registro del hotel', -9, 1.0, 3.6, 'Habitaciones 1 a 236. No hay habitación 237. Repetido: NO HAY 237.', { pista: 'La 237 no está en el registro, pero existe.', evento: 'registro' });

// ---------------- Cocina y despensa ----------------
box('Encimera de la cocina', -1, 0, 8.5, 3.0, 0.95, 0.8, '#9b978c');
box('Fregadero', 1.5, 0, 9, 1.2, 0.9, 0.7, '#aeb4b5');
box('Estantería de la despensa', -3.6, 0, 7, 0.5, 2.0, 3.0, '#5c4430');
box('Mesa de la cocina', 3.2, 0, 8, 1.5, 0.8, 1.2, '#6b4a30');
box('Silla de la cocina', 4.6, 0, 8.4, 0.5, 0.8, 0.5, '#5c4430');
luz('Luz fría de la cocina', 1, 2.5, 8, '#bcd2e0', 58, 9, { parpadeo: 0.09 });
luz('Fluorescente del fregadero', 1.5, 2.5, 9, '#d5e8f0', 32, 5, { parpadeo: 0.22, velocidad: 2.1 });
recoger('Manivela', -3.4, 1.15, 7.4, 'Manivela', 'Has cogido la manivela oxidada.', { color: '#8a8d94', scale: [0.35, 0.12, 0.35] });
nota('Receta de la cocina', 2.8, 1.0, 8.1, 'La nevera se cierra sola desde que llegó la nieve. La manivela está en la despensa.', { pista: 'Manivela en la despensa · cámara frigorífica al este.' });
add('primitive', { name: 'Candado de la camara', shape: 'box', color: '#7d858e', position: [9.2, 1.2, 6], scale: [0.4, 0.5, 0.3], collidable: false, scripts: [scr('Cámara frigorífica', {})] });
for (let k = 0; k < 4; k++) box('Bloque de hielo', 10.5 + (k % 2) * 2.4, 0, 7.2 + Math.floor(k / 2) * 2.2, 1.1, 1.1, 1.1, '#c4dbe6');
luz('Luz de la cámara', 12, 2.3, 8, '#9fc8e8', 28, 5, { parpadeo: 0.3, velocidad: 1.5 });
nota('Nota congelada', 12.6, 1.1, 10.2, 'El frío conserva las cosas. También los gritos.', { pista: 'Dentro de la cámara hay algo útil.' });

// ---------------- Habitación 237 ----------------
box('Cama de la 237', 6.5, 0, -8.3, 1.7, 0.5, 2.1, '#6a625a');
box('Silla de la 237', 9.2, 0, -6.2, 0.55, 0.85, 0.55, '#5b4636');
box('Mesilla de la 237', 5.5, 0, -9, 0.6, 0.7, 0.6, '#5c4430');
add('primitive', { name: 'Espejo de la 237', shape: 'box', color: '#c8d2d8', position: [8.6, 1.55, -9.8], scale: [1.5, 2.0, 0.1], collidable: false, scripts: [scr('Espejo de la 237', {})] });
luz('Luz roja de la 237', 8, 2.4, -7, '#c04a4a', 46, 7, { parpadeo: 0.3, velocidad: 1.8 });
nota('Diario de la 237', 6.2, 0.85, -8.6, 'La niña me sonríe en el espejo. Pero yo no soy ella. MURDER. MURDER. MURDER.', { flag: 'diario237', pista: 'REDRUM · mira el espejo de la 237.' });

// ---------------- Suite y baño final ----------------
box('Cama de la suite', 14.2, 0, -5.4, 1.8, 0.55, 2.1, '#6d6258');
box('Sofá de la suite', 12, 0, -5.6, 1.9, 0.8, 0.9, '#4c4040');
box('Armario de la suite', 11, 0, -7.8, 1.1, 2.1, 0.55, '#3f3126', { scripts: [scr('Escondite (armario)', { mensaje: 'Te metes en el armario de la suite. Calla.', salida: [12, 0, -7.8] })] });
add('primitive', { name: 'Bañera', shape: 'box', color: '#d6dbd8', position: [13.2, 0.42, -9.6], scale: [2.0, 0.8, 1.1], collidable: false, scripts: [scr('Bañera de la suite', {})] });
add('primitive', { name: 'Maquina de escribir', shape: 'box', color: '#37342f', position: [14.2, 0.95, -7], scale: [0.7, 0.25, 0.5], collidable: false, scripts: [scr('Máquina de escribir', {})] });
luz('Luz de la suite', 13, 2.4, -6, '#d6b691', 54, 8, { parpadeo: 0.07 });
luz('Luz del baño', 13, 2.4, -10, '#8fa3ad', 27, 5, { parpadeo: 0.2 });
nota('Carta sin enviar', 14.8, 1.0, -5.5, 'Jack dice que solo quería que nos quedáramos. Pero ya no sabe quedarse quieto.', { pista: 'Jack ha vuelto a la suite.' });

// ---------------- Ascensor ----------------
box('Marco del ascensor', 15.6, 0, 2, 0.25, 2.6, 2.6, '#4d545c');
add('primitive', { name: 'Ascensor', shape: 'box', color: '#8a9099', position: [15.2, 1.2, 2], scale: [0.35, 2.2, 1.7], collidable: false, scripts: [scr('Ascensor del Overlook', {})] });
luz('Indicador del ascensor', 15, 2.6, 2, '#7ad37a', 24, 4, { parpadeo: 0.05 });
luz('Farola de la entrada', -10, 2.6, 13, '#d9c79a', 34, 9, { parpadeo: 0.3, velocidad: 1.1 });

// La linterna sigue a Wendy: PointLight apagada hasta pulsar F.
add('light', {
  name: 'Linterna de Wendy', color: '#ffe9b0', position: [0, 0, 0],
  light: { intensity: 0, distance: 14 },
  scripts: [scr('Linterna de Wendy', { intensidad: 60, distancia: 14 })],
});
nota('Aviso del ascensor', 15.7, 1.6, 3.2, 'SOLO BAJA. No sube. No vuelve a subir.', { pista: 'El ascensor baja cuando esté todo listo.' });

// ---------------- Sistemas y personajes ----------------
add('trigger', { name: 'Director del Overlook', position: [0, -20, 0], scale: [1, 1, 1], scripts: [scr('Director del Overlook', {}), scr('Noche oscura', {})] });
add('trigger', { name: 'Sistema: cordura', position: [2, -20, 0], scale: [1, 1, 1], scripts: [scr('Cordura', {})] });
add('trigger', { name: 'Sistema: HUD', position: [4, -20, 0], scale: [1, 1, 1], scripts: [scr('HUD diegético', {})] });
add('trigger', { name: 'Sistema: Danny', position: [6, -20, 0], scale: [1, 1, 1], scripts: [scr('Walkie de Danny', {})] });
add('trigger', { name: 'Sistema: logros', position: [8, -20, 0], scale: [1, 1, 1], scripts: [scr('Logros del Overlook', {})] });
add('trigger', { name: 'Sistema: Misión', position: [10, -20, 0], scale: [1, 1, 1], scripts: [scr('Misión actual', {})] });

const wendy = createCharacter('Wendy Torrance', { skin: '#e0b08c', shirt: '#4b6076', pants: '#333a46', shoes: '#2a2520', hair: '#7b3b22', hairStyle: 'long', height: 1.68 });
const jack = createCharacter('Jack', { skin: '#c9a184', shirt: '#3c4a3e', pants: '#2e3230', shoes: '#1e1c1a', hair: '#2a211a', hairStyle: 'short', height: 1.83, bodyWidth: 1.12, eyes: '#d8c08a' });
const danny = createCharacter('Danny Torrance', { skin: '#e3bc9c', shirt: '#8a4141', pants: '#39414c', shoes: '#2a2520', hair: '#9a5a2c', hairStyle: 'short', height: 1.32 });
P.characters = [wendy, jack, danny];

add('npc', {
  name: 'Jack', characterId: jack.id, position: [9, 0, 2], rotation: [0, 200, 0],
  scripts: [scr('Jack Torrance', { vida: 240, lento: 1.15, rapido: 3.05, vista: 12, oido: 1.15, danio: 22, cadencia: 1.9 })],
});

// decorado exterior
for (const [x, z] of [[-22, -14], [-20, 10], [22, -10], [20, 14], [-26, 22], [26, 24]]) add('prop', { prop: 'pine', name: 'Pino nevado', position: [x, 0, z] });
for (const [x, z] of [[-8, 16], [8, 16], [-12, 18], [12, 18]]) add('prop', { prop: 'lamp', name: 'Farola apagada', position: [x, 0, z] });
for (const [x, z] of [[-18, 14], [18, 14]]) add('prop', { prop: 'fence', name: 'Valla cubierta de nieve', position: [x, 0, z] });

// ---------------- Objetos ----------------
const it = (cat, o) => createItem(cat, o);
P.items = [
  it('tool', { name: 'Llave de la 237', subtype: 'key', description: 'Una llave pequeña con una etiqueta: 237.', parts: [newPart({ shape: 'box', size: [0.04, 0.26, 0.03], pos: [0, 0.12, 0], color: '#c9a64a', metal: true })] }),
  it('tool', { name: 'Manivela', subtype: 'other', description: 'Hierro oxidado. Sirve para abrir la cámara frigorífica.', parts: [newPart({ shape: 'box', size: [0.35, 0.12, 0.12], pos: [0, 0.06, 0], color: '#8a8d94', metal: true })] }),
  it('tool', { name: 'Válvula', subtype: 'other', description: 'Válvula de latón. Todavía gira.', parts: [newPart({ shape: 'cylinder', size: [0.2, 0.08, 0.2], pos: [0, 0.04, 0], color: '#b08a3a', metal: true })] }),
  it('tool', { name: 'Cinta de radio', subtype: 'other', description: 'Una cinta grabada por Danny.', parts: [newPart({ shape: 'box', size: [0.22, 0.14, 0.04], pos: [0, 0.07, 0], color: '#2f3440' })] }),
  it('tool', { name: 'Pista de la cocina', subtype: 'other', description: 'Un papel arrugado con una dirección.', parts: [newPart({ shape: 'box', size: [0.2, 0.15, 0.02], pos: [0, 0.07, 0], color: '#e5ddc4' })] }),
  it('tool', { name: 'Pista final', subtype: 'other', description: 'La última página del diario de Wendy.', parts: [newPart({ shape: 'box', size: [0.2, 0.15, 0.02], pos: [0, 0.07, 0], color: '#ded3bb' })] }),
];

// ---------------- Jugador en primera persona ----------------
add('spawn', { name: 'Inicio: Gran Salón', position: [-10, 0.05, -6], rotation: [0, 90, 0] });
P.player = {
  ...P.player,
  characterId: wendy.id, camera: 'first',
  maxHealth: 100, speed: 4.2, jump: 6.5,
  building: { enabled: false, requireMaterials: true, cost: 10, harvest: false, startMaterials: {} },
  startItems: [],
};

// ---------------- Interfaz ----------------
const ui = defaultUI('EL RESPLANDOR');
ui.hud = { health: false, hotbar: false, counters: false, crosshair: true, touch: true };
const panel = (name, x, y, w, h, opacity = 0.5) => newElement('panel', { name, x, y, w, h, bg: '#05070b', opacity });
const texto = (name, text, x, y, w, h, o = {}) => newElement('text', { name, text, x, y, w, h, color: o.color || '#d8c9a3', fontSize: o.fontSize || 2.6, bold: !!o.bold, align: o.align || 'center' });
ui.screens.push(
  newScreen('hud', { name: 'HUD Cordura', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 8, 10, 17, 10, 0.45),
    texto('Cordura', 'CORDURA', 8, 8.2, 16, 3, { fontSize: 2.4, bold: true }),
    texto('Noche', 'NOCHE 1 / 5', 8, 10.8, 15, 3, { fontSize: 2.1 }),
    texto('Aviso', '', 8, 13.6, 17, 4, { fontSize: 2.0 }),
  ] }),
  newScreen('hud', { name: 'HUD Walkie', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 50, 92, 36, 9, 0.55),
    texto('Danny', '', 50, 91.2, 34, 4.5, { fontSize: 2.3 }),
    texto('Estado', 'WALKIE · pulsa R', 50, 95, 34, 3, { fontSize: 2.0, color: '#8fa3ad' }),
  ] }),
  newScreen('hud', { name: 'HUD Inventario', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 50, 7, 46, 9, 0.5),
    texto('Objetos', '', 50, 6.4, 44, 4, { fontSize: 2.1 }),
    texto('Pistas', 'I · inventario', 50, 9.6, 44, 3, { fontSize: 2.0, color: '#9aa6b0' }),
  ] }),
  newScreen('hud', { name: 'HUD Escondite', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 50, 80, 48, 7, 0.62),
    texto('Respiracion', '', 50, 80, 46, 5, { fontSize: 2.4, color: '#d8c9a3' }),
  ] }),
  newScreen('hud', { name: 'HUD Mision', bg: '#000000', bgOpacity: 0, pauseGame: false, elements: [
    panel('Cristal', 8, 21, 42, 11, 0.42),
    texto('Mision', 'MISIÓN 1/5 · sobrevive hasta el amanecer', 8, 20.2, 40, 4, { fontSize: 2.2, color: '#e5d8b8', align: 'left' }),
    texto('Pista', 'PISTA: explora, lee papeles y pulsa E', 8, 23.6, 40, 4, { fontSize: 2.0, color: '#9aa6b0', align: 'left' }),
  ] }),
);
for (const s of ui.screens) {
  if (s.role === 'main') {
    s.bg = '#05070b'; s.bgOpacity = 0.9; s.music = 'b_m_misterio';
    for (const e of s.elements) {
      if (e.name === 'Título') { e.text = 'EL RESPLANDOR'; e.color = '#c9a227'; e.fontSize = 8; }
      if (e.name === 'Subtítulo') { e.text = 'Overlook Hotel · cinco noches · terror psicológico'; e.color = '#9aa6b0'; }
      if (e.type === 'button') { e.bg = '#3a3128'; e.color = '#e5d8b8'; }
    }
  }
  if (s.role === 'pause') {
    s.elements = [
      texto('Título', 'Pausa', 50, 18, 60, 12, { fontSize: 8, bold: true, color: '#c9a227' }),
      newElement('button', { name: 'Continuar', text: 'Continuar', y: 32, w: 26, h: 10, action: 'resume', bg: '#c9a227', color: '#111111' }),
      newElement('button', { name: 'Controles', text: 'WASD mover · Shift correr · E interactuar · F linterna · R walkie · I inventario · Ctrl respirar', y: 45, w: 70, h: 9, action: 'none', bg: '#232831', color: '#d8c9a3', fontSize: 2.3 }),
      newElement('button', { name: 'Opciones gráficas', text: 'Opciones gráficas', y: 58, w: 26, h: 9, action: 'options', bg: '#3a3128', color: '#e5d8b8' }),
      newElement('button', { name: 'Guardar partida', text: 'Guardar partida', y: 70, w: 26, h: 9, action: 'message', target: 'guardar', bg: '#3a3128', color: '#e5d8b8' }),
      newElement('button', { name: 'Menú principal', text: 'Menú principal', y: 82, w: 26, h: 9, action: 'menu', bg: '#3a3128', color: '#e5d8b8' }),
    ];
  }
  if (s.role === 'win') {
    s.bg = '#07100c';
    s.elements[0].text = 'Has salido'; s.elements[0].color = '#8fd6a0';
    s.elements[1].text = '{mensaje}';
  }
  if (s.role === 'lose') {
    s.bg = '#160505';
    s.elements[0].text = 'El hotel se queda contigo'; s.elements[0].color = '#d1564f';
    s.elements[1].text = '{mensaje}';
  }
}
P.ui = ui;
P.app = { title: 'El Resplandor', icon: null, iconBg: '#0b0d12', splash: { enabled: true, bg: '#05070b', image: null, text: 'EL RESPLANDOR', textColor: '#c9a227', duration: 2.6, showBar: true } };

// ---------------- Historia y escritura ----------------
P.story = STORY;
P.entities = E;
const final = migrateProject(P);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(final));
console.log('OK', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB', final.entities.length, 'entidades', final.scripts.length, 'micro-códigos');
