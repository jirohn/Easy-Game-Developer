// Efecto "mojado": lo que entra en el agua se oscurece y brilla hasta la altura a la que se mojó,
// gotea al salir y se seca poco a poco.
import * as THREE from 'three';

// Ajustes del modo mojado (se configuran en 📦 Modelos → Materiales y texturas → 💧 Modo mojado):
//  darken: cuánto se oscurece · gloss: rugosidad mojado (0 = espejo) · reflect: reflejo del cielo
//  tint: color del mojado · dry: segundos en secarse · drip: cantidad de gotas · off: este material no se moja
export const WET_DEFAULTS = { enabled: true, darken: 0.3, gloss: 0.07, reflect: 1, tint: '#ffffff', dry: 12, drip: 1, dropSize: 1, streak: 1, drops: 1, runoff: 1 };
// reloj común de las gotas que resbalan (lo avanza el juego y el editor)
export const WET_TIME = { value: 0 };

// Tamaño de una gota refractiva. La lluvia usa exactamente el mismo generador que
// el goteo de los modelos, así que cae con la misma forma y refracción.
export function wetDropSize(scale = 1) { return (0.012 + Math.random() * 0.016) * scale; }

// Gotas sobre la superficie como mapa de normales procedural (sin textura pintada):
// devuelven vec3(nx, ny, máscara) para deformar la luz/reflejo en perlas y regueros reales.
const DROPS_GLSL = `
float wH1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float wH2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 wetDrops(vec3 wp, vec3 wn, float run) {
  vec3 q = wp - uWetOrigin;
  float c = cos(uWetYaw), s = sin(uWetYaw);
  q = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z);
  vec3 n = vec3(c * wn.x - s * wn.z, wn.y, s * wn.x + c * wn.z);
  float hx = abs(n.x) > abs(n.z) ? q.z : q.x;
  vec2 uv = vec2(hx, q.y);
  // perlas quietas (mapa de normales esférico)
  vec2 g = uv * 34.0;
  vec2 id = floor(g), f = fract(g) - 0.5;
  vec2 cp = (vec2(wH2(id + 3.1), wH2(id + 7.7)) - 0.5) * 0.5;
  float rad = 0.1 + 0.2 * wH2(id + 1.9);
  float has = step(0.66, wH2(id));
  vec2 d0 = (f - cp) * vec2(1.0, 0.85);
  float r0 = length(d0);
  float bead = (1.0 - smoothstep(rad * 0.55, rad, r0)) * has;
  vec2 bN = (r0 > 1e-4 ? (d0 / max(rad, 1e-4)) : vec2(0.0)) * bead;
  // regueros que bajan (normal cilíndrica + cabeza de gota)
  float cx = uv.x * 7.0, col = floor(cx), fx = fract(cx) - 0.5;
  float h = wH1(col);
  float yy = uv.y * 1.3 + uWetTime * (0.22 + h * 0.45) + h * 9.0;
  float seg = floor(yy), cy = fract(yy);
  float on = step(0.45, wH1(col * 3.7 + seg * 1.3)) * run * smoothstep(0.9, 0.6, abs(n.y));
  float wob = sin(uv.y * 25.0 + h * 6.0) * 0.06;
  float dx = (fx - wob - (h - 0.5) * 0.4) / 0.09;
  vec2 hd = vec2(dx, (cy - 0.15) / 0.045);
  float head = (1.0 - smoothstep(0.55, 1.0, length(hd))) * on;
  float trail = (1.0 - smoothstep(0.3, 1.0, abs(dx) * 1.8)) * smoothstep(0.15, 0.22, cy) * (1.0 - smoothstep(0.22, 0.8, cy)) * 0.45 * on;
  vec2 rN = hd * head + vec2(dx, 0.0) * trail;
  float mask = clamp(max(bead, max(head, trail)), 0.0, 1.0);
  return vec3(clamp(bN + rN, vec2(-1.0), vec2(1.0)), mask);
}
`;

