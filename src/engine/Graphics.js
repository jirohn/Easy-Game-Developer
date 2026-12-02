// Calidad gráfica: preajustes, resolución, sombras, antialiasing, posprocesado, agua y pantalla completa.
// Lo usan el editor, el modo juego y los juegos exportados (incluye su propio panel de opciones).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

// GTAO renderiza la escena con un material de reemplazo. Las gotas, charcos,
// manchas y nieve son láminas transparentes: si entran en esa pasada aparece
// una mancha negra por cada gota. Se ocultan solo mientras se calcula la AO;
// overrideVisibility/restoreVisibility guardan y devuelven su visibilidad real.
const _gtaoOverrideVisibility = GTAOPass.prototype.overrideVisibility;
const _noAOCache = new WeakMap();
GTAOPass.prototype.overrideVisibility = function () {
  _gtaoOverrideVisibility.call(this);
  const sc = this.scene;
  if (!sc) return;
  let st = _noAOCache.get(sc);
  const now = performance.now();
  if (!st || now - st.t > 1000 || st.count !== sc.children.length) {
    const list = [];
    sc.traverse((o) => { if (o.userData?.noAO) list.push(o); });
    st = { list, t: now, count: sc.children.length };
    _noAOCache.set(sc, st);
  }
  for (let i = 0; i < st.list.length; i++) st.list[i].visible = false;
};

export const QUALITY_NAMES = { minimal: 'Mínima', low: 'Baja', medium: 'Media', high: 'Alta', ultra: 'Ultra', custom: 'Personalizada' };

export const PRESETS = {
  // mínima: para ordenadores lentos. Agua quieta (espuma por textura), sin sombras ni efectos, poca hierba y vida marina
  minimal: { batching: true, texMax: 512, lod: true, lodBias: 1.8, ibl: false, renderScale: 0.6, shadows: 'off', aa: 'off', bloom: 0, ao: false, grade: 0, vignette: 0, sharpen: 0, drawDistance: 0.6, water: 'minimal', particles: 0.25, objectDistance: 60, detailDistance: 15, marineDistance: 12, grassDensity: 0.2, marineDensity: 0.2, toneMapping: 'none', exposure: 1 },
  low: { batching: true, texMax: 1024, lod: true, lodBias: 1.4, ibl: true, renderScale: 0.75, shadows: 'off', aa: 'fxaa', bloom: 0, ao: false, grade: 0, vignette: 0, sharpen: 0, drawDistance: 0.75, water: 'low', particles: 0.5, objectDistance: 90, detailDistance: 30, marineDistance: 22, grassDensity: 0.5, marineDensity: 0.4, toneMapping: 'none', exposure: 1 },
  medium: { batching: true, texMax: 2048, lod: true, lodBias: 1, ibl: true, renderScale: 1, shadows: 'low', aa: 'fxaa', bloom: 0.18, ao: false, grade: 0.5, vignette: 0.12, sharpen: 0, drawDistance: 1, water: 'medium', particles: 1, objectDistance: 160, detailDistance: 50, marineDistance: 35, grassDensity: 0.8, marineDensity: 0.7, toneMapping: 'agx', exposure: 1.04 },
  high: { batching: true, texMax: 2048, lod: true, lodBias: 0.75, ibl: true, renderScale: 1, shadows: 'high', aa: 'smaa', bloom: 0.28, ao: false, grade: 0.8, vignette: 0.16, sharpen: 0.15, drawDistance: 1.3, water: 'high', particles: 1.5, objectDistance: 260, detailDistance: 80, marineDistance: 55, grassDensity: 1, marineDensity: 1, toneMapping: 'agx', exposure: 1.05 },
  ultra: { batching: true, texMax: 4096, lod: true, lodBias: 0.5, ibl: true, renderScale: 1.25, shadows: 'ultra', aa: 'smaa', bloom: 0.36, ao: true, grade: 1, vignette: 0.18, sharpen: 0.22, drawDistance: 1.8, water: 'ultra', particles: 2.5, objectDistance: 500, detailDistance: 130, marineDistance: 90, grassDensity: 1.2, marineDensity: 1.3, toneMapping: 'agx', exposure: 1.05 },
};

