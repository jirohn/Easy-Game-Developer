// Césped estilizado (briznas instanciadas con viento y que se apartan al paso del jugador)
import * as THREE from 'three';
import { TILE_TYPES, worldOrigin } from './TerrainSystem.js';
import { DETAIL_UNIFORMS, FADE_GLSL } from './Culling.js';
import { getGraphics } from './Graphics.js';

export const GRASS_UNIFORMS = {
  time: { value: 0 },
  player: { value: new THREE.Vector3(1e5, 0, 1e5) },
  wind: { value: new THREE.Vector2(0, 0) }, // viento extra del clima (huracán)
};

export const GRASS_LEVELS = { 0: 'Sin hierba', 1: 'Rala', 2: 'Normal', 3: 'Densa' };
const BLADES_PER_TILE = [0, 14, 34, 64];

// La densidad se guarda como texto de dígitos 0-3 (una casilla por carácter). Sin texto: automática (césped = 2)
export function grassLevel(world, i) {
  if (typeof world.grass === 'string' && world.grass.length === world.tiles.length) return +world.grass[i] || 0;
  return world.tiles[i]?.t === 'grass' ? 2 : 0;
}

export function ensureGrassString(world) {
  if (typeof world.grass === 'string' && world.grass.length === world.tiles.length) return;
  world.grass = world.tiles.map((_, i) => grassLevel({ tiles: world.tiles }, i)).join('');
}

export function setGrassLevel(world, i, level) {
  ensureGrassString(world);
  world.grass = world.grass.slice(0, i) + String(level) + world.grass.slice(i + 1);
}

