// Pintura por entidad: spray, musgo/enredadera y texturas propias con
// propiedades de material. Cada trazo se guarda en la entidad y se proyecta
// como un decal sobre sus mallas, así que funciona igual en editor y en juego.
import * as THREE from 'three';
import { PaintDecalGeometry } from './PaintDecal.js';
import { uid } from './utils.js';

// Pinceles built-in de la carpeta src/assets/pencils.
// Convención: "nombre.png" es el pincel, "nombreNM.png" es su normal map (opcional).
const PENCIL_DEFS = [
  { id: 'musgo', name: 'Musgo (pincel)', src: 'assets/pencils/musgo.png', normalSrc: 'assets/pencils/musgoNM.png' },
];

export const PENCIL_BRUSHES = Object.fromEntries(PENCIL_DEFS.map((p) => [p.id, { name: p.name, src: p.src, normalSrc: p.normalSrc || '' }]));

export const PAINT_BRUSHES = {
  spray: { name: 'Spray' },
  moss: { name: 'Musgo / enredadera' },
  texture: { name: 'Textura propia' },
  ...PENCIL_BRUSHES,
  erase: { name: 'Borrar pintura' },
};

export function isPencilBrush(id) { return !!PENCIL_BRUSHES[id]; }

export const PAINT_BLENDS = {
  normal: 'Normal',
  add: 'Suma (brillo / emisión)',
  multiply: 'Multiplicar (oscurecer)',
};

export function newPaintLayer(o = {}) {
  return {
    id: uid('paint'),
    name: 'Capa 1',
    shader: 'standard', // 'standard' | 'toon' | 'diffuse' (fase 2)
    brush: 'spray',
    asset: '',
    normalMap: '',
    color: '#ffffff',
    opacity: 0.85,
    size: 0.9,
    roughness: 0.85,
    metalness: 0,
    emissive: '#000000',
    emissiveIntensity: 0,
    repeat: 1,
    blend: 'normal',
    strokes: [],
    ...o,
  };
}

// Proyecta un trazo sobre una shape concreta. pos/dir están en coordenadas
// locales de la entidad (la entidad se construye sin transformación).
export function newStroke(shape, pos, dir, size, rot = 0) {
  return { id: uid('str'), shape: shape || '', pos: [...pos], dir: [...dir], size: Math.max(0.08, size), rot, seed: Math.random() };
}

export function migratePaint(paint) {
  if (!paint || typeof paint !== 'object') return null;
  paint.layers = Array.isArray(paint.layers) ? paint.layers.map((l, i) => {
    const q = { ...(l || {}) };
    q.id ||= uid('paint');
    q.name ||= `Capa ${i + 1}`;
    q.shader ||= 'standard';
    q.brush = PAINT_BRUSHES[q.brush] ? q.brush : 'spray';
    q.asset ||= '';
    q.normalMap ||= '';
    q.color ||= '#ffffff';
    q.opacity = Number.isFinite(q.opacity) ? q.opacity : 0.85;
    q.size = Number.isFinite(q.size) ? q.size : 0.9;
    q.roughness = Number.isFinite(q.roughness) ? q.roughness : 0.85;
    q.metalness = Number.isFinite(q.metalness) ? q.metalness : 0;
    q.emissive ||= '#000000';
    q.emissiveIntensity = Number.isFinite(q.emissiveIntensity) ? q.emissiveIntensity : 0;
    q.repeat = Number.isFinite(q.repeat) ? q.repeat : 1;
    q.blend = PAINT_BLENDS[q.blend] ? q.blend : 'normal';
    q.strokes = Array.isArray(q.strokes) ? q.strokes.filter((s) => s && Array.isArray(s.pos) && s.pos.length === 3).map((s) => ({
      id: s.id || uid('str'),
      shape: s.shape || '',
      pos: [...s.pos],
      dir: Array.isArray(s.dir) && s.dir.length === 3 ? [...s.dir] : [0, 0, 1],
      size: Number.isFinite(s.size) ? s.size : 0.9,
      rot: Number.isFinite(s.rot) ? s.rot : 0,
      seed: Number.isFinite(s.seed) ? s.seed : Math.random(),
    })) : [];
    return q;
  }) : [];
  return paint;
}