export const OPTIONS = {
  shadows: { off: 'Sin sombras', low: 'Bajas (1024)', high: 'Altas (2048)', ultra: 'Ultra (4096)' },
  aa: { off: 'Desactivado', fxaa: 'FXAA (rápido)', smaa: 'SMAA (calidad)' },
  water: { minimal: 'Mínima (quieta)', low: 'Baja', medium: 'Media', high: 'Alta', ultra: 'Ultra' },
  toneMapping: { none: 'Normal', aces: 'Cinematográfico (ACES)', agx: 'Realista (AgX)' },
};

// Detalle del agua según su calidad
export const WATER_QUALITY = {
  // mínima: agua quieta (sin movimiento), espuma de las orillas con textura, nada procedural
  minimal: { sub: 1, simN: 0, simCell: 1, reflection: 0, spray: 0.15, shader: 0, float: false, still: true },
  // baja: agua quieta con texturas que se desplazan (sin simulación, sin olas en los vértices, sin reflejo)
  low: { sub: 1, simN: 0, simCell: 1, reflection: 0, spray: 0.3, shader: 0, float: false },
  medium: { sub: 2, simN: 96, simCell: 0.5, reflection: 0, spray: 0.8, shader: 1, float: true },
  high: { sub: 4, simN: 192, simCell: 0.4, reflection: 1024, spray: 1.6, shader: 2, float: true },
  ultra: { sub: 6, simN: 256, simCell: 0.3, reflection: 2048, spray: 2.6, shader: 3, float: true },
};

const BASE = { quality: 'minimal', exposure: 1, saturation: 1.05, contrast: 1.04, toneMapping: 'none', fullscreen: false, showFps: false, autoQuality: true };
const KEY = 'egd-graphics';
const isTouch = typeof window !== 'undefined' && (matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);

// ---------- Ajustes actuales (uno para toda la app) ----------
let current = null;
const listeners = new Set();

export function graphicsDefaults(projectGraphics) {
  const pg = projectGraphics || {};
  const fallback = isTouch ? 'medium' : 'high';
  const preset = PRESETS[pg.quality] ? pg.quality : (PRESETS[pg.preset] ? pg.preset : fallback);
  const own = Object.fromEntries(Object.entries(pg).filter(([k]) => k !== 'quality' && k !== 'preset'));
  return { ...BASE, ...PRESETS[preset], ...own, quality: preset };
}

export function loadGraphics(projectGraphics) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* sin datos */ }
  if (saved.v !== 3) saved = {};
  const hasProject = projectGraphics && Object.keys(projectGraphics).length > 0;
  current = hasProject
    ? { ...saved, ...graphicsDefaults(projectGraphics), v: 3 }
    : { ...graphicsDefaults(null), ...saved, v: 3 };
  return current;
}

export function getGraphics() { return current || loadGraphics(); }

export function setGraphics(patch, { save = true } = {}) {
  const prev = getGraphics();
  let next = { ...prev, ...patch };
  if (patch.quality && patch.quality !== 'custom') next = { ...next, ...PRESETS[patch.quality] };
  else if (!('quality' in patch) && Object.keys(patch).some((k) => k in PRESETS.high)) next.quality = 'custom';
  current = next;
  if (save) try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* sin almacenamiento */ }
  for (const fn of listeners) try { fn(current, prev); } catch (e) { console.warn(e); }
  return current;
}

export function onGraphicsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export const waterQuality = () => WATER_QUALITY[getGraphics().water] || WATER_QUALITY.high;

// ---------- Renderizador ----------
const MAX_PIXELS = 3840 * 2160 * 1.2;

