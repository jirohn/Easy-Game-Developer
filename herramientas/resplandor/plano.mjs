// Plano del Overlook (planta baja): habitaciones, puertas, grafo de navegación de Jack
// y un validador que comprueba que todo se puede recorrer antes de escribir el proyecto.
//
// Rejilla de 8 × 6 celdas de 4 m (x de -16 a 16, z de -12 a 12). Altura de planta: 3 m.
// Cada letra es la habitación de esa celda. Entre celdas de distinta habitación se levanta
// un tabique; si hay una puerta en DOORS, el tabique lleva hueco y hoja de puerta.

export const CX = (i) => -14 + 4 * i;   // centro de la columna i
export const CZ = (j) => -10 + 4 * j;   // centro de la fila j
export const EX = (k) => -16 + 4 * k;   // borde x entre columnas
export const EZ = (k) => -12 + 4 * k;   // borde z entre filas
export const COLS = 8, ROWS = 6;

export const ROOMS = {
  S: { name: 'Gran Salón', zone: 'Zona: Gran Salon', floor: 'wood' },
  D: { name: 'Despacho de Jack', zone: 'Zona: Despacho', floor: 'wood' },
  B: { name: 'Baño de la 237', zone: 'Zona: Bano 237', floor: 'stone' },
  H: { name: 'Habitación 237', zone: 'Zona: Habitacion 237', floor: 'wood' },
  T: { name: 'Suite', zone: 'Zona: Suite', floor: 'wood' },
  U: { name: 'Baño de la suite', zone: 'Zona: Bano de la suite', floor: 'stone' },
  P: { name: 'Pasillo', zone: 'Zona: Pasillo', floor: 'carpet' },
  C: { name: 'Comedor', zone: 'Zona: Comedor', floor: 'wood' },
  K: { name: 'Cocina', zone: 'Zona: Cocina', floor: 'stone' },
  A: { name: 'Despensa', zone: 'Zona: Despensa', floor: 'stone' },
  F: { name: 'Cámara frigorífica', zone: 'Zona: Frigorifico', floor: 'metal' },
};

// fila j = 0 (norte, z = -12) … fila 5 (sur, z = 12); columna i = 0 (oeste) … 7 (este)
export const PLAN = [
  'SSSDBBUU',
  'SSSDHHTT',
  'SSSDHHTT',
  'PPPPPPPP',
  'CCCKKAFF',
  'CCCKKAFF',
];
export const roomAt = (i, j) => (i < 0 || j < 0 || i >= COLS || j >= ROWS ? null : PLAN[j][i]);

// Puertas interiores. gate = capítulo que la desbloquea; llave = objeto que la abre.
export const DOORS = [
  { name: 'Puerta del salón', a: [1, 2], b: [1, 3] },
  { name: 'Puerta del salón al despacho', a: [2, 1], b: [3, 1] },
  { name: 'Puerta del despacho', a: [3, 2], b: [3, 3] },
  { name: 'Puerta de la 237', a: [5, 2], b: [5, 3], cerrada: true, gate: 'noche2', mensaje: 'La 237 está cerrada. Algo respira al otro lado.' },
  { name: 'Puerta del baño de la 237', a: [5, 1], b: [5, 0] },
  { name: 'Puerta de la suite', a: [6, 2], b: [6, 3], cerrada: true, llave: 'Llave maestra', flag: 'suiteAbierta', evento: 'suiteAbierta', mensaje: 'Cerrada con llave. En la placa del pomo pone: 237.' },
  { name: 'Puerta del baño de la suite', a: [7, 1], b: [7, 0] },
  { name: 'Puerta del comedor', a: [1, 4], b: [1, 3] },
  { name: 'Puerta de servicio', a: [2, 5], b: [3, 5] },
  { name: 'Puerta de la cocina', a: [4, 4], b: [4, 3] },
  { name: 'Puerta de la despensa', a: [4, 5], b: [5, 5], cerrada: true, gate: 'noche3', mensaje: 'La despensa está atrancada desde dentro.' },
  { name: 'Puerta de la cámara', a: [5, 4], b: [6, 4], cerrada: true, vida: 0, mensaje: 'Una cadena y un candado cubiertos de escarcha.' },
];

// Puertas de fachada (no se pueden cruzar) y el ascensor
export const FACADE_DOORS = [
  { name: 'Puerta principal', cell: [1, 5], side: 'S', mensaje: 'La nieve ha sepultado la entrada. No se puede salir por aquí.' },
  { name: 'Puerta del portal', cell: [0, 3], side: 'W', mensaje: 'La ventisca ha sellado el portal oeste.' },
  { name: 'Ascensor', cell: [7, 3], side: 'E', elevator: true },
];

// Borde compartido entre dos celdas vecinas → posición y giro de la pieza de muro
export function edgeBetween(a, b) {
  const [ai, aj] = a, [bi, bj] = b;
  if (aj === bj && Math.abs(ai - bi) === 1) return { x: EX(Math.max(ai, bi)), z: CZ(aj), rot: 90 };
  if (ai === bi && Math.abs(aj - bj) === 1) return { x: CX(ai), z: EZ(Math.max(aj, bj)), rot: 0 };
  throw new Error(`Celdas no vecinas: ${a} / ${b}`);
}

export function facadeEdge(cell, side) {
  const [i, j] = cell;
  if (side === 'N') return { x: CX(i), z: EZ(j), rot: 0 };
  if (side === 'S') return { x: CX(i), z: EZ(j + 1), rot: 0 };
  if (side === 'W') return { x: EX(i), z: CZ(j), rot: 90 };
  return { x: EX(i + 1), z: CZ(j), rot: 90 };
}

