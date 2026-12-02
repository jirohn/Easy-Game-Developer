// Piezas modulares editables: shapes, huecos por cutter y emisores de partículas.
// Las definiciones viven en project.parts y las usa también BuildSystem al
// construir las entidades de construcción (type: 'build').
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILD_MATERIALS, BUILD_PIECES } from './BuildSystem.js';
import { ModelCache, instantiateModel, applyModelOverride } from './ModelSystem.js';
import { visibleBox } from './MeshCollider.js';
import { ensureEmitter, createPartEmitters } from './ParticleSystem.js';
import { clone, DEG, round, uid } from './utils.js';
import { meshGeometry } from './ShapeEdit.js';
import { textureFromRef } from './PrefabSystem.js';
import { AssetStore } from './AssetStore.js';
import { applyMaterialLayers } from './MaterialLayers.js';

// De dónde salen las imágenes de las texturas de las shapes (en el juego exportado lo cambia PlayMode)
let partGetBuffer = (id) => AssetStore.get(id);
export const getPartBuffer = (id) => partGetBuffer(id);
export function setPartBufferGetter(fn) { if (fn) partGetBuffer = fn; }

export { PARTICLE_PRESETS, PARTICLE_SHAPES, newEmitter, migrateEmitter, createParticleEmitter, createPartEmitters, applyPreset } from './ParticleSystem.js';

export const PART_SHAPES = {
  box: 'Caja (extrudible)',
  plane: 'Plano',
  cylinder: 'Cilindro',
  cone: 'Cono',
  sphere: 'Esfera',
  ramp: 'Cuña / rampa',
  model: 'Modelo 3D',
};

// ¿Es un adorno? Se ve aparte (con su material, textura o modelo) aunque la pieza use un modelo 3D,
// y no estira ese modelo. Las shapes añadidas con «+ Caja», «+ Cilindro»… lo son por defecto.
const DEFAULT_SHAPE_NAMES = new Set(Object.values(PART_SHAPES));
export function isDecorShape(s) {
  if (!s || s.cutter) return false;
  if (s.decor !== undefined) return !!s.decor;
  const base = String(s.name || '').replace(/( \(copia\))+$/, '');
  return DEFAULT_SHAPE_NAMES.has(base);
}

export function newShape(o = {}) {
  return { id: uid('shape'), kind: 'box', name: 'Shape', pos: [0, 0, 0], size: [4, 3, 0.25], rot: [0, 0, 0], color: '', cutter: false, ...o };
}

export function newPart(o = {}) {
  return {
    id: uid('part'), name: 'Nueva pieza', category: 'custom', material: 'wood',
    breakable: true, hp: BUILD_MATERIALS.wood.hp, shapes: [], particles: [], model: null,
    variants: [], variantPick: 'random', ...o,
  };
}

// Una variante es una versión autoral de la misma part: puede tener sus propias
// shapes (copia independiente) y ajustes de material. Si no define shapes usa
// las de la pieza base, pero con su color/material aplicado.
export function newVariant(o = {}) {
  return {
    id: uid('var'), name: 'Variante', active: true, shapes: [],
    color: '', roughness: null, metalness: null, emissive: '', emissiveIntensity: null,
    ...o,
  };
}

