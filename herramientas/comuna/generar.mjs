// Genera "La Comuna" para Easy Game Developer → proyectos/la-comuna.egd.json
// Uso:  node herramientas/comuna/generar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyProject, createEntity, createCharacter, createItem, migrateProject } from '../../src/engine/ProjectData.js';
import { createWorld } from '../../src/engine/TerrainSystem.js';
import { newPart } from '../../src/engine/ItemBuilder.js';
import { defaultUI, newElement } from '../../src/engine/UISystem.js';
import { SCRIPTS } from './scripts.mjs';
import { STORY } from './historia.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../proyectos/la-comuna.egd.json');
const r2 = (v) => Math.round(v * 100) / 100;

const P = createEmptyProject();
P.name = 'La Comuna';
P.scripts = [...P.scripts, ...SCRIPTS.map((s) => ({ ...s }))];
const SC = Object.fromEntries(SCRIPTS.map((s) => [s.name, s.id]));
const E = [];
const add = (type, o) => { const e = createEntity(type, o); E.push(e); return e; };
const scr = (name, params = {}) => ({ scriptId: SC[name], params });

// ---------------- Mundo: ciudad gris y desolada ----------------
const W = createWorld(64, 2, 'stone');
W.name = 'Ciudad muerta';
Object.assign(W, { sky: '#9d9a92', fog: true, mist: 0.35, sun: 1.6, ambient: 0.85, time: 17.5, dayCycle: true, dayMinutes: 24, grassOn: true, grassBase: '#4b5527', grassTip: '#a59b52', grassHeight: 0.45 });
const N = W.size, TS = W.tileSize, O = -(N * TS) / 2;
const tileAt = (x, z) => { const i = Math.floor((x - O) / TS), j = Math.floor((z - O) / TS); return i >= 0 && j >= 0 && i < N && j < N ? j * N + i : -1; };
const paint = (x0, z0, x1, z1, t) => { for (let x = x0; x < x1; x += TS) for (let z = z0; z < z1; z += TS) { const k = tileAt(x + 0.5, z + 0.5); if (k >= 0) { W.tiles[k].t = t; W.tiles[k].h = 0; } } };
W.tiles.forEach((t) => { t.h = 0; t.t = 'stone'; });
paint(-22, -18, 22, 18, 'grass');          // patio de la comuna (abandonado)
paint(-22, -58, 22, -32, 'grass');         // parque
paint(-14, -52, -4, -40, 'dirt'); paint(6, -50, 16, -38, 'dirt');
paint(-60, 34, -36, 58, 'dirt');           // patio del colegio
delete W.grass;
// calles
W.paths = [
  { id: 'calle_o', type: 'road', width: 7, points: [[-30, 0, -64], [-30, 0, 64]] },
  { id: 'calle_e', type: 'road', width: 7, points: [[30, 0, -64], [30, 0, 64]] },
  { id: 'calle_s', type: 'road', width: 7, points: [[-64, 0, -26], [64, 0, -26]] },
  { id: 'calle_n', type: 'road', width: 7, points: [[-64, 0, 26], [64, 0, 26]] },
];
P.world = W;

// ---------------- El edificio ----------------
// 7 columnas (x) × 5 filas (z) de celdas de 4 m. Pasillo en la fila central (z = 0).
// Casas: sur A/B/C y norte D/E/F (2×2 celdas). Columna 6: hueco de ascensor (sur), rellano, escalera y trastero (norte).
const CX = (i) => -12 + 4 * i, CZ = (j) => -8 + 4 * j, EX = (k) => -14 + 4 * k, EZ = (k) => -10 + 4 * k;
const PLANTAS = ['Bajo', '1º', '2º'];
const LETRA_S = ['A', 'B', 'C'], LETRA_N = ['D', 'E', 'F'];
const piece = (piece, x, y, z, rot, material, o = {}) => add('build', { piece, material, breakable: o.breakable ?? true, position: [r2(x), r2(y), r2(z)], rotation: [0, rot, 0], name: o.name, scripts: o.scripts || [] });
const isBroken = new Set(); // huecos iniciales (zonas rotas): se crean escombros para reconstruir
const rotos = [];
const escombros = (def, material = 'Piedra', coste = 8) => {
  const d = createEntity(def.type, def);
  rotos.push({ def: d, material, coste });
};

const DOORS = [];   // hojas de puerta
const door = (x, y, z, rot, name, params = {}) => DOORS.push({ x, y, z, rot, name, params });
const BOARDS = [];  // tablones en ventanas del bajo

function wall(kind, x, y, z, rot, L, o = {}) {
  const ext = !!o.ext;
  const mat = ext ? 'brick' : 'plaster';
  const nameBase = `${PLANTAS[L] ?? 'Ático'} · ${o.label || (ext ? 'fachada' : 'tabique')}`;
  const reparable = ext && L === 0;
  const scripts = reparable ? [scr('Reparable', { material: 'Piedra', coste: 10 })] : [];
  if (o.broken) {
    escombros({ type: 'build', piece: kind, material: mat, breakable: true, position: [r2(x), r2(y), r2(z)], rotation: [0, rot, 0], name: nameBase, scripts }, kind === 'halfWall' ? 'Piedra' : 'Piedra', 10);
    return;
  }
  piece(kind, x, y, z, rot, mat, { name: nameBase, scripts });
  if (kind === 'wallWindow' && reparable) BOARDS.push({ x, y, z, rot, name: `Tablones (${PLANTAS[L]})` });
}

const piso = (L) => L * 3;

