// Sistema de partículas procedural: emisores editables con forma, emisión,
// movimiento, color y render. Se usa tanto en 🧩 Parts como en objetos sueltos
// de 🧊 Escena y en el juego exportado.
import * as THREE from 'three';
import { uid, clamp } from './utils.js';

export const PARTICLE_SHAPES = {
  point: 'Punto',
  box: 'Caja',
  sphere: 'Esfera',
  circle: 'Círculo',
  cone: 'Cono',
  edge: 'Línea',
};

// Aspecto de cada partícula: una imagen con 4 variantes que se reparten al azar y giran.
export const PARTICLE_TEXTURES = {
  auto: 'Automática (según la plantilla)',
  soft: 'Punto suave',
  flame: 'Llama',
  smoke: 'Humo',
  spark: 'Chispa',
};

export const PARTICLE_PRESETS = {
  sparks: {
    name: '✨ Chispas', color: '#fff3c4', colorMid: '#ffb43a', colorEnd: '#ff3b1f', size: 0.09, sizeEnd: 0.02,
    rate: 28, life: 0.7, lifeVar: 0.3, speed: 3.2, speedVar: 1.6, gravity: [0, -7, 0],
    radial: 1.6, turbulence: 0.4, blending: 'additive', softness: 0.4, shape: 'sphere', radius: 0.12, texture: 'spark',
  },
  drip: {
    name: '💧 Agua goteando', color: '#8fe3ff', colorEnd: '#3a8fd8', size: 0.08, sizeEnd: 0.05,
    rate: 12, life: 1.4, lifeVar: 0.4, speed: 0.35, speedVar: 0.2, gravity: [0, -8, 0],
    radial: 0, turbulence: 0.05, blending: 'normal', softness: 0.55, shape: 'point', texture: 'soft',
  },
  smoke: {
    name: '💨 Humo', color: '#c9ced6', colorMid: '#9aa0a9', colorEnd: '#5a5f68', size: 0.5, sizeEnd: 2.2, sizeCurve: 'grow',
    rate: 9, life: 3.2, lifeVar: 0.9, speed: 0.6, speedVar: 0.3, gravity: [0, 0.45, 0], opacity: 0.55, opacityEnd: 0,
    radial: 0.15, turbulence: 0.45, noiseSpeed: 0.6, blending: 'normal', softness: 0.6, shape: 'circle', radius: 0.3, texture: 'smoke', spin: 0.5,
  },
  magic: {
    name: '🔮 Magia', color: '#e6d6ff', colorMid: '#b98bff', colorEnd: '#39e6ff', size: 0.16, sizeEnd: 0.02,
    rate: 36, life: 1.1, lifeVar: 0.35, speed: 1.6, speedVar: 1.2, gravity: [0, 0.8, 0],
    radial: 2.4, turbulence: 1.1, blending: 'additive', softness: 0.6, shape: 'sphere', radius: 0.25, texture: 'spark',
    light: true, lightColor: '#9b7bff', lightIntensity: 1.2,
  },
  rain: {
    name: '🌧️ Lluvia', color: '#bcdcf2', colorEnd: '#7aa9c8', size: 0.05, sizeEnd: 0.05,
    rate: 70, life: 1.2, lifeVar: 0.2, speed: 8, speedVar: 2, gravity: [0, -6, 0],
    shape: 'box', spread: [3, 0.1, 3], blending: 'normal', softness: 0.2, texture: 'soft',
  },
  fire: {
    name: '🔥 Fuego', color: '#fff4cc', colorMid: '#ff9a26', colorEnd: '#4a0a02', size: 0.7, sizeEnd: 0.15, sizeCurve: 'pulse',
    rate: 75, life: 0.62, lifeVar: 0.22, speed: 0.9, speedVar: 0.35, gravity: [0, 2.0, 0], opacity: 0.85, opacityEnd: 0,
    radial: -0.45, turbulence: 0.9, noiseSpeed: 2.6, blending: 'additive', softness: 0.3, shape: 'circle', radius: 0.3, texture: 'flame',
    light: true, lightColor: '#ff8a2a', lightIntensity: 2.2,
  },
  campfire: {
    name: '🏕️ Hoguera (fuego + humo + chispas)', color: '#fff4cc', colorMid: '#ff9a26', colorEnd: '#4a0a02', size: 0.8, sizeEnd: 0.16, sizeCurve: 'pulse',
    rate: 85, life: 0.68, lifeVar: 0.24, speed: 0.95, speedVar: 0.35, gravity: [0, 2.1, 0], opacity: 0.85, opacityEnd: 0,
    radial: -0.45, turbulence: 0.9, noiseSpeed: 2.6, blending: 'additive', softness: 0.3, shape: 'circle', radius: 0.36, texture: 'flame',
    light: true, lightColor: '#ff8a2a', lightIntensity: 2.6, smoke: true, embers: true,
  },
};