export function applyRenderer(renderer, s = getGraphics(), w = 0, h = 0) {
  let pr = Math.min(window.devicePixelRatio || 1, 2) * s.renderScale;
  if (w && h && w * h * pr * pr > MAX_PIXELS) pr = Math.sqrt(MAX_PIXELS / (w * h));
  renderer.setPixelRatio(Math.max(0.4, pr));
  const sh = s.shadows !== 'off';
  if (renderer.shadowMap.enabled !== sh) { renderer.shadowMap.enabled = sh; renderer.shadowMap.needsUpdate = true; }
  renderer.shadowMap.type = s.shadows === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  const tm = { none: THREE.NoToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping }[s.toneMapping] ?? THREE.NoToneMapping;
  if (renderer.toneMapping !== tm) { renderer.toneMapping = tm; renderer.userData = { ...(renderer.userData || {}), tmChanged: true }; }
  renderer.toneMappingExposure = s.exposure;
}

// Sombras y distancia de dibujo de una escena (luz del sol y niebla)
export function applyScene(scene, camera, s = getGraphics()) {
  const res = { off: 512, low: 1024, high: 2048, ultra: 4096 }[s.shadows] || 2048;
  scene.traverse((o) => {
    if (o.isDirectionalLight && o.castShadow) {
      if (o.shadow.mapSize.x !== res) { o.shadow.mapSize.set(res, res); o.shadow.map?.dispose(); o.shadow.map = null; }
    }
    if (o.isMesh && o.material && scene.userData.tmChanged) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); }
  });
  scene.userData.tmChanged = false;
  if (scene.fog?.isFog) {
    scene.userData.fogBase ??= { near: scene.fog.near, far: scene.fog.far };
    scene.fog.near = scene.userData.fogBase.near * s.drawDistance;
    scene.fog.far = scene.userData.fogBase.far * s.drawDistance;
  }
  if (camera) {
    camera.userData.farBase ??= camera.far;
    const nextFar = camera.userData.farBase * Math.max(1, s.drawDistance);
    if (Math.abs(camera.far - nextFar) > 1e-3) {
      camera.far = nextFar;
      camera.updateProjectionMatrix();
    }
  }
}