for (let L = 0; L < 3; L++) {
  const y = piso(L);
  // suelos (sin suelo en la celda de la escalera a partir del 1º, ni en el hueco del ascensor)
  for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) {
    if (L > 0 && i === 6 && (j === 3 || j === 0)) continue;
    const corridor = j === 2 || (i === 6 && j === 1);
    piece('floor', CX(i), y, CZ(j), 0, corridor ? 'stone' : 'wood', { breakable: false, name: `${PLANTAS[L]} · ${corridor ? 'suelo del pasillo' : 'suelo'}` });
  }
  // escalera (tramo de ida y vuelta que sube una planta)
  piece('switchback', CX(6), y, CZ(3), 0, 'stone', { breakable: false, name: `Escalera ${PLANTAS[L]} → ${L < 2 ? PLANTAS[L + 1] : 'azotea'}` });

  // --- muros horizontales (a lo largo de X) ---
  for (let i = 0; i < 7; i++) {
    const x = CX(i), apt = i < 6, odd = i % 2 === 1, a = Math.floor(i / 2);
    // fachada sur z=-10
    if (i === 6) wall('wall', x, y, EZ(0), 0, L, { ext: true, label: 'fachada (ascensor)' });
    else if (L > 0 && odd) wall('wallDoor', x, y, EZ(0), 0, L, { ext: true, label: `balcón ${PLANTAS[L]}${LETRA_S[a]}`, broken: L === 2 && i === 5 });
    else wall('wallWindow', x, y, EZ(0), 0, L, { ext: true, broken: L === 0 && i === 4 });
    // z=-6: dormitorio / salón; en la columna 6, puertas del ascensor
    if (i === 6) { wall('wallDoor', x, y, EZ(1), 0, L, { label: 'ascensor' }); }
    else if (!odd) wall('wallDoor', x, y, EZ(1), 0, L, { label: `interior ${PLANTAS[L]}${LETRA_S[a]}` });
    // z=-2: casas sur ↔ pasillo
    if (apt) {
      if (odd) { wall('wallDoor', x, y, EZ(2), 0, L, { label: `entrada ${PLANTAS[L]}${LETRA_S[a]}` }); door(x, y, EZ(2), 0, `Puerta ${PLANTAS[L]}${LETRA_S[a]}`, L === 0 ? { vida: 120 } : {}); }
      else wall('wall', x, y, EZ(2), 0, L, { label: `pasillo ${PLANTAS[L]}${LETRA_S[a]}` });
    }
    // z=2: pasillo ↔ casas norte (la escalera queda abierta al pasillo)
    if (apt) {
      if (odd) { wall('wallDoor', x, y, EZ(3), 0, L, { label: `entrada ${PLANTAS[L]}${LETRA_N[a]}` }); door(x, y, EZ(3), 180, `Puerta ${PLANTAS[L]}${LETRA_N[a]}`, L === 0 ? { vida: 120 } : {}); }
      else wall('wall', x, y, EZ(3), 0, L, { label: `pasillo ${PLANTAS[L]}${LETRA_N[a]}` });
    }
    // z=6
    if (i === 6) wall('wall', x, y, EZ(4), 0, L, { label: 'escalera' });
    else if (!odd) wall('wallDoor', x, y, EZ(4), 0, L, { label: `interior ${PLANTAS[L]}${LETRA_N[a]}` });
    // fachada norte z=10
    if (L > 0 && odd && apt) wall('wallDoor', x, y, EZ(5), 0, L, { ext: true, label: `balcón ${PLANTAS[L]}${LETRA_N[a]}` });
    else wall('wallWindow', x, y, EZ(5), 0, L, { ext: true, broken: L === 0 && i === 3 });
  }
  // --- muros verticales (a lo largo de Z, rot 90) ---
  for (let j = 0; j < 5; j++) {
    const z = CZ(j);
    // oeste x=-14 (portal en el bajo)
    if (j === 2 && L === 0) { wall('wallDoor', EX(0), y, z, 90, L, { ext: true, label: 'portal' }); door(EX(0), y, z, 90, 'Portal', { vida: 300, material: 'Madera', coste: 12 }); }
    else wall('wallWindow', EX(0), y, z, 90, L, { ext: true });
    if (j !== 2) {
      wall('wall', EX(2), y, z, 90, L, { label: 'medianera' });
      wall('wall', EX(4), y, z, 90, L, { label: 'medianera' });
    }
    // x=10 (casas C/F ↔ núcleo)
    if (j === 0 || j === 1 || j === 3) wall('wall', EX(6), y, z, 90, L, { label: 'núcleo' });
    if (j === 4) { wall('wallDoor', EX(6), y, z, 90, L, { label: 'trastero' }); door(EX(6), y, z, 90, `Trastero (${PLANTAS[L]})`, L === 0 ? { cerrada: true, llave: 'Llave del trastero', mensaje: 'Cerrado. En la puerta pone: TRASTERO.' } : {}); }
    // este x=14 (puerta trasera en el bajo)
    if (j === 2 && L === 0) { wall('wallDoor', EX(7), y, z, 90, L, { ext: true, label: 'puerta trasera' }); door(EX(7), y, z, 270, 'Puerta trasera', { vida: 220, material: 'Madera', coste: 10 }); }
    else if (j === 0 || j === 3) wall('wall', EX(7), y, z, 90, L, { ext: true });
    else wall('wallWindow', EX(7), y, z, 90, L, { ext: true });
  }
  // balcones (1º y 2º, fachadas sur y norte)
  if (L > 0) for (const s of [-1, 1]) for (const i of [1, 3, 5]) {
    const x = CX(i), zc = s * 12;
    const roto = L === 2 && i === 1 && s === -1; // balcón del 2ºA con la barandilla caída
    piece('floor', x, y, zc, 0, 'stone', { breakable: false, name: `Balcón ${PLANTAS[L]}` });
    if (roto) escombros({ type: 'build', piece: 'halfWall', material: 'brick', position: [x, y, s * 14], rotation: [0, 0, 0], name: 'Barandilla del balcón', scripts: [] }, 'Piedra', 6);
    else piece('halfWall', x, y, s * 14, 0, 'brick', { name: 'Barandilla del balcón' });
    piece('halfWall', x - 2, y, zc, 90, 'brick', { name: 'Barandilla del balcón' });
    piece('halfWall', x + 2, y, zc, 90, 'brick', { name: 'Barandilla del balcón' });
  }
  // ascensor: puertas metálicas (sin corriente no abren)
  add('primitive', { name: `Ascensor (${PLANTAS[L]})`, shape: 'box', color: '#8a9099', position: [CX(6), y + 1.15, EZ(1) + 0.08], scale: [1.3, 2.3, 0.1], collidable: true, scripts: [scr('Ascensor', { planta: L })] });
}

