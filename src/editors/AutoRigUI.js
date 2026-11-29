// 🦴 Generar huesos en 📦 Modelos: se colocan los puntos del cuerpo con gizmos (con simetría)
// y se genera un esqueleto de Mixamo con los pesos de la piel. Sale un modelo nuevo «(con huesos)».
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { el, section, row, button, check, hint, help, slider, num } from '../ui/ui.js';
import { RIG_MARKERS, MARKER_RADII, markerRadius, markerCoverage, worldVertices, mirrorId, guessMarkers, centerDepth, buildSkeleton, autoRig, detectFacing } from '../engine/AutoRig.js';
import { withLoading } from '../ui/Loading.js';
import { ModelCache } from '../engine/ModelSystem.js';
import { visibleBox } from '../engine/MeshCollider.js';

const V = THREE.Vector3;
const COL = { 0: '#ffd23f', 1: '#4aa8ff', [-1]: '#ff5f6d' };

export class AutoRigUI {
  constructor(ed) {
    this.ed = ed;
    this.active = false;
    this.sym = true;
    this.sel = null;
    this.radii = { ...MARKER_RADII };
    this.pts = null;
    this.halo = null;
    this.coverage = null;
    this.coverageCount = 0;
    this.ray = new THREE.Raycaster();
    const cv = ed.app.engine.canvas;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.active || !this.ed.active || e.button !== 0 || this.tc?.axis) return;
      const r = cv.getBoundingClientRect();
      this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), ed.camera);
      const hit = this.ray.intersectObjects(Object.values(this.spheres || {}), false)[0];
      if (hit) { this.select(hit.object.userData.markerId); e.stopImmediatePropagation(); }
    }, true);
  }

  get model() { return this.ed.model; }
  get space() { return this.ed.rig?.root.children[0]; }

  start() {
    // Solo los huesos necesitan la postura de origen (T-pose): la pintura/animación no se toca.
    if (!this.ed.rig) return;
    if (this.ed.dyn?.painting) this.ed.dyn.setPainting(false);
    this.ed.dyn?.showAll();   // los huesos se hacen para todo el modelo
    this.active = true;
    this._poseForRig(true);
    if (!this.ed.rig) return;   // la reconstrucción cambió de rig
    const rig = this.ed.rig;
    const box = visibleBox(rig.root);
    if (box.isEmpty()) box.set(new V(-0.5, 0, -0.5), new V(0.5, 1.8, 0.5));
    // tumbado (hecho con el eje Z hacia arriba): primero se pone de pie, si no los puntos no tienen sentido
    const d = box.getSize(new V());
    if (d.y < Math.max(d.x, d.z) * 0.7 && d.z >= d.y * 1.4 && !this.model.upFix) {
      this.active = false;
      this.model.upFix = [-90, 0, 0];
      ModelCache.invalidate(this.model.id);
      this.ed.app.commit('Poner de pie');
      this.ed.app.toast('El modelo venía tumbado: lo he puesto de pie. Sigue en «Generar huesos».');
      if (this.ed.buildPreview) this.ed.buildPreview().then(() => { if (this.model === this.ed.model) this.start(); });
      return;
    }
    this.H = Math.max(0.1, box.max.y - box.min.y);
    this.cx = (box.min.x + box.max.x) / 2;
    this.cy = (box.min.y + box.max.y) / 2;
    this.cz = (box.min.z + box.max.z) / 2;
    this.pts = worldVertices(rig.root);
    this.radii = { ...MARKER_RADII, ...(this.model.rigMarkerRadii || {}) };
    this.facing = this.model.rigFacing ?? detectFacing(rig.root);
    // puntos: los guardados del modelo (si son válidos) o colocados automáticamente
    const saved = this.model.rigMarkers;
    if (saved && RIG_MARKERS.every((mk) => Array.isArray(saved[mk.id]) && saved[mk.id].every(Number.isFinite))) {
      this.M = {};
      for (const mk of RIG_MARKERS) this.M[mk.id] = new V().fromArray(saved[mk.id]).applyMatrix4(this.space.matrixWorld);
    } else this.auto();
    this._build();
    // Asegurar que cámara y far ven el modelo completo y los gizmos
    const ed = this.ed;
    if (ed.camera.far < this.H * 20) { ed.camera.far = Math.max(500, this.H * 20); ed.camera.updateProjectionMatrix(); }
    ed.orbit.target.set(this.cx, this.cy, this.cz);
    if (ed.camera.position.distanceTo(ed.orbit.target) < this.H * 0.5 || ed.camera.position.distanceTo(ed.orbit.target) > this.H * 10) this.front();
    else ed.orbit.update();
    this.ed.renderRight();
  }

  // Pone el esqueleto en su postura de reposo (T-pose) sin llamar a skeleton.pose(), que rompe la escala de inner.
  _poseForRig(stopAnim = true) {
    const rig = this.ed.rig;
    if (!rig) return;
    rig.root.userData.autoRigPose = true;
    if (stopAnim) rig.mixer?.stopAllAction();
    const tpl = this.ed.data?.template, inner = rig.root.children[0];
    if (tpl && inner) {
      const byName = new Map();
      tpl.traverse((o) => { if (o.isBone && o.name && !byName.has(o.name)) byName.set(o.name, o); });
      inner.traverse((o) => {
        if (!o.isBone) return;
        const src = byName.get(o.name);
        if (src) { o.position.copy(src.position); o.quaternion.copy(src.quaternion); o.scale.copy(src.scale); }
      });
    }
    rig.dyn?.dispose(); rig.dyn = null;
    rig.root.updateMatrixWorld(true);
  }

  auto() {
    this.M = centerDepth(this.ed.rig.root, guessMarkers(this.ed.rig.root, this.facing));
    if (this.spheres) this._sync();
  }

  front() {
    const ed = this.ed, H = this.H;
    ed.orbit.target.set(this.cx, this.cy ?? H * 0.5, this.cz ?? 0);
    ed.camera.position.set(this.cx, (this.cy ?? H * 0.5) + H * 0.05, (this.cz ?? 0) + H * 2.4 * (this.facing || 1));
    ed.orbit.update();
  }

  _build() {
    this._clear();
    const ed = this.ed, r = Math.max(0.01, this.H * 0.016);
    this.group = new THREE.Group();
    this.group.name = 'Puntos del esqueleto';
    this.group.frustumCulled = false;
    this.spheres = {};
    for (const mk of RIG_MARKERS) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: COL[mk.side], depthTest: false, transparent: true, opacity: 0.95 }));
      s.renderOrder = 1000;
      s.frustumCulled = false;
      s.userData.markerId = mk.id;
      this.spheres[mk.id] = s;
      this.group.add(s);
    }
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true, opacity: 0.8 }));
    this.lines.renderOrder = 999;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    // Bola alámbrica: tamaño del alcance del punto seleccionado.
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true, depthTest: false, transparent: true, opacity: 0.45 }));
    this.halo.renderOrder = 998;
    this.halo.visible = false;
    this.group.add(this.halo);
    // Puntos reales que mueve ese hueso (se recalculan al cambiar el radio).
    this.coverage = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#7dff9b', size: Math.max(0.006, this.H * 0.012), depthTest: false, transparent: true, opacity: 0.9 }));
    this.coverage.renderOrder = 997;
    this.coverage.frustumCulled = false;
    this.group.add(this.coverage);
    ed.scene.add(this.group);
    this.tc = new TransformControls(ed.camera, ed.app.engine.canvas);
    this.tc.setSize(0.7);
    ed.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.tc.addEventListener('dragging-changed', (e) => {
      ed.orbit.enabled = !e.value;
      if (!e.value) { this._save(); this._coverage(); }
    });
    this.tc.addEventListener('objectChange', () => {
      const id = this.sel, s = this.spheres[id];
      this.M[id].copy(s.position);
      const mid = mirrorId(id);
      if (this.sym && mid) this.M[mid].set(2 * this.cx - s.position.x, s.position.y, s.position.z);
      // los del centro se quedan en el centro con simetría
      if (this.sym && !mid) this.M[id].x = this.cx;
      this._sync();
    });
    this._sync();
  }

  _sync() {
    for (const [id, s] of Object.entries(this.spheres)) s.position.copy(this.M[id]);
    const S = buildSkeleton(this.M), pts = [];
    for (const [k, p] of Object.entries(S.parent)) pts.push(S.P[p], S.P[k]);
    this.lines.geometry.setFromPoints(pts);
    this._updateHalo();
  }

  // Bola alámbrica y puntos verdes: lo que abarca el punto seleccionado.
  _updateHalo() {
    if (!this.halo) return;
    if (!this.sel || !this.M[this.sel]) { this.halo.visible = false; return; }
    const mk = RIG_MARKERS.find((m) => m.id === this.sel);
    this.halo.material.color.set(COL[mk?.side] || '#ffffff');
    this.halo.position.copy(this.M[this.sel]);
    this.halo.scale.setScalar(Math.max(0.02, this.H * 0.16 * markerRadius(this.radii, this.sel)));
    this.halo.visible = true;
  }

  _coverage() {
    if (!this.coverage) return;
    this.coverageCount = 0;
    this.coverage.visible = false;
    if (!this.sel || !this.M[this.sel]) return;
    const pts = this.pts?.length ? this.pts : worldVertices(this.ed.rig.root);
    if (!pts.length) return;
    const S = buildSkeleton(this.M);
    const hits = markerCoverage(pts, S, this.sel, { cx: this.cx, H: this.H, radii: this.radii });
    this.coverageCount = hits.length;
    if (!hits.length) return;
    const arr = new Float32Array(hits.length * 3);
    for (let i = 0; i < hits.length; i++) { arr[i * 3] = hits[i].x; arr[i * 3 + 1] = hits[i].y; arr[i * 3 + 2] = hits[i].z; }
    this.coverage.geometry.dispose();
    this.coverage.geometry = new THREE.BufferGeometry();
    this.coverage.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mk = RIG_MARKERS.find((m) => m.id === this.sel);
    this.coverage.material.color.set(mk?.side === 1 ? '#7ec8ff' : mk?.side === -1 ? '#ff8d98' : '#7dff9b');
    this.coverage.visible = true;
  }

  _setRadius(v, done = false) {
    const id = this.sel;
    if (!id) return;
    const k = Math.min(8, Math.max(0.15, Number(v) || 1));
    this.radii[id] = k;
    const mid = mirrorId(id);
    if (this.sym && mid) this.radii[mid] = k;
    this._updateHalo();
    if (done) { this._coverage(); this._save(); this.ed.renderRight(); }
  }

  select(id) {
    this.sel = id;
    for (const [k, s] of Object.entries(this.spheres)) s.scale.setScalar(k === id ? 1.6 : 1);
    this.tc.attach(this.spheres[id]);
    this._updateHalo();
    this._coverage();
    this.ed.renderRight();
  }

  _save() {
    const inv = this.space.matrixWorld.clone().invert();
    this.model.rigMarkers = Object.fromEntries(Object.entries(this.M).map(([k, p]) => [k, p.clone().applyMatrix4(inv).toArray().map((x) => +x.toFixed(5))]));
    this.model.rigMarkerRadii = { ...this.radii };
    this.ed.app.commit('Puntos del esqueleto');
  }

  _clear() {
    if (this.tc) { this.tc.detach(); const h = this.tc.getHelper ? this.tc.getHelper() : this.tc; h.parent?.remove(h); this.tc.dispose(); this.tc = null; }
    if (this.group) { this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); this.group.parent?.remove(this.group); this.group = null; }
    this.spheres = null;
    this.halo = null;
    this.coverage = null;
    this.coverageCount = 0;
  }

  stop(rebuild = true) {
    this.active = false;
    this.sel = null;
    this._clear();
    this.ed.orbit.enabled = true;
    if (rebuild) { this._poseForRig(false); this.ed.buildPreview(); }
    this.ed.renderRight();
  }

  // la vista previa se ha rehecho estando en modo huesos: seguimos enseñando la guía sobre el rig nuevo.
  onPreview() { if (this.active) { this._poseForRig(false); this.pts = worldVertices(this.ed.rig.root); this._build(); if (this.sel) this._coverage(); } }

  async generate() {
    const ed = this.ed, m = this.model;
    this._save();
    let made = null;
    await withLoading('Generando huesos', async (L) => {
      try {
        await L.step('Creando el esqueleto…', 0.1);
        const { buffer } = await autoRig(ed.rig.root, this.space, this.M, { facing: this.facing, radii: this.radii, onStep: (t, k) => L.step(t, k) });
        const src = m;
        made = await ed.importBuffer({ name: src.name + ' (con huesos)', ext: 'glb', buffer }, L);
        if (made) {
          made.kind = 'character';
          made.scale = src.scale; if (src.scaleXYZ) made.scaleXYZ = [...src.scaleXYZ];
          made.rigFrom = src.id;
          ed.app.commit('Generar huesos');
        }
      } catch (e) {
        ed.app.log('No se pudieron generar los huesos: ' + e.message, 'error');
        ed.app.toast('No se pudieron generar los huesos');
        console.error(e);
      }
      await L.step('Listo', 1);
    });
    this.active = false;
    this.sel = null;
    this._clear();
    ed.orbit.enabled = true;
    if (made) ed.app.toast('Modelo con huesos creado: añádele animaciones de Mixamo (Importar animaciones)');
    ed.refresh();
  }

  section(m, data) {
    let skinned = false;
    data?.template.traverse((o) => { if (o.isSkinnedMesh) skinned = true; });
    if (!this.active) {
      return section('🦴 Generar huesos', help("**Generar huesos**\nSección de configuración: Generar huesos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/autorigui-generar-huesos.gif"),
        hint(skinned ? 'Este modelo ya tiene huesos. Puedes generar unos nuevos (se crea una copia «con huesos», el original no cambia).' : 'Este modelo no tiene huesos. Coloca los puntos del cuerpo y se crea el esqueleto (con los nombres de Mixamo) y los pesos de la piel, como en Mixamo.'),
        button('🦴 Colocar puntos del cuerpo', () => this.start(), 'primary block'),
        hint('Mejor con el modelo de pie, mirando de frente, con los brazos abiertos (en T o en A).'));
    }
    const list = el('div', { class: 'btn-row', style: { flexWrap: 'wrap' } }, ...RIG_MARKERS.filter((mk) => !this.sym || mk.side >= 0).map((mk) => {
      const b = button('', () => this.select(mk.id), 'small' + (this.sel === mk.id || (this.sym && this.sel === mirrorId(mk.id)) ? ' active' : ''));
      b.append(el('span', { style: { display: 'inline-block', width: '9px', height: '9px', borderRadius: '50%', background: COL[mk.side], marginRight: '5px' } }), this.sym && mk.side ? mk.name.replace(' izq.', '') : mk.name);
      return b;
    }));
    const selMk = RIG_MARKERS.find((mk) => mk.id === this.sel);
    const r0 = markerRadius(this.radii, this.sel || 'head');
    const reach = selMk ? [
      row('Alcance de ' + (this.sym && selMk.side ? selMk.name.replace(' izq.', '') : selMk.name),
        slider(r0, (v, done) => this._setRadius(v, done), { min: 0.15, max: 8, step: 0.05 }),
        num(r0, (v) => this._setRadius(v, true), { min: 0.15, max: 8, step: 0.05 })),
      hint('La bola alámbrica y los puntos verdes muestran qué mueve este punto (~' + this.coverageCount + ' vértices). Hazla más pequeña para que no coja otras partes o más grande para ampliarla.'),
    ] : [hint('Selecciona un punto para ver y ajustar su alcance (la bola alámbrica y los puntos verdes).')];
    return section('🦴 Generar huesos', help("**Generar huesos**\nSección de configuración: Generar huesos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/autorigui-generar-huesos.gif"),
      hint('Pincha un punto (o elígelo abajo) y muévelo con las flechas del gizmo hasta su sitio: amarillo = centro, azul = izquierda del personaje, rojo = derecha. Con simetría, al mover uno se mueve también el del otro lado.'),
      list,
      ...reach,
      row('', check(this.sym, (v) => { this.sym = v; this.ed.renderRight(); }, 'Simetría (izquierda = derecha)')),
      row('El modelo mira', el('div', { class: 'btn-row' },
        button('Hacia delante (+Z)', () => { this.facing = 1; this.model.rigFacing = 1; this.auto(); this.front(); this._save(); this.ed.renderRight(); }, 'small' + (this.facing > 0 ? ' active' : '')),
        button('Hacia atrás (−Z)', () => { this.facing = -1; this.model.rigFacing = -1; this.auto(); this.front(); this._save(); this.ed.renderRight(); }, 'small' + (this.facing < 0 ? ' active' : '')))),
      hint('Se detecta solo (por los pies). Azul siempre es la izquierda del personaje. Si el modelo mira hacia atrás, el modelo nuevo sale girado mirando hacia delante.'),
      el('div', { class: 'btn-row' },
        button('✨ Colocar solos', () => { this.auto(); this._save(); }, 'small'),
        button('↔ Centrar en el cuerpo', () => { centerDepth(this.ed.rig.root, this.M); this._sync(); this._save(); }, 'small'),
        button('👁 De frente', () => this.front(), 'small'),
        button('👁 De lado', () => { const ed = this.ed, H = this.H; ed.orbit.target.set(this.cx, this.cy ?? H * 0.5, this.cz ?? 0); ed.camera.position.set(this.cx + H * 2.4, (this.cy ?? H * 0.5) + H * 0.05, this.cz ?? 0); ed.orbit.update(); }, 'small')),
      hint('«Centrar en el cuerpo» pone cada punto en el medio del grosor del cuerpo (como hace Mixamo). Revisa de lado que las rodillas, codos y tobillos quedan dentro.'),
      el('div', { class: 'btn-row' },
        button('✅ Generar esqueleto', () => this.generate(), 'small primary'),
        button('Cancelar', () => this.stop(), 'small')));
  }
}