// ---------- Posprocesado ----------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1 }, uCon: { value: 1 }, uVig: { value: 0 }, uSharp: { value: 0 }, uTexel: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uSat, uCon, uVig, uSharp; uniform vec2 uTexel; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (uSharp > 0.0) {
        vec3 b = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb
               + texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        c.rgb = max(c.rgb + (c.rgb - b * 0.25) * uSharp * 1.5, 0.0);
      }
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb = (c.rgb - 0.18) * uCon + 0.18;
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(max(c.rgb, 0.0), c.a);
    }`,
};

// Bajo el agua (tinte, ondulación, rayos de luz) y gotas en la cámara al salir del agua:
// gotas invisibles que solo deforman la imagen, como las reales.
export const WaterLensShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uUnder: { value: 0 }, uDrops: { value: 0 }, uAspect: { value: 1 },
    uWaterCol: { value: new THREE.Color('#2a7a90') },
  },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uUnder, uDrops, uAspect; uniform vec3 uWaterCol;
    varying vec2 vUv;
    float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    // una capa de gotas que resbalan hacia abajo; devuelve el desplazamiento de la imagen
    vec2 drops(vec2 uv, float scale, float t, float seed, out float mask) {
      mask = 0.0;
      vec2 p = vec2(uv.x * uAspect, uv.y) * scale;
      float col = floor(p.x);
      p.y += t * (0.06 + h21(vec2(col, seed)) * 0.22);
      vec2 id = floor(p), f = fract(p) - 0.5;
      if (h21(id + seed) > uDrops) return vec2(0.0);
      vec2 c = vec2(h21(id * 1.3 + seed) - 0.5, h21(id * 2.1 + seed) - 0.5) * 0.45;
      float rad = 0.1 + h21(id * 3.7 + seed) * 0.2;
      vec2 d = (f - c) / vec2(1.0, 1.35);
      float l = length(d) / rad;
      // estela de gotitas encima de la gota
      if (l > 1.0) {
        vec2 tr = vec2(f.x - c.x, fract((f.y - c.y) * 4.0) - 0.5);
        float lt = length(tr / vec2(rad * 0.35, 0.18));
        if (f.y > c.y && f.y < c.y + 0.4 && lt < 1.0) { mask = (1.0 - lt) * 0.5; return -tr * 0.02 * mask; }
        return vec2(0.0);
      }
      float z = sqrt(1.0 - l * l);
      mask = smoothstep(1.0, 0.8, l);
      // una gota es una lente: da la vuelta a la imagen de detrás
      return -d / rad * (1.0 - z * 0.4) * 0.05 * mask;
    }
    void main() {
      vec2 uv = vUv;
      if (uUnder > 0.0) uv += vec2(sin(uv.y * 18.0 + uTime * 1.8), cos(uv.x * 15.0 + uTime * 1.5)) * 0.0025 * uUnder;
      float m1 = 0.0, m2 = 0.0;
      vec2 o = vec2(0.0);
      if (uDrops > 0.001) { o += drops(vUv, 5.0, uTime, 1.0, m1); o += drops(vUv, 9.0, uTime * 1.3, 7.0, m2) * 0.7; }
      vec4 c = texture2D(tDiffuse, uv + o);
      // apenas se ven: un brillo mínimo en el borde
      c.rgb *= 1.0 + (m1 + m2) * 0.04;
      if (uUnder > 0.0) {
        vec3 tint = c.rgb * (uWaterCol * 1.6 + 0.15) + uWaterCol * 0.06;
        // rayos de luz que bajan desde la superficie
        float rays = pow(max(0.0, sin(vUv.x * 13.0 + sin(vUv.x * 4.0 + uTime * 0.35) * 2.2 + uTime * 0.2)), 8.0) * vUv.y * vUv.y;
        tint += uWaterCol * rays * 0.5;
        float vig = smoothstep(1.25, 0.25, length(vUv - 0.5) * 1.5);
        c.rgb = mix(c.rgb, tint * mix(0.55, 1.05, vig), uUnder);
      }
      gl_FragColor = c;
    }
  `,
};

