// Refracción por textura en materiales: deforma lo que se ve a través del objeto igual que
// las gotas del agua (copia del framebuffer + desplazamiento de UV) pero con un mapa,
// presets listos (cristal, hielo, burbuja…) o un normal map propio.
// Se engancha como onBeforeCompile, igual que Wetness, para no tocar los materiales base.
import * as THREE from 'three';

export const REFRACT_PRESETS = {
  none:       { label: '— sin refracción —', k: 0,    scale: 1,   chroma: 0,    mode: 0, tint: '#e6f6ff' },
  cristal:    { label: 'Cristal / vidrio',   k: 0.62, scale: 1.4, chroma: 0.12, mode: 0, tint: '#dff3ff' },
  hielo:      { label: 'Hielo',              k: 0.45, scale: 2.2, chroma: 0.08, mode: 1, tint: '#cfe9ff' },
  burbuja:    { label: 'Burbuja / gota',     k: 0.70, scale: 1.1, chroma: 0.25, mode: 2, tint: '#eafaff' },
  ondas:      { label: 'Ondas',              k: 0.35, scale: 0.8, chroma: 0.05, mode: 3, tint: '#d9f2ff' },
  esmerilado: { label: 'Vidrio esmerilado',  k: 0.30, scale: 3.5, chroma: 0,    mode: 4, tint: '#e8eef2' },
  mapa:       { label: 'Con mapa propio',    k: 0.50, scale: 1,   chroma: 0.08, mode: 5, tint: '#ffffff' },
};

const MAPS = new Map();
export const setRefractMap = (id, tex) => { if (id && tex) MAPS.set(id, tex); };
export const getRefractMap = (id) => (id ? MAPS.get(id) || null : null);

let FLAT = null;
const flatMap = () => FLAT || (FLAT = Object.assign(
  new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat),
  { needsUpdate: true }));

// Un mapa de refracción se carga en ModelSystem (donde está getBuffer) y se consulta aquí al compilar.
// Los uniforms globales se comparten: basta una copia del framebuffer por renderer y fotograma.
const U = { uBgTex: { value: null }, uRes: { value: new THREE.Vector2() }, uHasBg: { value: 0 }, uRefrTime: { value: 0 } };
const BG = new WeakMap();
const BG_SIZE = new THREE.Vector2();
function bgSlot(renderer) {
  let by = BG.get(renderer);
  if (!by) BG.set(renderer, (by = { screen: null, targets: new WeakMap() }));
  const target = renderer.getRenderTarget();
  if (!target) return by.screen || (by.screen = { tex: null, w: 0, h: 0, frame: -1 });
  let e = by.targets.get(target);
  if (!e) by.targets.set(target, (e = { tex: null, w: 0, h: 0, frame: -1 }));
  return e;
}
function ensureBg(renderer) {
  if (!renderer?.copyFramebufferToTexture) return;
  let w, h;
  const target = renderer.getRenderTarget();
  if (target) { w = Math.max(1, target.width | 0); h = Math.max(1, target.height | 0); }
  else { renderer.getDrawingBufferSize(BG_SIZE); w = Math.max(1, BG_SIZE.x | 0); h = Math.max(1, BG_SIZE.y | 0); }
  const slot = bgSlot(renderer);
  const frame = renderer.info?.render?.frame ?? -1;
  if (!slot.tex || slot.w !== w || slot.h !== h) {
    slot.tex?.dispose();
    slot.tex = new THREE.FramebufferTexture(w, h);
    slot.tex.minFilter = slot.tex.magFilter = THREE.LinearFilter;
    slot.w = w; slot.h = h; slot.frame = -1;
  }
  if (slot.frame !== frame) {
    try { renderer.copyFramebufferToTexture(slot.tex); slot.frame = frame; } catch { return; }
  }
  U.uBgTex.value = slot.tex;
  U.uRes.value.set(w, h);
  U.uHasBg.value = 1;
  U.uRefrTime.value = performance.now() * 0.001;
}

