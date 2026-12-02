// «Optimizar modelo»: hace el archivo GLB más pequeño sin cambiar cómo se ve de cerca.
// - Texturas: las más grandes que `maxTex` se reducen y todas pasan a WebP (mucho más ligero que PNG).
// - Geometría: compresión meshopt sin pérdida (EXT_meshopt_compression) y vértices reordenados para la tarjeta gráfica.
// - Animaciones: se quitan las claves repetidas (mismo movimiento con menos datos).
// - Limpieza: materiales, texturas y datos repetidos o sin usar.
// Funciona en el navegador (editor, versión web y Android): glTF-Transform + meshoptimizer, empaquetados en vendor/.
import {
  WebIO, ALL_EXTENSIONS, EXTTextureWebP, EXTMeshoptCompression,
  dedup, prune, reorder, resample, listTextureSlots, MeshoptEncoder, MeshoptDecoder,
} from './vendor/gltf-transform.bundle.js';
import { glbExtensions } from './ModelCompression.js';

export const OPT_TEX_SIZES = { 1024: '1024 px', 2048: '2048 px (recomendado)', 4096: '4096 px', 0: 'No reducir' };

async function encodeWebP(bytes, mime, maxTex, quality) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const w = bmp.width, h = bmp.height;
  const k = maxTex && Math.max(w, h) > maxTex ? maxTex / Math.max(w, h) : 1;
  const nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
  let blob;
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(nw, nh), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, nw, nh);
    blob = await c.convertToBlob({ type: 'image/webp', quality });
  } else {
    const c = document.createElement('canvas'); c.width = nw; c.height = nh;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, nw, nh);
    blob = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
  }
  bmp.close?.();
  if (!blob || blob.type !== 'image/webp') return null;   // este navegador no sabe crear WebP
  return { data: new Uint8Array(await blob.arrayBuffer()), resized: k < 1, from: [w, h], to: [nw, nh] };
}

// Devuelve { buffer, before, after, textures, resized, notes[] } (o lanza un error con un mensaje claro)
export async function optimizeGLB(buffer, { maxTex = 2048, onStep = null, rename = null } = {}) {
  const step = async (t, p) => { try { await onStep?.(t, p); } catch { /* nada */ } };
  const before = buffer.byteLength;
  const used = glbExtensions(buffer);
  if (used.includes('KHR_draco_mesh_compression')) throw new Error('Este modelo ya viene comprimido con Draco: no hace falta optimizarlo.');
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const io = new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  await step('Leyendo el modelo…', 0.1);
  const doc = await io.readBinary(new Uint8Array(buffer));
  const notes = [];

  // huesos con nombres de Mixamo (los esqueletos humanos): así cualquier animación encaja directamente
  let renamed = 0;
  if (rename) {
    const used = new Set();
    for (const skin of doc.getRoot().listSkins()) {
      const joints = skin.listJoints();
      const plan = joints.map((j) => rename(j.getName()));
      if (plan.filter(Boolean).length < 8) continue;                 // no parece un humano: se deja como está
      joints.forEach((j, k) => {
        const n = plan[k];
        if (!n || used.has(n)) return;
        used.add(n);
        if (j.getName() !== 'mixamorig' + n) { j.setName('mixamorig' + n); renamed++; }
      });
    }
  }

  await step('Quitando datos repetidos y sin usar…', 0.2);
  await doc.transform(dedup(), prune(), resample());

  // texturas → WebP (y más pequeñas si pasan de maxTex)
  const texs = doc.getRoot().listTextures();
  let converted = 0, resized = 0, i = 0;
  for (const t of texs) {
    i++;
    await step(`Comprimiendo texturas (${i}/${texs.length})…`, 0.25 + (0.55 * i) / Math.max(1, texs.length));
    const mime = t.getMimeType();
    if (mime !== 'image/png' && mime !== 'image/jpeg') continue;
    const img = t.getImage();
    if (!img) continue;
    const slots = listTextureSlots(t);
    const isNormal = slots.some((s) => /normal/i.test(s));
    let r = null;
    try { r = await encodeWebP(img, mime, maxTex, isNormal ? 0.95 : 0.88); } catch (e) { console.warn('Textura:', e); }
    if (!r) continue;
    // si no se reduce y el WebP no ahorra al menos un 10 %, se deja como estaba
    if (!r.resized && r.data.byteLength > img.byteLength * 0.9) continue;
    t.setImage(r.data).setMimeType('image/webp');
    const uri = t.getURI();
    if (uri) t.setURI(uri.replace(/\.(png|jpe?g)$/i, '.webp'));
    converted++;
    if (r.resized) resized++;
  }
  if (converted) doc.createExtension(EXTTextureWebP).setRequired(true);

  await step('Comprimiendo la geometría…', 0.85);
  await doc.transform(reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

  await step('Guardando…', 0.95);
  const out = await io.writeBinary(doc);
  const after = out.byteLength;
  if (after >= before * 0.97) notes.push('El modelo ya estaba bastante optimizado.');
  return { buffer: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength), before, after, textures: converted, resized, renamed, notes };
}
