// 🧊 Modelado 3D dentro de 📦 Modelos: crear modelos desde formas básicas, editar
// vértices/aristas/caras (selección, mover, extruir, borrar), poner materiales y texturas,
// y guardar como modelo del proyecto (o exportar a Mixamo / Objeto EGD).
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { el, section, row, button, slider, color, select, hint, help, listItem } from '../ui/ui.js';
import { uid, disposeObject } from '../engine/utils.js';
import { MATERIAL_TYPES, convertMaterialType } from '../engine/MaterialTypes.js';

const V = THREE.Vector3;

// Formas básicas (cada una ~1 unidad para encajar en la rejilla)
const PRIMITIVES = [
  ['cube', '🧊 Cubo'], ['sphere', '⚪ Esfera'], ['cylinder', '🛢 Cilindro'],
  ['cone', '🔺 Cono'], ['plane', '▭ Plano'], ['torus', '⭕ Toro'], ['ico', '💎 Icosaedro'],
];
function makeGeometry(kind) {
  switch (kind) {
    case 'cube': return new THREE.BoxGeometry(1, 1, 1, 2, 2, 2);
    case 'sphere': return new THREE.SphereGeometry(0.5, 32, 20);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 32);
    case 'plane': return new THREE.PlaneGeometry(1, 1, 2, 2);
    case 'torus': return new THREE.TorusGeometry(0.5, 0.2, 16, 48);
    case 'ico': return new THREE.IcosahedronGeometry(0.5, 0);
  }
  return new THREE.BoxGeometry(1, 1, 1);
}

const _v = new V(), _v2 = new V(), _v3 = new V(), _e1 = new V(), _e2 = new V();

export class Modeler {
  constructor(ed) {
    this.ed = ed;
    this.group = null;            // THREE.Group con las mallas (se añade a ed.scene)
    this.meshes = [];             // [{ mesh, name }]
    this.materials = [];          // [{ id, name, color, roughness, metalness, mapName, mat }]
    this.mode = 'object';         // 'object' | 'edit'
    this.editSel = 'face';        // 'vertex' | 'edge' | 'face'
    this.gizmoMode = 'translate';
    this.editMesh = null;         // malla en edición
    this.selMesh = null;          // malla seleccionada (modo objeto)
    this.selVerts = new Set();    // índices de vértices (esquinas de triángulo, sin soldar)
    this.selEdges = new Set();    // "a:b"
    this.selFaces = new Set();    // índices de cara
    this.overlay = null;          // Group de selección (hijo de editMesh)
    this.handle = null;           // Object3D del gizmo para mover la selección
    this._lastHandlePos = new V();
    this._bind();
  }

  get on() { return this.ed.modeling && this.ed.modeler === this; }

  // ---------- ciclo de vida ----------
  start() {
    this.group = new THREE.Group();
    this.group.name = 'Modelado';
    this.ed.scene.add(this.group);
    this.tc = new TransformControls(this.ed.camera, this.ed.app.engine.canvas);
    this.tc.setSize(0.8);
    this.tc.addEventListener('dragging-changed', (e) => { this.ed.orbit.enabled = !e.value && this.ed.active; });
    this.tc.addEventListener('objectChange', () => this._onObjectChange());
    this.tc.addEventListener('mouseUp', () => { this._syncHandle(); this.ed.app.commit('Editar modelo'); });
    this.ed.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.ed.app.engine.canvas.addEventListener('pointerdown', this._onDown);
    if (!this.materials.length) {
      const m = this._newMatEntry('Material', '#c9d1e0', 0.6, 0.0);
      this.materials.push(m);
    }
    // cubo inicial para no empezar vacío
    if (!this.meshes.length) this.addPrimitive('cube');
    this.mode = 'object';
    this.ed.orbit.target.set(0, 0.5, 0);
  }

  stop() {
    this._detachGizmo();
    this.ed.app.engine.canvas.removeEventListener('pointerdown', this._onDown);
    if (this.tc) { const h = this.tc.getHelper ? this.tc.getHelper() : this.tc; h.parent?.remove(h); this.tc.dispose?.(); this.tc = null; }
    this._clearOverlay();
    if (this.handle) { this.handle.parent?.remove(this.handle); this.handle = null; }
    if (this.group) { this.ed.scene.remove(this.group); disposeObject(this.group); this.group = null; }
    this.editMesh = null; this.selMesh = null;
    this.selVerts.clear(); this.selEdges.clear(); this.selFaces.clear();
  }

  dispose() {
    this.stop();
    for (const m of this.materials) m.mat.dispose?.();
    this.meshes = []; this.materials = [];
  }

