// Sistema de terreno modular por casillas (bloques y rampas)
import * as THREE from 'three';
import { WaterLayer, normalizeWater, hasWater, waterY } from './WaterSystem.js';
import { clamp, makeNoise } from './utils.js';
import { PathSet } from './PathSystem.js';
import { GrassField } from './GrassSystem.js';
import { CaveSystem } from './CaveSystem.js';

export const HEIGHT_STEP = 0.5;   // altura de cada nivel
export const BASE_Y = -11;         // fondo de las columnas
export const MIN_H = -20;
export const MAX_H = 80;   // 40 m: cabe el Teide de Z-Conquest
export const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // dirección de subida de la rampa (dx, dz)
export const DIR_NAMES = ['Norte (+Z)', 'Este (+X)', 'Sur (-Z)', 'Oeste (-X)'];

export const TILE_TYPES = {
  grass: { name: 'Césped', top: '#5fa84a', side: '#7a5534' },
  dirt: { name: 'Tierra', top: '#8a6239', side: '#6b4a2e' },
  sand: { name: 'Arena', top: '#e0cf94', side: '#bfa874' },
  stone: { name: 'Piedra', top: '#8c8f96', side: '#6d7077' },
  brick: { name: 'Ladrillo', top: '#a5533c', side: '#8a4431' },
  wood: { name: 'Madera', top: '#a9773f', side: '#8a5f31' },
  snow: { name: 'Nieve', top: '#f1f5f9', side: '#a9b4bf' },
  volcanic: { name: 'Roca volcánica', top: '#4d4547', side: '#3a3436' },
  picon: { name: 'Picón (lapilli)', top: '#7a3a2c', side: '#5a2a20' },
  blacksand: { name: 'Arena negra', top: '#45403e', side: '#2f2b2a' },
  water: { name: 'Agua', top: '#3a8fd6', side: '#2b6aa0', liquid: true, speed: 0.55 },
  lava: { name: 'Lava', top: '#ff6a1f', side: '#b23a10', liquid: true, speed: 0.45, damage: 30, glow: true },
};

export const newTile = (t = 'grass', h = 0) => ({ t, h, m: 'block', d: 0, r: 2 });

export function createWorld(size = 32, tileSize = 2, fill = 'grass') {
  return {
    size,
    tileSize,
    tiles: Array.from({ length: size * size }, () => newTile(fill, 0)),
    sky: '#8ec9ff',
    fog: true,
    sun: 2.4,
    ambient: 1.0,
    mist: 0,           // bruma 0..1
    showParticleHelpers: true, // esfera amarilla de los emisores en el mundo/juego
    // clima inicial: todas las capas se pueden combinar (0..1, sol 0..2)
    weather: { rain: 0, clouds: 0, sun: 1, wind: 0, windDir: 45, gusts: 0.5, lightning: 0, haze: 0 },
    grassOn: true,
    grassHeight: 0.55,
    grassBase: '#2f7d32',
    grassTip: '#b7e35a',
    style: 'smooth',   // smooth (redondeado) | blocks (bloques)
    round: 0.8,        // metros de redondeo de los bordes
    fade: 1.2,         // metros de fundido entre materiales
    paths: [],
  };
}

export const worldOrigin = (w) => (-w.size * w.tileSize) / 2;
export const getTile = (w, ix, iz) => (ix < 0 || iz < 0 || ix >= w.size || iz >= w.size ? null : w.tiles[iz * w.size + ix]);

export function worldToTile(w, x, z) {
  const o = worldOrigin(w);
  return { ix: Math.floor((x - o) / w.tileSize), iz: Math.floor((z - o) / w.tileSize) };
}

export function tileCenterXZ(w, ix, iz) {
  const o = worldOrigin(w);
  return [o + (ix + 0.5) * w.tileSize, o + (iz + 0.5) * w.tileSize];
}

