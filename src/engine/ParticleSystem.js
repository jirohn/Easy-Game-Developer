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

export const PARTICLE_PRESETS = {
  sparks: {
    name: '✨ Chispas', color: '#ffb43a', colorEnd: '#ff3b1f', size: 0.16, sizeEnd: 0.02,
    rate: 28, life: 0.6, lifeVar: 0.25, speed: 3.2, speedVar: 1.6, gravity: [0, -7, 0],
    radial: 1.6, turbulence: 0.4, blending: 'additive', softness: 0.7, shape: 'sphere', radius: 0.12,
  },
  drip: {
    name: '💧 Agua goteando', color: '#8fe3ff', colorEnd: '#3a8fd8', size: 0.12, sizeEnd: 0.05,
    rate: 12, life: 1.4, lifeVar: 0.4, speed: 0.35, speedVar: 0.2, gravity: [0, -8, 0],
    radial: 0, turbulence: 0.05, blending: 'normal', softness: 0.55, shape: 'point',
  },
  smoke: {
    name: '💨 Humo', color: '#d6dbe2', colorEnd: '#555b66', size: 0.35, sizeEnd: 1.1, sizeCurve: 'grow',
    rate: 10, life: 2.4, lifeVar: 0.8, speed: 0.7, speedVar: 0.4, gravity: [0, 0.6, 0],
    radial: 0.2, turbulence: 0.5, blending: 'normal', softness: 0.9, shape: 'circle', radius: 0.3,
  },
  magic: {
    name: '🔮 Magia', color: '#b98bff', colorEnd: '#39e6ff', size: 0.22, sizeEnd: 0.02,
    rate: 36, life: 1.1, lifeVar: 0.35, speed: 1.6, speedVar: 1.2, gravity: [0, 0.8, 0],
    radial: 2.4, turbulence: 1.1, blending: 'additive', softness: 0.8, shape: 'sphere', radius: 0.25,
  },
  rain: {
    name: '🌧️ Lluvia', color: '#bcdcf2', colorEnd: '#7aa9c8', size: 0.07, sizeEnd: 0.07,
    rate: 70, life: 1.2, lifeVar: 0.2, speed: 8, speedVar: 2, gravity: [0, -6, 0],
    shape: 'box', spread: [3, 0.1, 3], blending: 'normal', softness: 0.2,
  },
  fire: {
    name: '🔥 Fuego', color: '#fff0a0', colorEnd: '#e53a12', size: 0.3, sizeEnd: 0.06,
    rate: 34, life: 0.9, lifeVar: 0.3, speed: 1.8, speedVar: 0.8, gravity: [0, 1.8, 0],
    radial: 0.8, turbulence: 0.7, blending: 'additive', softness: 0.85, shape: 'circle', radius: 0.35,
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
  colorEnd: '#ff7733',
  opacity: 0.95,
  opacityEnd: 0,
  blending: 'additive',
  softness: 0.7,
  groundY: null,
  bounce: 0.35,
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
  cfg.blending = cfg.blending === 'normal' ? 'normal' : 'additive';
  cfg.sizeCurve = ['shrink', 'grow', 'pulse'].includes(cfg.sizeCurve) ? cfg.sizeCurve : d.sizeCurve;
  cfg.groundY = cfg.groundY === null || cfg.groundY === undefined || cfg.groundY === '' ? null : num(cfg.groundY, 0, -1000, 1000);
  return cfg;
}

export function migrateEmitter(raw = {}) { return ensureEmitter({ ...raw }); }
export function newEmitter(o = {}) { return { id: uid('emit'), ...migrateEmitter(o) }; }

// Textura suave compartida (un punto con caída radial) para que no haga falta
// importar una imagen para ver partículas redondeadas.
let softTex = null;
function softTexture() {
  if (softTex) return softTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  softTex.needsUpdate = true;
  return softTex;
}

const VERT = `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = max(1.0, aSize * (320.0 / max(0.001, -mv.z)));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
uniform sampler2D uMap;
uniform float uSoft;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if (uSoft > 0.0) {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    a *= smoothstep(1.0, 1.0 - clamp(uSoft, 0.01, 0.99), d);
  }
  if (a < 0.01) discard;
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
  for (let i = 0; i < FIELD_MAX; i++) pos[i * 3 + 1] = -9999;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: softTexture() }, uSoft: { value: cfg.softness } },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false,
    blending: cfg.blending === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = 'Partículas';
  obj.add(points);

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

  const cA = new THREE.Color(), cB = new THREE.Color(), cT = new THREE.Color();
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
      if (cfg.enabled === false) return;
      elapsed += dt;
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
        cT.copy(cA).lerp(cB, t);
        colors[k] = cT.r; colors[k + 1] = cT.g; colors[k + 2] = cT.b;
        alphas[i] = cfg.opacity + (cfg.opacityEnd - cfg.opacity) * t;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
    },
    dispose() {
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
