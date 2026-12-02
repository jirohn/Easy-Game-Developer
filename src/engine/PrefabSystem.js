// Modelos reutilizables hechos de piezas («parts»).
// Un modelo se define UNA vez en project.prefabs y se puede colocar/clonar tantas
// veces como se quiera: todas las copias comparten la misma definición, así que
// editar el modelo actualiza todas las instancias a la vez.
//
// Cada pieza puede tener forma, tamaño, posición, rotación, color, acabado
// (metal, brillo, emisión, transparencia, rugosidad) y una textura: un preset
// generado por el motor, una URL (http/data) o el id de una imagen del proyecto.
import * as THREE from 'three';
import { uid, DEG, clamp } from './utils.js';

export const PREFAB_SHAPES = {
  box: 'Caja',
  sphere: 'Esfera',
  cylinder: 'Cilindro',
  cone: 'Cono',
  capsule: 'Cápsula',
  torus: 'Toro',
  plane: 'Plano',
  ring: 'Anillo',
  ramp: 'Rampa',
  pyramid: 'Pirámide',
};

export const TEXTURE_PRESETS = {
  wood: 'Madera',
  plank: 'Tablones',
  brick: 'Ladrillo',
  stone: 'Piedra',
  marble: 'Mármol',
  metal: 'Metal',
  concrete: 'Hormigón',
  grass: 'Césped',
  dirt: 'Tierra',
  sand: 'Arena',
  tiles: 'Baldosas',
  fabric: 'Tela',
  checker: 'Damero',
  stripe: 'Rayas',
  noise: 'Ruido',
  lava: 'Lava',
  roof: 'Tejas',
  asphalt: 'Asfalto',
  gold: 'Oro',
  ice: 'Hielo',
  rust: 'Óxido',
};

// ---------- utilidades numéricas ----------
const V3 = (v, d) => [0, 1, 2].map((i) => (Number.isFinite(+v?.[i]) ? +v[i] : d[i]));
const clamp01 = (v, d = 0) => (Number.isFinite(+v) ? clamp(+v, 0, 1) : d);

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------- esquema ----------
export function normalizePart(p = {}) {
  const shape = PREFAB_SHAPES[p.shape] ? p.shape : 'box';
  const out = {
    ...p,
    shape,
    size: V3(p.size, [1, 1, 1]).map((v) => clamp(Math.abs(v) || 0.01, 0.01, 400)),
    pos: V3(p.pos, [0, 0, 0]),
    rot: V3(p.rot, [0, 0, 0]),
    color: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(p.color || '') ? p.color : '#cccccc',
    opacity: clamp01(p.opacity, 1),
    roughness: clamp01(p.roughness, p.metal ? 0.35 : 0.7),
    metalness: clamp01(p.metalness, p.metal ? 0.8 : 0.05),
    metal: !!p.metal,
    glow: !!p.glow,
    emissive: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(p.emissive || '') ? p.emissive : '',
    emissiveIntensity: Number.isFinite(+p.emissiveIntensity) ? clamp(+p.emissiveIntensity, 0, 8) : (p.glow ? 0.9 : 0),
    texture: typeof p.texture === 'string' ? p.texture : '',
    repeat: Number.isFinite(+p.repeat) ? clamp(+p.repeat, 1, 64) : 1,
    castShadow: p.castShadow !== false,
    receiveShadow: p.receiveShadow !== false,
    mesh: p.mesh !== false,
    light: p.light && typeof p.light === 'object' ? normalizeLight(p.light) : null,
    name: p.name ? String(p.name).slice(0, 40) : '',
  };
  return out;
}

function normalizeLight(l = {}) {
  return {
    kind: l.kind === 'spot' ? 'spot' : 'point',
    color: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(l.color || '') ? l.color : '#ffd9a0',
    intensity: Number.isFinite(+l.intensity) ? clamp(+l.intensity, 0, 500) : 30,
    distance: Number.isFinite(+l.distance) ? clamp(+l.distance, 0.1, 100) : 14,
    decay: Number.isFinite(+l.decay) ? clamp(+l.decay, 0, 4) : 2,
    angle: Number.isFinite(+l.angle) ? clamp(+l.angle, 1, 179) : 45,
    penumbra: clamp01(l.penumbra, 0.5),
    dir: V3(l.dir, [0, -1, 0]),
    shadow: !!l.shadow,
  };
}

