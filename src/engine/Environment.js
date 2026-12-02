// Cielo, niebla, luces y hora del día (con ciclo día/noche opcional)
// world.time: hora (0-24, por defecto 13) · world.dayCycle: el tiempo pasa solo · world.dayMinutes: minutos reales por día
import * as THREE from 'three';
import { getGraphics } from './Graphics.js';

const C = (h) => new THREE.Color(h);
// colores del cielo a lo largo del día
const NIGHT_SKY = C('#0b1530'), DUSK_SKY = C('#f08a5a'), NIGHT_FOG = C('#0e1830');
const SUN_DAY = C('#fff4e0'), SUN_LOW = C('#ffb070'), MOON = C('#9fb6ff');
// colores que mezcla el clima (nublado, tormenta, destello de rayo)
const CLOUD_SKY = C('#8794a2'), STORM_SKY = C('#46515e'), FLASH_SKY = C('#ffffff');
const _sky = new THREE.Color(), _fog = new THREE.Color();

// ---------- Iluminación por imagen (IBL) ----------
// Un cielo pequeño (degradado + sol) que sigue la hora y el clima se convierte en un mapa de entorno (PMREM):
// los materiales PBR reciben luz de todo el cielo y reflejan el cielo y el sol (metales, agua, superficies brillantes).
// Solo se rehace cuando los colores o el sol cambian de verdad, y como mucho unas pocas veces por segundo.
const IBL_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const IBL_FS = `uniform vec3 top, horizon, ground, sunColor, sunDir; uniform float sunPower; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.85, h), 0.7)) : mix(horizon, ground, smoothstep(0.0, 0.35, -h));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  c += sunColor * (pow(s, 900.0) * 18.0 + pow(s, 24.0) * 0.55) * sunPower;
  gl_FragColor = vec4(c, 1.0);
}`;
function makeIBL() {
  const uniforms = {
    top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, ground: { value: new THREE.Color() },
    sunColor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunPower: { value: 1 },
  };
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ uniforms, vertexShader: IBL_VS, fragmentShader: IBL_FS, side: THREE.BackSide, depthWrite: false })));
  return { scene, uniforms, gens: new WeakMap(), rt: null, key: '', last: 0, dirty: true };
}
const _t1 = new THREE.Color(), _t2 = new THREE.Color();
const _sunOff = new THREE.Vector3(), _camPos = new THREE.Vector3(), _camDir = new THREE.Vector3();
const _shTarget = new THREE.Vector3(), _shPos = new THREE.Vector3();
const _shM4 = new THREE.Matrix4(), _shInv = new THREE.Matrix4();
const colorKey = (c) => `${(c.r * 32) | 0},${(c.g * 32) | 0},${(c.b * 32) | 0}`;

export const DAY_DEFAULTS = { time: 13, dayCycle: false, dayMinutes: 12, sunrise: 6.5, sunset: 20 };