const _pfSize = new THREE.Vector2();

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.composer = null;
    this.key = '';
  }

  // ¿Hace falta el compositor? (sin efectos se dibuja directamente, que es más rápido)
  needed(s) { return s.aa !== 'off' || s.bloom > 0 || s.ao || s.grade > 0 || s.vignette > 0 || s.sharpen > 0 || this.lensOn(); }
  lensOn() { const l = this.lens; return !!l && (l.under > 0 || l.drops > 0.001); }

  // Prepara el compositor y el efecto de lente (bajo el agua / gotas) por adelantado y lo mantiene listo
  warm(scene, camera, s = getGraphics()) {
    this.keep = true;
    this.key = [s.aa, s.bloom > 0, s.ao, s.grade > 0 || s.vignette > 0 || s.sharpen > 0].join();
    this.build(scene, camera, s);
    this.lensPass.enabled = true;
    this.lensPass.uniforms.uUnder.value = 1; this.lensPass.uniforms.uDrops.value = 0.5;
    this.composer.render();
    this.lensPass.enabled = false;
  }

  build(scene, camera, s) {
    this.dispose();
    const r = this.renderer, size = r.getDrawingBufferSize(_pfSize);
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
    const c = new EffectComposer(r, target);
    c.addPass(new RenderPass(scene, camera));
    if (s.ao) {
      const ao = new GTAOPass(scene, camera, size.x, size.y);
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = 0.78;
      ao.updateGtaoMaterial({ radius: 0.65, distanceExponent: 1.4, thickness: 1.4, scale: 1, samples: 10 });
      c.addPass(ao);
    }
    if (s.bloom > 0) { this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), s.bloom, 0.4, 0.92); c.addPass(this.bloom); }
    if (s.grade > 0 || s.vignette > 0 || s.sharpen > 0) { this.grade = new ShaderPass(GradeShader); c.addPass(this.grade); }
    this.lensPass = new ShaderPass(WaterLensShader);
    this.lensPass.enabled = false;
    c.addPass(this.lensPass);
    c.addPass(new OutputPass());
    if (s.aa === 'smaa') c.addPass(new SMAAPass(size.x, size.y));
    else if (s.aa === 'fxaa') { this.fxaa = new ShaderPass(FXAAShader); c.addPass(this.fxaa); }
    this.composer = c;
    this.scene = scene; this.camera = camera;
    this.update(s);
  }

  update(s) {
    const size = this.renderer.getDrawingBufferSize(_pfSize);
    if (this.bloom) this.bloom.strength = s.bloom;
    if (this.grade) {
      const u = this.grade.uniforms, k = s.grade;
      u.uSat.value = 1 + (s.saturation - 1) * k; u.uCon.value = 1 + (s.contrast - 1) * k;
      u.uVig.value = s.vignette; u.uSharp.value = s.sharpen; u.uTexel.value.set(1 / Math.max(1, size.x), 1 / Math.max(1, size.y));
    }
    if (this.fxaa) this.fxaa.material.uniforms.resolution.value.set(1 / Math.max(1, size.x), 1 / Math.max(1, size.y));
  }

  render(scene, camera, s = getGraphics()) {
    if (!this.needed(s)) { if (!this.keep || scene !== this.scene) this.dispose(); this.renderer.render(scene, camera); return; }
    const key = [s.aa, s.bloom > 0, s.ao, s.grade > 0 || s.vignette > 0 || s.sharpen > 0].join();
    if (!this.composer || key !== this.key || scene !== this.scene || camera !== this.camera) { this.key = key; this.build(scene, camera, s); }
    if (this.lensPass) {
      const l = this.lens, on = this.lensOn();
      this.lensPass.enabled = on;
      if (on) {
        const u = this.lensPass.uniforms, sz = this.renderer.getDrawingBufferSize(_pfSize);
        u.uTime.value = performance.now() / 1000; u.uUnder.value = l.under; u.uDrops.value = l.drops; u.uAspect.value = sz.x / Math.max(1, sz.y);
        if (l.color) u.uWaterCol.value.copy(l.color);
      }
    }
    this.composer.render();
  }

  setSize() {
    if (!this.composer) return;
    const size = this.renderer.getDrawingBufferSize(_pfSize);
    this.composer.setPixelRatio(1);
    this.composer.setSize(size.x, size.y);
    this.update(getGraphics());
  }

  dispose() {
    if (!this.composer) return;
    for (const p of this.composer.passes) p.dispose?.();
    this.composer.renderTarget1?.dispose(); this.composer.renderTarget2?.dispose();
    this.composer = null; this.bloom = null; this.grade = null; this.fxaa = null; this.lensPass = null;
  }
}

// ---------- Contador de FPS ----------
// Calidad automática: si el juego va lento un rato, baja un nivel de calidad (y avisa)
const ORDER = ['ultra', 'high', 'medium', 'low', 'minimal'];
export class AutoQuality {
  constructor(onChange) { this.t = 0; this.frames = 0; this.slow = 0; this.cool = 6; this.onChange = onChange; }
  tick() {
    const now = performance.now(), dt = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    const g = getGraphics();
    if (!g.autoQuality || dt <= 0 || dt > 3 || document.hidden) return;
    this.cool -= dt;
    this.t += dt; this.frames++;
    if (this.t < 1) return;
    const fps = this.frames / this.t;
    this.t = 0; this.frames = 0;
    this.slow = fps < 30 ? this.slow + 1 : 0;
    if (this.slow >= 4 && this.cool <= 0) {
      // personalizada: solo baja la resolución (nunca sube la calidad)
      const i = g.quality === 'custom' ? -1 : ORDER.indexOf(g.quality);
      if (i >= 0 && i < ORDER.length - 1) {
        const next = ORDER[i + 1];
        setGraphics({ quality: next });
        this.onChange?.(next, fps);
      } else if (g.renderScale > 0.55) {
        setGraphics({ renderScale: Math.max(0.5, g.renderScale - 0.15) }); this.onChange?.('res', fps);
      }
      this.slow = 0; this.cool = 8;
    }
  }
}