  // ---------- eventos de ratón ----------
  _bind() {
    const cv = () => this.ed.app.engine.canvas;
    this._onDown = (e) => {
      if (e.button !== 0 || !this.on || !this.ed.active) return;
      if (this.tc?.dragging || this.tc?.axis) return;   // lo maneja el gizmo
      const hit = this._pickMesh(this._ndc(e));
      if (this.mode === 'object') {
        this._selectMesh(hit ? hit.mesh : null);
      } else if (this.editMesh) {
        this._pickElement(this._ndc(e), e.shiftKey);
      }
      if (this.mode === 'object' || this.editMesh) this.ed.renderRight();
    };
    // (se registra/desregistra en start/stop para no duplicar)
  }
  _ndc(e) { return this.ed.app.engine.pointer(e); }
  _raycaster() { const r = new THREE.Raycaster(); return r; }
  _pickMesh(ndc) {
    const r = this._raycaster();
    r.setFromCamera(ndc, this.ed.camera);
    const targets = this.meshes.map((m) => m.mesh).filter((m) => m.visible);
    const hit = r.intersectObjects(targets, false)[0];
    return hit ? { mesh: hit.object, point: hit.point } : null;
  }

  // ---------- formas y mallas ----------
  addPrimitive(kind) {
    const geo = makeGeometry(kind);
    const mat = this.materials[0]?.mat || new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = this._meshName(kind);
    mesh.castShadow = mesh.receiveShadow = true;
    // apilar hacia arriba para que no se superpongan al crear varias
    mesh.position.y = this.meshes.length * 0.2;
    this.group.add(mesh);
    this.meshes.push({ mesh, name: mesh.name });
    this._selectMesh(mesh);
    this.ed.app.commit('Añadir forma');
    this.ed.renderRight();
    return mesh;
  }

  _meshName(kind) {
    const base = (PRIMITIVES.find((p) => p[0] === kind)?.[1] || 'Malla').replace(/^\S+\s/, '');
    let i = 1, n = base;
    while (this.meshes.some((m) => m.name === n)) n = `${base}.${String(++i).padStart(3, '0')}`;
    return n;
  }

  _selectMesh(mesh) {
    this.selMesh = mesh || null;
    this._detachGizmo();
    if (mesh) {
      this.tc.setMode(this.gizmoMode);
      this.tc.setSpace('local');
      this.tc.attach(mesh);
    }
  }

  setGizmoMode(mode) {
    this.gizmoMode = mode;
    if (this.selMesh) {
      this.tc.setMode(mode);
      this.tc.setSpace('local');
      this.tc.attach(this.selMesh);
    }
    this.ed.renderRight();
  }

  _deleteMesh(mesh) {
    const i = this.meshes.findIndex((m) => m.mesh === mesh);
    if (i < 0) return;
    if (this.editMesh === mesh) this.exitEdit();
    if (this.selMesh === mesh) this._selectMesh(null);
    this.group.remove(mesh);
    disposeObject(mesh);
    this.meshes.splice(i, 1);
    this.ed.app.commit('Borrar malla');
    this.ed.renderRight();
  }

  _duplicateMesh(mesh) {
    const c = mesh.clone();
    c.name = mesh.name + '.001';
    c.position.x += 1.2;
    this.group.add(c);
    this.meshes.push({ mesh: c, name: c.name });
    this._selectMesh(c);
    this.ed.app.commit('Duplicar malla');
    this.ed.renderRight();
  }

  // ---------- modo edición ----------
  enterEdit(mesh) {
    this.mode = 'edit';
    this.editMesh = mesh;
    this.selMesh = null;
    this.selVerts.clear(); this.selEdges.clear(); this.selFaces.clear();
    // editar sobre geometría sin índice (cada triángulo con sus 3 vértices)
    const g = mesh.geometry;
    if (g.index) {
      const ni = g.toNonIndexed();
      g.dispose();
      mesh.geometry = ni;
    }
    this._detachGizmo();
    this._setupHandle();
    this._clearOverlay();
    this._rebuildOverlay();
    this.ed.renderRight();
  }

  exitEdit() {
    this.mode = 'object';
    this._clearOverlay();
    this.editMesh = null;
    this.selVerts.clear(); this.selEdges.clear(); this.selFaces.clear();
    this._detachGizmo();
    this.ed.renderRight();
  }

  setEditSel(s) { this.editSel = s; this.selVerts.clear(); this.selEdges.clear(); this.selFaces.clear(); this._rebuildOverlay(); this._syncHandle(); this.ed.renderRight(); }

