// Agua: capa propia sobre el terreno (cada casilla tiene fondo y nivel de agua), con olas,
// ondas físicas reales (simulación de la superficie), reflejos, transparencia, espuma y cascadas.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { waterQuality, getGraphics } from './Graphics.js';
import { MarineLife } from './MarineLife.js';

const STEP = 0.5;                 // HEIGHT_STEP del terreno
export const SURFACE_OFFSET = 0.15; // la superficie queda un poco por debajo del nivel de la casilla
const _wm4 = new THREE.Matrix4(), _wquat = new THREE.Quaternion(), _wsc = new THREE.Vector3(), _wpos = new THREE.Vector3();
const _wdir = new THREE.Vector3(), _wSky = new THREE.Color(), _wWhite = new THREE.Color('#ffffff');

export const WATER_DEFAULTS = {
  shallow: '#3fc6d4',   // color en la orilla
  deep: '#0b3a66',      // color en lo profundo
  opacity: 0.55,        // 0 = transparente, 1 = opaca
  clarity: 3,           // metros que se ve a través del agua
  waves: 0.4,           // tamaño de las olas (0 = quieta)
  waveSpeed: 1,
  ripples: 1,           // fuerza de las ondas al tocarla (0 = no reacciona)
  reflections: true,    // reflejos reales (más pesado)
  reflectStrength: 0.85,
  foam: true,
  falls: true,          // cascadas entre niveles distintos
  autoWalls: true,      // crear bordes para retener el agua al pintarla
  wind: 35,             // dirección del viento (grados): hacia dónde van las olas
  autoFlow: true,       // los ríos corren solos hacia donde cae el agua
  flowSpeed: 0.8,       // velocidad de la corriente (m/s)
  texture: null,        // id de imagen (asset) para el agua; null = la de por defecto
  textureScale: 0.15,
  textureStrength: 0.5,
  foamTexture: null,    // id de imagen para la espuma
  foamTextureScale: 0.4,
  // vida marina
  algae: 0.35,          // cantidad de algas (0 = ninguna)
  algaeImages: [],      // ids de imágenes (svg/png) propias; vacío = las de por defecto
  algaeHeight: 1,
  fish: 0.5,            // cantidad de peces
  fishSize: 1,
  fishColors: ['#f2a03d', '#5fb8e8', '#e8e3d0'],
  fishImage: null,      // id de imagen (svg/png) para peces planos; null = peces 3D
};

// ---------- Imágenes del proyecto (texturas de agua, espuma, algas, peces) ----------
let assetLoader = null;   // (id) => Promise<ArrayBuffer>
export function setWaterAssetLoader(fn) { assetLoader = fn; texCache.clear(); }
const texCache = new Map();
export function loadAssetTexture(world, id, { repeat = true } = {}) {
  if (!id) return Promise.resolve(null);
  const key = id + (repeat ? ':r' : '');
  if (texCache.has(key)) return texCache.get(key);
  const pr = (async () => {
    let buf = null;
    try {
      if (assetLoader) buf = await assetLoader(id);
      else { const { AssetStore } = await import('./AssetStore.js'); buf = await AssetStore.get(id); }
    } catch { buf = null; }
    if (!buf) return null;
    const meta = (world?.__assets || {})[id] || {};
    const isSvg = meta.ext === 'svg' || new TextDecoder().decode(new Uint8Array(buf.slice ? buf.slice(0, 200) : buf).subarray(0, 200)).includes('<svg');
    const url = URL.createObjectURL(new Blob([buf], { type: isSvg ? 'image/svg+xml' : 'image/png' }));
    return imageTexture(url, repeat);
  })();
  texCache.set(key, pr);
  return pr;
}
export function imageTexture(url, repeat = true) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      // las svg se pasan a un lienzo para que tengan buena resolución
      const c = document.createElement('canvas');
      const k = Math.min(1, 512 / Math.max(img.width || 256, img.height || 256));
      c.width = Math.max(32, Math.round((img.width || 256) * (img.width < 256 ? 2 : k)));
      c.height = Math.max(32, Math.round((img.height || 256) * (img.width < 256 ? 2 : k)));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      tex.userData.aspect = c.width / c.height;
      res(tex);
    };
    img.onerror = () => res(null);
    img.src = url;
  });
}

export const waterSettings = (world) => ({ ...WATER_DEFAULTS, ...(world.water || {}) });

export const LAVA_DEFAULTS = {
  hot: '#ffb21c',      // color de la lava más caliente (grietas)
  mid: '#ff4a0a',
  crust: '#2a0c06',    // costra enfriada
  glow: 1.6,           // brillo (con el posprocesado hace resplandor)
  crustAmount: 0.55,   // cuánta costra negra flota encima
  speed: 0.25,         // velocidad del flujo
  embers: true,        // chispas que suben
  bubbles: 1,          // burbujas que crecen y revientan
  bombs: 1,            // gotas de lava que salen disparadas de la fuente
  overflow: true,      // si sobrepasa el borde, cae y baja por la ladera (si no: se levantan bordes)
  coolTime: 25,        // segundos que tarda en enfriarse y solidificarse desde que sale
  flowSpeed: 0.8,      // velocidad de la colada (m/s): largo = enfriamiento × velocidad
};
export const lavaSettings = (world) => ({ ...LAVA_DEFAULTS, ...(world.lava || {}) });
export const isLava = (t) => hasWater(t) && t.lq === 'lava';
export const hasWater = (t) => !!t && t.w !== undefined && t.w !== null && t.w > t.h;
// Marea: desplazamiento (m) de toda el agua (no de la lava). Lo cambia la capa de agua activa.
export const tideState = { y: 0 };
export const waterBaseY = (t) => t.w * STEP - SURFACE_OFFSET;
export const waterY = (t) => t.w * STEP - SURFACE_OFFSET + (t.lq === 'lava' ? 0 : tideState.y);

// Convierte las casillas de agua antiguas (tipo "water", 0,6 m de fondo) en agua con fondo y nivel
export function normalizeWater(world, depthSteps = 4) {
  for (const t of world.tiles) {
    if (!t) continue;
    if (t.t === 'water') {
      t.w = t.h;
      t.h = Math.max(-20, t.h - depthSteps);
      t.t = 'sand';
      t.m = 'block';
      delete t.lq;
    }
    if (t.t === 'lava') {
      t.w = t.h;
      t.h = Math.max(-20, t.h - 2);
      t.t = 'volcanic';
      t.m = 'block';
      t.lq = 'lava';
    }
    if (t.w !== undefined && t.w !== null && !(t.w > t.h)) { delete t.w; delete t.lq; }
  }
}

// ======================= Simulación de ondas (ecuación de ondas en una rejilla que sigue a la cámara) =======================
class RippleSim {
  constructor(n = 128, cell = 0.5, float = false) {
    this.n = n; this.cell = cell; this.size = n * cell; this.float = float;
    this.a = new Float32Array(n * n); this.b = new Float32Array(n * n);
    this.f = new Float32Array(n * n);   // espuma (0..1.5): la crean los choques y las crestas, se deshace sola
    this.cx = 0; this.cz = 0;   // esquina (múltiplo de cell)
    // ecuación de ondas: velocidad real de las ondas pequeñas (~1,3 m/s) y se apagan en pocos metros
    this.rate = 30;
    this.speed = 1.3;
    this.alpha = Math.min(0.45, (this.speed / this.rate / cell) ** 2);
    this.damp = Math.exp(-1.1 / this.rate);
    // textura RG: R = altura de las ondas, G = espuma
    this.half = float ? null : new Uint16Array(n * n * 2);
    this.tex = float ? new THREE.DataTexture(new Float32Array(n * n * 2), n, n, THREE.RGFormat, THREE.FloatType) : new THREE.DataTexture(this.half, n, n, THREE.RGFormat, THREE.HalfFloatType);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.needsUpdate = true;
    this.rect = new THREE.Vector4(0, 0, this.size, 1);
    this.acc = 0;
    this.active = 0;
  }

  // mueve la ventana para que (x, z) quede en el centro; desplaza el contenido
  follow(x, z) {
    const c = this.cell, n = this.n;
    const nx = Math.round((x - this.size / 2) / c) * c, nz = Math.round((z - this.size / 2) / c) * c;
    const dx = Math.round((nx - this.cx) / c), dz = Math.round((nz - this.cz) / c);
    if (Math.abs(dx) < 8 && Math.abs(dz) < 8) return;
    const shift = (arr) => {
      const out = new Float32Array(n * n);
      for (let j = 0; j < n; j++) {
        const sj = j + dz;
        if (sj < 0 || sj >= n) continue;
        for (let i = 0; i < n; i++) { const si = i + dx; if (si >= 0 && si < n) out[j * n + i] = arr[sj * n + si]; }
      }
      return out;
    };
    this.a = shift(this.a); this.b = shift(this.b); this.f = shift(this.f);
    this.cx += dx * c; this.cz += dz * c;
    this.rect.set(this.cx, this.cz, this.size, 1);
  }

  // empuja la superficie hacia abajo en un círculo (radio en metros)
  disturb(x, z, r, amount) {
    const c = this.cell, n = this.n;
    const ci = (x - this.cx) / c, cj = (z - this.cz) / c, rr = Math.max(1, r / c);
    const i0 = Math.max(1, Math.floor(ci - rr)), i1 = Math.min(n - 2, Math.ceil(ci + rr));
    const j0 = Math.max(1, Math.floor(cj - rr)), j1 = Math.min(n - 2, Math.ceil(cj + rr));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(i - ci, j - cj) / rr;
      if (d < 1) this.a[j * n + i] -= amount * (0.5 + 0.5 * Math.cos(d * Math.PI));
    }
    this.active = 4;
  }

  // la espuma se pinta en una elipse (rx, rz en metros)
  addFoam(x, z, rx, rz, amount) {
    const c = this.cell, n = this.n;
    const ci = (x - this.cx) / c, cj = (z - this.cz) / c, ri = Math.max(1, rx / c), rj = Math.max(1, rz / c);
    const i0 = Math.max(1, Math.floor(ci - ri)), i1 = Math.min(n - 2, Math.ceil(ci + ri));
    const j0 = Math.max(1, Math.floor(cj - rj)), j1 = Math.min(n - 2, Math.ceil(cj + rj));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i - ci) / ri, (j - cj) / rj);
      if (d < 1) { const k = j * n + i; this.f[k] = Math.min(1.5, this.f[k] + amount * (1 - d * d)); }
    }
    this.active = 4;
  }

  // hundimiento con la forma aproximada del objeto (elipse)
  disturbEllipse(x, z, rx, rz, amount) {
    const c = this.cell, n = this.n;
    const ci = (x - this.cx) / c, cj = (z - this.cz) / c, ri = Math.max(1, rx / c), rj = Math.max(1, rz / c);
    const i0 = Math.max(1, Math.floor(ci - ri)), i1 = Math.min(n - 2, Math.ceil(ci + ri));
    const j0 = Math.max(1, Math.floor(cj - rj)), j1 = Math.min(n - 2, Math.ceil(cj + rj));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i - ci) / ri, (j - cj) / rj);
      if (d < 1) this.a[j * n + i] -= amount * (0.5 + 0.5 * Math.cos(d * Math.PI));
    }
    this.active = 4;
  }

  step(dt) {
    if (this.active <= 0) return false;
    this.acc += Math.min(dt, 0.1);
    const h = 1 / this.rate;
    let stepped = false;
    while (this.acc >= h) {
      this.acc -= h;
      const n = this.n, a = this.a, b = this.b, al = this.alpha, dmp = this.damp;
      for (let j = 1; j < n - 1; j++) {
        const row = j * n;
        for (let i = 1; i < n - 1; i++) {
          const k = row + i;
          const ak = a[k];
          b[k] = (2 * ak - b[k] + al * (a[k - 1] + a[k + 1] + a[k - n] + a[k + n] - 4 * ak)) * dmp;
        }
      }
      this.a = b; this.b = a;
      // espuma: nace en las crestas fuertes y se deshace poco a poco (se abre en encaje)
      {
        const n = this.n, A = this.a, F = this.f, dec = Math.exp(-0.3 * h);
        for (let k = n; k < n * n - n; k++) {
          const av = A[k] < 0 ? -A[k] : A[k];
          let v = F[k] * dec;
          if (av > 0.05) v += (av - 0.05) * 1.2 * h * 8;
          F[k] = v > 1.5 ? 1.5 : v;
        }
        // se extiende un poco con el agua
        if ((this._fs = (this._fs || 0) + 1) % 6 === 0) {
          for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
            const k = j * n + i;
            F[k] = F[k] * 0.84 + (F[k - 1] + F[k + 1] + F[k - n] + F[k + n]) * 0.04;
          }
        }
      }
      stepped = true;
    }
    if (stepped) {
      let max = 0, fmax = 0;
      const a = this.a, F = this.f, half = this.half;
      if (this.float) {
        const D = this.tex.image.data;
        for (let k = 0; k < a.length; k++) { D[k * 2] = a[k]; D[k * 2 + 1] = F[k]; }
        for (let k = 0; k < a.length; k += 3) { const av = a[k] < 0 ? -a[k] : a[k]; if (av > max) max = av; if (F[k] > fmax) fmax = F[k]; }
      } else {
        const toH = THREE.DataUtils.toHalfFloat;
        for (let k = 0; k < a.length; k++) { const v = a[k]; half[k * 2] = toH(v); half[k * 2 + 1] = toH(F[k]); const av = v < 0 ? -v : v; if (av > max) max = av; if (F[k] > fmax) fmax = F[k]; }
      }
      this.tex.needsUpdate = true;
      if (max < 0.0008 && fmax < 0.01) this.active -= dt; else this.active = 4;
    }
    return stepped;
  }
}

// ======================= Shaders =======================
const NOISE = /* glsl */`
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  // olas: suma de ondas en varias direcciones
  float waveH(vec2 p, float t) {
    float h = 0.0;
    h += sin(dot(p, vec2(0.36, 0.18)) + t * 1.1) * 0.50;
    h += sin(dot(p, vec2(-0.21, 0.42)) + t * 1.4) * 0.32;
    h += sin(dot(p, vec2(0.71, -0.53)) + t * 2.1) * 0.16;
    h += sin(dot(p, vec2(-1.30, -0.90)) + t * 2.9) * 0.07;
    return h;
  }
`;

// Olas de viento con la dispersión real del agua (las largas van más rápido: w = sqrt(g·k))
const WAVES = /* glsl */`
  uniform vec2 uWind;
  // devuelve (altura, pendiente x, pendiente z) de una ola
  vec3 gwave(vec2 p, float t, vec2 dir, float lambda, float steep) {
    float k = 6.2831853 / lambda, w = sqrt(9.81 * k);
    float ph = k * dot(dir, p) - w * t;
    return vec3(steep / k * sin(ph), steep * cos(ph) * dir);
  }
  vec2 rot(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
  float gDist = 0.0;   // distancia a la cámara: las olas diminutas se apagan a lo lejos (sin parpadeo)
  // oleaje largo (mueve los vértices)
  vec3 swell(vec2 p, float t, float waves) {
    vec3 h = vec3(0.0);
    h += gwave(p, t, uWind, 9.0, 0.05 * waves);
    h += gwave(p, t, rot(uWind, 0.55), 5.3, 0.045 * waves);
    h += gwave(p, t, rot(uWind, -0.7), 3.4, 0.04 * waves);
    return h;
  }
  // rizado del viento: muchas olas cortas en direcciones parecidas al viento
  vec2 ripplesSlope(vec2 p, float t, float waves) {
    vec2 sl = vec2(0.0);
    float lambda = 2.6;
    for (int i = 0; i < WAVE_N; i++) {
      float fi = float(i);
      float a = (fract(sin(fi * 12.9898) * 43758.5453) - 0.5) * 2.2;
      float st = (0.10 + 0.06 * fract(sin(fi * 78.233) * 12345.678)) * (0.25 + waves);
      st *= clamp(lambda / (gDist * 0.01 + 0.001) - 0.5, 0.0, 1.0);
      sl += gwave(p, t, rot(uWind, a), lambda, st).yz;
      lambda *= 0.74;
    }
    return sl;
  }
`;

