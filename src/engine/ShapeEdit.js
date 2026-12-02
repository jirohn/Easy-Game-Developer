// Edición sencilla de mallas para las shapes de Parts: hornear una primitiva a
// vértices/caras, elegir una cara planar y extrudirla. Todo se guarda como datos
//(JSON) dentro de la shape, así que funciona igual en el editor y en el juego.
import * as THREE from 'three';

const Q = 1e4;   // precisión al soldar vértices (0.1 mm)
const vkey = (v) => `${Math.round(v[0] * Q)},${Math.round(v[1] * Q)},${Math.round(v[2] * Q)}`;
const ekey = (a, b) => (a < b ? a * 1048576 + b : b * 1048576 + a);

function faceNormal(mesh, f) {
  const a = mesh.v[f[0]], b = mesh.v[f[1]], c = mesh.v[f[2]];
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// Geometría de render/raycast. Se genera SIN índice y con normales planas para
// que `hit.faceIndex` coincida exactamente con mesh.f[faceIndex].
export function meshGeometry(mesh) {
  const f = mesh.f, v = mesh.v;
  const pos = new Float32Array(f.length * 9), nor = new Float32Array(f.length * 9);
  for (let i = 0; i < f.length; i++) {
    const face = f[i], n = faceNormal(mesh, face), o = i * 9;
    for (let k = 0; k < 3; k++) {
      const p = v[face[k]];
      pos[o + k * 3] = p[0]; pos[o + k * 3 + 1] = p[1]; pos[o + k * 3 + 2] = p[2];
      nor[o + k * 3] = n[0]; nor[o + k * 3 + 1] = n[1]; nor[o + k * 3 + 2] = n[2];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

// Convierte cualquier BufferGeometry (indexada o no) en {v,f} soldando los
// vértices que están en la misma posición. Sin soldar, las caras vecinas no
// comparten índices y no se puede reconocer un plano completo al hacer clic.
export function bakeMesh(geometry) {
  const pos = geometry?.attributes?.position;
  if (!pos) return null;
  const idx = geometry.index;
  const count = idx ? idx.count : pos.count;
  const v = [], f = [], map = new Map();
  const at = (i) => {
    const j = idx ? idx.getX(i) : i;
    const p = [pos.getX(j), pos.getY(j), pos.getZ(j)];
    const k = vkey(p);
    let o = map.get(k);
    if (o === undefined) { o = v.length; map.set(k, o); v.push(p); }
    return o;
  };
  for (let i = 0; i + 2 < count; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    if (a === b || b === c || a === c) continue;
    const p = v[a], q = v[b], r = v[c];
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
    const vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-10) continue;
    f.push([a, b, c]);
  }
  return f.length ? { v, f } : null;
}

// Vuelve a soldar después de extrudir: deja la malla limpia para poder extrudir
// otra cara después sin que queden vértices duplicados en la misma posición.
export function weldMesh(mesh) {
  const v = [], f = [], map = new Map();
  const at = (i) => {
    const k = vkey(mesh.v[i]);
    let o = map.get(k);
    if (o === undefined) { o = v.length; map.set(k, o); v.push(mesh.v[i].slice()); }
    return o;
  };
  for (const face of mesh.f) {
    const a = at(face[0]), b = at(face[1]), c = at(face[2]);
    if (a !== b && b !== c && a !== c) f.push([a, b, c]);
  }
  return { v, f };
}

// Todas las caras coplanarias y con la misma normal que tocan la cara tocada.
// Así un clic sobre un muro selecciona su cara completa (dos triángulos), no
// solo el triángulo del raycast.
export function selectFaceRegion(mesh, faceIndex) {
  const f = mesh.f;
  if (!f.length || faceIndex < 0 || faceIndex >= f.length) return [];
  const normals = f.map((face) => faceNormal(mesh, face));
  const n0 = normals[faceIndex], d0 = n0[0] * mesh.v[f[faceIndex][0]][0] + n0[1] * mesh.v[f[faceIndex][0]][1] + n0[2] * mesh.v[f[faceIndex][0]][2];
  const adj = new Map();
  for (let i = 0; i < f.length; i++) {
    for (const [a, b] of [[f[i][0], f[i][1]], [f[i][1], f[i][2]], [f[i][2], f[i][0]]]) {
      const k = ekey(a, b);
      let list = adj.get(k);
      if (!list) adj.set(k, (list = []));
      list.push(i);
    }
  }
  const seen = new Uint8Array(f.length), out = [faceIndex], queue = [faceIndex];
  seen[faceIndex] = 1;
  while (queue.length) {
    const i = queue.pop(), face = f[i];
    for (const [a, b] of [[face[0], face[1]], [face[1], face[2]], [face[2], face[0]]]) {
      for (const j of adj.get(ekey(a, b)) || []) {
        if (seen[j]) continue;
        const n = normals[j], d = n[0] * mesh.v[f[j][0]][0] + n[1] * mesh.v[f[j][0]][1] + n[2] * mesh.v[f[j][0]][2];
        if (n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2] < 0.995 || Math.abs(d - d0) > 0.01) continue;
        seen[j] = 1; out.push(j); queue.push(j);
      }
    }
  }
  return out;
}

// Saca la cara elegida hacia fuera (depth > 0) o la mete (depth < 0), cerrando
// los laterales. Devuelve una malla nueva; la original no se toca.
export function extrudeMeshFace(mesh, faceIndices, depth) {
  if (!depth || Math.abs(depth) < 0.005 || !faceIndices?.length) return mesh;
  const sel = new Set(faceIndices), f = mesh.f;
  let nx = 0, ny = 0, nz = 0;
  for (const i of sel) {
    if (i < 0 || i >= f.length) continue;
    const n = faceNormal(mesh, f[i]);
    nx += n[0]; ny += n[1]; nz += n[2];
  }
  const nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-6) return mesh;
  nx /= nl; ny /= nl; nz /= nl;
  const dir = [nx * depth, ny * depth, nz * depth];
  // Aristas del contorno: las que solo usa una cara de la selección. Se guarda
  // su dirección (la de la cara, vista desde fuera) para orientar los laterales.
  const edges = new Map();
  for (const i of sel) {
    const face = f[i];
    for (const [a, b] of [[face[0], face[1]], [face[1], face[2]], [face[2], face[0]]]) {
      const k = ekey(a, b), e = edges.get(k);
      if (e) e.n++;
      else edges.set(k, { a, b, n: 1 });
    }
  }
  const v = mesh.v.map((p) => p.slice()), dup = new Map();
  for (const e of edges.values()) {
    if (e.n !== 1) continue;
    for (const i of [e.a, e.b]) {
      if (dup.has(i)) continue;
      const p = mesh.v[i];
      dup.set(i, v.length);
      v.push([p[0] + dir[0], p[1] + dir[1], p[2] + dir[2]]);
    }
  }
  const out = [];
  for (let i = 0; i < f.length; i++) if (!sel.has(i)) out.push(f[i].slice());
  const top = (i) => {
    const face = f[i];
    return [dup.get(face[0]), dup.get(face[1]), dup.get(face[2])];
  };
  for (const i of sel) if (i >= 0 && i < f.length && dup.has(f[i][0])) out.push(top(i));
  for (const e of edges.values()) {
    if (e.n !== 1) continue;
    const a = e.a, b = e.b, da = dup.get(a), db = dup.get(b);
    // (b-a) × dir apunta hacia fuera del cuerpo extrudido con depth > 0 y hacia
    // dentro de la cavidad con depth < 0: no hace falta invertir nada.
    out.push([a, b, db], [a, db, da]);
  }
  return weldMesh({ v, f: out });
}