export function paintStrokeCount(ent) {
  return (ent?.paint?.layers || []).reduce((n, l) => n + (l.strokes?.length || 0), 0);
}

// ---------- Texturas ----------
const texCache = new Map();
const imageCache = new Map();

function canvasTexture(key, draw, size = 128) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, tex);
  return tex;
}

function sprayTexture() {
  return canvasTexture('egd:paint:spray', (ctx, n) => {
    const h = n / 2;
    const g = ctx.createRadialGradient(h, h, 2, h, h, h - 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.82)');
    g.addColorStop(0.82, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, n, n);
    // grano de pintura en aerosol
    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * h * 0.95;
      ctx.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.5})`;
      ctx.fillRect(h + Math.cos(a) * r, h + Math.sin(a) * r, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  });
}

function mossTexture() {
  return canvasTexture('egd:paint:moss', (ctx, n) => {
    ctx.clearRect(0, 0, n, n);
    const greens = ['#2f6b32', '#3f8a3a', '#4d9c46', '#27572c', '#6aab4e', '#386f30'];
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * n, y = Math.random() * n;
      const d = Math.hypot(x - n / 2, y - n / 2) / (n / 2);
      if (d > 0.98) continue;
      ctx.fillStyle = greens[i % greens.length];
      ctx.globalAlpha = Math.max(0.25, 0.9 - d * 0.55) * (0.6 + Math.random() * 0.4);
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + Math.random() * 9, 2 + Math.random() * 5, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // tallos/enredadera
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#315f2c';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(Math.random() * n, n);
      ctx.bezierCurveTo(Math.random() * n, n * 0.7, Math.random() * n, n * 0.35, Math.random() * n, Math.random() * n * 0.2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }, 256);
}

function loadImage(id, getBuffer) {
  if (!id) return Promise.resolve(null);
  if (imageCache.has(id)) return imageCache.get(id);
  const p = Promise.resolve()
    .then(() => getBuffer ? getBuffer(id) : null)
    .then((buf) => new Promise((resolve, reject) => {
      if (!buf) return reject(new Error('textura no disponible'));
      const url = URL.createObjectURL(new Blob([buf]));
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagen no válida')); };
      img.src = url;
    }))
    .catch(() => null);
  imageCache.set(id, p);
  return p;
}

function assetTexture(id, getBuffer, { srgb = false, repeat = 1 } = {}) {
  if (!id) return null;
  const key = `${id}|${srgb ? 's' : 'n'}|${repeat}`;
  if (texCache.has(key)) return texCache.get(key);
  const tex = new THREE.Texture();
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = repeat > 1.001 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeat, repeat);
  texCache.set(key, tex);
  loadImage(id, getBuffer).then((img) => { if (img) { tex.image = img; tex.needsUpdate = true; } });
  return tex;
}

const pencilTexCache = new Map();
function pencilTexture(src, srgb = true) {
  if (!src) return null;
  const key = src + '|' + (srgb ? 's' : 'n');
  if (pencilTexCache.has(key)) return pencilTexCache.get(key);
  const tex = new THREE.TextureLoader().load(src);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  pencilTexCache.set(key, tex);
  return tex;
}

function decalMaterial(layer, getBuffer) {
  let map;
  let normalMap = null;
  const pencil = PENCIL_BRUSHES[layer.brush];
  if (pencil) {
    map = pencilTexture(pencil.src, true) || sprayTexture();
    if (pencil.normalSrc) normalMap = pencilTexture(pencil.normalSrc, false);
  } else if (layer.brush === 'moss') map = mossTexture();
  else if (layer.brush === 'texture') map = assetTexture(layer.asset, getBuffer, { srgb: true, repeat: layer.repeat }) || sprayTexture();
  else map = sprayTexture();

  const mat = new THREE.MeshStandardMaterial({
    map,
    color: (layer.brush === 'moss' || pencil) ? '#ffffff' : (layer.color || '#ffffff'),
    transparent: true,
    opacity: layer.opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    roughness: layer.roughness,
    metalness: layer.metalness,
    emissive: layer.emissive,
    emissiveIntensity: layer.emissiveIntensity,
    alphaTest: 0.01,
  });
  if (layer.normalMap) {
    mat.normalMap = assetTexture(layer.normalMap, getBuffer, { repeat: layer.repeat });
    mat.normalScale = new THREE.Vector2(layer.repeat > 1 ? layer.repeat : 1, layer.repeat > 1 ? layer.repeat : 1);
  } else if (normalMap) {
    mat.normalMap = normalMap;
  }
  if (layer.blend === 'add') mat.blending = THREE.AdditiveBlending;
  else if (layer.blend === 'multiply') mat.blending = THREE.MultiplyBlending;
  return mat;
}

// ---------- Relieve del objeto pintado ----------
// La pintura usa el normal map (o el bump map) y la oclusión del objeto, con
// sus UV originales, para que en un muro de ladrillos se hunda en las juntas.
function hostMaterial(mesh) {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return mats.find((m) => m?.normalMap || m?.bumpMap) || mats.find((m) => m?.aoMap) || null;
}

function hostUvName(hm) {
  const t = hm?.normalMap || hm?.bumpMap || hm?.aoMap;
  const ch = t?.channel || 0;
  return ch ? `uv${ch}` : 'uv';
}

const hostTexCache = new WeakMap();
function hostTex(tex) {
  if (!tex) return null;
  let c = hostTexCache.get(tex);
  if (!c || c.version !== tex.version) {
    c = tex.clone();
    c.channel = 1; // UV del objeto copiadas en el decal
    c.needsUpdate = true;
    hostTexCache.set(tex, c);
  }
  return c;
}

// Cuando la capa ya tiene su propio normal map (musgo…), el del objeto se suma en el shader.
function addHostNormal(mat, hostMap, scale) {
  const uniforms = { egdHostNormal: { value: hostMap }, egdHostScale: { value: scale.clone() } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 egdHostUv;\nvarying vec2 vEgdHostUv;\nuniform mat3 egdHostUvT;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvEgdHostUv = (egdHostUvT * vec3(egdHostUv, 1.0)).xy;');
    sh.uniforms.egdHostUvT = { value: hostMap.matrix };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D egdHostNormal; uniform vec2 egdHostScale; varying vec2 vEgdHostUv;
mat3 egdTangentFrame(vec3 eye_pos, vec3 surf_norm, vec2 uv) {
  vec3 q0 = dFdx(eye_pos.xyz); vec3 q1 = dFdy(eye_pos.xyz);
  vec2 st0 = dFdx(uv.st); vec2 st1 = dFdy(uv.st);
  vec3 N = surf_norm; vec3 q1perp = cross(q1, N); vec3 q0perp = cross(N, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x; vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B)); float scale = (det == 0.0) ? 0.0 : inversesqrt(det);
  return mat3(T * scale, B * scale, N);
}`)
      .replace('#include <normal_fragment_maps>', `vec3 egdGeoN = normal;
#include <normal_fragment_maps>
{
  vec3 hN = texture2D(egdHostNormal, vEgdHostUv).xyz * 2.0 - 1.0;
  hN.xy *= egdHostScale;
  mat3 hT = egdTangentFrame(-vViewPosition, egdGeoN, vEgdHostUv);
  vec3 hostN = normalize(hT * hN);
  normal = normalize(normal + hostN - egdGeoN);
}`);
  };
  mat.customProgramCacheKey = () => 'egdHostNormal';
}