const WATER_VS = /* glsl */`
  uniform float uTime, uWaves, uSpeed, uSimOn, uTide;
  uniform sampler2D uSim; uniform vec4 uSimRect;
  attribute float aDepth; attribute float aFoam; attribute vec2 aFlow; attribute float aShore; attribute float aOpen; attribute vec4 aRect;
  varying vec4 vRect;
  varying vec3 vWorld; varying float vDepth; varying float vFoam; varying vec2 vSimUv; varying float vSim; varying vec3 vFlat; varying float vWave; varying float vSimFoam; varying vec2 vFlow; varying float vShore; varying float vOpen;
  ${NOISE}
  ${WAVES}
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vFlat = wp.xyz;
    float t = uTime * uSpeed;
    float d = aDepth + uTide;
    // el oleaje crece con la profundidad (en la orilla casi no hay)
    float k = clamp(d / 2.5, 0.08, 1.0) * clamp(aShore / 1.5, 0.15, 1.0) * aOpen;   // sin oleaje en ríos
    #if WATER_Q == 0
      // calidad baja: superficie plana (el movimiento lo hacen las texturas)
      vec3 sw = vec3(0.0);
      vSimUv = vec2(0.0); vSim = 0.0; vSimFoam = 0.0;
    #else
    vec3 sw = swell(wp.xz, t, uWaves) * k;
    vSimUv = (wp.xz - uSimRect.xy) / uSimRect.z;
    float edge = smoothstep(0.0, 0.08, vSimUv.x) * smoothstep(1.0, 0.92, vSimUv.x) * smoothstep(0.0, 0.08, vSimUv.y) * smoothstep(1.0, 0.92, vSimUv.y);
    vec2 sm = texture2D(uSim, vSimUv).rg;
    vSim = uSimOn * sm.r * edge;
    vSimFoam = uSimOn * sm.g * edge;
    #endif
    vWave = sw.x / max(0.02, 0.12 * uWaves + 0.001);
    wp.y += sw.x + vSim * clamp(d * 3.0, 0.0, 1.0);
    vWorld = wp.xyz; vDepth = d; vFoam = aFoam; vFlow = aFlow; vShore = aShore; vOpen = aOpen; vRect = aRect;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const WATER_FS = /* glsl */`
  uniform float uTime, uWaves, uSpeed, uOpacity, uClarity, uReflOn, uReflStr, uFoamOn, uSimOn, uRipples, uSimCell;
  uniform vec3 uShallow, uDeep, uSunDir, uSunColor, uSky, uHorizon;
  uniform sampler2D uSim; uniform vec4 uSimRect; uniform float uSimTexel;
  uniform sampler2D tReflect; uniform mat4 uTexMatrix; uniform mat4 uReflInv;
  uniform sampler2D tWaterTex; uniform float uTexOn, uTexScale, uTexStr;
  uniform sampler2D tFoamTex; uniform float uFoamTexOn, uFoamTexScale;
  uniform sampler2D tWaveNormal, tFoamDef, tTerrH; uniform vec4 uTerrRect;
  varying vec4 vRect;
  float terrH(vec2 p) { return texture2D(tTerrH, (p - uTerrRect.xy) / uTerrRect.z).r; }
  varying vec3 vWorld; varying float vDepth; varying float vFoam; varying vec2 vSimUv; varying float vSim; varying vec3 vFlat; varying float vWave; varying float vSimFoam; varying vec2 vFlow; varying float vShore; varying float vOpen;
  ${NOISE}
  ${WAVES}
  float cells(vec2 p, float tt) {
    vec2 i = floor(p), f = fract(p); float d = 1.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(hash21(i + g), hash21(i + g + 17.3));
      o = 0.5 + 0.45 * sin(tt + 6.2831 * o);
      d = min(d, length(g + o - f));
    }
    return d;
  }
  // espuma: densa donde hay mucha, en encaje y burbujas al deshacerse (o la textura del usuario)
  float foamPattern(vec2 p, float amount, float t) {
    if (amount <= 0.01) return 0.0;
    float lace;
    if (uFoamTexOn > 0.5) {
      lace = 1.0 - dot(texture2D(tFoamTex, p * uFoamTexScale).rgb, vec3(0.333)) * 0.9
           - dot(texture2D(tFoamTex, p * uFoamTexScale * 2.7 + 0.37).rgb, vec3(0.333)) * 0.25;
      lace = 1.0 - lace;
    } else {
    #if WATER_Q >= 2
      float c1 = cells(p * 1.6 + vec2(t * 0.05, -t * 0.04), t * 0.5);
      float c2 = cells(p * 4.3 - vec2(t * 0.08, t * 0.06), t * 0.7);
      lace = c1 * 0.65 + c2 * 0.45;
    #else
      lace = vnoise(p * 3.0 + t * 0.2) * 0.6 + vnoise(p * 8.0 - t * 0.3) * 0.4;
    #endif
    }
    float bubbles = vnoise(p * 16.0 + t * 0.3);
    float f = smoothstep(0.97 - amount * 0.85, 1.12 - amount * 0.75, lace + amount * 0.4) * smoothstep(0.02, 0.15, amount);
    f *= 0.75 + bubbles * 0.35;
    return clamp(f + smoothstep(1.2, 1.6, amount) * 0.35, 0.0, 1.0);
  }
  // pendiente de las olas cortas, arrastradas por la corriente (dos fases que se mezclan)
  vec2 flowSlope(vec2 p, float t, float waves, out vec2 off) {
    float fl = length(vFlow);
    off = vec2(0.0);
    if (fl < 0.02) return ripplesSlope(p, t, waves * max(vOpen, 0.06));
    float P = 2.4;
    float ph0 = fract(t / P), ph1 = fract(t / P + 0.5);
    float wgt = abs(ph0 * 2.0 - 1.0);
    vec2 o0 = vFlow * ph0 * P, o1 = vFlow * ph1 * P;
    off = mix(o0, o1, wgt);
    // en un río las ondas son más pequeñas y revueltas
    float wv = waves * 0.6 * vOpen + fl * 0.4;   // en los ríos el rizado lo hace la corriente, no el viento
    return mix(ripplesSlope(p - o0, t, wv), ripplesSlope(p - o1 + 7.3, t, wv), wgt);
  }
  #include <fog_pars_fragment>
  void main() {
    #if WATER_STILL
      float t = 0.0;   // calidad mínima: agua quieta
    #else
    float t = uTime * uSpeed;
    #endif
    // fuera de su casilla (bajo la pared/orilla): solo hasta tocar el terreno; si por el camino el
    // terreno sube por encima del agua (pared, borde) lo de detrás no se dibuja: no se sale nunca
    {
      vec2 ep = clamp(vFlat.xz, vRect.xy, vRect.zw);
      if (distance(vFlat.xz, ep) > 0.001) {
        for (int i = 1; i <= 5; i++) if (terrH(mix(ep, vFlat.xz, float(i) / 5.0)) > vFlat.y + 0.01) discard;
      }
    }
    gDist = length(cameraPosition - vWorld);
    float dpt = max(vDepth, 0.0);
    float shoreK = clamp(dpt / 1.5, 0.25, 1.0);
    // pendiente: oleaje + rizado del viento (con corriente) + ondas de la simulación
    vec2 off = vec2(0.0);
    #if WATER_Q == 0
      // calidad baja: dos texturas de ondas que se desplazan (con el viento o con la corriente del río)
      float fl0 = length(vFlow);
      vec2 drift = fl0 > 0.02 ? -vFlow * 0.35 : uWind * 0.05;
      vec2 n1 = texture2D(tWaveNormal, vFlat.xz * 0.11 + drift * t + vec2(t * 0.01, 0.0)).xy * 2.0 - 1.0;
      vec2 n2 = texture2D(tWaveNormal, vFlat.xz * 0.27 + drift * t * 1.6 - vec2(0.0, t * 0.017)).xy * 2.0 - 1.0;
      vec2 sl = (n1 + n2 * 0.7) * (0.06 + uWaves * 0.16 * max(vOpen, 0.25) + fl0 * 0.08) * shoreK;
    #else
    vec2 sl = swell(vFlat.xz, t, uWaves).yz * clamp(dpt / 2.5, 0.08, 1.0) * vOpen + flowSlope(vFlat.xz, t, uWaves, off) * shoreK;
    #endif
    if (uSimOn > 0.5) {
      float px = uSimTexel;
      float sx = texture2D(uSim, vSimUv + vec2(px, 0.0)).r - texture2D(uSim, vSimUv - vec2(px, 0.0)).r;
      float sz = texture2D(uSim, vSimUv + vec2(0.0, px)).r - texture2D(uSim, vSimUv - vec2(0.0, px)).r;
      sl += vec2(sx, sz) / (2.0 * uSimCell) * 1.6 * uRipples;
    }
    // textura del agua (opcional): da color y relieve
    vec3 texCol = vec3(1.0);
    if (uTexOn > 0.5) {
      vec2 tu = (vFlat.xz - off) * uTexScale + vec2(t * 0.01, t * 0.007);
      float l0 = dot(texture2D(tWaterTex, tu).rgb, vec3(0.333));
      float lx = dot(texture2D(tWaterTex, tu + vec2(0.004, 0.0)).rgb, vec3(0.333));
      float lz = dot(texture2D(tWaterTex, tu + vec2(0.0, 0.004)).rgb, vec3(0.333));
      sl += vec2(lx - l0, lz - l0) * 30.0 * uTexStr;
      texCol = mix(vec3(1.0), texture2D(tWaterTex, tu).rgb * 1.6, uTexStr * 0.6);
    }
    vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));
    vec3 V = normalize(cameraPosition - vWorld);
    bool below = !gl_FrontFacing;
    if (below) n = -n;
    float ndv = max(dot(n, V), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    // color según la profundidad
    float deep = 1.0 - exp(-dpt / max(uClarity, 0.1));
    vec3 body = mix(uShallow, uDeep, deep) * texCol;
    // reflejo
    vec3 R = reflect(-V, n);
    vec3 refl = mix(uHorizon, uSky, clamp(R.y * 1.6, 0.0, 1.0));
    if (uReflOn > 0.5 && !below) {
      vec4 rc = uTexMatrix * uReflInv * vec4(vFlat, 1.0);
      vec2 ruv = rc.xy / rc.w + n.xz * 0.04;
      refl = mix(refl, texture2D(tReflect, ruv).rgb, 0.9);
    }
    vec3 col = mix(body, refl, clamp(fres * uReflStr + 0.04, 0.0, 1.0));
    // brillo del sol (más fino cuanto más calidad)
    vec3 H = normalize(uSunDir + V);
    float nh = max(dot(n, H), 0.0);
    col += uSunColor * pow(nh, 600.0) * 4.0;
    col += uSunColor * pow(nh, 90.0) * 0.35;
    #if WATER_Q >= 2
      // luz que atraviesa las crestas
      float sss = pow(max(dot(V, -uSunDir), 0.0), 3.0) * clamp(vWave * 0.5 + 0.5, 0.0, 1.0);
      col += uShallow * sss * 0.5 * (1.0 - deep * 0.5);
    #endif
    // espuma: orilla, cascadas, corrientes y choques
    float foam = 0.0;
    #if WATER_STILL
    // calidad mínima: espuma de la orilla con una textura (sin cálculos de ruido)
    if (uFoamOn > 0.5) {
      float ftex = uFoamTexOn > 0.5 ? dot(texture2D(tFoamTex, vFlat.xz * uFoamTexScale).rgb, vec3(0.333)) : texture2D(tFoamDef, vFlat.xz * 0.3).r;
      float edge = smoothstep(0.6, 0.0, vShore);
      foam = smoothstep(0.75, 1.0, ftex + edge * 0.35) * edge * 0.85 + smoothstep(0.1, 0.0, vShore) * 0.6;
      foam = max(foam, smoothstep(0.45, 1.0, vFoam) * smoothstep(0.35, 0.9, ftex) * 0.9);   // solo al pie de la cascada
    }
    if (false) {
    #else
    if (uFoamOn > 0.5) {
    #endif
      vec2 fp = vFlat.xz - off;
      // orilla: una línea de espuma pegada a la tierra que va y viene,
      // y olas que llegan en filas y rompen en espuma al acercarse
      float sd = vShore + (vnoise(vFlat.xz * 0.7) - 0.5) * 0.5;
      float surge = 0.5 + 0.5 * sin(t * 0.9 + vnoise(vFlat.xz * 0.15) * 6.0);
      float edgeLine = smoothstep(0.28 + surge * 0.45 * vOpen, 0.0, sd);
      float ph = sd * 2.6 + t * 1.7 + vnoise(vFlat.xz * 0.35) * 2.5;
      float rows = smoothstep(0.72, 0.98, sin(ph) * 0.5 + 0.5) * smoothstep(3.2, 0.4, sd) * (0.45 + uWaves * 0.8) * vOpen;   // olas que rompen: solo en agua abierta
      float shallow = smoothstep(0.35, 0.0, dpt) * 0.7;
      float shore = max(max(edgeLine * 1.15, rows * 0.85), shallow);
      foam = max(foam, foamPattern(fp, shore, t));
      // borde fino y brillante justo en la tierra
      foam = max(foam, smoothstep(0.12, 0.0, sd) * 0.85);
      foam = max(foam, foamPattern(fp * 1.3, vFoam * 1.3, t * 1.6));
      float fl = length(vFlow);
      foam = max(foam, foamPattern(fp * 0.8, smoothstep(0.6, 2.5, fl) * 0.5 * (0.5 + vnoise(fp * 0.4)), t));
      foam = max(foam, foamPattern(vFlat.xz, vSimFoam * uRipples, t));
    }
    vec3 foamCol = mix(vec3(0.78, 0.86, 0.9), vec3(1.0), smoothstep(0.2, 0.9, foam)) * (0.78 + max(dot(n, uSunDir), 0.0) * 0.2);
    col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.92);
    float alpha = clamp(mix(uOpacity, 1.0, deep * 0.85) + fres * 0.3 + foam, 0.0, 1.0);
    // vista desde debajo del agua: ventana de luz arriba y reflejo total en los lados
    if (below) {
      float win = smoothstep(0.55, 0.85, ndv);
      col = mix(uDeep * 0.7 + uShallow * 0.25, uSky * 0.9 + uShallow * 0.2, win) + uSunColor * pow(nh, 40.0) * 0.6;
      alpha = 0.9;
    }
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const FALL_VS = /* glsl */`
  attribute float aT;
  varying vec2 vUv; varying float vT; varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv; vT = aT;
    vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const FALL_FS = /* glsl */`
  uniform float uTime, uOpacity; uniform vec3 uShallow, uSunColor;
  varying vec2 vUv; varying float vT; varying vec3 vWorld;
  ${NOISE}
  #include <fog_pars_fragment>
  void main() {
    float s1 = vnoise(vec2(vUv.x * 9.0, vUv.y * 2.0 - uTime * 3.2));
    float s2 = vnoise(vec2(vUv.x * 23.0 + 3.1, vUv.y * 4.0 - uTime * 4.5));
    float streak = smoothstep(0.35, 0.9, s1 * 0.6 + s2 * 0.5);
    vec3 col = mix(uShallow * 1.1, vec3(0.96, 0.99, 1.0), clamp(streak + vT * 0.55, 0.0, 1.0));
    col += uSunColor * 0.08;
    float alpha = clamp(mix(max(uOpacity, 0.45), 0.95, streak) + vT * 0.3, 0.0, 1.0);
    alpha *= smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;
// espuma/vapor en la base de las cascadas
const SPRAY_VS = /* glsl */`
  uniform float uTime; attribute float aSeed; attribute float aPow;
  varying float vA;
  #include <fog_pars_vertex>
  void main() {
    float life = fract(uTime * 0.7 + aSeed);
    vec3 p = position;
    float ang = aSeed * 43.0;
    p.x += cos(ang) * life * 1.4 * aPow; p.z += sin(ang) * life * 1.4 * aPow;
    p.y += sin(life * 3.14159) * 1.3 * aPow;
    vA = (1.0 - life) * 0.75;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = (40.0 + 60.0 * life) * aPow / max(1.0, -mvPosition.z) * 6.0;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const SPRAY_FS = /* glsl */`
  varying float vA;
  #include <fog_pars_fragment>
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = smoothstep(0.5, 0.1, length(c)) * vA;
    gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), a);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// ---------- Lava ----------
