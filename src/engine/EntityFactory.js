// Construye los objetos 3D de las entidades colocadas en el mundo
import * as THREE from 'three';
import { buildProp } from './PropLibrary.js';
import { buildRig } from './Rigs.js';
import { ModelCache, instantiateModel, findOverride, applyModelOverride } from './ModelSystem.js';
import { buildItem } from './ItemBuilder.js';
import { buildPrefab, findPrefab } from './PrefabSystem.js';
import { buildPieceObject } from './BuildSystem.js';
import { clipPartModels, resolvePart, getPartBuffer } from './PartSystem.js';
import { textureFromRef } from './PrefabSystem.js';
import { applyMaterialLayers } from './MaterialLayers.js';
import { applyEntityPaint } from './PaintSystem.js';
import { createParticleEmitter } from './ParticleSystem.js';
import { DEG } from './utils.js';
import { buildVehicle } from './VehicleSystem.js';

export const SHAPES = { box: 'Cubo', sphere: 'Esfera', cylinder: 'Cilindro', cone: 'Cono', capsule: 'Cápsula', torus: 'Toro', plane: 'Plano', card: 'Cartel (vertical)', ramp: 'Rampa' };

function shapeGeo(shape) {
  switch (shape) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 24, 16);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 24);
    case 'capsule': return new THREE.CapsuleGeometry(0.35, 0.5, 6, 16);
    case 'torus': return new THREE.TorusGeometry(0.4, 0.12, 12, 32);
    case 'plane': return new THREE.BoxGeometry(1, 0.05, 1);
    case 'card': return new THREE.BoxGeometry(1, 1, 0.03);   // cartel / cuadro vertical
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
      // imagen sobre la primitiva (p. ej. un cartel arrastrado desde la galería)
      if (ent.texture) { const t = textureFromRef(ent.texture, getBuffer, ent.textureRepeat || 1); if (t) { obj.material.map = t; obj.material.color.set(ent.color || '#ffffff'); obj.material.needsUpdate = true; } }
      obj.castShadow = true;
      obj.receiveShadow = true;
      break;
    }
    case 'prop': obj = buildProp(ent.prop); break;
    case 'build': obj = buildPieceObject(ent, { project }); break;
    case 'composite': {
      // Modelo reutilizable (prefabId) o piezas propias del objeto.
      const prefab = ent.prefabId ? findPrefab(project, ent.prefabId) : null;
      obj = prefab ? buildPrefab(prefab, { getBuffer }) : buildItem({ name: ent.name, parts: ent.parts || [] });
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
      // Luz real de three.js. kind: 'point' (bombilla, ilumina en todas direcciones) o
      // 'spot' (foco: lámpara de techo, linterna…). Sin halos ni mallas brillantes falsas:
      // lo que se ve iluminado lo ilumina la luz de verdad.
      obj = new THREE.Group();
      const L = ent.light || {};
      const spot = L.kind === 'spot';
      const decay = L.decay ?? 2;
      const l = spot
        ? new THREE.SpotLight(ent.color, L.intensity ?? 30, L.distance ?? 14, ((L.angle ?? 45) * Math.PI) / 180, L.penumbra ?? 0.5, decay)
        : new THREE.PointLight(ent.color, L.intensity ?? 30, L.distance ?? 14, decay);
      l.position.y = spot ? 0 : 0.5;
      obj.add(l);
      if (spot) {
        // dirección local del foco (por defecto hacia abajo); gira con el objeto
        const d = Array.isArray(L.dir) ? L.dir : [0, -1, 0];
        l.target.position.set(+d[0] || 0, +d[1] || 0, +d[2] || 0);
        obj.add(l.target);
      }
      if (L.shadow) {
        l.castShadow = true;
        l.shadow.mapSize.set(L.shadowSize || 1024, L.shadowSize || 1024);
        l.shadow.bias = -0.0008;
        l.shadow.normalBias = 0.02;
        l.shadow.camera.near = 0.1;
      }
      obj.userData.light = l;
      obj.userData.baseIntensity = l.intensity;
      // Bombilla física opcional: una esfera pequeña con emisión moderada (no un halo).
      // Los micro-códigos la atenúan junto a la luz (userData.bulb).
      if (L.bulb) {
        const r = L.bulbSize ?? 0.045;
        const bm = new THREE.MeshStandardMaterial({ color: ent.color, emissive: ent.color, emissiveIntensity: L.bulbGlow ?? 0.9, roughness: 0.4 });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), bm);
        bulb.position.copy(l.position);
        if (spot) bulb.position.y += r;
        bulb.castShadow = false;
        bulb.userData.baseGlow = bm.emissiveIntensity;
        obj.add(bulb);
        obj.userData.bulb = bulb;
      }
      if (editor) {
        // ayuda del editor: alambre fino (no una esfera sólida que parezca un resplandor)
        const helper = new THREE.Group();
        const wm = new THREE.MeshBasicMaterial({ color: ent.color, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false });
        const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), wm);
        ico.position.copy(l.position);
        helper.add(ico);
        if (spot) {
          const len = Math.min(1.6, (L.distance ?? 14) * 0.15);
          const rad = Math.tan(((L.angle ?? 45) * Math.PI) / 180) * len;
          const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, len, 16, 1, true), wm);
          const d = new THREE.Vector3().copy(l.target.position).normalize();
          cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.lengthSq() ? d : new THREE.Vector3(0, -1, 0));
          cone.position.copy(d).multiplyScalar(len / 2).add(l.position);
          helper.add(cone);
        }
        helper.userData.editorHelper = true;
        obj.add(helper);
      }
      break;
    }
    case 'sound': {
      obj = new THREE.Group();
      if (editor) {
        // altavoz: solo se ve en el editor
        const m = new THREE.MeshBasicMaterial({ color: '#ffb84d' });
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.22), m);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.3, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ffb84d', side: THREE.DoubleSide }));
        cone.rotation.z = -Math.PI / 2; cone.position.x = 0.24;
        const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.5, (ent.sound?.distance || 18) - 0.05), ent.sound?.distance || 18, 64), new THREE.MeshBasicMaterial({ color: '#ffb84d', transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02 - 0.6;
        const g = new THREE.Group(); g.position.y = 0.6; g.add(box, cone, ring);
        g.traverse((o) => { o.userData.solid = false; o.userData.noCollide = true; });
        obj.add(g);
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
          if (part.layers?.length) applyMaterialLayers(holder, part.layers, getPartBuffer);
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