function applyHostRelief(mat, hm) {
  if (!hm) return;
  if (hm.aoMap) { mat.aoMap = hostTex(hm.aoMap); mat.aoMapIntensity = hm.aoMapIntensity ?? 1; }
  if (hm.normalMap) {
    const scale = hm.normalScale?.clone?.() || new THREE.Vector2(1, 1);
    if (mat.normalMap) addHostNormal(mat, hm.normalMap, scale);
    else { mat.normalMap = hostTex(hm.normalMap); mat.normalScale = scale; mat.normalMapType = hm.normalMapType ?? THREE.TangentSpaceNormalMap; }
  } else if (hm.bumpMap && !mat.normalMap) {
    mat.bumpMap = hostTex(hm.bumpMap); mat.bumpScale = hm.bumpScale ?? 1;
  }
}

// Los borradores no se guardan como decales: eliminan trazos de las demás
// capas en el momento de generar la vista (sin destruir los datos originales).
function visibleLayers(layers) {
  const erasers = layers.filter((l) => l.brush === 'erase' && l.strokes?.length);
  if (!erasers.length) return layers.map((l) => ({ layer: l, strokes: l.strokes || [] }));
  const erased = (s) => erasers.some((e) => e.strokes.some((x) => {
    if (x.shape && s.shape && x.shape !== s.shape) return false;
    const dx = x.pos[0] - s.pos[0], dy = x.pos[1] - s.pos[1], dz = x.pos[2] - s.pos[2];
    return Math.hypot(dx, dy, dz) <= Math.max(0.28, (x.size || 0.9) * 0.6);
  }));
  return layers.filter((l) => l.brush !== 'erase').map((l) => ({ layer: l, strokes: (l.strokes || []).filter((s) => !erased(s)) }));
}

