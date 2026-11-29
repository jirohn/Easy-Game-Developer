// Modos de vista del editor de mapas y de la escena:
//   final  → como en el juego (sombras, posprocesado, calidad elegida)
//   tex    → con texturas, sin sombras ni posprocesado (rápido)
//   flat   → plano: solo colores, sin texturas (muy rápido)
//   wire   → alambre (wireframe): se ven los triángulos
import * as THREE from 'three';

export const RENDER_MODES = { final: '✨ Final', tex: '🖼 Texturas', flat: '⬜ Plano', wire: '🕸 Alambre' };
const KEY = 'egd.editorRender';
export const getEditorRender = () => { try { return localStorage.getItem(KEY) || 'final'; } catch { return 'final'; } };
export const setEditorRender = (m) => { try { localStorage.setItem(KEY, m); } catch {} };

const custom = (m) => m.isShaderMaterial || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;

const FLAT = new WeakMap();
function flatOf(m) {
  if (FLAT.has(m)) return FLAT.get(m);
  const f = new THREE.MeshLambertMaterial({
    color: m.color ? m.color.clone() : new THREE.Color('#cccccc'), vertexColors: !!m.vertexColors,
    transparent: m.transparent, opacity: m.opacity, side: m.side, alphaTest: m.map && m.alphaTest ? m.alphaTest : 0,
    depthWrite: m.depthWrite, flatShading: true,
  });
  if (m.emissive && m.emissiveIntensity > 0.3) f.emissive = m.emissive.clone();
  f.userData.isFlat = true;
  FLAT.set(m, f);
  return f;
}

// aplica el modo a todo lo que hay en la escena (se llama cada poco: cubre lo que se añade nuevo)
export function applyRenderMode(scene, mode) {
  scene.traverse((o) => {
    if (!o.isMesh && !o.isLine && !o.isPoints) return;
    const ud = o.userData;
    if (ud.noRenderMode) return;
    // volver a los materiales originales
    if (ud.origMat && mode !== 'flat') { o.material = ud.origMat; ud.origMat = null; }
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m || m.isLineBasicMaterial || m.isPointsMaterial || m.isSpriteMaterial) continue;
      const wire = mode === 'wire';
      if (wire && m.userData._wire === undefined) { m.userData._wire = !!m.wireframe; m.wireframe = true; }
      else if (!wire && m.userData._wire !== undefined) { m.wireframe = m.userData._wire; delete m.userData._wire; }
    }
    if (mode === 'flat' && o.isMesh && !ud.origMat) {
      if (mats.some((m) => m && custom(m))) return;
      ud.origMat = o.material;
      o.material = Array.isArray(o.material) ? o.material.map(flatOf) : flatOf(o.material);
    }
  });
}

// botones de modo (arriba a la derecha del visor)
export function renderModeBar(container, onChange) {
  const bar = document.createElement('div');
  bar.className = 'render-modes';
  const draw = () => {
    bar.innerHTML = '';
    const cur = getEditorRender();
    for (const [k, l] of Object.entries(RENDER_MODES)) {
      const b = document.createElement('button');
      b.textContent = l; b.title = { final: 'Como en el juego: sombras, posprocesado y calidad gráfica', tex: 'Con texturas, sin sombras ni efectos (más rápido)', flat: 'Plano: solo colores, sin texturas (lo más rápido)', wire: 'Alambre: se ven los triángulos de todo' }[k];
      if (k === cur) b.className = 'on';
      b.onclick = () => { setEditorRender(k); draw(); onChange(k); };
      bar.append(b);
    }
  };
  draw();
  bar.redraw = draw;
  container.append(bar);
  return bar;
}
