// Vida marina: algas (imágenes SVG/PNG que se mecen) y bancos de peces que nadan por el agua.
// Todo se puede cambiar: las algas por tus imágenes, los peces por una imagen o por un modelo 3D
// (pestaña 📦 Modelos → reemplazo «🐟 Vida marina → Pez / Alga»).
import * as THREE from 'three';
import { ModelCache, instantiateModel } from './ModelSystem.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DETAIL_UNIFORMS, FADE_GLSL } from './Culling.js';

// lejos de la cámara cada bicho/alga se encoge hasta desaparecer (distancia de vida marina)
const FADE_BEGIN = `#include <begin_vertex>
  #ifdef USE_INSTANCING
    transformed *= egdFade((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz, uMarineDist);
  #endif`;

const svgUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

// ---------- Algas por defecto (SVG) ----------
export const DEFAULT_ALGAE_SVG = [
  // kelp: cinta alta y ondulada
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 512" width="128" height="512">
    <defs><linearGradient id="k" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3d4a12"/><stop offset=".6" stop-color="#6d7f1c"/><stop offset="1" stop-color="#a5b33a"/></linearGradient></defs>
    <path d="M60 512 C40 430 86 380 58 300 C34 230 88 170 62 96 C52 60 64 24 70 0 C82 30 78 66 86 100 C104 176 56 232 80 300 C106 378 70 432 74 512 Z" fill="url(#k)"/>
    <path d="M64 500 C56 420 80 370 66 300 C54 230 82 170 68 100 C62 60 70 30 70 8" stroke="#2c360b" stroke-width="3" fill="none" opacity=".6"/>
    <ellipse cx="88" cy="210" rx="16" ry="30" fill="#7d8f22" transform="rotate(25 88 210)"/>
    <ellipse cx="44" cy="330" rx="15" ry="28" fill="#6b7b1b" transform="rotate(-25 44 330)"/>
    <ellipse cx="86" cy="420" rx="14" ry="26" fill="#5f6e18" transform="rotate(20 86 420)"/>
  </svg>`,
  // pradera de hierba marina
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
    <g stroke-linecap="round" fill="none">
      <path d="M128 256 C120 190 100 140 70 70" stroke="#2f7d3a" stroke-width="9"/>
      <path d="M128 256 C130 180 140 110 150 20" stroke="#3f9a45" stroke-width="10"/>
      <path d="M128 256 C140 200 170 150 205 95" stroke="#2c6e33" stroke-width="8"/>
      <path d="M128 256 C112 210 80 180 40 150" stroke="#4aa64e" stroke-width="7"/>
      <path d="M128 256 C126 200 118 140 104 50" stroke="#58b35a" stroke-width="8"/>
      <path d="M128 256 C150 210 190 190 230 170" stroke="#3a8a40" stroke-width="7"/>
    </g>
  </svg>`,
  // coral rojo ramificado
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
    <g stroke="#e0533f" stroke-linecap="round" fill="none">
      <path d="M128 256 L128 170 L96 120 L80 60" stroke-width="14"/>
      <path d="M128 170 L162 118 L172 52" stroke-width="13"/>
      <path d="M96 120 L58 98" stroke-width="10"/>
      <path d="M162 118 L204 92 L214 50" stroke-width="10"/>
      <path d="M128 200 L170 180" stroke-width="9"/>
      <path d="M80 60 L68 30 M80 60 L96 28 M172 52 L160 22 M172 52 L190 26 M214 50 L230 30" stroke-width="7"/>
    </g>
    <g fill="#ff8a6b"><circle cx="68" cy="30" r="6"/><circle cx="96" cy="28" r="6"/><circle cx="160" cy="22" r="6"/><circle cx="190" cy="26" r="6"/><circle cx="230" cy="30" r="6"/><circle cx="58" cy="98" r="5"/></g>
  </svg>`,
  // alga esponjosa: racimos de bolas
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
    <g stroke="#7a5a1c" stroke-width="6" fill="none"><path d="M128 256 C124 210 110 180 92 150 M128 256 C134 200 150 170 170 132 M128 256 C128 220 128 190 126 160"/></g>
    <g fill="#e2a531"><circle cx="92" cy="140" r="30"/><circle cx="170" cy="120" r="34"/><circle cx="126" cy="150" r="26"/><circle cx="140" cy="88" r="28"/><circle cx="100" cy="98" r="22"/><circle cx="196" cy="160" r="20"/><circle cx="62" cy="178" r="18"/></g>
    <g fill="#f6c95a"><circle cx="84" cy="130" r="9"/><circle cx="160" cy="108" r="11"/><circle cx="132" cy="78" r="9"/><circle cx="118" cy="142" r="7"/><circle cx="190" cy="152" r="6"/></g>
    <g fill="#b57a1e" opacity=".55"><circle cx="102" cy="150" r="5"/><circle cx="178" cy="132" r="6"/><circle cx="148" cy="98" r="5"/><circle cx="96" cy="104" r="4"/></g>
  </svg>`,
  // abanico de mar: red violeta
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
    <path d="M128 252 C60 210 20 140 34 60 C70 20 186 20 222 60 C236 140 196 210 128 252 Z" fill="#9a4cc0" opacity=".35"/>
    <g stroke="#b45fdc" stroke-width="5" fill="none" stroke-linecap="round">
      <path d="M128 252 L128 40 M128 252 L60 60 M128 252 L196 60 M128 252 L36 120 M128 252 L220 120 M128 252 L94 40 M128 252 L162 40"/>
    </g>
    <g stroke="#c98ae6" stroke-width="3" fill="none">
      <path d="M50 90 C100 70 156 70 206 90 M42 140 C100 115 156 115 214 140 M64 190 C104 170 152 170 192 190 M88 228 C112 216 144 216 168 228"/>
    </g>
  </svg>`,
];
export const DEFAULT_ALGAE_URLS = DEFAULT_ALGAE_SVG.map(svgUrl);

let project = null;
export function setMarineProject(p) { project = p; }

// ---------- Especies por defecto (todas se pueden cambiar, quitar o añadir más) ----------
export const MARINE_KINDS = {
  algae: { icon: '🌿', name: 'Alga' },
  rock: { icon: '🪨', name: 'Piedras' },
  snail: { icon: '🐌', name: 'Caracol' },
  crab: { icon: '🦀', name: 'Crustáceo' },
  fish: { icon: '🐟', name: 'Pez' },
};
export const FISH_DIETS = { algae: 'Come algas', snails: 'Come caracoles y crustáceos', none: 'No come' };
export const HABITATS = { any: 'Ríos y mar', sea: 'Mar y lagos (agua abierta)', river: 'Ríos' };
export const DEFAULT_SPECIES = [
  { id: 'ribbon', kind: 'algae', shape: 'blade', name: 'Alga cinta', amount: 0.7, size: 0.9, color: '#3f8f3a', habitat: 'any' },
  { id: 'kelp', kind: 'algae', name: 'Kelp (alta)', svg: 0, amount: 0.2, size: 1, habitat: 'sea' },
  { id: 'seagrass', kind: 'algae', name: 'Hierba marina', svg: 1, amount: 0.25, size: 0.6, habitat: 'sea' },
  { id: 'coral', kind: 'algae', name: 'Coral', svg: 2, amount: 0.12, size: 0.55, habitat: 'sea' },
  { id: 'sponge', kind: 'algae', name: 'Alga esponjosa', svg: 3, amount: 0.12, size: 0.45, habitat: 'sea' },
  { id: 'fan', kind: 'algae', name: 'Abanico de mar', svg: 4, amount: 0.08, size: 0.7, habitat: 'sea' },
  { id: 'rocks', kind: 'rock', name: 'Piedras', amount: 0.35, size: 1, color: '#7a756c', habitat: 'any' },
  { id: 'snails', kind: 'snail', name: 'Caracoles', amount: 0.2, size: 1, color: '#8a5a32', habitat: 'any' },
  { id: 'crabs', kind: 'crab', name: 'Cangrejos', amount: 0.1, size: 1, color: '#c8452c', habitat: 'sea' },
  { id: 'fish_small', kind: 'fish', name: 'Peces pequeños', amount: 0.45, size: 0.8, colors: ['#f2a03d', '#5fb8e8', '#e8e3d0'], diet: 'algae', school: 6, speed: 0.9, habitat: 'sea' },
  { id: 'fish_big', kind: 'fish', name: 'Pez grande', amount: 0.06, size: 2.2, colors: ['#5d7286'], diet: 'snails', school: 1, speed: 1.3, habitat: 'sea' },
  { id: 'salmon', kind: 'fish', name: 'Salmón (salta río arriba)', amount: 0.7, size: 1.1, colors: ['#aeb9c2', '#d48a6a'], diet: 'none', school: 3, speed: 1.1, habitat: 'river', jump: true },
];
export function newSpecies(kind) {
  const base = { algae: { svg: 0, amount: 0.2, size: 0.8 }, rock: { amount: 0.2, size: 1, color: '#7a756c' }, snail: { amount: 0.15, size: 1, color: '#8a5a32' },
    crab: { amount: 0.1, size: 1, color: '#c8452c' }, fish: { amount: 0.3, size: 1, colors: ['#ffd23f'], diet: 'algae', school: 5, speed: 1 } }[kind];
  return { id: kind + '_' + Math.random().toString(36).slice(2, 7), kind, name: MARINE_KINDS[kind].name + ' nuevo', ...base };
}
// lista de especies del mundo (con lo de versiones anteriores: algas/peces sueltos)
export function marineSpecies(s) {
  if (Array.isArray(s.species)) {
    // listas guardadas antes: se añaden las especies nuevas (alga cinta, salmón)
    if ((s.speciesV || 1) < 2) return [...s.species, ...DEFAULT_SPECIES.filter((d) => (d.id === 'ribbon' || d.id === 'salmon') && !s.species.some((x) => x.id === d.id)).map((d) => ({ ...d, colors: d.colors ? [...d.colors] : undefined }))];
    return s.species;
  }
  const kA = (s.algae ?? 0.35) / 0.35, kF = (s.fish ?? 0.5) / 0.5;
  const list = DEFAULT_SPECIES.map((x) => ({ ...x, amount: x.kind === 'algae' ? x.amount * kA : x.kind === 'fish' ? x.amount * kF : x.amount, size: x.kind === 'fish' ? x.size * (s.fishSize ?? 1) : x.size * (x.kind === 'algae' ? (s.algaeHeight ?? 1) : 1) }));
  if (s.fishColors?.length) list.find((x) => x.id === 'fish_small').colors = [...s.fishColors];
  if (s.fishImage) list.find((x) => x.id === 'fish_small').image = s.fishImage;
  for (const id of s.algaeImages || []) list.push({ id: 'img_' + id, kind: 'algae', name: 'Alga (imagen)', image: id, amount: 0.25 * kA, size: 1 });
  return list;
}

// Balanceo de algas (y apartarse al tocarlas) y coleteo de peces en el vertex shader
export const TOUCH_N = 6;
function sway(mat, kind, uTime, uTouch) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uMarineDist = DETAIL_UNIFORMS.marineDist;
    if (uTouch) sh.uniforms.uTouch = uTouch;
    if (kind === 'fish') {
      sh.vertexShader = 'uniform float uTime;\nuniform float uMarineDist;\n' + FADE_GLSL + '\n' + sh.vertexShader.replace('#include <begin_vertex>', `${FADE_BEGIN}
        {
          float ph = float(gl_InstanceID) * 1.7;
          float tail = clamp(-position.x - 0.1, 0.0, 1.0);
          transformed.z += sin(uTime * 11.0 + ph - position.x * 4.0) * (0.04 + tail * 0.22);
        }`);
      return;
    }
    // algas: el movimiento se hace en coordenadas del mundo (después de colocar cada instancia)
    sh.vertexShader = `uniform float uTime; uniform float uMarineDist; uniform vec4 uTouch[${TOUCH_N}]; varying float vBU; varying float vBY;\n${FADE_GLSL}\n` + sh.vertexShader.replace('#include <begin_vertex>', FADE_BEGIN).replace('#include <project_vertex>', `
      vec4 ip = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        ip = instanceMatrix * ip;
        vec3 org = instanceMatrix[3].xyz;
        float H = length(instanceMatrix[1].xyz);
      #else
        vec3 org = vec3(0.0); float H = 1.0;
      #endif
      float hy = clamp(position.y, 0.0, 1.0), k = hy * hy;
      float ph = org.x * 0.7 + org.z * 1.3;
      ip.x += (sin(uTime * 1.1 + ph) * 0.18 + sin(uTime * 2.3 + ph * 1.7) * 0.06) * k * H * 0.45;
      ip.z += cos(uTime * 0.9 + ph * 1.2) * 0.12 * k * H * 0.45;
      ${kind === 'blade' ? `// cinta ondulada
      ip.x += sin(hy * 9.0 + uTime * 2.4 + ph) * 0.06 * hy * H * 0.4;
      ip.z += cos(hy * 7.0 + uTime * 2.0 + ph * 1.3) * 0.05 * hy * H * 0.4;` : ''}
      // al tocarla se aparta (jugador, objetos, el ratón en el editor)
      for (int i = 0; i < ${TOUCH_N}; i++) {
        vec4 tp = uTouch[i];
        if (tp.w <= 0.0) continue;
        vec2 d = ip.xz - tp.xz;
        float dist = length(d);
        if (dist < tp.w && ip.y > tp.y - 0.6 && ip.y < tp.y + 2.2) {
          float f = pow(1.0 - dist / tp.w, 1.5) * k * min(H, 2.0) * 0.7;
          ip.xz += normalize(d + 1e-4) * f;
          ip.y -= f * 0.35;
        }
      }
      vBU = uv.x; vBY = hy;
      vec4 mvPosition = modelViewMatrix * ip;
      gl_Position = projectionMatrix * mvPosition;`);
    if (kind === 'blade') {
      // como el césped: bordes más oscuros y centro más claro
      sh.fragmentShader = 'varying float vBU; varying float vBY;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(0.45, 1.3, 1.0 - abs(vBU - 0.5) * 2.0) * mix(0.7, 1.12, vBY);`);
    } else sh.fragmentShader = 'varying float vBU; varying float vBY;\n' + sh.fragmentShader;
  };
  mat.customProgramCacheKey = () => 'egd-' + kind;
  return mat;
}