export const PARTICLE_DEFAULTS = {
  preset: 'sparks',
  enabled: true,
  pos: [0, 1, 0],
  rot: [0, 0, 0],
  shape: 'point',
  spread: [0.5, 0.1, 0.5],
  radius: 0.35,
  radiusThickness: 1,
  arc: 360,
  coneAngle: 25,
  rate: 20,
  burst: 0,
  max: 320,
  duration: 0,
  delay: 0,
  looping: true,
  prewarm: false,
  life: 1,
  lifeVar: 0.2,
  size: 0.2,
  sizeEnd: 0.05,
  sizeVar: 0.03,
  sizeCurve: 'shrink',
  speed: 1.5,
  speedVar: 0.5,
  speedCurve: 0,
  radial: 0,
  gravity: [0, -2, 0],
  turbulence: 0,
  noiseSpeed: 1.2,
  color: '#ffcc66',
  colorMid: '',
  colorEnd: '#ff7733',
  opacity: 0.95,
  opacityEnd: 0,
  blending: 'additive',
  softness: 0.7,
  groundY: null,
  bounce: 0.35,
  texture: 'auto',
  spin: 0,
  light: false,
  lightColor: '#ff8a2a',
  lightIntensity: 1.5,
  smoke: false,
  embers: false,
};

const vec3 = (v, d) => Array.isArray(v) && v.length === 3 ? v.map((x) => +x || 0) : [...d];
const num = (v, d, a, b) => Number.isFinite(+v) ? clamp(+v, a, b) : d;

