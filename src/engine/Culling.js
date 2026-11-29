// Distancias de visión: objetos, detalles (césped, flora, decorado pequeño) y vida marina.
// Lo que queda más lejos no se dibuja; el césped y la vida marina se encogen suavemente en el borde (sin saltos).
import * as THREE from 'three';
import { getGraphics } from './Graphics.js';

export const DETAIL_UNIFORMS = {
  grassDist: { value: 60 },
  marineDist: { value: 45 },
};

// trozo de shader: factor 0..1 según la distancia a la cámara (o = punto del mundo, D = distancia)
export const FADE_GLSL = `float egdFade(vec3 o, float D) { return 1.0 - smoothstep(D * 0.78, D, distance(o.xz, cameraPosition.xz)); }`;

const V = THREE.Vector3;
const _box = new THREE.Box3(), _sph = new THREE.Sphere(), _p = new V(), _cam = new V();
const cache = new WeakMap();

// Actualiza las distancias (cada fotograma). objects = también objetos y decorado (en el juego)
export function cullScene(scene, camera, { objects = true } = {}) {
  const g = getGraphics();
  DETAIL_UNIFORMS.grassDist.value = g.detailDistance ?? 60;
  DETAIL_UNIFORMS.marineDist.value = g.marineDistance ?? 45;
  let st = cache.get(scene);
  if (!st) cache.set(scene, (st = { list: [], t: 0 }));
  const now = performance.now();
  // la lista se rehace cada medio segundo (aparecen y desaparecen cosas)
  if (now - st.t > 500) {
    st.t = now;
    st.list.length = 0;
    scene.traverse((o) => { if (o.userData.cullKind) st.list.push(o); });
  }
  const cam = camera.getWorldPosition(_cam);
  const lim = { object: g.objectDistance ?? 200, prop: (g.detailDistance ?? 60) * 1.6, grass: (g.detailDistance ?? 60) };
  for (const o of st.list) {
    const ud = o.userData;
    let kind = ud.cullKind;
    if (kind === 'prop' || kind === 'object') {
      if (!objects) { if (ud.cullHidden) { o.visible = true; ud.cullHidden = false; } continue; }
      if (ud.cullR === undefined) {
        _box.setFromObject(o); _box.getBoundingSphere(_sph);
        ud.cullR = isFinite(_sph.radius) ? _sph.radius : 1;
        // el decorado grande (árboles, rocas grandes) se ve a la distancia de los objetos
        ud.cullK = kind === 'prop' && ud.cullR < 1.6 ? 'prop' : 'object';
      }
      kind = ud.cullK;
    }
    const c = ud.cullC || o.getWorldPosition(_box.min);
    const far = Math.hypot(c.x - cam.x, c.z - cam.z) - (ud.cullR || 0) > lim[kind];
    if (far) { if (o.visible) { o.visible = false; ud.cullHidden = true; } }
    else if (ud.cullHidden) { o.visible = true; ud.cullHidden = false; }
  }
}