const std = (o) => {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05, ...o });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMarineDist = DETAIL_UNIFORMS.marineDist;
    sh.vertexShader = 'uniform float uMarineDist;\n' + FADE_GLSL + '\n' + sh.vertexShader.replace('#include <begin_vertex>', FADE_BEGIN);
  };
  m.customProgramCacheKey = () => 'egd-marine-std';
  return m;
};

// Formas por defecto de cada tipo: lista de [geometría, color fijo | null (= color de la especie)]
function shapeOf(kind) {
  if (kind === 'rock') {
    const g = new THREE.IcosahedronGeometry(0.5, 1);
    const p = g.getAttribute('position');
    // mismo desplazamiento para los vértices que coinciden (sin grietas)
    const hk = (x, y, z) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return v - Math.floor(v); };
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.78 + hk(x, y, z) * 0.4; p.setXYZ(i, x * k, y * k * 0.7 + 0.15, z * k); }
    g.computeVertexNormals();
    return [[g, null, { flatShading: true, roughness: 0.95 }]];
  }
  if (kind === 'snail') {
    const shell = new THREE.SphereGeometry(0.5, 14, 10).scale(0.95, 0.85, 0.7).translate(-0.1, 0.45, 0);
    const swirl = new THREE.TorusGeometry(0.28, 0.06, 6, 18).rotateY(Math.PI / 2).translate(-0.1, 0.48, 0.34);
    const body = new THREE.CapsuleGeometry(0.16, 0.75, 4, 8).rotateZ(Math.PI / 2).translate(0.12, 0.12, 0);
    const eyes = mergeGeometries([new THREE.CylinderGeometry(0.025, 0.025, 0.3).rotateZ(-0.5).translate(0.6, 0.32, 0.07), new THREE.CylinderGeometry(0.025, 0.025, 0.3).rotateZ(-0.5).translate(0.6, 0.32, -0.07)]);
    return [[shell, null, { roughness: 0.4 }], [swirl, '#4a2e17', {}], [body, '#d8c39a', { roughness: 0.3 }], [eyes, '#d8c39a', {}]];
  }
  if (kind === 'crab') {
    const body = new THREE.SphereGeometry(0.5, 14, 8).scale(0.7, 0.32, 0.95).translate(0, 0.32, 0);
    const legs = [];
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      legs.push(new THREE.BoxGeometry(0.06, 0.06, 0.5).rotateX(side * 0.6).translate((i - 1) * 0.22, 0.18, side * 0.55));
    }
    const claws = mergeGeometries([new THREE.SphereGeometry(0.14, 8, 6).scale(1.4, 0.8, 1).translate(0.55, 0.3, 0.3), new THREE.SphereGeometry(0.14, 8, 6).scale(1.4, 0.8, 1).translate(0.55, 0.3, -0.3)]);
    const eyes = mergeGeometries([new THREE.SphereGeometry(0.05, 6, 4).translate(0.32, 0.5, 0.12), new THREE.SphereGeometry(0.05, 6, 4).translate(0.32, 0.5, -0.12)]);
    return [[body, null, { roughness: 0.45 }], [mergeGeometries(legs), null, {}], [claws, null, {}], [eyes, '#111111', {}]];
  }
  return [];
}