// Nieve acumulada sobre un modelo: huellas hundidas como mapa de normales
// procedural. No hay textura: la depresión y el labio se calculan en el shader.
const SNOW_DENTS_GLSL = `
vec3 snowDents(vec3 wp, vec3 wn) {
  vec3 q = wp - uSnowOrigin;
  float c = cos(uSnowYaw), s = sin(uSnowYaw);
  q = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z);
  vec3 n = vec3(c * wn.x - s * wn.z, wn.y, s * wn.x + c * wn.z);
  float hx = abs(n.x) > abs(n.z) ? q.z : q.x;
  vec2 uv = vec2(hx, q.y);
  vec2 g = uv * 9.0;
  vec2 id = floor(g), f = fract(g) - 0.5;
  vec2 cp = (vec2(wH2(id + 2.7), wH2(id + 8.3)) - 0.5) * 0.45;
  float r = length((f - cp) * vec2(1.0, 0.82));
  float rad = 0.16 + 0.2 * wH2(id + 4.1);
  float has = step(0.48, wH2(id + 6.9));
  float bowl = (1.0 - smoothstep(rad * 0.35, rad, r)) * has;
  float rim = exp(-pow((r - rad) * 7.0, 2.0)) * has;
  vec2 nxy = (r > 1e-4 ? (f - cp) / r : vec2(0.0)) * (bowl * 1.5 - rim * 1.0);
  return vec3(clamp(nxy, vec2(-1.0), vec2(1.0)), clamp(bowl, 0.0, 1.0));
}
`;

// clona un material sin perder sus retoques de shader (zonas dinámicas, etc.)
function cloneKeep(m) {
  const c = m.clone();
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) { c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; }
  return c;
}