function hashSeed(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

// Devuelve el id de una variante. 'random' usa la semilla (o Math.random si no
// hay), 'cycle' reparte las piezas por turnos. El resultado se guarda siempre en
// la entidad para que la pieza no cambie al recargar el proyecto.
export function pickVariant(part, seed) {
  const list = (part?.variants || []).filter((v) => v.active !== false);
  if (!list.length) return '';
  if (part.variantPick === 'cycle') {
    const i = Math.abs(Math.floor(part.variantCycle || 0)) % list.length;
    part.variantCycle = i + 1;
    return list[i].id;
  }
  const r = typeof seed === 'number' ? seed : seed === undefined ? Math.random() : hashSeed(String(seed));
  const i = Math.min(list.length - 1, Math.max(0, Math.floor(Math.abs(r) * list.length)));
  return list[i].id;
}

// Part "resuelta": misma definición pero con la geometría y el material de la
// variante elegida. No se escribe en el proyecto, solo se usa al construir.
export function resolvePart(part, variantId) {
  if (!part) return part;
  const v = (part.variants || []).find((x) => x.id === variantId);
  if (!v) return part;
  const out = { ...part, variantId: v.id, materialProps: {
    color: v.color || '',
    roughness: v.roughness,
    metalness: v.metalness,
    emissive: v.emissive || '',
    emissiveIntensity: v.emissiveIntensity,
  } };
  if (v.shapes?.length) out.shapes = v.shapes;
  return out;
}

const box = (name, size, pos, color = '', cutter = false) => newShape({ name, size, pos, color, cutter });

// Marcos (y manecilla/cristal) de puertas y ventanas: adornos que el cutter del hueco no recorta.
function doorFrameShapes() {
  return [
    newShape({ kind: 'box', name: 'Jamba izq.', pos: [-0.72, 1.16, 0], size: [0.16, 2.34, 0.34], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'box', name: 'Jamba der.', pos: [0.72, 1.16, 0], size: [0.16, 2.34, 0.34], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'box', name: 'Dintel', pos: [0, 2.38, 0], size: [1.6, 0.16, 0.34], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'sphere', name: 'Manecilla', pos: [0.6, 1.12, 0.16], size: [0.09, 0.09, 0.09], decor: true, noCut: true, color: '#d8b25a' }),
  ];
}
function windowFrameShapes() {
  return [
    newShape({ kind: 'box', name: 'Marco sup.', pos: [0, 2.16, 0], size: [1.6, 0.12, 0.32], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'box', name: 'Alféizar', pos: [0, 0.94, 0.1], size: [1.7, 0.1, 0.34], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'box', name: 'Marco izq.', pos: [-0.76, 1.55, 0], size: [0.12, 1.3, 0.32], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'box', name: 'Marco der.', pos: [0.76, 1.55, 0], size: [0.12, 1.3, 0.32], decor: true, noCut: true, material: 'wood' }),
    newShape({ kind: 'box', name: 'Cristal', pos: [0, 1.55, 0], size: [1.4, 1.1, 0.04], decor: true, noCut: true, color: '#9fd8e8' }),
  ];
}

// Convierte las piezas modulares actuales en definiciones editables. Conserva
// sus medidas estándar y añade los huecos de puerta/ventana como cutters.
export function defaultParts() {
  const p = [];
  const add = (id, name, material, shapes, category = 'Muros') => p.push(newPart({ id, name, material, category, shapes, hp: BUILD_MATERIALS[material]?.hp || 150 }));
  add('wall', 'Muro', 'plaster', [box('Muro', [4, 3, 0.25], [0, 1.5, 0])]);
  add('wallDoor', 'Muro con puerta', 'plaster', [
    box('Muro', [4, 3, 0.25], [0, 1.5, 0]),
    ...doorFrameShapes(),
    box('Hueco puerta (cutter)', [1.3, 2.3, 0.5], [0, 1.15, 0], '', true),
  ]);
  add('wallWindow', 'Muro con ventana', 'plaster', [
    box('Muro', [4, 3, 0.25], [0, 1.5, 0]),
    ...windowFrameShapes(),
    box('Hueco ventana (cutter)', [1.4, 1.1, 0.5], [0, 1.55, 0], '', true),
  ]);
  add('halfWall', 'Barandilla / muro bajo', 'wood', [box('Barandilla', [4, 1.1, 0.25], [0, 0.55, 0]), box('Remate', [4, 0.1, 0.35], [0, 1.12, 0])]);
  add('pillar', 'Pilar', 'stone', [box('Pilar', [0.45, 3, 0.45], [0, 1.5, 0])], 'Estructura');
  add('floor', 'Suelo', 'wood', [box('Suelo', [4, 0.25, 4], [0, -0.125, 0])], 'Suelos');
  const floorStone = clone(p.find((x) => x.id === 'floor'));
  floorStone.id = 'floorStone'; floorStone.name = 'Suelo de piedra'; floorStone.material = 'stone'; floorStone.category = 'Suelos';
  p.push(floorStone);
  add('stairs', 'Escalera', 'wood', Array.from({ length: 12 }, (_, i) => box(`Escalón ${i + 1}`, [3.7, 0.16, 4 / 12 + 0.02], [0, ((i + 1) * 3) / 12 - 0.08, -2 + (i + 0.5) * (4 / 12)])), 'Escaleras');
  add('switchback', 'Escalera de ida y vuelta', 'wood', [
    ...Array.from({ length: 6 }, (_, i) => box(`Bajo ${i + 1}`, [1.9, 0.16, 0.52], [-1, (i + 1) * 0.25 - 0.08, -2 + (i + 0.5) * 0.5])),
    box('Rellano', [3.9, 0.16, 1], [0, 1.42, 1.5]),
    ...Array.from({ length: 6 }, (_, i) => box(`Alto ${i + 1}`, [1.9, 0.16, 0.35], [1, 1.5 + (i + 1) * 0.25 - 0.08, 1 - (i + 0.5) / 3])),
  ], 'Escaleras');
  const ramp = newShape({ id: uid('shape'), name: 'Cuña', kind: 'ramp', pos: [0, 1.5, 0], size: [3.7, 3, 4], rot: [0, 0, 0] });
  add('roof', 'Tejado inclinado', 'tile', [ramp], 'Tejados');
  const pyr = newShape({ id: uid('shape'), name: 'Pirámide', kind: 'cone', pos: [0, 1.25, 0], size: [5.66, 2.5, 5.66], rot: [0, 45, 0] });
  add('pyramid', 'Tejado pirámide', 'tile', [pyr], 'Tejados');
  const gable = newShape({ id: uid('shape'), name: 'Hastial', kind: 'ramp', pos: [0, 1, 0], size: [4, 2, 0.25], rot: [0, 0, 0] });
  add('gable', 'Hastial', 'plaster', [gable], 'Tejados');
  // Variantes de material muy usadas al construir
  for (const [m, name] of [['wood', 'Madera'], ['stone', 'Piedra'], ['volcanic', 'Piedra volcánica'], ['brick', 'Ladrillo'], ['metal', 'Metal']]) {
    const w = clone(p.find((x) => x.id === 'wall'));
    w.id = 'wall_' + m; w.name = `Muro de ${name}`; w.material = m; w.category = 'Materiales';
    p.push(w);
  }
  return p;
}

export function ensureProjectParts(project) {
  project.parts ??= defaultParts();
  for (const part of project.parts) {
    part.shapes ??= [];
    part.particles ??= [];
    part.active ??= true;
    part.material ??= 'wood';
    part.variants = Array.isArray(part.variants) ? part.variants : [];
    part.variantPick = part.variantPick === 'cycle' ? 'cycle' : 'random';
    part.variantCycle ??= 0;
    for (const v of part.variants) {
      v.id ??= uid('var');
      v.name ??= 'Variante';
      v.active ??= true;
      v.shapes = Array.isArray(v.shapes) ? v.shapes : [];
      v.color ??= '';
      v.emissive ??= '';
      for (const s of v.shapes) { s.pos ??= [0, 0, 0]; s.size ??= [1, 1, 1]; s.rot ??= [0, 0, 0]; s.cutter ??= false; s.model ??= null; }
    }
    for (const s of part.shapes) { s.pos ??= [0, 0, 0]; s.size ??= [1, 1, 1]; s.rot ??= [0, 0, 0]; s.cutter ??= false; s.model ??= null; }
    // Puertas y ventanas antiguas (solo muro + hueco): se les añade el marco/la manecilla
    if (part.id === 'wallDoor' && !part.shapes.some((s) => s.decor)) part.shapes.splice(1, 0, ...doorFrameShapes());
    if (part.id === 'wallWindow' && !part.shapes.some((s) => s.decor)) part.shapes.splice(1, 0, ...windowFrameShapes());
    for (const e of part.particles) ensureEmitter(e);
  }
  return project.parts;
}

// Registra las piezas nuevas en el catálogo global para que el resto del editor
// (colocar, ajustar a rejilla, inspector, HUD de construcción) las reconozca.
export function syncBuildCatalog(parts) {
  for (const part of parts || []) {
    if (!BUILD_PIECES[part.id]) BUILD_PIECES[part.id] = { name: part.name, icon: '🧩', hint: `Pieza personalizada (${part.category || 'Parts'})` };
    else BUILD_PIECES[part.id].name = part.name;
  }
}

// ---------- Dividir una Part a la mitad ----------
// Los ejes son los de la pieza: altura = Y (se apoya en el suelo), largo = X
// (se centra en la celda). Se devuelven definiciones nuevas; la original no se toca.
function axisBounds(s, axis) {
  const idx = axis === 'height' ? 1 : 0;
  const p = s.pos || [0, 0, 0];
  const sx = Math.max(0.02, Number(s.size?.[0]) || 0.02);
  const sy = Math.max(0.02, Number(s.size?.[1]) || 0.02);
  const a = (s.rot?.[2] || 0) * DEG;
  const extent = axis === 'height'
    ? (Math.abs(sx * Math.sin(a)) + Math.abs(sy * Math.cos(a))) / 2
    : (Math.abs(sx * Math.cos(a)) + Math.abs(sy * Math.sin(a))) / 2;
  return { min: p[idx] - extent, max: p[idx] + extent };
}

function splitShape(s, axis, lo, hi, shift) {
  const idx = axis === 'height' ? 1 : 0;
  const c = clone(s);
  c.id = uid('shape');
  c.pos = [...(s.pos || [0, 0, 0])];
  const b = axisBounds(s, axis);
  const from = Math.max(b.min, lo), to = Math.min(b.max, hi);
  if (to - from <= 1e-4) return null;
  c.size = [...(s.size || [1, 1, 1])];
  c.size[idx] = round(Math.max(0.02, to - from), 3);
  c.pos[idx] = round((from + to) / 2 + shift, 3);
  return c;
}

function shiftShape(s, axis, shift) {
  const idx = axis === 'height' ? 1 : 0;
  const c = clone(s);
  c.id = uid('shape');
  c.pos = [...(s.pos || [0, 0, 0])];
  c.pos[idx] = round(c.pos[idx] + shift, 3);
  return c;
}

function shiftShapes(shapes, axis, lo, hi, shift, keepAll) {
  const out = [];
  for (const s of shapes || []) {
    const c = keepAll || s.cutter ? shiftShape(s, axis, shift) : splitShape(s, axis, lo, hi, shift);
    if (c) out.push(c);
  }
  return out;
}

function shiftParticles(particles, axis, shift) {
  const idx = axis === 'height' ? 1 : 0;
  return (particles || []).map((e) => {
    const c = clone(e);
    c.id = uid('emit');
    c.pos = [...(e.pos || [0, 0, 0])];
    c.pos[idx] = round(c.pos[idx] + shift, 3);
    return c;
  });
}

export function splitPartAxis(part, axis = 'height') {
  if (!part) return [];
  const a = axis === 'length' ? 'length' : 'height';
  const solids = (part.shapes || []).filter((s) => !s.cutter);
  const ref = solids.length ? solids : (part.shapes || []);
  if (!ref.length) return [];
  const bounds = ref.map((s) => axisBounds(s, a));
  const lo = Math.min(...bounds.map((b) => b.min));
  const hi = Math.max(...bounds.map((b) => b.max));
  if (hi - lo <= 1e-4) return [];
  const mid = round((lo + hi) / 2, 3);
  const suffix = a === 'height' ? ['abajo', 'arriba'] : ['izq.', 'der.'];
  return [[lo, mid, suffix[0]], [mid, hi, suffix[1]]].map(([from, to, label]) => {
    // La mitad de abajo se apoya en y=0; la de largo se centra en x=0.
    const shift = a === 'height' ? -from : -(from + to) / 2;
    const out = clone(part);
    out.id = uid('part');
    out.name = `${part.name} · media ${a === 'height' ? 'altura' : 'longitud'} (${label})`;
    out.variantCycle = 0;
    out.shapes = shiftShapes(part.shapes, a, from, to, shift, false);
    out.variants = (part.variants || []).map((v) => {
      const nv = clone(v);
      nv.id = uid('var');
      nv.shapes = shiftShapes(v.shapes, a, from, to, shift, false);
      return nv;
    });
    out.particles = shiftParticles(part.particles, a, shift);
    return out;
  });
}

// Divide por altura, por largo o por ambos (cuatro piezas).
export function splitPart(part, axes = ['height']) {
  let out = [part];
  for (const axis of axes) out = out.flatMap((p) => splitPartAxis(p, axis));
  return out;
}

// Un rectángulo 2D en coordenadas locales del shape. El contorno exterior va
// en sentido antihorario, igual que espera ExtrudeGeometry.
function rectShape(r) {
  const s = new THREE.Shape();
  s.moveTo(r.l, r.b); s.lineTo(r.r, r.b); s.lineTo(r.r, r.t); s.lineTo(r.l, r.t); s.closePath();
  return s;
}

// Resta la huella de un cutter de un rectángulo. Devuelve las piezas que quedan
// (hasta 4). Así el hueco ocupa TODO lo que cubre el cutter, incluso si toca un
// borde (puertas a pie de suelo), sin depender de agujeros que earcut no sabe
// recortar cuando tocan el contorno.
function subtractRect(r, hole) {
  const l = Math.max(r.l, hole.l), rr = Math.min(r.r, hole.r);
  const b = Math.max(r.b, hole.b), t = Math.min(r.t, hole.t);
  const eps = 1e-4;
  if (rr - l <= eps || t - b <= eps) return [r];
  const out = [];
  if (r.l < l - eps) out.push({ l: r.l, r: l, b: r.b, t: r.t });
  if (rr < r.r - eps) out.push({ l: rr, r: r.r, b: r.b, t: r.t });
  if (r.b < b - eps) out.push({ l, r: rr, b: r.b, t: b });
  if (t < r.t - eps) out.push({ l, r: rr, b: t, t: r.t });
  return out;
}

function extrudeRect(r, depth, holes = []) {
  const shape = rectShape(r);
  shape.holes.push(...holes);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  return g;
}

export function shapeGeometry(s, cutters = [], ignoreMesh = false) {
  // Una shape editada guarda su malla en s.mesh: manda sobre la primitiva y ya
  // incluye los huecos que tuviera al hornearse (los cutters no se aplican 2 veces).
  if (!ignoreMesh && s.mesh?.v?.length >= 3 && s.mesh?.f?.length) return meshGeometry(s.mesh);
  switch (s.kind) {
    case 'cylinder': {
      const g = new THREE.CylinderGeometry(s.size[0] / 2, s.size[0] / 2, s.size[1], 20);
      g.scale(1, 1, Math.max(0.05, s.size[2] / s.size[0]));
      return g;
    }
    case 'cone': {
      const g = new THREE.ConeGeometry(s.size[0] / 2, s.size[1], 4, 1);
      g.rotateY(Math.PI / 4);
      return g;
    }
    case 'sphere': return new THREE.SphereGeometry(Math.max(...s.size) / 2, 20, 14);
    case 'ramp': {
      const shape = new THREE.Shape();
      shape.moveTo(-s.size[0] / 2, -s.size[1] / 2);
      shape.lineTo(s.size[0] / 2, -s.size[1] / 2);
      shape.lineTo(s.size[0] / 2, s.size[1] / 2);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.02, s.size[2]), bevelEnabled: false });
      g.translate(0, 0, -s.size[2] / 2);
      return g;
    }
    case 'plane':
    case 'box':
    default: {
      const depth = Math.max(0.02, s.size[2]);
      const w = Math.max(0.02, s.size[0]), h = Math.max(0.02, s.size[1]);
      // Los cutters se colocan en la escena, pero el hueco se calcula dentro
      // del shape que recorta: hay que restar la posición de ese shape.
      let rects = [{ l: -w / 2, r: w / 2, b: -h / 2, t: h / 2 }];
      const round = [];
      for (const c of cutters) {
        const cx = c.pos[0] - s.pos[0], cy = c.pos[1] - s.pos[1];
        if (c.kind === 'cylinder' || c.kind === 'sphere') {
          const r = Math.max(0.02, c.size[0]) / 2;
          const contained = cx - r > rects[0].l + 1e-4 && cx + r < rects[0].r - 1e-4 && cy - r > rects[0].b + 1e-4 && cy + r < rects[0].t - 1e-4;
          if (contained) { round.push({ x: cx, y: cy, r }); continue; }
          rects = rects.flatMap((rc) => subtractRect(rc, { l: cx - r, r: cx + r, b: cy - r, t: cy + r }));
          continue;
        }
        const a = (c.rot?.[2] || 0) * DEG;
        const cw = Math.max(0.02, c.size[0]), ch = Math.max(0.02, c.size[1]);
        const ew = (cw * Math.abs(Math.cos(a)) + ch * Math.abs(Math.sin(a))) / 2;
        const eh = (cw * Math.abs(Math.sin(a)) + ch * Math.abs(Math.cos(a))) / 2;
        const hole = { l: cx - ew, r: cx + ew, b: cy - eh, t: cy + eh };
        rects = rects.flatMap((rc) => subtractRect(rc, hole));
      }
      if (!rects.length) rects = [{ l: -w / 2, r: w / 2, b: -h / 2, t: h / 2 }];
      const geos = [];
      for (const rc of rects) {
        const holes = [];
        for (const c of round) {
          if (c.x - c.r <= rc.l + 1e-4 || c.x + c.r >= rc.r - 1e-4 || c.y - c.r <= rc.b + 1e-4 || c.y + c.r >= rc.t - 1e-4) continue;
          const path = new THREE.Path();
          path.absarc(c.x, c.y, c.r, 0, Math.PI * 2, true);
          holes.push(path);
        }
        geos.push(extrudeRect(rc, depth, holes));
      }
      const merged = geos.length > 1 ? mergeGeometries(geos) : geos[0];
      if (merged && geos.length > 1) for (const g of geos) g.dispose();
      return merged || geos[0];
    }
  }
}

