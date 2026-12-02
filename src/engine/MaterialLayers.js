// Capas de material: encima del material de una pieza o de un modelo se pueden poner otras capas
// (madera, óxido, musgo, suciedad, pintura…), cada una con su color, textura, rugosidad, metal y opacidad.
// Cada capa puede cubrir todo, solo lo de arriba (como nieve o musgo), solo lo de abajo (suciedad) o a manchas.
//
// RENDIMIENTO: antes cada capa era una malla transparente aparte (una llamada de dibujo por capa) y,
// además, marcaba el muro como «no agrupable». Ahora las capas se HORNEAN en el material del propio
// muro (un único shader que mezcla todas las capas en el albedo): una sola malla, una sola llamada,
// y el muro vuelve a poder agruparse en lotes con el resto.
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
const MAX_LAYERS = 6;

// textura blanca 1×1 para las capas sin textura (así el shader siempre puede muestrear)
let whiteTex = null;
function whiteTexture() {
  if (!whiteTex) {
    whiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    whiteTex.needsUpdate = true;
  }
  return whiteTex;
}

// ---------- shader horneado ----------
// varyings (igual en vértice y fragmento)
const VARYINGS = 'varying vec3 vEgdWPos; varying vec3 vEgdWNorm; varying vec3 vEgdLPos; varying vec3 vEgdLNorm;';

// inyección en el vértice: posición y normal en mundo y en local (para las máscaras y la proyección)
const VERTEX_INJECT = `vec4 egdW = modelMatrix * vec4(transformed, 1.0);
vEgdWPos = egdW.xyz;
vEgdWNorm = normalize(mat3(modelMatrix) * objectNormal);
vEgdLPos = transformed * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
vEgdLNorm = objectNormal;`;

// uniformes por capa (se generan con un bucle en JS)
function uniformDecls() {
  let s = 'uniform int egdCount; uniform float egdMinY; uniform float egdMaxY;\n';
  for (let i = 0; i < MAX_LAYERS; i++) {
    s += `uniform vec3 egdCol${i}; uniform float egdOp${i}; uniform int egdMask${i}; uniform float egdAmt${i}; uniform float egdSoft${i}; uniform float egdSpot${i}; uniform sampler2D egdTex${i};\n`;
  }
  return s;
}

// muestrear la textura de una capa (blanca si la capa no tiene textura)
function sampleFn() {
  let s = 'vec3 egdSample(int i, vec2 uv) {\n';
  for (let i = 0; i < MAX_LAYERS; i++) s += `  if (i == ${i}) return texture2D(egdTex${i}, uv).rgb;\n`;
  s += '  return vec3(1.0);\n}\n';
  return s;
}

// ruido y máscara (cada capa tiene sus propios valores)
const FRAG_HELPERS = `float egdH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float egdNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(egdH(i), egdH(i + vec3(1,0,0)), f.x), mix(egdH(i + vec3(0,1,0)), egdH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(egdH(i + vec3(0,0,1)), egdH(i + vec3(1,0,1)), f.x), mix(egdH(i + vec3(0,1,1)), egdH(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float egdMaskVal(int i, float amt, float soft, float spot, int mask) {
  float a = amt, s = max(0.01, soft);
  if (mask == 1) { float up = normalize(vEgdWNorm).y; return smoothstep(1.0 - a - s * 0.5, 1.0 - a + s * 0.5, up); }
  if (mask == 2) { float h = clamp((vEgdWPos.y - egdMinY) / max(0.001, egdMaxY - egdMinY), 0.0, 1.0); return 1.0 - smoothstep(a - s * 0.5, a + s * 0.5, h); }
  if (mask == 3) { vec3 p = vEgdWPos / max(0.05, spot); float v = egdNoise(p) * 0.65 + egdNoise(p * 2.7) * 0.35; return smoothstep(1.0 - a - s * 0.5, 1.0 - a + s * 0.5, v); }
  if (mask == 4) { float up = abs(normalize(vEgdWNorm).y); return 1.0 - smoothstep(0.55, 0.8, up); }
  return 1.0;
}`;