function patch(m, u) {
  if (!m || m.isShaderMaterial || m.isPointsMaterial || m.isLineBasicMaterial || m.isSpriteMaterial) return m;
  const cfg = { ...WET_DEFAULTS, ...(m.userData?.wetCfg || {}) };
  if (cfg.off || cfg.enabled === false) return m;   // no se moja
  const k = cfg.k ?? 1;                              // fuerza de este material
  const mu = { uWetDark: { value: Math.min(1, cfg.darken * k) }, uWetGloss: { value: cfg.gloss }, uWetRefl: { value: cfg.reflect * k }, uWetTint: { value: new THREE.Color(cfg.tint) }, uWetK: { value: k }, uWetDrops: { value: (cfg.drops ?? 1) * Math.min(1.5, k) }, uWetRun: { value: cfg.runoff ?? 1 } };
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    sh.uniforms.uWet = u.uWet; sh.uniforms.uWetY = u.uWetY; sh.uniforms.uWetSky = WET_SKY;
    Object.assign(sh.uniforms, mu);
    sh.uniforms.uWetTime = WET_TIME; sh.uniforms.uWetFresh = u.uWetFresh; sh.uniforms.uWetOrigin = u.uWetOrigin; sh.uniforms.uWetYaw = u.uWetYaw;
    sh.uniforms.uWetBottom = u.uWetBottom; sh.uniforms.uWetRain = u.uWetRain;
    sh.uniforms.uSnow = u.uSnow; sh.uniforms.uSnowY = u.uSnowY; sh.uniforms.uSnowBottom = u.uSnowBottom;
    sh.uniforms.uSnowDent = u.uSnowDent; sh.uniforms.uSnowOrigin = u.uSnowOrigin; sh.uniforms.uSnowYaw = u.uSnowYaw;
    sh.vertexShader = 'varying float vWetY; varying vec3 vWetW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 wwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wwp = instanceMatrix * wwp;
        #endif
        vWetW = (modelMatrix * wwp).xyz;
        vWetY = vWetW.y;
      }`);
    sh.fragmentShader = 'uniform float uWet; uniform float uWetY; uniform float uWetBottom; uniform float uWetRain; uniform vec3 uWetSky; uniform float uWetDark; uniform float uWetGloss; uniform float uWetRefl; uniform vec3 uWetTint; uniform float uWetK; uniform float uWetTime; uniform float uWetFresh; uniform vec3 uWetOrigin; uniform float uWetYaw; uniform float uWetDrops; uniform float uWetRun; uniform float uSnow; uniform float uSnowY; uniform float uSnowBottom; uniform float uSnowDent; uniform vec3 uSnowOrigin; uniform float uSnowYaw; varying float vWetY; varying vec3 vWetW;\n' + DROPS_GLSL + SNOW_DENTS_GLSL + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      // El agua sube desde abajo; la lluvia baja desde arriba (uWetRain = 1).
      float wetK = uWet * (1.0 - smoothstep(uWetY - 0.025, uWetY + 0.025, vWetY))
        * mix(1.0, smoothstep(uWetBottom - 0.03, uWetBottom + 0.03, vWetY), uWetRain);
      // mojado: más oscuro (el agua empapa) y con el tinte elegido
      diffuseColor.rgb *= mix(vec3(1.0), uWetTint * (1.0 - uWetDark), wetK);
      // La nieve se posa donde tocó el copo y baja al derretirse, como el agua.
      // Solo las caras que miran hacia arriba (tejados, capós, hombros) reciben
      // manto: las paredes verticales se quedan limpias.
      vec3 wN = normalize(cross(dFdx(vWetW), dFdy(vWetW)));
      float snowUp = smoothstep(0.18, 0.62, abs(wN.y));
      float snowK = uSnow * (1.0 - smoothstep(uSnowY - 0.025, uSnowY + 0.025, vWetY))
        * smoothstep(uSnowBottom - 0.03, uSnowBottom + 0.03, vWetY) * snowUp;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.97, 1.0), snowK * 0.82);`);
    // reflejo de agua: brillo del cielo en los bordes (fresnel) + destellos, que se apaga al secarse
    if (sh.fragmentShader.includes('#include <opaque_fragment>') && sh.fragmentShader.includes('vViewPosition')) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      {
        vec3 wv = normalize(vViewPosition);
        float wf = pow(1.0 - clamp(abs(dot(wv, normal)), 0.0, 1.0), 2.5);
        vec3 wr = reflect(-wv, normal);
        float spark = pow(max(wr.y, 0.0), 24.0);
        outgoingLight += (uWetSky * (0.025 + wf * 0.4) + vec3(spark * 0.55)) * wetK * uWetRefl;
        // gotas reales sobre la superficie mediante normal map procedural (deforman reflejo y especular sin textura pintada)
        if (uWetDrops > 0.0 && wetK > 0.01) {
          vec3 wn = normalize(cross(dFdx(vWetW), dFdy(vWetW)));
          vec3 dd = wetDrops(vWetW, wn, uWetFresh * uWetRun);
          float dm = dd.z * wetK * min(1.0, uWetDrops);
          if (dm > 0.01) {
            vec3 dN = normalize(normal + vec3(dd.x, -dd.y, 0.0) * (1.25 * dm));
            vec3 dr = reflect(-wv, dN);
            float dFres = pow(1.0 - clamp(abs(dot(wv, dN)), 0.0, 1.0), 2.4);
            float dSpec = pow(max(dot(dN, normalize(vec3(-0.3, 0.65, 0.7))), 0.0), 22.0);
            float caustic = clamp(-dd.y * 0.6 + 0.15, -0.25, 0.35);
            outgoingLight *= 1.0 + caustic * dm * 0.55 - dFres * dm * 0.25;
            outgoingLight += (uWetSky * dFres * 0.45 + vec3(dSpec * 0.85)) * dm * min(1.5, uWetDrops);
          }
        }
        // Nieve pisada: el normal map procedural hunde la marca y levanta su borde.
        if (uSnowDent > 0.0 && snowK > 0.01) {
          vec3 wn = normalize(cross(dFdx(vWetW), dFdy(vWetW)));
          vec3 dd = snowDents(vWetW, wn);
          float dm = dd.z * snowK * uSnowDent;
          if (dm > 0.01) {
            vec3 sN = normalize(normal + vec3(dd.x, -dd.y, 0.0) * (1.35 * dm));
            float sSpec = pow(max(dot(sN, normalize(vec3(-0.3, 0.65, 0.7))), 0.0), 20.0);
            outgoingLight *= 1.0 - dm * 0.16;
            outgoingLight += (uWetSky * 0.1 + vec3(sSpec * 0.3)) * dm;
            normal = sN;
          }
        }
      }
      #include <opaque_fragment>`);
    }
    if (sh.fragmentShader.includes('#include <roughnessmap_fragment>')) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, uWetGloss, wetK * min(1.0, uWetK));`);
    }
  };
  m.customProgramCacheKey = () => prevKey() + '|wet3';
  m.needsUpdate = true;
  return m;
}

export const WET_SKY = { value: new THREE.Color('#bcd8ee') };

// Prepara un objeto para poder mojarse (copia sus materiales una sola vez)
export function wettable(obj) {
  if (obj.userData.wet) return obj.userData.wet;
  const u = { uWet: { value: 0 }, uWetY: { value: -1e9 }, uWetBottom: { value: -1e9 }, uWetRain: { value: 0 }, uWetFresh: { value: 0 }, uWetOrigin: { value: new THREE.Vector3() }, uWetYaw: { value: 0 }, uSnow: { value: 0 }, uSnowY: { value: -1e9 }, uSnowBottom: { value: -1e9 }, uSnowDent: { value: 0 }, uSnowOrigin: { value: new THREE.Vector3() }, uSnowYaw: { value: 0 } };
  let cfg = null;
  obj.traverse((o) => {
    if (!(o.isMesh || o.isSkinnedMesh) || o.userData.noWet) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m?.userData?.wetCfg && !cfg) cfg = m.userData.wetCfg;
    if (cfg && cfg.enabled === false) return;
    if (Array.isArray(o.material)) o.material = o.material.map((m) => patch(cloneKeep(m), u));
    else if (o.material) o.material = patch(cloneKeep(o.material), u);
  });
  const c = { ...WET_DEFAULTS, ...(cfg || {}) };
  obj.userData.wet = { u, k: 0, h: -1e9, drip: 0, out: 99, dry: c.dry, dripK: c.enabled === false ? 0 : c.drip, dropSize: c.dropSize ?? 1, streak: c.streak ?? 1, off: c.enabled === false, snow: { k: 0, top: -1e9, bottom: -1e9, melt: 0 } };
  return obj.userData.wet;
}

// Llamar cada fotograma por cada cosa mojada.
// inWater: está tocando el agua · wetTop: altura (mundo) hasta donde está mojado ahora mismo
// mode='water': el agua sube desde la zona sumergida · mode='rain': moja desde arriba y baja.
export function updateWet(obj, dt, inWater, wetTop, dry = 12, mode = 'water', rate = 1) {
  const w = wettable(obj);
  if (w.dry) dry = w.dry;
  const base = obj.position.y;
  const rain = mode === 'rain';
  if (w.off) { w.k = 0; w.out = 99; return w; }
  if (inWater) {
    // la marca de agua sube hasta lo más alto que se ha mojado (en coordenadas del objeto)
    const h = wetTop - base;
    w.rain = rain;
    if (rain && (!Number.isFinite(w.bottom) || !w.rainSeen || h > w.h)) {
      w.rainSeen = true; w.bottom = h;   // empieza por la coronilla y va bajando
    }
    w.h = w.k > 0.05 ? Math.max(w.h, h) : h;
    if (rain) w.bottom = Math.max(-1e4, w.bottom - dt * 0.22 * Math.max(0.2, rate));
    w.k = 1; w.out = 0;
    w.u.uWetRain.value = rain ? 1 : 0;
  } else {
    w.out += dt;
    w.k = Math.max(0, w.k - dt / dry);
    if (w.k <= 0) { w.h = -1e9; w.bottom = -1e9; w.rainSeen = false; }
    // al secarse conserva la dirección: la lluvia sigue bajando mientras se apaga
  }
  w.u.uWet.value = w.k;
  w.u.uWetY.value = base + (rain ? Math.max(w.h, w.bottom || w.h) : w.h);
  w.u.uWetBottom.value = base + (Number.isFinite(w.bottom) ? w.bottom : -1e9);
  // las gotas van pegadas al objeto; los regueros bajan sobre todo al salir del agua
  w.u.uWetOrigin.value.copy(obj.position);
  w.u.uWetYaw.value = obj.rotation.y;
  w.u.uWetFresh.value = inWater ? 1 : Math.exp(-w.out / 5);
  return w;
}

// Nieve sobre un modelo: se acumula donde toca, se hunde al derretirse y baja
// dejando el mojado (lo gestiona updateWet con mode='rain' desde el juego).
// top: altura (mundo) del copo que tocó; rate: intensidad de la nevada.
export function clearSnow(obj) {
  if (!obj?.userData?.wet) return;
  const s = obj.userData.wet.snow;
  s.k = 0; s.top = -1e9; s.bottom = -1e9; s.melt = 0;
  const u = obj.userData.wet.u;
  u.uSnow.value = 0; u.uSnowY.value = -1e9; u.uSnowBottom.value = -1e9; u.uSnowDent.value = 0;
}

export function updateSnow(obj, dt, inSnow, top, rate = 1) {
  const w = wettable(obj);
  const s = w.snow;
  const base = obj.position.y;
  if (w.off) { s.k = 0; s.top = -1e9; return s; }
  const meltBefore = s.melt;
  if (inSnow) {
    s.k = Math.min(1, s.k + dt * 0.35 * Math.max(0.1, rate));
    s.melt = Math.max(0, s.melt - dt * 0.3 * rate);
    s.top = (top - base) - Math.min(0.5, s.melt);
    s.bottom = Number.isFinite(s.bottom) ? s.bottom : s.top;
  } else {
    // Solo se derrite cuando ha dejado de nevar. El hundimiento es continuo:
    // s.melt baja la nieve y la marca de agua sigue ese descenso.
    s.melt = Math.min(0.5, s.melt + dt * 0.045);
    s.k = Math.max(0, s.k - dt / (w.dry || 12));
    if (s.k <= 0.001) { s.top = -1e9; s.bottom = -1e9; s.melt = 0; }
    else s.top -= dt * 0.012;
  }
  w.u.uSnow.value = s.k;
  w.u.uSnowY.value = base + s.top;
  w.u.uSnowBottom.value = base + (Number.isFinite(s.bottom) ? s.bottom : -1e9);
  w.u.uSnowDent.value = Math.min(1, s.k * 1.5);
  w.u.uSnowOrigin.value.copy(obj.position);
  w.u.uSnowYaw.value = obj.rotation.y;
  // Cuanta más nieve se derrite (más área cubierta), más baja baja la marca
  // desde la nieve hacia abajo: es el mismo mojado descendente de la lluvia.
  const melted = s.melt - meltBefore;
  if (!inSnow && melted > 0 && s.k > 0.01) {
    updateWet(obj, dt, true, base + s.top, w.dry || 12, 'rain', 0.2 + s.k * 2.4 + melted * 30);
  }
  return s;
}

// Gotas que caen de algo mojado: salen de los puntos más bajos de su forma de verdad
// (dedos, barbilla, bajo de la ropa…), por debajo de la marca de agua, y caen al suelo.
const _v = new THREE.Vector3();
function meshesOf(obj) {
  if (obj.userData.wetMeshes) return obj.userData.wetMeshes;
  const list = [];
  obj.traverse((o) => { if ((o.isMesh || o.isSkinnedMesh) && (o.visible || o.userData.egdBatched) && !o.userData.noWet && o.geometry?.attributes?.position && !o.isInstancedMesh) list.push(o); });
  Object.defineProperty(obj.userData, 'wetMeshes', { value: list, configurable: true, enumerable: false });
  return list;
}
function surfacePoint(obj, maxY) {
  const list = meshesOf(obj);
  if (!list.length) return null;
  let best = null;
  for (let t = 0; t < 6; t++) {
    const m = list[(Math.random() * list.length) | 0];
    const n = m.geometry.attributes.position.count;
    m.getVertexPosition((Math.random() * n) | 0, _v);
    _v.applyMatrix4(m.matrixWorld);
    if (_v.y > maxY) continue;
    if (!best || _v.y < best.y) best = _v.clone();
  }
  return best;
}

export function drip(obj, dt, splashes, box) {
  const w = obj.userData.wet;
  if (!w || !splashes || w.out > 8 || w.off) return;
  // muchas gotas al salir y cada vez menos, hasta que deja de gotear (unos segundos)
  const size = Math.max(0.3, Math.min(3, (box.max.x - box.min.x) + (box.max.z - box.min.z)));
  w.drip += dt * 26 * size * Math.exp(-w.out / 1.8) * (w.dripK ?? 1);
  // con lluvia el borde mojado baja desde la coronilla; con agua sube desde abajo
  const top = Math.min(box.max.y, obj.position.y + (w.rain && Number.isFinite(w.bottom) ? w.bottom : w.h));
  let n = 0;
  while (w.drip > 1 && n++ < 12) {
    w.drip -= 1;
    const p = surfacePoint(obj, top);
    if (!p) continue;
    splashes.drop(p.x, p.y - 0.01, p.z, (Math.random() - 0.5) * 0.06, -0.1, (Math.random() - 0.5) * 0.06, wetDropSize(w.dropSize ?? 1), 3, w.streak ?? 1);
  }
  w.drip = Math.min(w.drip, 3);
}
