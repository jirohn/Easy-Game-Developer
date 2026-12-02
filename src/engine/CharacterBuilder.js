// Personajes procedurales articulados (rig por piezas) + animaciones por defecto
import * as THREE from 'three';

export const PART_NAMES = ['hips', 'torso', 'head', 'armL', 'armR', 'legL', 'legR'];
export const PART_LABELS = { hips: 'Cadera', torso: 'Torso', head: 'Cabeza', armL: 'Brazo izq.', armR: 'Brazo der.', legL: 'Pierna izq.', legR: 'Pierna der.' };

export const DEFAULT_CHAR_PARAMS = {
  height: 1.8,
  bodyWidth: 1,
  headSize: 1,
  armLength: 1,
  legLength: 1,
  headShape: 'box',      // box | sphere
  hairStyle: 'short',    // none | short | long | helmet | hat | horns
  accessory: 'none',     // none | cape | backpack
  skin: '#f1c27d',
  hair: '#3a2a1a',
  shirt: '#3b6fd8',
  pants: '#2d2d3a',
  shoes: '#222222',
  eyes: '#111111',
  extra: '#c0392b',      // color de capa / casco / sombrero
};

export function buildCharacter(params = {}) {
  const p = { ...DEFAULT_CHAR_PARAMS, ...params };
  const root = new THREE.Group();
  root.name = 'Personaje';
  const body = new THREE.Group();
  body.scale.setScalar(p.height / 1.8);
  root.add(body);

  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
  const box = (w, h, d, c, o) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c, o)); m.castShadow = true; m.receiveShadow = true; return m; };

  const legLen = 0.8 * p.legLength, armLen = 0.62 * p.armLength, bw = p.bodyWidth, torsoH = 0.62, hs = 0.32 * p.headSize;
  const parts = {};

  const hips = new THREE.Group(); hips.position.y = legLen; body.add(hips); parts.hips = hips;
  const torso = new THREE.Group(); hips.add(torso); parts.torso = torso;
  const torsoMesh = box(0.5 * bw, torsoH, 0.28, p.shirt); torsoMesh.position.y = torsoH / 2; torso.add(torsoMesh);
  const belt = box(0.52 * bw, 0.07, 0.3, p.pants); belt.position.y = 0.035; torso.add(belt);

  // Cabeza
  const head = new THREE.Group(); head.position.y = torsoH; torso.add(head); parts.head = head;
  const neck = box(0.12, 0.06, 0.12, p.skin); neck.position.y = 0.03; head.add(neck);
  let headMesh;
  if (p.headShape === 'sphere') {
    headMesh = new THREE.Mesh(new THREE.SphereGeometry(hs * 0.58, 16, 12), M(p.skin));
    headMesh.castShadow = true;
  } else headMesh = box(hs, hs, hs, p.skin);
  headMesh.position.y = hs / 2 + 0.05;
  head.add(headMesh);
  const eyeZ = p.headShape === 'sphere' ? hs * 0.52 : hs / 2 + 0.002;
  for (const sx of [-1, 1]) {
    const eye = box(hs * 0.14, hs * 0.16, 0.02, p.eyes);
    eye.position.set(sx * hs * 0.2, hs * 0.58 + 0.05, eyeZ);
    head.add(eye);
  }
  const topY = hs + 0.05;
  if (p.hairStyle === 'short' || p.hairStyle === 'long') {
    const top = box(hs * 1.06, hs * 0.22, hs * 1.06, p.hair); top.position.y = topY; head.add(top);
    const back = box(hs * 1.06, hs * (p.hairStyle === 'long' ? 1.1 : 0.55), hs * 0.18, p.hair);
    back.position.set(0, topY - hs * (p.hairStyle === 'long' ? 0.55 : 0.3), -hs * 0.48); head.add(back);
  } else if (p.hairStyle === 'helmet') {
    const helm = box(hs * 1.14, hs * 0.55, hs * 1.14, p.extra, { metalness: 0.6, roughness: 0.35 }); helm.position.y = topY - hs * 0.18; head.add(helm);
  } else if (p.hairStyle === 'hat') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(hs * 0.95, hs * 0.95, 0.03, 20), M(p.extra));
    brim.position.y = topY; head.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(hs * 0.5, hs * 0.55, hs * 0.5, 20), M(p.extra));
    crown.position.y = topY + hs * 0.25; head.add(crown);
  } else if (p.hairStyle === 'horns') {
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(hs * 0.12, hs * 0.5, 8), M('#eee6d0'));
      horn.position.set(sx * hs * 0.4, topY + hs * 0.15, 0); horn.rotation.z = -sx * 0.4; head.add(horn);
    }
  }

  // Brazos (el personaje mira hacia +Z, su izquierda es +X)
  const mkArm = (side) => {
    const g = new THREE.Group();
    g.position.set(side * (0.25 * bw + 0.07), torsoH - 0.06, 0);
    torso.add(g);
    const sleeve = box(0.13, armLen * 0.8, 0.14, p.shirt); sleeve.position.y = -armLen * 0.4; g.add(sleeve);
    const hand = box(0.12, armLen * 0.2, 0.12, p.skin); hand.position.y = -armLen * 0.9; g.add(hand);
    return g;
  };
  parts.armL = mkArm(1);
  parts.armR = mkArm(-1);
  const handR = new THREE.Group();
  handR.position.set(0, -armLen * 0.92, 0);
  handR.rotation.x = Math.PI / 2; // el +Y del objeto apunta hacia delante
  parts.armR.add(handR);

  // Piernas
  const mkLeg = (side) => {
    const g = new THREE.Group(); g.position.set(side * 0.12 * bw, 0, 0); hips.add(g);
    const leg = box(0.17, legLen * 0.85, 0.18, p.pants); leg.position.y = -legLen * 0.425; g.add(leg);
    const shoe = box(0.18, legLen * 0.15, 0.26, p.shoes); shoe.position.set(0, -legLen * 0.925, 0.03); g.add(shoe);
    return g;
  };
  parts.legL = mkLeg(1);
  parts.legR = mkLeg(-1);

  if (p.accessory === 'cape') {
    const cape = box(0.46 * bw, 0.85, 0.03, p.extra); cape.position.set(0, torsoH - 0.45, -0.17); cape.rotation.x = 0.08; torso.add(cape);
  } else if (p.accessory === 'backpack') {
    const bag = box(0.36 * bw, 0.42, 0.18, '#7a5534'); bag.position.set(0, torsoH * 0.55, -0.23); torso.add(bag);
  }

  const rig = { root, parts, handR, height: p.height };
  root.userData.rig = rig;
  return rig;
}