// composición: mezcla cada capa en el albedo (diffuseColor) antes de la iluminación
function compositeCode() {
  let s = '{\n  for (int i = 0; i < ' + MAX_LAYERS + '; i++) {\n    if (i >= egdCount) break;\n';
  s += '    vec3 an = abs(normalize(vEgdLNorm));\n    vec2 p = an.x > an.y && an.x > an.z ? vEgdLPos.zy : an.y > an.z ? vEgdLPos.xz : vEgdLPos.xy;\n';
  s += '    vec3 lc = vec3(1.0); float lm = 1.0; float lo = 1.0;\n';
  for (let i = 0; i < MAX_LAYERS; i++) {
    s += `    if (i == ${i}) { lc = egdCol${i} * egdSample(${i}, p); lm = egdMaskVal(${i}, egdAmt${i}, egdSoft${i}, egdSpot${i}, egdMask${i}); lo = egdOp${i}; }\n`;
  }
  s += '    diffuseColor.rgb = mix(diffuseColor.rgb, lc, lm * lo);\n  }\n}\n';
  return s;
}

let shaderStrings = null;
function injectLayers(shader) {
  shaderStrings ||= { decls: uniformDecls(), sample: sampleFn(), composite: compositeCode() };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VARYINGS)
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VERTEX_INJECT);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + VARYINGS + '\n' + shaderStrings.decls + '\n' + shaderStrings.sample + '\n' + FRAG_HELPERS)
    .replace('#include <color_fragment>', '#include <color_fragment>\n' + shaderStrings.composite);
}

// ¿Malla que recibe capas? (mallas estándar visibles y sólidas; sin cutters, pintura, ayudas ni partículas)
function eligible(o) {
  if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || o.userData.matLayer || o.userData.paintDecal || o.userData.particleHelper) return false;
  if (o.userData.solid === false || o.userData.noCollide || o.userData.hiddenByModel) return false;
  if (!o.geometry?.attributes?.position) return false;
  const m = o.material;
  if (Array.isArray(m) || !m || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) return false;
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;   // respeta materiales con shader propio (agua, hierba, mojado…)
  return m.visible !== false && !(m.transparent && m.opacity < 0.05) && m.colorWrite !== false;
}

// Hornea `list` (capas limpias) en el material de `mesh`.
function bake(mesh, list, getBuffer, minY, maxY) {
  const m = mesh.material;
  const U = (m.userData.egdLayerU ||= {});
  U.egdCount = { value: list.length };
  U.egdMinY = { value: minY };
  U.egdMaxY = { value: maxY };
  for (let i = 0; i < MAX_LAYERS; i++) {
    const L = list[i];
    const col = L ? new THREE.Color(L.color || '#ffffff') : new THREE.Color('#ffffff');
    const op = L ? L.opacity : 0;
    const mask = L ? (MASK_ID[L.mask] ?? 0) : 0;
    const amt = L ? L.amount : 0;
    const soft = L ? L.softness : 0.25;
    const spot = L ? L.spotScale : 1.5;
    let tex = whiteTexture();
    if (L?.texture) { const t = layerTexture(L.texture, getBuffer, L); if (t) tex = t; }
    U[`egdCol${i}`] = { value: col };
    U[`egdOp${i}`] = { value: op };
    U[`egdMask${i}`] = { value: mask };
    U[`egdAmt${i}`] = { value: amt };
    U[`egdSoft${i}`] = { value: soft };
    U[`egdSpot${i}`] = { value: spot };
    U[`egdTex${i}`] = { value: tex };
  }
  if (!m.userData.egdLayered) {
    m.userData.egdLayered = true;
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, m.userData.egdLayerU);
      injectLayers(shader);
    };
    // la firma distingue piezas con distinto conjunto de capas: el agrupador de
    // dibujo (StaticBatcher) solo junta las que comparten capas, y no mezcla musgo con tierra
    const sig = list.map((L) => [L.color, L.texture || '', L.mask, L.mapping, L.amount, L.softness, L.spotScale, L.opacity, L.repeat[0], L.repeat[1], L.offset[0], L.offset[1], L.rotation].join(',')).join(';');
    m.customProgramCacheKey = () => 'egdLayered|' + sig;
  }
  m.needsUpdate = true;
  return true;
}

export function removeMaterialLayers(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.isMesh && o.material?.userData?.egdLayered) {
      o.material.userData.egdLayered = false;
      delete o.material.onBeforeCompile;
      delete o.material.customProgramCacheKey;
      o.material.needsUpdate = true;
    }
  });
}

// Pone las capas horneadas sobre todas las mallas de `root` (quita antes las que hubiera).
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
  for (const t of targets) if (bake(t, list, getBuffer, box.min.y, box.max.y)) made++;
  return made;
}