export function normalizePrefab(p = {}) {
  return {
    ...p,
    id: p.id || uid('pfx'),
    name: String(p.name || 'Modelo').slice(0, 60),
    description: String(p.description || '').slice(0, 300),
    tags: Array.isArray(p.tags) ? p.tags.slice(0, 12).map((t) => String(t).slice(0, 24)) : [],
    parts: (Array.isArray(p.parts) ? p.parts : []).slice(0, 160).map(normalizePart),
  };
}

export function createPrefab(o = {}) {
  return normalizePrefab({ ...o, parts: o.parts || [] });
}

export function findPrefab(project, ref) {
  if (!ref) return null;
  const list = project?.prefabs || [];
  const r = String(ref).toLowerCase();
  return list.find((p) => p.id === ref || String(p.name).toLowerCase() === r)
    || list.find((p) => String(p.name).toLowerCase().includes(r) && r.length > 2)
    || null;
}

export function prefabInstances(project, prefabId) {
  return (project?.entities || []).filter((e) => e.type === 'composite' && e.prefabId === prefabId);
}

// Tamaño aproximado del modelo (sin tener en cuenta rotaciones de piezas)
export function prefabSize(parts = []) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const q = normalizePart(p);
    for (let i = 0; i < 3; i++) {
      const half = q.shape === 'plane' && i === 2 ? 0 : q.size[i] / 2;
      min[i] = Math.min(min[i], q.pos[i] - half);
      max[i] = Math.max(max[i], q.pos[i] + half);
    }
  }
  if (!parts.length) return [0, 0, 0];
  return [0, 1, 2].map((i) => Math.max(0.01, max[i] - min[i]));
}

// ---------- geometrías unidad (se comparten entre todas las copias) ----------
const GEO = new Map();
function makeGeometry(shape) {
  switch (shape) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 24, 16);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 24);
    case 'capsule': return new THREE.CapsuleGeometry(0.35, 0.5, 8, 16);
    case 'torus': return new THREE.TorusGeometry(0.4, 0.14, 14, 32);
    case 'plane': return new THREE.PlaneGeometry(1, 1);
    case 'ring': return new THREE.RingGeometry(0.3, 0.5, 32);
    case 'pyramid': return new THREE.ConeGeometry(0.5, 1, 4);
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
function geometryFor(shape) {
  if (!GEO.has(shape)) GEO.set(shape, makeGeometry(shape));
  return GEO.get(shape);
}

// ---------- texturas ----------
const TEX_CACHE = new Map();
const IMG_CACHE = new Map();

