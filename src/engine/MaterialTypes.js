// Tipos de material (shaders) como en Blender: PBR, Toon, Sin luz, Emisión, Lambert, Phong.
// Cada material de un modelo (creado, importado o descargado) puede elegir su tipo,
// y la conversión copia lo compartido (color, texturas, opacidad…) entre tipos.
import * as THREE from 'three';

// [clave, etiqueta]
export const MATERIAL_TYPES = [
  ['pbr', 'PBR (estándar)'],
  ['toon', 'Toon (cel shading)'],
  ['unlit', 'Sin luz (plano)'],
  ['emissive', 'Emisión (brillo propio)'],
  ['lambert', 'Lambert (mate)'],
  ['phong', 'Phong (brillo clásico)'],
];

export const MATERIAL_TYPE_LABEL = Object.fromEntries(MATERIAL_TYPES);

// tipo que ya es un material existente (null si no es de los conocidos)
export function materialTypeOf(m) {
  if (!m) return null;
  if (m.isMeshToonMaterial) return 'toon';
  if (m.isMeshBasicMaterial) return 'unlit';
  if (m.isMeshLambertMaterial) return 'lambert';
  if (m.isMeshPhongMaterial) return 'phong';
  if (m.isMeshStandardMaterial) return 'pbr';
  return null;
}

// rampa toon compartida (3 pasos de luz)
let _toonGradient = null;
function toonGradient() {
  if (_toonGradient) return _toonGradient;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 1;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 4, 0);
  grd.addColorStop(0.0, '#30343c');
  grd.addColorStop(0.45, '#6a7280');
  grd.addColorStop(0.72, '#c8cdd6');
  grd.addColorStop(1.0, '#ffffff');
  g.fillStyle = grd; g.fillRect(0, 0, 4, 1);
  const t = new THREE.CanvasTexture(c);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  _toonGradient = t;
  return t;
}

// propiedades comunes a todos los tipos (se copian por referencia o por copia según toque)
const SHARED = ['color', 'map', 'emissive', 'emissiveMap', 'emissiveIntensity', 'normalMap', 'normalScale', 'bumpMap', 'bumpScale', 'aoMap', 'aoMapIntensity', 'lightMap', 'lightMapIntensity', 'alphaMap', 'transparent', 'opacity', 'alphaTest', 'side', 'vertexColors', 'flatShading', 'wireframe', 'fog', 'depthWrite', 'depthTest', 'name'];

function copyShared(src, dst) {
  for (const k of SHARED) {
    if (src[k] === undefined || dst[k] === undefined) continue;
    if (src[k]?.isColor || src[k]?.isVector2) dst[k].copy(src[k]);
    else dst[k] = src[k];
  }
  // brillo/metal/especular solo si el destino los soporta
  if (src.roughness !== undefined && dst.roughness !== undefined) dst.roughness = src.roughness;
  if (src.metalness !== undefined && dst.metalness !== undefined) dst.metalness = src.metalness;
  if (src.shininess !== undefined && dst.shininess !== undefined) dst.shininess = src.shininess;
  if (src.specular !== undefined && dst.specular !== undefined) dst.specular.copy(src.specular);
  if (src.envMapIntensity !== undefined && dst.envMapIntensity !== undefined) dst.envMapIntensity = src.envMapIntensity;
  // conserva los retoques de shader y ajustes internos (mojado, refracción, zonas dinámicas…)
  dst.userData = { ...(src.userData || {}) };
  dst.needsUpdate = true;
  return dst;
}

// Convierte un material al tipo pedido. Devuelve el mismo si ya lo es.
export function convertMaterialType(m, type) {
  if (!m || !type || materialTypeOf(m) === type) return m;
  let out;
  switch (type) {
    case 'toon': {
      out = new THREE.MeshToonMaterial();
      copyShared(m, out);
      if (!out.gradientMap) out.gradientMap = toonGradient();
      break;
    }
    case 'unlit': {
      out = new THREE.MeshBasicMaterial();
      copyShared(m, out);
      break;
    }
    case 'emissive': {
      // sin luz y con el color de emisión (o el base) a plena intensidad: parece que brilla
      out = new THREE.MeshBasicMaterial();
      copyShared(m, out);
      if (m.emissive && m.emissive.getHex() !== 0) out.color.copy(m.emissive);
      break;
    }
    case 'lambert': {
      out = new THREE.MeshLambertMaterial();
      copyShared(m, out);
      break;
    }
    case 'phong': {
      out = new THREE.MeshPhongMaterial();
      copyShared(m, out);
      if (m.isMeshStandardMaterial || m.isMeshToonMaterial) { out.shininess = 30; out.specular.set('#555555'); }
      break;
    }
    case 'pbr':
    default: {
      out = new THREE.MeshStandardMaterial();
      copyShared(m, out);
      if (!m.isMeshStandardMaterial) { out.roughness = 0.6; out.metalness = 0; }
      break;
    }
  }
  return out;
}