// Altura del suelo en un punto del mundo (-Infinity si es vacío)
export function heightAtWorld(w, x, z, { liquidSurface = false } = {}) {
  const { ix, iz } = worldToTile(w, x, z);
  const t = getTile(w, ix, iz);
  if (!t || !TILE_TYPES[t.t]) return -Infinity;
  if (liquidSurface && hasWater(t)) return waterY(t);
  let y = t.h * HEIGHT_STEP;
  if (TILE_TYPES[t.t].liquid) return liquidSurface ? y - 0.15 : y - 0.6;
  if (t.m === 'ramp') {
    const [cx, cz] = tileCenterXZ(w, ix, iz);
    const [dx, dz] = DIRS[t.d || 0];
    const u = clamp(((x - cx) * dx + (z - cz) * dz) / w.tileSize + 0.5, 0, 1);
    y += u * (t.r || 2) * HEIGHT_STEP;
  }
  return y;
}

export function generateTerrain(world, kind = 'hills', seed = 1) {
  delete world.grass;
  if (kind === 'sanborondon') return generateSanBorondon(world, seed);
  const n = makeNoise(seed);
  const S = world.size;
  for (let iz = 0; iz < S; iz++) {
    for (let ix = 0; ix < S; ix++) {
      const nx = ix / S, nz = iz / S;
      let h = 0, t = 'grass';
      if (kind === 'hills') h = Math.round((n(nx * 3, nz * 3) - 0.4) * 12);
      else if (kind === 'island') {
        const dx = nx - 0.5, dz = nz - 0.5;
        const d = Math.sqrt(dx * dx + dz * dz) * 2;
        h = Math.round((n(nx * 3 + 10, nz * 3 + 10) * 0.9 + 0.45 - d * 1.1) * 8);
      } else if (kind === 'mountains') h = Math.round(Math.pow(n(nx * 2.5, nz * 2.5), 1.6) * 26 - 3);
      else if (kind === 'canyon') {
        const v = Math.abs(n(nx * 2, nz * 2) - 0.5);
        h = v < 0.06 ? -1 : Math.round(3 + n(nx * 5, nz * 5) * 4);
      }
      if (kind !== 'flat') {
        if (h < 0) { t = 'water'; h = -1; }
        else if (h === 0) t = 'sand';
        else if (h >= 14) t = 'snow';
        else if (h >= 9) t = 'stone';
      }
      world.tiles[iz * S + ix] = newTile(t, clamp(h, MIN_H, MAX_H));
    }
  }
}

// Isla volcánica de San Borondón: volcán con lago en el cráter, barranco con arroyo,
// playas de arena negra y laderas verdes. Devuelve las zonas útiles para colocar el pueblo.
export const SB_RAVINE = [[6, -6], [2, 8], [0, 22], [-1, 36], [-2, 52]];
export const SB_VOLCANO = [8, -14];

function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export function generateSanBorondon(world, seed = 1) {
  const n = makeNoise(seed), n2 = makeNoise(seed + 7), n3 = makeNoise(seed + 13);
  const S = world.size, ts = world.tileSize, o = worldOrigin(world), half = (S * ts) / 2;
  for (let iz = 0; iz < S; iz++) {
    for (let ix = 0; ix < S; ix++) {
      const x = o + (ix + 0.5) * ts, z = o + (iz + 0.5) * ts;
      const nx = x / half, nz = z / half;
      const warp = (n(nx * 1.6 + 5, nz * 1.6 + 5) - 0.5) * 0.5;
      const d = Math.sqrt(nx * nx * 0.95 + nz * nz * 1.1) + warp;
      const base = 1 - d / 0.88;
      const dv = Math.hypot(x - SB_VOLCANO[0], z - SB_VOLCANO[1]) / half;
      let volc = Math.max(0, 1 - dv * 2.4);
      volc = volc * volc * 24;
      if (dv < 0.08) volc -= ((0.08 - dv) / 0.08) * 10;
      const hills = (n2(nx * 3 + 2, nz * 3 + 2) - 0.5) * 6;
      let h, t = 'grass';
      if (base <= 0) { h = -1; t = 'water'; }
      else {
        h = Math.round(1 + base * 6 + hills * Math.min(1, base * 2) + volc);
        if (base < 0.09) { h = Math.min(h, 0); t = n3(nx * 5, nz * 5) > 0.62 ? 'sand' : 'blacksand'; }
        else if (h >= 17) t = 'volcanic';
        else if (h >= 13) t = n3(nx * 6, nz * 6) > 0.5 ? 'picon' : 'volcanic';
        else if (h >= 10) t = n3(nx * 7, nz * 7) > 0.55 ? 'stone' : 'grass';
        else if (n2(nx * 8 + 9, nz * 8) > 0.7) t = 'dirt';
        if (dv < 0.045) { t = 'water'; h = Math.max(h, 12); }
        const dr = distToPolyline(x, z, SB_RAVINE);
        if (dr < 4.5 && base > 0.05 && dv > 0.12) {
          const floor = Math.max(0, Math.round(h * 0.25));
          h = dr < 1.8 ? floor : Math.min(h, floor + Math.round((dr - 1.8) * 1.2));
          t = dr < 1.6 ? 'water' : 'volcanic';
          if (t === 'water') h = Math.max(0, floor);
        }
      }
      world.tiles[iz * S + ix] = newTile(t, clamp(h, MIN_H, MAX_H));
    }
  }
}