// Rellena un emisor existente en sitio: los controles en tiempo real pueden
// seguir escribiendo en el mismo objeto sin reconstruir el sistema.
export function ensureEmitter(cfg = {}) {
  const d = PARTICLE_DEFAULTS;
  cfg.preset = PARTICLE_PRESETS[cfg.preset] ? cfg.preset : d.preset;
  cfg.enabled = cfg.enabled !== false;
  cfg.pos = vec3(cfg.pos, d.pos);
  cfg.rot = vec3(cfg.rot, d.rot);
  cfg.spread = vec3(cfg.spread, d.spread);
  cfg.gravity = vec3(cfg.gravity, d.gravity);
  cfg.shape = PARTICLE_SHAPES[cfg.shape] ? cfg.shape : d.shape;
  cfg.rate = num(cfg.rate, d.rate, 0, 500);
  cfg.burst = num(cfg.burst, d.burst, 0, 2000);
  cfg.max = Math.round(num(cfg.max, d.max, 1, 2000));
  cfg.duration = num(cfg.duration, d.duration, 0, 3600);
  cfg.delay = num(cfg.delay, d.delay, 0, 60);
  cfg.life = num(cfg.life, d.life, 0.05, 30);
  cfg.lifeVar = num(cfg.lifeVar, d.lifeVar, 0, 20);
  cfg.size = num(cfg.size, d.size, 0.01, 8);
  cfg.sizeEnd = num(cfg.sizeEnd, d.sizeEnd, 0, 8);
  cfg.sizeVar = num(cfg.sizeVar, d.sizeVar, 0, 8);
  cfg.speed = num(cfg.speed, d.speed, 0, 40);
  cfg.speedVar = num(cfg.speedVar, d.speedVar, 0, 40);
  cfg.speedCurve = num(cfg.speedCurve, d.speedCurve, -1, 1);
  cfg.radial = num(cfg.radial, d.radial, -20, 20);
  cfg.radius = num(cfg.radius, d.radius, 0.01, 20);
  cfg.radiusThickness = num(cfg.radiusThickness, d.radiusThickness, 0, 1);
  cfg.arc = num(cfg.arc, d.arc, 1, 360);
  cfg.coneAngle = num(cfg.coneAngle, d.coneAngle, 0, 90);
  cfg.turbulence = num(cfg.turbulence, d.turbulence, 0, 20);
  cfg.noiseSpeed = num(cfg.noiseSpeed, d.noiseSpeed, 0.1, 10);
  cfg.opacity = num(cfg.opacity, d.opacity, 0, 1);
  cfg.opacityEnd = num(cfg.opacityEnd, d.opacityEnd, 0, 1);
  cfg.softness = num(cfg.softness, d.softness, 0, 1);
  cfg.bounce = num(cfg.bounce, d.bounce, 0, 1);
  cfg.color = cfg.color || d.color;
  cfg.colorEnd = cfg.colorEnd || d.colorEnd;
  // el fuego guardado antes de tener color intermedio, imagen y luz los recibe automáticamente
  const fireLike = cfg.preset === 'fire' || cfg.preset === 'campfire';
  if (cfg.colorMid === undefined) cfg.colorMid = fireLike ? '#ffa22e' : '';
  cfg.texture = PARTICLE_TEXTURES[cfg.texture] ? cfg.texture : 'auto';
  cfg.spin = num(cfg.spin, d.spin, -10, 10);
  if (cfg.light === undefined) cfg.light = fireLike;
  cfg.light = !!cfg.light;
  cfg.lightColor = cfg.lightColor || d.lightColor;
  cfg.lightIntensity = num(cfg.lightIntensity, d.lightIntensity, 0, 20);
  cfg.smoke = !!cfg.smoke;
  cfg.embers = !!cfg.embers;
  cfg.blending = cfg.blending === 'normal' ? 'normal' : 'additive';
  cfg.sizeCurve = ['shrink', 'grow', 'pulse'].includes(cfg.sizeCurve) ? cfg.sizeCurve : d.sizeCurve;
  cfg.groundY = cfg.groundY === null || cfg.groundY === undefined || cfg.groundY === '' ? null : num(cfg.groundY, 0, -1000, 1000);
  return cfg;
}

export function migrateEmitter(raw = {}) { return ensureEmitter({ ...raw }); }
export function newEmitter(o = {}) { return { id: uid('emit'), ...migrateEmitter(o) }; }