function bladeGeometry(base, tip) {
  // brizna curvada de 4 tramos: ancho 1 en la base, punta fina; altura 1 (se escala por instancia)
  const segs = 4, pos = [], col = [], nrm = [], idx = [];
  const cb = new THREE.Color(base), ct = new THREE.Color(tip);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = 0.5 * (1 - t) * (1 - t * 0.2), bend = t * t * 0.25;
    const c = cb.clone().lerp(ct, Math.pow(t, 0.8));
    for (const s of [-1, 1]) {
      if (i === segs && s === 1) continue;
      pos.push(i === segs ? 0 : s * w, t, bend);
      col.push(c.r, c.g, c.b);
      nrm.push(0, 1, 0);
    }
  }
  for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const last = (segs - 1) * 2;
  idx.push(last, last + 1, last + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

function grassMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GRASS_UNIFORMS.time;
    sh.uniforms.uPlayer = GRASS_UNIFORMS.player;
    sh.uniforms.uWind = GRASS_UNIFORMS.wind;
    sh.uniforms.uGrassDist = DETAIL_UNIFORMS.grassDist;
    sh.vertexShader = 'uniform float uTime;\nuniform vec3 uPlayer;\nuniform vec2 uWind;\nuniform float uGrassDist;\n' + FADE_GLSL + '\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
        // lejos: la brizna se encoge hasta desaparecer (distancia de detalles)
        vec3 gOrg = instanceMatrix[3].xyz;
        wp.xyz = mix(gOrg, wp.xyz, egdFade((modelMatrix * vec4(gOrg, 1.0)).xyz, uGrassDist));
      #endif
      float hh = position.y;
      float wave = sin(uTime * 1.5 + wp.x * 0.22 + wp.z * 0.16) * 0.6 + sin(uTime * 2.9 + wp.x * 0.9 - wp.z * 0.7) * 0.22;
      wp.xz += vec2(0.8, 0.55) * wave * hh * hh * 0.32 + uWind * hh * hh;
      vec2 dpl = wp.xz - uPlayer.xz;
      float dist = length(dpl);
      float push = (1.0 - smoothstep(0.25, 1.3, dist)) * (1.0 - step(2.5, abs(wp.y - uPlayer.y)));
      wp.xz += normalize(dpl + vec2(0.0001)) * push * hh * 0.65;
      wp.y -= push * hh * 0.3;
      vec4 mvPosition = viewMatrix * modelMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
    `);
    // las dos caras de la brizna se iluminan igual (normal siempre hacia arriba)
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
  };
  return m;
}

export class GrassField {
  constructor(terrain) {
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'Hierba';
    this.mesh = null;
  }

  dispose() {
    if (this.mesh) {
      for (const m of this.meshes || []) { this.group.remove(m); m.dispose(); }
      this.meshes = [];
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
      this.mesh = null;
    }
  }

  rebuild() {
    this.dispose();
    const T = this.terrain, w = T.world;
    if (w.grassOn === false) return;
    const S = w.size, ts = w.tileSize, o = worldOrigin(w);
    const height = w.grassHeight ?? 0.55;

    // máscara de caminos (rejilla de 0,5 m)
    const res = 0.5, MN = Math.ceil((S * ts) / res);
    const mask = new Uint8Array(MN * MN);
    for (const c of T.paths.allSamples()) {
      const r = c.hw + 0.15;
      for (const s of c.S) {
        const i0 = Math.floor((s.x - r - o) / res), i1 = Math.floor((s.x + r - o) / res);
        const j0 = Math.floor((s.z - r - o) / res), j1 = Math.floor((s.z + r - o) / res);
        for (let j = Math.max(0, j0); j <= Math.min(MN - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(MN - 1, i1); i++) {
          const cx = o + (i + 0.5) * res, cz = o + (j + 0.5) * res;
          if ((cx - s.x) ** 2 + (cz - s.z) ** 2 <= r * r) mask[j * MN + i] = 1;
        }
      }
    }

    const items = [];
    let seed = 1337;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < w.tiles.length; i++) {
      const lv = grassLevel(w, i);
      const t = w.tiles[i];
      if (!lv || !t || !TILE_TYPES[t.t] || TILE_TYPES[t.t].liquid || (t.w !== undefined && t.w > t.h) || T.water?.lavaTiles?.has(i) || T.caves?.columnAt(o + ((i % S) + 0.5) * w.tileSize, o + (((i / S) | 0) + 0.5) * w.tileSize) || (w._floorTiles && w._floorTiles.has(i))) continue;
      const ix = i % S, iz = (i / S) | 0;
      seed = (i * 7919 + 17) % 2147483647 || 1;
      const nb = Math.round(BLADES_PER_TILE[lv] * (getGraphics().grassDensity ?? 1));
      for (let k = 0; k < nb; k++) {
        const x = o + (ix + rnd()) * ts, z = o + (iz + rnd()) * ts;
        const mi = Math.floor((x - o) / res), mj = Math.floor((z - o) / res);
        if (mask[mj * MN + mi]) continue;
        const y = T.heightAt(x, z);
        if (!isFinite(y)) continue;
        const slope = Math.abs(T.heightAt(x + 0.3, z) - y) + Math.abs(T.heightAt(x, z + 0.3) - y);
        if (slope > 0.45) continue;
        items.push(x, y - 0.02, z, rnd() * Math.PI * 2, height * (0.55 + rnd() * 0.8) * (0.8 + lv * 0.1), 0.09 + rnd() * 0.07, 0.82 + rnd() * 0.3);
      }
    }
    const n = items.length / 7;
    if (!n) return;
    // en trozos de 16 m: los que quedan lejos o fuera de la vista no se dibujan
    const geo = bladeGeometry(w.grassBase || '#2f7d32', w.grassTip || '#b7e35a'), mat = grassMaterial();
    const CH = 16, chunks = new Map();
    for (let k = 0; k < n; k++) {
      const key = Math.floor(items[k * 7] / CH) + ',' + Math.floor(items[k * 7 + 2] / CH);
      let c = chunks.get(key); if (!c) chunks.set(key, (c = [])); c.push(k);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    this.meshes = [];
    for (const list of chunks.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const box = new THREE.Box3();
      list.forEach((k, j) => {
        const b = k * 7;
        p.set(items[b], items[b + 1], items[b + 2]);
        box.expandByPoint(p);
        q.setFromAxisAngle(Y, items[b + 3]);
        sc.set(items[b + 5] * items[b + 4] * 1.6, items[b + 4], items[b + 4]);
        mesh.setMatrixAt(j, m4.compose(p, q, sc));
        mesh.setColorAt(j, col.setScalar(items[b + 6]));
      });
      box.max.y += 1.5; box.expandByScalar(1);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      mesh.frustumCulled = true;
      mesh.onBeforeRender = () => { GRASS_UNIFORMS.time.value = performance.now() / 1000; };
      mesh.userData.cullKind = 'grass';
      mesh.userData.cullC = mesh.boundingSphere.center;
      mesh.userData.cullR = mesh.boundingSphere.radius;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    this.mesh = this.meshes[0];
  }
}
