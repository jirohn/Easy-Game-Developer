// Capas de material: encima del material de una pieza o de un modelo se pueden poner otras capas
// (madera, óxido, musgo, suciedad, pintura…), cada una con su color, textura, rugosidad, metal y opacidad.
// Cada capa puede cubrir todo, solo lo de arriba (como nieve o musgo), solo lo de abajo (suciedad) o a manchas.
// El orden importa: la última capa de la lista se dibuja encima de las demás (la de más arriba en el editor).
//
// Cada capa es una copia de la malla (misma geometría, sin coste de memoria) con su propio material
// transparente, dibujada justo encima de la original.
import * as THREE from 'three';
import { textureFromRef } from './PrefabSystem.js';
import { uid } from './utils.js';

export const LAYER_MASKS = {
  all: 'Cubre todo',
  top: 'Solo arriba (nieve, musgo, polvo)',
  bottom: 'Solo abajo (suciedad, humedad)',
  spots: 'A manchas',
  sides: 'Solo los lados (paredes)',
};
export const LAYER_MAPPING = {
  uv: 'Por caras del objeto',
  world: 'En metros (igual en piezas grandes y pequeñas)',
};

export function newLayer(o = {}) {
  return {
    id: uid('lay'), name: 'Material', enabled: true, open: true,
    color: '#ffffff', texture: '', normalMap: '',
    mapping: 'uv', repeat: [1, 1], offset: [0, 0], rotation: 0,
    opacity: 1, roughness: 0.8, metalness: 0, emissive: '#000000', emissiveIntensity: 0,
    mask: 'all', amount: 0.5, softness: 0.25, spotScale: 1.5,
    ...o,
  };
}

const n = (v, d) => (Number.isFinite(+v) ? +v : d);
const v2 = (v, d) => (Array.isArray(v) && v.length >= 2 ? [n(v[0], d[0]), n(v[1], d[1])] : typeof v === 'number' ? [v, v] : [...d]);
export function cleanLayer(l = {}) {
  const d = newLayer();
  return {
    ...d, ...l,
    id: l.id || d.id, name: String(l.name ?? d.name), enabled: l.enabled !== false, open: !!l.open,
    repeat: v2(l.repeat, [1, 1]).map((x) => Math.max(0.01, x)), offset: v2(l.offset, [0, 0]),
    rotation: n(l.rotation, 0), opacity: Math.min(1, Math.max(0, n(l.opacity, 1))),
    roughness: n(l.roughness, 0.8), metalness: n(l.metalness, 0), emissiveIntensity: n(l.emissiveIntensity, 0),
    amount: Math.min(1, Math.max(0, n(l.amount, 0.5))), softness: Math.min(1, Math.max(0.01, n(l.softness, 0.25))), spotScale: Math.max(0.05, n(l.spotScale, 1.5)),
    mask: LAYER_MASKS[l.mask] ? l.mask : 'all', mapping: LAYER_MAPPING[l.mapping] ? l.mapping : 'uv',
  };
}

// textura de la capa con su escala (ancho y alto por separado), desplazamiento y giro
function layerTexture(ref, getBuffer, L, srgb = true) {
  const base = textureFromRef(ref, getBuffer, 1);
  if (!base) return null;
  const t = base.clone();
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(L.repeat[0], L.repeat[1]);
  t.offset.set(L.offset[0], L.offset[1]);
  t.center.set(0.5, 0.5);
  t.rotation = (L.rotation * Math.PI) / 180;
  t.needsUpdate = true;
  return t;
}

const MASK_ID = { all: 0, top: 1, bottom: 2, spots: 3, sides: 4 };