export class MarineLife {
  constructor(layer) {
    this.layer = layer;
    this.group = new THREE.Group();
    this.group.name = 'Vida marina';
    this.uTime = { value: 0 };
    this.schools = []; this.algaeSpots = []; this.crawlers = [];
    this.gen = 0;
    this.avoid = [];   // puntos de los que huyen los peces (jugador, cámara…)
    this.uTouch = { value: Array.from({ length: TOUCH_N }, () => new THREE.Vector4(0, 0, 0, 0)) };
    this.touch = [];   // [{ x, y, z, r }] lo que toca las algas
  }

  get world() { return this.layer.world; }

  clear() {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      o.traverse?.((c) => { if (c.isMesh && c.userData.ownMat) { c.geometry?.dispose?.(); c.material?.dispose?.(); } });
    }
    this.schools = []; this.algaeSpots = []; this.crawlers = []; this.dirty = new Set();
  }

  // casillas de agua (no lava) con su fondo y su superficie
  waterCells(minDepth, habitat = 'any') {
    const w = this.world, S = w.size, ts = w.tileSize, o = -S * ts / 2, T = this.layer.terrain;
    const out = [];
    for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
      const t = w.tiles[iz * S + ix];
      if (!t || t.w === undefined || t.w === null || !(t.w > t.h) || t.lq === 'lava') continue;
      const x = o + (ix + 0.5) * ts, z = o + (iz + 0.5) * ts;
      const top = t.w * 0.5 - 0.15, floor = T.heightAt(x, z);
      const op = this.layer.open ? this.layer.open[iz * S + ix] : 1;
      if (habitat === 'river' && op >= 0.4) continue;
      if (habitat === 'sea' && op < 0.4) continue;
      if (top - floor >= minDepth) out.push({ ix, iz, x, z, top, floor, key: t.w, river: op < 0.4 });
    }
    return out;
  }

  // instancias de un modelo 3D (reemplazo elegido por el usuario)
  modelClone(sp, length) {
    const data = sp.modelId && ModelCache.get(sp.modelId);
    if (!data) return null;
    const rig = instantiateModel(data);
    const holder = new THREE.Group(), inner = new THREE.Group();
    inner.add(rig.root);
    inner.rotation.y = ((sp.rot ?? (sp.kind === 'fish' ? 90 : 0)) * Math.PI) / 180;
    holder.add(inner);
    const b = new THREE.Box3().setFromObject(holder), sz = b.getSize(new THREE.Vector3());
    const ref = sp.kind === 'algae' ? sz.y : Math.max(sz.x, sz.z);
    inner.scale.setScalar(length / Math.max(0.01, ref));
    const clips = Object.values(rig.data?.clips || {});
    if (rig.mixer && clips.length) rig.mixer.clipAction(clips[0]).play();
    holder.userData.mixer = rig.mixer;
    return holder;
  }

  async build(settings, quality) {
    const gen = ++this.gen;
    this.clear();
    const P = Math.min(1.5, quality.marineDensity ?? quality.particles ?? 1);
    if (P <= 0.01) return;
    const w = this.world, ts = w.tileSize, T = this.layer.terrain;
    const rnd = mulberry(w.size * 7 + 13);
    const species = marineSpecies(settings);
    const { loadAssetTexture, imageTexture } = await import('./WaterSystem.js');
    if (gen !== this.gen || !this.waterCells(0.35).length) return;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (const sp of species) {
      if (!(sp.amount > 0)) continue;
      const hab = sp.habitat || 'any';
      const deep = this.waterCells(0.35, hab), deepF = this.waterCells(0.7, hab);
      if (!deep.length) continue;
      // ---------- algas y piedras (quietas) ----------
      if (sp.kind === 'algae' || sp.kind === 'rock') {
        const spots = [];
        for (const c of deep) {
          const n = Math.floor(sp.amount * (sp.kind === 'rock' ? 2 : 2.4) * P + rnd());
          for (let i = 0; i < n; i++) {
            const x = c.x + (rnd() - 0.5) * ts * 0.9, z = c.z + (rnd() - 0.5) * ts * 0.9, floor = T.heightAt(x, z), depth = c.top - floor;
            if (!(depth > 0.3)) continue;
            const h = sp.kind === 'rock' ? (0.15 + rnd() * 0.5) * sp.size : Math.min(depth * 0.9, 3) * (0.4 + rnd() * 0.6) * sp.size;
            spots.push({ x, z, y: floor - 0.04, h, rot: rnd() * Math.PI * 2, sp, eaten: 0 });
          }
        }
        if (!spots.length) continue;
        const holderTest = this.modelClone(sp, 1);
        if (holderTest) {
          for (const s of spots.slice(0, sp.kind === 'rock' ? 120 : 150)) {
            const g = this.modelClone(sp, s.h);
            g.position.set(s.x, s.y, s.z); g.rotation.y = s.rot;
            this.group.add(g); s.obj = g;
          }
        } else if (sp.kind === 'rock') {
          const [[geo, , mo]] = shapeOf('rock');
          const im = new THREE.InstancedMesh(geo, std({ ...mo }), spots.length);
          im.userData.ownMat = true; im.castShadow = im.receiveShadow = true;
          const base = new THREE.Color(sp.color || '#7a756c');
          spots.forEach((s, i) => {
            q.setFromEuler(e.set(0, s.rot, 0));
            m4.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.h * (1 + rnd() * 0.6), s.h * (0.8 + rnd() * 0.5), s.h * (1 + rnd() * 0.6)));
            im.setMatrixAt(i, m4);
            im.setColorAt(i, base.clone().multiplyScalar(0.75 + rnd() * 0.45));
          });
          this.group.add(im);
        } else if (sp.shape === 'blade' && !sp.image) {
          // algas cinta: matas de hojas largas como césped
          const bl = new THREE.PlaneGeometry(1, 1, 1, 10).translate(0, 0.5, 0);
          const bp = bl.getAttribute('position');
          for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); bp.setX(i, bp.getX(i) * (1 - y * 0.75)); }
          bl.computeVertexNormals();
          const per = 5;
          const im = new THREE.InstancedMesh(bl, sway(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'blade', this.uTime, this.uTouch), spots.length * per);
          im.userData.ownMat = true; im.frustumCulled = false;
          const base = new THREE.Color(sp.color || '#3f8f3a');
          let n = 0;
          spots.forEach((s) => {
            for (let b = 0; b < per; b++) {
              q.setFromEuler(e.set((rnd() - 0.5) * 0.25, rnd() * Math.PI, (rnd() - 0.5) * 0.25));
              const hh = s.h * (0.55 + rnd() * 0.6), wdt = (0.07 + rnd() * 0.07) * Math.sqrt(sp.size || 1);
              m4.compose(new THREE.Vector3(s.x + (rnd() - 0.5) * 0.35, s.y, s.z + (rnd() - 0.5) * 0.35), q, new THREE.Vector3(wdt, hh, wdt));
              im.setMatrixAt(n, m4);
              im.setColorAt(n, base.clone().offsetHSL((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.12));
              n++;
            }
            s.im = null;
          });
          im.count = n;
          this.group.add(im);
          this.algaeSpots.push(...spots.map((s) => ({ ...s, blade: true })));
        } else {
          const tex = sp.image ? await loadAssetTexture(w, sp.image, { repeat: false }) : await imageTexture(DEFAULT_ALGAE_URLS[(sp.svg ?? 0) % DEFAULT_ALGAE_URLS.length], false);
          if (gen !== this.gen) return;
          if (!tex) continue;
          const a = tex.userData.aspect || 0.5;
          const g1 = new THREE.PlaneGeometry(a, 1).translate(0, 0.5, 0), g2 = g1.clone().rotateY(Math.PI / 2);
          const geo = mergeGeometries([g1, g2]);
          const mat = sway(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide }), 'algae', this.uTime, this.uTouch);
          const im = new THREE.InstancedMesh(geo, mat, spots.length);
          im.userData.ownMat = true; im.frustumCulled = false;
          spots.forEach((s, i) => {
            q.setFromEuler(e.set(0, s.rot, 0));
            m4.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.h, s.h, s.h));
            im.setMatrixAt(i, m4);
            s.im = im; s.i = i;
          });
          this.group.add(im);
          this.algaeSpots.push(...spots);
        }
        if (sp.kind === 'algae' && holderTest) this.algaeSpots.push(...spots.filter((s) => s.obj));
        continue;
      }
      // ---------- caracoles y crustáceos (andan por el fondo) ----------
      if (sp.kind === 'snail' || sp.kind === 'crab') {
        const n = Math.min(120, Math.round(deep.length * sp.amount * 0.6 * P));
        if (!n) continue;
        const len = (sp.kind === 'snail' ? 0.2 : 0.3) * sp.size;
        const list = [];
        for (let i = 0; i < n; i++) {
          const c = deep[Math.floor(rnd() * deep.length)];
          list.push({ sp, pos: new THREE.Vector3(c.x + (rnd() - 0.5) * ts, 0, c.z + (rnd() - 0.5) * ts), yaw: rnd() * 6.28, turn: 0, wait: rnd() * 3, alive: true, respawn: 0, len, idx: i, cells: deep });
        }
        if (this.modelClone(sp, len)) for (const c of list) { c.obj = this.modelClone(sp, len); this.group.add(c.obj); }
        else {
          const parts = shapeOf(sp.kind);
          c_parts: for (const [geo, fixed, mo] of parts) {
            const im = new THREE.InstancedMesh(geo, std({ color: fixed || '#ffffff', ...mo }), n);
            im.userData.ownMat = true; im.frustumCulled = false; im.castShadow = true;
            if (!fixed) { const col = new THREE.Color(sp.color || '#ffffff'); for (let i = 0; i < n; i++) im.setColorAt(i, col.clone().multiplyScalar(0.85 + rnd() * 0.3)); }
            this.group.add(im);
            for (const c of list) (c.ims ||= []).push(im);
            continue c_parts;
          }
        }
        this.crawlers.push(...list);
        continue;
      }
      // ---------- peces ----------
      if (sp.kind === 'fish') {
        if (!deepF.length) continue;
        const total = Math.min(160, Math.round(deepF.length * 0.22 * sp.amount * P));
        if (!total) continue;
        const size = 0.32 * (sp.size || 1);
        const colors = (sp.colors?.length ? sp.colors : ['#f2a03d']).map((c) => new THREE.Color(c));
        const byKey = new Map();
        for (const c of deepF) { if (!byKey.has(c.key)) byKey.set(c.key, []); byKey.get(c.key).push(c); }
        const schools = [];
        let left = total;
        while (left > 0) {
          const per = Math.max(1, sp.school ?? 5);
          const n = Math.min(left, Math.max(1, Math.round(per * (0.6 + rnd() * 0.8))));
          const c = deepF[Math.floor(rnd() * deepF.length)];
          const col = colors[Math.floor(rnd() * colors.length)];
          const sc = { sp, pos: new THREE.Vector3(c.x, (c.top + c.floor) / 2, c.z), vel: new THREE.Vector3(), target: null, pool: byKey.get(c.key), speed: (0.5 + rnd() * 0.6) * (sp.speed ?? 1) * (sp.size || 1) ** 0.4,
            hunger: 4 + rnd() * 10, state: 'wander', fish: [] };
          const spread = n > 1 ? 1.6 : 0;
          for (let i = 0; i < n; i++) sc.fish.push({ off: new THREE.Vector3((rnd() - 0.5) * spread, (rnd() - 0.5) * spread * 0.3, (rnd() - 0.5) * spread), pos: sc.pos.clone(), dir: new THREE.Vector3(1, 0, 0), col, s: size * (0.75 + rnd() * 0.5), jt: 2 + rnd() * 10 });
          schools.push(sc);
          left -= n;
        }
        const all = schools.flatMap((s) => s.fish);
        const meshes = [];
        if (this.modelClone(sp, 1)) {
          for (const f of all.slice(0, 60)) { f.obj = this.modelClone(sp, f.s * 1.6); this.group.add(f.obj); }
          for (const f of all.slice(60)) f.hidden = true;
        } else {
          let geos;
          if (sp.image) {
            const tex = await loadAssetTexture(w, sp.image, { repeat: false });
            if (gen !== this.gen) return;
            if (tex) geos = [[new THREE.PlaneGeometry(1, 1 / (tex.userData.aspect || 2)), sway(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide }), 'fish', this.uTime), false]];
          }
          if (!geos) {
            const body = new THREE.SphereGeometry(0.5, 14, 8).scale(1, 0.42, 0.2);
            const tail = new THREE.BufferGeometry();
            tail.setAttribute('position', new THREE.Float32BufferAttribute([-0.42, 0, 0, -0.78, 0.24, 0, -0.78, -0.24, 0, -0.42, 0, 0, -0.78, -0.24, 0, -0.78, 0.24, 0], 3));
            tail.computeVertexNormals();
            const fin = new THREE.BufferGeometry();
            fin.setAttribute('position', new THREE.Float32BufferAttribute([0.1, 0.18, 0, -0.2, 0.32, 0, -0.25, 0.15, 0, 0.1, 0.18, 0, -0.25, 0.15, 0, -0.2, 0.32, 0], 3));
            fin.computeVertexNormals();
            const mat = () => sway(new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide }), 'fish', this.uTime);
            geos = [[body, mat(), true], [tail, mat(), true], [fin, mat(), true]];
          }
          for (const [geo, mat, colored] of geos) {
            const im = new THREE.InstancedMesh(geo, mat, all.length);
            im.userData.ownMat = true; im.frustumCulled = false;
            if (colored) all.forEach((f, i) => im.setColorAt(i, f.col));
            this.group.add(im);
            meshes.push(im);
          }
        }
        let fi = 0;
        for (const s of schools) { s.meshes = meshes; for (const f of s.fish) f.i = fi++; }
        this.schools.push(...schools);
      }
    }
    this.update(0.016);
  }

  // un alga mordida encoge un poco y luego vuelve a crecer
  _setAlgae(s) {
    if (s.blade) return;   // las cintas se mordisquean sin encoger
    const k = 1 - s.eaten * 0.45;
    if (s.obj) { s.obj.scale.setScalar(k); return; }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s.rot, 0));
    m4.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.h, s.h * k, s.h));
    s.im.setMatrixAt(s.i, m4);
    s.im.instanceMatrix.needsUpdate = true;
  }

  update(dt, camPos = null) {
    this.uTime.value += dt;
    // lo que está más lejos que la distancia de vida marina no se mueve (no se ve)
    const farD = DETAIL_UNIFORMS.marineDist.value + 12;
    const far = (p) => camPos && Math.hypot(p.x - camPos.x, p.z - camPos.z) > farD;
    // lo que toca las algas
    const tv = this.uTouch.value;
    for (let i = 0; i < TOUCH_N; i++) { const t = this.touch[i]; if (t) tv[i].set(t.x, t.y, t.z, t.r ?? 0.7); else tv[i].set(0, 0, 0, 0); }
    const T = this.layer.terrain, W = this.layer;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc3 = new THREE.Vector3();
    const look = new THREE.Matrix4();
    // las algas mordidas vuelven a crecer
    if (this._eatenAny !== false) {
      let any = false;
      for (const s of this.algaeSpots) if (s.eaten > 0) { any = true; s.eaten = Math.max(0, s.eaten - dt / 25); this._setAlgae(s); }
      this._eatenAny = any || this.schools.some((sc) => sc.state === 'eat');
    } else if (this.schools.some((sc) => sc.state === 'eat')) this._eatenAny = true;
    // ---------- bichos del fondo ----------
    const crawlMeshes = new Set();
    for (const c of this.crawlers) {
      if (c.alive && far(c.pos)) continue;
      if (!c.alive) {
        c.respawn -= dt;
        if (c.respawn <= 0) { const cell = c.cells[Math.floor(Math.random() * c.cells.length)]; c.pos.set(cell.x, 0, cell.z); c.alive = true; }
      } else if (dt > 0) {
        c.wait -= dt;
        if (c.wait <= 0) {
          const crab = c.sp.kind === 'crab';
          const sp = (crab ? 0.35 : 0.05) * c.sp.size;
          // el cangrejo anda de lado
          const ang = c.yaw + (crab ? Math.PI / 2 : 0);
          const nx = c.pos.x + Math.cos(ang) * sp * dt, nz = c.pos.z - Math.sin(ang) * sp * dt;
          const sf = W.surfaceAt(nx, nz), fl = T.heightAt(nx, nz);
          if (sf !== null && sf - fl > 0.25) { c.pos.x = nx; c.pos.z = nz; } else c.yaw += Math.PI * (0.5 + Math.random());
          c.yaw += (Math.random() - 0.5) * dt * (crab ? 2 : 0.6);
          if (Math.random() < dt * (crab ? 0.3 : 0.05)) c.wait = 0.5 + Math.random() * (crab ? 2 : 6);
        }
      }
      c.pos.y = T.heightAt(c.pos.x, c.pos.z) - 0.01;
      q.setFromEuler(new THREE.Euler(0, c.yaw, 0));
      if (c.obj) { c.obj.visible = c.alive; c.obj.position.copy(c.pos); c.obj.quaternion.copy(q); c.obj.userData.mixer?.update(dt); }
      else if (c.ims) {
        const bob = c.sp.kind === 'crab' && c.wait <= 0 ? Math.abs(Math.sin(this.uTime.value * 14 + c.idx)) * 0.01 : 0;
        m.compose(new THREE.Vector3(c.pos.x, c.pos.y + bob, c.pos.z), q, sc3.setScalar(c.alive ? c.len : 0));
        for (const im of c.ims) { im.setMatrixAt(c.idx, m); crawlMeshes.add(im); }
      }
    }
    for (const im of crawlMeshes) im.instanceMatrix.needsUpdate = true;
    // ---------- peces ----------
    const fishMeshes = new Set();
    for (const s of this.schools) {
      if (far(s.pos) && !s.fish.some((f) => f.jump)) continue;
      const diet = s.sp.diet || 'none';
      s.hunger -= dt;
      // hambre: busca comida según su especie
      if (s.state === 'wander' && s.hunger <= 0 && diet !== 'none') {
        let best = null, bd = 14;
        if (diet === 'algae') { for (const a of this.algaeSpots) { if (a.eaten > 0.6) continue; const d = Math.hypot(a.x - s.pos.x, a.z - s.pos.z); if (d < bd) { bd = d; best = a; } } }
        else for (const c of this.crawlers) { if (!c.alive) continue; const d = Math.hypot(c.pos.x - s.pos.x, c.pos.z - s.pos.z); if (d < bd) { bd = d; best = c; } }
        if (best) { s.state = 'seek'; s.food = best; s.eatT = 0; } else s.hunger = 4 + Math.random() * 6;
      }
      let speed = s.speed;
      if (s.state === 'seek' || s.state === 'eat') {
        const f = s.food;
        if (diet === 'algae') s.target = new THREE.Vector3(f.x, f.y + f.h * (1 - f.eaten * 0.45) * 0.6, f.z);
        else { if (!f.alive) { s.state = 'wander'; s.hunger = 8; s.target = null; } else s.target = f.pos.clone().setY(f.pos.y + 0.15); }
        if (s.target) {
          const d = s.pos.distanceTo(s.target);
          if (s.state === 'seek') { speed *= 1.4; if (d < 0.45) s.state = 'eat'; }
          if (s.state === 'eat') {
            speed *= 0.25;
            s.eatT += dt;
            if (diet === 'algae') { f.eaten = Math.min(1, f.eaten + dt * 0.12); this._setAlgae(f); }
            else if (s.eatT > 0.4) { f.alive = false; f.respawn = 30; W.splashes?.bubbles?.(f.pos.x, f.pos.y + 0.2, f.pos.z, 6, 0.2); }
            if (s.eatT > (diet === 'algae' ? 3.5 : 0.8)) { s.state = 'wander'; s.target = null; s.hunger = diet === 'algae' ? 10 + Math.random() * 15 : 30 + Math.random() * 30; }
          }
        }
      }
      // nuevo destino al pasear (en los ríos, los que saltan nadan río arriba)
      if (!s.target || (s.state === 'wander' && s.pos.distanceTo(s.target) < 1)) {
        const fl0 = W.flowAt(s.pos.x, s.pos.z), fl0l = Math.hypot(fl0[0], fl0[1]);
        let up = null;
        if (s.sp.jump && fl0l > 0.05 && Math.random() < 0.8) {
          const tx = s.pos.x - fl0[0] / fl0l * 3, tz = s.pos.z - fl0[1] / fl0l * 3, sf = W.surfaceAt(tx, tz), fl = T.heightAt(tx, tz);
          if (sf !== null && sf - fl > 0.5) up = new THREE.Vector3(tx, fl + (sf - fl) * 0.5, tz);
        }
        if (up) s.target = up;
        else {
          const c = s.pool[Math.floor(Math.random() * s.pool.length)];
          s.target = new THREE.Vector3(c.x + (Math.random() - 0.5) * 2, c.floor + (c.top - c.floor) * (0.25 + Math.random() * 0.5), c.z + (Math.random() - 0.5) * 2);
        }
      }
      const want = s.target.clone().sub(s.pos);
      for (const a of this.avoid) {
        const d = s.pos.distanceTo(a);
        if (d < 3.5) { want.add(s.pos.clone().sub(a).setY(0).normalize().multiplyScalar(6 / Math.max(0.5, d))); speed *= 2.6; if (s.state !== 'wander') { s.state = 'wander'; s.target = null; s.hunger = 5; } }
      }
      const fl = W.flowAt(s.pos.x, s.pos.z);
      if (want.lengthSq() > 1e-6) want.setLength(speed);
      s.vel.lerp(want, Math.min(1, dt * 1.5));
      const nx = s.pos.x + (s.vel.x + fl[0] * 0.3) * dt, nz = s.pos.z + (s.vel.z + fl[1] * 0.3) * dt;
      const surf = W.surfaceAt(nx, nz), floor = T.heightAt(nx, nz);
      if (surf !== null && surf - floor > 0.5) { s.pos.x = nx; s.pos.z = nz; } else if (s.state === 'wander') { s.target = null; s.vel.multiplyScalar(-0.5); }
      s.pos.y += s.vel.y * dt;
      const sf = W.surfaceAt(s.pos.x, s.pos.z) ?? s.pos.y, fl2 = T.heightAt(s.pos.x, s.pos.z);
      s.pos.y = Math.min(sf - 0.2, Math.max(fl2 + 0.12, s.pos.y));
      const eating = s.state === 'eat';
      for (const f of s.fish) {
        // salto (salmones): fuera del agua, río arriba, y vuelta al agua con salpicadura
        if (f.jump) {
          const v = f.jump;
          v.y -= 9.8 * dt;
          f.pos.addScaledVector(v, dt);
          f.dir.copy(v).normalize();
          const sfj = W.surfaceAt(f.pos.x, f.pos.z);
          if (v.y < 0 && (sfj === null || f.pos.y < sfj - 0.05)) {
            if (sfj !== null) W.splash(f.pos.x, f.pos.z, { size: f.s * 0.5, mass: 3, speed: Math.abs(v.y) });
            else f.pos.copy(s.pos);   // cayó fuera: vuelve a su banco
            f.jump = null; f.jt = 4 + Math.random() * 10;
            s.pos.x = f.pos.x - f.off.x; s.pos.z = f.pos.z - f.off.z;
          }
        } else if (s.sp.jump && dt > 0) {
          f.jt -= dt;
          if (f.jt <= 0) {
            f.jt = 3 + Math.random() * 8;
            const flj = W.flowAt(f.pos.x, f.pos.z), fll = Math.hypot(flj[0], flj[1]), sfj = W.surfaceAt(f.pos.x, f.pos.z);
            if (fll > 0.05 && sfj !== null && sfj - f.pos.y < 1.5) {
              const hs = 1.6 + Math.random() * 1.2;
              f.jump = new THREE.Vector3(-flj[0] / fll * hs, 3.4 + Math.random() * 1.4, -flj[1] / fll * hs);
              f.pos.y = sfj - 0.05;
              W.splash(f.pos.x, f.pos.z, { size: f.s * 0.4, mass: 2, speed: 2 });
            }
          }
        }
        if (f.jump) {
          const side0 = new THREE.Vector3().crossVectors(up, f.dir);
          if (side0.lengthSq() < 1e-6) side0.set(0, 0, 1);
          side0.normalize();
          const upv0 = new THREE.Vector3().crossVectors(f.dir, side0).normalize();
          look.makeBasis(f.dir, upv0, side0.negate());
          q.setFromRotationMatrix(look);
          if (f.obj) { f.obj.position.copy(f.pos); f.obj.quaternion.copy(q); f.obj.userData.mixer?.update(dt); }
          else if (s.meshes?.length) { m.compose(f.pos, q, sc3.setScalar(f.hidden ? 0 : f.s)); for (const im of s.meshes) { im.setMatrixAt(f.i, m); fishMeshes.add(im); } }
          continue;
        }
        // al comer se juntan alrededor de la comida y dan mordiscos
        const tgt = s.pos.clone().add(eating ? f.off.clone().multiplyScalar(0.35).add(new THREE.Vector3(0, Math.sin(this.uTime.value * 9 + f.i) * 0.05, 0)) : f.off);
        const sf2 = W.surfaceAt(tgt.x, tgt.z);
        if (sf2 !== null) tgt.y = Math.min(sf2 - 0.15, Math.max(T.heightAt(tgt.x, tgt.z) + 0.12, tgt.y)); else tgt.copy(s.pos);
        const old = f.pos.clone();
        f.pos.lerp(tgt, Math.min(1, dt * 2.2));
        const mv = eating ? (s.food?.pos || new THREE.Vector3(s.food.x, s.food.y + s.food.h * 0.5, s.food.z)).clone().sub(f.pos) : f.pos.clone().sub(old);
        if (mv.lengthSq() > 1e-7) f.dir.lerp(mv.normalize(), Math.min(1, dt * 5)).normalize();
        const side = new THREE.Vector3().crossVectors(up, f.dir);
        if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
        side.normalize();
        const upv = new THREE.Vector3().crossVectors(f.dir, side).normalize();
        look.makeBasis(f.dir, upv, side.negate());
        q.setFromRotationMatrix(look);
        if (f.obj) { f.obj.position.copy(f.pos); f.obj.quaternion.copy(q); f.obj.userData.mixer?.update(dt); }
        else if (s.meshes?.length) {
          m.compose(f.pos, q, sc3.setScalar(f.hidden ? 0 : f.s));
          for (const im of s.meshes) { im.setMatrixAt(f.i, m); fishMeshes.add(im); }
        }
      }
    }
    for (const im of fishMeshes) im.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.clear(); }
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
