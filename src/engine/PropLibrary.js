// Biblioteca de piezas modulares de decorado (props)
import * as THREE from 'three';

const MAT_CACHE = new Map();
function mat(color, o = {}) {
  const key = color + JSON.stringify(o);
  if (!MAT_CACHE.has(key)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...o });
    m.userData.shared = true;
    MAT_CACHE.set(key, m);
  }
  return MAT_CACHE.get(key);
}
function mesh(geo, color, x = 0, y = 0, z = 0, o) {
  const m = new THREE.Mesh(geo, mat(color, o));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const G = (...children) => { const g = new THREE.Group(); children.forEach((c) => g.add(c)); return g; };

export const PROPS = {
  tree: { name: 'Árbol', build: () => G(
    mesh(new THREE.CylinderGeometry(0.15, 0.22, 1.4, 7), '#7a4f2a', 0, 0.7, 0),
    mesh(new THREE.IcosahedronGeometry(0.9, 0), '#3f8f3a', 0, 1.9, 0),
    mesh(new THREE.IcosahedronGeometry(0.6, 0), '#4aa344', 0.35, 2.4, 0.1)) },
  pine: { name: 'Pino', build: () => G(
    mesh(new THREE.CylinderGeometry(0.12, 0.18, 1, 6), '#6b4426', 0, 0.5, 0),
    mesh(new THREE.ConeGeometry(0.9, 1.3, 7), '#2f6e3b', 0, 1.4, 0),
    mesh(new THREE.ConeGeometry(0.7, 1.1, 7), '#34793f', 0, 2.0, 0),
    mesh(new THREE.ConeGeometry(0.45, 0.9, 7), '#3a8546', 0, 2.6, 0)) },
  bush: { name: 'Arbusto', build: () => G(
    mesh(new THREE.IcosahedronGeometry(0.45, 0), '#3f8f3a', 0, 0.35, 0),
    mesh(new THREE.IcosahedronGeometry(0.35, 0), '#4aa344', 0.35, 0.3, 0.1),
    mesh(new THREE.IcosahedronGeometry(0.3, 0), '#46993f', -0.3, 0.28, -0.1)) },
  rock: { name: 'Roca', build: () => { const m = mesh(new THREE.DodecahedronGeometry(0.6, 0), '#878a90', 0, 0.35, 0); m.scale.set(1.2, 0.8, 1); return G(m); } },
  bigrock: { name: 'Roca grande', build: () => { const m = mesh(new THREE.DodecahedronGeometry(1.2, 0), '#7c7f86', 0, 0.8, 0); m.scale.set(1.3, 0.9, 1.1); return G(m); } },
  flower: { name: 'Flores', build: () => G(
    mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 4), '#3f8f3a', 0, 0.2, 0),
    mesh(new THREE.IcosahedronGeometry(0.1, 0), '#ff6fa8', 0, 0.42, 0),
    mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 4), '#3f8f3a', 0.15, 0.15, 0.1),
    mesh(new THREE.IcosahedronGeometry(0.08, 0), '#ffe066', 0.15, 0.32, 0.1)) },
  wall: { name: 'Muro', build: () => G(mesh(new THREE.BoxGeometry(2, 2, 0.4), '#9a9ca3', 0, 1, 0)) },
  fence: { name: 'Valla', build: () => G(
    mesh(new THREE.BoxGeometry(0.12, 1, 0.12), '#8a5f31', -0.9, 0.5, 0),
    mesh(new THREE.BoxGeometry(0.12, 1, 0.12), '#8a5f31', 0.9, 0.5, 0),
    mesh(new THREE.BoxGeometry(2, 0.1, 0.06), '#a9773f', 0, 0.75, 0),
    mesh(new THREE.BoxGeometry(2, 0.1, 0.06), '#a9773f', 0, 0.4, 0)) },
  crate: { name: 'Caja', build: () => G(mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), '#a9773f', 0, 0.45, 0)) },
  barrel: { name: 'Barril', build: () => G(
    mesh(new THREE.CylinderGeometry(0.4, 0.4, 1, 12), '#8a5f31', 0, 0.5, 0),
    mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 12), '#555', 0, 0.25, 0),
    mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 12), '#555', 0, 0.75, 0)) },
  chest: { name: 'Cofre', build: () => G(
    mesh(new THREE.BoxGeometry(1, 0.6, 0.7), '#8a5f31', 0, 0.3, 0),
    mesh(new THREE.BoxGeometry(1.02, 0.25, 0.72), '#a9773f', 0, 0.72, 0),
    mesh(new THREE.BoxGeometry(0.14, 0.18, 0.05), '#e6c14a', 0, 0.6, 0.37, { metalness: 0.6 })) },
  lamp: { name: 'Farola', build: () => G(
    mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6), '#333', 0, 1.1, 0),
    mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), '#ffd98a', 0, 2.3, 0, { emissive: '#ffcc66', emissiveIntensity: 1.5 })) },
  house: { name: 'Casa', build: () => {
    const roof = mesh(new THREE.ConeGeometry(2.6, 1.5, 4), '#a5533c', 0, 2.95, 0);
    roof.rotation.y = Math.PI / 4;
    return G(mesh(new THREE.BoxGeometry(3.2, 2.2, 3.2), '#e8dcc0', 0, 1.1, 0), roof,
      mesh(new THREE.BoxGeometry(0.8, 1.4, 0.06), '#6b4426', 0, 0.7, 1.62),
      mesh(new THREE.BoxGeometry(0.6, 0.6, 0.06), '#8ec9ff', 0.95, 1.35, 1.62));
  } },
  tower: { name: 'Torre', build: () => G(
    mesh(new THREE.CylinderGeometry(1.2, 1.4, 5, 10), '#8c8f96', 0, 2.5, 0),
    mesh(new THREE.ConeGeometry(1.6, 1.8, 10), '#5a3b8a', 0, 5.9, 0)) },
  bridge: { name: 'Puente', build: () => G(mesh(new THREE.BoxGeometry(2, 0.2, 4), '#a9773f', 0, 0.1, 0)) },
  palm: { name: 'Palmera canaria', build: () => {
    const g = G();
    let y = 0, x = 0;
    for (let i = 0; i < 6; i++) {
      const seg = mesh(new THREE.CylinderGeometry(0.2 - i * 0.012, 0.24 - i * 0.012, 0.75, 8), i % 2 ? '#8a6a45' : '#7a5c3a', x, y + 0.37, 0);
      seg.rotation.z = -0.05 * i;
      g.add(seg);
      y += 0.72; x += 0.04 * i;
    }
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      const leaf = mesh(new THREE.ConeGeometry(0.22, 2.4, 4), k % 2 ? '#3f8f3a' : '#4fa846', 0, 0, 0);
      leaf.scale.set(1, 1, 0.25);
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.rotation.y = a;
      leaf.position.set(0, 0.25, 1.1);
      leaf.rotation.x = Math.PI / 2 + 0.35;
      pivot.add(leaf);
      g.add(pivot);
    }
    g.add(mesh(new THREE.SphereGeometry(0.28, 8, 6), '#d98c2b', x, y - 0.25, 0));
    return g;
  } },
  drago: { name: 'Drago', build: () => {
    const g = G(mesh(new THREE.CylinderGeometry(0.45, 0.75, 2.2, 9), '#9c9284', 0, 1.1, 0));
    const branch = (px, py, pz, ang, len, depth) => {
      const piv = new THREE.Group();
      piv.position.set(px, py, pz);
      piv.rotation.set(0, ang, 0.55);
      const b = mesh(new THREE.CylinderGeometry(0.16 + depth * 0.06, 0.22 + depth * 0.07, len, 7), '#a39887', 0, len / 2, 0);
      piv.add(b);
      g.add(piv);
      const tip = new THREE.Vector3(0, len, 0).applyEuler(piv.rotation).add(piv.position);
      if (depth > 0) for (const da of [-0.6, 0.6]) branch(tip.x, tip.y, tip.z, ang + da, len * 0.8, depth - 1);
      else {
        const crown = mesh(new THREE.IcosahedronGeometry(0.75, 0), '#4c7d3a', tip.x, tip.y + 0.25, tip.z);
        crown.scale.set(1.1, 0.55, 1.1);
        g.add(crown);
      }
    };
    for (let k = 0; k < 5; k++) branch(0, 2.1, 0, (k / 5) * Math.PI * 2, 1.1, 1);
    return g;
  } },
  dock: { name: 'Poste de muelle', build: () => G(mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.4, 8), '#6b4426', 0, 0.2, 0)) },
  crystal: { name: 'Cristal', build: () => G(mesh(new THREE.OctahedronGeometry(0.5, 0), '#7fe3ff', 0, 0.8, 0, { emissive: '#39b8ff', emissiveIntensity: 0.7 })) },
};

export function buildProp(key) {
  const def = PROPS[key] || PROPS.rock;
  const g = def.build();
  g.name = def.name;
  return g;
}