function canvasTexture(draw, size = 128) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function presetTexture(name) {
  const R = rng(hashSeed(name));
  return canvasTexture((c, n) => {
    const px = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    if (name === 'wood') {
      px(0, 0, n, n, '#8a5a2b');
      for (let i = 0; i < 26; i++) {
        const x = R() * n, w = 1 + R() * 2;
        c.strokeStyle = R() > 0.5 ? 'rgba(60,30,10,0.35)' : 'rgba(200,150,90,0.25)';
        c.lineWidth = w;
        c.beginPath();
        for (let y = 0; y <= n; y += 8) { c.lineTo(x + Math.sin(y * 0.06 + i) * 4, y); }
        c.stroke();
      }
    } else if (name === 'plank') {
      px(0, 0, n, n, '#7a4f2a');
      const h = n / 5;
      for (let i = 0; i < 5; i++) {
        px(0, i * h, n, h - 2, i % 2 ? '#96622f' : '#82542a');
        px(0, (i + 1) * h - 2, n, 2, 'rgba(40,20,8,0.8)');
        for (let k = 0; k < 10; k++) px(R() * n, i * h + R() * h, 2 + R() * 18, 1, 'rgba(60,30,10,0.25)');
      }
    } else if (name === 'brick') {
      px(0, 0, n, n, '#9c5a45');
      const bh = n / 6, bw = n / 3;
      for (let row = 0; row < 6; row++) {
        const off = row % 2 ? bw / 2 : 0;
        for (let col = -1; col < 4; col++) {
          const x = col * bw + off, y = row * bh;
          px(x + 2, y + 2, bw - 4, bh - 4, R() > 0.5 ? '#b5674c' : '#a85f46');
        }
      }
      c.strokeStyle = 'rgba(230,220,200,0.55)'; c.lineWidth = 3;
      for (let row = 0; row <= 6; row++) { c.beginPath(); c.moveTo(0, row * bh); c.lineTo(n, row * bh); c.stroke(); }
    } else if (name === 'stone') {
      px(0, 0, n, n, '#7d7f84');
      for (let i = 0; i < 40; i++) {
        const x = R() * n, y = R() * n, w = 14 + R() * 34, h = 12 + R() * 28;
        px(x, y, w, h, `rgba(${100 + R() * 80 | 0},${100 + R() * 80 | 0},${105 + R() * 80 | 0},0.5)`);
      }
    } else if (name === 'marble') {
      px(0, 0, n, n, '#ece9e2');
      for (let i = 0; i < 12; i++) {
        c.strokeStyle = `rgba(${120 + R() * 70 | 0},${120 + R() * 70 | 0},${130 + R() * 60 | 0},0.45)`;
        c.lineWidth = 1 + R() * 2;
        c.beginPath();
        const y = R() * n;
        for (let x = -10; x <= n + 10; x += 10) c.lineTo(x, y + Math.sin(x * 0.05 + i) * (8 + R() * 16));
        c.stroke();
      }
    } else if (name === 'metal') {
      px(0, 0, n, n, '#9aa1a8');
      for (let i = 0; i < n; i += 2) px(0, i, n, 1, `rgba(255,255,255,${0.04 + R() * 0.06})`);
      for (let i = 0; i < 30; i++) px(R() * n, R() * n, 1 + R() * 3, 6 + R() * 30, 'rgba(60,70,80,0.18)');
    } else if (name === 'concrete') {
      px(0, 0, n, n, '#9a9a96');
      for (let i = 0; i < 700; i++) px(R() * n, R() * n, 1 + R() * 3, 1 + R() * 3, `rgba(${60 + R() * 100 | 0},${60 + R() * 100 | 0},${60 + R() * 100 | 0},0.25)`);
    } else if (name === 'grass') {
      px(0, 0, n, n, '#4f8a3c');
      for (let i = 0; i < 1800; i++) {
        px(R() * n, R() * n, 1, 2 + R() * 4, `rgba(${30 + R() * 90 | 0},${90 + R() * 90 | 0},${30 + R() * 60 | 0},0.6)`);
      }
    } else if (name === 'dirt') {
      px(0, 0, n, n, '#7a5534');
      for (let i = 0; i < 900; i++) px(R() * n, R() * n, 1 + R() * 4, 1 + R() * 4, `rgba(${80 + R() * 70 | 0},${50 + R() * 50 | 0},${25 + R() * 35 | 0},0.5)`);
    } else if (name === 'sand') {
      px(0, 0, n, n, '#d9c68a');
      for (let i = 0; i < 1200; i++) px(R() * n, R() * n, 1, 1, `rgba(${180 + R() * 60 | 0},${160 + R() * 60 | 0},${110 + R() * 60 | 0},0.7)`);
    } else if (name === 'tiles') {
      px(0, 0, n, n, '#cfd4d8');
      const s = n / 4;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        px(x * s + 2, y * s + 2, s - 4, s - 4, (x + y) % 2 ? '#dfe4e8' : '#c3c9ce');
      }
    } else if (name === 'fabric') {
      px(0, 0, n, n, '#8b5a6b');
      for (let i = 0; i < n; i += 4) { px(0, i, n, 1, 'rgba(255,255,255,0.11)'); px(i, 0, 1, n, 'rgba(0,0,0,0.11)'); }
    } else if (name === 'checker') {
      const s = n / 8;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px(x * s, y * s, s, s, (x + y) % 2 ? '#e8e8e8' : '#333333');
    } else if (name === 'stripe') {
      for (let x = 0; x < n; x += 16) px(x, 0, 8, n, '#e8b33a');
      px(0, 0, n, n, '#2f2f2f');
    } else if (name === 'noise') {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const v = R() * 255 | 0; px(x, y, 1, 1, `rgb(${v},${v},${v})`);
      }
    } else if (name === 'lava') {
      px(0, 0, n, n, '#3a1410');
      for (let i = 0; i < 40; i++) {
        c.strokeStyle = `rgba(${220 + R() * 35 | 0},${60 + R() * 90 | 0},10,${0.5 + R() * 0.4})`;
        c.lineWidth = 1 + R() * 3;
        c.beginPath();
        let x = R() * n, y = R() * n;
        c.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 30; y += (R() - 0.5) * 30; c.lineTo(x, y); }
        c.stroke();
      }
    } else if (name === 'roof') {
      px(0, 0, n, n, '#8a4a38');
      const rh = n / 7;
      for (let i = 0; i < 7; i++) {
        px(0, i * rh, n, rh - 1, i % 2 ? '#a55c45' : '#934d3b');
        for (let x = 0; x < n; x += n / 7) px(x, i * rh, 1, rh, 'rgba(50,20,10,0.35)');
      }
    } else if (name === 'asphalt') {
      px(0, 0, n, n, '#3b3b3d');
      for (let i = 0; i < 1500; i++) px(R() * n, R() * n, 1 + R() * 2, 1 + R() * 2, `rgba(${80 + R() * 70 | 0},${80 + R() * 70 | 0},${80 + R() * 70 | 0},0.5)`);
    } else if (name === 'gold') {
      px(0, 0, n, n, '#d4a824');
      for (let i = 0; i < 60; i++) px(R() * n, R() * n, 2 + R() * 20, 1 + R() * 2, 'rgba(255,235,150,0.4)');
    } else if (name === 'ice') {
      px(0, 0, n, n, '#bfe6f2');
      for (let i = 0; i < 18; i++) {
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1 + R() * 2;
        c.beginPath(); let x = R() * n, y = R() * n; c.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 40; y += (R() - 0.5) * 40; c.lineTo(x, y); }
        c.stroke();
      }
    } else if (name === 'rust') {
      px(0, 0, n, n, '#9a5a32');
      for (let i = 0; i < 400; i++) px(R() * n, R() * n, 2 + R() * 8, 2 + R() * 8, `rgba(${120 + R() * 80 | 0},${50 + R() * 50 | 0},${15 + R() * 25 | 0},0.45)`);
      for (let i = 0; i < 40; i++) px(R() * n, R() * n, 1, 2 + R() * 8, 'rgba(60,30,15,0.5)');
    } else {
      px(0, 0, n, n, '#cccccc');
      for (let i = 0; i < 300; i++) px(R() * n, R() * n, 1, 1, 'rgba(255,255,255,0.2)');
    }
  });
}