  // ---------- selección de elementos ----------
  _pickElement(ndc, additive) {
    const mesh = this.editMesh;
    const r = this._raycaster();
    r.setFromCamera(ndc, this.ed.camera);
    const hit = r.intersectObject(mesh, false)[0];
    if (!hit) { if (!additive) { this.selVerts.clear(); this.selEdges.clear(); this.selFaces.clear(); this._rebuildOverlay(); this._syncHandle(); } return; }
    const f = hit.faceIndex ?? Math.floor(hit.face.a / 3);
    const a = hit.face?.a ?? f * 3, b = hit.face?.b ?? f * 3 + 1, c = hit.face?.c ?? f * 3 + 2;
    if (this.editSel === 'face') {
      this._toggle(this.selFaces, f, additive);
    } else if (this.editSel === 'vertex') {
      // vértice más cercano al punto de impacto, soldado por posición
      const vi = this._closestVertex(mesh, hit.point, [a, b, c]);
      this._toggle(this.selVerts, vi, additive, true);
    } else {
      const [ea, eb] = this._closestEdge(mesh, hit.point, [a, b, c]);
      this._toggle(this.selEdges, ea < eb ? `${ea}:${eb}` : `${eb}:${ea}`, additive, true);
    }
    this._rebuildOverlay();
    this._syncHandle();
  }

  _toggle(set, val, additive, weld = false) {
    if (additive) {
      if (weld) {
        const group = this._weldGroup(val);
        const all = [...group].every((v) => set.has(v));
        for (const v of group) all ? set.delete(v) : set.add(v);
      } else set.has(val) ? set.delete(val) : set.add(val);
    } else {
      set.clear();
      if (weld) for (const v of this._weldGroup(val)) set.add(v);
      else set.add(val);
    }
  }

  // soldar por posición: todos los vértices (esquinas) que coinciden en el espacio
  _weldGroup(i) {
    const pos = this.editMesh.geometry.attributes.position;
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const out = new Set();
    for (let k = 0; k < pos.count; k++) {
      const dx = pos.getX(k) - px, dy = pos.getY(k) - py, dz = pos.getZ(k) - pz;
      if (dx * dx + dy * dy + dz * dz < 1e-10) out.add(k);
    }
    return out;
  }