function layerMaterial(L, getBuffer, skinned) {
  const map = L.texture ? layerTexture(L.texture, getBuffer, L) : null;
  const m = new THREE.MeshStandardMaterial({
    color: L.color || '#ffffff',
    map,
    roughness: L.roughness, metalness: L.metalness,
    emissive: L.emissive || '#000000', emissiveIntensity: L.emissiveIntensity,
    transparent: true, opacity: L.opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  if (L.normalMap && L.mapping === 'uv') m.normalMap = layerTexture(L.normalMap, getBuffer, L, false);
  const U = {
    egdMask: { value: MASK_ID[L.mask] }, egdAmount: { value: L.amount }, egdSoft: { value: L.softness }, egdSpot: { value: L.spotScale },
    egdMinY: { value: 0 }, egdMaxY: { value: 1 }, egdWorld: { value: L.mapping === 'world' ? 1 : 0 },
    egdUvT: { value: new THREE.Matrix3() },
  };
  if (map) U.egdUvT.value.setUvTransform(L.offset[0], L.offset[1], L.repeat[0], L.repeat[1], (L.rotation * Math.PI) / 180, 0.5, 0.5);
  m.userData.egdLayerU = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEgdWPos;\nvarying vec3 vEgdWNorm;\nvarying vec3 vEgdLPos;\nvarying vec3 vEgdLNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 egdW = modelMatrix * vec4(transformed, 1.0);
vEgdWPos = egdW.xyz;
vEgdWNorm = normalize(mat3(modelMatrix) * objectNormal);
vEgdLPos = transformed * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
vEgdLNorm = objectNormal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vEgdWPos; varying vec3 vEgdWNorm; varying vec3 vEgdLPos; varying vec3 vEgdLNorm;
uniform int egdMask; uniform float egdAmount; uniform float egdSoft; uniform float egdSpot; uniform float egdMinY; uniform float egdMaxY; uniform int egdWorld; uniform mat3 egdUvT;
float egdH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float egdNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(egdH(i), egdH(i + vec3(1,0,0)), f.x), mix(egdH(i + vec3(0,1,0)), egdH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(egdH(i + vec3(0,0,1)), egdH(i + vec3(1,0,1)), f.x), mix(egdH(i + vec3(0,1,1)), egdH(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float egdMaskValue() {
  float a = egdAmount, s = max(0.01, egdSoft);
  if (egdMask == 1) { float up = normalize(vEgdWNorm).y; return smoothstep(1.0 - a - s * 0.5, 1.0 - a + s * 0.5, up); }
  if (egdMask == 2) { float h = clamp((vEgdWPos.y - egdMinY) / max(0.001, egdMaxY - egdMinY), 0.0, 1.0); return 1.0 - smoothstep(a - s * 0.5, a + s * 0.5, h); }
  if (egdMask == 3) { vec3 p = vEgdWPos / max(0.05, egdSpot); float v = egdNoise(p) * 0.65 + egdNoise(p * 2.7) * 0.35; return smoothstep(1.0 - a - s * 0.5, 1.0 - a + s * 0.5, v); }
  if (egdMask == 4) { float up = abs(normalize(vEgdWNorm).y); return 1.0 - smoothstep(0.55, 0.8, up); }
  return 1.0;
}`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  vec2 egdUv = vMapUv;
  if (egdWorld == 1) {
    vec3 an = abs(normalize(vEgdLNorm));
    vec2 p = an.x > an.y && an.x > an.z ? vEgdLPos.zy : an.y > an.z ? vEgdLPos.xz : vEgdLPos.xy;
    egdUv = (egdUvT * vec3(p, 1.0)).xy;
  }
  vec4 sampledDiffuseColor = texture2D(map, egdUv);
  diffuseColor *= sampledDiffuseColor;
#endif`)
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= egdMaskValue();');
  };
  m.customProgramCacheKey = () => 'egdLayer' + (skinned ? 's' : '');
  return m;
}

// ¿Malla que recibe capas? (lo que se ve y es sólido: no cutters, ni pintura, ni ayudas, ni partículas)
function eligible(o) {
  if (!o.isMesh || o.isInstancedMesh || o.userData.matLayer || o.userData.paintDecal || o.userData.particleHelper) return false;
  if (o.userData.solid === false || o.userData.noCollide || o.userData.hiddenByModel) return false;
  if (!o.geometry?.attributes?.position) return false;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  return mats.some((m) => m && m.visible !== false && !(m.transparent && m.opacity < 0.05) && m.colorWrite !== false);
}

export function removeMaterialLayers(root) {
  const out = [];
  root.traverse((o) => { if (o.userData.matLayer) out.push(o); });
  for (const o of out) { o.parent?.remove(o); o.material?.map?.dispose?.(); o.material?.normalMap?.dispose?.(); o.material?.dispose?.(); }
}

// Pone las capas sobre todas las mallas de `root` (quita antes las que hubiera).
export function applyMaterialLayers(root, layers, getBuffer = null, { filter = null } = {}) {
  removeMaterialLayers(root);
  const list = (layers || []).map(cleanLayer).filter((l) => l.enabled && l.opacity > 0);
  if (!list.length || !root) return 0;
  const targets = [];
  root.traverse((o) => { if (eligible(o) && (!filter || filter(o))) targets.push(o); });
  if (!targets.length) return 0;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const t of targets) { if (!t.geometry.boundingBox) t.geometry.computeBoundingBox(); box.union(t.geometry.boundingBox.clone().applyMatrix4(t.matrixWorld)); }
  let made = 0;
  for (const t of targets) {
    list.forEach((L, i) => {
      const mat = layerMaterial(L, getBuffer, !!t.isSkinnedMesh);
      mat.polygonOffsetFactor = -1 - i; mat.polygonOffsetUnits = -2 - i * 2;
      mat.userData.egdLayerU.egdMinY.value = box.min.y; mat.userData.egdLayerU.egdMaxY.value = box.max.y;
      let o;
      if (t.isSkinnedMesh) { o = new THREE.SkinnedMesh(t.geometry, mat); o.bind(t.skeleton, t.bindMatrix); o.bindMode = t.bindMode; }
      else o = new THREE.Mesh(t.geometry, mat);
      o.name = 'Capa: ' + L.name;
      o.userData.matLayer = L.id;
      o.userData.solid = false;
      o.userData.noCollide = true;
      o.castShadow = false;
      o.receiveShadow = true;
      o.renderOrder = (t.renderOrder || 0) + 1 + i;
      o.frustumCulled = t.frustumCulled;
      // sigue a la malla de debajo aunque cambie su geometría (recortes de suelos, LOD, huecos…)
      o.onBeforeRender = () => { if (o.geometry !== t.geometry) o.geometry = t.geometry; };
      t.add(o);
      made++;
    });
    t.userData.noBatch = true;   // el dibujo por lotes ocultaría la malla y con ella sus capas
  }
  return made;
}