// ---------------- Azotea (y = 9) y ático ----------------
const YA = 9;
for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) {
  if (i === 6 && j === 3) continue; // llega la escalera
  piece('floor', CX(i), YA, CZ(j), 0, i <= 2 && j >= 1 && j <= 3 ? 'wood' : 'stone', { breakable: false, name: i <= 2 && j >= 1 && j <= 3 ? 'Ático · suelo' : 'Azotea · suelo' });
}
// ático: celdas i 0..2, j 1..3 (12×12 m)
for (let i = 0; i < 3; i++) {
  wall('wallWindow', CX(i), YA, EZ(1), 0, 3, { label: 'ático', ext: true });
  wall(i === 1 ? 'wall' : 'wallWindow', CX(i), YA, EZ(4), 0, 3, { label: 'ático', ext: true });
  for (let j = 1; j <= 3; j++) piece('floor', CX(i), YA + 3, CZ(j), 0, 'tile', { breakable: false, name: 'Ático · tejado' });
}
for (let j = 1; j <= 3; j++) {
  wall('wallWindow', EX(0), YA, CZ(j), 90, 3, { label: 'ático', ext: true });
  if (j === 2) { wall('wallDoor', EX(3), YA, CZ(j), 90, 3, { label: 'puerta del ático', ext: true }); door(EX(3), YA, CZ(j), 90, 'Puerta del ático'); }
  else wall('wallWindow', EX(3), YA, CZ(j), 90, 3, { label: 'ático', ext: true });
}
wall('wallDoor', EX(1), YA, CZ(1), 90, 3, { label: 'dormitorio del ático' });
wall('wall', EX(1), YA, CZ(3), 90, 3, { label: 'ático' });
// casetón de la escalera (i6, j3) y sala de máquinas del ascensor (i6, j0)
wall('wallDoor', CX(6), YA, EZ(3), 0, 3, { label: 'casetón', ext: true });
door(CX(6), YA, EZ(3), 180, 'Puerta de la azotea');
wall('wall', CX(6), YA, EZ(4), 0, 3, { label: 'casetón', ext: true });
wall('wall', EX(6), YA, CZ(3), 90, 3, { label: 'casetón', ext: true });
wall('wall', EX(7), YA, CZ(3), 90, 3, { label: 'casetón', ext: true });
piece('floor', CX(6), YA + 3, CZ(3), 0, 'stone', { breakable: false, name: 'Casetón · techo' });
wall('wall', CX(6), YA, EZ(0), 0, 3, { label: 'sala de máquinas', ext: true });
wall('wallDoor', CX(6), YA, EZ(1), 0, 3, { label: 'sala de máquinas', ext: true });
door(CX(6), YA, EZ(1), 180, 'Sala de máquinas', { cerrada: true, mensaje: 'Sala de máquinas del ascensor. Cerrada a cal y canto (más adelante).' });
wall('wall', EX(6), YA, CZ(0), 90, 3, { label: 'sala de máquinas', ext: true });
wall('wall', EX(7), YA, CZ(0), 90, 3, { label: 'sala de máquinas', ext: true });
piece('floor', CX(6), YA + 3, CZ(0), 0, 'stone', { breakable: false, name: 'Sala de máquinas · techo' });
// pretil de la azotea (algunos tramos caídos)
const pretil = (x, z, rot, roto) => {
  const def = { type: 'build', piece: 'halfWall', material: 'brick', position: [x, YA, z], rotation: [0, rot, 0], name: 'Pretil de la azotea', scripts: [scr('Reparable', { material: 'Piedra', coste: 5 })] };
  if (roto) escombros(def, 'Piedra', 5); else add('build', { ...def, breakable: true });
};
for (let i = 0; i < 6; i++) pretil(CX(i), EZ(0), 0, i === 2);
for (let i = 0; i < 7; i++) pretil(CX(i), EZ(5), 0, i === 5);
pretil(EX(0), CZ(0), 90); pretil(EX(0), CZ(4), 90);
for (const j of [1, 2, 4]) pretil(EX(7), CZ(j), 90);

// hojas de puertas
for (const d of DOORS) {
  const rot = d.rot % 180 === 0 ? 0 : 90;
  const [ox, oz] = rot === 0 ? [0, 0] : [0, 0];
  add('primitive', { name: d.name, shape: 'box', color: d.name.startsWith('Portal') || d.name.startsWith('Puerta trasera') ? '#4a3524' : '#6b4426', position: [r2(d.x + ox), r2(d.y + 1.15), r2(d.z + oz)], rotation: [0, d.rot, 0], scale: [1.25, 2.25, 0.09], collidable: true, scripts: [scr('Puerta (bisagra)', d.params)] });
}
// tablones en las ventanas del bajo (los pirados los rompen; se reparan con el martillo)
for (const b of BOARDS) add('primitive', { name: b.name, shape: 'box', color: '#7a5a34', position: [r2(b.x), r2(b.y + 1.55), r2(b.z)], rotation: [0, b.rot, 0], scale: [1.5, 1.2, 0.1], collidable: true, scripts: [scr('Reparable', { vida: 90, material: 'Madera', coste: 6 })] });
// zonas rotas iniciales → escombros con el plano de lo que había
for (const r of rotos) {
  const d = r.def;
  add('primitive', { name: 'Escombros: ' + d.name + ' (reconstruir)', shape: 'box', color: '#5b4a3a', position: [d.position[0], d.position[1] + 0.12, d.position[2]], rotation: d.rotation, scale: [2.2, 0.25, 0.9], collidable: false,
    scripts: [{ scriptId: SC['Reconstruir'], params: { def: JSON.stringify({ type: d.type, name: d.name, piece: d.piece, material: d.material, breakable: true, position: d.position, rotation: d.rotation, scripts: d.scripts }), material: r.material, coste: r.coste } }] });
}