// burbujas: crecen como una cúpula y revientan en un anillo incandescente
const LAVA_BUBBLES = /* glsl */`
  vec2 lavaBubbles(vec2 p, float t, float amount) {
    vec2 g = p * 0.9; vec2 id = floor(g), f = fract(g) - 0.5;
    float rnd = hash21(id);
    if (rnd > 0.25 + 0.4 * amount) return vec2(0.0);
    vec2 c = (vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5) * 0.45;
    float per = 2.2 + rnd * 4.5;
    float ph = fract(t / per + rnd * 13.0);
    float R = 0.06 + ph * 0.26 * (0.6 + hash21(id + 1.7));
    float d = length(f - c);
    float dome = ph < 0.86 ? smoothstep(R, 0.0, d) : 0.0;
    float k = (ph - 0.86) / 0.14;
    float ring = ph >= 0.86 ? smoothstep(0.06, 0.0, abs(d - R * (1.0 + k * 1.6) + (vnoise((f - c) * 14.0 + id * 3.0) - 0.5) * 0.08)) * (1.0 - k) : 0.0;
    ring *= 0.35 + 0.65 * vnoise((f - c) * 9.0 + id);   // salpicadura irregular, no un aro perfecto
    return vec2(dome, ring);
  }
`;
const LAVA_VS = /* glsl */`
  uniform float uTime, uSpeed, uBubbles;
  attribute float aDepth;
  varying vec3 vFlat; varying float vDepth;
  ${NOISE}
  ${LAVA_BUBBLES}
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vFlat = wp.xyz; vDepth = aDepth;
    // burbujeo lento + cúpulas de las burbujas
    float b = vnoise(wp.xz * 0.6 + uTime * uSpeed * 0.8) * vnoise(wp.xz * 1.7 - uTime * uSpeed);
    wp.y += (b - 0.25) * 0.12 * clamp(aDepth, 0.0, 1.0);
    wp.y += lavaBubbles(wp.xz, uTime, uBubbles).x * 0.14 * uBubbles;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const LAVA_FS = /* glsl */`
  uniform float uTime, uSpeed, uGlow, uCrust, uBubbles;
  uniform vec3 uHot, uMid, uCrustCol;
  varying vec3 vFlat; varying float vDepth;
  ${NOISE}
  ${LAVA_BUBBLES}
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
  #include <fog_pars_fragment>
  void main() {
    float t = uTime * uSpeed;
    vec2 p = vFlat.xz * 0.35;
    // la lava fluye: el dominio se deforma con ruido
    vec2 w = vec2(fbm(p + vec2(t * 0.6, t * 0.2)), fbm(p + vec2(5.2 - t * 0.3, 1.3 + t * 0.5)));
    float h = fbm(p * 1.6 + w * 2.2 + t * 0.15);
    float cracks = smoothstep(0.30, 0.62, h);
    float crust = smoothstep(1.0 - uCrust, 1.0 - uCrust + 0.25, fbm(p * 2.4 - w * 1.5 + 3.0));
    vec3 col = mix(uMid, uHot, cracks);
    col = mix(col, uCrustCol, crust * (1.0 - cracks * 0.7));
    float heat = (1.0 - crust * 0.85) * (0.6 + cracks * 0.9);
    // borde más caliente donde la lava es poco profunda
    heat += smoothstep(0.6, 0.0, vDepth) * 0.35;
    col *= mix(1.0, uGlow * 1.6, heat);
    // burbujas: cúpula de piel oscura y brillante, y al reventar un anillo de lava viva
    vec2 bb = lavaBubbles(vFlat.xz, uTime, uBubbles) * uBubbles;
    col = mix(col, uCrustCol * 1.6 + uMid * 0.25, bb.x * 0.55);
    col += uHot * uGlow * 2.4 * (bb.y + smoothstep(0.6, 0.95, bb.x) * 0.6);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;
// Colada de lava: baja por la ladera, se va enfriando y al final es roca
const LAVAFLOW_VS = /* glsl */`
  uniform float uTime, uBubbles;
  attribute float aU; attribute float aD; attribute float aT; attribute vec2 aDir;
  varying float vU; varying float vD; varying float vT; varying vec2 vDir; varying vec3 vW;
  ${NOISE}
  ${LAVA_BUBBLES}
  #include <fog_pars_vertex>
  void main() {
    vU = aU; vD = aD; vT = aT; vDir = aDir;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // en la parte caliente y gruesa también burbujea
    float hot = 1.0 - smoothstep(0.1, 0.6, aU);
    wp.y += lavaBubbles(wp.xz, uTime, uBubbles).x * 0.1 * hot * smoothstep(0.05, 0.25, aT) * uBubbles;
    vW = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const LAVAFLOW_FS = /* glsl */`
  uniform float uTime, uGlow, uCrust, uFlowSpd, uFront, uBubbles;
  uniform vec3 uHot, uMid, uCrustCol;
  varying float vU; varying float vD; varying float vT; varying vec2 vDir; varying vec3 vW;
  ${NOISE}
  ${LAVA_BUBBLES}
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
  float lavaN(vec2 p) { vec2 w = vec2(fbm(p + 1.3), fbm(p + vec2(4.1, 2.7))); return fbm(p * 1.4 + w * 1.8); }
  #include <fog_pars_fragment>
  void main() {
    if (vD > uFront) discard;
    float heat = 1.0 - smoothstep(0.1, 0.8, vU);
    // la superficie corre ladera abajo: dos fases que se mezclan (sin estirarse)
    float P = 4.0, t = uTime * uFlowSpd * (0.25 + heat);
    float ph0 = fract(uTime / P), ph1 = fract(uTime / P + 0.5), wgt = abs(ph0 * 2.0 - 1.0);
    vec2 dir = length(vDir) > 0.01 ? normalize(vDir) : vec2(0.0, 1.0);
    vec2 base = vW.xz * 0.55;
    float n = mix(lavaN(base - dir * ph0 * P * uFlowSpd * (0.25 + heat) * 0.55), lavaN(base - dir * ph1 * P * uFlowSpd * (0.25 + heat) * 0.55 + 5.3), wgt);
    float cracks = smoothstep(0.32, 0.62, n);
    vec3 hot = mix(uMid, uHot, cracks) * mix(1.0, uGlow * 1.6, heat);
    float ck = clamp(uCrust + (1.0 - heat) * 1.3, 0.0, 1.0);
    float crust = smoothstep(1.0 - ck, 1.0 - ck + 0.22, fbm(vW.xz * 1.2 + 3.0));
    // los bordes (donde es fina) se enfrían antes y forman costra
    crust = max(crust, smoothstep(0.12, 0.0, vT) * 0.85);
    vec3 col = mix(hot, uCrustCol * (0.8 + cracks * 0.6 * heat), crust);
    // burbujas en lo caliente y grueso
    vec2 bb = lavaBubbles(vW.xz, uTime, uBubbles) * uBubbles * heat * smoothstep(0.05, 0.25, vT);
    col = mix(col, uCrustCol * 1.6 + uMid * 0.25, bb.x * 0.55);
    col += uHot * uGlow * 2.4 * (bb.y + smoothstep(0.6, 0.95, bb.x) * 0.6);
    // al final: roca volcánica ya sólida
    float solid = smoothstep(0.72, 1.0, vU);
    vec3 rock = vec3(0.13, 0.11, 0.105) * (0.65 + 0.7 * vnoise(vW.xz * 2.7)) + uMid * 0.05 * (1.0 - solid);
    col = mix(col, rock, solid);
    // el frente que avanza brilla
    col += uHot * smoothstep(1.2, 0.0, uFront - vD) * 0.8 * heat;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// gotas y bombas de lava (vuelan, caen y se enfrían en el suelo)
const LAVADROP_VS = /* glsl */`
  uniform float uScale;
  attribute float aSize; attribute float aHeat;
  varying float vHeat;
  #include <fog_pars_vertex>
  void main() {
    vHeat = aHeat;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = max(1.5, aSize * uScale * projectionMatrix[1][1] / max(0.3, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const LAVADROP_FS = /* glsl */`
  uniform vec3 uHot, uMid, uCrustCol; uniform float uGlow;
  varying float vHeat;
  #include <fog_pars_fragment>
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0 || vHeat < -0.5) discard;
    float h = clamp(vHeat, 0.0, 1.0);
    vec3 hot = mix(uMid, uHot, smoothstep(0.6, 0.0, d)) * mix(1.0, uGlow * 2.2, h);
    vec3 col = mix(uCrustCol * 0.6 + vec3(0.05), hot, smoothstep(0.0, 0.35, h));
    gl_FragColor = vec4(col, smoothstep(1.0, 0.75, d));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const LAVAFALL_FS = /* glsl */`
  uniform float uTime, uGlow; uniform vec3 uHot, uMid, uCrustCol;
  varying vec2 vUv; varying float vT; varying vec3 vWorld;
  ${NOISE}
  #include <fog_pars_fragment>
  void main() {
    float s1 = vnoise(vec2(vUv.x * 7.0, vUv.y * 1.5 - uTime * 0.9));
    float s2 = vnoise(vec2(vUv.x * 17.0 + 2.0, vUv.y * 3.0 - uTime * 1.4));
    float hot = smoothstep(0.35, 0.8, s1 * 0.6 + s2 * 0.5);
    vec3 col = mix(uCrustCol * 1.5, mix(uMid, uHot, hot), 0.35 + hot * 0.65) * mix(1.0, uGlow * 1.5, hot);
    float a = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;
// chispas de la lava (suben y se apagan)
const EMBER_VS = /* glsl */`
  uniform float uTime; attribute float aSeed;
  varying float vA;
  #include <fog_pars_vertex>
  void main() {
    float life = fract(uTime * 0.25 + aSeed);
    vec3 p = position;
    p.y += life * 3.5;
    p.x += sin(aSeed * 40.0 + life * 6.0) * 0.4 * life;
    p.z += cos(aSeed * 31.0 + life * 5.0) * 0.4 * life;
    vA = sin(life * 3.14159);
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = 26.0 / max(1.0, -mvPosition.z) * 6.0 * (1.0 - life * 0.6);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const EMBER_FS = /* glsl */`
  uniform vec3 uHot; uniform float uGlow; varying float vA;
  #include <fog_pars_fragment>
  void main() {
    float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vA;
    gl_FragColor = vec4(uHot * uGlow * 2.0, a);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Textura de ondas (normales) para la calidad baja: se genera una vez y se repite sin cortes
let _waveNormal = null;
function waveNormalTexture() {
  if (_waveNormal) return _waveNormal;
  const N = 128, H = new Float32Array(N * N);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const waves = Array.from({ length: 14 }, () => ({ fx: Math.round((rnd() - 0.5) * 12), fz: Math.round((rnd() - 0.5) * 12), ph: rnd() * 6.283, a: 0.4 + rnd() }));
  for (const w of waves) { if (!w.fx && !w.fz) w.fx = 1; w.a /= Math.hypot(w.fx, w.fz); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let h = 0;
    for (const w of waves) h += w.a * Math.sin(((w.fx * i + w.fz * j) / N) * 6.283 + w.ph);
    H[j * N + i] = h;
  }
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = H[j * N + ((i + 1) % N)] - H[j * N + ((i + N - 1) % N)], dz = H[((j + 1) % N) * N + i] - H[((j + N - 1) % N) * N + i];
    const k = (j * N + i) * 4;
    data[k] = Math.max(0, Math.min(255, 128 + dx * 40)); data[k + 1] = Math.max(0, Math.min(255, 128 + dz * 40)); data[k + 2] = 255; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return (_waveNormal = t);
}

// Espuma por defecto para la calidad mínima: manchas tipo encaje generadas una vez (se repite sin cortes)
let _foamDef = null;
function foamDefTexture() {
  if (_foamDef) return _foamDef;
  const N = 128, pts = [];
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) pts.push([rnd() * N, rnd() * N]);
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let d1 = 1e9, d2 = 1e9;
    for (const [px, py] of pts) {
      let dx = Math.abs(i - px), dy = Math.abs(j - py); dx = Math.min(dx, N - dx); dy = Math.min(dy, N - dy);
      const d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const v = Math.max(0, Math.min(1, 1 - (Math.sqrt(d2) - Math.sqrt(d1)) / 6));  // bordes de las celdas = espuma
    const k = (j * N + i) * 4; data[k] = data[k + 1] = data[k + 2] = Math.round(v * 255); data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return (_foamDef = t);
}

// ======================= Salpicaduras =======================
// Corona de agua que sube con la forma del objeto, columna central que rebota, gotas que caen y espuma.
const SHEET_VS = /* glsl */`
  uniform float uH, uFlare, uSpike, uSeed, uTime;
  varying float vV; varying float vAng; varying vec3 vN; varying vec3 vW;
  ${NOISE}
  #include <fog_pars_vertex>
  void main() {
    float v = position.y;                     // 0 abajo, 1 arriba
    float ang = atan(position.z, position.x);
    float sp = 1.0 + (vnoise(vec2(ang * 3.2 + uSeed, uSeed * 1.7)) - 0.5) * uSpike * 2.0
                   + (vnoise(vec2(ang * 9.0 - uSeed, uTime * 2.0)) - 0.5) * uSpike;
    float r = 1.0 + uFlare * v * v;
    vec3 p = vec3(position.x * r, v * uH * mix(1.0, sp, v), position.z * r);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vV = v; vAng = ang; vW = wp.xyz;
    vN = normalize(mat3(modelMatrix) * vec3(position.x, -uFlare * 0.5, position.z));
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const SHEET_FS = /* glsl */`
  uniform float uAlpha, uTime, uSeed;
  uniform vec3 uColor, uSunColor;
  varying float vV; varying float vAng; varying vec3 vN; varying vec3 vW;
  ${NOISE}
  #include <fog_pars_fragment>
  void main() {
    vec3 V = normalize(cameraPosition - vW);
    float fres = pow(1.0 - abs(dot(normalize(vN), V)), 2.0);
    // regueros de agua que suben por la lámina
    float streak = vnoise(vec2(vAng * 22.0 + uSeed, vV * 2.5 - uTime * 3.0));
    float tear = vnoise(vec2(vAng * 7.0 - uSeed, vV * 4.0 + uSeed));
    float top = smoothstep(1.0, 0.7, vV + (tear - 0.5) * 0.45);  // borde roto arriba
    // agua transparente: casi invisible de frente, brillante en los bordes (como una lámina de agua real)
    float a = uAlpha * top * (0.05 + fres * 0.55 + pow(streak, 4.0) * 0.35) * smoothstep(0.0, 0.06, vV + 0.02);
    vec3 col = mix(uColor * 0.9, vec3(1.0), 0.3 + fres * 0.5) + uSunColor * pow(fres, 4.0) * 0.5;
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;
const DROP_VS = /* glsl */`
  attribute vec3 iPos, iVel;
  attribute vec4 iParam; // x: size, y: alpha, z: kind, w: streak
  attribute vec4 iTint;  // rgb: color de la gota, a: material (0 agua, 1 radioactiva...)
  attribute vec4 iMatA;  // x: brillo, y: dureza/metal, z: intensidad de emisión, w: fuerza del normal
  attribute vec4 iMatB;  // rgb: color de emisión, a: opacidad
  attribute float iUseMap, iUseEmit;
  varying vec2 vUv; varying float vA; varying float vK; varying float vStr; varying float vPxW; varying vec2 vDir2;
  varying vec4 vTint, vMatA, vMatB; varying float vUseMap, vUseEmit;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv - 0.5;
    vA = iParam.y; vK = iParam.z;
    vTint = iTint; vMatA = iMatA; vMatB = iMatB; vUseMap = iUseMap; vUseEmit = iUseEmit;
    vec4 mvCenter = modelViewMatrix * vec4(iPos, 1.0);
    vec3 mvVel = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    float spd2 = dot(mvVel.xy, mvVel.xy);
    vec2 dir2 = spd2 > 1e-5 ? normalize(mvVel.xy) : vec2(0.0, -1.0);
    vec2 perp2 = vec2(dir2.y, -dir2.x);
    vDir2 = dir2;
    float spd = length(iVel);
    float stretch = vK > 0.5 ? 1.0 : clamp(1.0 + spd * 0.55 * iParam.w, 1.0, 9.0);
    vStr = stretch;
    // Copos reales miden milímetros: damos un mínimo en pantalla para que se vean.
    float w = iParam.x, l = iParam.x * stretch;
    if (vK > 1.5) { w = max(w, -mvCenter.z * 0.004); l = w; }
    vec4 mvPosition = mvCenter;
    mvPosition.xy += perp2 * (position.x * w) + dir2 * (position.y * l);
    vPxW = max(2.0, w * 400.0 * projectionMatrix[1][1] / max(0.3, -mvCenter.z));
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const DROP_FS = /* glsl */`
  uniform vec3 uColor, uSunColor;
  uniform sampler2D uBgTex, uDropMap, uNormalMap, uEmissiveMap, uSnowMap; uniform vec2 uRes; uniform float uHasBg;
  varying vec2 vUv; varying float vA; varying float vK; varying float vStr; varying float vPxW; varying vec2 vDir2;
  varying vec4 vTint, vMatA, vMatB; varying float vUseMap, vUseEmit;
  #include <fog_pars_fragment>
  void main() {
    // gota billboard alargada en la dirección de caída (vUv.y va en sentido de la velocidad)
    float taper = vK > 0.5 ? 1.0 : mix(1.02, 0.62, vUv.y + 0.5);
    vec2 q = vec2(vUv.x / taper, vUv.y);
    float d = length(q) * 2.0;
    if (d > 1.0 || vA <= 0.0) discard;
    // normal 3D de la gota/chorro orientada en pantalla según vDir2
    vec2 nLocal = q * 2.0;
    float nz = sqrt(max(0.0, 1.0 - dot(nLocal, nLocal)));
    vec2 perp2 = vec2(vDir2.y, -vDir2.x);
    vec2 nScreen = perp2 * nLocal.x + vDir2 * nLocal.y;
    vec3 N = normalize(vec3(nScreen, nz));
    float fresnel = pow(1.0 - nz, 2.6);
    float edge = 1.0 - smoothstep(0.84, 1.0, d);
    if (vK > 0.5 && vK < 1.5) {
      float sp = pow(max(dot(N, normalize(vec3(-0.35, 0.55, 0.75))), 0.0), 32.0);
      vec3 col = vec3(0.88, 0.96, 1.0) * (0.25 + fresnel * 0.75) + uSunColor * sp * 1.1;
      float a = vA * edge * (0.12 + fresnel * 0.75 + sp * 0.8);
      gl_FragColor = vec4(col, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      return;
    }
    // Copo de nieve: cristal procedural de seis brazos. Se dibuja en el mismo
    // billboard que las gotas, pero sin refracción y con brazos en vez de chorro.
    if (vK > 1.5) {
      vec2 p = vUv * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float spark = pow(max(dot(N, normalize(vec3(-0.3, 0.55, 0.78))), 0.0), 46.0);
      // Textura del copo si el tipo de nieve tiene una: el dibujo define la forma
      // y el color; si no hay, se usa el cristal procedural de seis brazos.
      if (vUseMap > 0.5) {
        vec4 tx = texture2D(uSnowMap, clamp(vUv + 0.5, 0.001, 0.999));
        float lum = max(tx.r, max(tx.g, tx.b));
        float shape = clamp(max(tx.a, lum), 0.0, 1.0);
        if (shape <= 0.004) discard;
        vec3 texCol = mix(vec3(1.0), tx.rgb, step(0.002, lum));
        vec3 col = vTint.rgb * texCol * (0.78 + fresnel * 0.22 + spark * 0.4) + uSunColor * spark * 0.35;
        gl_FragColor = vec4(col, vA * shape * (0.7 + fresnel * 0.3));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
        return;
      }
      float a = atan(p.y, p.x);
      float arms = pow(max(0.0, cos(a * 3.0)), 16.0);          // seis brazos
      float side = pow(max(0.0, sin(a * 3.0)), 28.0)
        * smoothstep(0.16, 0.32, r) * (1.0 - smoothstep(0.62, 0.9, r));
      float edgeR = 0.14 + 0.76 * arms + 0.22 * side;
      float shape = 1.0 - smoothstep(-0.03, 0.05, r - edgeR);
      vec3 col = vTint.rgb * (0.72 + fresnel * 0.28 + spark * 0.5) + uSunColor * spark * 0.45;
      gl_FragColor = vec4(col, vA * shape * (0.62 + fresnel * 0.38));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      return;
    }
    // Material completo por gota: mapa de color, normal, brillo, dureza y emisión.
    // Todo viaja por instancing, así que coexisten lluvia normal, lava, plasma, etc.
    vec2 st = clamp(vUv + 0.5, 0.0, 1.0);
    vec3 texel = texture2D(uDropMap, st).rgb;
    vec3 base = vTint.rgb * mix(vec3(1.0), texel, vUseMap);
    vec2 nxy = texture2D(uNormalMap, st).rg * 2.0 - 1.0;
    N = normalize(N + vec3(perp2 * nxy.x + vDir2 * nxy.y, 0.0) * vMatA.w);
    float gloss = clamp(vMatA.x, 0.0, 1.0), hard = clamp(vMatA.y, 0.0, 1.0);
    float spec = pow(max(dot(N, normalize(vec3(-0.35, 0.55, 0.75))), 0.0), mix(14.0, 110.0, gloss)) * (0.55 + hard * 1.1);
    vec3 emission = vMatB.rgb * vMatA.z * mix(1.0, texture2D(uEmissiveMap, st).r, vUseEmit);
    float op = vMatB.a > 0.001 ? vMatB.a : 1.0;
    float mat = vTint.a;
    if (uHasBg > 0.5 && uRes.x > 1.0 && uRes.y > 1.0) {
      vec2 uv = gl_FragCoord.xy / uRes;
      vec2 refrUv = clamp(uv - N.xy * (vPxW * 1.4 / uRes), vec2(0.001), vec2(0.999));
      vec3 bg = texture2D(uBgTex, refrUv).rgb;
      vec3 water = bg * base * vec3(0.94, 0.98, 1.0)
        + (base * fresnel * 0.42 + uSunColor * spec * 0.85) + emission;
      gl_FragColor = vec4(water, vA * edge * op * (0.98 - 0.25 * step(0.5, mat)));
    } else {
      vec3 col = mix(uColor * base, vec3(1.0) * base, 0.35 + fresnel * 0.5) + uSunColor * spec * 0.9 + emission;
      gl_FragColor = vec4(col, vA * edge * op * (0.12 + fresnel * 0.55 + spec * 0.65));
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// ============ Charcos: contorno irregular + agua refractiva ============
// Un disco radial instanciado. Cada charco deforma su own borde con senos de su semilla,
// de modo que el contorno sigue a la forma en que se ha ido juntando el agua.
function puddleGeometry() {
  const SEG = 36, RINGS = 3;
  const pos = [], ring = [], idx = [];
  for (let r = 0; r <= RINGS; r++) {
    const f = r / RINGS;
    for (let s = 0; s <= SEG; s++) {
      const a = s / SEG * Math.PI * 2;
      pos.push(Math.cos(a) * f, 0, Math.sin(a) * f);
      ring.push(f);
    }
  }
  for (let r = 0; r < RINGS; r++) for (let s = 0; s < SEG; s++) {
    const a = r * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRing', new THREE.Float32BufferAttribute(ring, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Malla regular del campo de agua. Cada vértice recibe cuánta agua hay en su
// celda; el fragmento decide dónde existe el charco, sin formas presupuestas.
function wetGridGeometry(n = 96, extent = 24) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    pos.push(-extent + i * 2 * extent / n, 0, -extent + j * 2 * extent / n);
    uv.push(i / n, j / n);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const dyn = (size) => new THREE.BufferAttribute(new Float32Array((n + 1) * (n + 1) * size), size).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aWet', dyn(1)); g.setAttribute('aGround', dyn(1)); g.setAttribute('aAlpha', dyn(1));
  g.setAttribute('aTint', dyn(3)); g.setAttribute('aWave', dyn(2));
  g.setIndex(idx);
  return g;
}

// La tierra mojada sigue siendo un disco por gota/mancha: es solo oscurecimiento.
const SOIL_VS = /* glsl */`
  attribute float aRing;
  attribute vec4 iPuddle;  // x: llenado, y: semilla, z: irregularidad
  attribute float iFade;
  varying vec2 vP; varying float vF; varying float vFill; varying float vSeed;
  varying vec3 vWorld; varying vec3 vViewDir;
  #include <fog_pars_vertex>
  void main() {
    vec2 p = position.xz;
    float a = atan(p.y, p.x), seed = iPuddle.y;
    float wob = 0.88
      + 0.11 * sin(a * 3.0 + seed * 6.283)
      + 0.06 * sin(a * 5.0 - seed * 11.0)
      + 0.035 * sin(a * 9.0 + seed * 21.0);
    vec3 local = vec3(p.x * wob, 0.0, p.y * wob);
    vec4 wp = instanceMatrix * vec4(local, 1.0);
    vWorld = wp.xyz;
    vViewDir = cameraPosition - wp.xyz;
    vP = p; vF = iFade; vFill = iPuddle.x; vSeed = seed;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const PUDDLE_VS = /* glsl */`
  // Malla regular: la forma del charco la decide el campo de agua que dejan las gotas.
  // La altura visual es la misma que usa el juego para mojar (puddleTop).
  #define PUDDLE_H 0.06
  attribute float aWet, aGround, aAlpha;
  attribute vec3 aTint;   // tinte del tipo de lluvia/nieve de esta celda
  attribute vec2 aWave;   // onda y velocidad del mismo tipo
  varying float vWet, vAlpha;
  varying vec3 vTint; varying vec2 vWave;
  varying vec3 vWorld; varying vec3 vViewDir; varying vec2 vGrid;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position.x, aGround + 0.015 + PUDDLE_H * min(1.0, aWet), position.z, 1.0);
    vWorld = wp.xyz;
    vViewDir = cameraPosition - wp.xyz;
    vWet = aWet; vAlpha = aAlpha; vTint = aTint; vWave = aWave; vGrid = uv;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const PUDDLE_WATER_FS = /* glsl */`
  uniform float uTime, uHasBg;
  uniform vec3 uColor, uSunColor, uSunDir, uSky;
  uniform sampler2D uBgTex; uniform vec2 uRes, uWind;
  uniform float uWaveAmp, uWaveSpeed;
  uniform vec4 uRip[8];     // xy: impacto, z: fase, w: fuerza
  uniform vec2 uRipCfg[8];  // x: onda del tipo, y: velocidad del tipo
  uniform int uRipCount;
  varying float vWet, vAlpha;
  varying vec3 vTint; varying vec2 vWave;
  varying vec3 vWorld; varying vec3 vViewDir; varying vec2 vGrid;
  #include <fog_pars_fragment>
  // Cada onda viaja con la velocidad y la fuerza del tipo que la generó.
  float waveAt(vec4 r, vec2 cfg, out vec2 slope) {
    slope = vec2(0.0);
    if (r.w <= 0.001 || cfg.x <= 0.001) return 0.0;
    vec2 d = vWorld.xz - r.xy;
    float dist = length(d);
    float radius = r.z * 2.4 * max(0.05, cfg.y);
    float ring = exp(-pow((dist - radius) * 7.0, 2.0)) * r.w * (1.0 - r.z) * cfg.x;
    slope = (dist > 0.001 ? d / dist : vec2(0.0)) * ring * 1.4;
    return ring;
  }
  void main() {
    // vAlpha viene del campo: cuando el agua baja al 10% de su máximo se desvanece.
    if (vAlpha <= 0.002) discard;
    vec3 base = length(vTint) > 0.001 ? vTint : uColor;
    float amp = mix(uWaveAmp, vWave.x, 0.75);
    float speed = mix(uWaveSpeed, vWave.y, 0.75);
    float t = uTime * 0.9 * speed;
    vec2 q = vWorld.xz * 3.0 + uWind * t;
    vec2 rip = vec2(
      sin(q.x + t * 2.1) + 0.5 * sin(q.y * 0.7 - t * 1.3),
      cos(q.y - t * 1.7) + 0.5 * sin(q.x * 0.8 + t * 1.1)
    ) * amp;
    float waves = 0.0;
    for (int i = 0; i < 8; i++) {
      if (i >= uRipCount) break;
      vec2 slope;
      waves += waveAt(uRip[i], uRipCfg[i], slope);
      rip += slope;
    }
    vec3 N = normalize(vec3(rip.x * 0.04, 1.0, rip.y * 0.04));
    vec3 V = normalize(vViewDir), L = normalize(uSunDir);
    float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
    float spec = pow(max(dot(reflect(-L, N), V), 0.0), 48.0);
    vec3 col;
    if (uHasBg > 0.5 && uRes.x > 1.0 && uRes.y > 1.0) {
      // El agua no pinta textura: muestra lo que hay detrás, desplazado por la normal.
      vec2 uv = gl_FragCoord.xy / uRes;
      vec2 off = N.xz * (0.006 + 0.008 * vWet);
      col.r = texture2D(uBgTex, clamp(uv + off * 1.04, vec2(0.001), vec2(0.999))).r;
      col.g = texture2D(uBgTex, clamp(uv + off, vec2(0.001), vec2(0.999))).g;
      col.b = texture2D(uBgTex, clamp(uv + off * 0.96, vec2(0.001), vec2(0.999))).b;
      col = mix(col, base, 0.08 + fres * 0.18);
      col = mix(col, uSky, fres * 0.22);
      col += uSunColor * spec * 0.9;
    } else {
      col = mix(base, uSky, 0.2 + fres * 0.35) + uSunColor * spec * 0.5;
    }
    col += base * waves * (0.18 + 0.35 * vWet);
    gl_FragColor = vec4(col, vAlpha * (0.10 + fres * 0.28 + spec * 0.45 + waves * 0.08));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;
const PUDDLE_SOIL_FS = /* glsl */`
  uniform vec3 uSoil;
  varying vec2 vP; varying float vF; varying float vFill; varying float vSeed;
  varying vec3 vWorld; varying vec3 vViewDir;
  #include <fog_pars_fragment>
  void main() {
    float d = length(vP);
    float a = (1.0 - smoothstep(0.2, 1.0, d)) * vF * (0.22 + 0.5 * vFill);
    if (a <= 0.002) discard;
    gl_FragColor = vec4(uSoil * (1.0 - vFill * 0.45), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Nieve acumulada: malla regular sobre la superficie que recibió cada copo (suelo,
// tejado, coche, personaje...). La altura sale del campo, nunca de círculos dibujados.
const SNOW_VS = /* glsl */`
  attribute float aWet, aGround, aAlpha;
  uniform float uHeight;
  varying float vSnow, vAlpha; varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position.x, aGround + 0.006 + min(1.0, aWet) * uHeight, position.z, 1.0);
    vWorld = wp.xyz; vSnow = aWet; vAlpha = aAlpha;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const SNOW_FS = /* glsl */`
  uniform vec3 uColor, uSunColor, uSunDir; uniform float uTime, uSparkle;
  varying float vSnow, vAlpha; varying vec3 vWorld;
  #include <fog_pars_fragment>
  float sH(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.1))) * 43758.5453); }
  void main() {
    if (vAlpha <= 0.002) discard;
    vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (N.y < 0.0) N = -N;
    vec3 V = normalize(cameraPosition - vWorld), L = normalize(uSunDir);
    float diff = 0.68 + 0.32 * max(dot(N, L), 0.0);
    float spec = pow(max(dot(reflect(-L, N), V), 0.0), 44.0);
    // brillo de cristales sueltos, sin texturas
    vec2 cell = floor(vWorld.xz * 17.0);
    float h = sH(cell);
    float sp = step(0.93, h) * pow(max(0.0, sin(uTime * 3.4 + h * 6.283)), 14.0) * uSparkle;
    vec3 col = uColor * diff + uSunColor * (spec * 0.3 + sp * 0.55);
    gl_FragColor = vec4(col, vAlpha * (0.84 + 0.16 * diff) * (0.92 + 0.08 * vSnow));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Huella en la nieve: normal map procedural (sin textura). La depresión y su
// labio levantado deforman la luz; el contorno se rompe con senos por semilla.
const SNOW_DENT_FS = /* glsl */`
  uniform vec3 uColor, uSunColor;
  varying vec2 vP; varying float vF; varying float vFill; varying float vSeed;
  varying vec3 vWorld; varying vec3 vViewDir;
  #include <fog_pars_fragment>
  void main() {
    float d = length(vP);
    if (d > 1.0 || vF <= 0.001) discard;
    float ang = atan(vP.y, vP.x), seed = vSeed;
    float wob = 0.9 + 0.09 * sin(ang * 5.0 + seed * 11.0) + 0.04 * sin(ang * 9.0 - seed * 23.0);
    float dd = d / wob;
    float bowl = 1.0 - smoothstep(0.08, 0.78, dd);
    float rim = exp(-pow((dd - 0.64) * 7.5, 2.0));
    float grit = sin(vWorld.x * 61.0 + seed * 9.0) * sin(vWorld.z * 53.0 - seed * 7.0) * 0.03;
    vec2 nxy = normalize(vP + vec2(1e-4)) * (bowl * 1.5 - rim * 1.05);
    vec3 N = normalize(vec3(nxy, 1.0));
    float lam = 0.58 + 0.42 * max(dot(N, normalize(vec3(-0.32, 0.62, 0.72))), 0.0);
    float spec = pow(max(dot(reflect(-normalize(vec3(-0.32, 0.62, 0.72)), N), normalize(vViewDir)), 0.0), 28.0);
    vec3 col = uColor * (lam + grit) * (1.0 - bowl * 0.16) + uSunColor * spec * 0.28 * rim;
    gl_FragColor = vec4(col, vF * (1.0 - smoothstep(0.72, 1.0, dd)) * (0.75 + 0.25 * vFill));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Las gotas refractan lo que ya hay dibujado en el framebuffer. Antes cada instancia de
// Splashes creaba su propia FramebufferTexture y copiaba el fondo por cada una (con el visor
// de modelos abierto hay dos). Se comparte por renderer, render target y frame: una sola copia.
const SHARED_BG = new WeakMap();
let BG_EMPTY = null;
const bgEmpty = () => BG_EMPTY || (BG_EMPTY = new THREE.FramebufferTexture(1, 1));
function bgSlot(renderer) {
  let by = SHARED_BG.get(renderer);
  if (!by) SHARED_BG.set(renderer, (by = { screen: null, targets: new WeakMap() }));
  const target = renderer.getRenderTarget();
  if (!target) return by.screen || (by.screen = { tex: null, w: 0, h: 0, frame: -1 });
  let e = by.targets.get(target);
  if (!e) by.targets.set(target, (e = { tex: null, w: 0, h: 0, frame: -1 }));
  return e;
}
// Una sola copia del fondo por renderer/frame, compartida por gotas y charcos.
function ensureBg(renderer, uniforms) {
  let w, h;
  const target = renderer.getRenderTarget();
  if (target) w = Math.max(1, target.width | 0), h = Math.max(1, target.height | 0);
  else { renderer.getDrawingBufferSize(BG_SIZE); w = Math.max(1, BG_SIZE.x | 0); h = Math.max(1, BG_SIZE.y | 0); }
  const slot = bgSlot(renderer);
  const frame = renderer.info?.render?.frame ?? -1;
  if (!slot.tex || slot.w !== w || slot.h !== h) {
    slot.tex?.dispose();
    slot.tex = new THREE.FramebufferTexture(w, h);
    slot.tex.minFilter = THREE.LinearFilter;
    slot.tex.magFilter = THREE.LinearFilter;
    slot.w = w; slot.h = h; slot.frame = -1;
  }
  if (slot.frame !== frame) {
    renderer.copyFramebufferToTexture(slot.tex);
    slot.frame = frame;
  }
  uniforms.uBgTex.value = slot.tex;
  uniforms.uRes.value.set(w, h);
  uniforms.uHasBg.value = 1;
}
const BG_SIZE = new THREE.Vector2();

// Textura neutra para las gotas sin imagen propia.
let whiteDropMap = null;
function whiteDropTex() {
  if (!whiteDropMap) {
    whiteDropMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    whiteDropMap.needsUpdate = true;
  }
  return whiteDropMap;
}
// Normal plana y blanco para los canales de material que no se hayan asignado.
let flatNormalMap = null;
function flatNormalTex() {
  if (!flatNormalMap) {
    flatNormalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    flatNormalMap.needsUpdate = true;
  }
  return flatNormalMap;
}

// Materiales especiales que puede elegir cada tipo de lluvia.
export const DROP_MATERIALS = {
  agua: 0, lluvia: 0, cristal: 0, water: 0, normal: 0,
  radioactivo: 1, radiactivo: 1, radioactiva: 1, radioactive: 1,
  lava: 2, fuego: 2, fire: 2,
  plasma: 3, magico: 3, mágico: 3, magic: 3,
};
export const dropMaterialId = (name) => DROP_MATERIALS[String(name || 'agua').toLowerCase()] ?? 0;

// Espesor visual de la lámina de agua por unidad de profundidad del campo.
// La superficie de una celda es siempre wetGround + PUDDLE_H * wet: el agua
// baja por diferencia de superficie, nunca se escribe en celdas más altas.
const PUDDLE_H = 0.06;
const PUDDLE_EPS = 0.0005;   // 0.5 mm: evita subidas sin frenar el nivelado cuesta abajo

export class Splashes {
  // Algunas vistas previas (p. ej. ModelEditor) crean un "layer" falso con solo
  // algunos uniforms. Nunca pasamos undefined a three.js: usamos un fallback
  // estable y compartimos el uniform real cuando existe.
  _uniform(name, value) {
    const real = this.layer.uniforms?.[name];
    if (real && real.value !== undefined) return real;
    this._fallbackU ||= {};
    return this._fallbackU[name] || (this._fallbackU[name] = { value });
  }

  constructor(layer) {
    this.layer = layer;
    this.group = new THREE.Group();
    this.group.name = 'Salpicaduras';
    this.items = [];
    // gotas: billboards orientados hacia la velocidad de caída (chorros/lágrimas con refracción)
    const MAX = this.MAX = 4000;
    this.pos = new Float32Array(MAX * 3); this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX); this.size = new Float32Array(MAX); this.alpha = new Float32Array(MAX); this.kind = new Float32Array(MAX); this.streak = new Float32Array(MAX);
    this.dropPuddle = new Uint8Array(MAX);   // configuración de charco de cada gota
    this.param = new Float32Array(MAX * 4);
    this.tint = new Float32Array(MAX * 4); this.useMap = new Float32Array(MAX);
    this.matA = new Float32Array(MAX * 4); this.matB = new Float32Array(MAX * 4); this.useEmit = new Float32Array(MAX);
    this.dropMap = whiteDropTex(); this.snowMap = whiteDropTex(); this.normalMap = flatNormalTex(); this.emissiveMap = whiteDropTex();
    this.count = 0;
    const g = new THREE.PlaneGeometry(1, 1);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aVel = new THREE.InstancedBufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage);
    this.aParam = new THREE.InstancedBufferAttribute(this.param, 4).setUsage(THREE.DynamicDrawUsage);
    this.aTint = new THREE.InstancedBufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage);
    this.aUseMap = new THREE.InstancedBufferAttribute(this.useMap, 1).setUsage(THREE.DynamicDrawUsage);
    this.aMatA = new THREE.InstancedBufferAttribute(this.matA, 4).setUsage(THREE.DynamicDrawUsage);
    this.aMatB = new THREE.InstancedBufferAttribute(this.matB, 4).setUsage(THREE.DynamicDrawUsage);
    this.aUseEmit = new THREE.InstancedBufferAttribute(this.useEmit, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iVel', this.aVel); g.setAttribute('iParam', this.aParam);
    g.setAttribute('iTint', this.aTint); g.setAttribute('iUseMap', this.aUseMap);
    g.setAttribute('iMatA', this.aMatA); g.setAttribute('iMatB', this.aMatB); g.setAttribute('iUseEmit', this.aUseEmit);
    this.dropU = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), {
      uColor: { value: new THREE.Color('#bfe6f5') },
      uSunColor: this._uniform('uSunColor', new THREE.Color('#fff4e0')),
      uBgTex: { value: bgEmpty() }, uDropMap: { value: this.dropMap },
      uSnowMap: { value: this.snowMap },
      uNormalMap: { value: this.normalMap }, uEmissiveMap: { value: this.emissiveMap },
      uRes: { value: new THREE.Vector2(1, 1) }, uHasBg: { value: 0 },
    });
    this.points = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: this.dropU, vertexShader: DROP_VS, fragmentShader: DROP_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }), MAX);
    this.points.count = 0;
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.onBeforeRender = (renderer) => { if (renderer && this.count > 0) ensureBg(renderer, this.dropU); };
    this.group.add(this.points);
    // Manchas: la huella húmeda que deja cada gota al caer. Se va apagando sola con un fade.
    this.marks = []; this.markMax = 700;
    // Charcos: campo de agua continuo. Cada gota deposita agua en la malla; las formas
    // salen de la suma de depósitos, así que dos charcos se unen sin saltos ni borrar centros.
    this.wetN = 96; this.wetExtent = 24; this.wetCell = this.wetExtent * 2 / this.wetN;
    const WV = (this.wetN + 1) * (this.wetN + 1);
    this.wet = new Float32Array(WV); this.wetTmp = new Float32Array(WV);
    this.wetPeak = new Float32Array(WV); this.wetGround = new Float32Array(WV);
    this.wetHas = new Uint8Array(WV);       // altura conocida, aunque esté seca
    this.wetCfg = new Uint8Array(WV);       // tipo de charco que llena cada celda
    this.wetFlow = new Float32Array(WV);    //_transferencias por fotograma
    // Ajustes de charcos: valores por defecto del tipo de lluvia activo. Cada
    // gota/celda puede usar otro (registro puddleStyles).
    this.puddleCfg = { wave: 0.35, waveSpeed: 0.85, tint: '#b7dbe8', dry: 1.5, spread: 0.5, viscosity: 0.8 };
    this.puddleStyles = [];
    this._puddleIds = new Map();
    this.currentPuddle = this._registerPuddle(this.puddleCfg);
    const wcx = layer?.camera?.position?.x ?? layer?._center?.x ?? 0;
    const wcz = layer?.camera?.position?.z ?? layer?._center?.z ?? 0;
    this.wetOrigin = new THREE.Vector2(Math.round(wcx / this.wetCell) * this.wetCell, Math.round(wcz / this.wetCell) * this.wetCell);
    this.puddles = [];      // semillas para la vista previa / API; nunca se fusionan borrando una
    this.ripples = [];
    this.rain = 0; this.puddleK = 1; this.wind = new THREE.Vector2();
    const SM = this.soilMax = this.markMax + 180;
    const attrs = (g, n) => {
      const v = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const f = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iPuddle', v); g.setAttribute('iFade', f);
      return { v, f };
    };
    const soilGeo = puddleGeometry();
    this.soilAttr = attrs(soilGeo, SM);
    this.soilU = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), {
      uSoil: { value: new THREE.Color('#241a11') },
    });
    this.puddleU = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), {
      uTime: this._uniform('uTime', 0),
      uSunColor: this._uniform('uSunColor', new THREE.Color('#fff4e0')),
      uSunDir: this._uniform('uSunDir', new THREE.Vector3(0.4, 0.8, 0.3).normalize()),
      uSky: this._uniform('uSky', new THREE.Color('#8ec5ff')),
      uColor: this._uniform('uShallow', new THREE.Color('#b7dbe8')),
      uBgTex: { value: bgEmpty() }, uRes: { value: new THREE.Vector2(1, 1) }, uHasBg: { value: 0 },
      uWind: { value: this.wind },
      uWaveAmp: { value: 0.35 }, uWaveSpeed: { value: 0.85 },
      uRip: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uRipCfg: { value: Array.from({ length: 8 }, () => new THREE.Vector2(0.35, 0.85)) },
      uRipCount: { value: 0 },
    });
    this.spotMesh = new THREE.InstancedMesh(soilGeo, new THREE.ShaderMaterial({
      uniforms: this.soilU, vertexShader: SOIL_VS, fragmentShader: PUDDLE_SOIL_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: true,
    }), SM);
    this.spotMesh.count = 0;
    this.spotMesh.frustumCulled = false;
    this.spotMesh.renderOrder = 3;
    this.group.add(this.spotMesh);
    this.puddleGeo = wetGridGeometry(this.wetN, this.wetExtent);
    this.wetAttr = {
      w: this.puddleGeo.getAttribute('aWet'),
      g: this.puddleGeo.getAttribute('aGround'),
      a: this.puddleGeo.getAttribute('aAlpha'),
      tint: this.puddleGeo.getAttribute('aTint'),
      wave: this.puddleGeo.getAttribute('aWave'),
    };
    this.puddleMesh = new THREE.Mesh(this.puddleGeo, new THREE.ShaderMaterial({
      uniforms: this.puddleU, vertexShader: PUDDLE_VS, fragmentShader: PUDDLE_WATER_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true,
    }));
    this.puddleMesh.frustumCulled = false;
    this.puddleMesh.renderOrder = 4;
    this.puddleMesh.position.set(this.wetOrigin.x, 0, this.wetOrigin.y);
    this.puddleMesh.onBeforeRender = (renderer) => { if (renderer && this._wetAny) ensureBg(renderer, this.puddleU); };
    this.group.add(this.puddleMesh);
    // ---- Campo de nieve ----
    // Malla regular independiente de los charcos: la nieve no se funde con el agua,
    // y cada celda recuerda la altura de aquello que recibió el copo (suelo o tejado).
    this.snowN = this.wetN; 
    this.snowExtent = 24;
    this.snowCell = this.snowExtent * 2 / this.snowN;
    this.snowField = new Float32Array(WV); this.snowTmp = new Float32Array(WV); this.snowGround = new Float32Array(WV);
    this.snowCfg = { build: 1, spread: 1, melt: 1, height: 0.16 };
    this.snowPuddle = this.currentPuddle;
    this.snow = 0; this.snowStyle = null;
    this.snowGroundFn = null; this.snowHit = null;
    this._snowFollowCamera = true;
    this.snowOrigin = new THREE.Vector2(this.wetOrigin.x, this.wetOrigin.y);
    this.snowGeo = wetGridGeometry(this.snowN, this.snowExtent);
    this.snowAttr = {
      w: this.snowGeo.getAttribute('aWet'),
      g: this.snowGeo.getAttribute('aGround'),
      a: this.snowGeo.getAttribute('aAlpha'),
    };
    this.snowU = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), {
      uTime: this._uniform('uTime', 0),
      uSunColor: this._uniform('uSunColor', new THREE.Color('#fff4e0')),
      uSunDir: this._uniform('uSunDir', new THREE.Vector3(0.4, 0.8, 0.3).normalize()),
      uColor: { value: new THREE.Color('#f7fbff') },
      uHeight: { value: 0.16 }, uSparkle: { value: 0.8 },
    });
    this.snowMesh = new THREE.Mesh(this.snowGeo, new THREE.ShaderMaterial({
      uniforms: this.snowU, vertexShader: SNOW_VS, fragmentShader: SNOW_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true,
    }));
    this.snowMesh.frustumCulled = false;
    this.snowMesh.renderOrder = 5;
    this.snowMesh.visible = false;
    this.snowMesh.position.set(this.snowOrigin.x, 0, this.snowOrigin.y);
    this.group.add(this.snowMesh);
    // Marcas: discos con normal map procedural, no texturas pintadas.
    this.dentMax = 220; this.dents = [];
    const dentGeo = puddleGeometry();
    this.dentAttr = attrs(dentGeo, this.dentMax);
    this.dentU = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), {
      uColor: { value: new THREE.Color('#f7fbff') },
      uSunColor: this._uniform('uSunColor', new THREE.Color('#fff4e0')),
    });
    this.dentMesh = new THREE.InstancedMesh(dentGeo, new THREE.ShaderMaterial({
      uniforms: this.dentU, vertexShader: SOIL_VS, fragmentShader: SNOW_DENT_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, fog: true,
    }), this.dentMax);
    this.dentMesh.count = 0;
    this.dentMesh.frustumCulled = false;
    this.dentMesh.renderOrder = 6;
    this.dentMesh.visible = false;
    this.group.add(this.dentMesh);
    this.points.renderOrder = 7;
    // La oclusión ambiental (GTAO) dibuja estas mallas con su material de
    // reemplazo: los billboards de gotas saldrían como una mancha negra por gota.
    // El postproceso las excluye de su pasada de normales/profundidad.
    for (const m of [this.points, this.spotMesh, this.puddleMesh, this.snowMesh, this.dentMesh]) m.userData.noAO = true;
    this.sheetGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 10, true).translate(0, 0.5, 0);
    this.jetGeo = new THREE.CylinderGeometry(0.25, 1, 1, 20, 8, false).translate(0, 0.5, 0);
    this.time = 0;
  }

  // Registro de configuraciones de charco: cada tipo de lluvia/nieve tiene la
  // suya y las gotas/charcos guardan solo un índice, así pueden coincidir en pantalla.
  _registerPuddle(cfg = {}) {
    const key = JSON.stringify({
      tint: cfg.tint || '#b7dbe8', wave: cfg.wave ?? 0.35, waveSpeed: cfg.waveSpeed ?? 0.85,
      dry: cfg.dry ?? 1.5, spread: cfg.spread ?? 0.5, viscosity: cfg.viscosity ?? 0.8,
    });
    let id = this._puddleIds.get(key);
    if (id !== undefined) return id;
    const val = (v, d) => (Number.isFinite(+v) ? +v : d);
    const c = {
      tint: cfg.tint || '#b7dbe8',
      wave: Math.max(0, Math.min(2, val(cfg.wave, 0.35))),
      waveSpeed: Math.max(0.05, Math.min(3, val(cfg.waveSpeed, 0.85))),
      dry: Math.max(0, Math.min(3, val(cfg.dry, 1.5))),
      spread: Math.max(0, Math.min(3, val(cfg.spread, 0.5))),
      viscosity: Math.max(0, Math.min(2, val(cfg.viscosity, 0.8))),
      color: new THREE.Color(cfg.tint || '#b7dbe8'),
    };
    id = this.puddleStyles.push(c) - 1;
    this._puddleIds.set(key, id);
    return id;
  }

  puddleStyle(id = 0) { return this.puddleStyles[id] || this.puddleStyles[this.currentPuddle] || this.puddleStyles[0]; }

  // Configuración por defecto (tipo de lluvia activo) para gotas sin estilo propio.
  setPuddleCfg(cfg = {}) {
    const c = Object.assign(this.puddleCfg, cfg);
    this.currentPuddle = this._registerPuddle(c);
    const st = this.puddleStyle(this.currentPuddle);
    this.puddleU.uColor.value.copy(st.color);
    this.puddleU.uWaveAmp.value = st.wave;
    this.puddleU.uWaveSpeed.value = st.waveSpeed;
    return c;
  }

  // El charco que genera la nieve al derretirse (configurado en su tipo).
  setSnowPuddleCfg(cfg = {}) {
    this.snowPuddle = this._registerPuddle({ ...(cfg || {}) });
    return cfg;
  }

  // Acumulación, expansión y deshielo de la nieve, ajustables desde el tipo.
  setSnowCfg(cfg = {}) {
    const c = Object.assign(this.snowCfg, cfg);
    c.build = Math.max(0, Number(c.build) || 0);
    c.spread = Math.max(0, Number(c.spread) || 0);
    c.melt = Math.max(0, Number(c.melt) || 0);
    c.height = Math.max(0.02, Math.min(0.4, Number(c.height) || 0.16));
    this.snowU.uHeight.value = c.height;
    this.snowU.uColor.value.set(this.snowStyle?.color || '#f7fbff');
    return c;
  }

  // Copo: misma instancia que las gotas, con velocidad terminal y deriva suave.
  flake(x, y, z, vx, vy, vz, size, style = null) {
    if (this.count >= this.MAX) return;
    const i = this.count++, k = i * 3, t = i * 4;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.size[i] = size;
    this.alpha[i] = Math.max(0.1, Math.min(1, style?.opacity ?? 0.92));
    this.life[i] = 40; this.kind[i] = 2;
    this.dropPuddle[i] = this._registerPuddle(style?.puddle || {});
    this.streak[i] = Math.max(0.1, -vy);   // velocidad terminal de este copo
    const c = style?.color;
    this.tint[t] = c ? c.r : 0.97; this.tint[t + 1] = c ? c.g : 0.98; this.tint[t + 2] = c ? c.b : 1;
    this.tint[t + 3] = 0;
    this.matA[t] = 0.2; this.matA[t + 1] = 0; this.matA[t + 2] = 0; this.matA[t + 3] = 0;
    this.matB[t] = this.matB[t + 1] = this.matB[t + 2] = 0;
    this.matB[t + 3] = this.alpha[i];
    this.useMap[i] = style?.texture ? 1 : 0; this.useEmit[i] = 0;
    // La textura del copo va por su propio sampler: la lluvia cambia uDropMap
    // con cada gota y pisaría la del tipo de nieve.
    if (style?.texture && style.texture !== this.snowMap) {
      this.snowMap = style.texture;
      this.dropU.uSnowMap.value = style.texture;
    }
  }

  drop(x, y, z, vx, vy, vz, size, life = 3, streak = 1, style = null) {
    if (this.count >= this.MAX) return;
    const i = this.count++, k = i * 3, t = i * 4;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.size[i] = size; this.alpha[i] = 0.95; this.life[i] = life; this.kind[i] = 0; this.streak[i] = streak;
    this.dropPuddle[i] = this._registerPuddle(style?.puddle || {});
    const c = style?.color, e = style?.emissive;
    this.tint[t] = c ? c.r : 1; this.tint[t + 1] = c ? c.g : 1; this.tint[t + 2] = c ? c.b : 1;
    this.tint[t + 3] = style?.material ?? 0;
    this.matA[t] = 1 - (style?.roughness ?? 0.18);   // brillo
    this.matA[t + 1] = style?.metalness ?? 0.05;     // dureza
    this.matA[t + 2] = style?.emissiveIntensity ?? 0;
    this.matA[t + 3] = style?.normalScale ?? 0.6;
    this.matB[t] = e ? e.r : 0; this.matB[t + 1] = e ? e.g : 0; this.matB[t + 2] = e ? e.b : 0;
    this.matB[t + 3] = style?.opacity ?? 1;
    this.useMap[i] = style?.texture ? 1 : 0;
    this.useEmit[i] = style?.emissiveTexture ? 1 : 0;
    const tex = style?.texture || whiteDropTex(), ntex = style?.normalTexture || flatNormalTex(), etex = style?.emissiveTexture || whiteDropTex();
    if (tex !== this.dropMap) { this.dropMap = tex; this.dropU.uDropMap.value = tex; }
    if (ntex !== this.normalMap) { this.normalMap = ntex; this.dropU.uNormalMap.value = ntex; }
    if (etex !== this.emissiveMap) { this.emissiveMap = etex; this.dropU.uEmissiveMap.value = etex; }
  }

  // La malla sigue a la cámara por celdas enteras: el campo nunca se deforma al moverse.
  _rebaseWet(cx, cz) {
    const step = this.wetCell, n = this.wetN;
    const ox = Math.round(cx / step) * step, oz = Math.round(cz / step) * step;
    const dx = Math.round((ox - this.wetOrigin.x) / step), dz = Math.round((oz - this.wetOrigin.y) / step);
    if (!dx && !dz) return;
    const n1 = n + 1;
    const shift = (a) => {
      const out = new a.constructor(a.length);
      for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
        const si = i + dx, sj = j + dz;
        if (si >= 0 && si < n1 && sj >= 0 && sj < n1) out[j * n1 + i] = a[sj * n1 + si];
      }
      return out;
    };
    this.wet = shift(this.wet); this.wetTmp = new Float32Array(this.wet.length);
    this.wetPeak = shift(this.wetPeak); this.wetGround = shift(this.wetGround);
    this.wetHas = shift(this.wetHas); this.wetCfg = shift(this.wetCfg);
    this.wetFlow = new Float32Array(this.wet.length);
    this.wetOrigin.set(ox, oz);
    this.puddleMesh.position.set(ox, 0, oz);
  }

  // El campo de nieve se rebase igual que el de agua, por celdas enteras, sin
  // interpolar: las montañas no se deforman al moverse la cámara.
  _rebaseSnow(cx, cz) {
    // En el editor la nieve es fija en el mundo (no se desplaza con la cámara).
    // En el juego sigue al jugador (como la lluvia) para que siempre nieve sobre él.
    if (this._snowFollowCamera === false) return;
    const step = this.snowCell, n = this.snowN;
    const ox = Math.round(cx / step) * step, oz = Math.round(cz / step) * step;
    const dx = Math.round((ox - this.snowOrigin.x) / step), dz = Math.round((oz - this.snowOrigin.y) / step);
    if (!dx && !dz) return;
    const n1 = n + 1;
    const shift = (a) => {
      const out = new a.constructor(a.length);
      for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
        const si = i + dx, sj = j + dz;
        if (si >= 0 && si < n1 && sj >= 0 && sj < n1) out[j * n1 + i] = a[sj * n1 + si];
      }
      return out;
    };
    this.snowField = shift(this.snowField);
    this.snowTmp = new Float32Array(this.snowField.length);
    this.snowGround = shift(this.snowGround);
    this.snowOrigin.set(ox, oz);
    this.snowMesh.position.set(ox, 0, oz);
  }

  _snowIndex(x, z) {
    const n = this.snowN, e = this.snowExtent;
    const i = Math.round((x - this.snowOrigin.x + e) / this.snowCell), j = Math.round((z - this.snowOrigin.y + e) / this.snowCell);
    if (i < 0 || j < 0 || i > n || j > n) return -1;
    return j * (n + 1) + i;
  }

  // Un copo deposita nieve. Si la celda ya tiene cúmulo, el nuevo copo se reparte
  // con las vecinas: el manto crece y se une sin saltos ni círculos marcados.
  _snowSplat(x, y, z, amount, radius) {
    const n = this.snowN, n1 = n + 1, c = this.snowCell;
    const gx = (x - this.snowOrigin.x + this.snowExtent) / c, gz = (z - this.snowOrigin.y + this.snowExtent) / c;
    const here = this._snowIndex(x, z);
    const deep = here >= 0 ? this.snowField[here] : 0;
    const spread = 1 + Math.min(2.4, deep * 1.4) * Math.min(2, 0.5 + (this.snowCfg.spread ?? 1));
    radius *= spread;
    const reach = Math.ceil(radius / c) + 1, r2 = radius * radius;
    for (let j = Math.max(0, Math.floor(gz - reach)); j <= Math.min(n, Math.ceil(gz + reach)); j++) {
      for (let i = Math.max(0, Math.floor(gx - reach)); i <= Math.min(n, Math.ceil(gx + reach)); i++) {
        const dx = (i - gx) * c, dz = (j - gz) * c, d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const idx = j * n1 + i, k = Math.exp(-d2 / (r2 * 0.4));
        if (this.snowGround[idx] === 0 || Math.abs(this.snowGround[idx] - y) > 0.35) this.snowGround[idx] = y;
        this.snowField[idx] = Math.min(1.5, this.snowField[idx] + amount * k);
      }
    }
  }

  snowImpact(x, y, z, size = 0.014, info = null) {
    // Si el copo cayó sobre un personaje u objeto, la capa de ese objeto es la
    // que acumula (y la que se derrite mojándolo). Escribirlo también en el
    // campo del suelo dejaría una sábana flotante a la altura del tejado.
    if (!Number.isFinite(y)) return;
    if (info?.handle || info?.kind) {
      this.snowHit?.(x, y, z, size, info);
      return;
    }
    const amount = (0.09 + size * 6) * (0.7 + 0.3 * Math.min(1, this.snow || 0));
    this._snowSplat(x, y, z, amount, Math.max(0.28, size * 12));
  }

  // Nieve que hay bajo un punto (y su altura real), para pisadas y contactos.
  snowAt(x, z) {
    const idx = this._snowIndex(x, z);
    if (idx < 0 || this.snowField[idx] < 0.008) return null;
    return { x, z, y: this.snowGround[idx], depth: Math.min(1, this.snowField[idx]) };
  }

  snowTop(p) { return p.y + 0.006 + p.depth * (this.snowCfg.height || 0.16); }

  // Huella hundida con normal map procedural en la nieve (sin textura pintada).
  snowDent(x, z, r = 0.16, strength = 1) {
    const p = this.snowAt(x, z);
    if (!p) return null;
    const d = {
      x, y: this.snowTop(p) + 0.004, z,
      r: r * (0.85 + Math.random() * 0.3),
      seed: Math.random(), age: 0, life: 9, str: Math.max(0.15, Math.min(1, strength)),
    };
    if (this.dents.length >= this.dentMax) this.dents.shift();
    this.dents.push(d);
    // el pie comprime el manto: baja la altura local y el relieve se suaviza
    const idx = this._snowIndex(x, z);
    // Comprimir, no borrar: en un manto fino una resta fija lo dejaría sin nieve.
    if (idx >= 0) this.snowField[idx] = Math.max(0.01, this.snowField[idx] * (1 - 0.5 * d.str));
    return d;
  }

  clearSnow() {
    this.snowField.fill(0); this.snowTmp.fill(0); this.snowGround.fill(0);
    this.dents.length = 0;
    this._snowAny = false; this.snowMesh.visible = false; this.dentMesh.count = 0;
    const sa = this.snowAttr;
    sa.w.needsUpdate = sa.g.needsUpdate = sa.a.needsUpdate = true;
    this.dentAttr.v.needsUpdate = this.dentAttr.f.needsUpdate = true;
  }

  // Expansión suave y deshielo: difusión limitada por fotograma, sin saltos.
  // Solo se derrite cuando ha dejado de nevar y ese agua es la del tipo de nieve.
  _updateSnow(dt) {
    const snowing = (this.snow || 0) > 0.01;
    if (!snowing && !this._snowAny && !this.dents.length && !this._snowAttrOn) return;
    const cfg = this.snowCfg;
    const spread = Math.max(0, cfg.spread ?? 1), melt = Math.max(0, cfg.melt ?? 1);
    const build = Math.max(0, cfg.build ?? 1);
    const src = this.snowField, dst = this.snowTmp, n = this.snowN, n1 = n + 1, c = this.snowCell;
    dst.fill(0);
    let any = false;
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const idx = j * n1 + i;
      let v = src[idx];
      let sum = 0, cnt = 0, maxN = 0;
      if (i > 0) { const q = src[idx - 1]; sum += q; cnt++; maxN = Math.max(maxN, q); }
      if (i < n) { const q = src[idx + 1]; sum += q; cnt++; maxN = Math.max(maxN, q); }
      if (j > 0) { const q = src[idx - n1]; sum += q; cnt++; maxN = Math.max(maxN, q); }
      if (j < n) { const q = src[idx + n1]; sum += q; cnt++; maxN = Math.max(maxN, q); }
      if (snowing) {
        // Cobertura uniforme: toda la zona visible recibe nieve con el tiempo.
        v += dt * (this.snow || 0) * build * 0.02;
        if (v > 1e-6 || maxN > 1e-6) {
          const rate = Math.min(0.2, dt * 0.85 * spread);
          v = v + rate * (sum - cnt * v);
          v *= 1 + dt * (this.snow || 0) * build * 0.16;
        }
      } else if (!snowing && v > 0 && melt > 0) {
        const before = v;
        v = Math.max(0, v - dt * 0.02 * melt);
        const lost = before - v;
        if (lost > 1e-6) {
          // El deshielo alimenta el campo de charcos en la misma celda y con
          // la configuración del tipo de nieve; luego bajará cuesta abajo.
          const wx = this.snowOrigin.x - this.snowExtent + i * c;
          const wz = this.snowOrigin.y - this.snowExtent + j * c;
          const wi = this._wetIndex(wx, wz);
          if (wi < 0) continue;
          if (!this.wetHas[wi]) {
            const gy = this._groundAt(wx, wz, this.snowGround[idx] + 0.05);
            this.wetHas[wi] = 1; this.wetGround[wi] = Number.isFinite(gy) ? Math.min(gy, this.snowGround[idx]) : this.snowGround[idx];
          }
          this.wetCfg[wi] = this.snowPuddle;
          this.wet[wi] = Math.min(1.5, this.wet[wi] + lost * 0.55);
          this.wetPeak[wi] = Math.max(this.wetPeak[wi], this.wet[wi]);
        }
      }
      if (v > 0.008) any = true;
      dst[idx] = Math.max(0, Math.min(1.5, v));
    }
    this.snowField = dst; this.snowTmp = src;
    this._snowAny = any;
    this.snowMesh.visible = any;

    // subir el campo y las huellas al GPU
    const sa = this.snowAttr, wArr = sa.w.array, gArr = sa.g.array, aArr = sa.a.array;
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let idx = 0; idx < this.snowField.length; idx++) {
      const v = this.snowField[idx];
      wArr[idx] = Math.min(1, v);
      gArr[idx] = this.snowGround[idx];
      aArr[idx] = v < 0.01 ? 0 : smooth(0.01, 0.09, v) * smooth(0.008, 0.05, v);
    }
    for (const d of this.dents) d.age += dt;
    if (this.dents.length) this.dents = this.dents.filter((d) => d.age < d.life);
    const da = this.dentAttr, dm = _wm4, quat = _wquat.identity(), sc = _wsc, pos = _wpos;
    let di = 0;
    for (const d of this.dents) {
      if (di >= this.dentMax) break;
      const k = Math.max(0, 1 - d.age / d.life);
      da.v.array[di * 4] = d.str; da.v.array[di * 4 + 1] = d.seed; da.v.array[di * 4 + 2] = 1;
      da.f.array[di] = k * k * 0.9;
      dm.compose(pos.set(d.x, d.y, d.z), quat, sc.set(d.r, 1, d.r));
      this.dentMesh.setMatrixAt(di, dm);
      di++;
    }
    this.dentMesh.count = di;
    this.dentMesh.visible = di > 0;
    if (any || di || this._snowAttrOn) {
      sa.w.needsUpdate = sa.g.needsUpdate = sa.a.needsUpdate = true;
      da.v.needsUpdate = da.f.needsUpdate = true;
      this.dentMesh.instanceMatrix.needsUpdate = true;
    }
    this._snowAttrOn = any || di > 0;
  }

  _wetIndex(x, z) {
    const n = this.wetN, e = this.wetExtent;
    const i = Math.round((x - this.wetOrigin.x + e) / this.wetCell), j = Math.round((z - this.wetOrigin.y + e) / this.wetCell);
    if (i < 0 || j < 0 || i > n || j > n) return -1;
    return j * (n + 1) + i;
  }

  // Altura sólida bajo un punto. El juego la da cuando hay terreno/objetos;
  // en las vistas previas se usa el terreno del layer.
  _groundAt(x, z, maxY) {
    if (maxY < -100) return maxY;   // precarga fuera de pantalla
    const y = this.groundFn ? this.groundFn(x, z, maxY) : this.layer?.terrain?.heightAt?.(x, z);
    return Number.isFinite(y) ? y : maxY;
  }

  // Cada gota deposita agua, pero nunca en una celda más alta que el impacto:
  // el agua que cae en una montaña no puede subir al tile de al lado.
  _wetSplat(x, y, z, amount, radius, puddleId = this.currentPuddle) {
    const n = this.wetN, n1 = n + 1, c = this.wetCell;
    const gx = (x - this.wetOrigin.x + this.wetExtent) / c, gz = (z - this.wetOrigin.y + this.wetExtent) / c;
    const here = this._wetIndex(x, z);
    const wetHere = here >= 0 && this.wetHas[here] ? this.wet[here] : 0;
    const st = this.puddleStyle(puddleId);
    const spread = 1 + Math.min(1.6, wetHere * 0.9) * Math.min(2, 0.5 + st.spread);
    radius *= spread;
    const reach = Math.ceil(radius / c) + 1, r2 = radius * radius;
    for (let j = Math.max(0, Math.floor(gz - reach)); j <= Math.min(n, Math.ceil(gz + reach)); j++) {
      for (let i = Math.max(0, Math.floor(gx - reach)); i <= Math.min(n, Math.ceil(gx + reach)); i++) {
        const dx = (i - gx) * c, dz = (j - gz) * c, d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const idx = j * n1 + i, k = Math.exp(-d2 / (r2 * 0.35));
        let gy;
        if (this.wetHas[idx]) gy = this.wetGround[idx];
        else {
          const wx = this.wetOrigin.x - this.wetExtent + i * c;
          const wz = this.wetOrigin.y - this.wetExtent + j * c;
          gy = this._groundAt(wx, wz, y + 0.35);
          if (gy > y + 0.35) continue;          // ladera más alta: no se moja
          this.wetHas[idx] = 1; this.wetGround[idx] = gy;
        }
        if (gy > y + 0.35) continue;
        const add = amount * k;
        if (add <= 0) continue;
        this.wet[idx] = Math.min(1.5, this.wet[idx] + add);
        this.wetPeak[idx] = Math.max(this.wetPeak[idx], this.wet[idx]);
        this.wetCfg[idx] = puddleId;
      }
    }
  }

  // Cada gota que llega al suelo deja su mancha y añade el agua de SU tipo.
  // `markOnly` se usa cuando la gota para sobre un objeto (tejado, coche,
  // personaje…): oscurece el punto de impacto pero NO crea charco encima.
  wetImpact(x, y, z, size, puddleId = this.currentPuddle, opts = {}) {
    if (this.puddleK <= 0.01 && !opts.markOnly) return;
    const r = Math.max(0.06, Math.min(0.3, 0.07 + size * 1.7));
    if (this.marks.length < this.markMax) {
      this.marks.push({ x, y: y + 0.005, z, r, seed: Math.random(), age: 0, life: 7 + Math.random() * 5 });
    }
    if (opts.markOnly) return;
    const here = this.puddleAt(x, z);
    if (here) this.puddleRipple(here, x, z, Math.min(1, 0.28 + size * 7), puddleId);
    this._wetSplat(x, y, z, 0.035 + size * 0.5, 0.26 + size * 3.2, puddleId);
    // Semilla solo para la API/la vista previa: jamás se borra otra al unirse.
    if (!here && this.puddles.length < 180 && !this.puddles.some((p) => Math.hypot(p.x - x, p.z - z) < 0.7 && Math.abs(p.y - y) < 0.35)) {
      this.puddles.push({ x, y: y + 0.007, z, r: 0.2, depth: 0.2, seed: Math.random() });
    }
  }

  // Onda que se abre desde el punto exacto del impacto, con el charco del tipo.
  puddleRipple(_p, x, z, strength = 0.5, puddleId = this.currentPuddle) {
    const st = this.puddleStyle(puddleId);
    this.ripples.push({
      x, z, t: 0, life: 1.1,
      str: Math.max(0, Math.min(1, strength * st.wave)),
      amp: st.wave, speed: st.waveSpeed,
    });
    if (this.ripples.length > 8) this.ripples.shift();
  }

  // Charco que cubre un punto (o null). Lo usa el juego para mojar solo la parte
  // del cuerpo que queda por debajo de la superficie del agua.
  puddleAt(x, z) {
    const idx = this._wetIndex(x, z);
    if (idx < 0 || this.wet[idx] < 0.02) return null;
    return { x, z, y: this.wetGround[idx], depth: Math.min(1, this.wet[idx]) };
  }

  // Altura real de la lámina de agua sobre el suelo.
  puddleTop(p) { return p.y + 0.015 + PUDDLE_H * Math.min(1, Math.max(0, p.depth)); }

  clearWet() {
    this.wet.fill(0); this.wetTmp.fill(0); this.wetPeak.fill(0); this.wetGround.fill(0);
    this.wetHas.fill(0); this.wetCfg.fill(0); this.wetFlow.fill(0);
    this.marks.length = 0; this.puddles.length = 0; this.ripples.length = 0;
    this._wetAny = false; this.puddleMesh.visible = false; this.spotMesh.count = 0;
    this.wetAttr.w.needsUpdate = this.wetAttr.g.needsUpdate = this.wetAttr.a.needsUpdate = true;
    this.wetAttr.tint.needsUpdate = this.wetAttr.wave.needsUpdate = true;
    this.soilAttr.v.needsUpdate = this.soilAttr.f.needsUpdate = true;
    this._hadSpots = false;
  }

  _updateWet(dt) {
    const rain = this.rain || 0, pk = this.puddleK ?? 1;
    const raining = rain > 0.01 && pk > 0.01;
    if (!this._wetAny && !raining && !this.marks.length && !this.puddles.length && !this.ripples.length && !this._hadSpots) return;
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    // las manchas se van apagando lentamente
    for (const mk of this.marks) mk.age += dt;
    if (this.marks.length) this.marks = this.marks.filter(mk => mk.age < mk.life);

    // El agua baja: solo pasa de una celda a otra si su SUPERFICIE es más alta y
    // la celda de destino no está por encima. Nunca se escribe agua cuesta arriba.
    const src = this.wet, dst = this.wetTmp, flow = this.wetFlow, n = this.wetN, n1 = n + 1, c = this.wetCell;
    flow.fill(0);
    const dirs = [[1, 0], [0, 1]];
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const idx = j * n1 + i;
      const v = src[idx];
      if (v <= 0.001 || !this.wetHas[idx]) continue;
      const g = this.wetGround[idx], surf = g + v * PUDDLE_H;
      const st = this.puddleStyle(this.wetCfg[idx]);
      const k = Math.min(0.45, dt * (1.1 + st.spread * 0.9) / (0.6 + st.viscosity * 1.2));
      for (const [oi, oj] of dirs) {
        const ni = i + oi, nj = j + oj;
        if (ni > n || nj > n) continue;
        const id2 = nj * n1 + ni;
        if (!this.wetHas[id2]) {
          const wx = this.wetOrigin.x - this.wetExtent + ni * c;
          const wz = this.wetOrigin.y - this.wetExtent + nj * c;
          const gn = this._groundAt(wx, wz, g + 0.05);
          if (gn > g + PUDDLE_EPS) continue;   // cuesta arriba: el agua no sube
          this.wetHas[id2] = 1; this.wetGround[id2] = gn;
        }
        const gn = this.wetGround[id2];
        if (gn > g + PUDDLE_EPS) continue;
        const other = gn + src[id2] * PUDDLE_H;
        if (surf <= other + PUDDLE_EPS) continue;
        const q = Math.min(v * 0.5, (surf - other) / PUDDLE_H * 0.5) * k;
        if (q < 1e-6) continue;
        flow[idx] -= q; flow[id2] += q;
        if (src[id2] <= 0.001) this.wetCfg[id2] = this.wetCfg[idx];
      }
    }
    let any = false;
    for (let idx = 0; idx < src.length; idx++) {
      const st = this.puddleStyle(this.wetCfg[idx]);
      let v = Math.max(0, src[idx] + flow[idx]);
      if (v > 0 && !raining) v = Math.max(0, v - dt * 0.055 * st.dry * (1 + st.viscosity * 0.5));
      dst[idx] = Math.max(0, Math.min(1.5, v));
      if (v > 0.01) any = true;
      this.wetPeak[idx] = v > 0.01 ? Math.max(this.wetPeak[idx], v) : 0;
    }
    this.wet = dst; this.wetTmp = src;
    this._wetAny = any;
    this.puddleMesh.visible = any;

    // semillas: siguen en su sitio; desaparecen solo cuando allí ya no queda agua
    if (this.puddles.length) {
      this.puddles = this.puddles.filter((p) => {
        const here = this.puddleAt(p.x, p.z);
        if (!here) return false;
        p.depth = here.depth;
        p.r = Math.max(0.2, Math.sqrt(here.depth) * 1.4);
        return true;
      });
    }

    if (this.ripples.length) {
      for (const rp of this.ripples) rp.t += dt * rp.speed;
      this.ripples = this.ripples.filter(rp => rp.t < rp.life);
    }
    const rip = this.puddleU.uRip.value, ripCfg = this.puddleU.uRipCfg.value;
    for (let i = 0; i < 8; i++) {
      const rp = this.ripples[i], v = rip[i];
      v.set(rp ? rp.x : 0, rp ? rp.z : 0, rp ? rp.t / rp.life : 1, rp ? rp.str : 0);
      ripCfg[i].set(rp ? rp.amp : 0.35, rp ? rp.speed : 0.85);
    }
    this.puddleU.uRipCount.value = this.ripples.length;

    // ---- subir el campo, el tinte por celda y las manchas al GPU ----
    const wa = this.wetAttr, wArr = wa.w.array, gArr = wa.g.array, aArr = wa.a.array;
    const tintArr = wa.tint.array, waveArr = wa.wave.array;
    for (let idx = 0; idx < this.wet.length; idx++) {
      const v = this.wet[idx], st = this.puddleStyle(this.wetCfg[idx]);
      wArr[idx] = Math.min(1, v);
      gArr[idx] = this.wetGround[idx];
      tintArr[idx * 3] = st.color.r; tintArr[idx * 3 + 1] = st.color.g; tintArr[idx * 3 + 2] = st.color.b;
      waveArr[idx * 2] = st.wave; waveArr[idx * 2 + 1] = st.waveSpeed;
      const ratio = v / Math.max(0.05, this.wetPeak[idx]);
      aArr[idx] = v < 0.01 ? 0 : smooth(0.08, 0.25, ratio) * smooth(0.01, 0.08, v);
    }

    const m4 = _wm4, quat = _wquat.identity(), sc = _wsc, pos = _wpos;
    const sa = this.soilAttr;
    let si = 0;
    const setSoil = (x, y, z, r, fill, seed, fade) => {
      if (si >= this.soilMax) return;
      sa.v.array[si * 4] = fill;
      sa.v.array[si * 4 + 1] = seed;
      sa.v.array[si * 4 + 2] = 0.85 + 0.15 * Math.min(1, r);
      sa.f.array[si] = fade;
      m4.compose(pos.set(x, y, z), quat, sc.set(r * 1.16, 1, r * 1.16));
      this.spotMesh.setMatrixAt(si, m4);
      si++;
    };
    for (const mk of this.marks) {
      const k = Math.max(0, 1 - mk.age / mk.life);
      setSoil(mk.x, mk.y, mk.z, mk.r * (0.6 + 0.4 * k), 0.16 * k, mk.seed, k * k * 0.85);
    }
    for (const p of this.puddles) setSoil(p.x, p.y, p.z, p.r, 0.35 + 0.65 * p.depth, p.seed, Math.min(1, p.depth * 4));
    this.spotMesh.count = si;
    if (any || si || this._hadSpots) {
      this.spotMesh.instanceMatrix.needsUpdate = true;
      sa.v.needsUpdate = sa.f.needsUpdate = true;
      wa.w.needsUpdate = wa.g.needsUpdate = wa.a.needsUpdate = true;
      wa.tint.needsUpdate = wa.wave.needsUpdate = true;
    }
    this._hadSpots = any || si > 0;
  }

  // burbuja: sube hacia la superficie bamboleándose y allí revienta
  bubble(x, y, z, size = 0.03, up = 0.8) {
    if (this.count >= this.MAX) return;
    const i = this.count++, k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = (Math.random() - 0.5) * 0.3; this.vel[k + 1] = up * (0.6 + Math.random() * 0.8); this.vel[k + 2] = (Math.random() - 0.5) * 0.3;
    this.size[i] = size; this.alpha[i] = 0.9; this.life[i] = 8; this.kind[i] = 1; this.streak[i] = 0;
    this.dropPuddle[i] = this.currentPuddle;
    const t = i * 4;
    this.tint[t] = this.tint[t + 1] = this.tint[t + 2] = 1; this.tint[t + 3] = 0; this.useMap[i] = 0;
    this.matA[t] = 0.8; this.matA[t + 1] = 0; this.matA[t + 2] = 0; this.matA[t + 3] = 0;
    this.matB[t] = this.matB[t + 1] = this.matB[t + 2] = 0; this.matB[t + 3] = 1; this.useEmit[i] = 0;
  }

  // nube de burbujas (la cámara o algo entra en el agua)
  bubbles(x, y, z, n = 40, spread = 0.6) {
    for (let i = 0; i < n; i++) this.bubble(x + (Math.random() - 0.5) * spread, y - Math.random() * spread, z + (Math.random() - 0.5) * spread, 0.008 + Math.random() * 0.035, 0.5 + Math.random());
  }

  sheet(geo, x, y, z, sx, sz, uniforms) {
    const color = new THREE.Color(waterSettings(this.layer.world).shallow).lerp(new THREE.Color('#ffffff'), 0.5);
    const u = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), {
      uH: { value: 0 }, uFlare: { value: 0.6 }, uSpike: { value: 0.35 }, uSeed: { value: Math.random() * 50 }, uTime: { value: 0 },
      uAlpha: { value: 0.9 }, uColor: { value: color },
      uSunColor: this._uniform('uSunColor', new THREE.Color('#fff4e0')),
    }, uniforms || {});
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: SHEET_VS, fragmentShader: SHEET_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }));
    m.position.set(x, y, z);
    m.scale.set(sx, 1, sz);
    m.renderOrder = 5;
    m.frustumCulled = false;
    this.group.add(m);
    return m;
  }

  // size: radio (o {sx, sz} medio-ancho/medio-fondo) en metros; mass kg; speed m/s de caída
  spawn(x, y, z, { size = 0.5, sx, sz, mass = 70, speed = 6 } = {}) {
    const P = getGraphics().particles ?? 1;
    sx = Math.max(0.15, sx ?? size); sz = Math.max(0.15, sz ?? size);
    // energía del golpe: más masa y más velocidad = más agua hacia arriba
    const k = Math.max(0.12, Math.min(3.2, Math.sqrt(Math.max(0.05, mass) / 70) * Math.max(0.5, speed) / 7));
    const H = 0.35 + k * 1.25;                 // altura de la corona (m)
    const T = 0.55 + k * 0.28;                 // duración de la corona
    const W = this.layer;
    // agua empujada hacia abajo con la forma del objeto + anillo + espuma
    const rk = waterSettings(W.world).ripples || 0;
    if (rk > 0) {
      W.sim?.disturbEllipse?.(x, z, sx * 1.1, sz * 1.1, (0.06 + k * 0.1) * rk);
      W.sim?.addFoam?.(x, z, sx * 1.3 + 0.25, sz * 1.3 + 0.25, 0.55 + k * 0.15);
    }
    // si el cuerpo cae sobre un charco, el agua reacciona con ondas desde el contacto
    const hit = this.puddleAt(x, z);
    if (hit && Math.abs(hit.y - y) < 0.4 + Math.max(sx, sz) * 0.1) {
      this.puddleRipple(hit, x, z, Math.min(1, 0.45 + k * 0.3));
      this._wetSplat(x, hit.y, z, 0.05 + k * 0.18, 0.4 + Math.max(sx, sz) * 0.4);
    }
    if (this.items.length > 14) this.kill(this.items[0]);
    const it = {
      x, y, z, sx, sz, k, H, T, t: 0,
      crown: this.sheet(this.sheetGeo, x, y, z, sx * 1.05, sz * 1.05, { uFlare: { value: 0.35 + k * 0.15 }, uSpike: { value: 0.22 + k * 0.06 } }),
      jet: null, jetDone: false, emitted: 0,
    };
    this.items.push(it);
    // primeras gotas: salen disparadas desde el borde, hacia arriba y hacia fuera
    const n = Math.round((24 + k * 110) * P);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const up = Math.sqrt(2 * 9.8 * H) * (0.55 + Math.random() * 0.65);
      const out = (0.8 + Math.random() * 2.2) * (0.6 + k * 0.5);
      this.drop(x + ca * sx * (0.9 + Math.random() * 0.25), y + Math.random() * 0.1, z + sa * sz * (0.9 + Math.random() * 0.25),
        ca * out, up, sa * out, 0.025 + Math.random() * 0.05 * (0.6 + k * 0.4));
    }
    // burbujas que deja lo que se hunde
    this.bubbles(x, y - 0.3 - k * 0.3, z, Math.round((15 + k * 40) * P), Math.max(sx, sz));
    // neblina fina
    for (let i = 0; i < n * 0.4; i++) {
      const a = Math.random() * Math.PI * 2;
      this.drop(x + Math.cos(a) * sx, y + 0.05, z + Math.sin(a) * sz, Math.cos(a) * (1 + Math.random() * 2), 1 + Math.random() * 2.5, Math.sin(a) * (1 + Math.random() * 2), 0.012 + Math.random() * 0.015, 1.2);
    }
    return it;
  }

  kill(it) {
    for (const m of [it.crown, it.jet]) if (m) { this.group.remove(m); m.material.dispose(); }
    this.items.splice(this.items.indexOf(it), 1);
  }

  update(dt, camera, renderer) {
    this.time += dt;
    // con un layer falso este uniform es propio; con el real es el mismo objeto
    this.puddleU.uTime.value = this.time;
    this.snowU.uTime.value = this.time;
    const cx = camera?.position?.x ?? this._center?.x ?? 0;
    const cz = camera?.position?.z ?? this._center?.z ?? 0;
    this._center = { x: cx, z: cz };
    this._rebaseWet(cx, cz);
    this._rebaseSnow(cx, cz);
    const P = getGraphics().particles ?? 1;
    // coronas y columnas
    if (this.items.length) for (const it of [...this.items]) {
      it.t += dt;
      const u = it.t / it.T;
      const cu = it.crown.material.uniforms;
      cu.uTime.value = this.time;
      if (u < 1) {
        // sube rápido, se abre y se cae
        const rise = Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - u * 0.25);
        cu.uH.value = it.H * Math.max(0, rise);
        const grow = 1 + u * (0.9 + it.k * 0.25);
        it.crown.scale.set(it.sx * 1.05 * grow, 1, it.sz * 1.05 * grow);
        cu.uAlpha.value = (0.85 - Math.min(0.25, it.k * 0.08)) * (1 - u * u);
        // el borde de la corona se rompe en gotas
        if (u > 0.3) {
          const want = Math.round((u - 0.3) / 0.7 * (40 + it.k * 120) * P);
          for (; it.emitted < want; it.emitted++) {
            const a = Math.random() * Math.PI * 2, rx = it.sx * grow * (1 + 0.5 * u * u), rz = it.sz * grow * (1 + 0.5 * u * u);
            this.drop(it.x + Math.cos(a) * rx, it.y + cu.uH.value * (0.8 + Math.random() * 0.25), it.z + Math.sin(a) * rz,
              Math.cos(a) * (0.6 + Math.random() * 1.4), 0.5 + Math.random() * 2.2, Math.sin(a) * (0.6 + Math.random() * 1.4), 0.03 + Math.random() * 0.04);
          }
        }
      } else if (it.crown.visible) { it.crown.visible = false; }
      // columna central (rebote del agua) para golpes medianos y grandes
      if (!it.jet && !it.jetDone && it.k > 0.45 && u > 0.45) {
        const jr = Math.min(it.sx, it.sz) * 0.45 + 0.08;
        it.jet = this.sheet(this.jetGeo, it.x, it.y, it.z, jr, jr, { uFlare: { value: -0.2 }, uSpike: { value: 0.1 } });
        it.jt = 0; it.JH = it.H * (0.7 + it.k * 0.15); it.JT = 0.45 + it.k * 0.2;
      }
      if (it.jet) {
        it.jt += dt;
        const ju = it.jt / it.JT, ju2 = it.jet.material.uniforms;
        ju2.uTime.value = this.time;
        ju2.uH.value = it.JH * Math.max(0, Math.sin(Math.PI * Math.min(1, ju)));
        ju2.uAlpha.value = 0.95 * (1 - ju * ju * 0.6);
        // en lo alto se rompe en una bola de gotas que cae
        if (ju > 0.5 && !it.jetBurst) {
          it.jetBurst = true;
          const n = Math.round((18 + it.k * 40) * P), top = it.y + ju2.uH.value;
          for (let i = 0; i < n; i++) this.drop(it.x + (Math.random() - 0.5) * 0.2, top, it.z + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 1.6, Math.random() * 2.2, (Math.random() - 0.5) * 1.6, 0.04 + Math.random() * 0.05);
        }
        if (ju >= 1) { this.group.remove(it.jet); it.jet.material.dispose(); it.jet = null; it.jetDone = true; }
      }
      if (u >= 1 && !it.jet && (it.jetDone || it.k <= 0.45)) this.kill(it);
    }
    // gotas con gravedad: al volver al agua hacen una onda pequeña; en el suelo, salpican un poco y lo mojan
    let n = this.count, ripples = 0;
    const later = [];
    this._updateWet(dt);
    this._updateSnow(dt);
    const W = this.layer, pos = this.pos, vel = this.vel;
    const drag = Math.exp(-0.25 * dt);
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (this.kind[i] > 1.5) {
        // copo: velocidad terminal (no acelera como el agua) y deriva con el viento
        const term = Math.max(0.1, this.streak[i]);
        vel[k + 1] += (-term - vel[k + 1]) * Math.min(1, dt * 2.2);
        vel[k] += (Math.sin(this.time * 1.1 + i * 1.7) * 0.16 - vel[k]) * Math.min(1, dt * 1.1);
        vel[k + 2] += (Math.cos(this.time * 0.9 + i * 2.3) * 0.16 - vel[k + 2]) * Math.min(1, dt * 1.1);
        pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
        this.life[i] -= dt;
        let dead = this.life[i] <= 0;
        if (!dead) {
          // El juego da la superficie real debajo del copo: terreno, tejado,
          // coche o personaje. Si hay techo, ese es el que recibe la nieve.
          const sgf = this.snowGroundFn || W.snowGroundFn;
          const gf = this.groundFn || W.groundFn;
          const info = sgf?.(pos[k], pos[k + 2], pos[k + 1] + 0.04);
          const gy = info?.y ?? (gf ? gf(pos[k], pos[k + 2], pos[k + 1] + 0.04) : W.terrain.heightAt(pos[k], pos[k + 2]));
          if (pos[k + 1] <= gy) {
            dead = true;
            this.snowImpact(pos[k], gy, pos[k + 2], this.size[i], info);
          }
        }
        if (dead) {
          n--; const j = n * 3;
          pos[k] = pos[j]; pos[k + 1] = pos[j + 1]; pos[k + 2] = pos[j + 2];
          vel[k] = vel[j]; vel[k + 1] = vel[j + 1]; vel[k + 2] = vel[j + 2];
          this.life[i] = this.life[n]; this.size[i] = this.size[n]; this.alpha[i] = this.alpha[n]; this.kind[i] = this.kind[n]; this.streak[i] = this.streak[n];
          this.dropPuddle[i] = this.dropPuddle[n];
          for (let q = 0; q < 4; q++) {
            this.tint[i * 4 + q] = this.tint[n * 4 + q];
            this.matA[i * 4 + q] = this.matA[n * 4 + q];
            this.matB[i * 4 + q] = this.matB[n * 4 + q];
          }
          this.useMap[i] = this.useMap[n]; this.useEmit[i] = this.useEmit[n];
          i--;
        }
        continue;
      }
      if (this.kind[i] > 0.5) {
        // burbuja
        const surf = W.surfaceAt(pos[k], pos[k + 2]);
        pos[k] += (vel[k] + Math.sin(this.time * 9 + i) * 0.15) * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += (vel[k + 2] + Math.cos(this.time * 8 + i * 1.3) * 0.15) * dt;
        vel[k + 1] = Math.min(1.6, vel[k + 1] + 0.6 * dt);
        this.life[i] -= dt;
        let dead = this.life[i] <= 0 || surf === null;
        if (!dead && pos[k + 1] >= surf - 0.02) { dead = true; if (ripples < 40 && this.size[i] > 0.02) { ripples++; W.sim?.disturb?.(pos[k], pos[k + 2], 0.12, 0.002); } }
        if (dead) {
          n--; const j = n * 3;
          pos[k] = pos[j]; pos[k + 1] = pos[j + 1]; pos[k + 2] = pos[j + 2];
          vel[k] = vel[j]; vel[k + 1] = vel[j + 1]; vel[k + 2] = vel[j + 2];
          this.life[i] = this.life[n]; this.size[i] = this.size[n]; this.alpha[i] = this.alpha[n]; this.kind[i] = this.kind[n]; this.streak[i] = this.streak[n];
          this.dropPuddle[i] = this.dropPuddle[n];
          i--;
        }
        continue;
      }
      const prevY = pos[k + 1];   // altura antes de avanzar: corta la trayectoria, no la atravesamos
      vel[k + 1] -= 9.8 * dt;
      vel[k] *= drag; vel[k + 2] *= drag;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      this.life[i] -= dt;
      let dead = this.life[i] <= 0;
      if (!dead && vel[k + 1] < 0) {
        const s = W.surfaceAt(pos[k], pos[k + 2]);
        const maxY = prevY + 0.02;
        // El juego da el suelo real por debajo de la posición ANTERIOR: caminos,
        // tejados, suelos de modelos y coches. Nada de agua dentro de una casa.
        const info = W.groundInfoFn?.(pos[k], pos[k + 2], maxY);
        let ground = s;
        if (ground === null || ground === undefined || ground > maxY) {
          ground = info?.y ?? (W.groundFn ? W.groundFn(pos[k], pos[k + 2], maxY) : W.terrain.heightAt(pos[k], pos[k + 2]));
        }
        if (Number.isFinite(ground) && pos[k + 1] <= ground) {
          dead = true;
          if (s !== null && s !== undefined && s <= maxY && ripples < 40 && this.size[i] > 0.03) { ripples++; W.sim?.disturb?.(pos[k], pos[k + 2], 0.15, 0.004 + this.size[i] * 0.06); if (Math.random() < 0.3) W.sim?.addFoam?.(pos[k], pos[k + 2], 0.2, 0.2, 0.25); }
          else if ((s === null || s === undefined || s > maxY) && this.size[i] > 0.008 && this.life[i] > 0.3) {
            // Sobre un objeto (tejado, modelo, coche, personaje) solo se oscurece
            // el impacto: los charcos son del suelo, nunca del encima del objeto.
            // `info.handle` es null cuando la superficie es el terreno.
            this.wetImpact(pos[k], ground, pos[k + 2], 0.025 + this.size[i] * 2.2, this.dropPuddle[i], { markOnly: !!(info && info.handle) });
            if (this.size[i] > 0.014 && later.length < 60) for (let q = 0; q < 2; q++) later.push([pos[k], ground + 0.01, pos[k + 2], (Math.random() - 0.5) * 0.9, 0.5 + Math.random() * 0.8, (Math.random() - 0.5) * 0.9, this.size[i] * 0.35]);
          }
        }
      }
      if (this.life[i] < 0.4) this.alpha[i] = Math.max(0, this.life[i] / 0.4) * 0.95;
      if (dead) {
        // quita la gota: la última ocupa su sitio
        n--;
        const j = n * 3;
        pos[k] = pos[j]; pos[k + 1] = pos[j + 1]; pos[k + 2] = pos[j + 2];
        vel[k] = vel[j]; vel[k + 1] = vel[j + 1]; vel[k + 2] = vel[j + 2];
        this.life[i] = this.life[n]; this.size[i] = this.size[n]; this.alpha[i] = this.alpha[n]; this.kind[i] = this.kind[n]; this.streak[i] = this.streak[n];
        this.dropPuddle[i] = this.dropPuddle[n];
        for (let q = 0; q < 4; q++) {
          this.tint[i * 4 + q] = this.tint[n * 4 + q];
          this.matA[i * 4 + q] = this.matA[n * 4 + q];
          this.matB[i * 4 + q] = this.matB[n * 4 + q];
        }
        this.useMap[i] = this.useMap[n]; this.useEmit[i] = this.useEmit[n];
        i--;
      }
    }
    this.count = n;
    for (const d of later) this.drop(d[0], d[1], d[2], d[3], d[4], d[5], d[6], 0.35);
    n = this.count;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      this.param[p] = this.size[i]; this.param[p + 1] = this.alpha[i]; this.param[p + 2] = this.kind[i]; this.param[p + 3] = this.streak[i];
    }
    this.points.count = n;
    if (n || this._had) {
      this.aPos.needsUpdate = this.aVel.needsUpdate = this.aParam.needsUpdate = true;
      this.aTint.needsUpdate = this.aUseMap.needsUpdate = true;
      this.aMatA.needsUpdate = this.aMatB.needsUpdate = this.aUseEmit.needsUpdate = true;
    }
    this._had = n > 0;
  }

  dispose() {
    for (const it of [...this.items]) this.kill(it);
    this.points.geometry.dispose(); this.points.material.dispose();
    this.spotMesh.geometry.dispose(); this.spotMesh.material.dispose();
    this.puddleMesh.geometry.dispose(); this.puddleMesh.material.dispose();
    this.snowMesh.geometry.dispose(); this.snowMesh.material.dispose();
    this.dentMesh.geometry.dispose(); this.dentMesh.material.dispose();
    this.sheetGeo.dispose(); this.jetGeo.dispose();
  }
}