  _closestVertex(mesh, point, cands) {
    const pos = mesh.geometry.attributes.position;
    let best = cands[0], bd = Infinity;
    for (const i of cands) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const d = _v.distanceToSquared(point);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  _closestEdge(mesh, point, cands) {
    const pos = mesh.geometry.attributes.position;
    const edges = [[cands[0], cands[1]], [cands[1], cands[2]], [cands[2], cands[0]]];
    let best = edges[0], bd = Infinity;
    for (const [a, b] of edges) {
      _v.fromBufferAttribute(pos, a).applyMatrix4(mesh.matrixWorld);
      _v2.fromBufferAttribute(pos, b).applyMatrix4(mesh.matrixWorld);
      _v3.copy(point).sub(_v);
      const ab = _v2.clone().sub(_v), len = ab.length();
      const t = Math.max(0, Math.min(1, _v3.dot(ab) / (len * len || 1)));
      const d = _v3.distanceToSquared(_v.clone().addScaledVector(ab, t));
      if (d < bd) { bd = d; best = [a, b]; }
    }
    return best;
  }

  _selectedVerts() {
    const s = new Set();
    if (this.editSel === 'vertex') { for (const v of this.selVerts) s.add(v); }
    else if (this.editSel === 'face') { for (const f of this.selFaces) { s.add(f * 3); s.add(f * 3 + 1); s.add(f * 3 + 2); } }
    else for (const k of this.selEdges) { const [a, b] = k.split(':').map(Number); s.add(a); s.add(b); }
    return s;
  }

  _selectionCentroidWorld() {
    const verts = this._selectedVerts();
    if (!verts.size) return this.editMesh.getWorldPosition(new V());
    const pos = this.editMesh.geometry.attributes.position;
    const c = new V();
    for (const i of verts) { c.add(_v.fromBufferAttribute(pos, i).applyMatrix4(this.editMesh.matrixWorld)); }
    return c.divideScalar(verts.size);
  }

  // ---------- gizmo ----------
  _detachGizmo() { this.tc?.detach?.(); }

  // vuelve a enganchar el gizmo al volver al editor (tras cambiar de pestaña)
  reattachGizmo() {
    if (!this.tc || !this.on) return;
    if (this.mode === 'edit' && this.editMesh) this._syncHandle();
    else if (this.selMesh) { this.tc.setMode(this.gizmoMode); this.tc.setSpace('local'); this.tc.attach(this.selMesh); }
  }

  _setupHandle() {
    if (!this.handle) { this.handle = new THREE.Object3D(); this.handle.name = '__modeler_handle'; this.handle.visible = false; this.ed.scene.add(this.handle); }
    this._syncHandle();
  }

  _syncHandle() {
    if (!this.handle || this.mode !== 'edit') return;
    const c = this._selectionCentroidWorld();
    this.handle.position.copy(c);
    this.handle.rotation.set(0, 0, 0);
    this.handle.scale.set(1, 1, 1);
    this.handle.updateMatrixWorld(true);
    this._lastHandlePos.copy(c);
    this._detachGizmo();
    this.tc.setMode('translate');
    this.tc.setSpace('world');
    this.tc.attach(this.handle);
  }

  _onObjectChange() {
    if (this.mode === 'object') return;   // el gizmo mueve la malla directamente
    if (this.mode !== 'edit' || !this.editMesh || !this.handle) return;
    const delta = this.handle.position.clone().sub(this._lastHandlePos);
    if (delta.lengthSq() < 1e-14) { this._lastHandlePos.copy(this.handle.position); return; }
    this._lastHandlePos.copy(this.handle.position);
    const mesh = this.editMesh;
    const inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
    const dl = delta.transformDirection(inv);
    const pos = mesh.geometry.attributes.position;
    for (const i of this._selectedVerts()) pos.setXYZ(i, pos.getX(i) + dl.x, pos.getY(i) + dl.y, pos.getZ(i) + dl.z);
    pos.needsUpdate = true;
    this._afterEdit();
  }

  _afterEdit() {
    const g = this.editMesh.geometry;
    g.computeVertexNormals();
    this._rebuildOverlay();
  }

  // ---------- operaciones ----------
  // Extruye las caras seleccionadas a lo largo de su normal media
  extrude(dist = 0.25) {
    if (this.mode !== 'edit' || this.editSel !== 'face' || !this.selFaces.size) return;
    const mesh = this.editMesh, geo = mesh.geometry;
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const nF = pos.count / 3, selSet = new Set(this.selFaces);
    // normal media (ponderada por área)
    const n = new V();
    for (const f of selSet) {
      _v.fromBufferAttribute(pos, f * 3); _v2.fromBufferAttribute(pos, f * 3 + 1); _v3.fromBufferAttribute(pos, f * 3 + 2);
      _e1.subVectors(_v2, _v); _e2.subVectors(_v3, _v); n.add(_e1.cross(_e2));
    }
    n.normalize().multiplyScalar(dist);
    // reconstruir
    const P = [], U = uv ? [] : null;
    const pt = (i, out) => out.fromBufferAttribute(pos, i);
    const ut = (i, out) => uv ? out.fromBufferAttribute(uv, i) : out;
    const tri = (a, b, c, ua, ub, uc) => {
      P.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      if (U) U.push(ua.x, ua.y, ub.x, ub.y, uc.x, uc.y);
    };
    for (let f = 0; f < nF; f++) {
      const a0 = pt(f * 3, new V()), b0 = pt(f * 3 + 1, new V()), c0 = pt(f * 3 + 2, new V());
      const ua = ut(f * 3, new THREE.Vector2()), ub = ut(f * 3 + 1, new THREE.Vector2()), uc = ut(f * 3 + 2, new THREE.Vector2());
      if (!selSet.has(f)) { tri(a0, b0, c0, ua, ub, uc); continue; }
      const a1 = a0.clone().add(n), b1 = b0.clone().add(n), c1 = c0.clone().add(n);
      tri(a0, b0, c0, ua, ub, uc);                 // cara original
      tri(a1, b1, c1, ua, ub, uc);                 // tapa extruida (hacia fuera)
      tri(a0, b0, b1, ua, ub, ub); tri(a0, b1, a1, ua, ub, ua);   // lado a-b
      tri(b0, c0, c1, ub, uc, uc); tri(b0, c1, b1, ub, uc, ub);   // lado b-c
      tri(c0, a0, a1, uc, ua, ua); tri(c0, a1, c1, uc, ua, uc);   // lado c-a
    }
    this._setGeometry(P, U);
    // seleccionar las tapas extruidas (para poder seguir extruyendo o moverlas)
    const newSel = new Set();
    let idx = 0;
    for (let f = 0; f < nF; f++) {
      if (selSet.has(f)) { newSel.add(idx + 1); idx += 8; }   // original + tapa + 6 lados
      else idx += 1;
    }
    this.selFaces = newSel;
    this._afterEdit();
    this._syncHandle();
    this.ed.app.commit('Extruir');
  }

  // borra caras (o caras que tocan los vértices/aristas seleccionados)
  deleteSelected() {
    if (this.mode !== 'edit' || !this.editMesh) return;
    const geo = this.editMesh.geometry, pos = geo.attributes.position, uv = geo.attributes.uv;
    const nF = pos.count / 3;
    let remove = new Set();
    if (this.editSel === 'face') remove = new Set(this.selFaces);
    else {
      const verts = this._selectedVerts();
      for (let f = 0; f < nF; f++) if (verts.has(f * 3) || verts.has(f * 3 + 1) || verts.has(f * 3 + 2)) remove.add(f);
    }
    if (!remove.size) return;
    const P = [], U = uv ? [] : null;
    for (let f = 0; f < nF; f++) {
      if (remove.has(f)) continue;
      for (let k = 0; k < 3; k++) {
        const i = f * 3 + k;
        P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        if (U) U.push(uv.getX(i), uv.getY(i));
      }
    }
    this._setGeometry(P, U);
    this.selFaces.clear(); this.selVerts.clear(); this.selEdges.clear();
    this._afterEdit(); this._syncHandle();
    this.ed.app.commit('Borrar');
  }

  _setGeometry(P, U) {
    const g = this.editMesh.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    if (U) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
    g.computeVertexNormals();
    g.attributes.position.needsUpdate = true;
    if (g.attributes.uv) g.attributes.uv.needsUpdate = true;
    if (g.attributes.normal) g.attributes.normal.needsUpdate = true;
  }

  selectAll() {
    const geo = this.editMesh.geometry, nF = geo.attributes.position.count / 3;
    this.selFaces.clear(); this.selVerts.clear(); this.selEdges.clear();
    if (this.editSel === 'face') for (let f = 0; f < nF; f++) this.selFaces.add(f);
    else if (this.editSel === 'vertex') for (let i = 0; i < nF * 3; i++) this.selVerts.add(i);
    else for (let f = 0; f < nF; f++) { const a = f * 3; this.selEdges.add(`${a}:${a + 1}`); this.selEdges.add(`${a + 1}:${a + 2}`); this.selEdges.add(`${a + 2}:${a}`); }
    this._rebuildOverlay(); this._syncHandle(); this.ed.renderRight();
  }
  clearSelection() { this.selVerts.clear(); this.selEdges.clear(); this.selFaces.clear(); this._rebuildOverlay(); this._syncHandle(); this.ed.renderRight(); }

  // ---------- visualización de la selección ----------
  _clearOverlay() {
    if (this.overlay) { this.overlay.parent?.remove(this.overlay); disposeObject(this.overlay); this.overlay = null; }
  }

  _rebuildOverlay() {
    this._clearOverlay();
    if (!this.editMesh) return;
    const g = this.editMesh.geometry, pos = g.attributes.position;
    const ov = new THREE.Group();
    ov.renderOrder = 20;
    ov.userData.shared = true;
    this.editMesh.add(ov);
    this.overlay = ov;
    const count = pos.count;
    const selV = this._selectedVerts();

    if (this.editSel === 'vertex') {
      const cols = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { const on = selV.has(i); cols[i * 3] = on ? 1 : 0.35; cols[i * 3 + 1] = on ? 0.84 : 0.7; cols[i * 3 + 2] = on ? 0.31 : 0.9; }
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', pos);
      pg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const p = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.022, vertexColors: true, depthTest: false }));
      ov.add(p);
      return;
    }

    if (this.editSel === 'edge') {
      const pairs = [];
      const seen = new Set();
      for (let f = 0; f < count / 3; f++) {
        const a = f * 3, b = f * 3 + 1, c = f * 3 + 2;
        for (const [x, y] of [[a, b], [b, c], [c, a]]) {
          const k = x < y ? `${x}:${y}` : `${y}:${x}`;
          if (seen.has(k)) continue; seen.add(k);
          pairs.push([x, y, this.selEdges.has(k) ? 1 : 0.35]);
        }
      }
      const arr = [], cols = [];
      for (const [x, y, on] of pairs) {
        arr.push(pos.getX(x), pos.getY(x), pos.getZ(x), pos.getX(y), pos.getY(y), pos.getZ(y));
        cols.push(on ? 1 : 0.35, on ? 0.84 : 0.7, on ? 0.31 : 0.9, on ? 1 : 0.35, on ? 0.84 : 0.7, on ? 0.31 : 0.9);
      }
      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
      eg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
      ov.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.95 })));
      return;
    }

    // face: overlay de caras con color de vértice
    const cols = new Float32Array(count * 3);
    for (let f = 0; f < count / 3; f++) {
      const on = this.selFaces.has(f);
      for (let k = 0; k < 3; k++) {
        cols[(f * 3 + k) * 3] = on ? 1 : 0.2;
        cols[(f * 3 + k) * 3 + 1] = on ? 0.84 : 0.6;
        cols[(f * 3 + k) * 3 + 2] = on ? 0.31 : 0.8;
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', pos);
    if (g.attributes.normal) fg.setAttribute('normal', g.attributes.normal);
    fg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const fm = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthTest: false, side: THREE.DoubleSide }));
    ov.add(fm);
  }

  // ---------- materiales ----------
  _newMatEntry(name, color, roughness, metalness) {
    const mat = new THREE.MeshStandardMaterial({ name, color, roughness, metalness });
    mat.userData.shared = true;   // compartido entre mallas: lo gestiona el modeler, no disposeObject
    return { id: uid('mat'), name, color, roughness, metalness, mapName: null, type: 'pbr', mat };
  }

  // cambia el tipo (shader) del material y lo reasigna a las mallas que lo usaban
  setMaterialType(id, type) {
    const e = this._entry(id); if (!e || e.type === type) return;
    const old = e.mat;
    const nm = convertMaterialType(old, type);
    nm.userData.shared = true;
    e.mat = nm; e.type = type;
    for (const { mesh } of this.meshes) {
      if (mesh.material === old) mesh.material = nm;
      else if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((x) => (x === old ? nm : x));
    }
    this.ed.app.commit('Tipo de material');
    this.ed.renderRight();
  }

  addMaterial() {
    const m = this._newMatEntry(`Material ${this.materials.length + 1}`, '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'), 0.6, 0);
    this.materials.push(m);
    this.ed.app.commit('Nuevo material');
    this.ed.renderRight();
    return m;
  }

  _entry(id) { return this.materials.find((m) => m.id === id); }

  _updateMat(id, patch) {
    const e = this._entry(id); if (!e) return;
    Object.assign(e, patch);
    e.mat.color.set(e.color);
    e.mat.roughness = e.roughness; e.mat.metalness = e.metalness;
    e.mat.needsUpdate = true;
    this.ed.app.commit('Material');
    this.ed.renderRight();
  }

  assignMaterial(id, mesh = this.mode === 'edit' ? this.editMesh : this.selMesh) {
    if (!mesh || !this._entry(id)) return;
    if (this.mode === 'edit' && this.editSel === 'face' && this.selFaces.size) {
      // material por cara: hace falta separar la malla en grupos
      this._assignFaceMaterial(id);
    } else {
      mesh.material = this._entry(id).mat;
      mesh.material.needsUpdate = true;
      this.ed.app.commit('Asignar material');
      this.ed.renderRight();
    }
  }

  _assignFaceMaterial(id) {
    // Para mantenerlo simple, si no están todas las caras seleccionadas se duplican
    // los triángulos con el material nuevo en una malla aparte (sin perder el resto).
    const src = this.editMesh;
    const geo = src.geometry, pos = geo.attributes.position, uv = geo.attributes.uv;
    const nF = pos.count / 3;
    const P = [], U = uv ? [] : null, rest = [], restU = uv ? [] : null;
    for (let f = 0; f < nF; f++) {
      const target = this.selFaces.has(f) ? P : rest;
      const tU = this.selFaces.has(f) ? U : restU;
      for (let k = 0; k < 3; k++) {
        const i = f * 3 + k;
        target.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        if (tU) tU.push(uv.getX(i), uv.getY(i));
      }
    }
    const mk = (arr, uarr) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
      if (uarr) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uarr), 2));
      g.computeVertexNormals();
      return g;
    };
    if (rest.length) { src.geometry = mk(rest, restU); geo.dispose(); }
    if (P.length) {
      const nm = new THREE.Mesh(mk(P, U), this._entry(id).mat);
      nm.name = src.name + '_mat';
      nm.position.copy(src.position); nm.rotation.copy(src.rotation); nm.scale.copy(src.scale);
      nm.castShadow = nm.receiveShadow = true;
      this.group.add(nm);
      this.meshes.push({ mesh: nm, name: nm.name });
      if (!rest.length) { this._removeEditMesh(src); this.editMesh = nm; }
      else this.exitEdit();
      this._rebuildOverlay();
    }
    this.ed.app.commit('Asignar material a caras');
  }

  _removeEditMesh(mesh) {
    const i = this.meshes.findIndex((m) => m.mesh === mesh);
    if (i >= 0) this.meshes.splice(i, 1);
    this.group.remove(mesh); disposeObject(mesh);
  }

  addTexture(id) {
    const e = this._entry(id); if (!e) return;
    const inp = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    inp.onchange = () => {
      const f = inp.files[0]; inp.remove();
      if (!f) return;
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        const t = new THREE.Texture(img);
        t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
        e.mat.map = t; e.mapName = f.name; e.mat.needsUpdate = true;
        this.ed.app.commit('Textura');
        this.ed.renderRight();
      };
      img.src = url;
    };
    document.body.append(inp); inp.click();
  }

  removeTexture(id) {
    const e = this._entry(id); if (!e) return;
    if (e.mat.map) { e.mat.map.dispose(); }
    e.mat.map = null; e.mapName = null; e.mat.needsUpdate = true;
    this.ed.app.commit('Quitar textura');
    this.ed.renderRight();
  }

  // ---------- guardar / exportar ----------
  async toGLB() {
    const root = new THREE.Group();
    for (const m of this.meshes) { if (m.mesh.visible) root.add(m.mesh.clone(false)); }   // sin hijos (sin capa de selección)
    root.updateMatrixWorld(true);
    const out = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: false });
    return out;   // ArrayBuffer
  }

  // ---------- UI ----------
  section() {
    const ed = this.ed;
    const R = () => ed.renderRight();
    const sec = el('div', {});

    sec.append(section('🧊 Modelado', help("**Modelado**\nCrea modelos 3D desde formas básicas: añade cubos, esferas, cilindros…, edítalos por vértices, aristas o caras (mover, extruir, borrar), pon materiales y texturas, y guárdalo como modelo del proyecto.", "assets/hints/model-modelo.gif"),
      hint('Modo Objeto: selecciona y transforma mallas completas. Modo Editar: entra en una malla para tocar sus vértices, aristas o caras.'),
      el('div', { class: 'seg' }, ...[
        ['object', '🖱 Objeto'], ['edit', '🔷 Editar'],
      ].map(([k, l]) => {
        const b = el('button', { class: (this.mode === k ? 'on' : '') + (k === 'edit' && !this.editMesh ? ' disabled' : '') }, l);
        b.onclick = () => {
          if (k === 'object' && this.editMesh) this.exitEdit();
          else if (k === 'edit') { const mesh = this.selMesh || this.meshes[this.meshes.length - 1]?.mesh; if (mesh) this.enterEdit(mesh); }
        };
        return b;
      }))));

    if (this.mode === 'object') sec.append(this._gizmoSection());
    if (this.mode === 'edit' && this.editMesh) sec.append(this._editSection());
    sec.append(this._primitivesSection());
    sec.append(this._meshesSection());
    sec.append(this._materialsSection());
    sec.append(this._saveSection());
    return sec;
  }

  _gizmoSection() {
    return section('🖱 Transformar', help("**Transformar**\nElige la herramienta de transformación y arrastra el gizmo sobre la malla seleccionada para moverla, girarla o escalarla.", "assets/hints/model-modelo.gif"),
      el('div', { class: 'seg' }, ...[
        ['translate', '✥ Mover'], ['rotate', '⟲ Girar'], ['scale', '⤢ Escalar'],
      ].map(([k, l]) => {
        const b = el('button', { class: this.gizmoMode === k ? 'on' : '' }, l);
        b.onclick = () => this.setGizmoMode(k);
        return b;
      })),
      hint('Clica una malla en el visor para seleccionarla y ver el gizmo. En Modo Editar el gizmo mueve lo seleccionado (vértices, aristas o caras).'));
  }

  _primitivesSection() {
    const R = () => this.ed.renderRight();
    return section('➕ Formas básicas', help("**Formas básicas**\nAñade una forma nueva al modelo. Se crea con el material seleccionado y se puede mover, girar, escalar y editar.", "assets/hints/model-modelo.gif"),
      el('div', { class: 'btn-row', style: { flexWrap: 'wrap' } }, ...PRIMITIVES.map(([k, l]) => button(l, () => { this.addPrimitive(k); }, 'small'))),
      hint('Cada forma se apila un poco hacia arriba para que no se solapen. Entra en «Editar» para cambiar su forma.'));
  }

  _editSection() {
    const R = () => this.ed.renderRight();
    const sec = section('🔧 Editar malla', help("**Editar malla**\nSelecciona vértices, aristas o caras (clic; Shift+clic para añadir/quitar) y muévelos con el gizmo, extruye caras o borra.", "assets/hints/model-modelo.gif"),
      row('Modo', el('div', { class: 'seg' }, ...[['vertex', 'Vértices'], ['edge', 'Aristas'], ['face', 'Caras']].map(([k, l]) => {
        const b = el('button', { class: this.editSel === k ? 'on' : '' }, l);
        b.onclick = () => this.setEditSel(k);
        return b;
      }))),
      el('div', { class: 'btn-row' },
        button('⏫ Extruir', () => this.extrude(), 'small primary', this.editSel === 'face' ? 'Saca las caras seleccionadas hacia fuera' : 'Extruir caras (usa el modo Caras)'),
        button('🗑 Borrar', () => this.deleteSelected(), 'small danger', 'Borra lo seleccionado'),
        button('▣ Todo', () => this.selectAll(), 'small'),
        button('▫ Nada', () => this.clearSelection(), 'small'),
        button('✕ Salir', () => this.exitEdit(), 'small')),
      hint('Shift+clic añade o quita de la selección. El gizmo (✥) mueve lo seleccionado; con la rueda acercas/alejas.'));
    return sec;
  }

  _meshesSection() {
    const R = () => this.ed.renderRight();
    const list = el('div', { class: 'list', style: { maxHeight: '180px' } });
    this.meshes.forEach(({ mesh, name }) => {
      const active = (this.mode === 'object' ? this.selMesh : this.editMesh) === mesh;
      list.append(listItem(name, {
        active,
        icon: '🧊',
        onClick: () => { if (this.mode === 'edit') { this.exitEdit(); } this._selectMesh(mesh); R(); },
        extra: el('span', { class: 'row-inputs' },
          button('📝', (ev) => { ev.stopPropagation(); const n = prompt('Nombre de la malla', name); if (n && n.trim()) { mesh.name = n.trim(); this.meshes.find((m) => m.mesh === mesh).name = n.trim(); R(); } }, 'small', 'Renombrar'),
          button('🔷', (ev) => { ev.stopPropagation(); this.enterEdit(mesh); }, 'small', 'Editar'),
          button('⧉', (ev) => { ev.stopPropagation(); this._duplicateMesh(mesh); }, 'small', 'Duplicar'),
          button('✕', (ev) => { ev.stopPropagation(); this._deleteMesh(mesh); }, 'small danger', 'Borrar')),
      }));
    });
    return section('📦 Mallas', help("**Mallas**\nCada forma del modelo es una malla. Selecciónala, renómbrala, edítala, duplícala o bórrala.", "assets/hints/model-modelo.gif"), list);
  }

  _materialsSection() {
    const R = () => this.ed.renderRight();
    const rows = this.materials.map((m) => {
      const active = (this.mode === 'object' ? this.selMesh : this.editMesh)?.material === m.mat;
      return el('div', { class: 'mat-row' },
        el('div', { class: 'btn-row' },
          button((active ? '● ' : '○ ') + m.name, () => this.assignMaterial(m.id), 'small' + (active ? ' primary' : ''), 'Asignar a lo seleccionado'),
          el('div', { class: 'spacer', style: { flex: '1' } }),
          button('🗑', () => { this.materials = this.materials.filter((x) => x.id !== m.id); R(); }, 'small danger', 'Quitar material')),
        row('Color', color(m.color, (v) => this._updateMat(m.id, { color: v }))),
        row('Tipo de material', select(MATERIAL_TYPES, m.type || 'pbr', (v) => this.setMaterialType(m.id, v))),
        m.type === 'pbr' ? row('Rugosidad', slider(m.roughness, (v, d) => this._updateMat(m.id, { roughness: v }))) : null,
        m.type === 'pbr' ? row('Metal', slider(m.metalness, (v, d) => this._updateMat(m.id, { metalness: v }))) : null,
        el('div', { class: 'btn-row' },
          m.mapName ? button('🖼 ' + m.mapName, () => this.removeTexture(m.id), 'small', 'Quitar textura') : button('🖼 Añadir textura', () => this.addTexture(m.id), 'small')));
    });
    return section('🎨 Materiales', help("**Materiales**\nCrea materiales con color, rugosidad y metal, o añade una textura (imagen). Asígnalos a la malla o a las caras seleccionadas.", "assets/hints/model-modelo.gif"),
      button('+ Nuevo material', () => { this.addMaterial(); }, 'small primary'),
      ...rows,
      hint('En modo Editar → Caras, el material se aplica solo a las caras seleccionadas.'));
  }

  _saveSection() {
    const ed = this.ed;
    return section('💾 Guardar', help("**Guardar**\nConvierte el modelo en un GLB del proyecto, o expórtalo a Mixamo o como Objeto EGD (.egdo).", "assets/hints/model-modelo.gif"),
      row('Nombre', (() => { const i = el('input', { type: 'text', value: ed._modelerName || 'Mi modelo' }); i.addEventListener('change', () => ed._modelerName = i.value); return i; })()),
      el('div', { class: 'btn-row' },
        button('💾 Guardar como modelo', () => ed.saveModeled(), 'primary', 'Lo guarda como modelo 3D del proyecto'),
        button('🧍 Exportar para Mixamo', () => ed.exportModeledMixamo(), '', 'ZIP con OBJ + texturas para subir a mixamo.com'),
        button('📦 Exportar .egdo', () => ed.exportModeledEgdo(), '', 'Objeto EGD con todo el modelo')),
      hint('Al guardar, el modelo queda en la lista de Modelos y ya puedes colocarlo en la escena o usarlo en personajes.'));
  }
}