// ---------- Modelos 3D dentro de una part ----------
// Los cutters están en coordenadas de la part (no del shape), por eso se pueden
// aplicar tanto a la geometría extruida como a los modelos importados.
function cutterRects(part) {
  const out = [];
  for (const c of part.shapes || []) {
    if (!c.cutter) continue;
    const a = (c.rot?.[2] || 0) * DEG;
    const w = Math.max(0.02, c.size?.[0] || 1), h = Math.max(0.02, c.size?.[1] || 1);
    const ew = (w * Math.abs(Math.cos(a)) + h * Math.abs(Math.sin(a))) / 2;
    const eh = (w * Math.abs(Math.sin(a)) + h * Math.abs(Math.cos(a))) / 2;
    out.push({ l: c.pos[0] - ew, r: c.pos[0] + ew, b: c.pos[1] - eh, t: c.pos[1] + eh });
  }
  return out;
}

const EPS = 1e-6;
const sgn = (v) => (v > EPS ? 1 : v < -EPS ? -1 : 0);
const lerpV = (a, b, t) => ({
  p: a.p.map((v, i) => v + (b.p[i] - v) * t),
  n: a.n.map((v, i) => v + (b.n[i] - v) * t),
  uv: a.uv.map((v, i) => v + (b.uv[i] - v) * t),
});