export class FpsMeter {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:absolute;right:8px;top:8px;z-index:30;padding:2px 7px;border-radius:5px;background:rgba(0,0,0,.55);color:#8f8;font:700 11px monospace;pointer-events:none;display:none';
    parent.append(this.el);
    this.n = 0; this.t = performance.now();
  }
  tick(show) {
    this.el.style.display = show ? 'block' : 'none';
    if (!show) return;
    this.n++;
    const now = performance.now();
    if (now - this.t > 500) { this.el.textContent = Math.round((this.n * 1000) / (now - this.t)) + ' FPS'; this.n = 0; this.t = now; }
  }
  dispose() { this.el.remove(); }
}

// ---------- Pantalla completa ----------
export function setFullscreen(el, on) {
  try {
    if (on && !document.fullscreenElement) return el.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
    if (!on && document.fullscreenElement) return document.exitFullscreen?.();
  } catch { /* no disponible */ }
}

// ---------- Panel de opciones gráficas (editor y juegos) ----------
const PANEL_CSS = `
.egd-gfx{position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(5,8,14,.72);font-family:system-ui,'Segoe UI',sans-serif;color:#e8edf5}
.egd-gfx .box{width:min(560px,94%);max-height:92%;overflow:auto;background:#151a23;border:1px solid #2b3443;border-radius:12px;padding:16px 18px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.egd-gfx h2{margin:0 0 10px;font-size:18px}.egd-gfx h3{margin:14px 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#8fa2bd}
.egd-gfx .r{display:flex;align-items:center;gap:10px;margin:6px 0;font-size:13px}.egd-gfx .r>span{flex:0 0 42%}
.egd-gfx select,.egd-gfx input[type=range]{flex:1;min-width:0}.egd-gfx select{background:#0f131a;color:#e8edf5;border:1px solid #2b3443;border-radius:6px;padding:5px}
.egd-gfx .v{flex:0 0 42px;text-align:right;color:#9fb0c8;font-variant-numeric:tabular-nums}
.egd-gfx .q{display:flex;gap:6px;flex-wrap:wrap}.egd-gfx .q button,.egd-gfx .b{background:#232b38;color:#e8edf5;border:1px solid #33405a;border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600}
.egd-gfx .q button.on{background:#ffb020;color:#111;border-color:#ffb020}.egd-gfx .foot{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
.egd-gfx .note{font-size:11px;color:#8191a8;margin:4px 0}`;