const key = (a, b) => [a.join(','), b.join(',')].sort().join('|');
export const doorBetween = (a, b) => DOORS.find((d) => key(d.a, d.b) === key(a, b)) || null;

// Todos los bordes interiores y de fachada con lo que lleva cada uno
export function listEdges() {
  const out = [];
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    const r = roomAt(i, j);
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const ni = i + di, nj = j + dj, nr = roomAt(ni, nj);
      if (!nr || nr === r) continue;
      out.push({ a: [i, j], b: [ni, nj], rooms: [r, nr], door: doorBetween([i, j], [ni, nj]), ...edgeBetween([i, j], [ni, nj]) });
    }
    const sides = [];
    if (j === 0) sides.push('N');
    if (j === ROWS - 1) sides.push('S');
    if (i === 0) sides.push('W');
    if (i === COLS - 1) sides.push('E');
    for (const side of sides) {
      const fd = FACADE_DOORS.find((f) => f.cell[0] === i && f.cell[1] === j && f.side === side) || null;
      out.push({ a: [i, j], side, rooms: [r], facade: true, facadeDoor: fd, ...facadeEdge([i, j], side) });
    }
  }
  return out;
}

// ---------- Grafo de navegación (centros de celda + puertas) ----------
export function buildNav() {
  const nodes = [], edges = [], doors = {};
  const cellId = (i, j) => j * COLS + i;
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) nodes.push([CX(i), CZ(j)]);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const ni = i + di, nj = j + dj;
      if (!roomAt(ni, nj)) continue;
      if (roomAt(ni, nj) === roomAt(i, j)) edges.push([cellId(i, j), cellId(ni, nj)]);
    }
  }
  for (const d of DOORS) {
    const e = edgeBetween(d.a, d.b);
    const id = nodes.length;
    nodes.push([e.x, e.z]);
    doors[id] = d.name;
    edges.push([cellId(...d.a), id], [id, cellId(...d.b)]);
  }
  return { nodes, edges, doors, cellId };
}

// "x,z;x,z…" / "a-b;…" / "id:Nombre;…" para los parámetros de Jack
export function navParams() {
  const n = buildNav();
  return {
    nodos: n.nodes.map(([x, z]) => `${x},${z}`).join(';'),
    aristas: n.edges.map(([a, b]) => `${a}-${b}`).join(';'),
    puertas: Object.entries(n.doors).map(([id, name]) => `${id}:${name}`).join(';'),
  };
}

export const cellOf = (x, z) => [Math.floor((x + 16) / 4), Math.floor((z + 12) / 4)];

// ---------- Validación ----------
// solids: [{ name, min:[x,y,z], max:[x,y,z] }] cajas colisionables (muebles)
// spots: [{ name, x, z }] cosas con las que hay que interactuar
export function validate({ solids = [], spots = [], spawn, required = [] }) {
  const errors = [];
  const n = buildNav();
  // 1) habitaciones alcanzables desde el inicio (las puertas con gate/llave/puzle cuentan:
  //    se abren durante la historia; las de fachada no)
  const adj = new Map();
  const link = (a, b) => { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); };
  n.edges.forEach(([a, b]) => link(a, b));
  const start = n.cellId(...cellOf(spawn[0], spawn[2]));
  const seen = new Set([start]), q = [start];
  while (q.length) { const c = q.shift(); for (const x of adj.get(c) || []) if (!seen.has(x)) { seen.add(x); q.push(x); } }
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    if (!seen.has(n.cellId(i, j))) errors.push(`Celda inalcanzable (${i},${j}) de ${ROOMS[roomAt(i, j)].name}`);
  }
  for (const r of required) if (!Object.keys(ROOMS).includes(r)) errors.push('Habitación desconocida: ' + r);
  for (const s of spots) {
    const [i, j] = cellOf(s.x, s.z);
    if (!roomAt(i, j)) errors.push(`"${s.name}" está fuera del hotel (${s.x}, ${s.z})`);
    else if (!seen.has(n.cellId(i, j))) errors.push(`"${s.name}" está en una celda inalcanzable`);
  }
  // 2) ningún mueble corta un tramo del grafo (Jack se quedaría atascado)
  const R = 0.36;
  const segHitsBox = (ax, az, bx, bz, b) => {
    const minx = b.min[0] - R, maxx = b.max[0] + R, minz = b.min[2] - R, maxz = b.max[2] + R;
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az;
    for (const [p, d, lo, hi] of [[ax, dx, minx, maxx], [az, dz, minz, maxz]]) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
      let ta = (lo - p) / d, tb = (hi - p) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
    return true;
  };
  for (const [a, b] of n.edges) {
    const [ax, az] = n.nodes[a], [bx, bz] = n.nodes[b];
    for (const s of solids) {
      if (s.max[1] < 0.62) continue; // lo bajo se pisa
      if (segHitsBox(ax, az, bx, bz, s)) errors.push(`"${s.name}" bloquea el paso (${ax},${az})→(${bx},${bz})`);
    }
  }
  // 3) los nodos no caen dentro de un mueble
  n.nodes.forEach(([x, z], id) => {
    for (const s of solids) if (s.max[1] >= 0.62 && x > s.min[0] - R && x < s.max[0] + R && z > s.min[2] - R && z < s.max[2] + R) errors.push(`Nodo ${id} (${x},${z}) dentro de "${s.name}"`);
  });
  return errors;
}