// ---------- Imágenes de las partículas (hechas por código, sin archivos) ----------
// Cada una es un mosaico de 2×2 variantes; cada partícula usa una al azar.
const atlasCache = {};
function textureKind(cfg) {
  if (cfg.texture && cfg.texture !== 'auto') return cfg.texture;
  return { fire: 'flame', campfire: 'flame', smoke: 'smoke', sparks: 'spark', magic: 'spark' }[cfg.preset] || 'soft';
}
function rnd(seed) { let x = seed; return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; }
function atlas(kind) {
  if (atlasCache[kind]) return atlasCache[kind];
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N * 2;
  const x = c.getContext('2d');
  for (let f = 0; f < 4; f++) {
    const ox = (f % 2) * N, oy = Math.floor(f / 2) * N, r = rnd(7 + f * 101);
    x.save(); x.beginPath(); x.rect(ox, oy, N, N); x.clip(); x.translate(ox, oy);
    if (kind === 'flame') {
      // lengua de fuego: gota estrecha arriba, con bordes rotos
      x.filter = 'blur(3px)';
      for (let k = 0; k < 7; k++) {
        const cx = N / 2 + (r() - 0.5) * N * 0.16, w = N * (0.2 + r() * 0.14), top = N * (0.06 + r() * 0.16), bot = N * (0.86 - r() * 0.06);
        const g = x.createLinearGradient(0, top, 0, bot);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.35, 'rgba(255,255,255,0.35)'); g.addColorStop(0.8, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.beginPath();
        x.moveTo(cx + (r() - 0.5) * 10, top);
        x.bezierCurveTo(cx + w * 0.4, top + N * 0.25, cx + w, bot - N * 0.2, cx, bot);
        x.bezierCurveTo(cx - w, bot - N * 0.2, cx - w * 0.4, top + N * 0.25, cx + (r() - 0.5) * 10, top);
        x.fill();
      }
      // núcleo brillante abajo
      const g = x.createRadialGradient(N / 2, N * 0.66, 0, N / 2, N * 0.66, N * 0.26);
      g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, N, N);
      // agujeros de ruido para que no sea una mancha lisa
      x.globalCompositeOperation = 'destination-out'; x.filter = 'blur(4px)';
      for (let k = 0; k < 10; k++) { x.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.35})`; x.beginPath(); x.arc(N * (0.2 + r() * 0.6), N * (0.08 + r() * 0.45), N * (0.04 + r() * 0.07), 0, Math.PI * 2); x.fill(); }
    } else if (kind === 'smoke') {
      // bocanada: muchas bolitas suaves amontonadas
      x.filter = 'blur(5px)';
      for (let k = 0; k < 22; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * N * 0.24, rr = N * (0.1 + r() * 0.14);
        const px = N / 2 + Math.cos(a) * d, py = N / 2 + Math.sin(a) * d;
        const g = x.createRadialGradient(px, py, 0, px, py, rr);
        g.addColorStop(0, `rgba(255,255,255,${0.22 + r() * 0.22})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill();
      }
    } else if (kind === 'spark') {
      // punto muy brillante con halo y un destello en cruz
      const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.12, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, N, N);
      x.filter = 'blur(2px)'; x.fillStyle = 'rgba(255,255,255,0.55)';
      const l = N * (0.3 + r() * 0.15);
      x.fillRect(N / 2 - l, N / 2 - 1.5, l * 2, 3); x.fillRect(N / 2 - 1.5, N / 2 - l * 0.7, 3, l * 1.4);
    } else {
      const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, N, N);
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  atlasCache[kind] = t;
  return t;
}

// El tamaño va en metros de verdad (antes se veía mucho más pequeño de lo indicado).
const VERT = `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
attribute float aFrame;
attribute float aRot;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
varying float vFrame;
varying float vRot;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vFrame = aFrame;
  vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.001, -mv.z), 1.0, 1024.0);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
uniform sampler2D uMap;
uniform float uSoft;
varying vec3 vColor;
varying float vAlpha;
varying float vFrame;
varying float vRot;
void main() {
  vec2 c = gl_PointCoord - vec2(0.5);
  c.y = -c.y;                                   // arriba es arriba (la llama apunta hacia el cielo)
  float cs = cos(vRot), sn = sin(vRot);
  c = vec2(cs * c.x - sn * c.y, sn * c.x + cs * c.y);
  vec2 uv = c + vec2(0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  vec2 cell = vec2(mod(vFrame, 2.0), floor(vFrame / 2.0));
  vec4 t = texture2D(uMap, (uv + vec2(cell.x, 1.0 - cell.y)) * 0.5);
  float a = t.a * vAlpha;
  if (uSoft > 0.0) {
    float d = length(c) * 2.0;
    a *= smoothstep(1.0, 1.0 - clamp(uSoft, 0.01, 0.99), d);
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}`;

const FIELD_MAX = 2000;