export function setupEnvironment(scene, world, parent = scene) {
  const group = new THREE.Group();
  group.name = 'Entorno';
  const hemi = new THREE.HemisphereLight(0xffffff, 0x4a5a3a, 1);
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  group.add(hemi, sun, sun.target);
  parent.add(group);

  // estrellas (solo de noche)
  const N = 900, sp = new Float32Array(N * 3);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) {
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    sp[i * 3] = Math.cos(a) * r; sp[i * 3 + 1] = Math.abs(u) * 0.95 + 0.05; sp[i * 3 + 2] = Math.sin(a) * r;
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const stars = new THREE.Points(sg, starMat);
  stars.frustumCulled = false; stars.renderOrder = -1; stars.visible = false;
  stars.onBeforeRender = (r, s, cam) => { stars.position.copy(cam.position); stars.scale.setScalar(Math.min(cam.far * 0.9, 900)); stars.updateMatrixWorld(); };
  group.add(stars);

  const ibl = makeIBL();
  // el clima escribe aquí; setTime() lo mezcla sin quitarle el control a día/noche
  const env = { ibl, group, hemi, sun, stars, nightK: 0, time: 13, world, weather: { rain: 0, clouds: 0, sun: 0, haze: 0, wind: 0, flash: 0 } };
  let base = null;

  // pone la hora (0-24): sol, luna, colores del cielo y de la niebla, estrellas
  const setTime = (h) => {
    if (!base) return;
    const w = env.world;
    h = ((h % 24) + 24) % 24;
    env.time = h;
    const rise = w.sunrise ?? DAY_DEFAULTS.sunrise, set = w.sunset ?? DAY_DEFAULTS.sunset;
    const dayLen = set - rise;
    const u = (h - rise) / dayLen;               // 0 al salir el sol, 1 al ponerse
    const isDay = u > 0 && u < 1;
    const nu = ((h - set + 24) % 24) / (24 - dayLen);  // 0..1 durante la noche
    const elev = isDay ? Math.sin(u * Math.PI) : -Math.sin(nu * Math.PI);
    const dayK = THREE.MathUtils.smoothstep(elev, -0.12, 0.25);
    const lowK = isDay ? 1 - THREE.MathUtils.smoothstep(elev, 0.05, 0.45) : 0;   // amanecer / atardecer
    env.nightK = 1 - THREE.MathUtils.smoothstep(elev, -0.15, 0.08);
    const ext = base.ext;
    const W = env.weather || {};
    const snow = THREE.MathUtils.clamp(W.snow || 0, 0, 1);
    const clouds = Math.max(THREE.MathUtils.clamp(W.clouds || 0, 0, 1), snow * 0.85);
    const rain = THREE.MathUtils.clamp(W.rain || 0, 0, 1);
    const flash = THREE.MathUtils.clamp(W.flash || 0, 0, 1);
    const haze = THREE.MathUtils.clamp(W.haze || 0, 0, 1);
    const sunBonus = THREE.MathUtils.clamp((W.sun || 0) - 1, 0, 1);
    // el sol (y de noche la luna) va de este (+x) a oeste (-x)
    const az = isDay ? u * Math.PI : nu * Math.PI;
    const e = Math.max(0.12, Math.abs(elev));
    _sunOff.set(Math.cos(az) * ext * 1.4, ext * 1.5 * e + ext * 0.15, ext * 0.45);
    env._sunOff = _sunOff.clone();
    sun.position.copy(sun.target.position).add(_sunOff);
    const dim = 1 - clouds * 0.62 - rain * 0.18;
    if (dayK > 0.02) {
      sun.color.copy(SUN_DAY).lerp(SUN_LOW, lowK);
      sun.intensity = Math.max(0, base.sun * Math.max(0.05, dayK) * (1 - lowK * 0.35) * dim * (1 + sunBonus * 0.25) + flash * base.sun * 0.5);
    } else {
      sun.color.copy(MOON);
      sun.intensity = Math.max(0, base.sun * 0.12 * (1 - clouds * 0.5) + flash * base.sun * 0.3);
    }
    env._hemiBase = Math.max(0, base.ambient * (0.22 + 0.78 * dayK) * (1 - clouds * 0.35 + sunBonus * 0.12) + flash * base.ambient * 0.25);
    // con IBL el cielo ya ilumina: la luz hemisférica se queda en un relleno suave
    hemi.intensity = env._hemiBase * (getGraphics().ibl !== false ? 0.45 : 1);
    hemi.color.set('#ffffff').lerp(MOON, env.nightK * 0.7);
    _sky.copy(base.sky).lerp(DUSK_SKY, lowK * 0.55).lerp(NIGHT_SKY, env.nightK);
    if (clouds) _sky.lerp(CLOUD_SKY, clouds * 0.82);
    if (rain) _sky.lerp(STORM_SKY, rain * 0.62);
    if (flash) _sky.lerp(FLASH_SKY, flash * 0.85);
    if (scene.background?.isColor && !env.fogLocked) scene.background.copy(_sky);
    if (scene.fog && !env.fogLocked) {
      _fog.copy(_sky).lerp(NIGHT_FOG, env.nightK * 0.4);
      scene.fog.color.copy(_fog);
      if (base.fogEnabled) {
        const thick = THREE.MathUtils.clamp(haze * 0.72 + rain * 0.3 + clouds * 0.18, 0, 0.92);
        scene.fog.near = base.fogNear * (1 - thick * 0.82);
        scene.fog.far = base.fogFar * (1 - thick * 0.62);
      }
    }
    // colores del entorno para la IBL (cielo arriba, horizonte con la niebla, suelo con el color de la luz de abajo)
    const U = ibl.uniforms;
    U.top.value.copy(_sky).multiplyScalar(0.85 + 0.15 * dayK);
    U.horizon.value.copy(_fog.copy(_sky).lerp(NIGHT_FOG, env.nightK * 0.4)).lerp(_t1.set('#ffffff'), 0.12 * dayK * (1 - clouds));
    U.ground.value.copy(hemi.groundColor).multiplyScalar(0.35 + 0.65 * dayK);
    U.sunColor.value.copy(sun.color);
    U.sunDir.value.copy(sun.position).normalize();
    U.sunPower.value = dayK * (1 - clouds * 0.85) * (1 - rain * 0.5);
    // la intensidad del entorno sigue al día; la luz hemisférica baja para no iluminar dos veces
    env.iblIntensity = (0.18 + 0.82 * dayK) * (1 - clouds * 0.25) * (base.ambient ?? 1);
    const key = colorKey(U.top.value) + colorKey(U.horizon.value) + colorKey(U.ground.value) + colorKey(U.sunColor.value) + ((U.sunPower.value * 10) | 0) + ':' + ((U.sunDir.value.x * 12) | 0) + ',' + ((U.sunDir.value.y * 12) | 0) + ',' + ((U.sunDir.value.z * 12) | 0);
    if (key !== ibl.key) { ibl.key = key; ibl.dirty = true; }
    if (env.fogLocked) return;
    starMat.opacity = Math.max(0, env.nightK * 1.1 - 0.1) * (1 - clouds * 0.9 - rain * 0.25);
    stars.visible = starMat.opacity > 0.01;
  };

  const apply = (w) => {
    env.world = w;
    const ext = (w.size * w.tileSize) / 2;
    const fogNear = ext * (2.6 - (w.mist || 0) * 2.3), fogFar = ext * (6 - (w.mist || 0) * 4.4);
    base = { sky: C(w.sky || '#8ec9ff'), sun: w.sun ?? 2.4, ambient: w.ambient ?? 1, ext, fogNear, fogFar, fogEnabled: w.fog !== false };
    scene.background = base.sky.clone();
    // sin niebla: una niebla tan lejana que no se ve (así bajo el agua no hay que crearla y no se recompila nada)
    scene.fog = w.fog === false ? new THREE.Fog(base.sky.clone(), 1e6, 2e6) : new THREE.Fog(base.sky.clone(), fogNear, fogFar);
    const c = sun.shadow.camera;
    c.left = -ext * 1.1; c.right = ext * 1.1; c.top = ext * 1.1; c.bottom = -ext * 1.1;
    c.near = 1; c.far = ext * 5;
    c.updateProjectionMatrix();
    setTime(env._ownTime ?? (w.time ?? DAY_DEFAULTS.time));
  };

  // pasa el tiempo (si el ciclo día/noche está activado)
  const update = (dt) => {
    const w = env.world;
    if (!(env.cycle ?? w?.dayCycle) || env.paused) return;
    const mins = Math.max(0.1, env.minutes ?? w.dayMinutes ?? DAY_DEFAULTS.dayMinutes);
    env._ownTime = (env.time + (dt * 24) / (mins * 60)) % 24;
    setTime(env._ownTime);
  };

  // Antes de dibujar la escena: ajusta el frustum de sombras nítidas alrededor de la cámara y aplica la IBL
  const prevBefore = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, cam, target) {
    prevBefore?.call(this, renderer, sc, cam, target);
    const gfx = getGraphics();
    // Sombras centradas cerca de la cámara y alineadas al téxel para máxima nitidez sin parpadeos
    if (sun.castShadow && cam && base && env._sunOff) {
      cam.getWorldPosition(_camPos);
      cam.getWorldDirection(_camDir);
      const ext = base.ext || 32;
      const zoomSpan = _camPos.y > 32 ? Math.min(ext * 1.15, _camPos.y * 1.35) : 34;
      const span = Math.min(ext * 1.15, Math.max(28, zoomSpan * Math.max(0.75, Math.min(1.4, gfx.drawDistance || 1))));
      const look = Math.min(span * 0.45, Math.max(8, _camPos.y * 0.6));
      _shTarget.set(
        THREE.MathUtils.clamp(_camPos.x + _camDir.x * look, -ext, ext),
        0,
        THREE.MathUtils.clamp(_camPos.z + _camDir.z * look, -ext, ext)
      );
      const mapRes = sun.shadow.mapSize.x || 2048;
      const texel = (span * 2) / mapRes;
      _shPos.copy(_shTarget).add(env._sunOff);
      _shM4.lookAt(_shPos, _shTarget, sun.up);
      _shInv.copy(_shM4).invert();
      _shTarget.applyMatrix4(_shM4);
      _shTarget.x = Math.round(_shTarget.x / texel) * texel;
      _shTarget.y = Math.round(_shTarget.y / texel) * texel;
      _shTarget.applyMatrix4(_shInv);
      sun.target.position.copy(_shTarget);
      sun.position.copy(_shTarget).add(env._sunOff);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();
      const scCam = sun.shadow.camera;
      if (Math.abs(scCam.right - span) > 0.5) {
        scCam.left = -span; scCam.right = span; scCam.top = span; scCam.bottom = -span;
        scCam.updateProjectionMatrix();
      }
    }
    const on = gfx.ibl !== false && !env.fogLocked;
    if (!on) {
      if (scene.environment === ibl.rt?.texture) scene.environment = null;
      hemi.intensity = env._hemiBase ?? hemi.intensity;
      return;
    }
    const now = performance.now();
    const interval = (env.cycle ?? env.world?.dayCycle) ? 900 : 250;
    if ((ibl.dirty || !ibl.rt) && now - ibl.last > interval && !ibl.busy) {
      ibl.busy = true;
      try {
        let gen = ibl.gens.get(renderer);
        if (!gen) { gen = new THREE.PMREMGenerator(renderer); ibl.gens.set(renderer, gen); env._lastGen = gen; }
        const old = ibl.rt;
        ibl.rt = gen.fromScene(ibl.scene, 0, 0.1, 100, { size: 128 });
        old?.dispose();
        ibl.dirty = false; ibl.last = now;
      } catch (e) { console.warn('IBL:', e); }
      ibl.busy = false;
    }
    if (env._hemiBase != null) hemi.intensity = env._hemiBase * 0.45;
    if (ibl.rt) {
      scene.environment = ibl.rt.texture;
      scene.environmentIntensity = env.iblIntensity ?? 1;
    }
  };

  env.apply = apply;
  env.setTime = (h) => { env._ownTime = h; setTime(h); };
  env.applyWeather = () => { if (base && !env.fogLocked) setTime(env.time); };
  env.update = update;
  env.dispose = () => {
    ibl.rt?.dispose(); ibl.rt = null;
    env._lastGen?.dispose?.(); env._lastGen = null;
    if (scene.onBeforeRender && prevBefore !== undefined) scene.onBeforeRender = prevBefore;
  };
  apply(world);
  return env;
}

export function fmtHour(h) {
  h = ((h % 24) + 24) % 24;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}
