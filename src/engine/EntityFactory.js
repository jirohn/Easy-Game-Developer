// Construye los objetos 3D de las entidades colocadas en el mundo
import * as THREE from 'three';
import { buildProp } from './PropLibrary.js';
import { buildRig } from './Rigs.js';
import { ModelCache, instantiateModel, findOverride, applyModelOverride } from './ModelSystem.js';
import { buildItem } from './ItemBuilder.js';
import { buildPieceObject } from './BuildSystem.js';
import { clipPartModels, resolvePart } from './PartSystem.js';
import { applyEntityPaint } from './PaintSystem.js';
import { createParticleEmitter } from './ParticleSystem.js';
import { DEG } from './utils.js';
import { buildVehicle } from './VehicleSystem.js';

export const SHAPES = { box: 'Cubo', sphere: 'Esfera', cylinder: 'Cilindro', cone: 'Cono', capsule: 'Cápsula', torus: 'Toro', plane: 'Plano', ramp: 'Rampa' };

function shapeGeo(shape) {
  switch (shape) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 24, 16);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 24);
    case 'capsule': return new THREE.CapsuleGeometry(0.35, 0.5, 6, 16);
    case 'torus': return new THREE.TorusGeometry(0.4, 0.12, 12, 32);
    case 'plane': return new THREE.BoxGeometry(1, 0.05, 1);
    case 'ramp': {
      const s = new THREE.Shape();
      s.moveTo(-0.5, -0.5); s.lineTo(0.5, -0.5); s.lineTo(0.5, 0.5); s.lineTo(-0.5, -0.5);
      const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
      g.translate(0, 0, -0.5);
      g.rotateY(-Math.PI / 2);
      return g;
    }
    default: return new THREE.BoxGeometry(1, 1, 1);
  }
}

// Cómo se ajusta un modelo según el tipo de elemento que reemplaza
const MODEL_FIT = {
  build: { fit: 'size' },       // las piezas encajan en la cuadrícula
  prop: { fit: 'height' },
  vehicle: { fit: 'length' },
  primitive: { fit: 'size' },
  composite: { fit: 'length' },
};

export function buildEntityObject(ent, project, { editor = false, getBuffer = null } = {}) {
  let obj;
  switch (ent.type) {
    case 'primitive': {
      obj = new THREE.Mesh(shapeGeo(ent.shape), new THREE.MeshStandardMaterial({ color: ent.color, roughness: 0.6, metalness: 0.05 }));
      obj.castShadow = true;
      obj.receiveShadow = true;
      break;
    }
    case 'prop': obj = buildProp(ent.prop); break;
    case 'build': obj = buildPieceObject(ent, { project }); break;
    case 'composite': {
      obj = buildItem({ name: ent.name, parts: ent.parts || [] });
      obj.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
      break;
    }
    case 'model': {
      const data = ent.modelId && ModelCache.get(ent.modelId);
      if (data) { const rig = instantiateModel(data); obj = rig.root; obj.userData.modelAnim = ent.anim || 'idle'; }
      else {
        obj = new THREE.Group();
        const ph = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#b07cff', wireframe: true }));
        ph.position.y = 0.5;
        ph.visible = editor;
        obj.add(ph);
      }
      break;
    }
    case 'npc': {
      const ch = project.characters.find((c) => c.id === ent.characterId) || project.characters[0];
      const rig = buildRig(ch);
      obj = rig.root;
      obj.userData.character = ch;
      break;
    }
    case 'pickup': {
      obj = new THREE.Group();
      const item = project.items.find((i) => i.id === ent.itemId);
      const model = item ? buildItem(item) : new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: '#ff00ff' }));
      model.position.y = 0.6;
      obj.add(model);
      obj.userData.model = model;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 24), new THREE.MeshBasicMaterial({ color: '#ffd34d', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      obj.add(ring);
      break;
    }
    case 'light': {
      obj = new THREE.Group();
      const l = new THREE.PointLight(ent.color, ent.light?.intensity ?? 30, ent.light?.distance ?? 14, 2);
      l.position.y = 0.5;
      obj.add(l);
      obj.userData.light = l;
      if (editor) {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), new THREE.MeshBasicMaterial({ color: ent.color }));
        bulb.position.y = 0.5;
        obj.add(bulb);
      }
      break;
    }
    case 'spawn': {
      obj = new THREE.Group();
      if (editor) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 24), new THREE.MeshStandardMaterial({ color: '#33d17a' }));
        disc.position.y = 0.04;
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.6, 12), new THREE.MeshStandardMaterial({ color: '#33d17a' }));
        arrow.rotation.x = Math.PI / 2;
        arrow.position.set(0, 0.3, 0.6);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
        pole.position.y = 0.9;
        obj.add(disc, arrow, pole);
      }
      break;
    }
    case 'trigger': {
      obj = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: ent.color, transparent: true, opacity: 0.22, depthWrite: false }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: ent.color }));
      box.visible = editor;
      edges.visible = editor;
      obj.add(box, edges);
      break;
    }
    case 'vehicle': obj = buildVehicle(ent.vehicle?.kind || 'car', ent.vehicle?.color); break;
    case 'particles': {
      obj = new THREE.Group();
      ent.emitters ??= [];
      // En el editor la ayuda siempre arranca visible; el preview la esconde.
      // En el juego depende de 🗺️ Mundo → Mostrar ayudas de partículas.
      obj.userData.particleEmitters = ent.emitters.map((cfg) => createParticleEmitter(obj, cfg, {
        helper: true,
        helperVisible: !!editor || project?.world?.showParticleHelpers !== false,
      }));
      break;
    }
    default: obj = new THREE.Group();
  }
  // Modelo 3D en lugar de la forma original (de este elemento o de todos los de su tipo)
  if (['prop', 'build', 'vehicle', 'primitive', 'composite'].includes(ent.type)) {
    const ov = findOverride(project, ent);
    if (ov) {
      if (obj.isMesh) { const g = new THREE.Group(); g.add(obj); obj = g; }
      const rig = applyModelOverride(obj, ov, MODEL_FIT[ent.type]);
      if (rig && ent.type === 'build') {
        // El modelo sustituye a la malla original, así que hay que recortar también
        // el modelo con los cutters de la part (puertas, ventanas...).
        const part = ent.partId ? resolvePart(project?.parts?.find((p) => p.id === ent.partId), ent.variant) : null;
        const holder = obj.children.find((c) => c.name === 'Modelo');
        if (part && holder) {
          holder.traverse((o) => { if (o.isMesh || o.isInstancedMesh) o.userData.partModelShape = 'part:' + part.id; });
          clipPartModels(obj, part, { root: holder });
        }
      }
      if (rig && ent.type !== 'vehicle' && ent.type !== 'build' && rig.data.clips.idle) { obj.userData.rig ??= rig; obj.userData.modelAnim ??= 'idle'; }
    }
  }
  // Pintura de esta pieza (spray, musgo, texturas...). Se aplica antes de
  // colocar el objeto para que los decales se generen en coordenadas locales.
  if (ent.paint) applyEntityPaint(obj, ent, getBuffer);
  obj.position.fromArray(ent.position);
  obj.rotation.set(ent.rotation[0] * DEG, ent.rotation[1] * DEG, ent.rotation[2] * DEG);
  obj.scale.fromArray(ent.scale);
  obj.name = ent.name;
  obj.userData.entityId = ent.id;
  return obj;
}