export function createParticleEmitter(obj, cfgIn, { editor = false, helper = false, helperVisible = true } = {}) {
  const cfg = ensureEmitter(cfgIn);
  const pos = new Float32Array(FIELD_MAX * 3);
  const vel = new Float32Array(FIELD_MAX * 3);
  const age = new Float32Array(FIELD_MAX).fill(-1);
  const life = new Float32Array(FIELD_MAX);
  const size0 = new Float32Array(FIELD_MAX);
  const seed = new Float32Array(FIELD_MAX);
  const sizes = new Float32Array(FIELD_MAX);
  const colors = new Float32Array(FIELD_MAX * 3);
  const alphas = new Float32Array(FIELD_MAX);
  const frames = new Float32Array(FIELD_MAX);
  const rots = new Float32Array(FIELD_MAX);
  const spins = new Float32Array(FIELD_MAX);
  for (let i = 0; i < FIELD_MAX; i++) pos[i * 3 + 1] = -9999;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aFrame', new THREE.BufferAttribute(frames, 1));
  geo.setAttribute('aRot', new THREE.BufferAttribute(rots, 1));
  let kind = textureKind(cfg);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: atlas(kind) }, uSoft: { value: cfg.softness }, uScale: { value: 600 } },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false,
    blending: cfg.blending === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = 'Partículas';
  // tamaño en metros: depende del alto de la pantalla y del ángulo de la cámara
  const _sz = new THREE.Vector2();
  points.onBeforeRender = (renderer, scene, camera) => {
    renderer.getDrawingBufferSize(_sz);
    mat.uniforms.uScale.value = camera.isPerspectiveCamera ? _sz.y * camera.projectionMatrix.elements[5] * 0.5 : _sz.y * 0.5;
  };
  obj.add(points);
  // luz que parpadea (fuego, magia…)
  let light = null;
  const lightBase = new THREE.Color();
  // hoguera: humo y chispas con su propio emisor
  const subs = [];
  if (!cfgIn._sub) {
    if (cfg.smoke) subs.push(createParticleEmitter(obj, { ...PARTICLE_DEFAULTS, ...PARTICLE_PRESETS.smoke, preset: 'smoke', _sub: true, rate: 6, size: 0.5, sizeEnd: 2.4, life: 3.4, opacity: 0.35, light: false, _off: [0, 1.0, 0] }, { editor }));
    if (cfg.embers) subs.push(createParticleEmitter(obj, { ...PARTICLE_DEFAULTS, ...PARTICLE_PRESETS.sparks, preset: 'sparks', _sub: true, _off: [0, 0.2, 0], rate: 7, speed: 2.2, gravity: [0, 1.2, 0], radial: 0.6, turbulence: 2, life: 1.4, size: 0.05, sizeEnd: 0.01, light: false }, { editor }));
  }

  let helperMesh = null;
  if (helper) {
    helperMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, wireframe: true, transparent: true, opacity: 0.95, depthTest: false })
    );
    helperMesh.name = 'Ayuda emisor';
    helperMesh.renderOrder = 999;
    helperMesh.visible = helperVisible;
    helperMesh.userData.particleHelper = true;
    obj.add(helperMesh);
  }

  const cA = new THREE.Color(), cB = new THREE.Color(), cM = new THREE.Color(), cT = new THREE.Color();
  const tmp = new THREE.Vector3();
  let acc = 0, elapsed = 0, burstDone = false, cycle = 0;

  function spawn(i) {
    const s = cfg.shape;
    let x = 0, y = 0, z = 0, dx = 0, dy = 1, dz = 0;
    if (s === 'box') {
      x = (Math.random() - 0.5) * cfg.spread[0];
      y = (Math.random() - 0.5) * cfg.spread[1];
      z = (Math.random() - 0.5) * cfg.spread[2];
    } else if (s === 'edge') {
      x = (Math.random() - 0.5) * cfg.spread[0];
    } else if (s === 'sphere' || s === 'circle' || s === 'cone') {
      const a = Math.random() * cfg.arc * Math.PI / 180;
      const r = cfg.radius * Math.sqrt(1 - (1 - cfg.radiusThickness) * Math.random());
      x = Math.cos(a) * r; z = Math.sin(a) * r;
      if (s === 'sphere') y = (Math.random() - 0.5) * 2 * r;
      if (s === 'cone') {
        const t = (Math.random() - 0.5) * 2 * cfg.coneAngle * Math.PI / 180;
        dx = Math.cos(a) * Math.sin(t); dy = Math.cos(t); dz = Math.sin(a) * Math.sin(t);
      }
    }
    if (s !== 'cone') {
      dx = Math.random() - 0.5; dy = Math.random() * 0.8 + 0.1; dz = Math.random() - 0.5;
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    }
    const sp = cfg.speed + (Math.random() - 0.5) * 2 * cfg.speedVar;
    let vx = dx * sp, vy = dy * sp, vz = dz * sp;
    if (cfg.radial) {
      const rl = Math.hypot(x, y, z) || 1;
      vx += (x / rl) * cfg.radial; vy += (y / rl) * cfg.radial * 0.4; vz += (z / rl) * cfg.radial;
    }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    age[i] = 0;
    life[i] = Math.max(0.05, cfg.life + (Math.random() - 0.5) * 2 * cfg.lifeVar);
    size0[i] = Math.max(0.01, cfg.size + (Math.random() - 0.5) * 2 * cfg.sizeVar);
    seed[i] = Math.random() * 1000;
    frames[i] = Math.floor(Math.random() * 4);
    // las llamas casi rectas (la punta hacia arriba); el humo y lo demás, en cualquier ángulo
    rots[i] = kind === 'flame' ? (Math.random() - 0.5) * 0.5 : Math.random() * Math.PI * 2;
    spins[i] = (cfg.spin || (kind === 'smoke' ? 0.4 : 0)) * (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random());
  }

  const api = {
    cfg, points, helper: helperMesh, geo, mat, count: FIELD_MAX,
    sync() {
      ensureEmitter(cfg);
      points.position.fromArray(cfg.pos);
      points.rotation.set(cfg.rot[0] * Math.PI / 180, cfg.rot[1] * Math.PI / 180, cfg.rot[2] * Math.PI / 180);
      points.visible = cfg.enabled !== false;
      const blending = cfg.blending === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending;
      if (mat.blending !== blending) { mat.blending = blending; mat.needsUpdate = true; }
      mat.uniforms.uSoft.value = cfg.softness;
      const k2 = textureKind(cfg);
      if (k2 !== kind) { kind = k2; mat.uniforms.uMap.value = atlas(kind); }
      if (cfg.light && cfg.enabled !== false) {
        if (!light) { light = new THREE.PointLight(cfg.lightColor, 0, 9, 1.6); light.castShadow = false; light.name = 'Luz de partículas'; obj.add(light); }
        light.position.copy(points.position); light.position.y += Math.max(0.3, cfg.size);
        lightBase.set(cfg.lightColor); light.color.copy(lightBase);
      } else if (light) { obj.remove(light); light.dispose?.(); light = null; }
      if (helperMesh) {
        helperMesh.position.copy(points.position);
        helperMesh.rotation.copy(points.rotation);
        const h = cfg.shape === 'box'
          ? Math.max(0.12, Math.max(...cfg.spread) / 2)
          : cfg.shape === 'edge' ? Math.max(0.12, Math.abs(cfg.spread[0]) / 2)
            : Math.max(0.12, cfg.radius);
        helperMesh.scale.setScalar(h / 0.35);
      }
    },
    setHelperVisible(v) { if (helperMesh) helperMesh.visible = !!v; },
    update(dt) {
      this.sync();
      dt = Math.min(0.05, Math.max(0, dt || 0));
      for (const sub of subs) { const o = sub.cfg._off || [0, 0, 0]; sub.cfg.pos = [cfg.pos[0] + o[0], cfg.pos[1] + o[1], cfg.pos[2] + o[2]]; sub.cfg.enabled = cfg.enabled; sub.update(dt); }
      if (cfg.enabled === false) return;
      elapsed += dt;
      if (light) {
        // parpadeo de llama: suma de senos a distintas velocidades + un poco de azar
        const tt = elapsed;
        const f = 0.78 + 0.12 * Math.sin(tt * 11.3) + 0.07 * Math.sin(tt * 23.7 + 1.3) + 0.05 * Math.sin(tt * 5.1) + (Math.random() - 0.5) * 0.06;
        light.intensity = cfg.lightIntensity * f;
      }
      if (cfg.duration > 0 && !cfg.looping && elapsed > cfg.duration + cfg.delay) return;
      if (elapsed < cfg.delay) return;
      if (cfg.burst > 0 && (!burstDone || (cfg.looping && cfg.duration > 0 && elapsed > cycle + cfg.duration))) {
        burstDone = true; cycle = elapsed;
        for (let k = 0; k < cfg.burst; k++) {
          const i = age.findIndex((a) => a < 0);
          if (i >= 0) spawn(i);
        }
      }
      acc = Math.min(acc + dt * cfg.rate, 256);   // tope: con una tasa enorme o un salto de tiempo no se atasca el fotograma
      while (acc >= 1) {
        acc -= 1;
        const i = age.findIndex((a) => a < 0);
        if (i >= 0) spawn(i);
      }
      cA.set(cfg.color); cB.set(cfg.colorEnd);
      const hasMid = !!cfg.colorMid;
      if (hasMid) cM.set(cfg.colorMid);
      for (let i = 0; i < FIELD_MAX; i++) {
        if (i >= cfg.max) { alphas[i] = 0; sizes[i] = 0; continue; }
        if (age[i] < 0) { alphas[i] = 0; sizes[i] = 0; pos[i * 3 + 1] = -9999; continue; }
        age[i] += dt;
        const t = Math.min(1, age[i] / life[i]);
        if (age[i] >= life[i]) {
          age[i] = -1; alphas[i] = 0; sizes[i] = 0; pos[i * 3 + 1] = -9999;
          continue;
        }
        const k = i * 3;
        if (cfg.turbulence) {
          const n = elapsed * cfg.noiseSpeed + seed[i];
          vel[k] += Math.sin(n * 1.7) * cfg.turbulence * dt;
          vel[k + 1] += Math.cos(n * 1.3) * cfg.turbulence * 0.5 * dt;
          vel[k + 2] += Math.sin(n * 2.1 + 1.7) * cfg.turbulence * dt;
        }
        vel[k] += cfg.gravity[0] * dt;
        vel[k + 1] += cfg.gravity[1] * dt;
        vel[k + 2] += cfg.gravity[2] * dt;
        if (cfg.speedCurve) {
          const f = 1 + cfg.speedCurve * t * dt * 2;
          vel[k] *= f; vel[k + 1] *= f; vel[k + 2] *= f;
        }
        pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
        if (cfg.groundY !== null && pos[k + 1] < cfg.groundY) {
          pos[k + 1] = cfg.groundY;
          vel[k + 1] = Math.abs(vel[k + 1]) * cfg.bounce;
          vel[k] *= 0.75; vel[k + 2] *= 0.75;
        }
        let sz = size0[i];
        if (cfg.sizeCurve === 'grow') sz += (cfg.sizeEnd - size0[i]) * t;
        else if (cfg.sizeCurve === 'pulse') sz *= 0.6 + 0.4 * Math.sin(t * Math.PI);
        else sz += (cfg.sizeEnd - size0[i]) * t;
        sizes[i] = Math.max(0.001, sz) * (editor ? 1.25 : 1);
        if (hasMid) { if (t < 0.4) cT.copy(cA).lerp(cM, t / 0.4); else cT.copy(cM).lerp(cB, (t - 0.4) / 0.6); }
        else cT.copy(cA).lerp(cB, t);
        colors[k] = cT.r; colors[k + 1] = cT.g; colors[k + 2] = cT.b;
        // aparece suave (sin saltos) y se apaga al final
        const fin = Math.min(1, t / 0.12);
        alphas[i] = (cfg.opacity + (cfg.opacityEnd - cfg.opacity) * t) * fin * fin * (3 - 2 * fin);
        rots[i] += spins[i] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
      geo.attributes.aFrame.needsUpdate = true;
      geo.attributes.aRot.needsUpdate = true;
    },
    dispose() {
      for (const sub of subs) sub.dispose();
      if (light) { obj.remove(light); light.dispose?.(); }
      obj.remove(points); obj.remove(helperMesh);
      geo.dispose(); mat.dispose();
      helperMesh?.geometry.dispose(); helperMesh?.material.dispose();
    },
  };
  api.sync();
  return api;
}

export function createPartEmitters(obj, part, opts = {}) {
  const out = [];
  for (const em of part.particles || []) {
    if (em.enabled === false) continue;
    out.push(createParticleEmitter(obj, em, opts));
  }
  return out;
}

export function updateParticleEmitters(list, dt) {
  for (const e of list || []) if (e.points.parent) e.update(dt);
}

export function applyPreset(emitter, presetId) {
  const p = PARTICLE_PRESETS[presetId];
  if (!p) return;
  emitter.preset = presetId;
  const keep = { id: emitter.id, pos: [...emitter.pos], rot: [...emitter.rot] };
  Object.assign(emitter, migrateEmitter({ ...PARTICLE_DEFAULTS, ...p }), keep);
}