// ---------------- Muebles ----------------
const box = (name, x, y, z, sx, sy, sz, color, o = {}) => add('primitive', { name, shape: 'box', color, position: [r2(x), r2(y + sy / 2), r2(z)], scale: [sx, sy, sz], rotation: [0, o.rot || 0, 0], collidable: o.collide ?? true, collisionShape: 'box', scripts: o.scripts || [] });
const VECINOS = {};   // "Bajo A" → nombre del vecino
const ruta = (ia, s, y) => {
  // cama → puerta del dormitorio → salón → sofá → ventana del fondo
  const P2 = [[CX(ia) + 0.9, s * 7.6], [CX(ia), s * 6], [CX(ia) + 0.2, s * 4.8], [CX(ia + 1) + 0.2, s * 4.4], [CX(ia + 1) - 0.5, s * 7.6]];
  return P2.map(([x, z]) => `${r2(x)},${r2(z)}`).join(';');
};
function amueblar(L, ia, s, letra, abandonada) {
  const y = piso(L), tag = `${PLANTAS[L]}${letra}`;
  box(`Cama ${tag}`, CX(ia) - 0.9, y, s * 8.6, 1.5, 0.5, 2.0, abandonada ? '#6d6458' : '#8c6d5a');
  box(`Encimera ${tag}`, CX(ia) - 1.6, y, s * 4, 0.6, 0.9, 2.4, '#b8b2a6');
  box(`Mesa ${tag}`, CX(ia) + 0.3, y, s * 3.1, 1.2, 0.75, 0.8, '#7a5233');
  box(`Sofá ${tag}`, CX(ia + 1) + 1.45, y, s * 4.2, 0.9, 0.8, 2.0, abandonada ? '#4b4b4b' : '#5d6e8a');
  box(`Estantería ${tag}`, CX(ia + 1) + 1.3, y, s * 9.6, 1.2, 1.9, 0.45, '#5c4430');
  if (abandonada) add('prop', { prop: 'crate', name: `Armario: ${tag}`, position: [r2(CX(ia + 1) - 1.2), y, r2(s * 8.6)], scripts: [scr('Alijo / Rebuscar', { contenido: abandonada, tiempo: 2 })] });
}
// quién vive dónde (las vacías tienen algo que rebuscar)
const CASAS = {
  'Bajo A': 'Doña Remedios', 'Bajo B': 'Don Anselmo', 'Bajo C': 'Madera:4;Tela:2', 'Bajo D': 'Mari', 'Bajo E': 'Lata de comida:2;Agua:2', 'Bajo F': 'El Profe',
  '1ºA': 'Lola', '1ºB': 'Tela:3;Vendas:1', '1ºC': 'Marcial', '1ºD': 'Rosi', '1ºE': 'Vera', '1ºF': 'Metal:4;Madera:3',
  '2ºA': 'Madera:5;Lata de comida:1', '2ºB': 'Tano', '2ºC': 'Balas:4', '2ºD': 'Tela:2;Agua:3', '2ºE': 'Nico', '2ºF': 'Metal:5;Clavos:4',
};
const key = (L, l) => (L === 0 ? 'Bajo ' : PLANTAS[L]) + l;
const CERRADAS = new Set(['1ºF', '2ºC', '2ºF', '2ºD']);
for (let L = 0; L < 3; L++) for (let a = 0; a < 3; a++) for (const [s, letras] of [[-1, LETRA_S], [1, LETRA_N]]) {
  const k = key(L, letras[a]);
  const v = CASAS[k];
  const vacia = /:/.test(v);
  amueblar(L, a * 2, s, letras[a], vacia ? v : null);
  if (!vacia) VECINOS[k] = { nombre: v, L, ia: a * 2, s };
}
// las casas vacías marcadas, cerradas con la llave maestra (la del 2ºC está atrancada)
for (const e of E) if (e.type === 'primitive' && /^Puerta /.test(e.name)) {
  const k = e.name.replace('Puerta ', '').replace(' ', ' ');
  const kk = k.startsWith('Bajo') ? k : k;
  if (CERRADAS.has(kk)) e.scripts[0].params = kk === '2ºC'
    ? { cerrada: true, mensaje: 'Atrancada… Al otro lado algo rasca la madera.' }
    : { cerrada: true, llave: 'Llave maestra', mensaje: 'Cerrada. Don Anselmo tiene las llaves de las casas vacías.' };
}

// ático del jugador
box('Tu cama', -12.3, YA, -3.4, 1.5, 0.5, 2.1, '#3f5f7a');
box('Mesa del ático', -8, YA, 3.6, 1.6, 0.78, 0.9, '#7a5233');
box('Estantería del ático', -13.5, YA, 3.5, 0.45, 1.9, 2.4, '#5c4430');
box('Sillón', -4.2, YA, 4.8, 1.0, 0.9, 1.0, '#6b4a3a');
add('prop', { prop: 'chest', name: 'Baúl del ático', position: [-12.6, YA, -0.6], scripts: [scr('Alijo / Rebuscar', { contenido: 'Lata de comida:1;Tela:2', tiempo: 1.5, ruido: 1 })] });
add('primitive', { name: 'Foto en la pared', shape: 'box', color: '#d9cfae', position: [-13.85, YA + 1.7, 1.5], scale: [0.05, 0.4, 0.55], collidable: false, scripts: [scr('Radio / Lore', { quien: 'Tú', lineas: 'La foto de la mudanza. Mamá, mi hermana y yo, sonriendo delante de este mismo edificio.|Mi hermana se fue al Puerto la semana del apagón. No he vuelto a saber nada de ella.' })] });

// azotea: zona de supervivencia
box('Banco de trabajo', 2.5, YA, 4.6, 2.2, 0.95, 0.9, '#8a6a42', { scripts: [scr('Taller / Cocina', { titulo: 'Banco de trabajo', color: '#22303d', recetas: 'Vendas=Tela:2;Bate con clavos=Madera:4,Clavos:4;Machete=Metal:6;Lanza=Madera:3,Metal:1;Balas x3=Metal:3;Clavos x4=Metal:2;Tablones x10=Madera:8' })] });
box('Hoguera (cocina)', 4.5, YA, -2.5, 1.2, 0.35, 1.2, '#3b2f2a', { scripts: [scr('Taller / Cocina', { titulo: 'Cocina de la azotea', color: '#3d2419', recetas: 'Guiso caliente=Lata de comida:1,Agua:1;Ensalada de huerto=Verduras:2;Agua hervida x2=Agua:2' })] });
add('light', { name: 'Fuego de la hoguera', color: '#ff8a3a', position: [4.5, YA + 1, -2.5], light: { intensity: 22, distance: 11 } });
for (const [x, z] of [[5.5, 8.2], [8.2, 8.2]]) box('Huerto', x, YA, z, 2.2, 0.45, 1.1, '#4a3a25', { scripts: [scr('Produce con el tiempo', { producto: 'Verduras', cada: 100, maximo: 4, verbo: 'Cosechas' })] });
add('primitive', { name: 'Depósito de lluvia', shape: 'cylinder', color: '#2f5f7a', position: [12, YA + 1, 8], scale: [1.6, 2, 1.6], collidable: true, scripts: [scr('Produce con el tiempo', { producto: 'Agua', cada: 70, maximo: 5, verbo: 'Llenas' })] });
box('Puesto de Tano', 0, YA, -8.2, 2.4, 0.4, 1.4, '#7c4a2a');
add('prop', { prop: 'crate', name: 'Cajas de Tano', position: [1.8, YA, -8.6] });
box('Sacos terreros', 9.5, YA, -9.2, 3, 0.8, 0.7, '#8b7d5a');
box('Puesto de vigía', 7.5, YA, -7.5, 1.4, 0.5, 1.4, '#5a5a52');
add('primitive', { name: 'Campana de alarma', shape: 'cylinder', color: '#b08a3a', position: [-1, YA + 2.2, 8.8], scale: [0.5, 0.5, 0.5], collidable: false, scripts: [scr('Radio / Lore', { quien: 'Campana', lineas: 'La campana de alarma. Solo se toca si viene una horda… y todos saben lo que significa.' })] });

// Radio de Nico (2ºE)
add('primitive', { name: 'Radio de Nico', shape: 'box', color: '#3a3a3a', position: [CX(2) + 0.3, piso(2) + 0.95, 3.1], scale: [0.5, 0.3, 0.3], collidable: false, scripts: [scr('Radio / Lore', { quien: 'Radio', marca: 'radio', lineas: 'Ksssh… Zona Segura del Puerto… barcos cada luna llena… Ksssh…|…si nos oís, traed comida y medicinas. No traigáis Pirados detrás…' })] });