// Parte de un polígono que queda de un lado de un plano, con atributos
// interpolados (posición, normal y UV) para no romper las texturas del modelo.
function splitHalf(poly, f) {
  const inside = [], outside = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const fa = f(a), fb = f(b), sa = sgn(fa), sb = sgn(fb);
    let cross = null;
    if (sa === 0 && sb !== 0) cross = a;
    else if (sb === 0 && sa !== 0) cross = b;
    else if (sa * sb < 0) cross = lerpV(a, b, fa / (fa - fb));

    if (sa >= 0 && sb >= 0) inside.push(b);
    else if (sa >= 0 && sb < 0) { if (cross) inside.push(cross); }
    else if (sa < 0 && sb >= 0) { if (cross && cross !== b) inside.push(cross); inside.push(b); }

    if (sa <= 0 && sb <= 0) outside.push(b);
    else if (sa <= 0 && sb > 0) { if (cross) outside.push(cross); }
    else if (sa > 0 && sb <= 0) { if (cross) outside.push(cross); outside.push(b); }
  }
  return { inside, outside };
}

function subtractRectFromPoly(poly, r) {
  let pending = [poly];
  const kept = [];
  const planes = [v => v.p[0] - r.l, v => r.r - v.p[0], v => v.p[1] - r.b, v => r.t - v.p[1]];
  for (const f of planes) {
    const next = [];
    for (const p of pending) {
      const part = splitHalf(p, f);
      if (part.outside.length >= 3) kept.push(part.outside);
      if (part.inside.length >= 3) next.push(part.inside);
    }
    pending = next;
    if (!pending.length) break;
  }
  // pending = trozo dentro del rectángulo: se descarta (es el hueco).
  return kept;
}