// ======================= Gotas de lava =======================
// De vez en cuando la lava escupe gotas incandescentes (más de la fuente), que vuelan,
// caen y se quedan en el suelo enfriándose (de naranja a roca negra). Al reventar las burbujas saltan salpicaduras.
class LavaFX {
  constructor(layer) {
    this.layer = layer;
    const MAX = this.MAX = 1200;
    this.pos = new Float32Array(MAX * 3); this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX); this.size = new Float32Array(MAX); this.heat = new Float32Array(MAX); this.kind = new Uint8Array(MAX);
    this.count = 0; this.t = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aHeat = new THREE.BufferAttribute(this.heat, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aSize', this.aSize); g.setAttribute('aHeat', this.aHeat);
    g.setDrawRange(0, 0);
    const lu = layer.lavaUniforms;
    this.u = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), { uScale: { value: 400 }, uHot: lu.uHot, uMid: lu.uMid, uCrustCol: lu.uCrustCol, uGlow: lu.uGlow });
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: LAVADROP_VS, fragmentShader: LAVADROP_FS, transparent: true, depthWrite: true, fog: true }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  add(x, y, z, vx, vy, vz, size, kind = 0, life = 12) {
    if (this.count >= this.MAX) return;
    const i = this.count++, k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.size[i] = size; this.heat[i] = 1; this.kind[i] = kind; this.life[i] = life;
  }

  update(dt, renderer) {
    const W = this.layer, L = lavaSettings(W.world), src = W.lavaSources || [];
    if (renderer) this.u.uScale.value = renderer.domElement.height * 0.5;
    this.t += dt;
    const P = Math.min(1.5, getGraphics().particles ?? 1);
    if (src.length && dt > 0) {
      // bombas: más frecuentes cuanta más lava hay (y las fuentes de salida saltan más)
      const rate = L.bombs * Math.min(6, 0.25 + src.length * 0.02) * P;
      if (Math.random() < rate * dt) {
        const s0 = src[Math.floor(Math.random() * src.length)];
        const big = Math.random() < 0.35;
        const n = big ? 6 + Math.floor(Math.random() * 10) : 2 + Math.floor(Math.random() * 4);
        const up = big ? 5 + Math.random() * 6 : 2.5 + Math.random() * 3;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, sp = (big ? 1.2 : 0.6) + Math.random() * (big ? 3 : 1.4);
          this.add(s0[0] + (Math.random() - 0.5) * 1.2, s0[1] + 0.1, s0[2] + (Math.random() - 0.5) * 1.2, Math.cos(a) * sp, up * (0.6 + Math.random() * 0.5), Math.sin(a) * sp, (big ? 0.07 : 0.04) + Math.random() * (big ? 0.12 : 0.05));
        }
      }
      // salpicaduras de burbujas que revientan
      if (L.bubbles > 0 && Math.random() < Math.min(8, src.length * 0.06) * L.bubbles * P * dt) {
        const s0 = src[Math.floor(Math.random() * src.length)];
        const x = s0[0] + (Math.random() - 0.5) * 1.6, z = s0[2] + (Math.random() - 0.5) * 1.6;
        for (let i = 0; i < 4 + Math.random() * 5; i++) { const a = Math.random() * 6.283, sp = 0.4 + Math.random() * 1.2; this.add(x, s0[1] + 0.05, z, Math.cos(a) * sp, 1.2 + Math.random() * 1.8, Math.sin(a) * sp, 0.025 + Math.random() * 0.03); }
      }
    }
    const T = W.terrain, pos = this.pos, vel = this.vel;
    let n = this.count;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      this.life[i] -= dt;
      if (this.kind[i] === 0) {
        vel[k + 1] -= 9.8 * dt;
        pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
        this.heat[i] = Math.max(0.5, this.heat[i] - dt * 0.08);
        if (vel[k + 1] < 0) {
          const t = T.tileAt(pos[k], pos[k + 2]);
          const lava = isLava(t), gy = lava ? waterBaseY(t) : T.heightAt(pos[k], pos[k + 2]);
          if (pos[k + 1] <= gy) {
            if (lava || W.lavaTiles?.has?.(this._tile(pos[k], pos[k + 2])) || !isFinite(gy)) this.life[i] = 0;   // vuelve a la lava
            else if (hasWater(t)) { this.life[i] = 0; W.splashes?.bubbles?.(pos[k], gy - 0.1, pos[k + 2], 3, 0.1); }
            else { this.kind[i] = 1; pos[k + 1] = gy + this.size[i] * 0.3; this.life[i] = 8; this.size[i] *= 1.5; }   // se queda en el suelo
          }
        }
      } else {
        // en el suelo: se enfría (naranja → roca negra) y se desvanece
        this.heat[i] = Math.max(0, this.heat[i] - dt * 0.3);
        if (this.life[i] < 1.2) this.heat[i] = -1 + this.life[i] / 1.2 * 0.999;
      }
      if (this.life[i] <= 0) {
        n--; const j = n * 3;
        pos[k] = pos[j]; pos[k + 1] = pos[j + 1]; pos[k + 2] = pos[j + 2];
        vel[k] = vel[j]; vel[k + 1] = vel[j + 1]; vel[k + 2] = vel[j + 2];
        this.life[i] = this.life[n]; this.size[i] = this.size[n]; this.heat[i] = this.heat[n]; this.kind[i] = this.kind[n];
        i--;
      }
    }
    this.count = n;
    this.points.geometry.setDrawRange(0, n);
    if (n || this._had) this.aPos.needsUpdate = this.aSize.needsUpdate = this.aHeat.needsUpdate = true;
    this._had = n > 0;
  }

  _tile(x, z) { const w = this.layer.world, S = w.size, ts = w.tileSize, o = -S * ts / 2; return Math.floor((z - o) / ts) * S + Math.floor((x - o) / ts); }
}