// ---------------- Patio y valla de la comuna ----------------
const valla = (x, z, rot, roto) => {
  const def = { type: 'build', piece: 'wall', material: 'stone', position: [x, 0, z], rotation: [0, rot, 0], name: 'Muro del patio', scripts: [scr('Reparable', { material: 'Piedra', coste: 10 })] };
  if (roto) {
    add('primitive', { name: 'Escombros: Muro del patio (reconstruir)', shape: 'box', color: '#5b4a3a', position: [x, 0.12, z], rotation: [0, rot, 0], scale: [2.2, 0.25, 0.9], collidable: false, scripts: [scr('Reconstruir', { def: JSON.stringify(def), material: 'Piedra', coste: 10 })] });
  } else add('build', { ...def, breakable: true });
};
for (let k = 0; k < 11; k++) { const x = -20 + 4 * k; valla(x, -18, 0, k === 7); valla(x, 18, 0, k === 2); }
for (let k = 0; k < 9; k++) {
  const z = -16 + 4 * k;
  if (k === 4) {
    add('build', { piece: 'wallDoor', material: 'stone', breakable: true, position: [-22, 0, z], rotation: [0, 90, 0], name: 'Portón del patio', scripts: [scr('Reparable', { material: 'Piedra', coste: 10 })] });
    add('primitive', { name: 'Portón (oeste)', shape: 'box', color: '#5d636b', position: [-22, 1.15, z], rotation: [0, 90, 0], scale: [1.25, 2.25, 0.09], collidable: true, scripts: [scr('Puerta (bisagra)', { vida: 260, material: 'Metal', coste: 8, ruido: 6 })] });
    add('build', { piece: 'wallDoor', material: 'stone', breakable: true, position: [22, 0, z], rotation: [0, 90, 0], name: 'Portón del patio', scripts: [scr('Reparable', { material: 'Piedra', coste: 10 })] });
    add('primitive', { name: 'Portón (este)', shape: 'box', color: '#5d636b', position: [22, 1.15, z], rotation: [0, 270, 0], scale: [1.25, 2.25, 0.09], collidable: true, scripts: [scr('Puerta (bisagra)', { vida: 260, material: 'Metal', coste: 8, ruido: 6 })] });
  } else { valla(-22, z, 90, k === 1); valla(22, z, 90, false); }
}
add('prop', { prop: 'barrel', name: 'Bidón', position: [-18, 0, 12] });
add('prop', { prop: 'barrel', name: 'Bidón', position: [17, 0, -14] });
add('prop', { prop: 'crate', name: 'Caja', position: [-18, 0, -13] });
box('Barricada de sacos', -19.5, 0, -3, 0.8, 0.9, 2.6, '#8b7d5a');
box('Barricada de sacos', -19.5, 0, 3, 0.8, 0.9, 2.6, '#8b7d5a');
add('prop', { prop: 'bush', name: 'Matojo', position: [-17, 0, 15] });
add('prop', { prop: 'bush', name: 'Matojo', position: [18, 0, 15] });
add('prop', { prop: 'tree', name: 'Árbol seco', position: [-17, 0, -15] });