export function openGraphicsPanel(parent, { onClose, title = 'Opciones gráficas', extra } = {}) {
  if (!document.getElementById('egd-gfx-css')) { const st = document.createElement('style'); st.id = 'egd-gfx-css'; st.textContent = PANEL_CSS; document.head.append(st); }
  const wrap = document.createElement('div');
  wrap.className = 'egd-gfx';
  wrap.addEventListener('pointerdown', (e) => e.stopPropagation());
  wrap.addEventListener('keydown', (e) => e.stopPropagation());
  const box = document.createElement('div');
  box.className = 'box';
  wrap.append(box);
  const close = () => { wrap.remove(); onClose?.(); };
  const render = () => {
    const s = getGraphics();
    box.innerHTML = '';
    const h = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
    const row = (label, input, val) => { const r = document.createElement('div'); r.className = 'r'; r.append(h('span', label), input); if (val !== undefined) { const v = h('span', val); v.className = 'v'; r.append(v); } box.append(r); return r; };
    const sel = (opts, value, on) => { const e = document.createElement('select'); for (const [k, l] of Object.entries(opts)) { const o = document.createElement('option'); o.value = k; o.textContent = l; e.append(o); } e.value = value; e.onchange = () => { on(e.value); render(); }; return e; };
    const rng = (value, min, max, step, on, fmt = (v) => v) => { const e = document.createElement('input'); e.type = 'range'; e.min = min; e.max = max; e.step = step; e.value = value; e.oninput = () => { on(+e.value); e.parentElement.querySelector('.v').textContent = fmt(+e.value); }; e.onchange = render; return e; };
    const chk = (value, on) => { const e = document.createElement('input'); e.type = 'checkbox'; e.checked = value; e.onchange = () => { on(e.checked); render(); }; return e; };
    box.append(h('h2', title));
    const q = document.createElement('div'); q.className = 'q';
    for (const [k, l] of Object.entries(QUALITY_NAMES)) {
      if (k === 'custom' && s.quality !== 'custom') continue;
      const b = h('button', l); if (s.quality === k) b.className = 'on';
      b.onclick = () => { if (k !== 'custom') { setGraphics({ quality: k }); render(); } };
      q.append(b);
    }
    box.append(h('h3', 'Calidad general'), q);
    box.append(h('h3', 'Imagen'));
    row('Resolución de renderizado', rng(s.renderScale, 0.5, 2, 0.05, (v) => setGraphics({ renderScale: v }), (v) => Math.round(v * 100) + '%'), Math.round(s.renderScale * 100) + '%');
    row('Antialiasing', sel(OPTIONS.aa, s.aa, (v) => setGraphics({ aa: v })));
    row('Sombras', sel(OPTIONS.shadows, s.shadows, (v) => setGraphics({ shadows: v })));
    row('Dibujo por lotes (más rápido)', sel({ on: 'Activado', off: 'Desactivado' }, s.batching === false ? 'off' : 'on', (v) => setGraphics({ batching: v === 'on' })));
    {
      const TEX_OPTS = { '512': '512 px (lo más ligero)', '1024': '1024 px (móviles)', '2048': '2048 px (recomendado)', '4096': '4096 px', '0': 'Sin límite' };
      const cur = String(s.texMax ?? 2048);
      row('Tamaño máximo de texturas', sel(TEX_OPTS, cur in TEX_OPTS ? cur : '2048', (v) => setGraphics({ texMax: +v })));
    }
    {
      const LOD_OPTS = { off: 'Desactivadas', '0.5': 'Máximo detalle', '0.75': 'Mucho detalle', '1': 'Equilibrado', '1.4': 'Más rápido', '1.8': 'Lo más rápido' };
      const cur = s.lod === false ? 'off' : String(s.lodBias ?? 1);
      row('Versiones simplificadas lejos (LOD)', sel(LOD_OPTS, cur in LOD_OPTS ? cur : '1', (v) => setGraphics(v === 'off' ? { lod: false } : { lod: true, lodBias: +v })));
    }
    row('Luz y reflejos del cielo (IBL)', sel({ on: 'Activados', off: 'Desactivados' }, s.ibl === false ? 'off' : 'on', (v) => setGraphics({ ibl: v === 'on' })));
    row('Distancia de dibujo', rng(s.drawDistance, 0.5, 2.5, 0.05, (v) => setGraphics({ drawDistance: v }), (v) => Math.round(v * 100) + '%'), Math.round(s.drawDistance * 100) + '%');
    row('Distancia de objetos', rng(s.objectDistance ?? 160, 40, 600, 10, (v) => setGraphics({ objectDistance: v }), (v) => v + ' m'), (s.objectDistance ?? 160) + ' m');
    row('Distancia de detalles (césped, flora)', rng(s.detailDistance ?? 50, 10, 200, 5, (v) => setGraphics({ detailDistance: v }), (v) => v + ' m'), (s.detailDistance ?? 50) + ' m');
    row('Densidad de hierba', rng(s.grassDensity ?? 1, 0, 1.5, 0.05, (v) => setGraphics({ grassDensity: v }), (v) => Math.round(v * 100) + '%'), Math.round((s.grassDensity ?? 1) * 100) + '%');
    row('Cantidad de vida marina', rng(s.marineDensity ?? 1, 0, 1.5, 0.05, (v) => setGraphics({ marineDensity: v }), (v) => Math.round(v * 100) + '%'), Math.round((s.marineDensity ?? 1) * 100) + '%');
    row('Distancia de vida marina', rng(s.marineDistance ?? 35, 10, 150, 5, (v) => setGraphics({ marineDistance: v }), (v) => v + ' m'), (s.marineDistance ?? 35) + ' m');
    row('Calidad del agua', sel(OPTIONS.water, s.water, (v) => setGraphics({ water: v })));
    row('Partículas', rng(s.particles, 0.25, 3, 0.25, (v) => setGraphics({ particles: v }), (v) => '×' + v), '×' + s.particles);
    box.append(h('h3', 'Posprocesado'));
    row('Brillo (bloom)', rng(s.bloom, 0, 1.5, 0.05, (v) => setGraphics({ bloom: v }), (v) => v.toFixed(2)), s.bloom.toFixed(2));
    row('Oclusión ambiental', chk(s.ao, (v) => setGraphics({ ao: v })));
    row('Corrección de color', rng(s.grade, 0, 1, 0.05, (v) => setGraphics({ grade: v }), (v) => v.toFixed(2)), s.grade.toFixed(2));
    row('Saturación', rng(s.saturation, 0.5, 1.6, 0.01, (v) => setGraphics({ saturation: v }), (v) => v.toFixed(2)), s.saturation.toFixed(2));
    row('Contraste', rng(s.contrast, 0.7, 1.4, 0.01, (v) => setGraphics({ contrast: v }), (v) => v.toFixed(2)), s.contrast.toFixed(2));
    row('Viñeta', rng(s.vignette, 0, 0.6, 0.02, (v) => setGraphics({ vignette: v }), (v) => v.toFixed(2)), s.vignette.toFixed(2));
    row('Nitidez', rng(s.sharpen, 0, 1, 0.05, (v) => setGraphics({ sharpen: v }), (v) => v.toFixed(2)), s.sharpen.toFixed(2));
    row('Tono', sel(OPTIONS.toneMapping, s.toneMapping, (v) => setGraphics({ toneMapping: v })));
    row('Exposición', rng(s.exposure, 0.4, 2, 0.05, (v) => setGraphics({ exposure: v }), (v) => v.toFixed(2)), s.exposure.toFixed(2));
    box.append(h('h3', 'Pantalla'));
    row('Pantalla completa al jugar', chk(s.fullscreen, (v) => setGraphics({ fullscreen: v })));
    row('Mostrar FPS', chk(s.showFps, (v) => setGraphics({ showFps: v })));
    row('Calidad automática', chk(s.autoQuality !== false, (v) => setGraphics({ autoQuality: v })));
    const note = h('div', 'Ultra activa la oclusión ambiental, sombras 4096, agua con más resolución y reflejos 2048: necesita una buena tarjeta gráfica. En móviles usa Baja o Media.');
    note.className = 'note'; box.append(note);
    if (extra) box.append(extra());
    const foot = document.createElement('div'); foot.className = 'foot';
    const def = h('button', 'Valores por defecto'); def.className = 'b'; def.onclick = () => { try { localStorage.removeItem(KEY); } catch { /* nada */ } current = null; setGraphics(loadGraphics()); render(); };
    const ok = h('button', 'Cerrar'); ok.className = 'b'; ok.style.background = '#ffb020'; ok.style.color = '#111'; ok.onclick = close;
    foot.append(def, ok);
    box.append(foot);
  };
  render();
  parent.append(wrap);
  return { close, el: wrap };
}
