// Miniaturas de los modelos para la galería compartida (render pequeño fuera de la vista del editor)
import * as THREE from 'three';
import { instantiateModel } from './ModelSystem.js';

let ctx = null;

function renderer(size) {
  if (ctx && ctx.size === size) return ctx.renderer;
  ctx?.renderer.dispose();
  ctx?.renderer.forceContextLoss?.();
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
  r.setPixelRatio(1);
  r.setSize(size, size, false);
  r.setClearColor(0x262a33, 1);
  r.outputColorSpace = THREE.SRGBColorSpace;
  ctx = { renderer: r, size, canvas };
  return r;
}

// data = datos ya preparados por ModelCache. Devuelve una imagen JPEG en base64 (data URL).
export function renderModelThumb(data, size = 192) {
  const r = renderer(size);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9bb7ff, 0.9);
  rim.position.set(-4, 2, -3);
  scene.add(rim);

  const rig = instantiateModel(data);
  scene.add(rig.root);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rig.root);
  if (box.isEmpty()) { scene.remove(rig.root); return ''; }
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const radius = Math.max(s.x, s.y, s.z, 0.05);
  const camera = new THREE.PerspectiveCamera(38, 1, radius / 100, radius * 100);
  camera.position.set(c.x + radius * 1.5, c.y + radius * 0.85, c.z + radius * 2);
  camera.lookAt(c);
  camera.updateProjectionMatrix();
  r.render(scene, camera);
  const url = r.domElement.toDataURL('image/jpeg', 0.8);
  scene.remove(rig.root);
  return url;
}
