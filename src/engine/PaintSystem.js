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
  face: { name: 'Textura por cara' },
  ...PENCIL_BRUSHES,
  erase: { name: 'Borrar pintura' },
};

export function isPencilBrush(id) { return !!PENCIL_BRUSHES[id]; }

export const PAINT_BLENDS = {
  normal: 'Normal',
  add: 'Suma (brillo / emisión)',
  multiply: 'Multiplicar (oscurecer)',
};

const rep2 = (v, d = 1) => Array.isArray(v) ? [Math.max(0.01, +v[0] || d), Math.max(0.01, +v[1] || d)] : [Math.max(0.01, +v || d), Math.max(0.01, +v || d)];
const off2 = (v) => Array.isArray(v) ? [+v[0] || 0, +v[1] || 0] : [0, 0];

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
    texOffset: [0, 0],
    texRotation: 0,
    blend: 'normal',
    strokes: [],
    ...o,
  };
}

// Proyecta un trazo sobre una shape concreta. pos/dir están en coordenadas
// locales de la entidad (la entidad se construye sin transformación).
export function newStroke(shape, pos, dir, size, rot = 0, extra = null) {
  return { id: uid('str'), shape: shape || '', pos: [...pos], dir: [...dir], size: Math.max(0.08, size), rot, seed: Math.random(), ...(extra || {}) };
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
    q.repeat = Array.isArray(q.repeat) ? rep2(q.repeat) : Number.isFinite(q.repeat) ? q.repeat : 1;
    q.texOffset = off2(q.texOffset);
    q.texRotation = Number.isFinite(q.texRotation) ? q.texRotation : 0;
    q.blend = PAINT_BLENDS[q.blend] ? q.blend : 'normal';
    q.strokes = Array.isArray(q.strokes) ? q.strokes.filter((s) => s && Array.isArray(s.pos) && s.pos.length === 3).map((s) => ({
      id: s.id || uid('str'),
      shape: s.shape || '',
      pos: [...s.pos],
      dir: Array.isArray(s.dir) && s.dir.length === 3 ? [...s.dir] : [0, 0, 1],
      size: Number.isFinite(s.size) ? s.size : 0.9,
      rot: Number.isFinite(s.rot) ? s.rot : 0,
      seed: Number.isFinite(s.seed) ? s.seed : Math.random(),
      face: Number.isInteger(s.face) && s.face >= 0 ? s.face : undefined,
      meshIndex: Number.isInteger(s.meshIndex) && s.meshIndex >= 0 ? s.meshIndex : undefined,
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

function assetTexture(id, getBuffer, { srgb = false, repeat = 1, wrap = false } = {}) {
  if (!id) return null;
  const r = rep2(repeat);
  const key = `${id}|${srgb ? 's' : 'n'}|${r[0]}x${r[1]}|${wrap ? 'r' : 'c'}`;
  if (texCache.has(key)) return texCache.get(key);
  const tex = new THREE.Texture();
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  // En las caras la repetición se hornea en las UV, así que la textura debe
  // poder repetirse aunque su repeat sea 1.
  const repeatable = wrap || r[0] > 1.001 || r[1] > 1.001;
  tex.wrapS = tex.wrapT = repeatable ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(r[0], r[1]);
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
  else if (layer.brush === 'face') map = assetTexture(layer.asset, getBuffer, { srgb: true, repeat: 1, wrap: true }) || sprayTexture();
  else map = sprayTexture();

  const face = layer.brush === 'face';
  const opacity = Math.max(0, Math.min(1, Number(layer.opacity) || 0));
  const mat = new THREE.MeshStandardMaterial({
    map,
    color: (layer.brush === 'moss' || pencil) ? '#ffffff' : (layer.color || '#ffffff'),
    transparent: opacity < 0.999,
    opacity,
    depthWrite: opacity >= 0.999,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    roughness: layer.roughness,
    metalness: layer.metalness,
    emissive: layer.emissive,
    emissiveIntensity: layer.emissiveIntensity,
    alphaTest: face ? 0.02 : 0.01,
  });
  if (layer.normalMap) {
    const rep = face ? 1 : layer.repeat;
    const r = rep2(rep);
    mat.normalMap = assetTexture(layer.normalMap, getBuffer, { repeat: rep, wrap: face });
    mat.normalScale = new THREE.Vector2(r[0] > 1 ? r[0] : 1, r[1] > 1 ? r[1] : 1);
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

function paintMeshes(obj) {
  const out = [];
  obj.traverse((o) => {
    if (!o.isMesh || o.userData.paintDecal || o.userData.matLayer) return;
    if (o.userData.solid === false || o.userData.particleHelper) return;
    if (!o.geometry?.attributes?.position) return;
    out.push(o);
  });
  return out;
}

function targetMesh(meshes, shapeId, meshIndex) {
  if (Number.isInteger(meshIndex) && meshes[meshIndex]) return meshes[meshIndex];
  if (shapeId) return meshes.find((o) => o.userData.partShapeId === shapeId) || null;
  return meshes[0] || null;
}

const roundKey = (v) => `${Math.round(v.x * 1000)},${Math.round(v.y * 1000)},${Math.round(v.z * 1000)}`;

// Geometría de una cara plana completa (los dos triángulos de un cuadro, o el
// trozo continuo de una pared). Las UV se calculan sobre el plano de la cara y
// ya llevan aplicadas la repetición, el desplazamiento y el giro de la capa.
function faceGeometry(mesh, faceIndex, layer, hostUvName = 'uv') {
  const geo = mesh.geometry;
  const P = geo?.attributes?.position;
  if (!P) return null;
  const index = geo.index;
  const triCount = Math.floor((index ? index.count : P.count) / 3);
  if (!triCount || !Number.isInteger(faceIndex) || faceIndex < 0 || faceIndex >= triCount) return null;

  const idAt = (t, k) => index ? index.getX(t * 3 + k) : t * 3 + k;
  const posAt = (i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld);
  const tris = [];
  const byEdge = new Map();
  for (let t = 0; t < triCount; t++) {
    const ids = [idAt(t, 0), idAt(t, 1), idAt(t, 2)];
    const pos = ids.map(posAt);
    const n = new THREE.Vector3().subVectors(pos[1], pos[0]).cross(new THREE.Vector3().subVectors(pos[2], pos[0]));
    if (n.lengthSq() < 1e-12) { tris.push(null); continue; }
    n.normalize();
    const keys = pos.map(roundKey);
    const tri = { t, ids, pos, n, d: n.dot(pos[0]), keys };
    tris.push(tri);
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const key = keys[a] < keys[b] ? keys[a] + '|' + keys[b] : keys[b] + '|' + keys[a];
      let list = byEdge.get(key);
      if (!list) byEdge.set(key, list = []);
      list.push(t);
    }
  }

  const ref = tris[faceIndex];
  if (!ref) return null;
  // Unir los triángulos vecinos que están en el mismo plano: así una cara de
  // un cubo se pinta entera y no solo la mitad del cuadrado.
  const group = [faceIndex];
  const seen = new Set(group);
  for (let i = 0; i < group.length; i++) {
    const cur = tris[group[i]];
    if (!cur) continue;
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const key = cur.keys[a] < cur.keys[b] ? cur.keys[a] + '|' + cur.keys[b] : cur.keys[b] + '|' + cur.keys[a];
      for (const nb of byEdge.get(key) || []) {
        if (seen.has(nb)) continue;
        const other = tris[nb];
        if (!other || other.n.dot(ref.n) < 0.999) continue;
        if (Math.abs(other.d - ref.d) > 0.0015) continue;
        seen.add(nb);
        group.push(nb);
      }
    }
  }

  // Base del plano: el primer lado del triángulo pulsado y su perpendicular.
  let uDir = new THREE.Vector3().subVectors(ref.pos[1], ref.pos[0]);
  uDir.addScaledVector(ref.n, -uDir.dot(ref.n));
  if (uDir.lengthSq() < 1e-12) uDir.set(1, 0, 0);
  uDir.normalize();
  const vDir = new THREE.Vector3().crossVectors(ref.n, uDir).normalize();
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const t of group) {
    for (const p of tris[t].pos) {
      const u = p.dot(uDir), v = p.dot(vDir);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  const spanU = Math.max(1e-6, maxU - minU);
  const spanV = Math.max(1e-6, maxV - minV);

  const [rx, ry] = rep2(layer.repeat ?? 1);
  const [ox, oy] = off2(layer.texOffset);
  const ang = (Number(layer.texRotation) || 0) * Math.PI / 180;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const uvAt = (p) => {
    const du = (p.dot(uDir) - minU) / spanU - 0.5;
    const dv = (p.dot(vDir) - minV) / spanV - 0.5;
    return [du * ca - dv * sa, du * sa + dv * ca];
  };

  const uvAttr = geo.attributes[hostUvName] || geo.attributes.uv || null;
  const positions = [], uvs = [], normals = [], hostUvs = [];
  for (const t of group) {
    const tri = tris[t];
    for (let k = 0; k < 3; k++) {
      const p = tri.pos[k];
      const [u, v] = uvAt(p);
      positions.push(p.x, p.y, p.z);
      uvs.push(u * rx + 0.5 + ox, v * ry + 0.5 + oy);
      normals.push(tri.n.x, tri.n.y, tri.n.z);
      if (uvAttr) hostUvs.push(uvAttr.getX(tri.ids[k]), uvAttr.getY(tri.ids[k]));
    }
  }
  if (!positions.length) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (uvAttr) {
    const host = new THREE.Float32BufferAttribute(hostUvs, 2);
    out.setAttribute('uv1', host);
    out.setAttribute('egdHostUv', host);
  }
  out.computeBoundingSphere();
  return out;
}

// Genera los decales de una entidad. Devuelve los meshes creados (ya añadidos).
export function applyEntityPaint(obj, ent, getBuffer = null) {
  const layers = ent?.paint?.layers;
  if (!layers?.length) return [];
  obj.updateMatrixWorld(true);
  const meshes = paintMeshes(obj);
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
      const mesh = targetMesh(meshes, st.shape, st.meshIndex);
      if (!mesh || !mesh.geometry?.attributes?.position) continue;
      const hm = hostMaterial(mesh);
      let geo = null;
      if (layer.brush === 'face' && Number.isInteger(st.face)) {
        try { geo = faceGeometry(mesh, st.face, layer, hostUvName(hm)); } catch { geo = null; }
      } else {
        const pos = new THREE.Vector3().fromArray(st.pos);
        const normal = new THREE.Vector3().fromArray(st.dir || [0, 0, 1]);
        if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
        normal.normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        if (st.rot) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), st.rot * Math.PI / 180));
        const orientation = new THREE.Euler().setFromQuaternion(q);
        const size = Math.max(0.08, st.size || 0.9);
        try { geo = new PaintDecalGeometry(mesh, pos, orientation, new THREE.Vector3(size, size, Math.max(0.25, size)), hostUvName(hm)); } catch { geo = null; }
      }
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