const PATTERN_GLSL = /* glsl */`
vec2 refrPattern(vec3 p, vec2 uv, vec3 n, float mode, float scale, float t) {
  // Coordenadas de pantalla con lazos corregidos: el patrón se ve igual aunque el
  // modelo sea pequeño o esté lejos, y cambia de forma parecida a las gotas del agua.
  vec2 s = vec2(uv.x * uRes.x / max(uRes.y, 1.0), uv.y) * scale;
  float c = 0.7071;
  vec2 q = mat2(c, -c, c, c) * s * 9.0;
  if (mode < 0.5) return vec2(sin(q.x * 1.3 + sin(q.y * 0.7)), cos(q.y * 1.5 + sin(q.x * 0.6))) * 0.62;       // cristal: facetas
  if (mode < 1.5) return vec2(sin(q.x * 2.1 + q.y * 0.9), sin(q.y * 2.3 - q.x * 0.7)) * 0.58;                   // hielo: vetas
  if (mode < 2.5) return (n.xy * 0.7 + vec2(sin(p.y * 3.0 + t), cos(p.x * 3.0 - t)) * 0.28);                    // burbuja: lente
  if (mode < 3.5) return vec2(sin(s.y * 16.0 + t * 1.6 + sin(s.x * 3.0)), cos(s.x * 13.0 + t * 1.2)) * 0.55;    // ondas
  if (mode < 4.5) return vec2(sin(s.x * 74.0) * sin(s.y * 61.0), cos(s.y * 68.0) * sin(s.x * 57.0)) * 0.5;      // esmerilado
  return vec2(0.0);
}
`;
const APPLY_GLSL = /* glsl */`
{
  if (uHasBg > 0.5 && uRefrK > 0.001) {
    vec2 uv = gl_FragCoord.xy / uRes;
    // La copia del framebuffer está en sRGB; la pasamos a lineal antes de mezclarla
    // con outgoingLight (que Three vuelve a convertir al final). Así se ve el fondo
    // real deformado, no una versión lavada y apenas perceptible.
    vec2 pat = uRefrUseMap > 0.5
      ? (texture2D(uRefrMap, uv * uRefrScale * 3.0 + vec2(uRefrTime * 0.01, 0.0)).rg * 2.0 - 1.0)
      : refrPattern(vRefrW, uv, normalize(vRefrView), uRefrMode, uRefrScale, uRefrTime);
    vec2 off = pat * uRefrK * 0.038;
    vec3 bg;
    if (uRefrChroma > 0.001) {
      float ca = uRefrChroma * 0.35;
      bg = vec3(
        texture2D(uBgTex, clamp(uv + off * (1.0 + ca), vec2(0.002), vec2(0.998))).r,
        texture2D(uBgTex, clamp(uv + off, vec2(0.002), vec2(0.998))).g,
        texture2D(uBgTex, clamp(uv + off * (1.0 - ca), vec2(0.002), vec2(0.998))).b);
    } else {
      bg = texture2D(uBgTex, clamp(uv + off, vec2(0.002), vec2(0.998))).rgb;
    }
    bg = pow(max(bg, vec3(0.0)), vec3(2.2));
    vec3 refrN = normalize(vRefrView);
    float fres = pow(1.0 - clamp(abs(dot(refrN, vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 2.6);
    float mixK = clamp(uRefrK * (0.82 + fres * 0.14), 0.0, 0.97);
    outgoingLight = mix(outgoingLight, bg * mix(vec3(1.0), uRefrTint, 0.22), mixK);
    outgoingLight += vec3(0.9, 0.96, 1.0) * pow(fres, 2.0) * 0.10 * uRefrK;
  }
}
`;

const PATCHED = new WeakSet();
function cloneKeep(m) {
  const c = m.clone();
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) { c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; }
  return c;
}
function patch(m) {
  if (!m || m.isShaderMaterial || m.isPointsMaterial || m.isLineBasicMaterial || m.isSpriteMaterial || PATCHED.has(m)) return m;
  const cfg = m.userData?.refractCfg;
  if (!cfg || !(cfg.k > 0) || cfg.preset === 'none') return m;
  PATCHED.add(m);
  const p = REFRACT_PRESETS[cfg.preset] || REFRACT_PRESETS.cristal;
  const mu = {
    uRefrK: { value: cfg.k }, uRefrMode: { value: cfg.mode ?? p.mode },
    uRefrScale: { value: cfg.scale ?? p.scale }, uRefrChroma: { value: cfg.chroma ?? p.chroma },
    uRefrTint: { value: new THREE.Color(cfg.tint || p.tint) },
    uRefrMap: { value: getRefractMap(cfg.map) || flatMap() },
    uRefrUseMap: { value: cfg.map && cfg.map !== 'none' ? 1 : 0 },
  };
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, U, mu);
    sh.vertexShader = 'varying vec3 vRefrW; varying vec3 vRefrView;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vRefrW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vRefrView = -(modelViewMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = 'uniform sampler2D uBgTex, uRefrMap; uniform vec2 uRes; uniform float uHasBg, uRefrK, uRefrMode, uRefrScale, uRefrChroma, uRefrUseMap, uRefrTime; uniform vec3 uRefrTint; varying vec3 vRefrW; varying vec3 vRefrView;\n'
      + PATTERN_GLSL + sh.fragmentShader;
    // Punto de inyección: justo antes del tone mapping, cuando outgoingLight ya
    // está calculado pero todavía no se ha convertido al espacio de salida.
    //opaques: #include <opaque_fragment>, estándar en MeshStandard/Physical
    const anchors = ['#include <opaque_fragment>', '#include <output_fragment>', '#include <tonemapping_fragment>'];
    const anchor = anchors.find((a) => sh.fragmentShader.includes(a));
    if (anchor) sh.fragmentShader = sh.fragmentShader.replace(anchor, APPLY_GLSL + '\n' + anchor);
  };
  m.customProgramCacheKey = () => prevKey() + '|refr3';
  m.needsUpdate = true;
  return m;
}

// Prepara un objeto (personaje, objeto del mundo, vista previa) para refractar.
// Los materiales se clonan para no afectar a otros objetos que usen el mismo modelo.
export function refractable(obj) {
  if (!obj || obj.userData?.refr) return obj.userData?.refr;
  let any = false;
  obj.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m?.userData?.refractCfg?.k > 0) any = true;
  });
  const state = { off: !any };
  Object.defineProperty(obj.userData, 'refr', { value: state, writable: true, configurable: true, enumerable: false });
  if (!any) return state;
  obj.traverse((o) => {
    if (!(o.isMesh || o.isSkinnedMesh) || o.userData.noRefract) return;
    const arr = Array.isArray(o.material) ? o.material : [o.material];
    let changed = false;
    const out = arr.map((m) => {
      if (!m?.userData?.refractCfg || !(m.userData.refractCfg.k > 0)) return m;
      const c = patch(cloneKeep(m));
      if (c === m) return m;
      changed = true;
      // se dibuja después del fondo opaco: así el framebuffer ya contiene lo que hay detrás
      c.transparent = true; c.depthWrite = false;
      return c;
    });
    if (!changed) return;
    o.material = Array.isArray(o.material) ? out : out[0];
    o.renderOrder = Math.max(o.renderOrder || 0, 12);
    const prev = o.onBeforeRender;
    o.onBeforeRender = function (renderer, ...rest) {
      try { prev?.call(this, renderer, ...rest); } catch { /* nada */ }
      ensureBg(renderer);
    };
  });
  return state;
}