// repeat: un número (igual a lo ancho y a lo alto) o [ancho, alto]
function applyRepeat(tex, repeat) {
  if (!tex) return tex;
  const [rx, ry] = Array.isArray(repeat) ? [+repeat[0] || 1, +repeat[1] || 1] : [+repeat || 1, +repeat || 1];
  if (Math.abs(rx - 1) > 0.001 || Math.abs(ry - 1) > 0.001) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(rx, ry); }
  return tex;
}

// Devuelve una textura para una referencia: preset, URL (http/data/blob) o id de imagen del proyecto.
export function textureFromRef(ref, getBuffer, repeat = 1) {
  if (!ref) return null;
  const key = String(ref) + '|' + (Array.isArray(repeat) ? repeat.join('x') : (repeat || 1));
  if (TEX_CACHE.has(key)) return TEX_CACHE.get(key);
  let tex = null;
  if (TEXTURE_PRESETS[ref]) {
    tex = applyRepeat(presetTexture(ref), repeat);
  } else if (/^(https?:|data:|blob:)/i.test(ref)) {
    if (typeof document !== 'undefined') {
      tex = applyRepeat(new THREE.TextureLoader().load(ref), repeat);
      tex.colorSpace = THREE.SRGBColorSpace;
    }
  } else if (getBuffer) {
    tex = new THREE.Texture();
    tex.colorSpace = THREE.SRGBColorSpace;
    applyRepeat(tex, repeat);
    if (!IMG_CACHE.has(ref)) {
      IMG_CACHE.set(ref, Promise.resolve()
        .then(() => getBuffer(ref))
        .then((buf) => new Promise((res, rej) => {
          if (!buf) return rej(new Error('textura no disponible'));
          const url = URL.createObjectURL(new Blob([buf]));
          const img = new Image();
          img.onload = () => { URL.revokeObjectURL(url); res(img); };
          img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('imagen no válida')); };
          img.src = url;
        }))
        .catch(() => null));
    }
    IMG_CACHE.get(ref).then((img) => { if (img) { tex.image = img; tex.needsUpdate = true; } });
  }
  TEX_CACHE.set(key, tex);
  return tex;
}