// Recorta la geometría de un modelo contra los rectángulos de los cutters.
// Mantiene grupos de material para no perder texturas ni materiales múltiples.
function clipGeometryRects(geo, rects) {
  if (!rects.length) return geo;
  const src = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = src.getAttribute('position'), nor = src.getAttribute('normal'), uv = src.getAttribute('uv');
  if (!pos) return src;
  const count = pos.count;
  const at = (i) => ({
    p: [pos.getX(i), pos.getY(i), pos.getZ(i)],
    n: nor ? [nor.getX(i), nor.getY(i), nor.getZ(i)] : [0, 0, 1],
    uv: uv ? [uv.getX(i), uv.getY(i)] : [0, 0],
  });
  const groupOf = (i) => {
    const g = src.groups.find((q) => i >= q.start && i < q.start + q.count);
    return g?.materialIndex || 0;
  };
  const P = [], N = [], UV = [], M = [];
  const pushTri = (a, b, c, mat) => {
    for (const v of [a, b, c]) { P.push(...v.p); N.push(...v.n); UV.push(...v.uv); M.push(mat); }
  };
  for (let i = 0; i < count; i += 3) {
    let polys = [[at(i), at(i + 1), at(i + 2)]];
    for (const r of rects) polys = polys.flatMap((p) => subtractRectFromPoly(p, r));
    for (const p of polys) for (let k = 1; k < p.length - 1; k++) pushTri(p[0], p[k], p[k + 1], groupOf(i));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  let start = 0, cur = M[0] ?? 0;
  for (let i = 1; i <= M.length; i++) {
    if (i === M.length || M[i] !== cur) {
      out.addGroup(start, i - start, cur);
      start = i; cur = M[i] ?? 0;
    }
  }
  src.dispose();
  return out;
}

// Recorta solo los meshes marcados como modelo. Se hace en el espacio local del
// mesh para que el gizmo siga moviendo el modelo con normalidad.
export function clipPartModels(obj, part, { root = obj } = {}) {
  const rects = cutterRects(part);
  if (!rects.length || !root) return;
  obj.updateMatrixWorld(true);
  const invObj = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const meshes = [];
  root.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && (o.userData.partModelShape || o.userData.partClip)) meshes.push(o); });
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh) continue; // los modelos importados no usan instancing
    const toObj = new THREE.Matrix4().multiplyMatrices(invObj, mesh.matrixWorld);
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    src.applyMatrix4(toObj);
    const clipped = clipGeometryRects(src, rects);
    clipped.applyMatrix4(toObj.clone().invert());
    mesh.geometry = clipped;
    mesh.userData.partClipped = true;
  }
}

