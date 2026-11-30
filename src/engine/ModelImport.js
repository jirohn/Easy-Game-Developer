// Al importar un modelo se pasa a GLB optimizado: es el formato que three.js lee más rápido y con menos memoria
// (FBX, OBJ y ZIP se convierten; los GLB se optimizan). De paso, los esqueletos humanos se renombran como los de
// Mixamo («thigh_l» → «mixamorigLeftUpLeg»…), así cualquier animación de Mixamo o de la biblioteca encaja.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { parseBuffer, mixamoName } from './ModelSystem.js';
import { glbExtensions } from './ModelCompression.js';

const TEX = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'specularMap'];

// las texturas de FBX/OBJ se cargan aparte: hay que esperar a que estén para poder guardarlas
async function texturesReady(root) {
  const waits = [];
  root.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const k of TEX) {
        const img = m?.[k]?.image;
        if (img instanceof HTMLImageElement && !(img.complete && img.naturalWidth)) {
          waits.push(Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 15000))]));
        }
      }
    }
  });
  // texturas de datos (TGA…) que aún se están leyendo: se espera a que tengan su imagen
  const pending = () => {
    let n = 0;
    root.traverse((o) => {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const k of TEX) { const t = m?.[k]; if (t && !t.image) n++; }
    });
    return n;
  };
  waits.push((async () => { for (let i = 0; i < 160 && pending(); i++) await new Promise((r) => setTimeout(r, 50)); })());
  await Promise.all(waits);
  // texturas que el exportador no sabe guardar: las de datos (TGA, DDS…) pasan a imagen; las que no cargaron, fuera
  root.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const k of TEX) {
        const t = m?.[k], img = t?.image;
        if (!t) continue;
        if (img instanceof HTMLImageElement) { if (!img.naturalWidth) m[k] = null; continue; }
        if (img instanceof HTMLCanvasElement || (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) || (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas)) continue;
        if (img?.data && img.width && img.height && !t.isCompressedTexture) {
          try {
            const w = img.width, h = img.height, src = img.data, n = src.length / (w * h);
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const g = c.getContext('2d'), id = g.createImageData(w, h);
            for (let i = 0; i < w * h; i++) {
              // las texturas de datos de three van de abajo arriba: se dan la vuelta para la imagen
              const row = t.flipY ? i : (h - 1 - Math.floor(i / w)) * w + (i % w);
              id.data[row * 4] = src[i * n]; id.data[row * 4 + 1] = src[i * n + (n > 1 ? 1 : 0)]; id.data[row * 4 + 2] = src[i * n + (n > 2 ? 2 : 0)];
              id.data[row * 4 + 3] = n > 3 ? src[i * n + 3] : 255;
            }
            g.putImageData(id, 0, 0);
            const nt = new THREE.CanvasTexture(c);
            nt.colorSpace = t.colorSpace; nt.wrapS = t.wrapS; nt.wrapT = t.wrapT; nt.repeat.copy(t.repeat); nt.offset.copy(t.offset);
            m[k] = nt;
          } catch { m[k] = null; }
          continue;
        }
        m[k] = null;
      }
    }
  });
}

// Los FBX/OBJ traen materiales «clásicos» (Phong/Lambert): se pasan a PBR equivalente (el de glTF) conservando
// color, texturas, relieve, emisión y brillo; si no, el GLB los dejaría mates.
function toPBR(root) {
  const done = new Map();
  const conv = (m) => {
    if (!m || !(m.isMeshPhongMaterial || m.isMeshLambertMaterial)) return m;
    if (done.has(m)) return done.get(m);
    const sh = m.isMeshPhongMaterial ? (m.shininess ?? 30) : 0;
    const n = new THREE.MeshStandardMaterial({
      name: m.name, color: m.color, map: m.map, normalMap: m.normalMap, normalScale: m.normalScale,
      emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity,
      aoMap: m.aoMap, alphaMap: m.alphaMap, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
      side: m.side, vertexColors: m.vertexColors, flatShading: m.flatShading,
      roughness: Math.min(0.95, Math.max(0.2, 1 - Math.sqrt(sh) / 12)), metalness: 0,
    });
    n.userData = { ...m.userData };
    done.set(m, n);
    return n;
  };
  root.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material); });
}

// FBX / OBJ / ZIP → GLB (con animaciones)
export async function toGLB(buffer, ext) {
  const res = await parseBuffer(buffer, ext);
  await texturesReady(res.scene);
  toPBR(res.scene);
  const out = await new GLTFExporter().parseAsync(res.scene, { binary: true, animations: res.clips || [], onlyVisible: false });
  return { buffer: out, clips: (res.clips || []).length };
}

// Devuelve { buffer, ext: 'glb', before, after, converted, renamed } o null si no se puede (se usa el original)
export async function importAsGLB(buffer, ext, { onStep = null, maxTex = 4096 } = {}) {
  const step = async (t, p) => { try { await onStep?.(t, p); } catch { /* nada */ } };
  const before = buffer.byteLength;
  let glb = buffer, converted = false;
  if (ext !== 'glb') {
    if (!['fbx', 'obj', 'zip'].includes(ext)) return null;   // .gltf con archivos aparte: se deja tal cual
    await step('Convirtiendo a GLB (el formato más rápido para el motor)…', 0.2);
    glb = (await toGLB(buffer, ext)).buffer;
    converted = true;
  }
  if (glbExtensions(glb).includes('KHR_draco_mesh_compression')) return converted ? { buffer: glb, ext: 'glb', before, after: glb.byteLength, converted, renamed: 0 } : null;
  await step('Optimizando texturas y geometría…', 0.4);
  const { optimizeGLB } = await import('./ModelOptimizer.js');
  const r = await optimizeGLB(glb, { maxTex, rename: mixamoName, onStep: (t, p) => step(t, 0.4 + p * 0.4) });
  return { buffer: r.buffer, ext: 'glb', before, after: r.after, converted, renamed: r.renamed };
}