function targetMesh(obj, shapeId) {
  let found = null;
  obj.traverse((o) => {
    if (found || !o.isMesh || o.userData.paintDecal || o.userData.matLayer) return;
    if (o.userData.solid === false || o.userData.particleHelper) return;
    if (shapeId && o.userData.partShapeId !== shapeId) return;
    found = o;
  });
  return found;
}

// Genera los decales de una entidad. Devuelve los meshes creados (ya añadidos).
export function applyEntityPaint(obj, ent, getBuffer = null) {
  const layers = ent?.paint?.layers;
  if (!layers?.length) return [];
  obj.updateMatrixWorld(true);
  const out = [];
  for (const { layer, strokes } of visibleLayers(layers)) {
    if (!strokes.length) continue;
    const mats = new Map(); // un material por material del objeto (para su relieve)
    const matFor = (hm) => {
      if (!mats.has(hm)) { const m = decalMaterial(layer, getBuffer); applyHostRelief(m, hm); mats.set(hm, m); }
      return mats.get(hm);
    };
    let used = false;
    for (const st of strokes) {
      const mesh = targetMesh(obj, st.shape);
      if (!mesh || !mesh.geometry?.attributes?.position) continue;
      const pos = new THREE.Vector3().fromArray(st.pos);
      const normal = new THREE.Vector3().fromArray(st.dir || [0, 0, 1]);
      if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
      normal.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      if (st.rot) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), st.rot * Math.PI / 180));
      const orientation = new THREE.Euler().setFromQuaternion(q);
      const size = Math.max(0.08, st.size || 0.9);
      let geo = null;
      const hm = hostMaterial(mesh);
      try { geo = new PaintDecalGeometry(mesh, pos, orientation, new THREE.Vector3(size, size, Math.max(0.25, size)), hostUvName(hm)); } catch { geo = null; }
      if (!geo || !geo.attributes.position?.count) { geo?.dispose(); continue; }
      const decal = new THREE.Mesh(geo, matFor(hm));
      decal.userData.paintDecal = true;
      decal.userData.paintLayer = layer.id;
      decal.userData.solid = false;
      decal.renderOrder = 8;
      decal.castShadow = false;
      decal.receiveShadow = false;
      obj.add(decal);
      out.push(decal);
      used = true;
    }
    if (!used) for (const m of mats.values()) m.dispose();
  }
  return out;
}