// Aplana un rectángulo (coordenadas de mundo) con borde suavizado. Devuelve la altura (en niveles)
export function flattenArea(world, x0, z0, x1, z1, { level = null, feather = 3, type = null } = {}) {
  const S = world.size, ts = world.tileSize, o = worldOrigin(world);
  const inside = [];
  for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
    const x = o + (ix + 0.5) * ts, z = o + (iz + 0.5) * ts;
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1) inside.push(world.tiles[iz * S + ix].h);
  }
  inside.sort((a, b) => a - b);
  const L = level ?? Math.max(1, inside[Math.floor(inside.length / 2)] ?? 1);
  const fz = feather * ts;
  for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
    const x = o + (ix + 0.5) * ts, z = o + (iz + 0.5) * ts;
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
    const d = Math.hypot(dx, dz);
    if (d > fz) continue;
    const t = world.tiles[iz * S + ix];
    if (d === 0) { t.h = L; t.m = 'block'; if (type) t.t = type; else if (TILE_TYPES[t.t]?.liquid) t.t = 'grass'; continue; }
    if (TILE_TYPES[t.t]?.liquid) continue;
    const k = d / fz;
    t.h = Math.round(L + (t.h - L) * k);
  }
  return L;
}

// Cambia el tamaño del mundo manteniendo el contenido centrado
export function resizeWorld(world, newSize) {
  const old = world.size, off = Math.floor((newSize - old) / 2);
  const tiles = Array.from({ length: newSize * newSize }, () => newTile('grass', 0));
  for (let iz = 0; iz < old; iz++) {
    for (let ix = 0; ix < old; ix++) {
      const nx = ix + off, nz = iz + off;
      if (nx >= 0 && nz >= 0 && nx < newSize && nz < newSize) tiles[nz * newSize + nx] = world.tiles[iz * old + ix];
    }
  }
  if (typeof world.grass === 'string' && world.grass.length === old * old) {
    const g = new Array(newSize * newSize).fill('0');
    for (let iz = 0; iz < old; iz++) for (let ix = 0; ix < old; ix++) {
      const nx = ix + off, nz = iz + off;
      if (nx >= 0 && nz >= 0 && nx < newSize && nz < newSize) g[nz * newSize + nx] = world.grass[iz * old + ix];
    }
    world.grass = g.join('');
  } else delete world.grass;
  world.size = newSize;
  world.tiles = tiles;
}

// ---------- Geometrías y materiales compartidos ----------
function shared(o) { o.userData.shared = true; return o; }
const BOX_GEO = shared(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
const WEDGE_GEO = shared(makeWedge());
const PLANE_GEO = shared(new THREE.PlaneGeometry(1, 1));
const MATS = {};

function makeWedge() {
  // Cuña: lado bajo en z=-0.5 (y=0), lado alto en z=+0.5 (y=1)
  const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0.5, 0, 0.5], D = [-0.5, 0, 0.5], E = [-0.5, 1, 0.5], F = [0.5, 1, 0.5];
  const tris = [A, E, F, A, F, B, /* rampa */ D, C, F, D, F, E, /* fondo alto */ A, B, C, A, C, D, /* base */ A, D, E, /* lado */ B, F, C /* lado */];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  g.addGroup(0, 6, 0);
  g.addGroup(6, 18, 1);
  return g;
}