// ---------------- Ciudad en ruinas ----------------
const ruina = (name, x, z, sx, sy, sz, color, extra = {}) => {
  add('primitive', { name, shape: 'box', color, position: [x, sy / 2, z], scale: [sx, sy, sz], collidable: true, collisionShape: 'box' });
  if (extra.roto) add('primitive', { name: name + ' (derrumbe)', shape: 'box', color: '#6e6a63', position: [x + sx * 0.25, sy + 1.2, z - sz * 0.2], scale: [sx * 0.4, 2.4, sz * 0.5], rotation: [0, 0, 8], collidable: true, collisionShape: 'box' });
};
const alijo = (name, x, z, contenido, prop = 'crate', o = {}) => add('prop', { prop, name, position: [x, 0, z], rotation: [0, o.rot || 0, 0], scripts: [scr('Alijo / Rebuscar', { contenido, tiempo: o.tiempo || 3, ruido: o.ruido || 5 })] });
const zona = (name, x, y, z, sx, sy, sz) => add('trigger', { name, position: [x, y, z], scale: [sx, sy, sz] });
// Oeste: farmacia y bloque quemado
ruina('Farmacia', -46, -8, 14, 7, 10, '#7f8f86', { roto: true });
alijo('Alijo: Farmacia', -37.8, -8, 'Medicinas:3;Vendas:2;Botiquín:1', 'chest', { rot: 90 });
zona('Zona: Farmacia', -38, 1.5, -8, 6, 3, 10);
ruina('Bloque quemado', -48, 12, 16, 13, 14, '#3e3a37', { roto: true });
// Este: supermercado y taller
ruina('Supermercado', 48, -4, 18, 6, 16, '#a8a196');
alijo('Alijo: Supermercado', 38.2, -4, 'Lata de comida:4;Agua:3;Tela:2', 'crate', { rot: 90 });
ruina('Taller mecánico', 48, 14, 12, 6, 8, '#6e6f75');
alijo('Alijo: Taller', 41.5, 14, 'Metal:6;Clavos:6;Madera:2', 'chest');
add('pickup', { name: 'Pieza de radio', itemName: 'Pieza de radio', position: [41, 0.4, 18.5] });
// Sur: parque
for (const [x, z] of [[-14, -40], [-6, -50], [6, -42], [14, -52], [-16, -54], [0, -36], [18, -38]]) add('prop', { prop: 'tree', name: 'Árbol seco', position: [x, 0, z] });
for (const [x, z] of [[-8, -44], [8, -46], [-2, -54]]) box('Banco del parque', x, 0, z, 1.8, 0.5, 0.5, '#5c4430');
add('prop', { prop: 'rock', name: 'Escombros', position: [12, 0, -34] });
alijo('Alijo: Kiosco', -2, -38, 'Lata de comida:2;Canicas:3', 'crate');
zona('Zona: Parque', 0, 1.5, -46, 34, 3, 24);
// Norte: gasolinera
add('primitive', { name: 'Marquesina de la gasolinera', shape: 'box', color: '#c9c3b5', position: [0, 4.6, 44], scale: [14, 0.4, 8], collidable: true, collisionShape: 'box' });
for (const [x, z] of [[-6, 41], [6, 41], [-6, 47], [6, 47]]) add('primitive', { name: 'Pilar', shape: 'cylinder', color: '#8d8a84', position: [x, 2.2, z], scale: [0.4, 4.4, 0.4], collidable: true });
for (const x of [-2.5, 2.5]) box('Surtidor', x, 0, 44, 0.8, 1.6, 0.6, '#b23a2a');
ruina('Tienda de la gasolinera', 0, 54, 10, 4, 6, '#d6d0c3');
alijo('Alijo: Gasolinera', 4, 50.5, 'Metal:3;Lata de comida:1;Agua:2', 'crate');
zona('Zona: Gasolinera', 0, 1.5, 46, 18, 3, 16);
// Esquinas
ruina('Comisaría', -48, -46, 18, 10, 14, '#5d6b80', { roto: true });
alijo('Alijo: Comisaría', -38.5, -42, 'Balas:10;Llave del trastero:1', 'chest', { rot: 90 });
ruina('Colegio', -48, 46, 20, 8, 16, '#c7a06a');
add('pickup', { name: 'Foto familiar', itemName: 'Foto familiar', position: [-37.5, 0.4, 40] });
ruina('Iglesia', 48, -46, 10, 18, 10, '#b9ad98');
ruina('Nave de la iglesia', 48, -36, 14, 9, 12, '#a99d88', { roto: true });
add('pickup', { name: 'Pieza de radio', itemName: 'Pieza de radio', position: [40, 0.4, -36] });
ruina('Bloque de pisos', 48, 46, 16, 18, 16, '#8d7f73', { roto: true });
alijo('Alijo: Ferretería', 39, 40, 'Madera:6;Metal:3;Clavos:8', 'crate');
// fachadas ruinosas a lo largo de las calles centrales
for (const [x, z, sx, sy, sz, c] of [[-46, -34, 12, 9, 6, '#8a7d70'], [46, 30, 12, 7, 6, '#7a7468'], [-46, 32, 12, 10, 6, '#6f665e'], [52, -14, 10, 6, 5, '#8f8a80']]) ruina('Edificio en ruinas', x, z, sx, sy, sz, c);
// coches abandonados (chatarra)
const coche = (x, z, rot, color) => add('composite', {
  name: 'Coche abandonado (chatarra)', position: [x, 0, z], rotation: [0, rot, 0], collidable: true, color,
  parts: [
    newPart({ shape: 'box', size: [1.9, 0.7, 4.2], pos: [0, 0.6, 0], color }),
    newPart({ shape: 'box', size: [1.7, 0.6, 2.1], pos: [0, 1.25, -0.2], color: '#2a2f35' }),
    ...[[-0.9, -1.3], [0.9, -1.3], [-0.9, 1.3], [0.9, 1.3]].map(([wx, wz]) => newPart({ shape: 'cylinder', size: [0.6, 0.3, 0.6], pos: [wx, 0.3, wz], rot: [0, 0, 90], color: '#151515' })),
  ],
  scripts: [scr('Alijo / Rebuscar', { contenido: 'Metal:' + (2 + Math.floor(Math.random() * 3)), tiempo: 2.5, ruido: 7, mensajeVacio: 'Ya le has sacado todo el metal.' })],
});
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (const [x, z, rot] of [[-31, -10, 5], [-28.5, 8, 170], [-30.5, 40, 20], [29, -40, 190], [31, 4, 12], [28.5, 22, 160], [-12, -25.5, 85], [10, -27, 100], [-44, 26.5, 75], [18, 25.5, 260], [44, -27, 95], [-44, -29.5, 80]]) coche(x, z, rot, ['#7d2a22', '#2c4c6e', '#6a6a60', '#a89b6a', '#3d5a3a'][Math.floor(rnd() * 5)]);
// farolas, vallas, bidones ardiendo
for (const [x, z] of [[-34, -20], [-34, 20], [34, -20], [34, 20], [-20, -30], [20, 30]]) add('prop', { prop: 'lamp', name: 'Farola rota', position: [x, 0, z] });
for (const [x, z] of [[-26, -30], [26, 30]]) { add('prop', { prop: 'barrel', name: 'Bidón ardiendo', position: [x, 0, z] }); add('light', { name: 'Fuego', color: '#ff7a2a', position: [x, 1.6, z], light: { intensity: 16, distance: 9 } }); }
for (const [x, z, rot] of [[-36, 0, 90], [36, 0, 90], [0, -30, 0], [0, 30, 0]]) add('prop', { prop: 'fence', name: 'Valla caída', position: [x, 0, z], rotation: [0, rot, 0] });

// ---------------- Pirados ----------------
const pirado = (x, z, o = {}) => add('npc', { name: o.name || 'Pirado', characterName: o.tipo || ['Pirado', 'Pirada', 'Pirado'][Math.floor(rnd() * 3)], position: [x, o.y || 0, z], rotation: [0, Math.floor(rnd() * 360), 0], scripts: [scr('Pirado', { modo: o.modo || 'deambular', radio: o.radio ?? 8, vida: o.vida || 70 })] });
for (const [x, z] of [[-8, -46], [4, -44], [12, -50], [-12, -52], [2, -56]]) pirado(x, z, { radio: 10 });
for (const [x, z] of [[-3, 44], [5, 46], [8, 52]]) pirado(x, z);
for (const [x, z] of [[-40, -14], [-42, 2], [-36, -2]]) pirado(x, z, { radio: 6 });
for (const [x, z] of [[40, -10], [42, 4], [38, 8], [44, 22]]) pirado(x, z);
for (const [x, z] of [[-40, -48], [-36, -40], [-42, -36]]) pirado(x, z, { radio: 6 });
pirado(-30, 30, { tipo: 'Pirado grande', vida: 140, radio: 14 });
pirado(30, -28, { tipo: 'Pirado grande', vida: 140, radio: 14 });
for (const [x, z] of [[-34, 50], [40, 50], [50, -18]]) pirado(x, z);
// el del 2ºC (encerrado)
pirado(CX(4) + 0.5, -5, { y: piso(2), modo: 'quieto', radio: 2, name: 'Pirado del 2ºC' });

// entradas de las hordas y sistemas
for (const [x, z] of [[-30, 60], [30, 60], [-30, -60], [30, -60], [-60, 26], [60, 26], [-60, -26], [60, -26]]) zona('Entrada de hordas', x, 1, z, 3, 2, 3);
add('trigger', { name: 'Director de hordas', position: [0, -30, 0], scale: [1, 1, 1], scripts: [scr('Director de hordas', { objetivo: [0, 0, 0] })] });
add('trigger', { name: 'Sistema: supervivencia', position: [2, -30, 0], scale: [1, 1, 1], scripts: [scr('Supervivencia')] });
zona('Zona: Comuna', 0, 6, 0, 44, 14, 36);
zona('Zona: pasillo 2ª planta', 0, piso(2) + 1, 0, 22, 2, 3.2);