// ---------- materiales ----------
const MAT_CACHE = new Map();
function materialFor(part, getBuffer) {
  const key = JSON.stringify([part.color, part.texture, part.repeat, part.metal, part.glow, part.emissive, part.emissiveIntensity, part.opacity, part.roughness, part.metalness, part.shape]);
  if (MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  const map = textureFromRef(part.texture, getBuffer, part.repeat);
  const emissive = part.emissive || (part.glow ? part.color : '#000000');
  const mat = new THREE.MeshStandardMaterial({
    color: part.color,
    map,
    metalness: part.metalness,
    roughness: part.roughness,
    emissive,
    emissiveIntensity: part.glow ? (part.emissiveIntensity || 0.9) : (part.emissiveIntensity || 0),
    transparent: part.opacity < 0.999,
    opacity: part.opacity,
    side: part.shape === 'plane' || part.shape === 'ring' ? THREE.DoubleSide : THREE.FrontSide,
    depthWrite: part.opacity > 0.95,
  });
  MAT_CACHE.set(key, mat);
  return mat;
}

export function buildPartMesh(part, opts = {}) {
  const p = normalizePart(part);
  const mesh = new THREE.Mesh(geometryFor(p.shape), materialFor(p, opts.getBuffer));
  mesh.scale.fromArray(p.size);
  mesh.position.fromArray(p.pos);
  mesh.rotation.set(p.rot[0] * DEG, p.rot[1] * DEG, p.rot[2] * DEG);
  mesh.castShadow = p.castShadow;
  mesh.receiveShadow = p.receiveShadow;
  if (p.name) mesh.name = p.name;
  return mesh;
}

// Construye el objeto 3D del modelo. Cada llamada crea un grupo nuevo (una copia).
export function buildPrefab(prefab, opts = {}) {
  const g = new THREE.Group();
  g.name = prefab?.name || 'Modelo';
  const lights = [];
  for (const raw of prefab?.parts || []) {
    const part = normalizePart(raw);
    if (part.mesh) g.add(buildPartMesh(part, opts));
    if (part.light) {
      const L = part.light;
      const light = L.kind === 'spot'
        ? new THREE.SpotLight(L.color, L.intensity, L.distance, L.angle * DEG, L.penumbra, L.decay)
        : new THREE.PointLight(L.color, L.intensity, L.distance, L.decay);
      light.position.fromArray(part.pos);
      light.userData.prefabLight = true;
      if (L.shadow) { light.castShadow = true; light.shadow.mapSize.set(512, 512); }
      if (L.kind === 'spot') {
        light.target.position.set(part.pos[0] + L.dir[0], part.pos[1] + L.dir[1], part.pos[2] + L.dir[2]);
        g.add(light.target);
      }
      g.add(light);
      lights.push(light);
    }
  }
  if (lights.length) g.userData.lights = lights;
  g.userData.prefabId = prefab?.id || '';
  g.userData.prefabName = prefab?.name || '';
  return g;
}