const k = (t, x = 0, y = 0, z = 0) => ({ t, r: [x, y, z] });

export function defaultAnimations() {
  return [
    { name: 'idle', duration: 2, loop: true, tracks: {
      torso: [k(0), k(1, 3), k(2)],
      head: [k(0), k(1, -3), k(2)],
      armL: [k(0, 0, 0, 4), k(1, 0, 0, 7), k(2, 0, 0, 4)],
      armR: [k(0, 0, 0, -4), k(1, 0, 0, -7), k(2, 0, 0, -4)] } },
    { name: 'walk', duration: 0.8, loop: true, tracks: {
      legL: [k(0, -28), k(0.4, 28), k(0.8, -28)],
      legR: [k(0, 28), k(0.4, -28), k(0.8, 28)],
      armL: [k(0, 25, 0, 4), k(0.4, -25, 0, 4), k(0.8, 25, 0, 4)],
      armR: [k(0, -25, 0, -4), k(0.4, 25, 0, -4), k(0.8, -25, 0, -4)],
      torso: [k(0, 2, 4), k(0.4, 2, -4), k(0.8, 2, 4)] } },
    { name: 'run', duration: 0.5, loop: true, tracks: {
      legL: [k(0, -50), k(0.25, 45), k(0.5, -50)],
      legR: [k(0, 45), k(0.25, -50), k(0.5, 45)],
      armL: [k(0, 45, 0, 6), k(0.25, -45, 0, 6), k(0.5, 45, 0, 6)],
      armR: [k(0, -45, 0, -6), k(0.25, 45, 0, -6), k(0.5, -45, 0, -6)],
      torso: [k(0, 10, 6), k(0.25, 10, -6), k(0.5, 10, 6)] } },
    { name: 'jump', duration: 0.3, loop: false, tracks: {
      legL: [k(0), k(0.3, -35)], legR: [k(0), k(0.3, 20)],
      armL: [k(0), k(0.3, -150, 0, 15)], armR: [k(0), k(0.3, -150, 0, -15)] } },
    { name: 'attack', duration: 0.45, loop: false, tracks: {
      armR: [k(0), k(0.12, -160), k(0.28, -40), k(0.45)],
      torso: [k(0), k(0.12, 0, 20), k(0.28, 8, -25), k(0.45)] } },
    { name: 'use', duration: 0.5, loop: false, tracks: {
      armR: [k(0), k(0.2, -90), k(0.35, -90), k(0.5)],
      head: [k(0), k(0.2, 15), k(0.5)] } },
    { name: 'hit', duration: 0.3, loop: false, tracks: {
      torso: [k(0), k(0.1, -15), k(0.3)], head: [k(0), k(0.1, -20), k(0.3)] } },
  ];
}
