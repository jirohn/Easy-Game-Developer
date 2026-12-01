// Geometría de decal para la pintura (basada en DecalGeometry de three.js).
// Además de proyectar el trazo, copia las UV originales de la malla pintada
// (atributo 'uv1' y 'egdHostUv'), para que la pintura pueda usar el normal map,
// el bump map y la oclusión del objeto: en un muro de ladrillos, la pintura
// también se hunde en las juntas.
import * as THREE from 'three';

class DV {
  constructor(position, normal = null, uv = null) { this.position = position; this.normal = normal; this.uv = uv; }
  clone() { return new DV(this.position.clone(), this.normal ? this.normal.clone() : null, this.uv ? this.uv.clone() : null); }
}

// hostUvName: nombre del atributo de UV de la malla que usan sus mapas ('uv', 'uv1'…)
export class PaintDecalGeometry extends THREE.BufferGeometry {
  constructor(mesh, position, orientation, size, hostUvName = 'uv') {
    super();
    const vertices = [], normals = [], uvs = [], hostUvs = [];
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const proj = new THREE.Matrix4().makeRotationFromEuler(orientation).setPosition(position);
    const projInv = proj.clone().invert();
    const geo = mesh.geometry;
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes[hostUvName] || geo.attributes.uv || null;
    let list = [];
    const push = (i) => {
      const v = new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(projInv);
      const n = N ? new THREE.Vector3().fromBufferAttribute(N, i).applyNormalMatrix(normalMatrix) : null;
      const u = U ? new THREE.Vector2().fromBufferAttribute(U, i) : null;
      list.push(new DV(v, n, u));
    };
    if (geo.index) for (let i = 0; i < geo.index.count; i++) push(geo.index.getX(i));
    else for (let i = 0; i < P.count; i++) push(i);

    const plane = new THREE.Vector3();
    const lerp = (a, b, t) => new DV(
      a.position.clone().lerp(b.position, t),
      a.normal && b.normal ? a.normal.clone().lerp(b.normal, t) : null,
      a.uv && b.uv ? a.uv.clone().lerp(b.uv, t) : null);
    const clip = (inV, p) => {
      const out = [];
      const s = 0.5 * Math.abs(size.dot(p));
      const cut = (a, b) => { const da = a.position.dot(p) - s, db = b.position.dot(p) - s; return lerp(a, b, da / (da - db)); };
      for (let i = 0; i < inV.length; i += 3) {
        const v = [inV[i], inV[i + 1], inV[i + 2]];
        const o = v.map((x) => x.position.dot(p) - s > 0);
        const total = o.filter(Boolean).length;
        if (total === 0) out.push(v[0], v[1], v[2]);
        else if (total === 1) {
          const k = o.indexOf(true);
          const a = v[(k + 1) % 3], b = v[(k + 2) % 3];
          const ca = cut(v[k], a), cb = cut(v[k], b);
          out.push(a.clone(), b.clone(), cb, ca.clone(), a.clone(), cb.clone()); // mismo sentido que el triángulo original
        } else if (total === 2) {
          const k = o.indexOf(false);
          const a = v[(k + 1) % 3], b = v[(k + 2) % 3];
          out.push(v[k].clone(), cut(v[k], a), cut(v[k], b));
        }
      }
      return out;
    };
    for (const p of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) list = clip(list, plane.set(...p));

    for (const d of list) {
      uvs.push(0.5 + d.position.x / size.x, 0.5 + d.position.y / size.y);
      d.position.applyMatrix4(proj);
      vertices.push(d.position.x, d.position.y, d.position.z);
      if (d.normal) normals.push(d.normal.x, d.normal.y, d.normal.z);
      if (U) hostUvs.push(d.uv ? d.uv.x : 0, d.uv ? d.uv.y : 0);
    }
    this.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    this.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (normals.length === vertices.length) this.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    if (U) {
      const a = new THREE.Float32BufferAttribute(hostUvs, 2);
      this.setAttribute('uv1', a);
      this.setAttribute('egdHostUv', a);
    }
  }
}
