// «Exportar para Mixamo»: el modelo en un ZIP con OBJ + MTL + texturas PNG, en su pose de reposo.
// Mixamo acepta ese ZIP tal cual (sube el modelo, le pone huesos y lo anima); luego se descarga en FBX
// y se vuelve a meter en EGD (o se descarga con «🧍 Abrir Mixamo» y entra solo).
import * as THREE from 'three';
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';

const safe = (s) => String(s || 'modelo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'modelo';

async function imagePNG(img) {
  if (!img) return null;
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (!w || !h) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (img.data && !(img instanceof HTMLImageElement)) {   // textura de datos
    const id = g.createImageData(w, h), n = img.data.length / (w * h);
    for (let i = 0; i < w * h; i++) for (let k = 0; k < 4; k++) id.data[i * 4 + k] = k < 3 ? img.data[i * n + Math.min(k, n - 1)] : (n > 3 ? img.data[i * n + 3] : 255);
    g.putImageData(id, 0, 0);
  } else g.drawImage(img, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

export async function mixamoZip(root, name = 'modelo') {
  const base = safe(name);
  root.updateMatrixWorld(true);
  const files = {};
  const mats = new Map();   // material → nombre en el .mtl
  const texOf = new Map();  // imagen → archivo .png
  let obj = `# Exportado con Easy Game Developer para Mixamo\nmtllib ${base}.mtl\n`;
  let mtl = '# Easy Game Developer\n';
  let vOff = 1, tOff = 1, nOff = 1, meshN = 0;
  const v = new THREE.Vector3(), nrm = new THREE.Matrix3();
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o.visible && o.geometry?.attributes?.position) meshes.push(o); });
  for (const m of meshes) {
    const g = m.geometry, pos = g.attributes.position, uv = g.attributes.uv, nr = g.attributes.normal;
    const list = Array.isArray(m.material) ? m.material : [m.material];
    nrm.getNormalMatrix(m.matrixWorld);
    obj += `o ${safe(m.name || 'malla')}_${meshN++}\n`;
    const lines = [];
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); lines.push(`v ${v.x.toFixed(5)} ${v.y.toFixed(5)} ${v.z.toFixed(5)}`); }
    // Los GLB guardan la V de la textura al revés que OBJ/MTL (y que Mixamo): sin darle la vuelta,
    // el modelo sube con la textura del revés o deformada. Solo se corrige cuando hace falta.
    const flipV = list.some((mm) => mm?.map?.isTexture && mm.map.flipY === false);
    if (uv) for (let i = 0; i < uv.count; i++) lines.push(`vt ${uv.getX(i).toFixed(5)} ${(flipV ? 1 - uv.getY(i) : uv.getY(i)).toFixed(5)}`);
    if (nr) for (let i = 0; i < nr.count; i++) { v.fromBufferAttribute(nr, i).applyMatrix3(nrm).normalize(); lines.push(`vn ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}`); }
    obj += lines.join('\n') + '\n';
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : pos.count, materialIndex: 0 }];
    const idx = (k) => (g.index ? g.index.getX(k) : k);
    const ref = (i) => `${vOff + i}/${uv ? tOff + i : ''}/${nr ? nOff + i : ''}`.replace(/\/\/$/, '').replace(/\/$/, '');
    for (const gr of groups) {
      const mt = list[gr.materialIndex] || list[0];
      if (!mats.has(mt)) {
        const mn = `mat_${mats.size}`;
        mats.set(mt, mn);
        const c = mt?.color || new THREE.Color(1, 1, 1);
        mtl += `\nnewmtl ${mn}\nKd ${c.r.toFixed(4)} ${c.g.toFixed(4)} ${c.b.toFixed(4)}\nKa 0 0 0\nKs 0 0 0\nd ${mt?.transparent ? (mt.opacity ?? 1).toFixed(3) : '1'}\n`;
        const img = mt?.map?.image;
        if (img) {
          let tf = texOf.get(img);
          if (tf === undefined) {
            const png = await imagePNG(img).catch(() => null);
            tf = png ? `textura_${texOf.size}.png` : null;
            if (png) files[tf] = png;
            texOf.set(img, tf);
          }
          if (tf) mtl += `map_Kd ${tf}\n`;
        }
      }
      obj += `usemtl ${mats.get(mt)}\n`;
      const end = Math.min(gr.start + gr.count, g.index ? g.index.count : pos.count);
      const f = [];
      for (let k = gr.start; k + 2 < end; k += 3) f.push(`f ${ref(idx(k))} ${ref(idx(k + 1))} ${ref(idx(k + 2))}`);
      obj += f.join('\n') + '\n';
    }
    vOff += pos.count; if (uv) tOff += uv.count; if (nr) nOff += nr.count;
  }
  if (!meshN) throw new Error('El modelo no tiene mallas que exportar');
  files[base + '.obj'] = strToU8(obj);
  files[base + '.mtl'] = strToU8(mtl);
  return zipSync(files, { level: 6 });
}