function buildModelShape(s) {
  const ov = s.model || null;
  const data = ov?.modelId && ModelCache.get(ov.modelId);
  if (!data) {
    const ph = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.05, s.size[0]), Math.max(0.05, s.size[1]), Math.max(0.05, s.size[2])),
      new THREE.MeshBasicMaterial({ color: '#b07cff', wireframe: true, transparent: true, opacity: 0.7 })
    );
    ph.position.fromArray(s.pos);
    ph.userData.partShapeId = s.id;
    ph.userData.partModelShape = s.id;
    ph.userData.solid = false;
    return ph;
  }
  const holder = new THREE.Group();
  const fitted = new THREE.Group();
  const rig = instantiateModel(data);
  const inner = rig.root;
  inner.rotation.set(((ov.rotX || 0) * DEG), ((ov.rot || 0) * DEG), ((ov.rotZ || 0) * DEG));
  fitted.add(inner);
  fitted.updateMatrixWorld(true);
  const box = visibleBox(fitted);
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  const target = new THREE.Vector3(Math.max(0.05, s.size[0]), Math.max(0.05, s.size[1]), Math.max(0.05, s.size[2]));
  const M = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(1e-4, 1e-4, 1e-4));
  const fit = ov.fit || 'size', k = ov.scale ?? 1;
  if (fit === 'size') fitted.scale.set((target.x / M.x) * k, (target.y / M.y) * k, (target.z / M.z) * k);
  else if (fit === 'height') fitted.scale.setScalar((target.y / M.y) * k);
  else if (fit === 'length') fitted.scale.setScalar((Math.max(target.x, target.y, target.z) / Math.max(M.x, M.y, M.z)) * k);
  else fitted.scale.setScalar(k);
  fitted.updateMatrixWorld(true);
  const nc = visibleBox(fitted).getCenter(new THREE.Vector3());
  const off = ov.offset || [0, 0, 0];
  fitted.position.set(-nc.x + (off[0] || 0), -nc.y + (off[1] || 0), -nc.z + (off[2] || 0));
  holder.add(fitted);
  // El gizmo mueve/gira/escala el holder: su escala se mantiene en 1 para que
  // «Tamaño» del shape siga siendo la medida real en metros.
  holder.position.fromArray(s.pos);
  holder.rotation.set(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG);
  holder.traverse((o) => {
    if (o.isMesh || o.isInstancedMesh) {
      o.userData.partShapeId = s.id;
      o.userData.partModelShape = s.id;
      o.userData.solid = true;
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  holder.userData.partShapeId = s.id;
  holder.userData.partModelShape = s.id;
  holder.userData.modelShape = s.id;
  return holder;
}

// Modelo global de la part (reemplaza toda la geometría) con cutters aplicados.
export function applyPartModelToObject(obj, part, project, { fit = 'size' } = {}) {
  // Mismo orden que findOverride: el override global manda y part.model es el
  // modelo por defecto de la pieza cuando no hay override.
  const global = project?.modelOverrides?.['piece:' + part.id];
  const ov = global?.modelId ? global : part.model;
  if (!ov?.modelId || !ModelCache.get(ov.modelId)) return null;
  const rig = applyModelOverride(obj, ov, { fit });
  if (rig) {
    const holder = obj.children.find((c) => c.name === 'Modelo');
    if (holder) {
      holder.traverse((o) => { if (o.isMesh || o.isInstancedMesh) o.userData.partModelShape = 'part:' + part.id; });
      clipPartModels(obj, part, { root: holder });
      if (part.layers?.length) applyMaterialLayers(holder, part.layers, partGetBuffer);
    }
  }
  return rig;
}

export function buildPartObject(part, { editor = false, showCutters = false, materialId = null, onlyCutters = false } = {}) {
  const g = new THREE.Group();
  // Al colocarla en escena, el material elegido para la entidad manda; al
  // editar la pieza se usa el material de su definición.
  const mat = BUILD_MATERIALS[materialId || part.material] || BUILD_MATERIALS.wood;
  const cutters = (part.shapes || []).filter((s) => s.cutter);
  for (const s of part.shapes || []) {
    if (s.cutter && !showCutters) continue;
    if (onlyCutters && !s.cutter) continue;
    if (s.kind === 'model' && !s.cutter) {
      const ms = buildModelShape(s);
      if (isDecorShape(s)) ms.traverse((o) => { o.userData.partDecor = true; });
      g.add(ms);
      continue;
    }
    // los cutters agujerean las cajas/planos al extrudir; el resto de shapes (cilindros, esferas, rampas…)
    // se recortan después con la misma forma del hueco, salvo que la shape diga que no le afectan
    const cuts = !s.cutter && s.noCut !== true && cutters.length > 0;
    const usesHoles = cuts && (s.kind === 'box' || s.kind === 'plane');
    const geo = shapeGeometry(s, usesHoles ? cutters : []);
    const vp = part.materialProps || {};
    // material y textura propios de la shape (p. ej. el pasamanos de metal de una barandilla de madera)
    const own = !s.cutter && s.material && BUILD_MATERIALS[s.material];
    const smat = own || mat;
    const map = !s.cutter && s.texture ? textureFromRef(s.texture, partGetBuffer, s.repeat || 1) : null;
    const material = s.cutter
      ? new THREE.MeshBasicMaterial({ color: 0xff5454, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({
        color: (own ? null : vp.color) || s.color || (map ? '#ffffff' : smat.color),
        map,
        roughness: s.roughness ?? (own ? null : vp.roughness) ?? 0.82,
        metalness: s.metalness ?? (own ? null : vp.metalness) ?? ((own ? s.material : part.material) === 'metal' ? 0.35 : 0.03),
        emissive: (own ? '' : vp.emissive) || '#000000',
        emissiveIntensity: vp.emissiveIntensity ?? 1,
      });
    const m = new THREE.Mesh(geo, material);
    m.position.fromArray(s.pos);
    m.rotation.set(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG);
    m.castShadow = !s.cutter && !editor ? true : false;
    m.receiveShadow = !s.cutter;
    m.userData.solid = !s.cutter;
    m.userData.partShapeId = s.id;
    if (isDecorShape(s)) m.userData.partDecor = true;   // se ve aparte aunque la pieza tenga modelo 3D
    if (cuts && !usesHoles && !s.mesh) m.userData.partClip = true;   // se recorta con los cutters (ver clipPartModels)
    g.add(m);
  }
  if (!onlyCutters && cutters.length) clipPartModels(g, part);
  // capas de material de la pieza (por encima de todas sus shapes)
  if (!onlyCutters && part.layers?.length) applyMaterialLayers(g, part.layers, partGetBuffer);
  g.userData.partId = part.id;
  g.userData.part = part;
  return g;
}

