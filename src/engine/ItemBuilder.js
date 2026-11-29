// Construye el modelo 3D de un objeto de equipo a partir de sus piezas
import * as THREE from 'three';
import { DEG } from './utils.js';
import { applyModelOverride } from './ModelSystem.js';

export const PART_SHAPES = { box: 'Caja', cylinder: 'Cilindro', sphere: 'Esfera', cone: 'Cono' };
export const ITEM_CATEGORIES = { weapon: 'Arma', consumable: 'Consumible', tool: 'Herramienta' };
export const ITEM_SUBTYPES = {
  weapon: { melee: 'Cuerpo a cuerpo', ranged: 'A distancia' },
  consumable: { potion: 'Poción', food: 'Comida' },
  tool: { pickaxe: 'Pico / Hacha', torch: 'Antorcha', key: 'Llave', other: 'Otra' },
};

export function newPart(o = {}) {
  return { shape: 'box', size: [0.2, 0.2, 0.2], pos: [0, 0, 0], rot: [0, 0, 0], color: '#cccccc', metal: false, glow: false, ...o };
}

export function buildPart(part) {
  let geo;
  switch (part.shape) {
    case 'sphere': geo = new THREE.SphereGeometry(0.5, 16, 12); break;
    case 'cylinder': geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 16); break;
    case 'cone': geo = new THREE.ConeGeometry(0.5, 1, 16); break;
    default: geo = new THREE.BoxGeometry(1, 1, 1);
  }
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: part.color,
    roughness: part.metal ? 0.3 : 0.6,
    metalness: part.metal ? 0.7 : 0.05,
    emissive: part.glow ? part.color : '#000000',
    emissiveIntensity: part.glow ? 0.9 : 0,
  }));
  m.scale.fromArray(part.size);
  m.position.fromArray(part.pos);
  m.rotation.set(part.rot[0] * DEG, part.rot[1] * DEG, part.rot[2] * DEG);
  m.castShadow = true;
  return m;
}

export function buildItem(item) {
  const g = new THREE.Group();
  g.name = item?.name || 'Objeto';
  (item?.parts || []).forEach((p, i) => { const m = buildPart(p); m.userData.partIndex = i; g.add(m); });
  // arma u objeto con modelo 3D propio (las piezas quedan como referencia de tamaño y agarre)
  if (item?.model?.modelId) applyModelOverride(g, item.model, { fit: 'length', align: 'bottom' });
  return g;
}

export function itemMainColor(item) {
  const p = (item.parts || []).find((p) => p.glow) || item.parts?.[0];
  return p?.color || '#ffd34d';
}