// ======================= Capa de agua =======================
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export class WaterLayer {
  constructor(terrain) {
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'Agua';
    this.sim = new RippleSim(128, 0.5);
    this.meshes = [];
    this.reflector = null;
    this.uniforms = {
      uTime: { value: 0 }, uWaves: { value: 0.4 }, uSpeed: { value: 1 }, uOpacity: { value: 0.55 }, uClarity: { value: 3 },
      uReflOn: { value: 0 }, uReflStr: { value: 0.85 }, uFoamOn: { value: 1 }, uSimOn: { value: 1 }, uRipples: { value: 1 },
      uShallow: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() }, uSunColor: { value: new THREE.Color(1, 0.97, 0.9) },
      uSky: { value: new THREE.Color('#8ec5ff') }, uHorizon: { value: new THREE.Color('#d8ecff') },
      uSim: { value: this.sim.tex }, uSimRect: { value: this.sim.rect }, uSimTexel: { value: 1 / 128 }, uTide: { value: 0 }, uSimCell: { value: 0.5 },
      uWind: { value: new THREE.Vector2(1, 0) },
      tWaterTex: { value: null }, uTexOn: { value: 0 }, uTexScale: { value: 0.15 }, uTexStr: { value: 0.5 },
      tFoamTex: { value: null }, uFoamTexOn: { value: 0 }, uFoamTexScale: { value: 0.4 },
      tWaveNormal: { value: waveNormalTexture() }, tFoamDef: { value: foamDefTexture() }, tTerrH: { value: null }, uTerrRect: { value: new THREE.Vector4(0, 0, 1, 0) },
      tReflect: { value: null }, uTexMatrix: { value: new THREE.Matrix4() }, uReflInv: { value: new THREE.Matrix4() },
    };
    this.lavaUniforms = {
      uTime: this.uniforms.uTime, uSpeed: { value: 0.25 }, uGlow: { value: 1.6 }, uCrust: { value: 0.55 },
      uHot: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uCrustCol: { value: new THREE.Color() },
      uFlowSpd: { value: 0.8 }, uFront: { value: 1e5 }, uBubbles: { value: 1 },
    };
    this.lavaFx = new LavaFX(this);
    this.group.add(this.lavaFx.points);
    this.animateLava = false;   // en el juego la colada avanza desde que empieza
    this.lavaHot = new Map();
    this._lastFrame = -1;
    this._last = performance.now();
    // marea
    this.tide = 0; this._tideFrom = 0; this._tideTo = 0; this._tideT = 0; this._tideDur = 0;
    tideState.y = 0;
    // salpicaduras (no se borran al reconstruir el agua)
    this.splashes = new Splashes(this);
    this.group.add(this.splashes.group);
    // algas y peces
    this.marine = new MarineLife(this);
    this.group.add(this.marine.group);
  }

  // Marea: sube (+) o baja (-) toda el agua tantos metros, en "secs" segundos (suave)
  setTide(meters, secs = 0) {
    this._tideFrom = this.tide; this._tideTo = +meters || 0;
    this._tideT = 0; this._tideDur = Math.max(0, +secs || 0);
    if (!this._tideDur) this._applyTide(this._tideTo);
  }

  _applyTide(y) {
    this.tide = y;
    tideState.y = y;
    this.uniforms.uTide.value = y;
    for (const m of this.meshes) if (m.userData.water) m.position.y = y;
    if (this.reflector) this.reflector.position.y = (this.reflector.userData.baseY ?? this.reflector.position.y) + y;
  }

  // ---------- Coladas de lava ----------
  // Desde cada borde por el que la lava se desborda, baja por la ladera (siempre por lo más bajo),
  // se va enfriando y, cuando pasa el tiempo de enfriamiento, termina en roca.
  buildLavaFlows() {
    this.lavaHot = new Map();
    this.lavaTiles = new Set();   // casillas por las que pasa una colada (sin hierba)
    this._lavaT0 = performance.now();
    const L = lavaSettings(this.world);
    const w = this.world, S = w.size, ts = w.tileSize, o = -S * ts / 2, T = this.terrain;
    // fuentes de lava (de donde saltan gotas): las casillas de lava
    this.lavaSources = [];
    for (let i = 0; i < w.tiles.length; i++) { const t = w.tiles[i]; if (isLava(t)) this.lavaSources.push([o + ((i % S) + 0.5) * ts, waterBaseY(t), o + (((i / S) | 0) + 0.5) * ts, 1]); }
    if (!L.overflow) return;
    const at = (ix, iz) => (ix >= 0 && iz >= 0 && ix < S && iz < S ? w.tiles[iz * S + ix] : null);
    const ground = (ix, iz) => { const h = T.heightAt(o + (ix + 0.5) * ts, o + (iz + 0.5) * ts); return isFinite(h) ? h : 1e9; };
    const maxLen = Math.min(120, L.coolTime * L.flowSpeed);
    const starts = [], used = new Set();
    for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
      const A = at(ix, iz);
      if (!isLava(A)) continue;
      for (const [dx, dz] of DIRS4) {
        const B = at(ix + dx, iz + dz);
        if (!B || hasWater(B) || B.t === 'void') continue;
        if (!(ground(ix + dx, iz + dz) < waterBaseY(A) - 0.25)) continue;
        const k = (iz + dz) * S + ix + dx;
        if (used.has(k)) continue;
        used.add(k);
        starts.push({ ix: ix + dx, iz: iz + dz, dx, dz, y0: waterBaseY(A), ax: ix, az: iz });
      }
    }
    if (!starts.length) return;
    const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const taken = new Set(), paths = [];
    const mat = new THREE.ShaderMaterial({ uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), this.lavaUniforms), vertexShader: LAVAFLOW_VS, fragmentShader: LAVAFLOW_FS, fog: true, side: THREE.DoubleSide });
    const rockMat = new THREE.MeshStandardMaterial({ color: '#2a2422', roughness: 0.95, flatShading: true });
    let lights = 0;
    for (const st of starts.slice(0, 40)) {
      if (taken.has(st.iz * S + st.ix)) continue;
      // camino ladera abajo
      const path = [[o + (st.ax + 0.5) * ts + st.dx * ts * 0.5, o + (st.az + 0.5) * ts + st.dz * ts * 0.5]];
      let cx = st.ix, cz = st.iz, pdx = st.dx, pdz = st.dz, len = ts * 0.5;
      const seen = new Set([cz * S + cx]);
      while (len < maxLen) {
        path.push([o + (cx + 0.5) * ts, o + (cz + 0.5) * ts]);
        taken.add(cz * S + cx);
        let best = null;
        const g0 = ground(cx, cz);
        for (const [dx, dz] of D8) {
          const nx = cx + dx, nz = cz + dz, t = at(nx, nz);
          if (!t || seen.has(nz * S + nx) || t.t === 'void') continue;
          if (hasWater(t) && !isLava(t)) continue;
          const diag = dx && dz ? 1.414 : 1;
          const g = ground(nx, nz);
          const score = (g - g0) / diag - (dx * pdx + dz * pdz) * 0.04 / diag;
          if (!best || score < best.score) best = { nx, nz, g, score, dx, dz, diag };
        }
        if (!best || best.g > g0 + 0.05) break;      // hondonada: la lava se queda ahí
        if (hasWater(at(best.nx, best.nz))) break;
        cx = best.nx; cz = best.nz; pdx = best.dx; pdz = best.dz;
        seen.add(cz * S + cx);
        len += ts * best.diag;
      }
      if (path.length < 2) continue;
      // suaviza el recorrido y lo muestrea cada 0,3 m
      let P = path;
      for (let it = 0; it < 2; it++) {
        const Q2 = [P[0]];
        for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1]; Q2.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
        Q2.push(P[P.length - 1]); P = Q2;
      }
      const samples = [P[0]]; let acc = 0;
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i]; acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (acc >= 0.3 || i === P.length - 1) { samples.push(b); acc = 0; }
      }
      let total = 0; const dist = [0];
      for (let i = 1; i < samples.length; i++) { total += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]); dist.push(total); }
      paths.push({ samples, dist, total, st });
    }
    if (!paths.length) return;
    // ---- las coladas se juntan: se reparte el grosor en una rejilla; donde coinciden, la lava es más gruesa ----
    const G = 0.5;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of paths) for (const [x, z] of p.samples) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    x0 -= ts * 1.5; z0 -= ts * 1.5; x1 += ts * 1.5; z1 += ts * 1.5;
    const NX = Math.ceil((x1 - x0) / G) + 1, NZ = Math.ceil((z1 - z0) / G) + 1;
    const thick = new Float32Array(NX * NZ), age = new Float32Array(NX * NZ).fill(9), dmin = new Float32Array(NX * NZ).fill(1e9), dirX = new Float32Array(NX * NZ), dirZ = new Float32Array(NX * NZ);
    for (const p of paths) {
      const mine = new Map();
      const { samples, dist, total } = p;
      for (let i = 0; i < samples.length; i++) {
        const [x, z] = samples[i], u = dist[i] / Math.max(0.01, total);
        const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
        let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const r = ts * 0.62 * (1 - 0.25 * u) * (0.85 + 0.3 * Math.sin(dist[i] * 1.3 + p.st.ix));
        const amp = 0.26 * (1 - 0.35 * u);
        const ci = Math.round((x - x0) / G), cj = Math.round((z - z0) / G), rr = Math.ceil(r / G);
        for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) {
          const ii = ci + di, jj = cj + dj;
          if (ii < 0 || jj < 0 || ii >= NX || jj >= NZ) continue;
          const d = Math.hypot(di * G + (ci * G + x0 - x), dj * G + (cj * G + z0 - z)) / r;
          if (d >= 1) continue;
          const k = jj * NX + ii, wv = (1 - d * d) * amp;
          if ((mine.get(k) || 0) < wv) mine.set(k, wv);
          age[k] = Math.min(age[k], u); dmin[k] = Math.min(dmin[k], dist[i]);
          dirX[k] += tx * (1 - d); dirZ[k] += tz * (1 - d);
        }
      }
      for (const [k, v] of mine) thick[k] += v;   // donde se juntan dos coladas, se suman
    }
    // suaviza
    for (let pass = 0; pass < 2; pass++) {
      const T0 = thick.slice();
      for (let j = 1; j < NZ - 1; j++) for (let i = 1; i < NX - 1; i++) {
        const k = j * NX + i;
        thick[k] = (T0[k] * 4 + T0[k - 1] + T0[k + 1] + T0[k - NX] + T0[k + NX]) / 8;
      }
    }
    // malla: una sábana de lava sobre el terreno, más alta donde es más gruesa
    const pos = [], aU = [], aD = [], aT = [], aDir = [], idx = [], vid = new Int32Array(NX * NZ).fill(-1);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      // vértice si alguna celda vecina tiene lava
      let near = false;
      for (let dj = 0; dj <= 1 && !near; dj++) for (let di = 0; di <= 1 && !near; di++) { const kk = (j - dj) * NX + (i - di); if (j - dj >= 0 && i - di >= 0 && thick[kk] > 0.02) near = true; }
      if (!near && thick[k] <= 0.02) continue;
      const x = x0 + i * G, z = z0 + j * G, gy = T.heightAt(x, z);
      const th = Math.min(0.9, thick[k]);
      vid[k] = pos.length / 3;
      pos.push(x, (isFinite(gy) ? gy : 0) + 0.03 + th, z);
      // si la casilla no la tocó ninguna colada (borde suavizado), toma la edad de la vecina
      let u = age[k], dd = dmin[k];
      if (u > 1.5) { for (const kk of [k - 1, k + 1, k - NX, k + NX]) if (kk >= 0 && kk < age.length && age[kk] < u) { u = age[kk]; dd = dmin[kk]; } }
      aU.push(Math.min(1, u)); aD.push(Math.min(dd, 1e4)); aT.push(th);
      aDir.push(dirX[k], dirZ[k]);
      if (th > 0.02) {
        const ti = Math.floor((z - o) / ts) * S + Math.floor((x - o) / ts);
        this.lavaTiles.add(ti);
        if (u < 0.75) { if (!this.lavaHot.has(ti) || this.lavaHot.get(ti) > dd) this.lavaHot.set(ti, dd); }
      }
    }
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = vid[j * NX + i], b = vid[j * NX + i + 1], c = vid[(j + 1) * NX + i], d = vid[(j + 1) * NX + i + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      if (Math.max(thick[j * NX + i], thick[j * NX + i + 1], thick[(j + 1) * NX + i], thick[(j + 1) * NX + i + 1]) <= 0.02) continue;
      idx.push(a, c, b, b, c, d);
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aU', new THREE.Float32BufferAttribute(aU, 1));
      g.setAttribute('aD', new THREE.Float32BufferAttribute(aD, 1));
      g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
      g.setAttribute('aDir', new THREE.Float32BufferAttribute(aDir, 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.userData.lavaFlow = true;
      m.renderOrder = 1;
      this.group.add(m); this.meshes.push(m);
    }
    for (const p of paths) {
      const { samples, total, st } = p;
      // al final: un montón de roca solidificada
      const [ex, ez] = samples[samples.length - 1];
      const rg = new THREE.IcosahedronGeometry(1, 1);
      const rp = rg.getAttribute('position');
      const hk = (x, y, z) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return v - Math.floor(v); };
      for (let i = 0; i < rp.count; i++) { const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i), k = 0.75 + hk(x, y, z) * 0.5; rp.setXYZ(i, x * k, Math.max(0, y) * k, z * k); }
      rg.computeVertexNormals();
      const rock = new THREE.Mesh(rg, rockMat);
      const rw = ts * 0.5;
      rock.scale.set(rw, 0.4, rw);
      rock.position.set(ex, (T.heightAt(ex, ez) || 0) - 0.05, ez);
      rock.castShadow = rock.receiveShadow = true;
      rock.userData.lavaRock = true;
      rock.visible = !this.animateLava;
      rock.userData.showAt = total;
      this.group.add(rock); this.meshes.push(rock);
      // la salida también es una fuente: de ahí saltan gotas
      this.lavaSources.push([samples[0][0], T.heightAt(samples[0][0], samples[0][1]) + 0.3, samples[0][1], 0.6]);
      if (lights < 4) { const l = new THREE.PointLight(L.mid, 8 * L.glow, 9, 1.6); const s0 = samples[Math.min(samples.length - 1, 3)]; l.position.set(s0[0], T.heightAt(s0[0], s0[1]) + 1, s0[1]); this.group.add(l); lights++; }
    }
  }

  // ¿Hay lava caliente de una colada en (x, z)?
  lavaHotAt(x, z) {
    if (!this.lavaHot.size) return false;
    const w = this.world, S = w.size, ts = w.tileSize, o = -S * ts / 2;
    const ix = Math.floor((x - o) / ts), iz = Math.floor((z - o) / ts);
    const d = this.lavaHot.get(iz * S + ix);
    return d !== undefined && d <= this.lavaUniforms.uFront.value;
  }

  // ---------- Corrientes ----------
  // Cada casilla de agua tiene un vector de corriente (m/s):
  //  · pintado a mano (t.fd = ángulo en grados, t.fs = velocidad)
  //  · automático: el agua corre hacia donde cae (cascadas de salida), más rápido en los ríos estrechos
  // ¿Agua abierta (mar, lago) o río? Por casilla: 0 = estrecho (río, canal), 1 = abierto.
  // Hay olas solo donde el agua es más ancha de unas 4 casillas.
  computeOpen(byLevel) {
    const w = this.world, S = w.size, tiles = w.tiles;
    const D = new Float32Array(S * S).fill(-1);
    const key = (t) => (t.lq === 'lava' ? 'L' : 'W') + t.w;
    const q = [];
    // distancia (en casillas) a la tierra o a agua de otro nivel
    for (let i = 0; i < S * S; i++) {
      const t = tiles[i];
      if (!hasWater(t) || t.lq === 'lava') continue;
      const ix = i % S, iz = (i / S) | 0;
      let edge = false;
      for (const [dx, dz] of DIRS4) { const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue; const u = tiles[nz * S + nx]; if (!hasWater(u) || key(u) !== key(t)) edge = true; }
      if (edge) { D[i] = 0; q.push(i); }
    }
    for (let h = 0; h < q.length; h++) {
      const i = q[h], ix = i % S, iz = (i / S) | 0;
      for (const [dx, dz] of DIRS4) {
        const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
        const j = nz * S + nx, t = tiles[j];
        if (D[j] >= 0 || !hasWater(t) || t.lq === 'lava') continue;
        D[j] = D[i] + 1; q.push(j);
      }
    }
    // ancho del agua alrededor (la orilla de un mar también es "abierta"): máximo de la distancia en 3 casillas
    let M = D.slice();
    for (let it = 0; it < 3; it++) {
      const M2 = M.slice();
      for (let i = 0; i < S * S; i++) {
        if (D[i] < 0) continue;
        const ix = i % S, iz = (i / S) | 0;
        for (const [dx, dz] of DIRS4) { const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue; const j = nz * S + nx; if (D[j] >= 0 && key(tiles[j]) === key(tiles[i]) && M[j] > M2[i]) M2[i] = M[j]; }
      }
      M = M2;
    }
    const O = this.open = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) if (D[i] >= 0) O[i] = Math.max(0, Math.min(1, (M[i] - 1) / 1.5));
    // un cuerpo de agua sin ninguna zona de 4×4 es un río o un estanque: sin olas en todo él
    const seen = new Uint8Array(S * S);
    for (let i0 = 0; i0 < S * S; i0++) {
      if (seen[i0] || D[i0] < 0) continue;
      const body = [i0]; seen[i0] = 1; let maxD = 0;
      for (let h = 0; h < body.length; h++) {
        const i = body[h], ix = i % S, iz = (i / S) | 0; maxD = Math.max(maxD, D[i]);
        for (const [dx, dz] of DIRS4) { const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue; const j = nz * S + nx; if (!seen[j] && D[j] >= 0 && key(tiles[j]) === key(tiles[i])) { seen[j] = 1; body.push(j); } }
      }
      if (maxD < 2) for (const i of body) O[i] = 0;
    }
    this.openDist = D;
  }

  openAt(x, z) {
    const O = this.open, w = this.world;
    if (!O) return 1;
    const S = w.size, ts = w.tileSize, o = -S * ts / 2;
    const fx = (x - o) / ts - 0.5, fz = (z - o) / ts - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz;
    let v = 0, ws = 0;
    for (const [dx, dz, k] of [[0, 0, (1 - ax) * (1 - az)], [1, 0, ax * (1 - az)], [0, 1, (1 - ax) * az], [1, 1, ax * az]]) {
      const cx = ix + dx, cz = iz + dz;
      if (cx < 0 || cz < 0 || cx >= S || cz >= S || k <= 0 || !hasWater(w.tiles[cz * S + cx])) continue;
      v += O[cz * S + cx] * k; ws += k;
    }
    return ws > 0 ? v / ws : 0;
  }

  // Corrientes: los ríos corren hacia el mar o lago más cercano (o hacia su cascada de salida);
  // el agua abierta no corre. Se puede pintar a mano (t.fd = ángulo, t.fs = velocidad).
  computeFlow(byLevel, falls) {
    const w = this.world, S = w.size, tiles = w.tiles, s = waterSettings(w);
    const F = this.flow = new Float32Array(S * S * 2);
    const O = this.open;
    const key = (t) => (t.lq === 'lava' ? 'L' : 'W') + t.w;
    const seen = new Uint8Array(S * S);
    const outs = new Set(falls.filter((f) => !f.lava).map((f) => f.iz * S + f.ix));
    const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    if (s.autoFlow) for (const [kk, list] of byLevel) {
      if (kk[0] === 'L') continue;
      for (const [sx, sz] of list) {
        const i0 = sz * S + sx;
        if (seen[i0]) continue;
        const body = [i0]; seen[i0] = 1;
        for (let q = 0; q < body.length; q++) {
          const i = body[q], ix = i % S, iz = (i / S) | 0;
          for (const [dx, dz] of D4) {
            const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
            const j = nz * S + nx, t = tiles[j];
            if (!seen[j] && hasWater(t) && key(t) === kk) { seen[j] = 1; body.push(j); }
          }
        }
        const inBody = new Set(body);
        // salidas: cascadas hacia abajo y el agua abierta (mar/lago) a la que llega el río
        let sinks = body.filter((i) => outs.has(i) || O[i] >= 0.5);
        if (!sinks.length) {
          // río suelto: corre hacia su extremo más bajo
          const ends = body.filter((i) => { const ix = i % S, iz = (i / S) | 0; let n = 0; for (const [dx, dz] of D4) if (inBody.has((iz + dz) * S + ix + dx)) n++; return n <= 1; });
          const cand = ends.length ? ends : body;
          let best = cand[0];
          for (const i of cand) if (tiles[i].h < tiles[best].h) best = i;
          if (body.length > 2) sinks = [best];
        }
        if (!sinks.length) continue;
        const dist = new Map(sinks.map((i) => [i, 0]));
        for (let q = 0, qq = [...sinks]; q < qq.length; q++) {
          const i = qq[q], ix = i % S, iz = (i / S) | 0;
          for (const [dx, dz] of D4) {
            const j = (iz + dz) * S + ix + dx;
            if (inBody.has(j) && !dist.has(j)) { dist.set(j, dist.get(i) + 1); qq.push(j); }
          }
        }
        for (const i of body) {
          const ix = i % S, iz = (i / S) | 0, d0 = dist.get(i) ?? 0;
          let vx = 0, vz = 0;
          for (const [dx, dz] of D4) { const d1 = dist.get((iz + dz) * S + ix + dx); if (d1 !== undefined) { vx += (d0 - d1) * dx; vz += (d0 - d1) * dz; } }
          if (outs.has(i)) for (const f of falls) if (f.ix === ix && f.iz === iz) { vx += f.dx * 2; vz += f.dz * 2; }
          const l = Math.hypot(vx, vz);
          // en el agua abierta casi no hay corriente (solo en la desembocadura)
          const k = outs.has(i) ? 1 : (1 - O[i]) * (O[i] >= 0.5 ? 0.35 : 1);
          if (l > 0) { F[i * 2] = vx / l * s.flowSpeed * k; F[i * 2 + 1] = vz / l * s.flowSpeed * k; }
        }
      }
    }
    // corrientes pintadas a mano
    for (let i = 0; i < S * S; i++) {
      const t = tiles[i];
      if (hasWater(t) && t.fd !== undefined && t.fd !== null) { const a = t.fd * Math.PI / 180; F[i * 2] = Math.cos(a) * (t.fs ?? s.flowSpeed); F[i * 2 + 1] = Math.sin(a) * (t.fs ?? s.flowSpeed); }
    }
    // suavizado (2 pasadas) solo entre casillas de agua
    for (let pass = 0; pass < 2; pass++) {
      const G = F.slice();
      for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
        const i = iz * S + ix;
        if (!hasWater(tiles[i]) || tiles[i].lq === 'lava') continue;
        let ax = G[i * 2] * 2, az = G[i * 2 + 1] * 2, n = 2;
        for (const [dx, dz] of D4) { const nx = ix + dx, nz = iz + dz; if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue; const j = nz * S + nx; if (hasWater(tiles[j]) && tiles[j].lq !== 'lava') { ax += G[j * 2]; az += G[j * 2 + 1]; n++; } }
        F[i * 2] = ax / n; F[i * 2 + 1] = az / n;
      }
    }
  }

  // corriente en (x, z) en m/s → [vx, vz] (interpolada entre casillas)
  flowAt(x, z) {
    const F = this.flow, w = this.world;
    if (!F) return [0, 0];
    const S = w.size, ts = w.tileSize, o = -S * ts / 2;
    const fx = (x - o) / ts - 0.5, fz = (z - o) / ts - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz;
    let vx = 0, vz = 0, wsum = 0;
    for (const [dx, dz, k] of [[0, 0, (1 - ax) * (1 - az)], [1, 0, ax * (1 - az)], [0, 1, (1 - ax) * az], [1, 1, ax * az]]) {
      const cx = ix + dx, cz = iz + dz;
      if (cx < 0 || cz < 0 || cx >= S || cz >= S || k <= 0) continue;
      const t = w.tiles[cz * S + cx];
      if (!hasWater(t)) continue;
      const i = (cz * S + cx) * 2;
      vx += F[i] * k; vz += F[i + 1] * k; wsum += k;
    }
    return wsum > 0 ? [vx / wsum, vz / wsum] : [0, 0];
  }

  // chapuzón: algo cae al agua (tamaño en metros, masa en kg, velocidad de caída en m/s)
  splash(x, z, opts = {}) {
    const y = this.surfaceAt(x, z);
    if (y === null) return false;
    this.splashes.spawn(x, y, z, opts);
    return true;
  }

  get world() { return this.terrain.world; }

  dispose() {
    for (const o of [...this.group.children]) {
      if (o === this.splashes?.group || o === this.marine?.group || o === this.lavaFx?.points) continue;
      this.group.remove(o);
      o.geometry?.dispose();
      if (o.material && !o.material.userData?.shared) o.material.dispose();
      if (o.isReflector) o.dispose?.();
    }
    this.meshes = [];
    this.reflector = null;
  }

  applySettings() {
    const s = waterSettings(this.world), u = this.uniforms;
    u.uWaves.value = s.waves; u.uSpeed.value = s.waveSpeed; u.uOpacity.value = s.opacity; u.uClarity.value = s.clarity;
    u.uReflStr.value = s.reflectStrength; u.uFoamOn.value = s.foam ? 1 : 0; u.uRipples.value = s.ripples; u.uSimOn.value = s.ripples > 0 && !this.simOff ? 1 : 0;
    u.uShallow.value.set(s.shallow); u.uDeep.value.set(s.deep);
    const wa = (s.wind || 0) * Math.PI / 180;
    u.uWind.value.set(Math.cos(wa), Math.sin(wa));
    u.uTexScale.value = s.textureScale; u.uTexStr.value = s.textureStrength; u.uFoamTexScale.value = s.foamTextureScale;
    // texturas propias (se cargan una vez)
    if (s.texture !== this._texId) {
      this._texId = s.texture; u.uTexOn.value = 0;
      if (s.texture) loadAssetTexture(this.world, s.texture).then((t) => { if (t && this._texId === s.texture) { u.tWaterTex.value = t; u.uTexOn.value = 1; } });
    }
    if (s.foamTexture !== this._foamTexId) {
      this._foamTexId = s.foamTexture; u.uFoamTexOn.value = 0;
      if (s.foamTexture) loadAssetTexture(this.world, s.foamTexture).then((t) => { if (t && this._foamTexId === s.foamTexture) { u.tFoamTex.value = t; u.uFoamTexOn.value = 1; } });
    }
    const L = lavaSettings(this.world), lu = this.lavaUniforms;
    lu.uSpeed.value = L.speed; lu.uGlow.value = L.glow; lu.uCrust.value = L.crustAmount;
    lu.uHot.value.set(L.hot); lu.uMid.value.set(L.mid); lu.uCrustCol.value.set(L.crust);
    lu.uFlowSpd.value = L.flowSpeed;
    lu.uBubbles.value = L.bubbles;
    const sky = _wSky.set(this.world.sky || '#8ec5ff');
    u.uSky.value.copy(sky).multiplyScalar(0.9); u.uHorizon.value.copy(sky).lerp(_wWhite, 0.45);
  }

  build() {
    this._build();
    this.marine.build(waterSettings(this.world), getGraphics()).catch((e) => console.warn('Vida marina:', e));
  }

  _build() {
    this.dispose();
    this.lavaSources = [];
    this.applySettings();
    const s = waterSettings(this.world);
    const Q = waterQuality();
    // la simulación de ondas cambia de resolución con la calidad
    this.simOff = !Q.simN;
    if (this.simOff) { this.uniforms.uSimOn.value = 0; }
    if (!this.simOff && (this.sim.n !== Q.simN || this.sim.cell !== Q.simCell || this.sim.float !== Q.float)) {
      this.sim.tex.dispose();
      this.sim = new RippleSim(Q.simN, Q.simCell, Q.float);
      this.uniforms.uSim.value = this.sim.tex; this.uniforms.uSimRect.value = this.sim.rect;
    }
    this.uniforms.uSimTexel.value = 1 / Math.max(16, Q.simN);
    this.uniforms.uSimCell.value = Q.simCell;
    this.quality = getGraphics().water;
    const w = this.world, S = w.size, ts = w.tileSize, o = -S * ts / 2, T = this.terrain;
    const tiles = w.tiles;
    const at = (ix, iz) => (ix >= 0 && iz >= 0 && ix < S && iz < S ? tiles[iz * S + ix] : null);
    const floorAt = (x, z) => { const h = T.heightAt(x, z); return isFinite(h) ? h : -20; };
    // distancia (m) desde un punto del agua hasta la tierra más cercana (donde rompen las olas)
    const shoreDist = (x, z, lvl) => {
      const fx = (x - o) / ts, fz = (z - o) / ts, cx = Math.floor(fx), cz = Math.floor(fz), RR = 3;
      let best = RR * ts;
      for (let dz = -RR; dz <= RR; dz++) for (let dx = -RR; dx <= RR; dx++) {
        const t = at(cx + dx, cz + dz);
        if (!t) continue;   // fuera del mapa: sigue el mar
        const land = !hasWater(t) ? t.h * STEP > lvl * STEP - SURFACE_OFFSET - 0.4 : t.w > lvl;
        if (!land) continue;
        const ex = Math.max(cx + dx - fx, 0, fx - (cx + dx + 1)), ez = Math.max(cz + dz - fz, 0, fz - (cz + dz + 1));
        best = Math.min(best, Math.hypot(ex, ez) * ts);
      }
      return best;
    };
    const byLevel = new Map();
    for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
      const t = at(ix, iz);
      if (hasWater(t)) { const key = (t.lq === 'lava' ? 'L' : 'W') + t.w; if (!byLevel.has(key)) byLevel.set(key, []); byLevel.get(key).push([ix, iz]); }
    }
    if (!byLevel.size) return;
    // espuma en la base de las cascadas: casillas que reciben agua
    const foamTiles = new Map();   // "ix,iz" -> [[dx,dz]…] lados por donde cae agua
    const falls = [];
    if (s.falls) {
      for (const [lvl, list] of byLevel) for (const [ix, iz] of list) {
        const A = at(ix, iz), yA = waterBaseY(A);
        for (const [dx, dz] of DIRS4) {
          const B = at(ix + dx, iz + dz);
          if (!B) continue;
          let yB = null;
          if (hasWater(B) && (B.lq === 'lava') !== (A.lq === 'lava')) continue;
          if (hasWater(B) && waterBaseY(B) < yA - 0.25) yB = waterBaseY(B);
          else if (!hasWater(B) && B.h * STEP < yA - 0.25) yB = B.h * STEP;   // se derrama sobre tierra
          if (yB === null) continue;
          falls.push({ ix, iz, dx, dz, yA, yB, toWater: hasWater(B), lava: A.lq === 'lava' });
          if (hasWater(B)) { const k = `${ix + dx},${iz + dz}`; if (!foamTiles.has(k)) foamTiles.set(k, []); foamTiles.get(k).push([-dx, -dz]); }
        }
      }
    }
    this.computeOpen(byLevel);
    this.computeFlow(byLevel, falls);
    // mapa de alturas del terreno (para que el agua se ajuste a la forma exacta de la orilla)
    {
      const R = Math.max(1, Math.min(4, Math.floor(256 / S))), N = S * R, cell = ts / R, hd = new Float32Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) hd[j * N + i] = floorAt(o + (i + 0.5) * cell, o + (j + 0.5) * cell);
      this.uniforms.tTerrH.value?.dispose();
      const tex = new THREE.DataTexture(hd, N, N, THREE.RedFormat, THREE.FloatType);
      tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
      this.uniforms.tTerrH.value = tex;
      this.uniforms.uTerrRect.value.set(o, o, S * ts, 0);
    }
    const SUB = Math.max(1, Math.min(Q.sub, S > 120 ? 2 : S > 72 ? 3 : Q.sub));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: WATER_VS, fragmentShader: WATER_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      defines: { WATER_Q: Q.shader, WAVE_N: [4, 6, 10, 14][Q.shader] || 6, WATER_STILL: Q.still ? 1 : 0 },
    });
    mat.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(mat.uniforms, this.uniforms);
    mat.userData.shared = false;
    // nivel con más agua → reflejos reales
    let mainLevel = null, mainCount = 0;
    for (const [key, list] of byLevel) if (key[0] === 'W' && list.length > mainCount) { mainCount = list.length; mainLevel = key; }
    const lavaMat = new THREE.ShaderMaterial({ uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), this.lavaUniforms), vertexShader: LAVA_VS, fragmentShader: LAVA_FS, fog: true });
    const embers = [], emberSeeds = [];
    const L = lavaSettings(this.world);
    for (const [key, list] of byLevel) {
      const lava = key[0] === 'L', lvl = +key.slice(1);
      const pos = [], depth = [], foamA = [], flowA = [], shoreA = [], openA = [], rectA = [], idx = [];
      const y = lvl * STEP - SURFACE_OFFSET;
      if (lava && L.embers) for (const [ix, iz] of list) if (Math.random() < 0.35 * (getGraphics().particles || 1)) { embers.push(o + (ix + Math.random()) * ts, y, o + (iz + Math.random()) * ts); emberSeeds.push(Math.random()); }
      // el agua no acaba en cuadrado: entra un poco bajo las paredes y la orilla (el terreno la tapa
      // donde es más alto), así se adapta a la forma redondeada del terreno hasta tocar la pared
      const A0 = list.length ? at(list[0][0], list[0][1]) : null;
      const reach = (ix, iz, dx, dz) => {
        const B = at(ix + dx, iz + dz);
        if (!B || lava) return 0;
        if (hasWater(B)) {
          if ((B.lq === 'lava') !== (A0?.lq === 'lava')) return 0;
          return waterBaseY(B) > y + 0.25 ? ts * 0.3 : 0;   // bajo el agua de más arriba (tapa el hueco al pie de la cascada)
        }
        return B.h * STEP >= y - 0.05 ? ts * 0.5 : 0;   // pared u orilla más alta que el agua
      };
      for (const [ix, iz] of list) {
        const ft = foamTiles.get(`${ix},${iz}`);
        const eL = reach(ix, iz, -1, 0), eR = reach(ix, iz, 1, 0), eN = reach(ix, iz, 0, -1), eS = reach(ix, iz, 0, 1);
        const x0 = o + ix * ts - eL, z0 = o + iz * ts - eN, wx = ts + eL + eR, wz = ts + eN + eS, base = pos.length / 3;
        for (let j = 0; j <= SUB; j++) for (let i = 0; i <= SUB; i++) {
          const x = x0 + (i / SUB) * wx, z = z0 + (j / SUB) * wz;
          pos.push(x, y, z);
          rectA.push(o + ix * ts, o + iz * ts, o + (ix + 1) * ts, o + (iz + 1) * ts);
          depth.push(Math.max(0, y - floorAt(x, z)));
          const fv = this.flowAt(x, z); flowA.push(fv[0], fv[1]);
          shoreA.push(lava ? 9 : shoreDist(x, z, lvl));
          openA.push(lava ? 0 : this.openAt(x, z));
          let f = 0;
          if (ft) for (const [fx, fz] of ft) {
            // distancia al lado por donde cae el agua (0 en el borde)
            const u = fx ? (fx > 0 ? 1 - i / SUB : i / SUB) : (fz > 0 ? 1 - j / SUB : j / SUB);
            f = Math.max(f, 1 - u * 1.4);
          }
          foamA.push(Math.max(0, f));
        }
        for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
          const a = base + j * (SUB + 1) + i, b = a + 1, c = a + SUB + 1, d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
      geo.setAttribute('aFoam', new THREE.Float32BufferAttribute(foamA, 1));
      geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flowA, 2));
      geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shoreA, 1));
      geo.setAttribute('aOpen', new THREE.Float32BufferAttribute(openA, 1));
      geo.setAttribute('aRect', new THREE.Float32BufferAttribute(rectA, 4));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      geo.boundingSphere.radius += 2;
      let m;
      if (lava) m = lavaMat;
      else { m = key === mainLevel ? mat : mat.clone(); if (m !== mat) m.uniforms = mat.uniforms; }
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = lava ? 1 : 2;
      mesh.userData.water = !lava;
      mesh.userData.lava = lava;
      mesh.userData.level = lvl;
      mesh.userData.key = key;
      mesh.onBeforeRender = (renderer, scene, camera) => this.frame(renderer, camera, mesh);
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
    // reflejos reales en el nivel principal
    if (s.reflections && Q.reflection > 0 && mainLevel !== null) {
      const size = S * ts * 1.6;
      const rf = new Reflector(new THREE.PlaneGeometry(size, size), { textureWidth: Q.reflection, textureHeight: Q.reflection, clipBias: 0.02, color: 0x777777 });
      rf.rotation.x = -Math.PI / 2;
      rf.position.y = +mainLevel.slice(1) * STEP - SURFACE_OFFSET;
      rf.userData.baseY = rf.position.y;
      rf.position.y += this.tide;
      rf.material.colorWrite = false;
      rf.material.depthWrite = false;
      rf.renderOrder = -1;
      const orig = rf.onBeforeRender.bind(rf);
      rf.onBeforeRender = (renderer, scene, camera) => {
        // el agua no se refleja a sí misma
        const vis = this.group.visible;
        this.hideForReflection = true;
        for (const m of this.meshes) m.visible = false;
        try { orig(renderer, scene, camera); } finally { for (const m of this.meshes) m.visible = true; this.hideForReflection = false; this.group.visible = vis; }
      };
      this.group.add(rf);
      this.reflector = rf;
      rf.updateMatrixWorld(true);
      // uniformes propios para el nivel principal
      const main = this.meshes.find((m) => m.userData.key === mainLevel);
      const mu = { ...main.material.uniforms, tReflect: { value: rf.getRenderTarget().texture }, uTexMatrix: rf.material.uniforms.textureMatrix, uReflInv: { value: rf.matrixWorld.clone().invert() }, uReflOn: { value: 1 } };
      main.material.uniforms = mu;
    }
    // la lava ilumina lo que tiene alrededor
    let lights = 0;
    for (const [key, list] of byLevel) {
      if (key[0] !== 'L' || lights >= 6) continue;
      for (let i = 0; i < list.length && lights < 6; i += 24) {
        const chunk = list.slice(i, i + 24);
        const cx = chunk.reduce((a, c) => a + c[0], 0) / chunk.length, cz = chunk.reduce((a, c) => a + c[1], 0) / chunk.length;
        const l = new THREE.PointLight(L.mid, 14 * L.glow, 9 + Math.sqrt(chunk.length) * 3, 1.6);
        l.position.set(o + (cx + 0.5) * ts, +key.slice(1) * STEP + 1.2, o + (cz + 0.5) * ts);
        this.group.add(l);
        lights++;
      }
    }
    // coladas de lava que se desbordan
    this.buildLavaFlows();
    // chispas sobre la lava
    if (embers.length) {
      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.Float32BufferAttribute(embers, 3));
      eg.setAttribute('aSeed', new THREE.Float32BufferAttribute(emberSeeds, 1));
      const eu = Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), { uTime: this.uniforms.uTime, uHot: this.lavaUniforms.uHot, uGlow: this.lavaUniforms.uGlow });
      const ep = new THREE.Points(eg, new THREE.ShaderMaterial({ uniforms: eu, vertexShader: EMBER_VS, fragmentShader: EMBER_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true }));
      ep.frustumCulled = false;
      ep.renderOrder = 4;
      this.group.add(ep);
      this.meshes.push(ep);
    }
    // cascadas (de agua y de lava)
    for (const lavaFalls of [false, true]) {
    const falls2 = falls.filter((f) => !!f.lava === lavaFalls);
    if (falls2.length) {
      const falls = falls2;
      const fpos = [], fuv = [], ft = [], fidx = [];
      const spray = [], seeds = [], pows = [];
      for (const f of falls) {
        const ex = o + (f.ix + 0.5) * ts + f.dx * ts / 2, ez = o + (f.iz + 0.5) * ts + f.dz * ts / 2;
        const px = -f.dz, pz = f.dx;    // a lo largo del borde
        const H = f.yA - f.yB, rows = Math.max(2, Math.ceil(H / 0.4)), cols = 6;
        const base = fpos.length / 3;
        for (let r = 0; r <= rows; r++) {
          const tt = r / rows, y = f.yA - H * tt + 0.02;
          const out = 0.01 + 0.55 * Math.sqrt(tt) * Math.min(1, H / 2);   // el chorro sale del mismo borde y se abre al caer
          for (let c = 0; c <= cols; c++) {
            const s2 = (c / cols - 0.5) * ts;
            fpos.push(ex + px * s2 + f.dx * out, y, ez + pz * s2 + f.dz * out);
            fuv.push(c / cols, tt * H / 2);
            ft.push(tt * tt);
          }
        }
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const a = base + r * (cols + 1) + c, b = a + 1, cc = a + cols + 1, d = cc + 1;
          fidx.push(a, cc, b, b, cc, d);
        }
        // vapor y espuma en la base
        const n = Math.round((10 + H * 4) * Q.spray * (getGraphics().particles || 1));
        for (let i = 0; i < n; i++) {
          const s2 = (Math.random() - 0.5) * ts;
          spray.push(ex + px * s2 + f.dx * (0.6 + Math.random() * 0.4), f.yB + 0.05, ez + pz * s2 + f.dz * (0.6 + Math.random() * 0.4));
          seeds.push(Math.random()); pows.push(Math.min(1.6, 0.5 + H * 0.25));
        }
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
      fg.setAttribute('aT', new THREE.Float32BufferAttribute(ft, 1));
      fg.setIndex(fidx);
      const fu = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
      Object.assign(fu, { uTime: this.uniforms.uTime, uOpacity: this.uniforms.uOpacity, uShallow: this.uniforms.uShallow, uSunColor: this.uniforms.uSunColor });
      if (lavaFalls) Object.assign(fu, { uGlow: this.lavaUniforms.uGlow, uHot: this.lavaUniforms.uHot, uMid: this.lavaUniforms.uMid, uCrustCol: this.lavaUniforms.uCrustCol });
      const fall = new THREE.Mesh(fg, new THREE.ShaderMaterial({ uniforms: fu, vertexShader: FALL_VS, fragmentShader: lavaFalls ? LAVAFALL_FS : FALL_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }));
      fall.material.toneMapped = true;
      fall.renderOrder = 3;
      fall.onBeforeRender = (renderer, scene, camera) => this.frame(renderer, camera, fall);
      this.group.add(fall);
      this.meshes.push(fall);
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(spray, 3));
      sg.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
      sg.setAttribute('aPow', new THREE.Float32BufferAttribute(pows, 1));
      const su = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
      su.uTime = this.uniforms.uTime;
      const pts = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: su, vertexShader: SPRAY_VS, fragmentShader: SPRAY_FS, transparent: true, depthWrite: false, fog: true }));
      pts.renderOrder = 4;
      pts.frustumCulled = false;
      if (lavaFalls) { pts.material.uniforms.uTime = this.uniforms.uTime; }
      if (!lavaFalls) { this.group.add(pts); this.meshes.push(pts); }
    }
    }
  }

  // Una vez por fotograma: tiempo, sol, simulación de ondas centrada en lo que mira la cámara
  frame(renderer, camera, _mesh = null, step = null) {
    if (this.hideForReflection) return;
    const f = renderer.info.render.frame;
    // El editor pasa su dt: con la ventana oculta no hay render que dispare
    // onBeforeRender y los copos se quedarían quietos en el aire.
    if (step == null && f === this._lastFrame) return;
    this._lastFrame = f;
    const now = performance.now(), dt = step == null ? Math.min(0.1, (now - this._last) / 1000) : Math.max(0, Math.min(0.1, step));
    this._last = now;
    this.uniforms.uTime.value = now / 1000;
    if (this.animateLava) this.lavaUniforms.uFront.value = (now - (this._lavaT0 ?? now)) / 1000 * lavaSettings(this.world).flowSpeed;
    else this.lavaUniforms.uFront.value = 1e5;
    if (this.animateLava) for (const m of this.meshes) if (m.userData.lavaRock && !m.visible && this.lavaUniforms.uFront.value >= m.userData.showAt) m.visible = true;
    // marea suave
    if (this._tideDur > 0 && this._tideT < this._tideDur) {
      this._tideT = Math.min(this._tideDur, this._tideT + dt);
      const k = this._tideT / this._tideDur, e = k * k * (3 - 2 * k);
      this._applyTide(this._tideFrom + (this._tideTo - this._tideFrom) * e);
    } else if (tideState.y !== this.tide || (this.meshes[0] && this.meshes.some((m) => m.userData.water && m.position.y !== this.tide))) this._applyTide(this.tide);
    this.splashes.update(dt, camera, renderer);
    this.lavaFx.update(dt, renderer);
    this.marine.update(dt, camera.position);
    // sol de la escena
    if (!this._sun || !this._sun.parent) { this._sun = null; this.terrain.group.parent?.traverse((o) => { if (!this._sun && o.isDirectionalLight) this._sun = o; }); }
    if (this._sun) { this.uniforms.uSunDir.value.copy(this._sun.position).sub(this._sun.target.position).normalize(); this.uniforms.uSunColor.value.copy(this._sun.color).multiplyScalar(Math.min(1.4, this._sun.intensity / 2.2)); }
    // la ventana de ondas sigue al punto que mira la cámara
    const dir = _wdir;
    camera.getWorldDirection(dir);
    const y0 = (this.meshes[0] ? this.meshes[0].userData.level * STEP : 0) + this.tide;
    let d = dir.y < -0.05 ? (camera.position.y - y0) / -dir.y : 20;
    d = Math.min(Math.max(d, 0), 22);
    if (!this.simOff) {
      this.sim.follow(camera.position.x + dir.x * d, camera.position.z + dir.z * d);
      this.sim.step(dt);
    }
  }

  // Toque: algo entra o se mueve en el agua (x, z, radio en metros, fuerza)
  disturb(x, z, radius = 0.5, strength = 0.5, foam = 0) {
    const k = waterSettings(this.world).ripples;
    if (k <= 0 || this.simOff) return;
    this.sim.disturb(x, z, Math.max(0.3, radius), strength * 0.06 * k);
    if (foam > 0) this.sim.addFoam(x, z, Math.max(0.35, radius), Math.max(0.35, radius), foam);
  }

  // espuma a mano (estelas de barcos, olas contra rocas…)
  foam(x, z, rx = 1, rz = rx, amount = 0.6) { this.sim.addFoam(x, z, rx, rz, amount); }

  // Agua en (x, z): devuelve la altura de la superficie o null
  surfaceAt(x, z) {
    const t = this.terrain.tileAt(x, z);
    return hasWater(t) && t.lq !== 'lava' ? waterY(t) : null;
  }
}

