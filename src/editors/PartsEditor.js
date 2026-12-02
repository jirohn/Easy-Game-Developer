// 🧩 Parts: catálogo de piezas modulares editables (shapes, cutters, partículas)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { BUILD_MATERIALS } from '../engine/BuildSystem.js';
import { TEXTURE_PRESETS } from '../engine/PrefabSystem.js';
import { AssetStore } from '../engine/AssetStore.js';
import {
  PART_SHAPES, newPart, newShape, newEmitter, defaultParts, newVariant,
  ensureProjectParts, syncBuildCatalog, buildPartObject, createPartEmitters,
  applyPartModelToObject, applyPreset, resolvePart, pickVariant, shapeGeometry, isDecorShape,
  splitPart,
} from '../engine/PartSystem.js';
import { bakeMesh, selectFaceRegion, extrudeMeshFace } from '../engine/ShapeEdit.js';
import { modelSection, fitRows } from '../ui/ModelPicker.js';
import { materialLayersPanel } from '../ui/MaterialLayersPanel.js';
import { particlePanel } from '../ui/ParticlePanel.js';
import { el, section, row, button, hint, text, num, select, check, vec3, color, slider, listItem, clear, help } from '../ui/ui.js';
import { clone, DEG, round, disposeObject, uid } from '../engine/utils.js';