// ---------------- Vecinos ----------------
const BIOS = (await import('./vecinos.mjs')).VECINOS;
const chars = [];
for (const v of BIOS) {
  const ch = createCharacter(v.nombre, v.aspecto);
  chars.push(ch);
  let pos, rutaTxt;
  if (v.azotea) { pos = [v.azotea[0][0], YA, v.azotea[0][1]]; rutaTxt = v.azotea.map(([x, z]) => `${x},${z}`).join(';'); }
  else {
    const c = Object.entries(VECINOS).find(([, d]) => d.nombre === v.nombre)[1];
    const y = piso(c.L);
    rutaTxt = ruta(c.ia, c.s, y);
    pos = [r2(CX(c.ia) + 0.2), y, r2(c.s * 4.8)];
  }
  add('npc', { name: v.nombre, characterName: v.nombre, characterId: ch.id, position: pos, rotation: [0, 0, 0], scripts: [scr('Vecino', { ...v.params, ruta: rutaTxt })] });
}

// ---------------- Personajes ----------------
const heroe = createCharacter('Superviviente', { skin: '#d9a77c', shirt: '#3f5a4a', pants: '#2f3540', shoes: '#2a2420', hair: '#2b1d14', hairStyle: 'short', height: 1.75 });
const pirados = [
  createCharacter('Pirado', { skin: '#8e9a7a', shirt: '#4d4a3c', pants: '#36302a', shoes: '#1d1a17', hair: '#2a2a22', hairStyle: 'short', height: 1.76, eyes: '#e8e2a0' }),
  createCharacter('Pirada', { skin: '#94a083', shirt: '#6a3a3a', pants: '#3a3a44', shoes: '#1d1a17', hair: '#3b2a1c', hairStyle: 'long', height: 1.66, eyes: '#e8e2a0' }),
  createCharacter('Pirado grande', { skin: '#7f8c6c', shirt: '#2f3b46', pants: '#2b2b2b', shoes: '#111111', hair: '#1c1c1c', hairStyle: 'none', height: 2.05, bodyWidth: 1.35, eyes: '#ffef8a' }),
];
P.characters = [heroe, ...pirados, ...chars];
for (const e of E) if (e.type === 'npc' && e.characterName && !e.characterId) e.characterId = P.characters.find((c) => c.name === e.characterName)?.id;
for (const e of E) delete e.characterName;

// ---------------- Equipo ----------------
const it = (cat, o) => createItem(cat, o);
P.items = [
  it('weapon', { name: 'Tubería', subtype: 'melee', description: 'Silenciosa y contundente. La mejor amiga del superviviente.', stats: { damage: 22, range: 2.2, cooldown: 0.55 }, parts: [newPart({ shape: 'cylinder', size: [0.07, 0.9, 0.07], pos: [0, 0.35, 0], color: '#7d858e', metal: true })] }),
  it('weapon', { name: 'Bate con clavos', subtype: 'melee', description: 'Golpea fuerte sin hacer apenas ruido.', stats: { damage: 36, range: 2.3, cooldown: 0.6 }, parts: [newPart({ shape: 'cylinder', size: [0.08, 0.95, 0.08], pos: [0, 0.38, 0], color: '#a9773f' }), newPart({ shape: 'sphere', size: [0.16, 0.3, 0.16], pos: [0, 0.75, 0], color: '#6d7077', metal: true })] }),
  it('weapon', { name: 'Machete', subtype: 'melee', description: 'Rápido y letal.', stats: { damage: 30, range: 2.1, cooldown: 0.4 }, parts: [newPart({ shape: 'cylinder', size: [0.05, 0.2, 0.05], pos: [0, 0, 0], color: '#2b2b2b' }), newPart({ shape: 'box', size: [0.09, 0.6, 0.02], pos: [0, 0.4, 0], color: '#dfe6ee', metal: true })] }),
  it('weapon', { name: 'Lanza', subtype: 'melee', description: 'Mantiene a los pirados a distancia.', stats: { damage: 26, range: 3.0, cooldown: 0.7 }, parts: [newPart({ shape: 'cylinder', size: [0.05, 1.5, 0.05], pos: [0, 0.6, 0], color: '#8a5f31' }), newPart({ shape: 'cone', size: [0.08, 0.25, 0.08], pos: [0, 1.45, 0], color: '#cfd6dd', metal: true })] }),
  it('weapon', { name: 'Rifle de caza', subtype: 'ranged', description: 'Gasta Balas. Hace MUCHO ruido: úsalo desde la azotea.', scriptId: SC['Arma con munición'], scriptParams: { danio: 70 }, stats: { damage: 70, range: 80, cooldown: 1.2, speed: 70 }, parts: [newPart({ shape: 'box', size: [0.08, 0.12, 1.1], pos: [0, 0.1, 0.3], color: '#5c4430' }), newPart({ shape: 'cylinder', size: [0.04, 0.7, 0.04], pos: [0, 0.16, 0.9], rot: [90, 0, 0], color: '#2b2b2b', metal: true })] }),
  it('tool', { name: 'Prismáticos', subtype: 'other', description: 'Clic mirando a lo lejos: marca alijos y cuenta pirados.', scriptId: SC['Prismáticos'], stats: { cooldown: 0.5 }, parts: [newPart({ shape: 'cylinder', size: [0.08, 0.18, 0.08], pos: [-0.06, 0.1, 0], rot: [90, 0, 0], color: '#222222' }), newPart({ shape: 'cylinder', size: [0.08, 0.18, 0.08], pos: [0.06, 0.1, 0], rot: [90, 0, 0], color: '#222222' })] }),
  it('tool', { name: 'Martillo', subtype: 'other', description: 'Clic junto a algo dañado para repararlo (2 Madera).', scriptId: SC['Martillo (reparar)'], stats: { cooldown: 0.6 }, parts: [newPart({ shape: 'cylinder', size: [0.04, 0.4, 0.04], pos: [0, 0.15, 0], color: '#8a5f31' }), newPart({ shape: 'box', size: [0.2, 0.07, 0.07], pos: [0, 0.36, 0], color: '#6d7077', metal: true })] }),
  it('tool', { name: 'Palanca', subtype: 'pickaxe', description: 'Desguaza muebles, coches y ruinas para sacar materiales.', stats: { power: 12, range: 2, cooldown: 0.6 }, parts: [newPart({ shape: 'cylinder', size: [0.04, 0.8, 0.04], pos: [0, 0.3, 0], color: '#a22e2e', metal: true }), newPart({ shape: 'box', size: [0.14, 0.04, 0.04], pos: [0.05, 0.7, 0], color: '#a22e2e', metal: true })] }),
  it('consumable', { name: 'Vendas', subtype: 'potion', description: 'Cura 25.', stats: { heal: 25, cooldown: 0.8 }, parts: [newPart({ shape: 'cylinder', size: [0.14, 0.1, 0.14], pos: [0, 0.05, 0], color: '#eeeeee' })] }),
  it('consumable', { name: 'Botiquín', subtype: 'potion', description: 'Cura 60.', stats: { heal: 60, cooldown: 1 }, parts: [newPart({ shape: 'box', size: [0.3, 0.2, 0.12], pos: [0, 0.1, 0], color: '#e0314b' })] }),
  it('consumable', { name: 'Lata de comida', subtype: 'food', description: 'Fría, pero quita el hambre.', scriptId: SC['Comida'], scriptParams: { cura: 5, saciar: 25 }, stats: { cooldown: 0.8 }, parts: [newPart({ shape: 'cylinder', size: [0.1, 0.14, 0.1], pos: [0, 0.07, 0], color: '#b8b2a6', metal: true })] }),
  it('consumable', { name: 'Guiso caliente', subtype: 'food', description: 'Comida de verdad. Cura y llena.', scriptId: SC['Comida'], scriptParams: { cura: 35, saciar: 60 }, stats: { cooldown: 0.8 }, parts: [newPart({ shape: 'cylinder', size: [0.2, 0.1, 0.2], pos: [0, 0.05, 0], color: '#8a4a2a' })] }),
  it('consumable', { name: 'Ensalada de huerto', subtype: 'food', description: 'Del huerto de la azotea.', scriptId: SC['Comida'], scriptParams: { cura: 15, saciar: 35 }, stats: { cooldown: 0.8 }, parts: [newPart({ shape: 'cylinder', size: [0.2, 0.08, 0.2], pos: [0, 0.04, 0], color: '#5aa03a' })] }),
  it('tool', { name: 'Llave maestra', subtype: 'key', description: 'Abre las casas vacías.', stats: { cooldown: 0.3 }, parts: [newPart({ shape: 'box', size: [0.04, 0.3, 0.03], pos: [0, 0.1, 0], color: '#c9a64a', metal: true })] }),
  it('tool', { name: 'Llave del trastero', subtype: 'key', description: 'Etiqueta: TRASTERO – BAJO.', stats: { cooldown: 0.3 }, parts: [newPart({ shape: 'box', size: [0.04, 0.25, 0.03], pos: [0, 0.1, 0], color: '#9aa1a8', metal: true })] }),
  it('tool', { name: 'Pieza de radio', subtype: 'other', description: 'Una válvula y cables. Nico sabrá qué hacer.', stats: { cooldown: 0.3 }, parts: [newPart({ shape: 'box', size: [0.2, 0.12, 0.12], pos: [0, 0.06, 0], color: '#4a6a3a' })] }),
  it('tool', { name: 'Foto familiar', subtype: 'other', description: 'Arrugada. Tu hermana sonríe en la playa.', stats: { cooldown: 0.3 }, parts: [newPart({ shape: 'box', size: [0.18, 0.12, 0.01], pos: [0, 0.06, 0], color: '#d9cfae' })] }),
];
for (const e of E) if (e.type === 'pickup' && e.itemName) { e.itemId = P.items.find((x) => x.name === e.itemName)?.id; delete e.itemName; }
// el trastero del bajo: lo mejor del edificio
add('prop', { prop: 'chest', name: 'Armario: Trastero', position: [CX(6) - 1, 0, CZ(4) + 0.5], scripts: [scr('Alijo / Rebuscar', { contenido: 'Madera:12;Metal:8;Clavos:10;Botiquín:1', tiempo: 3 })] });