function mats(type) {
  if (MATS[type]) return MATS[type];
  const d = TILE_TYPES[type];
  const extra = d.liquid ? { transparent: true, opacity: 0.78 } : {};
  const top = shared(new THREE.MeshStandardMaterial({ color: d.top, roughness: d.liquid ? 0.25 : 0.9, emissive: d.glow ? d.top : '#000000', emissiveIntensity: d.glow ? 0.6 : 0, ...extra }));
  const side = shared(new THREE.MeshStandardMaterial({ color: d.side, roughness: 0.95, emissive: d.glow ? d.side : '#000000', emissiveIntensity: d.glow ? 0.4 : 0, ...extra }));
  return (MATS[type] = { top, side });
}

const vhash = (x, z) => {
  let h = (x * 374761393 + z * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

function hex3(c) { const k = new THREE.Color(c); return [k.r, k.g, k.b]; }

// Desenfoque gaussiano separable sobre una rejilla V×V (ignora celdas NaN)
function blurGrid(src, V, R, channels = 1) {
  if (R < 1) return src;
  const sigma = R / 2, w = new Float32Array(2 * R + 1);
  for (let k = -R; k <= R; k++) w[k + R] = Math.exp(-(k * k) / (2 * sigma * sigma));
  const acc = new Float32Array(channels);
  const pass = (inp, horiz) => {
    const out = new Float32Array(inp.length);
    for (let j = 0; j < V; j++) {
      for (let i = 0; i < V; i++) {
        const o = (j * V + i) * channels;
        if (isNaN(inp[o])) { for (let c = 0; c < channels; c++) out[o + c] = NaN; continue; }
        acc.fill(0);
        let ws = 0;
        for (let k = -R; k <= R; k++) {
          const ii = horiz ? i + k : i, jj = horiz ? j : j + k;
          if (ii < 0 || jj < 0 || ii >= V || jj >= V) continue;
          const q = (jj * V + ii) * channels;
          if (isNaN(inp[q])) continue;
          const wk = w[k + R];
          for (let c = 0; c < channels; c++) acc[c] += inp[q + c] * wk;
          ws += wk;
        }
        for (let c = 0; c < channels; c++) out[o + c] = acc[c] / ws;
      }
    }
    return out;
  };
  return pass(pass(src, true), false);
}

const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class Terrain {
  constructor(world) {
    this.world = world;
    this.world.paths ??= [];
    this.group = new THREE.Group();
    this.group.name = 'Terreno';
    this.meshes = [];
    this.paths = new PathSet(this);
    this.group.add(this.paths.group);
    this.grass = new GrassField(this);
    this.group.add(this.grass.group);
    this.caves = new CaveSystem(this);
    this.rebuild();
  }

  get size() { return this.world.size; }
  get ts() { return this.world.tileSize; }
  get smooth() { return this.world.style !== 'blocks' && !!this.H; }
  tileAt(x, z) { const { ix, iz } = worldToTile(this.world, x, z); return getTile(this.world, ix, iz); }
  liquidAt(x, z) {
    const t = this.tileAt(x, z);
    if (!t) return null;
    // colada de lava aún caliente: quema
    if (this.water?.lavaHotAt?.(x, z) && !hasWater(t)) return TILE_TYPES.lava;
    if (hasWater(t)) return waterY(t) > this.heightAt(x, z) + 0.05 ? (t.lq === 'lava' ? TILE_TYPES.lava : TILE_TYPES.water) : null;
    return TILE_TYPES[t.t]?.liquid ? TILE_TYPES[t.t] : null;
  }

  heightAt(x, z, opts) {
    if (!this.smooth) return heightAtWorld(this.world, x, z, opts);
    const t = this.tileAt(x, z);
    if (!t || !TILE_TYPES[t.t]) return -Infinity;
    if (opts?.liquidSurface && hasWater(t)) return waterY(t);
    if (opts?.liquidSurface && TILE_TYPES[t.t].liquid) return t.h * HEIGHT_STEP - 0.15;
    const { V, step, o, H } = this.grid;
    const N = V - 1;
    const fx = (x - o) / step, fz = (z - o) / step;
    const i = clamp(Math.floor(fx), 0, N - 1), j = clamp(Math.floor(fz), 0, N - 1);
    const u = fx - i, v = fz - j;
    const a = H[j * V + i], b = H[j * V + i + 1], c = H[(j + 1) * V + i], d = H[(j + 1) * V + i + 1];
    if (isNaN(a) || isNaN(b) || isNaN(c) || isNaN(d)) return heightAtWorld(this.world, x, z, opts);
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  // Superficies de rampas y puentes (para la física)
  pathSurfaces(x, z) { return this.paths.surfacesAt(x, z); }

  rebuild() {
    normalizeWater(this.world);
    this.disposeTerrain();
    this.H = null;
    // zonas con cuevas: el terreno normal no se dibuja ahí (lo dibuja la malla 3D)
    this.caves.computeColumns();
    this._caveKeys = [...this.caves.cols.keys()].join('|');
    if (this.world.style === 'blocks') this.buildBlocks();
    else this.buildSmooth();
    this.buildCaves();
    this.rebuildPaths();
    this.rebuildWater();
  }

  buildCaves() {
    this.meshes = this.meshes.filter((m) => !m.userData.cave);
    for (const m of this.caves.build(TILE_TYPES, (x, z) => this.tileAt(x, z))) this._add(m);
  }

  // Tras excavar: si cambian las zonas con cuevas hay que rehacer el terreno; si no, solo las cuevas
  rebuildCaves() {
    this.caves.computeColumns();
    const keys = [...this.caves.cols.keys()].join('|');
    if (keys !== this._caveKeys) { this.rebuild(); return; }
    this.buildCaves();
  }

  // Llenado por lluvia en túneles/cuevas: sube el nivel del agua existente hasta
  // un máximo y, si está activado, rellena casillas vacías con agua somera.
  rainFillWater(rain, dt, opts = {}) {
    const caves = this.caves;
    if (!caves || !caves.has() || rain <= 0.01) return;
    const tiles = this.world?.tiles;
    if (!tiles) return;
    const S = this.world.size;
    const ts = this.world.tileSize;
    const o = -S * ts / 2;
    const maxRise = opts.maxRise ?? 4;
    const rate = opts.rate ?? 0.4;
    const fillEmpty = opts.fillEmpty !== false;
    const fillLevel = opts.fillLevel ?? 1;
    const inc = rain * rate * dt;
    for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
      const t = tiles[iz * S + ix];
      if (!t || t.t === 'void') continue;
      const cx = o + (ix + 0.5) * ts;
      const cz = o + (iz + 0.5) * ts;
      if (!caves.columnAt(cx, cz)) continue;
      if (hasWater(t)) {
        const maxW = t.h + maxRise;
        if (t.w < maxW) t.w = Math.min(maxW, t.w + inc);
      } else if (fillEmpty) {
        if (rain > 0.4) {
          t._rainFillAcc = (t._rainFillAcc || 0) + dt * rain;
          if (t._rainFillAcc > 2) {
            t.w = t.h + fillLevel;
            t._rainFillAcc = 0;
          }
        }
      }
    }
  }

  // Suelo bajo unos pies (tiene en cuenta las cuevas)
  groundAt(x, z, feetY) { return this.caves.columnAt(x, z) ? this.caves.groundAt(x, z, feetY) : this.heightAt(x, z); }

  rebuildWater() {
    this.water ??= new WaterLayer(this);
    if (!this.water.group.parent) this.group.add(this.water.group);
    const before = this.water.lavaTiles ? new Set(this.water.lavaTiles) : null;
    try { this.water.build(); } catch (e) { console.warn('Agua', e); }
    const after = this.water.lavaTiles;
    let changed = (!before && !!after?.size) || (!!before && (!after || before.size !== after.size));
    if (!changed && before && after) for (const k of before) if (!after.has(k)) { changed = true; break; }
    // sin hierba bajo las coladas de lava
    if (changed) this.grass?.rebuild();
  }

  rebuildPaths() { this.paths.rebuild(); this.grass.rebuild(); }
  rebuildGrass() { this.grass.rebuild(); }

  _add(mesh) { mesh.userData.terrain = true; this.group.add(mesh); this.meshes.push(mesh); }

  // ---------- Estilo suave: bordes redondeados y fundido entre materiales ----------
  buildSmooth() {
    const w = this.world, ts = w.tileSize, S = w.size;
    const SUB = S > 64 ? 2 : S > 40 ? 3 : 4;
    const step = ts / SUB, N = S * SUB, V = N + 1, o = worldOrigin(w);
    const maxC = o + S * ts - 1e-3;
    const base = new Float32Array(V * V), top = new Float32Array(V * V * 3), side = new Float32Array(V * V * 3);
    for (let j = 0; j < V; j++) {
      for (let i = 0; i < V; i++) {
        const x = Math.min(o + i * step, maxC), z = Math.min(o + j * step, maxC);
        const k = j * V + i;
        const { ix, iz } = worldToTile(w, x, z);
        const t = getTile(w, ix, iz);
        const def = t && TILE_TYPES[t.t];
        if (!def) { base[k] = NaN; top.fill(NaN, k * 3, k * 3 + 3); side.fill(NaN, k * 3, k * 3 + 3); continue; }
        base[k] = heightAtWorld(w, x, z);
        const tc = hex3(def.liquid ? def.side : def.top), sc = hex3(def.side);
        top.set(tc, k * 3);
        side.set(sc, k * 3);
      }
    }
    const H = blurGrid(base, V, Math.round((w.round ?? 0.8) / step));
    const fadeR = Math.round((w.fade ?? 1.2) / step);
    const TC = blurGrid(top, V, fadeR, 3), SC = blurGrid(side, V, fadeR, 3);
    this.H = H;
    this.grid = { V, step, o, H };

    const pos = new Float32Array(V * V * 3);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const k = j * V + i;
      pos[k * 3] = o + i * step; pos[k * 3 + 1] = isNaN(H[k]) ? BASE_Y : H[k]; pos[k * 3 + 2] = o + j * step;
    }
    const idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const t = getTile(w, Math.floor(i / SUB), Math.floor(j / SUB));
      if (!t || !TILE_TYPES[t.t]) continue;
      if (this.caves.columnAt(o + (i + 0.5) * step, o + (j + 0.5) * step)) continue;
      const a = j * V + i, b = a + 1, c = a + V, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const nrm = geo.getAttribute('normal');
    const colors = new Float32Array(V * V * 3);
    for (let k = 0; k < V * V; k++) {
      const slope = smoothstep(0.22, 0.55, 1 - nrm.getY(k));
      const vary = 0.94 + vhash(k % V, (k / V) | 0) * 0.1;
      for (let c = 0; c < 3; c++) {
        const tc = isNaN(TC[k * 3 + c]) ? 0.5 : TC[k * 3 + c], sc = isNaN(SC[k * 3 + c]) ? 0.4 : SC[k * 3 + c];
        colors[k * 3 + c] = (tc + (sc - tc) * slope) * vary;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    ground.castShadow = true;
    ground.receiveShadow = true;
    this._add(ground);

    // Faldón en el borde del mapa
    const sk = [], ski = [];
    const edge = (list) => {
      const b0 = sk.length / 3;
      for (const k of list) { sk.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], pos[k * 3], BASE_Y, pos[k * 3 + 2]); }
      for (let n = 0; n < list.length - 1; n++) { const a = b0 + n * 2; ski.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    };
    const range = (f) => Array.from({ length: V }, (_, n) => f(n));
    edge(range((n) => n)); edge(range((n) => N * V + n)); edge(range((n) => n * V)); edge(range((n) => n * V + N));
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sk, 3));
    sg.setIndex(ski);
    sg.computeVertexNormals();
    const skirt = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 1, side: THREE.DoubleSide }));
    skirt.receiveShadow = true;
    this.group.add(skirt);
    this.meshes.push(skirt);

    // Superficie de los líquidos
    const liquids = {};
    w.tiles.forEach((t, i) => { if (t && TILE_TYPES[t.t]?.liquid) (liquids[t.t] ??= []).push(i); });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), sc = new THREE.Vector3(ts, ts, 1), p = new THREE.Vector3();
    for (const [type, list] of Object.entries(liquids)) {
      const d = TILE_TYPES[type];
      const mat = new THREE.MeshStandardMaterial({ color: d.top, transparent: true, opacity: 0.8, roughness: 0.15, metalness: 0.1, emissive: d.glow ? d.top : '#000000', emissiveIntensity: d.glow ? 0.8 : 0 });
      const im = new THREE.InstancedMesh(PLANE_GEO, mat, list.length);
      list.forEach((i, n) => {
        const t = w.tiles[i];
        p.set(o + ((i % S) + 0.5) * ts, t.h * HEIGHT_STEP - 0.15, o + (((i / S) | 0) + 0.5) * ts);
        im.setMatrixAt(n, m4.compose(p, q, sc));
      });
      im.receiveShadow = true;
      this.group.add(im);
      this.meshes.push(im);
    }
  }

  // ---------- Estilo bloques ----------
  buildBlocks() {
    const w = this.world, S = w.size, ts = w.tileSize, o = worldOrigin(w);
    const buckets = {};
    for (let i = 0; i < w.tiles.length; i++) {
      const t = w.tiles[i];
      if (!t || !TILE_TYPES[t.t]) continue;
      if (this.caves.columnAt(o + ((i % S) + 0.5) * ts, o + (((i / S) | 0) + 0.5) * ts)) continue;
      const b = (buckets[t.t] ??= { blocks: [], ramps: [] });
      b.blocks.push(i);
      if (t.m === 'ramp' && !TILE_TYPES[t.t].liquid) b.ramps.push(i);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const col = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0);

    for (const [type, b] of Object.entries(buckets)) {
      const { top, side } = mats(type);
      const def = TILE_TYPES[type];
      const blocks = new THREE.InstancedMesh(BOX_GEO, [side, side, top, side, side, side], b.blocks.length);
      b.blocks.forEach((i, k) => {
        const t = w.tiles[i], ix = i % S, iz = (i / S) | 0;
        const topY = t.h * HEIGHT_STEP - (def.liquid ? 0.15 : 0);
        p.set(o + (ix + 0.5) * ts, BASE_Y, o + (iz + 0.5) * ts);
        s.set(ts, Math.max(0.02, topY - BASE_Y), ts);
        q.identity();
        blocks.setMatrixAt(k, m4.compose(p, q, s));
        blocks.setColorAt(k, col.setScalar(0.92 + vhash(ix, iz) * 0.14));
      });
      blocks.castShadow = !def.liquid;
      blocks.receiveShadow = true;
      blocks.userData.terrain = true;
      this.group.add(blocks);
      this.meshes.push(blocks);

      if (b.ramps.length) {
        const ramps = new THREE.InstancedMesh(WEDGE_GEO, [top, side], b.ramps.length);
        b.ramps.forEach((i, k) => {
          const t = w.tiles[i], ix = i % S, iz = (i / S) | 0;
          p.set(o + (ix + 0.5) * ts, t.h * HEIGHT_STEP, o + (iz + 0.5) * ts);
          s.set(ts, (t.r || 2) * HEIGHT_STEP, ts);
          q.setFromAxisAngle(Y, (t.d || 0) * Math.PI / 2);
          ramps.setMatrixAt(k, m4.compose(p, q, s));
          ramps.setColorAt(k, col.setScalar(0.92 + vhash(ix, iz) * 0.14));
        });
        ramps.castShadow = true;
        ramps.receiveShadow = true;
        ramps.userData.terrain = true;
        this._add(ramps);
      }
    }
  }

  disposeTerrain() {
    for (const m of this.meshes) {
      this.group.remove(m);
      if (m.isInstancedMesh) { m.dispose(); if (!m.material.userData?.shared && !Array.isArray(m.material)) m.material.dispose(); }
      else { m.geometry.dispose(); if (!m.userData.cave) m.material.dispose(); }
    }
    this.meshes = [];
  }

  dispose() { this.disposeTerrain(); this.paths.dispose(); this.grass.dispose(); this.water?.dispose(); this.water?.splashes?.dispose(); }
}