export class PartsEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14171d);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
    this.camera.position.set(6, 5, 8);
    this.selectedId = null;
    this.shapeId = null;
    this.variantId = null;   // variante que se está editando (null = pieza base)
    this.filter = '';
    this.showCutters = true;
    this.showHelpers = true;
    this.particlePreview = false;
    this.renderModes = false;
    this.lastRev = -1;
    this.active = false;
    this.editMesh = false;      // modo «seleccionar cara y extrudir»
    this.faceSel = null;        // índices de las caras seleccionadas en s.mesh.f
    this.extrudeDepth = 0.25;
  }

  get project() { return this.app.project; }
  get parts() { return ensureProjectParts(this.project); }
  get part() { return this.parts.find((p) => p.id === this.selectedId); }
  get variant() { return this.part?.variants?.find((v) => v.id === this.variantId); }
  // Lista de shapes que se está editando. Al entrar en una variante que aún no
  // tiene shapes propias, se copian las de la base: así editar/cortar/borrar
  // shapes nunca modifica la pieza original por accidente.
  get shapes() { return this.ensureVariantShapes(); }
  get shape() { return this.shapes?.find((s) => s.id === this.shapeId); }

  ensureVariantShapes() {
    if (!this.part) return null;
    if (!this.variant) return this.part.shapes;
    if (!this.variant.shapes?.length) this.variant.shapes = clone(this.part.shapes || []);
    return this.variant.shapes;
  }

  init() {
    const canvas = this.app.engine.canvas;
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    this.orbit.target.set(0, 1.5, 0);
    this.tc = new TransformControls(this.camera, canvas);
    this.tc.enabled = false;
    this.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.tc.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value && this.active;
      if (e.value) {
        const s = this.shape, m = this.shapeMeshes?.get(s?.id);
        if (m) this._baseSize = [...s.size];
      } else if (this._baseSize) {
        this._baseSize = null;
        this.app.commit('Mover shape');
        this.rebuildPreview();
        this.renderRight();
      }
    });
    this.tc.addEventListener('objectChange', () => {
      const s = this.shape, m = this.shapeMeshes?.get(s?.id);
      if (!s || !m) return;
      s.pos = m.position.toArray().map((v) => round(v, 3));
      s.rot = [m.rotation.x, m.rotation.y, m.rotation.z].map((v) => round(v / DEG, 1));
      if (this._baseSize) s.size = this._baseSize.map((v, i) => round(v * m.scale.getComponent(i), 3));
      this.rebuildInspectorFields();
    });
    this._orbitButtons = { ...this.orbit.mouseButtons };
    this._ray = new THREE.Raycaster();
    // Selección de caras: se intercepta en captura para que el orbit no gire al
    // hacer clic sobre la malla mientras se está editando.
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active || !this.editMesh || e.button !== 0) return;
      const s = this.shape, m = this.shapeMeshes?.get(s?.id);
      if (!s?.mesh?.f?.length || !m?.isMesh) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      this._ray.setFromCamera(this.app.engine.pointer(e), this.camera);
      const hit = this._ray.intersectObject(m, false)[0];
      if (hit?.faceIndex !== undefined) this.selectFace(hit.faceIndex);
    }, true);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x4a5060, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(4, 8, 6);
    this.scene.add(sun);
    this.grid = new THREE.GridHelper(40, 40, 0x555c66, 0x303640);
    this.scene.add(this.grid);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.inited = true;
  }

  activate() {
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.app.engine.setView(this);
    if (this.lastRev !== this.app.rev || !this.selectedId || !this.emitters?.length) this.refresh();
    this.renderPanels();
  }

  deactivate() {
    if (this.editMesh) this.exitEditMesh(true);
    this.active = false;
    this.orbit.enabled = false;
    if (this.tc) this.tc.detach();
    this.clearEmitters();
  }

  update(dt) {
    this.orbit.update();
    for (const e of this.emitters || []) e.update(dt || 0.016);
  }

  clearEmitters() {
    for (const e of this.emitters || []) e.dispose();
    this.emitters = [];
  }

  applyParticleHelpers() {
    const show = this.showHelpers && !this.particlePreview;
    for (const e of this.emitters || []) e.setHelperVisible(show);
  }

  refresh() {
    this.lastRev = this.app.rev;
    syncBuildCatalog(this.parts);
    if (!this.part) this.selectedId = this.parts[0]?.id || null;
    if (this.variant) this.ensureVariantShapes();
    this.rebuildPreview();
  }

  rebuildPreview() {
    if (!this.group) return;
    this.tc?.detach();
    this._clearFaceOverlay();
    this.faceSel = null;
    this.clearEmitters();
    for (const c of [...this.group.children]) { this.group.remove(c); disposeObject(c); }
    this.shapeMeshes = new Map();
    const part = this.part;
    if (!part) return;
    const view = resolvePart(part, this.variantId || '');
    // El preview usa exactamente el mismo modelo (y los mismos cutters) que la
    // escena. Los cutters se añaden aparte para que no alteren el ajuste del modelo.
    const obj = buildPartObject(view, { editor: true, showCutters: false });
    applyPartModelToObject(obj, view, this.project, { fit: 'size' });
    this.group.add(obj);
    const overlay = this.showCutters ? buildPartObject(view, { editor: true, showCutters: true, onlyCutters: true }) : null;
    if (overlay) this.group.add(overlay);
    // En los shapes de tipo modelo, el objeto que debe mover el gizmo es el
    // grupo contenedor (holder), no una malla interna: si no, al arrastrar se
    // desprendería un trozo del modelo. El holder se visita antes que sus hijos.
    for (const root of [obj, overlay]) root?.traverse((o) => {
      const id = o.userData.modelShape || o.userData.partShapeId;
      if (id && !this.shapeMeshes.has(id)) this.shapeMeshes.set(id, o);
    });
    this.emitters = createPartEmitters(obj, part, { editor: true, helper: true, helperVisible: true });
    this.applyParticleHelpers();
    const box = new THREE.Box3().setFromObject(obj);
    if (!box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      this.orbit.target.copy(c);
      const d = Math.max(4, size.length() * 1.1);
      this.camera.position.copy(c).add(new THREE.Vector3(d * 0.6, d * 0.45, d * 0.8));
      this.camera.lookAt(c);
      this.orbit.update();
    }
    const m = this.shape && this.shapeMeshes.get(this.shape.id);
    if (m && !this.editMesh) {
      this.tc.attach(m);
      this.tc.enabled = true;
      this.tc.setMode('translate');
      this.tc.setTranslationSnap(0.25);
      this.tc.setRotationSnap(15 * DEG);
      this.tc.setScaleSnap(0.25);
    }
  }

  // ---------- Edición de malla (cara → extrusión) ----------
  _cuttersFor(s) {
    return (this.shapes || []).filter((x) => x.cutter && x !== s);
  }

  bakeShape() {
    const s = this.shape;
    if (!s || s.kind === 'model') return null;
    const geo = shapeGeometry(s, this._cuttersFor(s), true);
    const data = bakeMesh(geo);
    geo.dispose();
    if (!data) { this.app.toast('No se pudo convertir la shape en malla'); return null; }
    s.mesh = data;   // los huecos de los cutters quedan horneados aquí
    return data;
  }

  enterEditMesh() {
    const s = this.shape;
    if (!s) return this.app.toast('Selecciona una shape antes de editar su malla');
    if (s.kind === 'model') return this.app.toast('Los shapes de modelo no se pueden extrudir; usa una caja o un plano');
    if (!s.mesh?.f?.length) {
      this.bakeShape();
      this.changed('Convertir shape a malla editable');
    }
    this.editMesh = true;
    this.faceSel = null;
    this.tc?.detach();
    if (this.tc) this.tc.enabled = false;
    // Botón izquierdo libre para elegir caras; derecho orbita como indica el visor.
    this.orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.rebuildPreview();
    this.renderPanels();
    this.app.toast('Modo malla: clic izquierdo elige una cara · botón derecho orbita · Intro extruye');
  }

  exitEditMesh(silent = false) {
    if (!this.editMesh) return;
    this.editMesh = false;
    this.faceSel = null;
    this._clearFaceOverlay();
    if (this._orbitButtons) this.orbit.mouseButtons = { ...this._orbitButtons };
    if (silent) return;
    this.rebuildPreview();
    this.renderPanels();
  }

  _clearFaceOverlay() {
    const s = this.shape, m = s && this.shapeMeshes?.get(s.id);
    if (!m) return;
    for (const c of [...m.children]) if (c.userData.faceOverlay) { m.remove(c); disposeObject(c); }
  }

  selectFace(faceIndex) {
    const s = this.shape;
    if (!this.editMesh || !s?.mesh?.f?.length) return;
    const region = selectFaceRegion(s.mesh, faceIndex);
    if (!region.length) return;
    this.faceSel = region;
    this._updateFaceOverlay();
    this.app.toast(`Cara seleccionada (${region.length} triángulo${region.length > 1 ? 's' : ''})`);
  }

  _updateFaceOverlay() {
    this._clearFaceOverlay();
    const s = this.shape, m = s && this.shapeMeshes?.get(s.id);
    if (!m || !s?.mesh) return;
    const pos = [], seen = new Set();
    for (const i of this.faceSel || []) {
      const f = s.mesh.f[i];
      if (!f) continue;
      for (const [a, b] of [[f[0], f[1]], [f[1], f[2]], [f[2], f[0]]]) {
        const k = a < b ? `${a},${b}` : `${b},${a}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const p = s.mesh.v[a], q = s.mesh.v[b];
        pos.push(p[0], p[1], p[2], q[0], q[1], q[2]);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x22e6ff, depthTest: false, transparent: true, opacity: 0.9 }));
    line.userData.faceOverlay = true;
    line.userData.noRenderMode = true;
    line.raycast = () => {};
    line.renderOrder = 20;
    m.add(line);
  }

  extrudeFace() {
    const s = this.shape;
    if (!this.editMesh || !s?.mesh?.f?.length) return this.app.toast('Pulsa «Editar malla» primero');
    if (!this.faceSel?.length) return this.app.toast('Haz clic en una cara del visor para seleccionarla');
    const depth = Number(this.extrudeDepth) || 0;
    if (Math.abs(depth) < 0.005) return this.app.toast('La profundidad debe ser al menos 0.005 m');
    s.mesh = extrudeMeshFace(s.mesh, this.faceSel, depth);
    this.faceSel = null;
    this.changed('Extruir cara');
    this.app.toast(`Cara extruida ${depth > 0 ? '+' : ''}${depth} m`);
  }

  restorePrimitive() {
    const s = this.shape;
    if (!s) return;
    delete s.mesh;
    this.exitEditMesh(true);
    this.changed('Restaurar forma primitiva');
  }

  // ---------- Paneles ----------
  renderPanels() {
    this.renderLeft();
    this.renderRight();
    this.renderOverlay();
  }

  renderLeft() {
    const L = clear(this.app.left);
    const search = text(this.filter, (v) => { this.filter = v; this.renderLeft(); }, { placeholder: 'Buscar pieza…', live: true });
    L.append(section('🧩 Parts', help("**Jerarquía de Parts**\nLista de todas las piezas (Parts) del proyecto.\n\n**Qué puedes hacer**\n- Crear nuevas piezas.\n- Seleccionar una pieza para editarla.\n- Organizar y revisar las piezas disponibles para construcción modular u otros usos.\n\n**Consejo**\nNombra las piezas de forma clara para identificarlas rápido cuando las uses en la escena.", "assets/hints/parts-hierarchy.gif"),
      el('div', { class: 'btn-row' },
        button('+ Nueva pieza', () => this.createPart(), 'small primary'),
        button('Restaurar originales', () => this.restoreDefaults(), 'small', 'Vuelve a crear las piezas modulares que traía el editor')),
      search));
    const list = el('div', { class: 'list', style: { maxHeight: '360px' } });
    const groups = {};
    for (const p of this.parts) {
      if (this.filter && !p.name.toLowerCase().includes(this.filter.toLowerCase())) continue;
      (groups[p.category || 'Otros'] ||= []).push(p);
    }
    for (const [cat, items] of Object.entries(groups)) {
      list.append(el('div', { class: 'section-title', style: { marginTop: '6px' } }, cat));
      for (const p of items) {
        list.append(listItem(p.name, {
          icon: p.id === this.selectedId ? '🧩' : '▦',
          active: p.id === this.selectedId,
          extra: el('span', { class: 'li-flags' }, p.variants?.length ? el('span', { class: 'tag', title: `${p.variants.length} variantes` }, '🔀' + p.variants.length) : null, p.particles?.length ? el('span', { class: 'tag' }, '✦' + p.particles.length) : null, p.shapes?.some((s) => s.cutter) ? el('span', { class: 'tag', title: 'Tiene cutters' }, '✂') : null),
          onClick: () => this.select(p.id),
        }));
      }
    }
    L.append(list);
    this.renderOverlay();
  }

  renderOverlay() {
    const o = clear(this.app.overlay);
    const s = this.shape;
    o.append(
      el('div', { class: 'tool-group' }, button(this.showCutters ? '✂ Cutters: ver' : '✂ Cutters: ocultos', () => { this.showCutters = !this.showCutters; this.rebuildPreview(); this.renderOverlay(); }, 'small')),
      s && s.kind !== 'model' ? el('div', { class: 'tool-group' }, button(this.editMesh ? '✅ Salir de malla' : '✏️ Editar malla', () => this.editMesh ? this.exitEditMesh() : this.enterEditMesh(), 'small' + (this.editMesh ? ' primary' : ''), 'Convierte la shape en malla editable: clic izquierdo elige una cara y Intro extruye')) : null,
      el('div', { class: 'tool-group' }, button('📍 Colocar en escena', () => this.placeInScene(), 'small primary'), button('🎲 Randomizar existentes', () => this.randomizeExisting(), 'small', 'Reparte las variantes entre las piezas de este tipo ya colocadas')),
      el('div', { class: 'info' }, this.editMesh
        ? 'MODO MALLA · clic izquierdo elige una cara · botón derecho orbita · Intro/F extruye · Esc sale · profundidad negativa = cavidad'
        : 'Arrastra con el botón derecho para orbitar · rueda para acercar · W/E/R: mover / girar / escalar · Supr: borrar shape · Ctrl+D: duplicar'));
  }

  select(id) {
    this.exitEditMesh(true);
    this.selectedId = id;
    this.shapeId = null;
    this.variantId = null;
    this.lastRev = -1;
    this.refresh();
    this.renderPanels();
  }

  changed(label, { preview = true, catalog = false } = {}) {
    if (catalog) syncBuildCatalog(this.parts);
    this.app.commit(label);
    if (preview) this.rebuildPreview();
    this.app.editors.scene.lastRev = -1;
    this.renderRight();
    this.renderOverlay();
  }

  createPart() {
    const p = newPart({ name: 'Nueva pieza ' + (this.parts.length + 1), category: 'custom', material: this.part?.material || 'wood', shapes: [newShape({ name: 'Cuerpo', pos: [0, 1.5, 0], size: [4, 3, 0.25] })] });
    this.parts.push(p);
    syncBuildCatalog(this.parts);
    this.app.commit('Nueva part');
    this.select(p.id);
  }

  duplicatePart() {
    const p = this.part;
    if (!p) return;
    const copy = clone(p);
    copy.id = uid('part'); copy.name = p.name + ' (copia)';
    for (const s of copy.shapes) s.id = uid('shape');
    for (const v of copy.variants || []) { v.id = uid('var'); for (const s of v.shapes || []) s.id = uid('shape'); }
    for (const e of copy.particles) e.id = uid('emit');
    this.parts.push(copy);
    syncBuildCatalog(this.parts);
    this.app.commit('Duplicar part');
    this.select(copy.id);
  }

  // Divide la pieza seleccionada en mitades y guarda cada mitad como una Part nueva.
  // La original queda intacta; el modelo/override se copia a las nuevas.
  dividePart(axes) {
    this.exitEditMesh(true);
    const p = this.part;
    if (!p) return;
    const pieces = splitPart(p, axes);
    if (!pieces.length) return this.app.toast('Esta pieza no tiene shapes que se puedan dividir');
    const inherited = this.project.modelOverrides?.['piece:' + p.id];
    for (const piece of pieces) {
      this.parts.push(piece);
      if (inherited) (this.project.modelOverrides ||= {})['piece:' + piece.id] = clone(inherited);
    }
    syncBuildCatalog(this.parts);
    this.app.commit(`Dividir «${p.name}» en ${pieces.length} Parts`);
    this.select(pieces[0].id);
    this.app.toast(`«${p.name}» dividida en ${pieces.length} Parts`);
  }

  deletePart() {
    const p = this.part;
    if (!p) return;
    this.exitEditMesh(true);
    if (this.parts.length <= 1) return this.app.toast('Debe quedar al menos una pieza');
    this.parts.splice(this.parts.indexOf(p), 1);
    this.app.commit('Borrar part');
    this.selectedId = this.parts[0]?.id;
    this.shapeId = null;
    this.refresh();
    this.renderPanels();
  }

  restoreDefaults() {
    this.exitEditMesh(true);
    const keep = this.parts.filter((p) => p.category === 'custom');
    // conserva las capas de material pintadas sobre las piezas originales al restaurarlas
    const defaults = defaultParts();
    const prevById = new Map(this.parts.map((p) => [p.id, p]));
    for (const d of defaults) {
      const prev = prevById.get(d.id);
      if (prev?.layers?.length) d.layers = clone(prev.layers);
    }
    this.app.project.parts = [...defaults, ...keep];
    syncBuildCatalog(this.parts);
    this.app.commit('Restaurar piezas originales');
    this.selectedId = this.parts[0]?.id;
    this.refresh();
    this.renderPanels();
  }

  async placeInScene() {
    const p = this.part;
    if (!p) return;
    syncBuildCatalog(this.parts);
    const ed = this.app.editors.scene;
    await this.app.switchTab('scene');
    ed.buildMat = p.material;
    ed.addBuild(p.id, p.id, this.variantId || undefined);
    this.app.toast(`«${p.name}»${this.variant ? ` (${this.variant.name})` : ''} colocada en la escena`);
  }

  applyToExisting() {
    const p = this.part;
    if (!p) return;
    let n = 0;
    for (const ent of this.project.entities) {
      if (ent.type !== 'build' || ent.piece !== p.id) continue;
      ent.material = p.material;
      ent.breakable = p.breakable;
      ent.props.health = p.hp;
      ent.partId = p.id; // a partir de aquí la geometría la define esta part
      ent.variant = '';  // la variante anterior podía pertenecer a otra definición
      n++;
    }
    this.app.commit(`Aplicar «${p.name}» a ${n} piezas`);
    this.app.editors.scene.lastRev = -1;
    this.app.toast(`${n} piezas actualizadas`);
  }

  // ---------- Variantes ----------
  setVariant(id) {
    this.exitEditMesh(true);
    this.variantId = id || null;
    this.shapeId = null;
    if (this.variant) this.ensureVariantShapes();
    this.rebuildPreview();
    this.renderRight();
  }

  addVariant() {
    const p = this.part;
    if (!p) return;
    p.variants ||= [];
    const shapes = clone(p.shapes || []);
    for (const s of shapes) s.id = uid('shape');
    const v = newVariant({ name: `Variante ${p.variants.length + 1}`, shapes });
    p.variants.push(v);
    this.variantId = v.id;
    this.shapeId = shapes[0]?.id || null;
    this.changed('Nueva variante');
  }

  duplicateVariant() {
    const v = this.variant;
    if (!v) return;
    const copy = clone(v);
    copy.id = uid('var');
    copy.name = v.name + ' (copia)';
    for (const s of copy.shapes || []) s.id = uid('shape');
    this.part.variants.push(copy);
    this.variantId = copy.id;
    this.shapeId = copy.shapes[0]?.id || null;
    this.changed('Duplicar variante');
  }

  deleteVariant() {
    const v = this.variant;
    if (!v) return;
    const i = this.part.variants.indexOf(v);
    if (i >= 0) this.part.variants.splice(i, 1);
    this.variantId = null;
    this.shapeId = null;
    this.changed('Borrar variante');
  }

  // Cambia la variante de todas las piezas ya colocadas de este tipo.
  randomizeExisting() {
    const p = this.part;
    if (!p) return;
    if (!(p.variants || []).some((v) => v.active !== false)) return this.app.toast('Esta pieza aún no tiene variantes');
    const ents = this.project.entities.filter((e) => e.type === 'build' && (e.partId === p.id || (!e.partId && e.piece === p.id)));
    if (!ents.length) return this.app.toast('No hay piezas de este tipo en la escena');
    for (const e of ents) {
      e.partId = p.id;
      e.variant = pickVariant(p, e.id + uid('r'));
    }
    this.app.commit(`Variantes aleatorias en ${ents.length} piezas`);
    this.app.editors.scene.lastRev = -1;
    this.app.toast(`${ents.length} piezas actualizadas con variantes`);
  }

  renderRight() {
    const R = clear(this.app.right);
    const p = this.part;
    if (!p) { R.append(section('Inspector', help("**Inspector vacío (Parts)**\nNo hay ninguna pieza seleccionada.\n\nSelecciona una pieza en la lista de la izquierda para ver y editar sus propiedades, shapes y configuración.", "assets/hints/parts-inspector-empty.gif"), hint('Selecciona una pieza a la izquierda.'))); return; }
    this._fields = el('div');
    const general = section('📝 Pieza', help("**Propiedades de la pieza**\nConfiguración general de la pieza seleccionada.\n\n**Qué puedes editar**\n- Nombre y propiedades base de la pieza.\n- Parámetros que afectan al comportamiento general de la pieza.\n\n**Consejo**\nDefine bien las propiedades base antes de añadir muchas shapes; eso facilita mantener consistencia.", "assets/hints/parts-inspector-piece.gif"),
      row('Nombre', text(p.name, (v) => { p.name = v; this.changed('Renombrar part', { catalog: true }); })),
      row('Categoría', text(p.category || 'custom', (v) => { p.category = v; this.changed('Categoría'); })),
      row('Material', select(Object.entries(BUILD_MATERIALS).map(([k, v]) => [k, v.name]), p.material, (v) => { p.material = v; p.hp = BUILD_MATERIALS[v].hp; this.changed('Material'); })),
      row('', check(p.breakable, (v) => { p.breakable = v; this.changed('Rompible'); }, 'Rompible')),
      row('Vida', num(p.hp, (v) => { p.hp = Math.max(0, v); this.changed('Vida'); }, { step: 10, min: 0 })),
      el('div', { class: 'btn-row' },
        button('Duplicar', () => this.duplicatePart(), 'small'),
        button('Borrar', () => this.deletePart(), 'small danger'),
        button('Colocar en escena', () => this.placeInScene(), 'small primary'),
        button('Aplicar a piezas existentes', () => this.applyToExisting(), 'small')));
    this._fields.append(general);
    // capas de material de toda la pieza (también si usa un modelo 3D)
    p.layers ??= [];
    this._fields.append(materialLayersPanel({ layers: p.layers, project: this.project, changed: (label, rebuild) => {
      this.app.commit(label);
      if (rebuild) { this.rebuildPreview(); this.app.editors.scene.lastRev = -1; }
    } }));

    // Dividir la pieza en mitades: crea Parts nuevas sin tocar la original.
    this._fields.append(section('✂ Dividir la pieza', help("**Dividir una Part**\nCrea definiciones nuevas a partir de la pieza seleccionada, sin modificar la original.\n\n- **Media altura**: corta por Y y reasienta cada mitad en el suelo.\n- **Media longitud**: corta por X y centra cada mitad en la celda.\n- **Ambas**: cuatro piezas (2 × 2).\n\nShapes, cutters, partículas, variantes y modelo se copian a las nuevas Parts.", "assets/hints/parts-split.gif"),
      el('div', { class: 'btn-row' },
        button('↕ Media altura', () => this.dividePart(['height']), 'small', 'Corta por la mitad de altura y baja cada mitad al suelo'),
        button('↔ Media longitud', () => this.dividePart(['length']), 'small', 'Corta por la mitad de largo y centra cada mitad'),
        button('▣ Ambas (4 Parts)', () => this.dividePart(['height', 'length']), 'small primary', 'Divide por altura y por largo: cuatro piezas')),
      hint('La pieza original se conserva. Las nuevas aparecen en esta lista y en Escena → Parts del proyecto.')));

    // Variantes: versiones autorales de la misma pieza.
    const vs = section(`🔀 Variantes (${p.variants?.length || 0})`, help("**Variantes de la pieza**\nCada variante puede tener sus propias shapes y material. Al colocar la pieza se elige una al azar o por turnos, y se puede fijar a mano en el inspector de Escena.\n\n**Randomizar existentes**\nTras crear variantes, este botón reparte las variantes entre todas las piezas de este tipo que ya estén en la escena.", "assets/hints/parts-variants.gif"),
      row('Editando', select([['', 'Pieza base'], ...(p.variants || []).map((v) => [v.id, v.name])], this.variantId || '', (v) => this.setVariant(v))),
      row('Al colocar', select({ random: 'Al azar', cycle: 'Por turnos' }, p.variantPick || 'random', (v) => { p.variantPick = v; this.changed('Selección de variantes'); })),
      el('div', { class: 'btn-row' },
        button('+ Variante', () => this.addVariant(), 'small'),
        this.variant ? button('Duplicar', () => this.duplicateVariant(), 'small') : null,
        this.variant ? button('Borrar', () => this.deleteVariant(), 'small danger') : null,
        button('🎲 Randomizar piezas existentes', () => this.randomizeExisting(), 'small primary', 'Cambia la variante de todas las piezas de este tipo ya colocadas')),
      hint('Al seleccionar una variante sin shapes propias se copian las de la pieza base para que puedas editarlas por separado; hasta entonces usa su color y material.'));
    if (this.variant) {
      const v = this.variant;
      vs.append(
        row('Nombre', text(v.name, (val) => { v.name = val; this.changed('Renombrar variante'); })),
        row('', check(v.active !== false, (val) => { v.active = val; this.changed('Activar variante'); }, 'Disponible al colocar')),
        row('Color propio', color(v.color || BUILD_MATERIALS[p.material].color, (val, done) => { v.color = val; if (done) this.changed('Color de variante'); })),
        row('Rugosidad', slider(v.roughness ?? 0.82, (val, done) => { v.roughness = val; if (done) this.changed('Rugosidad de variante'); }, { min: 0, max: 1, step: 0.01 })),
        row('Metal', slider(v.metalness ?? (p.material === 'metal' ? 0.35 : 0.03), (val, done) => { v.metalness = val; if (done) this.changed('Metal de variante'); }, { min: 0, max: 1, step: 0.01 })),
        row('Emisión', color(v.emissive || '#000000', (val, done) => { v.emissive = val; if (done) this.changed('Emisión de variante'); })),
        row('Intensidad', slider(v.emissiveIntensity ?? 1, (val, done) => { v.emissiveIntensity = val; if (done) this.changed('Emisión de variante'); }, { min: 0, max: 4, step: 0.05 })));
    }
    this._fields.append(vs);

    // Modelo 3D en lugar de la geometría de la pieza
    this.project.modelOverrides ??= {};
    const key = 'piece:' + p.id;
    this._fields.append(modelSection(this.app, {
      own: p.model?.modelId ? p.model : null,
      inherited: this.project.modelOverrides[key]?.modelId ? this.project.modelOverrides[key] : null,
      inheritedLabel: 'piezas de este tipo',
      defFit: 'size',
      set: (ov) => {
        if (ov) { p.model = ov; this.project.modelOverrides[key] = ov; }
        else { delete p.model; delete this.project.modelOverrides[key]; }
        this.changed('Modelo de la part');
        this.app.loadModels();
      },
      setAll: null,
    }));

    // Shapes
    const shapes = section(`🔷 Jerarquía de shapes (${this.shapes?.length || 0})${this.variant ? ' · ' + this.variant.name : ''}`, help("**Jerarquía de shapes**\nLista de shapes (formas) que componen la pieza seleccionada.\n\n**Qué puedes hacer**\n- Añadir, seleccionar o eliminar shapes.\n- Organizar la estructura interna de la pieza.\n- Seleccionar una shape para editar sus propiedades en detalle.\n\n**Consejo**\nPiensa en la pieza como un conjunto de shapes simples: facilita colisiones, edición y reutilización.", "assets/hints/parts-shapes-hierarchy.gif"),
      el('div', { class: 'grid-buttons' }, Object.entries(PART_SHAPES).map(([k, v]) => button('+ ' + v, () => this.addShape(k), 'small'))));
    (this.shapes || []).forEach((s, i) => {
      shapes.append(listItem(`${s.cutter ? '✂ ' : ''}${s.name || PART_SHAPES[s.kind]}`, {
        active: s.id === this.shapeId,
        icon: s.cutter ? '✂' : s.kind === 'model' ? '🧊' : '▦',
        extra: el('span', { class: 'tag' }, `${s.size.map((v) => Math.round(v)).join('×')}`),
        onClick: () => { this.exitEditMesh(true); this.shapeId = s.id; this.rebuildPreview(); this.renderRight(); this.renderOverlay(); },
      }));
    });
    this._fields.append(shapes);

    const s = this.shape;
    if (s) {
      const se = section(`⚙️ Shape: ${s.name || PART_SHAPES[s.kind]}`, help("**Propiedades de la shape**\nAjustes de la shape seleccionada dentro de la pieza.\n\n**Qué puedes editar**\n- Tipo de shape, transformación, tamaño y propiedades visuales/físicas según corresponda.\n- Parámetros específicos de esa shape.\n\n**Consejo**\nAjusta primero la forma y transformación; después afina material y comportamiento.", "assets/hints/parts-inspector-shape.gif"),
        row('Nombre', text(s.name, (v) => { s.name = v; this.changed('Renombrar shape'); })),
        row('Tipo', select(PART_SHAPES, s.kind, (v) => {
          this.exitEditMesh(true);
          s.kind = v;
          delete s.mesh;
          this.changed('Tipo de shape');
        })),
        s.kind === 'model' ? el('div', {},
          row('Modelo', select([['', '— ningún modelo —'], ...(this.project.models || []).map((m) => [m.id, (m.kind === 'character' ? '🧍 ' : '📦 ') + m.name])], s.model?.modelId || '', (v) => {
            s.model = v ? { ...(s.model || { fit: 'size' }), modelId: v } : null;
            this.changed('Modelo del shape');
            this.app.loadModels();
          })),
          s.model?.modelId ? el('div', {}, ...fitRows(s.model, (label) => this.changed(label), 'size'))
            : hint('Elige un modelo importado en 📦 Modelos. Se verá aquí y en la escena con su textura y relieves; los cutters de la part también lo recortan.')) : null,
        row('', check(s.cutter, (v) => { s.cutter = v; this.changed(v ? 'Marcar como cutter' : 'Quitar cutter'); }, 'Cutter (recorta el hueco)')),
        row('Posición', vec3(s.pos, (v) => { s.pos = v; this.changed('Mover shape'); }, { step: 0.25 })),
        row('Tamaño', vec3(s.size, (v) => { s.size = v; this.changed('Escalar shape'); }, { step: 0.25 })),
        row('Rotación', vec3(s.rot, (v) => { s.rot = v; this.changed('Girar shape'); }, { step: 15 })),
        s.cutter ? hint('El cutter abre el hueco en todas las shapes de la pieza (cajas, planos, cilindros, rampas, modelos…): así se hacen puertas y ventanas. En rojo translúcido se ve dónde recorta.') : this.shapeLookRows(s, p),
        s.kind === 'model' ? null : el('div', {},
          row('Profundidad', num(this.extrudeDepth, (v) => { this.extrudeDepth = v; }, { step: 0.05, min: -10, max: 10 })),
          el('div', { class: 'btn-row' },
            button(this.editMesh ? '✅ Salir de malla' : '✏️ Editar malla', () => this.editMesh ? this.exitEditMesh() : this.enterEditMesh(), 'small' + (this.editMesh ? ' primary' : '')),
            button('⬆ Extruir cara', () => this.extrudeFace(), 'small primary', 'Saca o mete la cara seleccionada según la profundidad'),
            s.mesh ? button('↩ Restaurar primitiva', () => this.restorePrimitive(), 'small danger', 'Descarta la malla editada y vuelve a la forma original con sus cutters') : null),
          hint(this.editMesh
            ? `Clic izquierdo sobre una cara para elegirla${this.faceSel ? ` (${this.faceSel.length} triángulos seleccionados)` : ''}. Intro o F extruye. Esc sale.`
            : 'Convierte la primitiva y sus cutters en una malla editable: elige una cara y extrúyela para darle profundidad. Valor negativo = cavidad.')),
        el('div', { class: 'btn-row' },
          button('Subir', () => this.moveShape(-1), 'small'),
          button('Bajar', () => this.moveShape(1), 'small'),
          button('Duplicar', () => this.duplicateShape(), 'small'),
          button('Borrar', () => this.deleteShape(), 'small danger')));
      this._fields.append(se);
    }

    // Partículas profesionales: el panel escribe en la misma configuración que
    // está leyendo el preview, así que se ven los cambios sin reconstruir nada.
    this._fields.append(particlePanel(p.particles, {
      changed: (label, rebuild) => this.changed(label, { preview: !!rebuild }),
      live: (em) => { for (const e of this.emitters || []) if (e.cfg === em) e.sync(); },
      add: (preset) => this.addEmitter(preset),
      remove: (em) => {
        const i = p.particles.indexOf(em);
        if (i < 0) return;
        p.particles.splice(i, 1);
        this.changed('Quitar emisor', { preview: true });
      },
      preview: this.particlePreview,
      setPreview: (v) => { this.particlePreview = v; this.applyParticleHelpers(); this.renderRight(); },
      helpers: this.showHelpers,
      setHelpers: (v) => { this.showHelpers = v; this.applyParticleHelpers(); this.renderRight(); },
      refresh: () => this.renderRight(),
    }));
    R.append(this._fields);
  }

  rebuildInspectorFields() {
    // El gizmo ya ha escrito en los datos; solo refresca los números visibles.
    if (!this._fields) return;
    const s = this.shape;
    if (!s) return;
    for (const rowEl of this._fields.querySelectorAll('.row')) {
      const label = rowEl.querySelector('.row-label')?.textContent;
      const inputs = [...rowEl.querySelectorAll('input')];
      if (label === 'Posición' && inputs.length === 3) inputs.forEach((i, k) => { if (document.activeElement !== i) i.value = round(s.pos[k], 2); });
      if (label === 'Tamaño' && inputs.length === 3) inputs.forEach((i, k) => { if (document.activeElement !== i) i.value = round(s.size[k], 2); });
      if (label === 'Rotación' && inputs.length === 3) inputs.forEach((i, k) => { if (document.activeElement !== i) i.value = round(s.rot[k], 1); });
    }
  }

  // Aspecto propio de una shape: material, textura y color distintos de los de la pieza
  // (p. ej. el pasamanos de metal de una barandilla de madera). Los cutters también la recortan.
  shapeLookRows(s, p) {
    const imgs = Object.entries(this.project.assets || {}).filter(([, a]) => /^(png|jpe?g|webp|gif)$/i.test(a?.ext || '')).map(([id, a]) => [id, '🖼 ' + (a.name || id)]);
    const texOpts = [['', '— sin textura —'], ...Object.entries(TEXTURE_PRESETS).map(([k, v]) => [k, '🎨 ' + v]), ...imgs];
    if (s.texture && !texOpts.some(([k]) => k === s.texture)) texOpts.push([s.texture, '🔗 ' + String(s.texture).slice(0, 30)]);
    const pick = () => {
      const i = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      i.onchange = async () => {
        const f = i.files?.[0]; if (!f) return;
        const id = uid('ast');
        const buf = await f.arrayBuffer();
        await AssetStore.put(id, buf);
        this.project.assets ??= {};
        this.project.assets[id] = { name: f.name, ext: (f.name.split('.').pop() || 'png').toLowerCase(), size: buf.byteLength };
        s.texture = id;
        this.changed('Textura del shape');
        this.renderRight();
      };
      document.body.append(i); i.click(); setTimeout(() => i.remove(), 60000);
    };
    return el('div', {},
      row('Material propio', select([['', `El de la pieza (${BUILD_MATERIALS[p.material]?.name || p.material})`], ...Object.entries(BUILD_MATERIALS).map(([k, v]) => [k, v.name])], s.material || '', (v) => {
        if (v) s.material = v; else delete s.material;
        delete s.color;
        this.changed('Material del shape'); this.renderRight();
      })),
      row('Color propio', color(s.color || BUILD_MATERIALS[s.material || p.material].color, (v, done) => { s.color = v; if (done) this.changed('Color del shape'); })),
      row('Textura', select(texOpts, s.texture || '', (v) => { if (v) s.texture = v; else delete s.texture; this.changed('Textura del shape'); this.renderRight(); })),
      el('div', { class: 'btn-row' },
        button('📂 Usar una imagen…', pick, 'small', 'Elige una imagen de tu ordenador como textura de esta shape'),
        s.texture ? button('Quitar textura', () => { delete s.texture; this.changed('Quitar textura'); this.renderRight(); }, 'small') : null),
      s.texture ? (() => {
        const rp = () => (Array.isArray(s.repeat) ? s.repeat : [s.repeat || 1, s.repeat || 1]);
        return row('Escala ancho×alto', el('div', { class: 'vec2', style: { display: 'flex', gap: '4px' } },
          num(rp()[0], (v) => { s.repeat = [Math.max(0.05, v), rp()[1]]; this.changed('Escala de textura'); }, { step: 0.25, min: 0.05, max: 50 }),
          num(rp()[1], (v) => { s.repeat = [rp()[0], Math.max(0.05, v)]; this.changed('Escala de textura'); }, { step: 0.25, min: 0.05, max: 50 })));
      })() : null,
      row('Rugosidad', slider(s.roughness ?? 0.82, (v, done) => { s.roughness = v; if (done) this.changed('Rugosidad del shape'); }, { min: 0, max: 1, step: 0.01 })),
      row('Metal', slider(s.metalness ?? ((s.material || p.material) === 'metal' ? 0.35 : 0.03), (v, done) => { s.metalness = v; if (done) this.changed('Metal del shape'); }, { min: 0, max: 1, step: 0.01 })),
      row('', check(isDecorShape(s), (v) => { s.decor = v; this.changed(v ? 'Shape de adorno' : 'Shape del cuerpo'); }, 'Adorno aparte (marco, pasamanos…)')),
      hint(isDecorShape(s)
        ? 'Adorno: se ve como un objeto aparte con su propio material, textura o modelo, aunque la pieza use un modelo 3D, y no lo estira.'
        : 'Cuerpo: si la pieza usa un modelo 3D, el modelo sustituye a esta shape y se ajusta a su tamaño.'),
      row('', check(s.noCut !== true, (v) => { if (v) delete s.noCut; else s.noCut = true; this.changed(v ? 'Le afectan los cutters' : 'No le afectan los cutters'); }, 'Le afectan los cutters (huecos de puertas/ventanas)')),
      hint('Con «+ Caja», «+ Cilindro»… añades shapes para decorar la pieza: un pasamanos, un marco, un zócalo… Cada una puede tener su propio material y textura.'));
  }

  addShape(kind) {
    this.exitEditMesh(true);
    const def = PART_SHAPES[kind] ? kind : 'box';
    const s = newShape({
      kind: def, name: PART_SHAPES[def], cutter: false,
      decor: this.shapes.some((x) => !x.cutter),   // si ya hay cuerpo, lo nuevo es un adorno que se ve aparte
      pos: [0, 1.5, 0],
      size: def === 'model' ? [4, 3, 0.25] : def === 'cylinder' ? [1, 3, 1] : [2, 2, 0.5],
      model: def === 'model' ? { fit: 'size' } : null,
    });
    this.shapes.push(s);
    this.shapeId = s.id;
    this.changed('Añadir shape');
  }

  moveShape(dir) {
    const arr = this.shapes, i = arr.findIndex((s) => s.id === this.shapeId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    this.changed('Reordenar shapes');
  }

  duplicateShape() {
    const s = this.shape;
    if (!s) return;
    this.exitEditMesh(true);
    const c = clone(s); c.id = uid('shape'); c.name = s.name + ' (copia)'; c.pos = [s.pos[0] + 0.5, s.pos[1], s.pos[2]];
    this.shapes.push(c);
    this.shapeId = c.id;
    this.changed('Duplicar shape');
  }

  deleteShape() {
    const arr = this.shapes, i = arr.findIndex((s) => s.id === this.shapeId);
    if (i < 0) return;
    this.exitEditMesh(true);
    if (this.variant && arr.length <= 1) return this.app.toast('La variante debe conservar al menos una shape');
    arr.splice(i, 1);
    this.shapeId = null;
    this.changed('Borrar shape');
  }

  onKey(e) {
    if (e.ctrlKey && e.code === 'KeyD') { e.preventDefault(); return this.duplicateShape(); }
    if (e.ctrlKey || e.altKey) return;
    if (this.editMesh) {
      if (e.code === 'Enter' || e.code === 'KeyF') { e.preventDefault(); return this.extrudeFace(); }
      if (e.code === 'Escape') { e.preventDefault(); return this.exitEditMesh(); }
      return;
    }
    switch (e.code) {
      case 'KeyW': this.tc?.setMode('translate'); break;
      case 'KeyE': this.tc?.setMode('rotate'); break;
      case 'KeyR': this.tc?.setMode('scale'); break;
      case 'Delete':
      case 'Backspace': e.preventDefault(); return this.deleteShape();
      case 'Escape':
        this.shapeId = null;
        this.rebuildPreview();
        this.renderRight();
        break;
    }
  }

  addEmitter(preset) {
    const em = newEmitter();
    applyPreset(em, preset);
    this.part.particles.push(em);
    this.changed('Añadir partículas', { preview: true });
  }
}