// ---------------- Jugador ----------------
add('spawn', { name: 'Inicio: ático', position: [-8, YA + 0.05, -1], rotation: [0, 90, 0] });
P.player = {
  ...P.player, characterId: heroe.id, maxHealth: 100, speed: 4.6, jump: 7.5,
  building: { enabled: true, requireMaterials: true, cost: 10, harvest: true, startMaterials: { Madera: 15, Piedra: 5, Metal: 5 } },
  startItems: ['Tubería', 'Martillo', 'Palanca', 'Vendas', 'Lata de comida'].map((n) => ({ itemId: P.items.find((x) => x.name === n).id, qty: n === 'Vendas' ? 2 : 1 })),
};

// ---------------- Interfaz ----------------
const ui = defaultUI('LA COMUNA');
for (const s of ui.screens) {
  if (s.role === 'main') for (const e of s.elements) {
    if (e.name === 'Título') { e.text = 'LA COMUNA'; e.color = '#e8d28a'; }
    if (e.name === 'Subtítulo' || /subt/i.test(e.name)) e.text = 'Edificio abierto · Supervivencia · Pirados';
    if (e.type === 'button') { e.bg = '#c9a64a'; }
  }
  if (s.role === 'main' && !s.elements.some((e) => /Subt/.test(e.name))) s.elements.push(newElement('text', { name: 'Subtítulo', text: 'Edificio abierto · Supervivencia · Pirados', y: 34, w: 80, h: 6, fontSize: 3.5, color: '#cfc7b0' }));
  if (s.role === 'pause') {
    const b = (text, y, action, o = {}) => newElement('button', { name: text, text, y, action, bg: '#2f3440', color: '#ffffff', ...o });
    s.elements = [
      newElement('text', { name: 'Título', text: 'Pausa', y: 18, h: 12, fontSize: 8, bold: true, color: '#e8d28a' }),
      b('Continuar', 32, 'resume', { bg: '#c9a64a', color: '#111111' }),
      b('Guardar partida', 43, 'message', { target: 'guardar' }),
      b('Cargar partida', 54, 'message', { target: 'cargar' }),
      b('Opciones gráficas', 65, 'options'),
      b('Música sí/no', 76, 'toggleMusic'),
      b('Menú principal', 87, 'menu'),
    ];
  }
  if (s.role === 'main') { s.music = 'b_m_misterio'; s.bg = '#141210'; }
}
P.ui = ui;
P.app = { title: 'La Comuna', icon: null, iconBg: '#2a2620', splash: { bg: '#141210', image: null, text: 'LA COMUNA', textColor: '#e8d28a', duration: 2.5, showBar: true } };

// ---------------- Historia ----------------
P.story = STORY;
P.entities = E;
const final = migrateProject(P);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(final));
console.log('OK', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB', final.entities.length, 'entidades');