// ======================= Herramientas de edición =======================
// Pinta agua con nivel y profundidad; crea bordes donde el agua se saldría
export function paintWater(world, cells, level, depth, { autoWalls = true, kind = 'water' } = {}) {
  const S = world.size;
  const at = (ix, iz) => (ix >= 0 && iz >= 0 && ix < S && iz < S ? world.tiles[iz * S + ix] : null);
  const floor = Math.max(-20, level - Math.max(1, depth));
  const set = new Set();
  for (const [ix, iz] of cells) {
    const t = at(ix, iz);
    if (!t || t.t === 'void') continue;
    t.w = level;
    t.h = floor;
    if (kind === 'lava') { t.lq = 'lava'; t.t = 'volcanic'; } else { delete t.lq; if (['grass', 'snow', 'volcanic'].includes(t.t)) t.t = 'sand'; }
    t.m = 'block';
    set.add(iz * S + ix);
  }
  if (autoWalls) addRetainingWalls(world, set, level, kind);
  return set.size;
}

// Bordes: las casillas vecinas sin agua y más bajas que el nivel suben hasta el nivel
export function addRetainingWalls(world, set, level, kind = 'water') {
  const S = world.size;
  for (const k of set) {
    const ix = k % S, iz = (k / S) | 0;
    for (const [dx, dz] of [...DIRS4, [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
      const n = world.tiles[nz * S + nx];
      if (!n || n.t === 'void') continue;
      if (hasWater(n)) {
        // lava y agua no se mezclan: entre las dos se levanta un borde
        if ((n.lq === 'lava') === (kind === 'lava') || set.has(nz * S + nx)) continue;
        delete n.w; delete n.lq;
        n.h = Math.max(n.h, level); n.m = 'block'; n.t = 'stone';
        continue;
      }
      if (n.h < level) { n.h = level; n.m = 'block'; if (n.t === 'sand') n.t = 'stone'; }
    }
  }
}

// Rellena como un cubo de agua: todas las casillas conectadas más bajas que el nivel (con límite)
// Rellenar como un cubo. Si el agua (o la lava) llegaría más alto que el borde del hueco,
// se llena solo hasta el borde: lo que sobra se desborda por el punto más bajo (cascada / colada),
// en vez de inundar todo el mapa.
export function floodWater(world, ix0, iz0, level, depth, { autoWalls = true, max = 3000, kind = 'water' } = {}) {
  const S = world.size;
  const at = (ix, iz) => (ix >= 0 && iz >= 0 && ix < S && iz < S ? world.tiles[iz * S + ix] : null);
  const region = (lv) => {
    const seen = new Set([iz0 * S + ix0]), queue = [[ix0, iz0]], cells = [];
    let leak = false;
    while (queue.length) {
      const [ix, iz] = queue.shift();
      const t = at(ix, iz);
      if (!t || t.t === 'void') continue;
      if (t.h >= lv && !(ix === ix0 && iz === iz0)) continue;
      cells.push([ix, iz]);
      if (cells.length > max) { leak = true; break; }
      for (const [dx, dz] of DIRS4) {
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= S || nz >= S) { leak = true; continue; }   // llega al borde del mapa
        const k = nz * S + nx;
        if (seen.has(k)) continue;
        seen.add(k);
        queue.push([nx, nz]);
      }
    }
    return { cells, leak };
  };
  let lv = level, r = region(lv), spilled = false;
  // con bordes automáticos se respeta la altura pedida (se levantan muros); sin ellos, se busca el nivel del borde
  if (r.leak && !autoWalls) {
    spilled = true;
    while (lv > (at(ix0, iz0)?.h ?? 0) + 1) { lv--; r = region(lv); if (!r.leak) break; }
    if (r.leak) return { count: 0, capped: true, spilled };
  }
  const cells = r.leak ? r.cells.slice(0, max) : r.cells;
  // en el relleno se respeta el fondo existente si ya es más profundo
  const floor = lv - Math.max(1, depth);
  const set = new Set();
  for (const [ix, iz] of cells) {
    const t = at(ix, iz);
    t.w = lv;
    t.h = Math.min(t.h, floor);
    if (kind === 'lava') { t.lq = 'lava'; t.t = 'volcanic'; } else { delete t.lq; if (['grass', 'snow'].includes(t.t)) t.t = 'sand'; }
    t.m = 'block';
    set.add(iz * S + ix);
  }
  if (spilled) {
    // punto de fuga: la casilla más baja del borde se llena también → por ahí cae lo que sobra
    let exit = null;
    for (const [ix, iz] of cells) for (const [dx, dz] of DIRS4) {
      const t = at(ix + dx, iz + dz);
      if (!t || set.has((iz + dz) * S + ix + dx) || hasWater(t)) continue;
      if (!exit || t.h < exit.t.h) exit = { t, ix: ix + dx, iz: iz + dz };
    }
    if (exit) { exit.t.w = lv + 1; exit.t.h = Math.min(exit.t.h, lv); if (kind === 'lava') { exit.t.lq = 'lava'; exit.t.t = 'volcanic'; } else delete exit.t.lq; }
  }
  if (autoWalls) addRetainingWalls(world, set, lv, kind);
  return { count: cells.length, capped: r.leak, spilled, level: lv };
}

export function removeWater(world, cells) {
  const S = world.size;
  let n = 0;
  for (const [ix, iz] of cells) { const t = world.tiles[iz * S + ix]; if (t && t.w !== undefined) { delete t.w; delete t.lq; n++; } }
  return n;
}
