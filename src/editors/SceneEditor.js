// Editor 3D de escena: colocar, mover, rotar, escalar objetos y asignar micro-códigos
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Terrain } from '../engine/TerrainSystem.js';
import { setupEnvironment } from '../engine/Environment.js';
import { BUILTIN_SOUNDS } from '../engine/AudioSystem.js';
import { TEXTURE_PRESETS } from '../engine/PrefabSystem.js';
import { makeEntry, saveEntry, vehicleData, prefabData } from '../engine/Gallery.js';
import { askName, openGalleryDialog } from '../ui/GalleryDialog.js';
import { AssetStore } from '../engine/AssetStore.js';
const RAM_STEP = (v) => [0, 0.5, 1, 2, 4].reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
import { buildEntityObject, SHAPES } from '../engine/EntityFactory.js';
import { PROPS } from '../engine/PropLibrary.js';
import { createEntity, createCharacter, ENTITY_TYPES, syncBuildHealth, newGrip } from '../engine/ProjectData.js';
import { gripCurve, gripSample, gripWorld, updateGrips, applyGripIK } from '../engine/GripSystem.js';
import { buildRig, createAnimator } from '../engine/Rigs.js';
import { VEHICLE_KINDS, VEHICLE_HELP } from '../engine/VehicleSystem.js';
import { BUILD_PIECES, BUILD_MATERIALS, PREFABS, snapPiece, MODULE, fitFloorsToWalls, SPLIT_PIECES, splittable } from '../engine/BuildSystem.js';
import { StaticBatcher } from '../engine/StaticBatcher.js';
import { getGraphics } from '../engine/Graphics.js';
import { ANIM_SLOTS, overrideKeyOf, ModelCache } from '../engine/ModelSystem.js';
import { Physics, physicsOf } from '../engine/Physics.js';
import { stepDynZones, windVector } from '../engine/DynZones.js';
import { modelSection, multiModelSection } from '../ui/ModelPicker.js';
import { particlePanel } from '../ui/ParticlePanel.js';
import { applyPreset, newEmitter } from '../engine/ParticleSystem.js';
import { MIXED, mixedText, mixedNum, mixedSelect, mixedCheck, mixedColor, mixedVec3 } from '../ui/mixed.js';
import { aiGenerateObject } from '../engine/AIGenerators.js';
import { openAIDialog } from '../ui/AIDialog.js';
import { getScriptDefaults } from '../engine/ScriptSystem.js';
import { scriptParamsUI } from '../ui/ScriptParams.js';
import { clone, DEG, round, disposeObject, uid } from '../engine/utils.js';
import { ensureProjectParts, pickVariant } from '../engine/PartSystem.js';
import { PAINT_BRUSHES, PAINT_BLENDS, newPaintLayer, newStroke, applyEntityPaint, migratePaint, paintStrokeCount } from '../engine/PaintSystem.js';
import { el, section, row, button, num, text, color, check, select, vec3, listItem, clear, hint, slider, help, searchSelect } from '../ui/ui.js';
import { inspectorTabs } from '../ui/InspectorTabs.js';

export class SceneEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1000);
    this.camera.position.set(22, 20, 22);
    this.objects = new Map();
    this.selectedId = null;
    this.mode = 'translate';
    this.snap = false;
    this.filter = '';
    this.buildMat = 'wood';
    this.buildBreakable = true;
    // Relleno modular: al escalar una pieza se añaden copias en vez de estirarla.
    this.buildFill = true;
    this.buildFillDir = 'auto';
    this.prefabKey = 'house';
    this.prefabRot = 0;
    this.content = new THREE.Group();
    this.scene.add(this.content);
    this.lastRev = -1;
    // dibujo por lotes (como en el juego): junta muros, suelos y objetos estáticos
    this.batcher = null; this._batchT = 0; this._batchScans = 0;
    this.hoverId = null;
    this.tinted = new Map();
    this.showHelpers = true;
    this.particlePreview = false;
    this.gripIdx = -1;          // zona de agarre seleccionada
    this.gripPoint = -1;        // punto del rail seleccionado (-1 = punto principal)
    this.gripHelpers = new THREE.Group();
    this.scene.add(this.gripHelpers);
    // Agarres de esquina para ampliar una Part en cuadrado (X + Z a la vez).
    this.fillCorners = new THREE.Group();
    this.scene.add(this.fillCorners);
    this._cornerFill = null;
    this.gripProxy = new THREE.Object3D();
    this.scene.add(this.gripProxy);
    this.preview = null;          // personaje de prueba para ver los agarres
    this.previewGame = null;
    this.previewHandle = null;
    this.previewSelected = false;
    // Pintura de piezas: modo de trazo y ajustes de la capa activa.
    this.paintMode = false;
    this.paintBrush = 'spray';
    this.paintLayerId = '';
    this.paintSettings = { color: '#ffffff', opacity: 0.85, size: 0.9, roughness: 0.85, metalness: 0, emissive: '#000000', emissiveIntensity: 0, repeat: 1, texOffset: [0, 0], texRotation: 0, asset: '', normalMap: '', blend: 'normal' };
    this.leftTab = 'create';
    this.inspTab = 'object';
    this.multiTab = 'common';
  }

  get project() { return this.app.project; }
  entity(id = this.selectedId) { return this.project.entities.find((e) => e.id === id); }
  // selección múltiple: ids seleccionados (el último es el principal)
  get selIds() { return (this.selection ||= new Set()); }
  selectedEntities() { return this.project.entities.filter((e) => this.selIds.has(e.id)); }
  get multi() { return this.selIds.size > 1; }

  init() {
    const canvas = this.app.engine.canvas;
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    this.tc = new TransformControls(this.camera, canvas);
    this.tc.enabled = false;
    this.tcHelper = this.tc.getHelper ? this.tc.getHelper() : this.tc;
    this.scene.add(this.tcHelper);
    // pivote para mover/rotar/escalar varios objetos a la vez
    this.pivot = new THREE.Object3D();
    this.scene.add(this.pivot);
    this.tc.addEventListener('dragging-changed', (e) => {
      this._tcDragging = !!e.value;
      this.orbit.enabled = !e.value && this.active;
      const draggingTest = !!this.testShape?.mesh && this.tc.object === this.testShape.mesh;
      if (e.value && this.multi && !draggingTest) this.beginGroupDrag();
      if (e.value && !draggingTest) this.beginScaleFill();
      if (e.value && draggingTest) {
        // Sin body el gizmo manda: la física no sobrescribe el mesh mientras se arrastra.
        if (this._testPhys && this._testShapeHandle?.body) {
          try { this._testPhys.remove(this._testShapeHandle); } catch {}
        }
        this._dragged = false;
        this._scaleFill = null;
        return;
      }
      if (!e.value && this._dragged) {
        this._dragged = false;
        if (this.preview && this.tc.object === this.preview.root) this.renderInspector();
        else {
          const fill = this.finishScaleFill();
          if (fill) {
            this.app.commit(fill.created ? `Rellenar ${fill.created} Parts` : `Ajustar relleno (${fill.removed} quitadas)`);
            this.select(fill.rootId);
            if (fill.created) this.app.toast(`${fill.created} Parts añadidas`);
          } else {
            this.app.commit(this.gripIdx >= 0 ? 'Mover zona de agarre' : this.multi ? `Transformar ${this.selIds.size} objetos` : 'Transformar objeto');
            this.renderInspector();
          }
        }
      } else if (!e.value) this._scaleFill = null;
      if (!e.value && draggingTest) {
        // Reconstruir el body ya colocado, sin tocar undo (el test no es del proyecto).
        this._syncTestPhysics();
        this.renderInspector();
      }
      // Mover esfera physics preview con gizmo si está activa
      if (this.physicsPreviewSphere && e.value && this.tc.object === this.physicsPreviewSphere) {
        const pos = this.tc.object.position;
        this.movePhysicsPreviewSphere(pos.x, pos.y, pos.z);
      }
    });
    this.tc.addEventListener('objectChange', () => {
      // El shape de prueba no pertenece al proyecto: moverlo no ensucia el undo.
      if (this.testShape?.mesh && this.tc.object === this.testShape.mesh) return;
      this._dragged = true;
      if (this.preview && this.tc.object === this.preview.root) this.previewSelected = true;
      else if (this.gripIdx >= 0 && this.tc.object === this.gripProxy) this.syncGripFromGizmo();
      else if (this.multi) this.applyGroupDrag();
      else this.syncFromObject();
      this.applyScaleFillAnchor();
    });
    // rectángulo de selección por caja
    this.boxEl = el('div', { class: 'select-box' });
    document.body.append(this.boxEl);
    this.grid = new THREE.GridHelper(200, 100, 0x555555, 0x333333);
    this.grid.position.y = 0.01;
    this.grid.visible = false;
    this.scene.add(this.grid);
    // physics preview sphere: una esfera pequeña que el usuario puede mover con gizmos para ver cómo reacciona la tela
    this.physicsPreviewSphere = null;
    // TEST PHYSICS (inspector)
    this.testShape = null;        // { mesh, shape, radius, rig, physicsOn }
    this.testShapeSel = 'sphere';
    this.testRadius = 0.45;
    this.testCharId = null;
    // El shape de test arranca sin física: se activa solo si el usuario lo pide.
    this.testPhysicsOn = false;
    this.testGrabbed = false;
    this._tcDragging = false;

    let down = null;
    // en captura: antes que la cámara, para que la caja no la gire
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      down = { x: e.clientX, y: e.clientY, b: e.button, add: e.ctrlKey || e.metaKey || e.shiftKey, toggle: e.ctrlKey || e.metaKey };
      if (e.button === 0) {
        const corner = this.pickFillCorner(e);
        if (corner) {
          down.corner = corner;
          this.beginCornerFill(corner, e);
          e.stopImmediatePropagation();
          e.preventDefault();
          return;
        }
      }
      if (this.paintMode && e.button === 0) {
        down.paint = true;
        this.orbit.enabled = false;
        e.preventDefault();
        this.paintAt(e);
        return;
      }
      const boxing = e.button === 0 && this.tc.axis === null && (this.boxMode || e.shiftKey) && e.pointerType !== 'touch';
      if (boxing) { down.box = true; this.orbit.enabled = false; e.preventDefault(); window.getSelection()?.removeAllRanges(); }
    }, true);
    canvas.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      if (down?.paint) { this.paintAt(e); return; }
      if (down?.corner) { this.updateCornerFill(e); return; }
      if (down?.box) {
        const x0 = Math.min(down.x, e.clientX), y0 = Math.min(down.y, e.clientY);
        Object.assign(this.boxEl.style, { display: 'block', left: x0 + 'px', top: y0 + 'px', width: Math.abs(e.clientX - down.x) + 'px', height: Math.abs(e.clientY - down.y) + 'px' });
        return;
      }
      if (!down && !this.tc.dragging && this.tc.axis === null) this.updateHover(e);
    });
    canvas.addEventListener('pointerleave', () => this.setHover(null));
    const up = (e) => {
      if (!this.active || !down) return;
      const d = down; down = null;
      this.boxEl.style.display = 'none';
      if (d.paint) return this.endPaintStroke();
      if (d.corner) return this.endCornerFill();
      if (d.box) this.orbit.enabled = !this.tc.dragging;
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'touch' ? 12 : 4);
      if (d.box && moved) return this.boxSelect(d, e);
      if (!moved && d.b === 0 && !this.tc.dragging && this.tc.axis === null) this.pick(e, d);
    };
    canvas.addEventListener('pointerup', up);
    window.addEventListener('pointerup', (e) => { if (down?.box && e.target !== canvas) up(e); });
    this.inited = true;
  }

  // ---------- Physics Preview ----------
  // Crea una esfera pequeña que el usuario puede mover con gizmos para ver la reacción de la tela
  createPhysicsPreviewSphere() {
    if (this.physicsPreviewSphere) return;
    const geometry = new THREE.SphereGeometry(0.2, 16, 16);
    const material = new THREE.MeshStandardMaterial({ color: 0x00ff00, emissive: 0x003300, emissiveIntensity: 0.5 });
    this.physicsPreviewSphere = new THREE.Mesh(geometry, material);
    this.physicsPreviewSphere.name = 'physicsPreviewSphere';
    this.physicsPreviewSphere.castShadow = true;
    this.physicsPreviewSphere.receiveShadow = true;
    this.scene.add(this.physicsPreviewSphere);
  }

  movePhysicsPreviewSphere(x, y, z) {
    if (!this.physicsPreviewSphere) return;
    this.physicsPreviewSphere.position.set(x, y, z);
  }

  cleanupPhysicsPreview() {
    if (this.physicsPreviewSphere) {
      this.scene.remove(this.physicsPreviewSphere);
      this.physicsPreviewSphere.geometry.dispose();
      this.physicsPreviewSphere.material.dispose();
      this.physicsPreviewSphere = null;
    }
    this.physicsPreview = false;
    // Restablecer modo física del objeto seleccionado si existe
    const ent = this.entity();
    if (ent && ent.data?.physics?.type === 'dynamic') {
      // No restablecemos automáticamente, el usuario decide
    }
  }


  // ---------- TEST PHYSICS (inspector) ----------
  testPhysicsSection() {
    const shape = this.testShapeSel;
    const R = () => this.renderInspector();
    const chars = this.project.characters || [];
    const charOptions = { __default__: 'Personaje genérico', ...Object.fromEntries(chars.map((c) => [c.id, c.name || 'Personaje'])) };
    const charId = chars.some((c) => c.id === this.testCharId) ? this.testCharId : '__default__';
    const sec = section('TEST PHYSICS', { collapsible: true, open: !!this.testShape, key: 'scene:test-physics', badge: this.testShape ? (this.testPhysicsOn ? 'ON' : 'Listo') : '' }, help(
      `**Test Physics**
Prueba físicas en la escena sin lanzar el juego.

**Cómo usarlo**
- Crea un shape (esfera/cubo) o un personaje de prueba.
- Colócalo donde quieras con los gizmos (W/E/R): el objeto NO tiene física por defecto, así que puedes moverlo.
- Pulsa «⚡ Activar física» (o el check) para que empiece a caer y chocar. «⏸ Pausar física» lo deja quieto.
- Golpéalo, lánzalo o cógelo y suéltalo para probar el comportamiento.

**Qué se simula**
- Objetos con física dinámica de la escena.
- Ropa/cuerpo/pelo dinámico (DynZones) y colisiones cuando están presentes.
- El agua/mar sigue su comportamiento de escena; usa Play para la simulación completa.

**Atajos**
Espacio: golpear · Mayús+Espacio: lanzar · G: coger/soltar (si no hay test, G ajusta snap).`,
      'assets/hints/scene-test-physics.gif'
    ),
      hint('Crea el objeto de prueba, colócalo con los gizmos y activa su física solo cuando quieras probarla.'),
      row('Objeto', select({ sphere: 'Esfera', box: 'Cubo', character: 'Personaje' }, shape, (v) => { this.testShapeSel = v; R(); })),
      shape === 'character'
        ? row('Personaje', select(charOptions, charId, (v) => {
            this.testCharId = v === '__default__' ? null : v;
            if (this.testShape?.shape === 'character') this.testPhysics();
            else R();
          }))
        : row('Tamaño (m)', slider(this.testRadius, (v) => { this.testRadius = v; }, { min: 0.1, max: 2, step: 0.05 })),
      row('', check(this.testPhysicsOn, (v) => this.setTestPhysics(v), 'Física activada en la shape')),
      this.testShape ? el('div', { class: 'btn-row' },
        button(this.testPhysicsOn ? '⏸ Pausar física' : '⚡ Activar física', () => this.setTestPhysics(!this.testPhysicsOn), this.testPhysicsOn ? 'active small' : 'primary small', 'Activa o pausa la física solo del objeto de prueba'),
        button('👊 Golpear', () => this.hitTestPhysics(), 'small', 'Golpea el shape con un impulso desde la cámara (Espacio)'),
        button('🚀 Lanzar', () => this.launchTestPhysics(), 'small', 'Lanza el shape hacia delante y arriba (Mayús + Espacio)'),
        button(this.testGrabbed ? '✋ Soltar' : '✋ Coger', () => this.toggleTestGrab(), this.testGrabbed ? 'active small' : 'small', 'Coge o suelta el shape para dejarlo caer (G)')) : null,
      el('div', { class: 'btn-row' },
        button(this.testShape ? 'Cambiar test' : 'Test Physics', () => this.testPhysics(), 'primary small'),
        this.testShape ? button('Quitar test', () => this.clearPhysicsTest(), 'small danger') : null),
      hint('Sin física: W mover · E rotar · R escalar. Con física: Espacio golpea · Mayús+Espacio lanza · G coge/suelta.')
    );
    return sec;
  }

  async testPhysics() {
    this.clearPhysicsTest(false);
    // Cada shape de prueba empieza quieto y movable: la física se activa a mano.
    this.testPhysicsOn = false;
    const kind = this.testShapeSel === 'character' ? 'character' : (this.testShapeSel === 'box' ? 'box' : 'sphere');
    const target = this.orbit?.target?.clone() || new THREE.Vector3(0, 1, 0);
    if (kind === 'character') {
      const ch = this.testCharId ? (this.project.characters || []).find((c) => c.id === this.testCharId) : null;
      let rig = null;
      if (ch?.modelId) {
        const m = (this.project.models || []).find((x) => x.id === ch.modelId);
        if (m) {
          try { await ModelCache.prepare(m, this.app.getBuffer, this.project.assets); } catch (e) { this.app.log?.('Modelo de prueba: ' + e.message, 'warn'); }
        }
      }
      try {
        rig = buildRig(ch || null);
        rig.dyn?.dispose?.(); rig.dyn = null;
      } catch (e) {
        // fallback to simple capsule
      }
      if (rig?.root) {
        const root = rig.root;
        root.position.copy(target).add(new THREE.Vector3(0, 0, 0.35));
        root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) o.userData.dynCollide = true; });
        this.scene.add(root);
        root.updateMatrixWorld(true);
        this.testShape = { mesh: root, shape: 'character', radius: 0.35, rig, physicsOn: this.testPhysicsOn };
      } else {
        // fallback sphere
        const r = Math.max(0.1, Number(this.testRadius) || 0.45);
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), new THREE.MeshStandardMaterial({ color: 0xff3344, roughness: 0.45 }));
        mesh.position.copy(target).add(new THREE.Vector3(0, r + 0.1, 0.35));
        mesh.castShadow = true; mesh.userData.dynCollide = true;
        this.scene.add(mesh);
        this.testShape = { mesh, shape: 'sphere', radius: r, physicsOn: this.testPhysicsOn };
      }
    } else {
      const r = Math.max(0.1, Number(this.testRadius) || 0.45);
      const geometry = kind === 'box' ? new THREE.BoxGeometry(r * 2, r * 2, r * 2, 4, 4, 4) : new THREE.SphereGeometry(r, 24, 16);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xff3344, roughness: 0.45 }));
      mesh.position.copy(target).add(new THREE.Vector3(0, r + 0.1, 0.35));
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.dynCollide = true;
      this.scene.add(mesh);
      this.testShape = { mesh, shape: kind, radius: r, physicsOn: this.testPhysicsOn };
    }
    this._attachTestGizmo();
    this._syncTestPhysics();
    this.renderInspector();
  }

  clearPhysicsTest(rerender = true) {
    if (this._testPhysSnapshot) {
      for (const [id, s0] of this._testPhysSnapshot) {
        const obj = this.objects.get(id);
        if (obj) { obj.position.copy(s0.pos); obj.quaternion.copy(s0.quat); obj.scale.copy(s0.scl); }
      }
      this._testPhysSnapshot = null;
    }
    if (!this.testShape) {
      this.testGrabbed = false; this._tcDragging = false; this._dragged = false;
      this._testPhys = null; this._testPhysShim = null; this._testShapeHandle = null;
      if (rerender) this.renderInspector();
      return;
    }
    if (this.tc?.object === this.testShape.mesh) this.tc.detach();
    const { mesh, rig } = this.testShape;
    this.scene.remove(mesh);
    if (rig) { rig.dyn?.dispose?.(); disposeObject(mesh); }
    else { mesh.geometry?.dispose?.(); mesh.material?.dispose?.(); }
    this.testShape = null;
    this.testGrabbed = false;
    this._tcDragging = false;
    this._dragged = false;
    this._testPhys = null;
    this._testPhysShim = null;
    this._testShapeHandle = null;
    this._testPhysicsDirty = true;
    if (rerender) this.renderInspector();
  }

  _attachTestGizmo() {
    if (!this.tc || !this.testShape?.mesh) return;
    this.tc.detach();
    this.tc.setMode(this.gizmoMode || 'translate');
    this.tc.setSpace('local');
    this.tc.attach(this.testShape.mesh);
  }

  _syncTestPhysics() {
    this._testPhysicsDirty = true;
    if (this._testPhys) this._testPhys = null; // rebuild on next tick
  }

  _buildTestPhysics() {
    this._testPhys = null;
    this._testPhysShim = null;
    if (!this.testShape && !this._hasDynamicEntities()) return;
    const terrain = this.terrain;
    if (!terrain) return;
    const handles = [];
    const makeHandle = (id, object, data, type) => ({
      id, object, data, type, body: null, destroyed: false, health: 100, mass: 1,
      destroy() { this.destroyed = true; },
      damage() {},
      getBox() { return new THREE.Box3().setFromObject(this.object); },
    });

    // snapshot dynamic entity transforms once per test session
    if (!this._testPhysSnapshot) {
      this._testPhysSnapshot = new Map();
      for (const ent of (this.project.entities || [])) {
        if (ent.physics?.mode !== 'dynamic') continue;
        const obj = this.objects.get(ent.id);
        if (!obj) continue;
        this._testPhysSnapshot.set(ent.id, {
          pos: obj.position.clone(), quat: obj.quaternion.clone(), scl: obj.scale.clone(),
        });
      }
    }

    // static colliders from non-dynamic collidable scene entities
    const colliders = [];
    const meshColliders = [];
    for (const ent of (this.project.entities || [])) {
      const obj = this.objects.get(ent.id);
      if (!obj) continue;
      const dyn = ent.physics?.mode === 'dynamic';
      if (dyn) {
        const h = makeHandle(ent.id, obj, ent, ent.type || 'prop');
        handles.push(h);
      } else if (ent.collidable !== false && ent.visible !== false) {
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        if (!box.isEmpty()) colliders.push({ h: { destroyed: false, body: null }, box });
      }
    }

    // test shape as dynamic handle
    if (this.testShape?.mesh) {
      const ts = this.testShape;
      ts.mesh.updateMatrixWorld(true);
      const testEnt = {
        id: '__test_shape__',
        type: 'primitive',
        physics: ts.physicsOn ? { mode: 'dynamic', mass: ts.shape === 'box' ? Math.max(1, ts.radius * 8) : Math.max(1, ts.radius * 6), bounce: 0.2, friction: 0.6 } : { mode: 'static' },
      };
      const h = makeHandle(testEnt.id, ts.mesh, testEnt, 'primitive');
      h._testShape = true;
      handles.push(h);
      this._testShapeHandle = h;
    } else {
      this._testShapeHandle = null;
    }

    const shim = {
      terrain,
      handles,
      _colliders: colliders,
      _meshColliders: meshColliders,
      p: null,
      vehicles: null,
      time: 0,
      audio: null,
      _surfaces() { return []; },
    };
    this._testPhysShim = shim;
    try {
      this._testPhys = new Physics(shim);
      this._testPhysTime = 0;
    } catch (e) {
      console.warn('[SceneEditor] test physics init failed', e);
      this._testPhys = null;
    }
  }

  _hasDynamicEntities() {
    return (this.project.entities || []).some((e) => e.physics?.mode === 'dynamic');
  }

  _stepTestPhysics(dt) {
    if (!this.testShape) return;
    if (this._testPhysicsDirty || !this._testPhys) {
      this._testPhysicsDirty = false;
      this._buildTestPhysics();
    }
    if (!this._testPhys || !this._testPhysShim) return;
    // Mientras se arrastra o está cogido, el gizmo manda: sin body, Physics.sync() no sobrescribe el mesh.
    const held = this._tcDragging || this.testGrabbed;
    if (this.testShape && this._testShapeHandle) {
      const h = this._testShapeHandle;
      if (held) {
        if (h.body) { try { this._testPhys.remove(h); } catch {} }
        h.data.physics = { mode: 'static' };
      } else {
        const wantDyn = !!this.testShape.physicsOn;
        const isDyn = !!h.body;
        if (wantDyn && !isDyn) {
          h.data.physics = { mode: 'dynamic', mass: this.testShape.shape === 'box' ? Math.max(1, this.testShape.radius * 8) : Math.max(1, this.testShape.radius * 6), bounce: 0.2, friction: 0.6 };
          h.destroyed = false;
          try { this._testPhys.add(h, h.data.physics); } catch {}
        } else if (!wantDyn && isDyn) {
          try { this._testPhys.remove(h); } catch {}
          h.data.physics = { mode: 'static' };
        }
      }
    }
    this._testPhysShim.time = (this._testPhysShim.time || 0) + dt;
    try { this._testPhys.update(dt); } catch (e) { /* keep editor alive */ }
    // El shape arrastrado/cogido no tiene body: su transformación la controla el gizmo.

    // step DynZones for cloth/body/hair on scene models
    try {
      const Wt = this.terrain?.water;
      stepDynZones(dt, {
        wind: windVector(this.project.world, (this._testPhysShim?.time || 0)),
        waterAt: Wt?.surfaceAt ? (x, z) => Wt.surfaceAt(x, z) : null,
        groundAt: (x, z, y) => {
          const T = this.terrain;
          if (!T?.groundAt) return null;
          const gy = T.groundAt(x, z, y);
          return Number.isFinite(gy) && gy <= y + 0.05 ? gy : null;
        },
        collideRoots: [this.scene],
        camera: this.camera,
      });
    } catch (e) { /* keep editor alive */ }
  }

  // Activar/pausar la física solo del shape de prueba (nunca por defecto).
  setTestPhysics(on) {
    this.testPhysicsOn = !!on;
    if (this.testShape) {
      this.testShape.physicsOn = this.testPhysicsOn;
      if (!this.testPhysicsOn && this._testShapeHandle?.body) {
        try { this._testPhys?.remove(this._testShapeHandle); } catch {}
        this._testShapeHandle.data.physics = { mode: 'static' };
      }
      this._syncTestPhysics();
    }
    this.renderInspector();
  }

  // Asegura que el shape tiene body dinámico para golpearlo/lanzarlo.
  _ensureTestBody() {
    const ts = this.testShape;
    if (!ts || !ts.physicsOn || this._tcDragging || this.testGrabbed) return null;
    if (!this._testPhys || this._testPhysicsDirty) {
      this._testPhysicsDirty = false;
      this._buildTestPhysics();
    }
    const h = this._testShapeHandle;
    if (!h || !this._testPhys) return null;
    if (!h.body) {
      h.data.physics = {
        mode: 'dynamic',
        mass: ts.shape === 'box' ? Math.max(1, ts.radius * 8) : Math.max(1, ts.radius * 6),
        bounce: 0.2, friction: 0.6,
      };
      h.destroyed = false;
      try { this._testPhys.add(h, h.data.physics); } catch {}
    }
    return h;
  }

  // Prueba básica: golpear desde la cámara con un poco de elevación.
  hitTestPhysics() {
    const h = this._ensureTestBody();
    if (!h?.body) { this.app.toast?.('Activa primero la física del objeto de prueba'); return; }
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.y += 0.45;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0.4, -1);
    dir.normalize();
    const J = dir.multiplyScalar(Math.min(h.body.mass, 90) * 1.8);
    const point = h.body.x.clone().add(new THREE.Vector3(0, h.body.he.y * 0.35, 0));
    try { this._testPhys.impulse(h, J, point); h.body.wake(); } catch {}
  }

  // Prueba básica: lanzar hacia delante y arriba.
  launchTestPhysics() {
    const h = this._ensureTestBody();
    if (!h?.body) { this.app.toast?.('Activa primero la física del objeto de prueba'); return; }
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    dir.y = 0.7;
    dir.normalize();
    const J = dir.multiplyScalar(Math.min(h.body.mass, 120) * 3.4);
    try { this._testPhys.impulse(h, J); h.body.wake(); } catch {}
  }

  // Coger quita el body (el gizmo lo mueve); soltar lo reconstruye en su sitio.
  toggleTestGrab() {
    const ts = this.testShape;
    if (!ts) { this.app.toast?.('Crea primero el objeto de prueba'); return; }
    if (this.testGrabbed) {
      this.testGrabbed = false;
      this._syncTestPhysics();
    } else {
      this.testGrabbed = true;
      if (this._testPhys && this._testShapeHandle?.body) {
        try { this._testPhys.remove(this._testShapeHandle); } catch {}
      }
      if (!this.testPhysicsOn) this.app.toast?.('Cogido: activa la física para soltarlo y verlo caer');
      this._attachTestGizmo();
    }
    this.renderInspector();
  }

  // ---------- FinePhysics Preview ends ----------

  activate() {
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.tc.enabled = true;
    this.renderModes = true;
    this.app.engine.setView(this);
    if (this.lastRev !== this.app.rev) this.refresh();
    this.renderPanels();
    this.drawGrips();
  }

  deactivate() {
    this.active = false;
    this.batcher?.dispose(); this.batcher = null;
    if (this.boxEl) this.boxEl.style.display = 'none';
    this.orbit.enabled = false;
    this.tc.enabled = false;
    this.setHover(null);
    this.restoreSelectionTint();
    this.drawFillCorners();
    this.stopGripPreview();
    this.clearPhysicsTest(false);
  }

  update(dt) {
    this.orbit.update();
    if (this.active && this.gripIdx >= 0) this.syncGripProxy();
    if (this.preview) this.updateGripPreview(dt || 0.016);
    for (const h of this.highlights || []) h.update();
    for (const obj of this.objects?.values() || []) for (const em of obj.userData.particleEmitters || []) em.update(dt || 0.016);
    if (this.active) this._stepTestPhysics(dt || 0.016);
    this._fitFloors(dt || 0.016);
    this._flushFitBatches();
    this._updateBatching(dt || 0.016);
  }

  // Dibujo por lotes del contenido estático (muros, suelos, objetos): menos llamadas a la GPU en el editor.
  _batchHandles() {
    const byId = new Map();
    for (const e of this.project.entities) byId.set(e.id, e);
    const out = [];
    for (const [id, obj] of this.objects) {
      const ent = byId.get(id);
      if (!ent) continue;
      out.push({ type: ent.type, destroyed: false, object: obj, body: null, data: null });
    }
    return out;
  }
  _updateBatching(dt) {
    if (getGraphics().batching === false) { if (this.batcher) { this.batcher.dispose(); this.batcher = null; } return; }
    if (!this.batcher) { this.batcher = new StaticBatcher(this.scene, { types: new Set(['build', 'prop', 'primitive', 'composite', 'npc']) }); this._batchT = 0; this._batchScans = 0; }
    this._batchT -= dt;
    if (this._batchT <= 0) {
      this._batchScans++;
      this._batchT = this._batchScans < 12 ? 1 : 5;
      try { this.batcher.scan(this._batchHandles()); } catch (e) { console.warn('Lotes:', e); this.batcher.dispose(); this.batcher = null; return; }
    }
    this.batcher.update();
  }

  // Trozos de una pieza (2×2): se pueden quitar como en Fortnite. Arriba/abajo en muros; +Z/−Z en suelos y tejados.
  // Trozos de una o varias piezas a la vez (2×2). Con varias: un trozo «a rayas» está puesto solo en algunas.
  cellsEditor(target, commit) {
    const ents = Array.isArray(target) ? target : [target];
    const wallLike = SPLIT_PIECES[ents[0].piece] === 'xy';
    const cellsOf = (e) => (e.cells ? e.cells.map(Boolean) : [true, true, true, true]);
    const state = (q) => { const v = ents.map((e) => cellsOf(e)[q]); return v.every(Boolean) ? 'on' : v.some(Boolean) ? 'mixed' : 'off'; };
    const setAll = (fn, label) => {
      let skipped = 0;
      for (const e of ents) {
        const c = fn(cellsOf(e));
        if (!c.some(Boolean)) { skipped++; continue; }
        if (c.every(Boolean)) delete e.cells; else e.cells = c;
      }
      if (skipped) this.app.toast(ents.length > 1 ? `${skipped} pieza(s) se quedarían sin trozos: esas no se tocan` : 'Tiene que quedar al menos un trozo');
      if (skipped === ents.length) return;
      commit(label);
      this.renderInspector();
    };
    const cell = (q) => {
      const st = state(q);
      const bg = st === 'on' ? '#c9a46a' : st === 'mixed' ? 'repeating-linear-gradient(45deg,#c9a46a 0 5px,transparent 5px 10px)' : 'transparent';
      const b = el('button', {
        class: 'cell-btn' + (st === 'on' ? ' on' : ''),
        title: st === 'on' ? 'Quitar este trozo' : st === 'mixed' ? 'Puesto solo en algunas: pulsa para ponerlo en todas' : 'Volver a poner este trozo',
        style: `width:44px;height:${wallLike ? 34 : 44}px;border-radius:4px;border:1px solid #3a4658;cursor:pointer;background:${bg};${st === 'off' ? 'border-style:dashed;' : ''}`,
      });
      b.onclick = () => { const nv = state(q) !== 'on'; setAll((c) => { c[q] = nv; return c; }, nv ? 'Poner trozo' : 'Quitar trozo'); };
      return b;
    };
    const grid = el('div', { style: 'display:grid;grid-template-columns:44px 44px;gap:3px;padding:4px;background:#121821;border-radius:6px;width:max-content' },
      cell(2), cell(3), cell(0), cell(1));
    const keep = (qs) => () => setAll(() => [0, 1, 2, 3].map((q) => qs.includes(q)), 'Partir pieza');
    const many = ents.length > 1;
    return el('div', {},
      row((wallLike ? 'Trozos (de frente)' : 'Trozos (desde arriba, +Z arriba)') + (many ? ` · ${ents.length} piezas` : ''), grid),
      el('div', { class: 'btn-row' },
        button(wallLike ? 'Mitad de abajo' : 'Mitad −Z', keep([0, 1]), 'small'),
        button(wallLike ? 'Mitad de arriba' : 'Mitad +Z', keep([2, 3]), 'small'),
        button('Mitad izquierda', keep([0, 2]), 'small'),
        button('Mitad derecha', keep([1, 3]), 'small'),
        ents.some((e) => e.cells) ? button(many ? 'Enteras' : 'Entera', keep([0, 1, 2, 3]), 'small') : null),
      hint(many ? 'Se aplica a todas las piezas seleccionadas a la vez. A rayas: ese trozo está solo en algunas.' : 'Pulsa un trozo para quitarlo o ponerlo. Lo que queda sigue encajando en la rejilla con el resto de piezas; en suelos y tejados sirve para dejar huecos de escalera.'));
  }

  // Las paredes recortan el borde de los suelos (como un cutter). Se recalcula si se mueve, añade o borra una pieza.
  _fitFloors(dt) {
    this._fitT = (this._fitT || 0) - dt;
    if (this._fitT > 0 || !this.objects) return;
    this._fitT = 0.3;
    const list = [];
    let sig = '';
    for (const e of this.project.entities) {   // en orden de colocación: el último muro manda en las esquinas
      const o = this.objects.get(e.id);
      if (!o?.userData.buildPiece) continue;
      list.push(o);
      sig += o.id + ':' + o.position.x.toFixed(2) + ',' + o.position.y.toFixed(2) + ',' + o.position.z.toFixed(2) + ',' + o.rotation.y.toFixed(2) + ',' + o.scale.x.toFixed(2) + ',' + o.scale.y.toFixed(2) + ',' + o.scale.z.toFixed(2) + ',' + (o.visible ? 1 : 0) + ';';
    }
    if (sig === this._fitSig) return;
    this._fitSig = sig;
    try { fitFloorsToWalls(list); } catch (e) { console.warn('Suelos:', e); }
    try { this._carveTerrainUnderFloors(); } catch (e) { console.warn('Terreno bajo suelos:', e); }
    // los suelos/muros recortados cambian de geometría: los lotes que los contienen se rehacen
    // (también los que se habían recortado antes y ahora se han restaurado). Mientras se arrastra
    // se aplaza al final del arrastre para no rehacer lotes en cada fotograma.
    if (this.batcher) {
      const cutNow = new Set();
      for (const o of list) { let cut = false; o.traverse((m) => { if (m.userData?.egdFitOrig) cut = true; }); if (cut) cutNow.add(o); }
      const dirty = new Set([...(this._fitCut || []), ...cutNow]);
      this._fitCut = cutNow;
      if (!this._fitBatchDirty) this._fitBatchDirty = new Set();
      for (const o of dirty) this._fitBatchDirty.add(o);
    }
  }

  _carveTerrainUnderFloors() {
    const w = this.project.world;
    const terrain = this.terrain;
    if (!w || !terrain) return;
    const S = w.size, ts = w.tileSize, origin = -S * ts / 2;
    const covered = new Set();
    let lowered = false;
    for (const e of this.project.entities) {
      if (e.type !== 'build' || e.piece !== 'floor') continue;
      const o = this.objects?.get(e.id);
      if (!o) continue;
      o.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(o);
      const ix0 = Math.floor((box.min.x - origin) / ts);
      const ix1 = Math.floor((box.max.x - origin) / ts);
      const iz0 = Math.floor((box.min.z - origin) / ts);
      const iz1 = Math.floor((box.max.z - origin) / ts);
      const targetH = Math.round((box.min.y - 0.3) / 0.5);   // un poco por debajo del suelo
      for (let iz = Math.max(0, iz0); iz <= Math.min(S - 1, iz1); iz++) {
        for (let ix = Math.max(0, ix0); ix <= Math.min(S - 1, ix1); ix++) {
          const idx = iz * S + ix;
          covered.add(idx);
          const t = w.tiles[idx];
          if (!t) continue;
          if (t.h > targetH) { t.h = targetH; t.m = 'block'; lowered = true; }
        }
      }
    }
    // detectar cambio en la máscara de suelos
    const prev = w._floorTiles || new Set();
    let changed = covered.size !== prev.size;
    if (!changed) for (const t of covered) if (!prev.has(t)) { changed = true; break; }
    w._floorTiles = covered;
    if (!changed && !lowered) return;
    if (lowered) {
      if (terrain.rebuild) terrain.rebuild();
    } else {
      if (terrain.rebuildGrass) terrain.rebuildGrass();
    }
  }
  // Rehace los lotes de los suelos/muros recortados cuando termina el arrastre.
  _flushFitBatches() {
    const s = this._fitBatchDirty;
    if (!s?.size || this.tc?.dragging || !this.batcher) return;
    this._fitBatchDirty = null;
    for (const o of s) this.batcher.rebuildObject(o);
  }

  applyParticleHelpers() {
    const show = this.showHelpers && !this.particlePreview;
    for (const obj of this.objects?.values() || []) for (const em of obj.userData.particleEmitters || []) em.setHelperVisible(show);
  }

  // Reconstruye la escena desde los datos del proyecto
  refresh() {
    this.lastRev = this.app.rev;
    // conservar la zona de agarre que se está editando aunque un commit reconstruya la escena
    const keepId = this.selectedId, keepGrip = this.gripIdx, keepPoint = this.gripPoint;
    this.restoreSelectionTint();
    this.tc?.detach();
    this.batcher?.dispose(); this.batcher = null;   // la escena se reconstruye: el lote se vuelve a montar
    for (const c of [...this.content.children]) { this.content.remove(c); if (c !== this.terrain?.group && c !== this.env?.group) disposeObject(c); }
    this.terrain?.dispose();
    this.objects.clear();
    this.env = setupEnvironment(this.scene, this.project.world, this.content);
    this.terrain = new Terrain(this.project.world);
    this.content.add(this.terrain.group);
    for (const ent of this.project.entities) this.addObject(ent);
    this.applyParticleHelpers();
    this._testPhysSnapshot = null;
    this._testPhysicsDirty = true;
    this._testPhys = null;
    this._testPhysShim = null;
    this._testShapeHandle = null;
    for (const id of [...this.selIds]) if (!this.objects.has(id)) this.selIds.delete(id);
    if (!this.entity()) this.selectedId = null;
    const keep = this.project.entities.find((e) => e.id === keepId);
    if (this.selectedId === keepId && keep?.grips?.[keepGrip]) {
      this.gripIdx = keepGrip;
      this.gripPoint = keep.grips[keepGrip].rail?.[keepPoint] ? keepPoint : -1;
    } else { this.gripIdx = -1; this.gripPoint = -1; }
    this.attachGizmo();
    this.drawGrips();
  }

  addObject(ent) {
    const obj = buildEntityObject(ent, this.project, { editor: true, getBuffer: this.app.getBuffer });
    // Visible durante el juego = también oculto en la vista del editor, para que
    // no se pueda seleccionar con el ratón (sí desde la jerarquía de la izquierda).
    obj.visible = ent.visible !== false;
    this.content.add(obj);
    this.objects.set(ent.id, obj);
    return obj;
  }

  // Saca un objeto del lote de dibujo y lo destruye (para no dejar geometrías huérfanas en el lote).
  _destroyObject(obj) {
    this.batcher?.release(obj);
    this.content.remove(obj);
    disposeObject(obj);
  }

  rebuildObject(ent) {
    const old = this.objects.get(ent.id);
    if (old) { this.restoreSelectionTint(); this._destroyObject(old); }
    this.addObject(ent);
    this.attachGizmo();
    this.drawGrips();
  }

  attachGizmo() {
    if (!this.tc) return;
    if (this.paintMode) { this.tc.detach(); return; }
    this.updateHighlight();
    this.applySelectionTint();
    if (this.preview && this.previewSelected && this.preview.root) {
      this.tc.attach(this.preview.root);
      this.tc.setMode(this.mode);
      this.tc.setTranslationSnap(this.snap ? 0.25 : null);
      this.tc.setRotationSnap(this.snap ? 15 * DEG : null);
      this.tc.setScaleSnap(this.snap ? 0.25 : null);
      return;
    }
    const grip = this.entity()?.grips?.[this.gripIdx];
    if (grip && !this.multi && this.objects.has(this.selectedId)) {
      this.syncGripProxy();
      this.tc.attach(this.gripProxy);
      this.tc.setMode(this.mode);
      this.tc.setTranslationSnap(this.snap ? 0.25 : null);
      this.tc.setRotationSnap(null); this.tc.setScaleSnap(null);
      return;
    }
    if (this.multi) {
      // el gizmo va en el centro del grupo
      const c = new THREE.Vector3(); let n = 0;
      for (const id of this.selIds) { const o = this.objects.get(id); if (o) { c.add(o.position); n++; } }
      this.pivot.position.copy(c.divideScalar(Math.max(1, n)));
      this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1);
      this.pivot.updateMatrixWorld(true);
      this.tc.attach(this.pivot); this.tc.setMode(this.mode);
      this.tc.setTranslationSnap(this.snap ? 0.5 : null); this.tc.setRotationSnap(this.snap ? 15 * DEG : null); this.tc.setScaleSnap(this.snap ? 0.25 : null);
      return;
    }
    const obj = this.selectedId && this.objects.get(this.selectedId);
    if (obj) { this.tc.attach(obj); this.tc.setMode(this.mode); } else this.tc.detach();
    // las piezas modulares se mueven de 1 m en 1 m y giran de 90 en 90 grados
    if (this.entity()?.type === 'build') { this.tc.setTranslationSnap(1); this.tc.setRotationSnap(90 * DEG); this.tc.setScaleSnap(1); }
    else { this.tc.setTranslationSnap(this.snap ? 0.5 : null); this.tc.setRotationSnap(this.snap ? 15 * DEG : null); this.tc.setScaleSnap(this.snap ? 0.25 : null); }
  }

  // select(id)            → solo ese objeto
  // select(id, 'add')      → lo añade (Shift)
  // select(id, 'toggle')   → lo añade o lo quita (Ctrl)
  select(id, how = 'set') {
    const S = this.selIds;
    if (how === 'set') { S.clear(); if (id) S.add(id); }
    else if (id && how === 'toggle' && S.has(id)) S.delete(id);
    else if (id) { S.delete(id); S.add(id); }
    this.selectedId = how === 'set' ? id : S.has(id) ? id : [...S].pop() || null;
    this.gripIdx = -1; this.gripPoint = -1;
    this.previewSelected = false;
    this.attachGizmo();
    this.drawGrips();
    this.renderOutliner();
    this.renderInspector();
  }

  selectMany(ids, add = false) {
    if (!add) this.selIds.clear();
    for (const id of ids) { this.selIds.delete(id); this.selIds.add(id); }
    this.selectedId = [...this.selIds].pop() || null;
    this.gripIdx = -1; this.gripPoint = -1;
    this.attachGizmo();
    this.drawGrips();
    this.renderOutliner();
    this.renderInspector();
  }

  pick(e, d = {}) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    if (this.preview) {
      const hit = ray.intersectObject(this.preview.root, true)[0];
      if (hit && !d.add && !d.toggle) { this.previewSelected = true; this.attachGizmo(); this.renderInspector(); return; }
    }
    if (this.entity()?.grips?.length) {
      const marks = this.gripHelpers.children.filter((o) => o.userData.gripMark);
      const hit = ray.intersectObjects(marks, false)[0];
      if (hit && !d.add && !d.toggle) { this.selectGrip(hit.object.userData.gi, hit.object.userData.pi); return; }
    }
    if (this.testShape?.mesh) {
      const hitTest = ray.intersectObject(this.testShape.mesh, true)[0];
      if (hitTest && !d.add && !d.toggle) { this._attachTestGizmo(); return; }
    }
    const hits = ray.intersectObjects([...this.objects.values()], true);
    const how = d.toggle ? 'toggle' : d.add ? 'add' : 'set';
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.entityId) o = o.parent;
      if (o && o.visible !== false) { this.setHover(o.userData.entityId); return this.select(o.userData.entityId, how); }
    }
    if (how === 'set') { this.setHover(null); this.select(null); }
  }

  // ---------- Pintura de piezas (spray / musgo / texturas) ----------
  setPaintMode(on) {
    this.paintMode = !!on;
    if (this.orbit) {
      if (this.paintMode) {
        this._orbitRightButton = this.orbit.mouseButtons.RIGHT;
        this.orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE; // el botón derecho orbita mientras pintas
      } else if (this._orbitRightButton !== undefined) this.orbit.mouseButtons.RIGHT = this._orbitRightButton;
    }
    if (this.paintMode) { this.tc.detach(); this.restoreSelectionTint(); }
    else this.attachGizmo();
    this.orbit.enabled = this.active;
    this.renderOverlay();
    this.renderInspector();
  }

  syncPaintSettings(layer) {
    if (!layer) return;
    this.paintBrush = layer.brush;
    for (const k of Object.keys(this.paintSettings)) if (layer[k] !== undefined) this.paintSettings[k] = layer[k];
  }

  // Entra en modo pintar con el pincel de caras. Si la pieza no tiene una capa
  // de caras, se crea una; así no se mezcla con los trazos de spray o musgo.
  startFacePainting(ent = this.entity()) {
    if (!ent) { this.app.toast?.('Selecciona un objeto para pintar sus caras'); return; }
    const paint = (ent.paint ||= migratePaint({ layers: [] }));
    let layer = paint.layers.find((l) => l.brush === 'face');
    if (!layer) {
      layer = newPaintLayer({
        ...this.paintSettings,
        brush: 'face',
        name: `Caras ${paint.layers.length + 1}`,
        repeat: [1, 1],
        texOffset: [0, 0],
        texRotation: 0,
        opacity: 1,
      });
      paint.layers.push(layer);
    }
    layer.repeat = Array.isArray(layer.repeat) ? layer.repeat : [layer.repeat || 1, layer.repeat || 1];
    layer.texOffset = Array.isArray(layer.texOffset) ? layer.texOffset : [0, 0];
    layer.texRotation = Number.isFinite(layer.texRotation) ? layer.texRotation : 0;
    paint.active = this.paintLayerId = layer.id;
    this.syncPaintSettings(layer);
    this.paintBrush = 'face';
    this.paintEntId = ent.id;
    this.setPaintMode(true);
    this.app.toast?.(layer.asset ? 'Clic en una cara para aplicarle la textura' : 'Clic en una cara; sube una textura en Pintura para verla');
  }

  paintMeshes(root = null) {
    const meshes = [];
    const add = (obj) => {
      if (obj.visible === false) return;
      obj.traverse((o) => {
        if (!o.isMesh || o.userData.paintDecal || o.userData.matLayer) return;
        if (o.userData.solid === false || o.userData.particleHelper) return;
        if (!o.geometry?.attributes?.position) return;
        meshes.push(o);
      });
    };
    if (root) add(root);
    else for (const obj of this.objects.values()) add(obj);
    return meshes;
  }

  paintRay(e) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const meshes = this.paintMeshes();
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    let root = hit.object;
    while (root && !root.userData.entityId) root = root.parent;
    const ent = root && this.entity(root.userData.entityId);
    if (!ent) return null;
    const point = root.worldToLocal(hit.point.clone());
    const rel = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(root.matrixWorld).invert(), hit.object.matrixWorld);
    const normal = hit.face
      ? hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(rel)).normalize()
      : new THREE.Vector3(0, 0, 1);
    return {
      ent, mesh: hit.object, point, normal,
      shape: hit.object.userData.partShapeId || '',
      meshIndex: this.paintMeshes(root).indexOf(hit.object),
      faceIndex: Number.isInteger(hit.faceIndex) ? hit.faceIndex : undefined,
    };
  }

  paintAt(e) {
    const hit = this.paintRay(e);
    if (!hit) return;
    const { ent, mesh, point, normal, shape, meshIndex, faceIndex } = hit;
    if (this.paintBrush === 'face' && !Number.isInteger(faceIndex)) return;
    if (this.paintEntId !== ent.id) {
      this.paintEntId = ent.id;
      this.paintTouched = false;
      this.select(ent.id);
    }
    const paint = (ent.paint ||= migratePaint({ layers: [] }));
    // cada pieza recuerda su capa activa; si no hay ninguna se crea una
    let layer = paint.layers.find((l) => l.id === paint.active) || paint.layers.find((l) => l.id === this.paintLayerId) || paint.layers[paint.layers.length - 1];
    // Al pintar caras usamos (o creamos) una capa de caras, no una de spray.
    if (this.paintBrush === 'face' && layer?.brush !== 'face') layer = paint.layers.find((l) => l.brush === 'face') || null;
    if (!layer) {
      layer = this.paintBrush === 'face'
        ? newPaintLayer({ ...this.paintSettings, brush: 'face', name: `Caras ${paint.layers.length + 1}`, repeat: [1, 1], texOffset: [0, 0], texRotation: 0, opacity: 1 })
        : newPaintLayer({ ...this.paintSettings, brush: this.paintBrush, name: 'Capa 1' });
      paint.layers.push(layer);
    }
    if (paint.active !== layer.id || this.paintLayerId !== layer.id) {
      paint.active = layer.id;
      this.paintLayerId = layer.id;
      this.syncPaintSettings(layer);
      if (!this.paintTouched) this.renderInspector();
    }
    const size = Math.max(0.08, Number(layer.size) || 0.9);
    const isFace = layer.brush === 'face' && Number.isInteger(faceIndex);
    if (isFace) {
      // Una cara solo se pinta una vez por capa: al arrastrar no se duplica.
      const already = layer.strokes.some((s) => s.face === faceIndex && s.meshIndex === meshIndex && (s.shape || '') === shape);
      if (already) return;
      layer.strokes.push(newStroke(shape, point.toArray(), normal.toArray(), size, 0, { face: faceIndex, meshIndex }));
    } else {
      const last = layer.strokes[layer.strokes.length - 1];
      if (last && last.shape === shape && new THREE.Vector3().fromArray(last.pos).distanceTo(point) < size * 0.22) return;
      layer.strokes.push(newStroke(shape, point.toArray(), normal.toArray(), size, Math.round((Math.random() - 0.5) * 16)));
    }
    if (layer.strokes.length > 500) layer.strokes.shift();
    this.repaintEntity(ent);
    this.paintTouched = true;
  }

  // Regenera solo los decales del objeto (sin reconstruir toda la escena).
  repaintEntity(ent) {
    const obj = this.objects.get(ent.id);
    if (!obj) return;
    for (const c of [...obj.children]) if (c.userData.paintDecal) { obj.remove(c); disposeObject(c); }
    const p = obj.position.clone(), r = obj.rotation.clone(), s = obj.scale.clone();
    obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1);
    obj.updateMatrixWorld(true);
    applyEntityPaint(obj, ent, this.app.getBuffer);
    obj.position.copy(p); obj.rotation.copy(r); obj.scale.copy(s);
    obj.updateMatrixWorld(true);
  }

  endPaintStroke() {
    this.orbit.enabled = this.active;
    if (!this.paintTouched) return;
    this.paintTouched = false;
    this.app.commit('Pintar pieza');
    this.lastRev = this.app.rev;
    this.renderInspector();
  }

  // ---------- Zonas de agarre ----------
  gripTarget(g = this.entity()?.grips?.[this.gripIdx]) {
    if (!g) return null;
    return this.gripPoint >= 0 ? (g.rail[this.gripPoint]?.pos || null) : g.pos;
  }

  selectGrip(gi, pi = -1) {
    const g = this.entity()?.grips?.[gi];
    if (!g) return;
    this.gripIdx = gi;
    this.gripPoint = g.rail[pi] ? pi : -1;
    this.previewSelected = false;
    this.attachGizmo();
    this.drawGrips();
    this.renderInspector();
  }

  // Sincroniza el gizmo con el punto local (el punto siempre se guarda local al objeto)
  syncGripProxy() {
    const ent = this.entity(), obj = ent && this.objects.get(ent.id);
    const arr = this.gripTarget(ent?.grips?.[this.gripIdx]);
    if (!obj || !arr) return;
    obj.updateMatrixWorld(true);
    this.gripProxy.position.fromArray(arr).applyMatrix4(obj.matrixWorld);
  }

  // Marcadores alambre morados + línea curva del rail (como los railes de cámara)
  drawGrips() {
    this.drawFillCorners();
    const G = this.gripHelpers;
    for (const c of [...G.children]) { G.remove(c); c.geometry?.dispose?.(); c.material?.dispose?.(); }
    const ent = this.entity(), obj = ent && this.objects.get(ent.id);
    if (!this.active || !obj || obj.visible === false) return;
    obj.updateMatrixWorld(true);
    const mark = (p, gi, pi, sel) => {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(sel ? 0.19 : 0.14, 0),
        new THREE.MeshBasicMaterial({ color: sel ? 0xffffff : pi >= 0 ? 0xe0a0ff : 0xb06cff, wireframe: true, depthTest: false }));
      m.position.fromArray(p).applyMatrix4(obj.matrixWorld);
      m.renderOrder = 34;
      m.userData.gripMark = true; m.userData.gi = gi; m.userData.pi = pi;
      G.add(m);
    };
    for (const [i, g] of (ent.grips || []).entries()) {
      if (g.enabled === false) continue;
      mark(g.pos, i, -1, i === this.gripIdx && this.gripPoint < 0);
      const rail = g.rail || [];
      if (rail.length > 1) {
        const pts = rail.map((p) => new THREE.Vector3().fromArray(p.pos).applyMatrix4(obj.matrixWorld));
        const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(curve.getPoints(Math.max(12, pts.length * 12))),
          new THREE.LineBasicMaterial({ color: i === this.gripIdx ? 0xff9dff : 0x8a5cc8, depthTest: false, transparent: true, opacity: i === this.gripIdx ? 1 : 0.6 }));
        line.renderOrder = 33; G.add(line);
        rail.forEach((p, j) => mark(p.pos, i, j, i === this.gripIdx && this.gripPoint === j));
      }
      if (i === this.gripIdx) {
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([obj.getWorldPosition(new THREE.Vector3()), new THREE.Vector3().fromArray(g.pos).applyMatrix4(obj.matrixWorld)]),
          new THREE.LineBasicMaterial({ color: 0x8a5cc8, depthTest: false, transparent: true, opacity: 0.55 }));
        ln.renderOrder = 33; G.add(ln);
      }
    }
    this.syncGripProxy();
  }

  syncGripFromGizmo() {
    const g = this.entity()?.grips?.[this.gripIdx];
    const arr = this.gripTarget(g), obj = this.objects.get(this.selectedId);
    if (!g || !arr || !obj) return;
    obj.updateMatrixWorld(true);
    const p = obj.worldToLocal(this.gripProxy.position.clone());
    arr[0] = round(p.x, 2); arr[1] = round(p.y, 2); arr[2] = round(p.z, 2);
    this.drawGrips();
  }

  addGrip() {
    const ent = this.entity();
    if (!ent) return;
    (ent.grips ??= []).push(newGrip());
    this.gripIdx = ent.grips.length - 1; this.gripPoint = -1;
    this.app.commit('Añadir zona de agarre');
    this.attachGizmo(); this.drawGrips(); this.renderInspector();
    this.app.toast('Zona de agarre: arrastra el marcador morado con el gizmo (R/F sube y baja)');
  }

  addRailPoint() {
    const g = this.entity()?.grips?.[this.gripIdx];
    if (!g) return;
    (g.rail ??= []).push({ pos: [...(g.rail.at(-1)?.pos || g.pos)], rot: [0, 0, 0] });
    this.gripPoint = g.rail.length - 1;
    this.app.commit('Añadir punto al rail de agarre');
    this.drawGrips(); this.renderInspector();
  }

  deleteGripSelection() {
    const ent = this.entity(), g = ent?.grips?.[this.gripIdx];
    if (!g) return;
    if (this.gripPoint >= 0 && g.rail[this.gripPoint]) {
      g.rail.splice(this.gripPoint, 1);
      this.gripPoint = Math.min(this.gripPoint, g.rail.length - 1);
      this.app.commit('Quitar punto del rail');
    } else {
      ent.grips.splice(this.gripIdx, 1);
      this.gripIdx = -1; this.gripPoint = -1;
      this.app.commit('Quitar zona de agarre');
    }
    this.attachGizmo(); this.drawGrips(); this.renderInspector();
  }

  moveGripY(d) {
    const arr = this.gripTarget();
    if (!arr) return;
    arr[1] = round((arr[1] || 0) + d, 2);
    this.app.commit('Altura del agarre', false);
    this.drawGrips(); this.renderInspector();
  }

  // ---------- Preview con el personaje del jugador ----------
  previewAnimNames() {
    return Object.keys(this.preview?.anim?.clips || {});
  }

  toggleGripPreview() {
    if (this.preview) this.stopGripPreview();
    else this.startGripPreview();
  }

  startGripPreview() {
    const P = this.project;
    const ch = P.characters.find((c) => c.id === P.player?.characterId) || P.characters[0];
    if (!ch) { this.app.toast('El proyecto no tiene personaje de jugador'); return; }
    this.stopGripPreview();
    const rig = buildRig(ch);
    if (!rig?.root) { this.app.toast('No se pudo crear el personaje de preview'); return; }
    const anim = createAnimator(rig, ch);
    const names = Object.keys(anim?.clips || {});
    const animName = names.includes('idle') ? 'idle' : names[0] || '';
    this.scene.add(rig.root);
    this.preview = { rig, anim, ch, root: rig.root, animName, playing: true, key: '' };
    this.previewGame = {
      p: { pos: new THREE.Vector3(), facing: 0, height: rig.height || 1.8, climb: null },
      playerRig: rig, handles: [], _grips: new Map(), _gripUsed: new Set(),
      story: null, vehicles: null, ended: false,
    };
    this.previewHandle = { id: 'preview_grip', name: 'Preview', data: { grips: [] }, object: null, scripts: [], destroyed: false };
    this.previewGame.handles.push(this.previewHandle);
    if (animName) anim.play(animName, { force: true });
    this.previewSelected = true;
    this.placeGripPreview();
    this.renderInspector();
    this.app.toast('Preview: mueve al personaje con el gizmo. El agarre empieza cuando la mano llega al punto.');
  }

  stopGripPreview() {
    if (!this.preview) return;
    this.scene.remove(this.preview.root);
    this.preview = null;
    this.previewGame = null;
    this.previewHandle = null;
    this.previewSelected = false;
    if (this.gripIdx >= 0) this.attachGizmo();
    else this.tc?.detach();
    if (this.active) { this.renderInspector(); this.drawGrips(); }
  }

  // Coloca el personaje del jugador junto al agarre seleccionado (o delante de la cámara)
  placeGripPreview() {
    if (!this.preview) return;
    const ent = this.entity(), obj = ent && this.objects.get(ent.id);
    const g = ent?.grips?.[this.gripIdx] || ent?.grips?.[0];
    const root = this.preview.root, H = this.preview.rig.height || 1.8;
    if (g && obj) {
      const w = gripWorld(obj, g, new THREE.Vector3());
      const x = w.x + 0.85, z = w.z + 0.85;
      const ground = this.terrain?.heightAt?.(x, z);
      const y = Number.isFinite(ground) ? Math.max(ground, w.y - H * 0.62) : w.y - H * 0.62;
      root.position.set(x, y, z);
      root.rotation.y = Math.atan2(w.x - x, w.z - z);
    } else {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();
      const p = this.camera.position.clone().addScaledVector(dir, 3);
      const ground = this.terrain?.heightAt?.(p.x, p.z);
      root.position.set(p.x, Number.isFinite(ground) ? ground : 0, p.z);
      root.rotation.y = Math.atan2(-dir.x, -dir.z);
    }
    this.previewSelected = true;
    this.attachGizmo();
  }

  setPreviewAnim(name) {
    if (!this.preview) return;
    this.preview.animName = name;
    this.preview.playing = true;
    this.preview.anim.play(name, { force: true, restart: true });
    this.renderInspector();
  }

  setPreviewPlaying(on) {
    if (!this.preview) return;
    this.preview.playing = !!on;
    if (this.preview.playing && this.preview.animName) this.preview.anim.play(this.preview.animName, { restart: true });
    this.renderInspector();
  }

  restartPreviewGrip() {
    if (!this.previewGame || !this.preview) return;
    this.previewGame._grips.clear();
    this.previewGame._gripUsed.clear();
    this.preview.playing = true;
    if (this.preview.animName) this.preview.anim.play(this.preview.animName, { restart: true, force: true });
    this.previewSelected = true;
    this.attachGizmo();
    this.renderInspector();
  }

  updateGripPreview(dt) {
    const pv = this.preview;
    if (!pv) return;
    if (pv.playing) pv.anim.update(dt);
    const g = this.previewGame;
    if (!g) return;
    g.p.pos.copy(pv.root.position);
    g.p.facing = pv.root.rotation.y;
    g.p.height = pv.rig.height || 1.8;
    const ent = this.entity(), obj = ent && this.objects.get(ent.id);
    const grip = ent?.grips?.[this.gripIdx] || null;
    const grips = grip ? [grip] : (ent?.grips || []);
    this.previewHandle.data.grips = grips;
    this.previewHandle.object = obj || null;
    this.previewHandle.destroyed = !obj;
    const key = `${ent?.id || ''}|${grip?.id || ''}`;
    if (pv.key !== key) {
      pv.key = key;
      g._grips.clear();
      g._gripUsed.clear();
    }
    if (pv.playing && obj && grips.length) {
      updateGrips(g, dt);
      applyGripIK(g, dt);
    }
  }

  // Selección por caja: todo lo que tenga el centro dentro del rectángulo
  boxSelect(d, e) {
    const r = this.app.engine.canvas.getBoundingClientRect();
    const x0 = Math.min(d.x, e.clientX), x1 = Math.max(d.x, e.clientX), y0 = Math.min(d.y, e.clientY), y1 = Math.max(d.y, e.clientY);
    const ids = [], box = new THREE.Box3(), v = new THREE.Vector3();
    for (const [id, o] of this.objects) {
      if (o.visible === false) continue;
      box.setFromObject(o);
      if (box.isEmpty()) v.copy(o.position); else box.getCenter(v);
      v.project(this.camera);
      if (v.z > 1) continue;   // detrás de la cámara
      const sx = r.left + (v.x + 1) / 2 * r.width, sy = r.top + (1 - v.y) / 2 * r.height;
      if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) ids.push(id);
    }
    if (d.toggle) {
      for (const id of ids) { if (this.selIds.has(id)) this.selIds.delete(id); else this.selIds.add(id); }
      this.selectMany([], true);
    } else this.selectMany(ids, d.add);
    this.app.toast(`${this.selIds.size} objeto${this.selIds.size === 1 ? '' : 's'} seleccionado${this.selIds.size === 1 ? '' : 's'}`);
  }

  // Ratón por encima: contorno ámbar del objeto que se seleccionaría al hacer clic.
  setHover(id) {
    if (this.hoverId === id) return;
    this.hoverId = id;
    this.updateHighlight();
  }

  updateHover(e) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const hits = ray.intersectObjects([...this.objects.values()], true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.entityId) o = o.parent;
      if (o && o.visible !== false) return this.setHover(o.userData.entityId);
    }
    this.setHover(null);
  }

  // Los seleccionados se pintan de azul claro (todo el objeto, no solo la caja).
  restoreSelectionTint() {
    for (const [mesh, mat] of this.tinted) mesh.material = mat;
    this.tinted.clear();
    // devolver al lote lo que se tiñó para seleccionarlo (pierde el tint al deseleccionar)
    if (this.batcher) { for (const obj of this.objects.values()) delete obj.userData.noBatchAgain; this._batchT = 0; }
  }

  applySelectionTint() {
    this.restoreSelectionTint();
    if (!this.selectMaterial) {
      this.selectMaterial = new THREE.MeshStandardMaterial({ color: 0x9ed8ff, emissive: 0x184a70, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
      this.selectMaterial.userData.shared = true;
    }
    for (const id of this.selIds) {
      const obj = this.objects.get(id);
      if (!obj) continue;
      this.batcher?.release(obj);   // sale del lote para teñirlo de selección (vuelve al deseleccionar)
      obj.traverse((o) => {
        if (!o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh) return;
        if (o.userData.particleHelper) return; // la ayuda amarilla no se tiñe
        this.tinted.set(o, o.material);
        o.material = this.selectMaterial;
      });
    }
  }

  // Contorno del objecto bajo el ratón y de los seleccionados cuando hay varios.
  updateHighlight() {
    for (const h of this.highlights || []) { this.scene.remove(h); h.geometry.dispose(); h.material.dispose(); }
    this.highlights = [];
    const add = (o, color, order) => {
      const h = new THREE.BoxHelper(o, color);
      h.userData.target = o;
      h.material.depthTest = false; h.renderOrder = order;
      this.scene.add(h);
      this.highlights.push(h);
    };
    const hovered = this.hoverId && this.objects.get(this.hoverId);
    if (hovered && hovered.visible !== false) add(hovered, 0xffd166, 22);
    if (this.selIds.size < 2) return;
    for (const id of this.selIds) {
      const o = this.objects.get(id);
      if (o && o.visible !== false) add(o, id === this.selectedId ? 0xffb21c : 0x4fd1ff, 20);
    }
  }

  beginGroupDrag() {
    this.pivot.updateMatrixWorld(true);
    this._pivotStartInv = this.pivot.matrixWorld.clone().invert();
    this._groupStart = new Map();
    for (const id of this.selIds) { const o = this.objects.get(id); if (o) { o.updateMatrix(); this._groupStart.set(id, o.matrix.clone()); } }
  }

  applyGroupDrag() {
    if (!this._groupStart) return;
    this.pivot.updateMatrixWorld(true);
    const delta = this.pivot.matrixWorld.clone().multiply(this._pivotStartInv);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const [id, start] of this._groupStart) {
      const o = this.objects.get(id), ent = this.entity(id);
      if (!o || !ent) continue;
      m.multiplyMatrices(delta, start);
      m.decompose(o.position, q, o.scale);
      o.quaternion.copy(q);
      ent.position = o.position.toArray().map((v) => round(v));
      ent.rotation = [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => round(v / DEG, 2));
      ent.scale = o.scale.toArray().map((v) => round(v));
    }
    for (const h of this.highlights || []) h.update();
  }

  syncFromObject() {
    const ent = this.entity(), obj = this.objects.get(this.selectedId);
    if (!ent || !obj) return;
    ent.position = obj.position.toArray().map((v) => round(v));
    ent.rotation = [obj.rotation.x, obj.rotation.y, obj.rotation.z].map((v) => round(v / DEG, 2));
    ent.scale = obj.scale.toArray().map((v) => round(v));
    if (this.gripIdx >= 0) this.drawGrips();
    else this.drawFillCorners();
  }

  // Punto del terreno en el centro de la vista (para colocar objetos nuevos)
  placementPoint() {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const hit = ray.intersectObjects([...this.terrain.meshes, ...this.terrain.paths.meshes], false)[0];
    return hit ? hit.point : this.orbit.target.clone();
  }

  addEntity(type, extra = {}) {
    const p = this.placementPoint();
    const ent = createEntity(type, extra);
    // «Añadir con física»: primitivas, decorado y modelos nacen dinámicos
    if (this.addDynamic && ['primitive', 'prop', 'model', 'composite'].includes(type)) { ent.physics = { mode: 'dynamic' }; ent.collidable = true; }
    const lift = type === 'primitive' || type === 'trigger' ? ent.scale[1] / 2 : type === 'light' ? 2 : 0;
    ent.position = [round(p.x), round(p.y + lift), round(p.z)];
    if (type === 'npc' && !ent.characterId) ent.characterId = this.project.characters[0]?.id;
    if (type === 'pickup' && !ent.itemId) ent.itemId = this.project.items[0]?.id;
    this.project.entities.push(ent);
    this.addObject(ent);
    this.app.commit('Añadir ' + ent.name);
    this.select(ent.id);
  }

  // Coloca entidades traídas de la galería delante de la cámara (posiciones relativas al grupo)
  placeEntities(ents, label = 'Añadir de la galería') {
    const p = this.placementPoint();
    const ids = [];
    for (const ent of ents) {
      ent.position = [round(p.x + (ent.position?.[0] || 0)), round(p.y + (ent.position?.[1] || 0)), round(p.z + (ent.position?.[2] || 0))];
      this.project.entities.push(ent);
      this.addObject(ent);
      ids.push(ent.id);
    }
    this.app.commit(label);
    if (ids.length > 1) this.selectMany(ids); else if (ids[0]) this.select(ids[0]);
  }

  // ⭐ Guardar en la galería: un vehículo (con asientos, IK y modelo) o uno o varios objetos
  saveToGallery() {
    const ents = this.selectedEntities();
    if (!ents.length) return;
    const one = ents.length === 1 ? ents[0] : null;
    const isVeh = one?.type === 'vehicle';
    askName(isVeh ? '⭐ Guardar vehículo en la galería' : '⭐ Guardar en la galería', one ? one.name : `Grupo de ${ents.length} objetos`, async (name) => {
      const entry = isVeh ? makeEntry(this.project, 'vehicle', { ...vehicleData(this.project, one), name }, { gid: 'vehicle:' + one.id, name })
        : makeEntry(this.project, 'prefab', prefabData(ents, name), { name });
      try {
        await saveEntry(entry, (id) => AssetStore.get(id, this.project.assets?.[id]));
        this.app.toast(`«${name}» guardado en la galería: ya lo puedes usar en cualquier proyecto (🗂 Galería)`);
      } catch (e) { alert('No se pudo guardar: ' + e.message); }
    });
  }

  addBuild(piece, partId = null, variant = '') {
    const p = this.placementPoint();
    const part = partId ? (this.project.parts || []).find((x) => x.id === partId) : null;
    const ent = createEntity('build', {
      piece, partId: partId || undefined, variant: variant || (part ? pickVariant(part) : ''),
      material: part?.material || this.buildMat, breakable: part?.breakable ?? this.buildBreakable, position: snapPiece(piece, p.x, p.y, p.z, 0),
    });
    this.project.entities.push(ent);
    this.addObject(ent);
    this.app.commit('Añadir ' + ent.name);
    this.select(ent.id);
    return ent;
  }

  // ---------- Relleno modular: escalar = añadir piezas ----------
  // Un grupo de relleno es un conjunto de builds con el mismo fillGroup y una
  // celda entera (fillCell) relativa a la pieza original. Así escalar en X y
  // después en Z rellena un rectángulo completo sin estirar ninguna pieza.
  fillEnabled(ent) { return ent?.fillMode ? ent.fillMode === 'on' : this.buildFill; }
  fillDirOf(ent) { return ent?.fillDir || this.buildFillDir || 'auto'; }
  fillAxisOf(dir) {
    const a = String(dir || '').replace(/^[-+]/, '').toLowerCase();
    return a === 'y' ? 1 : a === 'z' ? 2 : 0;
  }
  fillSignOf(dir) { return String(dir || '').startsWith('-') ? -1 : 1; }
  fillAxisOfDrag(fallback = 0) {
    const a = String(this.tc?.axis || '');
    if (a.includes('X')) return 0;
    if (a.includes('Y')) return 1;
    if (a.includes('Z')) return 2;
    return fallback;
  }

  fillGroupOf(ent) {
    ent.fillGroup ||= uid('fill');
    ent.fillCell ||= [0, 0, 0];
    ent.fillName ||= ent.name;
    return this.project.entities.filter((e) => e.type === 'build' && e.fillGroup === ent.fillGroup);
  }

  fillRootOf(ent, group) {
    return group.find((e) => (e.fillCell || [0, 0, 0]).every((v) => !v)) || ent;
  }

  fillCellKey(cell) { return (cell || [0, 0, 0]).map((v) => Math.round(v)).join(','); }

  // Dirección de botón (mundo) -> eje de celda local de la pieza. Así «+X»
  // sigue siendo +X en pantalla aunque el muro esté girado 90°.
  fillWorldDirToCell(dir, root) {
    const axis = this.fillAxisOf(dir), sign = this.fillSignOf(dir);
    const rot = Math.round((root?.rotation?.[1] || 0) / 90) * 90;
    const r = rot * DEG, c = Math.cos(r), s = Math.sin(r);
    const w = [0, 0, 0]; w[axis] = sign;
    // Inversa de la rotación Y: local = R(-rot) · mundo.
    const l = [c * w[0] - s * w[2], w[1], s * w[0] + c * w[2]];
    const localAxis = l.reduce((best, v, i, a) => Math.abs(v) > Math.abs(a[best]) ? i : best, 0);
    return { axis: localAxis, sign: Math.sign(l[localAxis]) || sign };
  }

  // Desplazamiento exacto de una celda desde la posición REAL de la pieza
  // original. No se vuelve a encajar en la rejilla: si el original está medio
  // metro fuera de celda, las copias conservan ese mismo desfase.
  fillCellPosition(root, cell) {
    const [i = 0, j = 0, k = 0] = cell || [];
    const rot = root.rotation?.[1] || 0;
    const r = rot * DEG, c = Math.cos(r), s = Math.sin(r);
    const lx = i * MODULE.cell, lz = k * MODULE.cell;
    const x = root.position[0] + lx * c + lz * s;
    const y = root.position[1] + j * MODULE.height;
    const z = root.position[2] - lx * s + lz * c;
    return [round(x), round(y), round(z)];
  }

  // Separa una copia de su grupo de relleno. Al ampliar esa copia se crea un
  // grupo nuevo, así se pueden hacer formas en L sin rellenar el rectángulo
  // completo del grupo original.
  detachFillCopy(ent, commitIt = false) {
    if (!ent || ent.type !== 'build') return false;
    const group = this.fillGroupOf(ent);
    const cell = ent.fillCell || [0, 0, 0];
    if (cell.every((v) => !v)) return false;
    const root = this.fillRootOf(ent, group);
    ent.fillName ||= root.fillName || root.name || ent.name;
    ent.fillGroup = uid('fill');
    ent.fillCell = [0, 0, 0];
    ent.fillScale = [...(ent.fillScale || ent.scale || root.fillScale || [1, 1, 1])];
    if (ent.name.includes(' ×')) ent.name = ent.fillName;
    if (commitIt) {
      this.app.commit('Desvincular Part');
      this.select(ent.id);
      this.renderPanels();
      this.app.toast('Part desvinculada: ya puedes ampliarla por otro lado');
    }
    return true;
  }

  // ---------- Agarres de esquina: ampliar en cuadrado ----------
  pickFillCorner(e) {
    if (!this.active || this.paintMode || this.multi || this.gripIdx >= 0 || (this.preview && this.previewSelected)) return null;
    const ent = this.entity();
    if (!ent || ent.type !== 'build' || !this.fillEnabled(ent)) return null;
    this.fillCorners.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const hit = ray.intersectObjects(this.fillCorners.children, false)[0];
    return hit?.object?.userData?.fillCorner || null;
  }

  beginCornerFill(corner, e) {
    const ent = this.entity(corner.entId);
    const obj = ent && this.objects.get(ent.id);
    if (!obj) return;
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -corner.point[1]);
    const start = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, start)) return;
    const preview = new THREE.Box3Helper(box.clone(), 0x58d0ff);
    preview.material.depthTest = false;
    preview.renderOrder = 36;
    this.scene.add(preview);
    this._cornerFill = { entId: ent.id, sx: corner.sx, sz: corner.sz, start, box, plane, preview, n: 0 };
    this.orbit.enabled = false;
  }

  updateCornerFill(e) {
    const f = this._cornerFill;
    if (!f) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(f.plane, hit)) return;
    const dx = hit.x - f.start.x, dz = hit.z - f.start.z;
    const diagonal = (f.sx * dx + f.sz * dz) / Math.SQRT2;
    f.n = Math.max(0, Math.round(diagonal / MODULE.cell));
    const box = f.box.clone();
    if (f.sx > 0) box.max.x += f.n * MODULE.cell; else box.min.x -= f.n * MODULE.cell;
    if (f.sz > 0) box.max.z += f.n * MODULE.cell; else box.min.z -= f.n * MODULE.cell;
    f.preview.box.copy(box);
    f.preview.updateMatrixWorld(true);
  }

  endCornerFill() {
    const f = this._cornerFill;
    this._cornerFill = null;
    this.scene.remove(f.preview);
    f.preview.dispose();
    this.orbit.enabled = true;
    if (f.n > 0) this.applySquareFill(f.entId, f.sx, f.sz, f.n);
  }

  // Rellena X y Z desde la esquina elegida. La copia se desvincula primero para
  // que el cuadrado salga solo de esa Part, no de todo el grupo anterior.
  applySquareFill(entId, sx, sz, count) {
    const ent = this.entity(entId);
    if (!ent || ent.type !== 'build' || count <= 0) return null;
    this.detachFillCopy(ent);
    const dx = this.fillWorldDirToCell(sx > 0 ? 'x' : '-x', ent);
    const dz = this.fillWorldDirToCell(sz > 0 ? 'z' : '-z', ent);
    const values = (d) => Array.from({ length: count + 1 }, (_, n) => d.sign * n);
    this.fillBuild(ent, dx.axis, values(dx));
    const res = this.fillBuild(ent, dz.axis, values(dz));
    this.app.commit(`Ampliar ${count + 1}×${count + 1} Parts`);
    this.select(res.rootId);
    this.app.toast(`Ampliado a ${count + 1}×${count + 1} · ${res.created} Parts`);
    return res;
  }

  // Cuatro marcadores en las esquinas de la pieza seleccionada.
  drawFillCorners() {
    const G = this.fillCorners;
    if (!G) return;
    for (const c of [...G.children]) { G.remove(c); c.geometry?.dispose?.(); c.material?.dispose?.(); }
    if (!this.active || this.paintMode || this.multi || this.gripIdx >= 0 || (this.preview && this.previewSelected)) return;
    const ent = this.entity();
    if (!ent || ent.type !== 'build' || !this.fillEnabled(ent)) return;
    const obj = this.objects.get(ent.id);
    if (!obj || obj.visible === false) return;
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const y = box.max.y + 0.15;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const p = new THREE.Vector3(sx > 0 ? box.max.x : box.min.x, y, sz > 0 ? box.max.z : box.min.z);
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0),
        new THREE.MeshBasicMaterial({ color: 0x66e0ff, depthTest: false, transparent: true, opacity: 0.95 }));
      m.position.copy(p);
      m.renderOrder = 35;
      m.userData.fillCorner = { entId: ent.id, sx, sz, point: p.toArray() };
      G.add(m);
    }
  }

  // Fija las celdas del eje elegido a `desiredAxisValues`. Los ejes que no se
  // tocan conservan su extensión anterior (de ahí que X=3 y luego Z=3 produzca
  // un suelo 3×3).
  fillBuild(primary, axis, desiredAxisValues, baseScale = null) {
    const group = this.fillGroupOf(primary);
    const root = this.fillRootOf(primary, group);
    root.fillName ||= root.name;
    if (!root.fillScale) root.fillScale = [...(baseScale?.length ? baseScale : root.scale)];
    const scale = [...root.fillScale];
    const cells = new Map(group.map((e) => [this.fillCellKey(e.fillCell), e]));
    const vals = [[], [], []];
    for (const e of group) {
      const cell = e.fillCell || [0, 0, 0];
      for (let a = 0; a < 3; a++) vals[a].push(Math.round(cell[a] || 0));
    }
    for (let a = 0; a < 3; a++) vals[a] = [...new Set(vals[a])].length ? [...new Set(vals[a])] : [0];
    const axisValues = (desiredAxisValues || [0]).map((v) => Math.round(v));
    if (!axisValues.includes(0)) axisValues.push(0);
    vals[axis] = [...new Set(axisValues)];

    const needed = [];
    for (const x of vals[0]) for (const y of vals[1]) for (const z of vals[2]) needed.push([x, y, z]);
    const keep = new Set(needed.map((c) => this.fillCellKey(c)));
    let created = 0, removed = 0;
    for (const [key, e] of cells) {
      if (keep.has(key)) continue;
      const obj = this.objects.get(e.id);
      if (obj) { this._destroyObject(obj); this.objects.delete(e.id); }
      const i = this.project.entities.indexOf(e);
      if (i >= 0) this.project.entities.splice(i, 1);
      removed++;
    }
    for (const cell of needed) {
      const key = this.fillCellKey(cell);
      const existing = cells.get(key);
      if (existing) {
        existing.scale = [...scale];
        // Si la pieza original se ha movido, todas las copias siguen exactamente
        // el mismo desplazamiento relativo; no se quedan en su celda antigua.
        existing.position = this.fillCellPosition(root, cell);
        const obj = this.objects.get(existing.id);
        if (obj) { obj.scale.fromArray(scale); obj.position.fromArray(existing.position); }
        continue;
      }
      const copy = clone(root);
      copy.id = uid('ent');
      copy.fillGroup = root.fillGroup;
      copy.fillCell = cell;
      copy.fillScale = [...scale];
      copy.name = `${root.fillName} ×${cell[0]},${cell[1]},${cell[2]}`;
      copy.scale = [...scale];
      copy.position = this.fillCellPosition(root, cell);
      this.project.entities.push(copy);
      this.addObject(copy);
      created++;
    }
    root.scale = [...scale];
    const rootObj = this.objects.get(root.id);
    if (rootObj) rootObj.scale.fromArray(scale);
    this.renderOutliner();
    return { created, removed, rootId: root.id, group: this.project.entities.filter((e) => e.fillGroup === root.fillGroup) };
  }

  // Al empezar a escalar guardamos el estado inicial. El eje y el SIGNO salen
  // del handle agarrado (tc.pointStart), no del centro de la pieza: agarrar el
  // lateral derecho crece hacia +X, agarrar el izquierdo crece hacia −X.
  beginScaleFill() {
    this._scaleFill = null;
    if (this.mode !== 'scale' || this.gripIdx >= 0 || (this.preview && this.previewSelected)) return;
    const primary = this.entity();
    if (!primary || primary.type !== 'build' || !this.fillEnabled(primary)) return;
    const pref = this.fillDirOf(primary);
    const explicitDir = pref && pref !== 'auto' ? pref : null;
    const root0 = this.fillRootOf(primary, this.fillGroupOf(primary));
    const mapped = explicitDir ? this.fillWorldDirToCell(explicitDir, root0) : null;
    const scaleAxis = this.fillAxisOfDrag(this.fillAxisOf(pref));
    const axis = explicitDir ? mapped.axis : scaleAxis;
    let sign = explicitDir ? mapped.sign : 1;
    const q = new THREE.Quaternion();
    (this.tc?.object || this.objects.get(primary.id))?.getWorldQuaternion(q);
    q.invert();
    const local = this.tc?.pointStart?.clone().applyQuaternion(q);
    const comp = local ? [local.x, local.y, local.z][axis] : 0;
    if (Math.abs(comp) > 1e-4) sign = comp > 0 ? 1 : -1;
    const obj = this.objects.get(primary.id);
    const half = axis === 1 ? MODULE.height / 2 : MODULE.cell / 2;
    this._scaleFill = {
      primaryId: primary.id, axis, scaleAxis, sign, start: [...primary.scale],
      startPos: obj?.position.clone() || new THREE.Vector3().fromArray(primary.position),
      half, single: !this.multi && !!obj && this.tc?.object === obj,
      starts: new Map(this.selectedEntities().map((e) => {
        const o = this.objects.get(e.id);
        return [e.id, { scale: [...e.scale], position: o ? o.position.toArray() : [...e.position] }];
      })),
    };
  }

  // Durante el arrastre compensamos la posición para que el borde agarrado
  // quede fijo: TransformControls escala alrededor del centro y aquí queremos
  // que el crecimiento salga hacia el lado del handle.
  applyScaleFillAnchor() {
    const f = this._scaleFill;
    if (!f?.single) return;
    const ent = this.entity(f.primaryId), obj = this.objects.get(f.primaryId);
    if (!ent || !obj || this.tc?.object !== obj) return;
    const current = Number(obj.scale.getComponent(f.scaleAxis ?? f.axis)) || 1;
    const delta = current - (f.start[f.scaleAxis ?? f.axis] || 1);
    const dir = new THREE.Vector3(f.axis === 0 ? 1 : 0, f.axis === 1 ? 1 : 0, f.axis === 2 ? 1 : 0);
    dir.applyQuaternion(obj.getWorldQuaternion(new THREE.Quaternion()));
    obj.position.copy(f.startPos).addScaledVector(dir, delta * f.half * f.sign);
    const pos = obj.position.toArray().map((v) => round(v));
    obj.position.fromArray(pos);
    ent.position = pos;
    this.drawFillCorners();
  }

  // Al soltar, la escala del gizmo se convierte en número de piezas y se
  // devuelve la escala original: la estirada se transforma en copias.
  finishScaleFill() {
    const f = this._scaleFill;
    this._scaleFill = null;
    if (!f) return null;
    const primary = this.entity(f.primaryId);
    if (!primary || primary.type !== 'build') return null;
    const current = Number(primary.scale[f.scaleAxis ?? f.axis]) || 1;
    const target = Math.max(1, Math.round(current - (f.start[f.scaleAxis ?? f.axis] || 1) + 1));
    const desired = [];
    for (let n = 0; n < target; n++) desired.push(f.sign * n);
    // Devolver transformación antes de crear copias: el grupo se mide desde la
    // posición original, no desde la compensación visual del arrastre.
    for (const [id, st] of f.starts) {
      const e = this.entity(id);
      if (!e) continue;
      e.scale = [...st.scale];
      e.position = [...st.position];
      const obj = this.objects.get(id);
      if (obj) { obj.scale.fromArray(st.scale); obj.position.fromArray(st.position); }
    }
    // Una copia que se amplía deja de pertenecer al grupo anterior: así se
    // puede crear una L en vez de rellenar el rectángulo completo.
    this.detachFillCopy(primary);
    const res = this.fillBuild(primary, f.axis, desired, f.start);
    return res;
  }

  // Botones de relleno manual (útil para elegir el lado sin usar el gizmo).
  expandBuildManually(dir, count = 1) {
    const ent = this.entity();
    if (!ent || ent.type !== 'build') return;
    this.detachFillCopy(ent);
    const group = this.fillGroupOf(ent);
    const root = this.fillRootOf(ent, group);
    // Los botones son direcciones del mundo; se convierten al eje local de la
    // pieza para que un muro girado no se expanda hacia el lado equivocado.
    const { axis, sign } = this.fillWorldDirToCell(dir, root);
    const existing = [...new Set(group.map((e) => Math.round((e.fillCell || [0, 0, 0])[axis] || 0)))];
    const farthest = Math.max(0, ...existing.map((v) => sign * v));
    const desired = [...existing];
    for (let n = 1; n <= count; n++) desired.push(sign * (farthest + n));
    const res = this.fillBuild(ent, axis, desired, ent.scale);
    this.app.commit(`Rellenar ${res.created} Parts`);
    this.select(res.rootId);
    if (res.created) this.app.toast(`${res.created} Parts añadidas`);
  }

  clearBuildFill(ent) {
    const group = this.project.entities.filter((e) => e.type === 'build' && e.fillGroup === ent.fillGroup);
    const root = this.fillRootOf(ent, group);
    let n = 0;
    for (const e of [...group]) {
      if (e.id === root.id) continue;
      const obj = this.objects.get(e.id);
      if (obj) { this._destroyObject(obj); this.objects.delete(e.id); }
      const i = this.project.entities.indexOf(e);
      if (i >= 0) this.project.entities.splice(i, 1);
      n++;
    }
    const scale = [...(root.fillScale || [1, 1, 1])];
    delete root.fillGroup; delete root.fillCell; delete root.fillName; delete root.fillScale;
    root.scale = scale;
    const obj = this.objects.get(root.id);
    if (obj) obj.scale.fromArray(scale);
    this.app.commit(`Quitar relleno (${n} Parts)`);
    this.select(root.id);
    this.renderPanels();
  }

  addPrefab(key) {
    const p = this.placementPoint();
    const C = MODULE.cell;
    const x = Math.round(p.x / C) * C, z = Math.round(p.z / C) * C;
    let y = -Infinity;
    for (let dx = -4; dx <= 4; dx += 2) for (let dz = -4; dz <= 4; dz += 2) y = Math.max(y, this.terrain.heightAt(x + dx, z + dz));
    if (!isFinite(y)) y = 0;
    y = Math.ceil(y * 2) / 2;
    const n = this.project.entities.filter((e) => e.type === 'build').length;
    const prefix = `${PREFABS[key].name} ${n} · `;
    const specs = PREFABS[key].make(x, y, z, { rot: this.prefabRot, breakable: this.buildBreakable, name: prefix });
    let first = null;
    for (const sp of specs) {
      const ent = createEntity('build', sp);
      this.project.entities.push(ent);
      this.addObject(ent);
      first ??= ent;
    }
    this.app.commit('Colocar ' + PREFABS[key].name);
    this.select(first.id);
    this.renderLeft();
  }

  // Borra todas las piezas que comparten el prefijo del nombre (una casa entera, una torre...)
  deleteGroup(ent) {
    const prefix = ent.name.includes(' · ') ? ent.name.split(' · ')[0] + ' · ' : null;
    if (!prefix) return this.deleteSelected();
    const ids = new Set(this.project.entities.filter((e) => e.type === 'build' && e.name.startsWith(prefix)).map((e) => e.id));
    this.tc.detach();
    for (const id of ids) { const o = this.objects.get(id); if (o) { this._destroyObject(o); this.objects.delete(id); } }
    this.project.entities = this.project.entities.filter((e) => !ids.has(e.id));
    this.selectedId = null;
    this.app.commit(`Borrar construcción (${ids.size} piezas)`);
    this.renderPanels();
  }

  deleteSelected() {
    if (this.multi) {
      const ents = this.selectedEntities();
      const spawns = this.project.entities.filter((e) => e.type === 'spawn');
      let ids = new Set(ents.map((e) => e.id));
      if (spawns.every((sp) => ids.has(sp.id))) { ids.delete(spawns[0].id); this.app.toast('Se deja un punto de inicio: el juego lo necesita'); }
      this.tc.detach();
      for (const id of ids) { const o = this.objects.get(id); if (o) { this._destroyObject(o); this.objects.delete(id); } }
      this.project.entities = this.project.entities.filter((e) => !ids.has(e.id));
      this.selIds.clear(); this.selectedId = null;
      this.updateHighlight();
      this.app.commit(`Borrar ${ids.size} objetos`);
      this.renderPanels();
      return;
    }
    const ent = this.entity();
    if (!ent) return;
    if (ent.type === 'spawn' && this.project.entities.filter((e) => e.type === 'spawn').length === 1) return this.app.toast('El juego necesita un punto de inicio');
    this.project.entities = this.project.entities.filter((e) => e.id !== ent.id);
    const obj = this.objects.get(ent.id);
    this.tc.detach();
    if (obj) { this._destroyObject(obj); this.objects.delete(ent.id); }
    this.selectedId = null;
    this.selIds.clear();
    this.app.commit('Borrar ' + ent.name);
    this.renderPanels();
  }

  duplicateSelected() {
    if (this.multi) {
      const copies = this.selectedEntities().map((ent) => {
        const copy = clone(ent);
        copy.id = uid('ent');
        copy.position = [ent.position[0] + 1, ent.position[1], ent.position[2] + 1];
        this.project.entities.push(copy);
        this.addObject(copy);
        return copy.id;
      });
      this.app.commit(`Duplicar ${copies.length} objetos`);
      this.selectMany(copies);
      return;
    }
    const ent = this.entity();
    if (!ent) return;
    const copy = clone(ent);
    copy.id = uid('ent');
    copy.position = [ent.position[0] + 1, ent.position[1], ent.position[2] + 1];
    this.project.entities.push(copy);
    this.addObject(copy);
    this.app.commit('Duplicar ' + ent.name);
    this.select(copy.id);
  }

  focusSelected() {
    if (this.multi) {
      const box = new THREE.Box3();
      for (const id of this.selIds) { const o = this.objects.get(id); if (o) box.expandByObject(o); }
      if (box.isEmpty()) return;
      const c = box.getCenter(new THREE.Vector3()), r = Math.max(6, box.getSize(new THREE.Vector3()).length());
      const off = this.camera.position.clone().sub(this.orbit.target).setLength(r);
      this.orbit.target.copy(c);
      this.camera.position.copy(c).add(off);
      return;
    }
    const obj = this.objects.get(this.selectedId);
    if (!obj) return;
    const off = this.camera.position.clone().sub(this.orbit.target).setLength(8);
    this.orbit.target.copy(obj.position);
    this.camera.position.copy(obj.position).add(off);
  }

  setMode(m) { this.mode = m; this.tc.setMode(m); this.renderOverlay(); }
  setSnap(on) {
    this.snap = on;
    this.tc.setTranslationSnap(on ? 0.5 : null);
    this.tc.setRotationSnap(on ? 15 * DEG : null);
    this.tc.setScaleSnap(on ? 0.25 : null);
    this.attachGizmo();
    this.renderOverlay();
  }

  onKey(e) {
    if (e.ctrlKey && e.code === 'KeyD') { e.preventDefault(); return this.duplicateSelected(); }
    if (e.ctrlKey && e.code === 'KeyA') { e.preventDefault(); return this.selectMany(this.project.entities.map((x) => x.id)); }
    if (e.ctrlKey || e.altKey) return;
    // mientras se edita un punto de agarre, R/F ajustan su altura y Supr lo borra
    if (this.gripIdx >= 0) {
      if (e.code === 'KeyR' || e.code === 'KeyF') { e.preventDefault(); return this.moveGripY(e.code === 'KeyR' ? 0.1 : -0.1); }
      if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); return this.deleteGripSelection(); }
      if (e.code === 'Escape') {
        e.preventDefault(); this.gripIdx = -1; this.gripPoint = -1;
        this.attachGizmo(); this.drawGrips(); this.renderInspector(); return;
      }
    }
    if (e.code === 'KeyH' && this.entity() && !this.multi) { e.preventDefault(); return this.addGrip(); }
    if (e.code === 'KeyP' && this.entity() && !this.multi) { e.preventDefault(); return this.toggleGripPreview(); }
    // TEST PHYSICS: atajos de prueba mientras haya un shape de test.
    if (this.testShape && e.code === 'KeyG') { e.preventDefault(); return this.toggleTestGrab(); }
    if (this.testShape && e.code === 'Space') {
      e.preventDefault();
      return e.shiftKey ? this.launchTestPhysics() : this.hitTestPhysics();
    }
    switch (e.code) {
      case 'KeyW': this.setMode('translate'); break;
      case 'KeyE': this.setMode('rotate'); break;
      case 'KeyR': this.setMode('scale'); break;
      case 'KeyF': this.focusSelected(); break;
      case 'KeyG': this.setSnap(!this.snap); break;
      case 'Delete': this.deleteSelected(); break;
      case 'Escape': this.select(null); break;
      case 'KeyB': this.boxMode = !this.boxMode; this.renderOverlay(); break;
      case 'KeyV': this.setPaintMode(!this.paintMode); break;
    }
  }

  // ---------- Paneles ----------
  renderPanels() { this.renderOverlay(); this.renderLeft(); this.renderInspector(); }

  renderOverlay() {
    const o = clear(this.app.overlay);
    const m = (id, label, key) => button(label, () => this.setMode(id), this.mode === id ? 'active small' : 'small', key);
    o.append(
      el('div', { class: 'tool-group' }, button('⬚ Caja', () => { this.boxMode = !this.boxMode; this.renderOverlay(); }, this.boxMode ? 'active small' : 'small', 'B: seleccionar arrastrando un rectángulo (también Shift + arrastrar)')),
      el('div', { class: 'tool-group' }, m('translate', '✥ Mover', 'W'), m('rotate', '⟳ Rotar', 'E'), m('scale', '⤢ Escalar', 'R')),
      el('div', { class: 'tool-group' },
        button('🎨 Pintar', () => this.setPaintMode(!this.paintMode), this.paintMode && this.paintBrush !== 'face' ? 'active small' : 'small', 'V: pintar la pieza seleccionada con spray, musgo o texturas'),
        button('🟫 Caras', () => this.startFacePainting(), this.paintMode && this.paintBrush === 'face' ? 'active small' : 'small', 'Pinta una o varias caras planas con una textura, con repetición, movimiento y giro')),
      el('div', { class: 'tool-group' }, button('Ajuste ' + (this.snap ? 'ON' : 'OFF'), () => this.setSnap(!this.snap), this.snap ? 'active small' : 'small', 'G'),
        button('Enfocar', () => this.focusSelected(), 'small', 'F'), button('✋ Agarre', () => this.addGrip(), this.gripIdx >= 0 ? 'active small' : 'small', 'H: añadir una zona de agarre al objeto seleccionado'), button('Duplicar', () => this.duplicateSelected(), 'small', 'Ctrl+D'), button('Borrar', () => this.deleteSelected(), 'small danger', 'Supr')),
      el('div', { class: 'info' }, this.boxMode
        ? 'Caja: arrastra para seleccionar · Shift añade · Ctrl quita/añade · Clic der.: desplazar · B salir'
        : 'Clic: seleccionar · Ctrl/Shift+clic: varios · Shift+arrastrar: caja · Arrastrar: orbitar · Ctrl+A: todo'));
  }

  renderLeft() {
    const L = clear(this.app.left);
    const add = (label, type, extra) => button(label, () => this.addEntity(type, extra));
    const propSel = select(Object.entries(PROPS).map(([k, v]) => [k, v.name]), 'tree', () => {});
    const modelSel = select((this.project.models || []).map((m) => [m.id, (m.kind === 'character' ? '🧍 ' : '📦 ') + m.name]), this.project.models?.[0]?.id, () => {});
    const hier = this.app.areas?.shown('hierarchy') ? this.app.areas.node('hierarchy') : null;
    if (!hier) {
      L.append(inspectorTabs([
        { id: 'create', icon: '➕', label: 'Añadir' },
        { id: 'scene', icon: '🗂️', label: 'Escena', badge: this.project.entities.length },
      ], this.leftTab, (id) => { this.leftTab = id; this.renderLeft(); }));
    } else if (this.leftTab === 'scene') {
      this.leftTab = 'create';
    }

    if (hier || this.leftTab === 'create') {
      const custom = ensureProjectParts(this.project).filter((p) => p.active !== false && !BUILD_PIECES[p.id]);
      L.append(
        section('Añadir elemento', { collapsible: true, open: true, key: 'scene:add-elem' }, help("**Qué hace esta sección**\nAñade elementos de gameplay y de escena: personajes/NPCs, recogibles, luces, zonas, puntos de inicio, partículas y otros elementos interactivos.\n\n**Cómo usarla**\n1. Selecciona el tipo de elemento que quieres añadir.\n2. El elemento se crea en la escena y puedes seleccionarlo en la jerarquía o en el viewport.\n3. Configura sus propiedades específicas en el Inspector (por ejemplo, intensidad en luces, comportamiento en NPCs, tipo en recogibles, etc.).\n\n**Consejo**\nUsa esta sección para montar la lógica y ambientación de la escena: iluminación, puntos de spawn, triggers/zonas y objetos interactivos.", "assets/hints/scene-add-element.gif"), el('div', { class: 'grid-buttons' },
          add('🧍 Personaje', 'npc', { name: 'NPC' }), add('✦ Recogible', 'pickup'), add('💡 Luz', 'light'),
          add('▢ Zona', 'trigger'), add('⚑ Inicio', 'spawn'), add('✦ Partículas', 'particles')),
          row('Decorado', propSel, button('Añadir', () => this.addEntity('prop', { prop: propSel.value, name: PROPS[propSel.value].name }))),
          (this.project.models || []).length ? row('Modelo 3D', modelSel, button('Añadir', () => {
            const m = this.project.models.find((x) => x.id === modelSel.value);
            if (!m) return;
            if (m.kind === 'character') {
              let c = this.project.characters.find((x) => x.modelId === m.id);
              if (!c) { c = createCharacter(m.name); c.modelId = m.id; this.project.characters.push(c); }
              this.addEntity('npc', { name: m.name, characterId: c.id });
            } else this.addEntity('model', { name: m.name, modelId: m.id, anim: 'idle' });
          })) : null,
          button('✨ Crear objeto con IA', () => openAIDialog({
            title: 'Crear objeto 3D',
            intro: 'Describe un objeto para la escena. La IA lo modela con piezas y se coloca en el centro de la vista.',
            placeholder: 'Ej.: una fuente de piedra con agua azul y un pilar central',
            examples: ['Un carro de madera con dos ruedas', 'Un puesto de mercado con toldo de rayas', 'Una estatua de un guerrero sobre un pedestal', 'Un banco de parque', 'Un barco de pesca pequeño'],
            run: async (prompt) => {
              const o = await aiGenerateObject(prompt);
              this.addEntity('composite', { name: o.name, parts: o.parts, collidable: o.collidable });
              return `«${o.name}» creado con ${o.parts.length} piezas`;
            },
          }), 'block')),
        section('Añadir primitiva', { collapsible: true, open: true, key: 'scene:add-prim' }, help("**Qué hace esta sección**\nPermite añadir formas básicas (primitivas) a la escena: cubo, esfera, cilindro, etc.\n\n**Cómo usarla**\n1. Pulsa el botón de la primitiva que quieras añadir.\n2. El objeto aparecerá en la escena y quedará seleccionado.\n3. Ajusta su posición, rotación, escala y material desde el Inspector.\n\n**Para qué sirve**\nLas primitivas son útiles para prototipar rápido, bloquear niveles, crear colisiones simples o construir geometría básica sin necesidad de importar modelos externos.", "assets/hints/scene-add-primitive.gif"), el('div', { class: 'grid-buttons' },
          Object.entries(SHAPES).map(([k, v]) => add(v, 'primitive', { shape: k, name: v })))),
        section('🧱 Construcción modular', { collapsible: true, open: false, key: 'scene:add-build' }, help("**Qué hace esta sección**\nAñade piezas de construcción modular al escenario: muros, suelos, techos, rampas y otras piezas encajables.\n\n**Cómo usarla**\n1. Elige la pieza que quieras colocar desde los botones disponibles.\n2. Colócala en la escena; después puedes moverla, rotarla y escalarla con las herramientas de transformación.\n3. En el Inspector puedes ajustar material, rotura y propiedades específicas de construcción.\n\n**Consejo**\nLas piezas modulares están pensadas para montar estructuras rápidamente manteniendo coherencia visual y de tamaño. Combínalas con prefabricados para acelerar el montaje de niveles.", "assets/hints/scene-add-build.gif"),
          el('div', { class: 'grid-buttons' }, Object.entries(BUILD_PIECES).map(([k, v]) => button(v.icon + ' ' + v.name, () => this.addBuild(k), '', v.hint))),
          row('Material', select(Object.entries(BUILD_MATERIALS).map(([k, v]) => [k, v.name]), this.buildMat, (v) => { this.buildMat = v; })),
          row('', check(this.buildBreakable, (v) => { this.buildBreakable = v; }, 'Rompible')),
          row('Relleno al escalar', select({ off: 'No (estirar la pieza)', on: 'Sí (añadir Parts)' }, this.buildFill ? 'on' : 'off', (v) => { this.buildFill = v === 'on'; })),
          row('Hacia', select([['auto', 'Según el lado que agarres'], ['x', '→ +X'], ['-x', '← −X'], ['z', '+Z'], ['-z', '−Z'], ['y', '↑ +Y (apilar)']], this.buildFillDir, (v) => { this.buildFillDir = v; })),
          row('Prefabricado', select(Object.entries(PREFABS).map(([k, v]) => [k, v.name]), this.prefabKey, (v) => { this.prefabKey = v; }),
            select([[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], this.prefabRot, (v) => { this.prefabRot = +v; })),
          button('Colocar prefabricado', () => this.addPrefab(this.prefabKey), 'primary block'),
          hint(`Rejilla de ${MODULE.cell} m × ${MODULE.height} m. Con «Relleno al escalar», arrastra las esquinas o R para ampliar.`)),
        custom.length ? section('🧩 Parts del proyecto', { collapsible: true, open: true, badge: custom.length, key: 'scene:add-parts' }, help("**Parts del proyecto**\nPiezas creadas o editadas en 🧩 Parts. Al colocarlas se elige una variante automáticamente (al azar o por turnos); puedes fijarla después en el inspector.", "assets/hints/scene-add-build.gif"),
          el('div', { class: 'grid-buttons' }, custom.map((p) => button('🧩 ' + p.name, () => this.addBuild(p.id, p.id, pickVariant(p)), '', `Colocar «${p.name}»${p.variants?.length ? ` (${p.variants.length} variantes)` : ''}`)))) : null,
        section('🚗 Vehículos', { collapsible: true, open: false, key: 'scene:add-veh' }, help("**Qué hace esta sección**\nAñade vehículos a la escena desde el catálogo de vehículos disponibles.\n\n**Cómo usarla**\n1. Pulsa el botón del vehículo que quieras añadir.\n2. Colócalo en la escena y ajusta su transformación en el Inspector.\n3. En el juego, el jugador puede subir al vehículo con la tecla **E** (según la configuración del vehículo).\n\n**Consejo**\nComprueba la orientación y la altura del vehículo respecto al suelo para que la entrada y la conducción funcionen correctamente al probar la escena.", "assets/hints/scene-add-vehicle.gif"), el('div', { class: 'grid-buttons' },
          Object.entries(VEHICLE_KINDS).map(([k, v]) => add({ car: '🚗', buggy: '🏎️', boat: '🚤', helicopter: '🚁', plane: '✈️' }[k] + ' ' + v.name, 'vehicle', { name: v.name, vehicle: { kind: k } }))),
          hint('Pulsa E cerca para subir/bajar. La lancha necesita agua.')),
        section('⚙️ Al añadir objetos', { collapsible: true, open: false, key: 'scene:add-phys' }, help("**Qué hace esta sección**\nDefine la física por defecto que tendrán los objetos nuevos que añadas desde el panel izquierdo (primitivas, decorado y modelos 3D).\n\n**Controles**\n- **Física**: elige entre `Estático` (no se mueve, actúa como escenario) o `Dinámico` (tiene física: cae, rueda, se apila y puede ser empujado).\n- **Preview physics**: activa una vista previa para comprobar el comportamiento físico.\n\n**Consejo**\nEsta configuración se aplica al crear objetos. Después puedes cambiar la física de cada objeto individualmente desde el Inspector, en la sección de Juego/Física.", "assets/hints/scene-add-physics.gif"),
          row('Física', select({ static: '🧱 Estático', dynamic: '🎳 Dinámico (física)' }, this.addDynamic ? 'dynamic' : 'static', (v) => { this.addDynamic = v === 'dynamic'; })),
          row('', check(this.physicsPreview, (v) => { this.physicsPreview = v; }, '👁️ Preview physics'))),
      );
    }

    if (hier || this.leftTab === 'scene') {
      this.outliner = el('div', { class: 'list' });
      const search = text(this.filter, (v) => { this.filter = v; this.renderOutliner(); }, { placeholder: 'Buscar...', live: true });
      const hierSec = section(`Objetos de la escena (${this.project.entities.length})`, help("**Qué hace esta sección**\nLa Jerarquía muestra todos los objetos presentes en la escena actual en forma de lista.\n\n**Qué puedes hacer**\n- **Seleccionar** un objeto para editarlo en el Inspector.\n- **Buscar/filtrar** objetos cuando la escena tiene muchos elementos.\n- **Organizar** y localizar rápidamente entidades por nombre o tipo.\n- **Cambiar selección múltiple** para editar varios objetos a la vez.\n\n**Consejo**\nSi no encuentras un objeto en el viewport, búscalo en la jerarquía: es la forma más rápida de seleccionarlo y centrarte en sus propiedades.", "assets/hints/scene-hierarchy.gif"), search, el('div', { style: { height: '6px' } }), this.outliner);
      (hier ? { append: (x) => hier.replaceChildren(x) } : L).append(hierSec);
      this.renderOutliner();
    } else {
      this.outliner = null;
    }
  }

  renderOutliner() {
    if (!this.outliner) return;
    const prevSel = this._outlinerSelKey;
    clear(this.outliner);
    const f = this.filter.toLowerCase();
    // lo seleccionado arriba (en amarillo) y debajo el resto en orden alfabético
    const isSel = (e) => this.selIds.has(e.id) || e.id === this.selectedId;
    const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'es', { numeric: true, sensitivity: 'base' });
    const shown = this.project.entities.filter((e) => !f || (e.name || '').toLowerCase().includes(f));
    const sel = shown.filter(isSel).sort(byName), rest = shown.filter((e) => !isSel(e)).sort(byName);
    const order = [...sel, ...rest].map((e) => e.id);
    const item = (ent) => {
      const it = listItem(ent.name, {
        icon: ENTITY_TYPES[ent.type]?.icon,
        active: isSel(ent),
        onClick: (ev) => {
          if (ev.shiftKey && this.selectedId) {
            // rango en la lista tal y como se ve
            const a = order.indexOf(this.selectedId), b = order.indexOf(ent.id);
            if (a >= 0 && b >= 0) { const r = order.slice(Math.min(a, b), Math.max(a, b) + 1); if (a > b) r.reverse(); return this.selectMany(r, true); }
          }
          this.select(ent.id, ev.ctrlKey || ev.metaKey ? 'toggle' : ev.shiftKey ? 'add' : 'set');
        },
        onDblClick: () => { this.select(ent.id); this.focusSelected(); },
        extra: el('span', { class: 'li-flags' },
          ent.active === false ? el('span', { class: 'tag', title: 'Desactivado' }, '◌') : null,
          ent.visible === false ? el('span', { class: 'tag', title: 'Invisible (solo se elige aquí)' }, '🚫') : null,
          ent.scripts.length ? el('span', { class: 'tag' }, '⚡' + ent.scripts.length) : null),
      });
      if (ent.active === false) it.classList.add('inactive');
      return it;
    };
    if (sel.length) {
      this.outliner.append(el('div', { class: 'outliner-sep' }, sel.length === 1 ? 'Seleccionado' : `Seleccionados (${sel.length})`));
      for (const e of sel) this.outliner.append(item(e));
      if (rest.length) this.outliner.append(el('div', { class: 'outliner-sep' }, 'Resto (A-Z)'));
    }
    for (const e of rest) this.outliner.append(item(e));
    // al cambiar la selección, la lista vuelve arriba para que se vea lo seleccionado
    this._outlinerSelKey = sel.map((e) => e.id).join();
    if (sel.length && this._outlinerSelKey !== prevSel) {
      this.outliner.scrollTop = 0;
      // si lo que desplaza es el panel (no la lista) y lo seleccionado queda fuera de la vista, se lleva a la vista
      const first = this.outliner.firstElementChild;
      let sc = this.outliner.parentElement;
      while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      if (first && sc && sc !== document.body) {
        const r = first.getBoundingClientRect(), pr = sc.getBoundingClientRect();
        if (r.top < pr.top || r.top > pr.bottom - 120) sc.scrollTop += r.top - pr.top - 70;   // que se vea la búsqueda y lo seleccionado
      }
    }
  }

  renderInspector() {
    const R = clear(this.app.right);
    R.append(this.testPhysicsSection());
    if (this.multi) {
      const ents = this.selectedEntities();
      const counts = {};
      for (const x of ents) counts[x.type] = (counts[x.type] || 0) + 1;
      const only = (t) => ents.every((x) => x.type === t);
      const all = (list) => ents.every((x) => list.includes(x.type));
      // Un único commit por cambio, aunque afecte a decenas de objetos.
      const apply = (label, rebuild = false) => {
        if (rebuild) for (const x of ents) this.rebuildObject(x);
        this.app.commit(label);
        this.attachGizmo();
        this.renderOutliner();
        this.renderInspector();
      };
      const setEach = (fn, label, rebuild) => { for (const x of ents) fn(x); apply(label, rebuild); };
      const c = this.pivot.position;
      const move = (axis, v) => {
        const d = v - c.getComponent(axis);
        for (const x of ents) { x.position[axis] = round(x.position[axis] + d); this.objects.get(x.id)?.position.setComponent(axis, x.position[axis]); }
        apply('Mover selección');
      };
      const hasMultiModel = all(['model', 'prop', 'build', 'vehicle', 'primitive', 'composite']) && !only('model');
      const mTabs = [
        { id: 'common', icon: '📝', label: 'Común', badge: ents.length },
        { id: 'transform', icon: '✥', label: 'Transformar' },
        ...(hasMultiModel ? [{ id: 'model', icon: '📦', label: 'Modelo', adv: true }] : []),
      ];
      if (!mTabs.some((x) => x.id === this.multiTab)) this.multiTab = 'common';
      R.append(inspectorTabs(mTabs, this.multiTab, (id) => { this.multiTab = id; this.renderInspector(); }));

      if (this.multiTab === 'common') {
        R.append(section(`🔲 ${ents.length} objetos seleccionados`, help("**Inspector de selección múltiple**\nTienes varios objetos seleccionados a la vez.\n\n**Qué puedes hacer aquí**\n- Ver un resumen de cuántos objetos hay seleccionados y de qué tipos.\n- Editar propiedades comunes aplicándolas a todos.\n\n**Consejo**\nUsa selección múltiple para alinear, mover o configurar en bloque grupos de objetos similares.", "assets/hints/scene-inspector-multi.gif"),
          el('div', { class: 'tags' }, ...Object.entries(counts).map(([t, n]) => el('span', { class: 'tag' }, `${ENTITY_TYPES[t]?.icon || ''} ${n} ${ENTITY_TYPES[t]?.name || t}`))),
          el('div', { class: 'btn-row' },
            button('📍 Al suelo', () => {
              for (const x of ents) { const o = this.objects.get(x.id); const b = new THREE.Box3().setFromObject(o); const gy = this.terrain.heightAt(o.position.x, o.position.z); const dy = gy - b.min.y; o.position.y += dy; x.position[1] = round(o.position.y); }
              apply('Poner en el suelo');
            }, 'small', 'Apoya cada objeto en el terreno'),
            button('Enfocar', () => this.focusSelected(), 'small'),
            button('Duplicar', () => this.duplicateSelected(), 'small'),
            button('Borrar', () => this.deleteSelected(), 'small danger')),
          el('div', { class: 'btn-row' }, button('⭐ Guardar en la galería', () => this.saveToGallery(), 'small', 'Guarda estos objetos juntos para usarlos en otros proyectos'))));

        const common = section('📝 Común', help("**Propiedades comunes**\nEsta sección muestra propiedades que comparten los objetos seleccionados.\n\n**Uso**\n- Los cambios que hagas aquí se aplican a todos los objetos de la selección.\n- Si un valor es distinto entre objetos, puede mostrarse como mixto; al editarlo, lo unificas para todos.\n\n**Consejo**\nÚtil para renombrar en lote, ajustar materiales/comportamientos comunes o aplicar el mismo estado físico a varios objetos.", "assets/hints/scene-inspector-common.gif"));
        common.append(
          row('', mixedCheck(ents, (x) => x.active !== false, (v) => setEach((x) => { x.active = v; }, 'Activo de la selección'), 'Activo')),
          row('', mixedCheck(ents, (x) => x.visible !== false, (v) => setEach((x) => { x.visible = v; const o = this.objects.get(x.id); if (o) o.visible = v; }, 'Visibilidad de la selección'), 'Visible')),
          row('Nombre', mixedText(ents, (x) => x.name, (v) => setEach((x) => { x.name = v; }, 'Renombrar selección'))),
          row('Vida', mixedNum(ents, (x) => x.props.health || 0, (v) => setEach((x) => { x.props.health = Math.max(0, v); }, 'Vida de la selección'), { step: 5, min: 0 })),
          row('', mixedCheck(ents, (x) => x.collidable, (v) => setEach((x) => { x.collidable = v; }, 'Colisión de la selección'), 'Colisionable (sólido)')),
          row('', mixedCheck(ents, (x) => x.visible !== false, (v) => setEach((x) => { x.visible = v; }, 'Visibilidad de la selección'), 'Visible durante el juego')));
        if (all(['primitive', 'light', 'trigger'])) common.append(row('Color', mixedColor(ents, (x) => x.color, (v) => setEach((x) => { x.color = v; }, 'Color de la selección', true))));
        if (all(['prop', 'primitive', 'model', 'composite', 'build'])) {
          common.append(row('Física', mixedSelect({ static: 'Estático', dynamic: 'Dinámico (con física)' }, ents,
            (x) => x.physics?.mode === 'dynamic' ? 'dynamic' : 'static',
            (v) => setEach((x) => { x.physics = { ...(x.physics || {}), mode: v }; }, 'Física de la selección', true))));
        }
        R.append(common);

        const selRow = (label, options, get, set) => row(label, mixedSelect(options, ents, get, set));
        const numRow = (label, get, set, opts) => row(label, mixedNum(ents, get, set, opts));
        if (only('primitive')) R.append(section('■ Primitivas', help("**Primitivas (selección)**\nAjustes específicos para los objetos de tipo primitiva dentro de tu selección.\n\n**Qué puedes editar**\n- Parámetros propios de la forma/primitiva según el tipo.\n- Propiedades visuales o de tamaño aplicables a esas primitivas.\n\n**Consejo**\nSi mezclas tipos distintos en la selección, esta sección solo afecta a las primitivas seleccionadas.", "assets/hints/scene-inspector-primitives.gif"),
          selRow('Forma', SHAPES, (x) => x.shape, (v) => setEach((x) => { x.shape = v; }, 'Forma de la selección', true))));
        if (only('build')) R.append(section(`🧱 Pieza modular · ${ents.length} seleccionadas`, help("**Pieza modular (varias a la vez)**\nTodo lo que cambies aquí se aplica a todas las piezas seleccionadas: pieza, material, variante, relleno, trozos, rompible y ajuste a la rejilla. Si un valor sale «-», es que no todas lo tienen igual.\n\n**Qué puedes editar**\n- Propiedades de la pieza modular (material, comportamiento de rotura, opciones de construcción según pieza).\n- Ajustes comunes a todas las piezas modulares seleccionadas.\n\n**Consejo**\nUsa esta sección para cambiar en bloque materiales o comportamiento de varias piezas de una estructura.", "assets/hints/scene-inspector-build.gif"),
          selRow('Pieza', Object.entries(BUILD_PIECES).map(([k, v]) => [k, v.name]), (x) => x.piece, (v) => setEach((x) => { x.piece = v; syncBuildHealth(x); }, 'Pieza de la selección', true)),
          selRow('Material', Object.entries(BUILD_MATERIALS).map(([k, v]) => [k, v.name]), (x) => x.material, (v) => setEach((x) => { x.material = v; syncBuildHealth(x); }, 'Material de la selección', true)),
          (() => {
            const pid = ents[0].partId;
            const part = pid && ents.every((x) => x.partId === pid) ? this.project.parts?.find((x) => x.id === pid) : null;
            if (!part?.variants?.length) return null;
            return selRow('Variante', [['', 'Aleatoria (por id)'], ...part.variants.map((v) => [v.id, v.name])], (x) => x.variant || '', (v) => setEach((x) => { x.variant = v; }, 'Variante de la selección', true));
          })(),
          selRow('Relleno al escalar', [['off', 'No (estirar)'], ['on', 'Sí (añadir Parts)']], (x) => (this.fillEnabled(x) ? 'on' : 'off'), (v) => { setEach((x) => { x.fillMode = v; }, 'Relleno de la selección'); this.drawFillCorners?.(); }),
          selRow('Hacia', [['auto', 'Según el lado que agarres'], ['x', '→ +X'], ['-x', '← −X'], ['z', '+Z'], ['-z', '−Z'], ['y', '↑ +Y (apilar)']], (x) => x.fillDir || this.buildFillDir, (v) => setEach((x) => { x.fillDir = v; }, 'Dirección del relleno de la selección')),
          ents.every((x) => splittable(x)) && new Set(ents.map((x) => SPLIT_PIECES[x.piece])).size === 1
            ? this.cellsEditor(ents, (label) => apply(label, true))
            : (ents.some((x) => splittable(x)) ? hint('Para partir en trozos a la vez, selecciona solo muros o solo suelos/tejados.') : null),
          row('', mixedCheck(ents, (x) => x.breakable, (v) => setEach((x) => { x.breakable = v; syncBuildHealth(x); }, 'Rompible', true), 'Rompible')),
          (() => {
            const hp = ents.filter((x) => x.breakable).map((x) => x.props.health || 0);
            if (!hp.length) return hint('Irrompibles: ninguna arma las destruye.');
            const lo = Math.min(...hp), hi = Math.max(...hp);
            return hint(`Resistencia: ${lo === hi ? lo : `${lo}–${hi}`} de vida${hp.length < ents.length ? ` (${ents.length - hp.length} irrompibles)` : ''}.`);
          })(),
          el('div', { class: 'btn-row' },
            button('Ajustar a la rejilla', () => setEach((x) => { const r = x.rotation[1]; x.position = snapPiece(x.piece, x.position[0], x.position[1], x.position[2], r); x.rotation = [0, Math.round(r / 90) * 90, 0]; }, 'Ajustar selección a la rejilla', true), 'small', 'Encaja todas las piezas seleccionadas en la rejilla'),
            ents.some((x) => x.partId) ? button('↺ Volver a la geometría original', () => setEach((x) => { delete x.partId; }, 'Geometría original', true), 'small', 'Deja de usar la definición de 🧩 Parts y recupera la pieza original') : null)));
        if (only('model')) R.append(section('📦 Modelos 3D', help("**Modelos 3D (selección)**\nAjustes para entidades basadas en modelos 3D dentro de la selección.\n\n**Qué puedes editar**\n- Propiedades comunes de los modelos seleccionados.\n- Reemplazo o ajustes de modelo según las opciones disponibles.\n\n**Consejo**\nSi quieres cambiar el modelo en varios objetos a la vez, usa la sección de reemplazo de modelo en el inspector.", "assets/hints/scene-inspector-models.gif"),
          selRow('Modelo', (this.project.models || []).map((m) => [m.id, m.name]), (x) => x.modelId || '', (v) => setEach((x) => { x.modelId = v; }, 'Modelo de la selección', true)),
          selRow('Animación', [['', '— ninguna —'], ...Object.entries(ANIM_SLOTS)], (x) => x.anim || '', (v) => setEach((x) => { x.anim = v; }, 'Animación de la selección'))));
        if (only('prop')) R.append(section('🌲 Decorado', help("**Decorado (selección)**\nAjustes para objetos de decorado/props seleccionados.\n\n**Qué puedes editar**\n- Propiedades específicas del prop (tipo, variantes o ajustes disponibles).\n- Cambios aplicados a todos los props seleccionados.\n\n**Consejo**\nIdeal para ajustar grupos de elementos de ambientación sin editar uno por uno.", "assets/hints/scene-inspector-props.gif"),
          selRow('Decorado', Object.entries(PROPS).map(([k, v]) => [k, v.name]), (x) => x.prop, (v) => setEach((x) => { x.prop = v; }, 'Decorado de la selección', true))));
        if (only('npc')) R.append(section('🧍 Personajes', help("**Personajes (selección)**\nAjustes para NPCs/personajes seleccionados.\n\n**Qué puedes editar**\n- Propiedades comunes de personaje disponibles en la selección.\n- Configuración compartida para varios NPCs.\n\n**Consejo**\nÚtil para configurar en bloque comportamiento base, apariencia o parámetros comunes de un grupo de personajes.", "assets/hints/scene-inspector-npcs.gif"),
          selRow('Personaje', this.project.characters.map((x) => [x.id, x.name]), (x) => x.characterId, (v) => setEach((x) => { x.characterId = v; }, 'Personaje de la selección', true))));
        if (only('pickup')) R.append(section('✦ Recogibles', help("**Recogibles (selección)**\nAjustes para objetos recogibles seleccionados.\n\n**Qué puedes editar**\n- Propiedades comunes del recogible (tipo, valor/comportamiento según configuración).\n- Cambios aplicados a todos los recogibles seleccionados.\n\n**Consejo**\nUsa selección múltiple para configurar rápidamente grupos de monedas, objetos o ítems con el mismo comportamiento.", "assets/hints/scene-inspector-pickups.gif"),
          selRow('Objeto', this.project.items.map((i) => [i.id, i.name]), (x) => x.itemId, (v) => setEach((x) => { x.itemId = v; }, 'Objeto de la selección', true)),
          numRow('Cantidad', (x) => x.props.qty || 1, (v) => setEach((x) => { x.props.qty = Math.max(1, Math.round(v)); }, 'Cantidad'), { step: 1, min: 1 })));
        if (only('light')) R.append(section('💡 Luces', help("**Luces (selección)**\nAjustes para luces seleccionadas.\n\n**Qué puedes editar**\n- Propiedades comunes de iluminación (intensidad, color, parámetros disponibles).\n- Cambios en bloque para varias luces.\n\n**Consejo**\nSelecciona varias luces para igualar intensidad o color y mantener coherencia en la iluminación de la escena.", "assets/hints/scene-inspector-lights.gif"),
          numRow('Intensidad', (x) => x.light.intensity, (v) => setEach((x) => { x.light.intensity = v; }, 'Intensidad'), { step: 1, min: 0 }),
          numRow('Alcance', (x) => x.light.distance, (v) => setEach((x) => { x.light.distance = v; }, 'Alcance'), { step: 1, min: 0 })));
        if (only('vehicle')) R.append(section('🚗 Vehículos', help("**Vehículos (selección)**\nAjustes para vehículos seleccionados.\n\n**Qué puedes editar**\n- Propiedades comunes de los vehículos en la selección.\n- Configuración compartida según el tipo de vehículo.\n\n**Consejo**\nÚtil para ajustar varios vehículos a la vez antes de probar la escena en modo juego.", "assets/hints/scene-inspector-vehicles.gif"),
          selRow('Tipo', Object.entries(VEHICLE_KINDS).map(([k, v]) => [k, v.name]), (x) => x.vehicle?.kind || 'car', (v) => setEach((x) => { x.vehicle = { ...(x.vehicle || {}), kind: v }; delete x.vehicle.color; delete x.vehicle.maxSpeed; }, 'Tipo de vehículo', true))));
        if (only('composite')) R.append(section('🧩 Objetos compuestos', help("**Objetos compuestos (selección)**\nAjustes para objetos compuestos seleccionados.\n\n**Qué puedes editar**\n- Propiedades comunes del objeto compuesto como conjunto.\n- Para editar piezas internas individuales, entra en la edición específica de cada objeto compuesto.\n\n**Consejo**\nUsa esta sección para cambios globales del compuesto; para detalles finos, edita sus piezas por separado.", "assets/hints/scene-inspector-composite.gif"), hint('Edita las piezas de cada objeto por separado; aquí puedes cambiar su transformación, físicas y modelo.')));
      } else if (this.multiTab === 'transform') {
        R.append(section('Transformación', help("**Transformación**\nControla la posición, rotación y escala del objeto (o del centro de la selección múltiple).\n\n**Controles**\n- **Posición (X, Y, Z)**: dónde está el objeto en el mundo.\n- **Rotación (X, Y, Z)**: orientación del objeto en grados.\n- **Escala (X, Y, Z)**: tamaño del objeto en cada eje.\n\n**Consejo**\nEn selección múltiple, mover el centro desplaza todos los objetos manteniendo su disposición relativa.", "assets/hints/scene-inspector-transform.gif"),
          row('Centro X', num(round(c.x, 2), (v) => move(0, v), { step: 0.5 })),
          row('Centro Y', num(round(c.y, 2), (v) => move(1, v), { step: 0.5 })),
          row('Centro Z', num(round(c.z, 2), (v) => move(2, v), { step: 0.5 })),
          row('Posición', mixedVec3(ents, (x) => x.position, (axis, v) => setEach((x) => { x.position[axis] = v; this.objects.get(x.id)?.position.setComponent(axis, v); }, 'Mover selección'), { step: 0.5 })),
          row('Rotación', mixedVec3(ents, (x) => x.rotation, (axis, v) => setEach((x) => { x.rotation[axis] = v; const o = this.objects.get(x.id); if (o) o.rotation.setComponent(axis, v * DEG); }, 'Rotar selección'), { step: 15 })),
          row('Escala', mixedVec3(ents, (x) => x.scale, (axis, v) => setEach((x) => { x.scale[axis] = v; this.objects.get(x.id)?.scale.setComponent(axis, v); }, 'Escalar selección'), { step: 0.1 })),
          hint('Los campos con «-» tienen valores distintos. Arrastra el gizmo (W/E/R) para transformar el grupo.')));
      } else if (this.multiTab === 'model' && hasMultiModel) {
        R.append(multiModelSection(this.app, {
          ents,
          changed: (label, rebuild) => apply(label, rebuild),
          defFit: { build: 'size', prop: 'height', vehicle: 'length', primitive: 'size', composite: 'length' }[ents[0].type] || 'height',
        }));
      }
      R.append(this.testPhysicsSection());
      return;
    }
    const ent = this.entity();
    if (!ent) {
      R.append(this.testPhysicsSection());
      R.append(section('Inspector', help("**Inspector vacío**\nNo hay ningún objeto seleccionado.\n\n**Cómo seleccionar un objeto**\n- Haz clic sobre un objeto en la vista 3D.\n- O selecciónalo desde la **Jerarquía** en el panel izquierdo.\n\nCuando selecciones un objeto, aquí aparecerán sus propiedades: transformación, física, modelo, scripts y opciones específicas según su tipo.", "assets/hints/scene-inspector-empty.gif"), hint('Selecciona un objeto en la vista o en la lista para editarlo.'),
        hint('Atajos: W mover · E rotar · R escalar · G ajuste · F enfocar · Supr borrar · Ctrl+D duplicar · Ctrl+Z deshacer')));
      return;
    }
    const P = this.project;
    const commit = (label, rebuild = true) => { this.app.commit(label); if (rebuild) this.rebuildObject(ent); this.renderOutliner(); };
    const general = section(`${ENTITY_TYPES[ent.type]?.icon} ${ENTITY_TYPES[ent.type]?.name}`, help("**General del objeto**\nPropiedades básicas del objeto seleccionado.\n\n**Qué puedes editar aqu?**\n- Nombre y propiedades identificativas.\n- Opciones generales comunes a la entidad según su tipo.\n\n**Consejo**\nPon nombres claros a los objetos importantes (spawn, triggers, vehículos, NPCs) para encontrarlos rápido en la jerarquía.", "assets/hints/scene-inspector-general.gif"),
      row('Nombre', text(ent.name, (v) => { ent.name = v; commit('Renombrar', false); })));

    if (ent.type === 'primitive') {
      general.append(row('Forma', select(SHAPES, ent.shape, (v) => { ent.shape = v; commit('Forma'); })));
      // imagen encima (cartel, cuadro, póster…): también se puede arrastrar una imagen desde la 🗂 Galería
      const imgs = Object.entries(this.project.assets || {}).filter(([, a]) => /^(png|jpe?g|webp|gif)$/i.test(a?.ext || '')).map(([id, a]) => [id, '🖼 ' + (a.name || id)]);
      general.append(row('Imagen', searchSelect([['', '— sin imagen —'], ...Object.entries(TEXTURE_PRESETS).map(([k, v]) => [k, '🎨 ' + v]), ...imgs], ent.texture || '', (v) => { ent.texture = v || undefined; commit('Imagen'); })));
    }
    if (ent.type === 'sound') {
      const S = (ent.sound ??= { ref: '', volume: 1, distance: 18, loop: true, autoplay: true });
      const opts = [['', '— elige un sonido —'], ...(this.project.audio?.custom || []).map((c) => [c.name, '🎭 ' + c.name]), ...[...(this.project.sounds || []), ...BUILTIN_SOUNDS].map((x) => [x.id, (x.kind === 'music' ? '🎼 ' : '🔊 ') + x.name])];
      general.append(section('🔊 Sonido ambiente', help("**Sonido ambiente**\nUn sonido que suena en este sitio: el río, una radio, el viento en una cueva… Cuanto más cerca está el jugador, más fuerte se oye; fuera de la distancia no se oye.\n\nTambién puedes arrastrar un sonido desde la 🗂 Galería a la escena."),
        row('Sonido', searchSelect(opts, S.ref || '', (v) => { S.ref = v; commit('Sonido', false); })),
        row('Volumen', slider(S.volume ?? 1, (v, d) => { S.volume = v; if (d) commit('Volumen', false); }, { min: 0, max: 2, step: 0.05 })),
        row('Se oye hasta (m)', slider(S.distance ?? 18, (v, d) => { S.distance = v; if (d) commit('Distancia'); }, { min: 2, max: 80, step: 1 })),
        row('', check(S.loop !== false, (v) => { S.loop = v; commit('Bucle', false); }, '🔁 En bucle (si no, suena una vez al acercarse)')),
        row('', check(S.autoplay !== false, (v) => { S.autoplay = v; commit('Suena solo', false); }, 'Suena solo al empezar el juego'))));
    }
    if (ent.type === 'build') {
      const rebuildHP = (label) => { syncBuildHealth(ent); commit(label); this.renderInspector(); };
      general.append(
        row('Pieza', select(Object.entries(BUILD_PIECES).map(([k, v]) => [k, v.name]), ent.piece, (v) => { ent.piece = v; rebuildHP('Pieza'); })),
        row('Material', select(Object.entries(BUILD_MATERIALS).map(([k, v]) => [k, v.name]), ent.material, (v) => { ent.material = v; rebuildHP('Material'); })),
        (() => {
          const part = ent.partId ? P.parts?.find((x) => x.id === ent.partId) : null;
          if (!part?.variants?.length) return '';
          return row('Variante', select([['', 'Aleatoria (por id)'], ...part.variants.map((v) => [v.id, v.name])], ent.variant || '', (v) => { ent.variant = v; commit('Variante de la pieza'); this.renderInspector(); }));
        })(),
        row('Relleno al escalar', select({ off: 'No (estirar)', on: 'Sí (añadir Parts)' }, this.fillEnabled(ent) ? 'on' : 'off', (v) => { ent.fillMode = v; commit('Relleno', false); this.drawFillCorners(); this.renderInspector(); })),
        row('Hacia', select([['auto', 'Según el lado que agarres'], ['x', '→ +X'], ['-x', '← −X'], ['z', '+Z'], ['-z', '−Z'], ['y', '↑ +Y (apilar)']], ent.fillDir || this.buildFillDir, (v) => { ent.fillDir = v; commit('Dirección del relleno', false); })),
        el('div', { class: 'btn-row' },
          button('← −X', () => this.expandBuildManually('-x'), 'small', 'Añade una pieza hacia −X'),
          button('+X →', () => this.expandBuildManually('x'), 'small', 'Añade una pieza hacia +X'),
          button('−Z', () => this.expandBuildManually('-z'), 'small', 'Añade una pieza hacia −Z'),
          button('+Z', () => this.expandBuildManually('z'), 'small', 'Añade una pieza hacia +Z'),
          button('↑ +Y', () => this.expandBuildManually('y'), 'small', 'Apila otra pieza encima')),
        hint('Aparecen cuatro agarres cian en las esquinas: arrastra uno hacia fuera para ampliar en cuadrado (X + Z a la vez). Con R se amplía hacia el lado del gizmo agarrado; una copia que se amplía se desvincula automáticamente, así puedes hacer una L sin rellenar todo el rectángulo. Los botones y «Hacia» son direcciones del mundo (+X siempre es +X aunque el muro esté girado).'),
        el('div', { class: 'btn-row' },
          ent.fillGroup ? button('✂ Desvincular esta Part', () => this.detachFillCopy(ent, true), 'small', 'Separa esta copia del grupo para ampliarla por otro lado') : null,
          ent.fillGroup ? button('Quitar relleno', () => this.clearBuildFill(ent), 'small danger') : null),
        splittable(ent) ? this.cellsEditor(ent, commit) : null,
        row('', check(ent.breakable, (v) => { ent.breakable = v; rebuildHP('Rompible'); }, 'Rompible')),
        hint(ent.breakable ? `Resistencia: ${ent.props.health} de vida. Se rompe con armas y da materiales con el pico.` : 'Irrompible: ninguna arma la destruye.'),
        el('div', { class: 'btn-row' },
          button('Ajustar a la rejilla', () => { const r = ent.rotation[1]; ent.position = snapPiece(ent.piece, ent.position[0], ent.position[1], ent.position[2], r); ent.rotation = [0, Math.round(r / 90) * 90, 0]; commit('Ajustar'); this.renderInspector(); }, 'small'),
          ent.partId ? button('↺ Volver a la geometría original', () => { delete ent.partId; commit('Geometría original'); this.renderInspector(); }, 'small', 'Deja de usar la definición de 🧩 Parts y recupera la pieza original') : null,
          ent.name.includes(' · ') ? button('Borrar construcción completa', () => this.deleteGroup(ent), 'small danger') : null));
    }
    if (ent.type === 'model') {
      general.append(
        row('Modelo', select((this.project.models || []).map((m) => [m.id, m.name]), ent.modelId, (v) => { ent.modelId = v; commit('Modelo'); })),
        row('Animación', select([['', '— ninguna —'], ...Object.entries(ANIM_SLOTS)], ent.anim || '', (v) => { ent.anim = v; commit('Animación', false); })),
        hint('La animación se reproduce en bucle durante el juego (asígnalas en 📦 Modelos).'));
    }
    if (ent.type === 'composite') general.append(hint(`Objeto compuesto de ${ent.parts?.length || 0} piezas (creado con IA). Puedes escalarlo, rotarlo y asignarle micro-códigos.`));
    if (ent.type === 'prop') general.append(row('Decorado', select(Object.entries(PROPS).map(([k, v]) => [k, v.name]), ent.prop, (v) => { ent.prop = v; commit('Decorado'); })));
    if (ent.type === 'npc') general.append(row('Personaje', select(P.characters.map((c) => [c.id, c.name]), ent.characterId, (v) => { ent.characterId = v; commit('Personaje'); })));
    if (ent.type === 'pickup') {
      general.append(row('Objeto', select(P.items.map((i) => [i.id, i.name]), ent.itemId, (v) => { ent.itemId = v; commit('Objeto'); })));
      general.append(row('Cantidad', num(ent.props.qty || 1, (v) => { ent.props.qty = Math.max(1, Math.round(v)); commit('Cantidad', false); }, { step: 1, min: 1 })));
    }
    if (['primitive', 'light', 'trigger'].includes(ent.type)) {
      general.append(row('Color', color(ent.color, (v, done) => {
        ent.color = v;
        const obj = this.objects.get(ent.id);
        obj?.traverse((o) => { if (o.material?.color) o.material.color.set(v); if (o.isLight) o.color.set(v); });
        if (done) this.app.commit('Color');
      })));
    }
    if (ent.type === 'light') {
      general.append(row('Intensidad', num(ent.light.intensity, (v) => { ent.light.intensity = v; commit('Luz'); }, { step: 1, min: 0 })));
      general.append(row('Alcance', num(ent.light.distance, (v) => { ent.light.distance = v; commit('Luz'); }, { step: 1, min: 0 })));
      general.append(row('Tipo', select([['point', '💡 Bombilla (todas direcciones)'], ['spot', '🔦 Foco (lámpara de techo, linterna)']], ent.light.kind || 'point', (v) => { ent.light.kind = v; commit('Luz'); this.renderInspector(); })));
      if (ent.light.kind === 'spot') {
        general.append(row('Apertura (°)', num(ent.light.angle ?? 45, (v) => { ent.light.angle = Math.max(1, Math.min(89, v)); commit('Luz'); }, { step: 1, min: 1, max: 89 })));
        general.append(row('Borde suave', num(ent.light.penumbra ?? 0.5, (v) => { ent.light.penumbra = Math.max(0, Math.min(1, v)); commit('Luz'); }, { step: 0.05, min: 0, max: 1 })));
        general.append(hint('El foco apunta hacia abajo; gira la luz para orientarlo.'));
      }
      general.append(row('', check(!!ent.light.shadow, (v) => { ent.light.shadow = v; commit('Luz'); }, 'Proyecta sombras (cuesta rendimiento)')));
      general.append(row('', check(!!ent.light.bulb, (v) => { ent.light.bulb = v; commit('Luz'); }, 'Bombilla visible')));
    }
    if (ent.type === 'vehicle') {
      const vh = (ent.vehicle ??= { kind: 'car' });
      const kd = VEHICLE_KINDS[vh.kind] || VEHICLE_KINDS.car;
      general.append(
        row('Tipo', select(Object.entries(VEHICLE_KINDS).map(([k, v]) => [k, v.name]), vh.kind, (v) => { vh.kind = v; delete vh.color; delete vh.maxSpeed; commit('Vehículo'); this.renderInspector(); })),
        row('Color', color(vh.color || kd.color, (v, done) => { vh.color = v; if (done) commit('Color'); })),
        row('Velocidad máx.', num(vh.maxSpeed ?? kd.maxSpeed, (v) => { vh.maxSpeed = Math.max(1, v); commit('Velocidad', false); }, { step: 1, min: 1 })),
        row('Aceleración', num(vh.accel ?? kd.accel, (v) => { vh.accel = Math.max(1, v); commit('Aceleración', false); }, { step: 1, min: 1 })),
        row('Giro', num(vh.turn ?? kd.turn, (v) => { vh.turn = Math.max(0.2, v); commit('Giro', false); }, { step: 0.1, min: 0.2 })),
        row('Vida', num(vh.health ?? kd.health ?? 250, (v) => { vh.health = Math.max(1, v); commit('Vida del vehículo', false); }, { step: 10, min: 1 })),
        row('Deformación', slider(vh.deform ?? kd.deform ?? 0.6, (v, d) => { vh.deform = v; if (d) commit('Deformación', false); }, { min: 0, max: 1, step: 0.05 })),
        row('Daño que recibe', slider(vh.damage ?? 1, (v, d) => { vh.damage = v; if (d) commit('Daño', false); }, { min: 0, max: 3, step: 0.1 })),
        row('Poder destructor', select([['0', '🕊 Inofensivo (no hace daño)'], ['0.5', 'Suave'], ['1', 'Normal'], ['2', 'Fuerte'], ['4', '💥 Destructor']], String(RAM_STEP(vh.ram ?? kd.ram ?? 1)), (v) => { vh.ram = +v; commit('Poder destructor', false); })),
        row('Claxon (F)', searchSelect((this.project.audio?.custom || []).map((c) => [c.name, '🎭 ' + c.name]).concat(BUILTIN_SOUNDS.filter((x) => x.kind === 'sfx').map((x) => [x.id, x.name])).concat((this.project.sounds || []).map((x) => [x.id, x.name])), vh.horn || kd.horn || 'b_horn', (v) => { vh.horn = v; commit('Claxon', false); })),
        row('Luces', select([['auto', '🌙 Automáticas (de noche)'], ['on', 'Siempre encendidas'], ['off', 'Apagadas']], vh.lights || 'auto', (v) => { vh.lights = v; commit('Luces', false); })),
        row('Agarre', slider(vh.grip ?? kd.grip ?? 6, (v, d) => { vh.grip = v; if (d) commit('Agarre', false); }, { min: 0.5, max: 12, step: 0.5 })),
        row('Masa (kg)', num(vh.mass ?? ({ ground: 1200, water: 900, heli: 1600, plane: 1000 }[kd.mode]), (v) => { vh.mass = Math.max(50, v); commit('Masa', false); }, { step: 50, min: 50 })),
        kd.mode === 'heli' || kd.mode === 'plane' ? row('', check(!!vh.invertPitch, (v) => { vh.invertPitch = v; commit('Invertir morro', false); }, 'Invertir W/S (W sube el morro)')) : null,
        hint('Agarre: poco = derrapa y la suspensión es blanda; mucho = va sobre raíles. Masa: cuánto aparta a los objetos con física al chocar.'),
        hint('Poder destructor: el daño que hace al chocar y al atropellar crece con la velocidad (y con este poder). Destructor: lanza por los aires y casi no frena. Micro-códigos: onRunOver(self, víctima, daño), onHorn(self, player).'),
        hint('Deformación: cuánto se abolla la carrocería en cada golpe (0 = nada, 1 = mucho). Sin vida queda destrozado, quemado y echando humo. También le dañan las armas.'),
        hint('Controles: ' + VEHICLE_HELP[kd.mode] + '. Micro-códigos: onVehicleEnter(self, player) / onVehicleExit(self, player).'),
        el('div', { class: 'btn-row' }, button('⭐ Guardar vehículo en la galería', () => this.saveToGallery(), 'small', 'Con su configuración, asientos, IK y modelo 3D: para usarlo en otros proyectos'), button('🗂 Galería', () => openGalleryDialog(this.app, { kind: 'vehicle' }), 'small')));
    }
    if (ent.type === 'particles') {
      ent.emitters ??= [];
      const emitters = ent.emitters;
      const refreshEmitter = () => { this.rebuildObject(ent); this.applyParticleHelpers(); this.renderInspector(); this.renderOutliner(); };
      general.append(particlePanel(emitters, {
        changed: (label, rebuild) => { this.app.commit(label); if (rebuild) refreshEmitter(); else this.renderInspector(); },
        live: () => { for (const em of this.objects.get(ent.id)?.userData.particleEmitters || []) em.sync(); },
        add: (preset) => {
          const em = newEmitter(); applyPreset(em, preset);
          emitters.push(em); this.app.commit('Añadir emisor'); refreshEmitter();
        },
        remove: (cfg) => {
          const i = emitters.indexOf(cfg);
          if (i < 0) return;
          emitters.splice(i, 1); this.app.commit('Quitar emisor'); refreshEmitter();
        },
        preview: this.particlePreview,
        setPreview: (v) => { this.particlePreview = v; this.applyParticleHelpers(); this.renderInspector(); },
        helpers: this.showHelpers,
        setHelpers: (v) => { this.showHelpers = v; this.applyParticleHelpers(); this.renderInspector(); },
      }));
      general.append(hint('La esfera amarilla es la ayuda para colocar el emisor con el gizmo (W/E/R). ▶ Preview la oculta para ver el resultado; los valores se pueden cambiar mientras se reproduce.'));
    }
    if (ent.type === 'spawn') {
      const PL = this.project.player;
      general.append(hint('El jugador aparece aquí mirando en la dirección de la flecha.'),
        row('', check(!!PL.autoTurn, (v) => { PL.autoTurn = v; this.app.commit('Autogiro'); }, 'Autogiro: el personaje gira con la cámara')),
        hint('Con el autogiro el jugador siempre mira hacia donde mira la cámara: al mover el ratón gira (animación «Girar en el sitio» si está quieto) y al moverse de lado usa las de estrafe.'));
    }
    if (ent.type === 'trigger') general.append(hint('Zona invisible durante el juego. Úsala con micro-códigos de tipo onEnter / onTouch (meta, daño, teletransporte...).'));

    if (ent.type !== 'vehicle' && ent.type !== 'spawn') general.append(el('div', { class: 'btn-row' }, button('⭐ Guardar en la galería', () => this.saveToGallery(), 'small', 'Para usarlo en otros proyectos (con sus modelos, personajes y micro-códigos)')));
    const tr = section('Transformación', help("Transformación: posición, rotación y escala.", "assets/hints/scene-inspector-transform.gif"),
      row('Posición', vec3(ent.position, (v) => { ent.position = v; commit('Mover'); }, { step: 0.5 })),
      row('Rotación', vec3(ent.rotation, (v) => { ent.rotation = v; commit('Rotar'); }, { step: 15 })),
      row('Escala', vec3(ent.scale, (v) => { ent.scale = v; commit('Escalar'); }, { step: 0.1 })),
      button('Apoyar en el suelo', () => {
        const y = this.terrain.heightAt(ent.position[0], ent.position[2]);
        if (isFinite(y)) { ent.position[1] = round(y + (ent.type === 'primitive' || ent.type === 'trigger' ? ent.scale[1] / 2 : 0)); commit('Apoyar'); this.renderInspector(); }
      }, 'small'));

    const phys = section('Juego', help("**Juego / Física**\nConfigura cómo se comporta el objeto en el juego.\n\n**Qué puedes editar**\n- Tipo de física: estático, dinámico u otras opciones disponibles.\n- Parámetros de interacción/juego según el tipo de objeto.\n\n**Consejo**\nUsa **Estático** para escenario que no debe moverse y **Dinámico** para objetos que deben reaccionar a gravedad, colisiones o empujes.", "assets/hints/scene-inspector-physics.gif"),
      row('', check(ent.active !== false, (v) => { ent.active = v; commit('Activo', false); }, 'Activo')),
      row('', check(ent.collidable, (v) => { ent.collidable = v; commit('Colisión', false); }, 'Colisionable (sólido)')),
      ent.collidable && !['npc', 'trigger', 'pickup', 'vehicle', 'spawn'].includes(ent.type)
        ? row('Forma colisión', select({ exact: 'Exacta (su forma: se puede entrar, pasar bajo las ramas…)', shape: 'Por columnas (rápida, maciza por dentro)', box: 'Caja que lo abarca todo' }, ent.collisionShape || 'exact', (v) => { ent.collisionShape = v; commit('Forma de colisión', false); }))
        : null,
      row('', check(ent.visible !== false, (v) => { ent.visible = v; const o = this.objects.get(ent.id); if (o) o.visible = v; commit('Visible', false); }, 'Visible')),
      row('Vida', num(ent.props.health || 0, (v) => { ent.props.health = Math.max(0, v); commit('Vida', false); }, { step: 5, min: 0 })),
      hint('Activo: si lo desactivas no existe en la partida (no se ve, no colisiona y no ejecuta sus micro-códigos), pero conserva su configuración. Visible: se oculta en la vista y en el juego; un objeto invisible no se puede seleccionar con el ratón, solo desde la jerarquía de la izquierda.'),
      hint('Vida > 0: se puede dañar y destruir con armas. Los micro-códigos también pueden asignarla.'));
    // física: estático (no se mueve) o dinámico (cae, rueda, se apila, flota y se empuja)
    if (['prop', 'primitive', 'model', 'composite', 'build'].includes(ent.type)) {
      const ph = ent.physics || {};
      const dyn = ph.mode === 'dynamic';
      const setP = (k, v, label) => { ent.physics = { ...(ent.physics || {}), [k]: v }; commit(label, k === 'mode'); if (k === 'mode') this.renderInspector(); };
      phys.append(row('Física', select({ static: 'Estático (no se mueve)', dynamic: 'Dinámico (con física)' }, dyn ? 'dynamic' : 'static', (v) => setP('mode', v, 'Física'))));
      if (dyn) phys.append(
        row('Masa (kg)', num(ph.mass || 0, (v) => setP('mass', Math.max(0, v), 'Masa'), { step: 5, min: 0 })),
        row('Rebote', slider(ph.bounce ?? 0.2, (v, done) => { if (done) setP('bounce', v, 'Rebote'); }, { min: 0, max: 0.9, step: 0.05 })),
        row('Rozamiento', slider(ph.friction ?? 0.6, (v, done) => { if (done) setP('friction', v, 'Rozamiento'); }, { min: 0, max: 1.2, step: 0.05 })),
        hint('Masa 0 = automática según su tamaño. Cae, vuelca, se apila, flota si pesa poco para su tamaño y se mueve al empujarlo, golpearlo, dispararle o atropellarlo. En micro-códigos: self.applyImpulse(x, y, z), self.setVelocity(…), self.velocity, self.setDynamic(true|false).'));
      if (dyn && !ent.collidable) phys.append(hint('⚠ Márcalo como colisionable para que el jugador choque con él.'));
    }

    const paint = this.paintSection(ent);
    const logicCount = (ent.scripts?.length || 0) + (ent.grips?.length || 0);
    const paintCount = paint ? paintStrokeCount(ent) : 0;
    const tabs = [
      { id: 'object', icon: '📝', label: 'Objeto' },
      { id: 'physics', icon: '⚙️', label: 'Física' },
      ...(paint ? [{ id: 'paint', icon: '🎨', label: 'Pintura', badge: paintCount }] : []),
      { id: 'logic', icon: '⚡', label: 'Lógica', badge: logicCount },
    ];
    if (!tabs.some((x) => x.id === this.inspTab)) this.inspTab = 'object';
    R.append(inspectorTabs(tabs, this.inspTab, (id) => { this.inspTab = id; this.renderInspector(); }));

    if (this.inspTab === 'object') {
      R.append(general, tr);
    } else if (this.inspTab === 'physics') {
      R.append(phys);
      if (['prop', 'build', 'vehicle', 'primitive', 'composite'].includes(ent.type)) {
        const key = overrideKeyOf(ent);
        const typeName = ent.type === 'prop' ? `«${PROPS[ent.prop]?.name || ent.prop}»` : ent.type === 'build' ? `«${BUILD_PIECES[ent.piece]?.name || ent.piece}»` : ent.type === 'vehicle' ? `«${VEHICLE_KINDS[ent.vehicle?.kind]?.name || 'vehículo'}»` : '';
        P.modelOverrides ??= {};
        R.append(modelSection(this.app, {
          own: ent.model?.modelId ? ent.model : null,
          inherited: key && P.modelOverrides[key]?.modelId ? P.modelOverrides[key] : null,
          inheritedLabel: typeName,
          defFit: { build: 'size', prop: 'height', vehicle: 'length', primitive: 'size', composite: 'length' }[ent.type],
          set: (ov, label) => { if (ov) ent.model = ov; else delete ent.model; commit(label || 'Modelo del objeto'); this.renderInspector(); },
          setAll: key ? (ov) => { if (ov) P.modelOverrides[key] = ov; else delete P.modelOverrides[key]; this.app.commit('Modelo de todos'); this.lastRev = -1; this.refresh(); this.renderInspector(); } : null,
        }));
      }
    } else if (this.inspTab === 'paint' && paint) {
      R.append(paint);
    } else if (this.inspTab === 'logic') {
      R.append(this.scriptsSection(ent), this.gripsSection(ent));
    }
    R.append(this.testPhysicsSection());
  }

  // Inspector de pintura: capas, pincel, textura y propiedades de material.
  paintSection(ent) {
    if (['spawn', 'light', 'trigger', 'particles'].includes(ent.type)) return null;
    const s = section('🎨 Pintura', help("**Pintura de la pieza**\nPinta spray, musgo/enredadera, una textura propia o una textura por cara. Cada capa tiene su color, brillo, emisión y normal map.\n\n**Cómo pintar**\nPulsa «Modo pintar» (o 🎨 Pintar arriba) y haz clic/arrastra sobre la pieza en la vista 3D. Los trazos se guardan en esta entidad, no en todas las del mismo tipo.\n\n**Caras**\nPulsa «🟫 Caras» y haz clic en una cara plana: se pinta la cara completa (los dos triángulos de un cuadro). En la capa de caras puedes repetir la textura, moverla y girarla.\n\n**Capas**\nPulsa una capa de la lista para seguir pintando con ella; cada pieza recuerda su capa activa. ▲▼ cambian cuál se ve encima.\n\n**Relieve**\nLa pintura usa el normal map del objeto: en un muro de ladrillos también se hunde en las juntas.\n\n**Consejo**\nUsa el pincel «Borrar» en otra capa para quitar trazos sin destruir la geometría."),
      el('div', { class: 'btn-row' },
        button(this.paintMode ? '✕ Salir de pintar' : '🖌️ Modo pintar', () => this.setPaintMode(!this.paintMode), this.paintMode ? 'small active' : 'small primary', 'Atajo V'),
        button('🟫 Caras', () => this.startFacePainting(ent), this.paintMode && this.paintBrush === 'face' ? 'small active' : 'small', 'Pinta una cara plana completa con una textura'),
        button('+ Capa', () => {
          const paint = (ent.paint ||= migratePaint({ layers: [] }));
          const layer = newPaintLayer({ ...this.paintSettings, brush: this.paintBrush, name: `Capa ${paint.layers.length + 1}` });
          paint.layers.push(layer);
          paint.active = this.paintLayerId = layer.id;
          this.syncPaintSettings(layer);
          this.app.commit('Añadir capa de pintura', false);
          this.lastRev = this.app.rev;
          this.renderInspector();
        }, 'small')));

    const paint = ent.paint;
    const layers = paint?.layers || [];
    if (!layers.length) {
      s.append(hint('Sin pintura. Añade una capa y entra en modo pintar para aplicar spray, musgo o texturas sobre la pieza.'));
      return s;
    }
    const cur = layers.find((l) => l.id === paint.active) || layers.find((l) => l.id === this.paintLayerId) || layers[layers.length - 1];
    const pick = (l) => {
      paint.active = this.paintLayerId = l.id;
      this.syncPaintSettings(l);
      this.renderInspector();
    };
    const move = (l, d) => {
      const i = layers.indexOf(l), j = i + d;
      if (j < 0 || j >= layers.length) return;
      [layers[i], layers[j]] = [layers[j], layers[i]];
      this.app.commit('Ordenar capas', false);
      this.lastRev = this.app.rev;
      this.repaintEntity(ent);
      this.renderInspector();
    };
    // lista de capas: pulsa una para seguir pintando con ella (la de arriba se ve encima)
    const list = el('div', { class: 'paint-layers' });
    [...layers].reverse().forEach((l) => {
      const on = l.id === cur.id;
      const sw = el('span', { class: 'paint-layer-sw', style: { background: l.brush === 'erase' ? 'transparent' : l.color } });
      list.append(el('div', { class: 'paint-layer' + (on ? ' on' : ''), title: 'Pulsa para pintar con esta capa', onclick: () => pick(l) },
        sw,
        el('span', { class: 'paint-layer-name' }, `${on ? '🖌️ ' : ''}${l.name || 'Capa'}`),
        el('span', { class: 'paint-layer-info' }, `${PAINT_BRUSHES[l.brush]?.name || l.brush} · ${l.strokes?.length || 0}`),
        el('button', { class: 'small', title: 'Subir (se ve encima)', onclick: (e) => { e.stopPropagation(); move(l, 1); } }, '▲'),
        el('button', { class: 'small', title: 'Bajar', onclick: (e) => { e.stopPropagation(); move(l, -1); } }, '▼')));
    });
    s.append(list, hint('Pulsa una capa para seguir pintando con ella. Las de arriba se ven encima.'));
    const layer = cur;
    if (!layer) return s;
    paint.active = this.paintLayerId = layer.id;
    this.syncPaintSettings(layer);

    const update = (label, rebuild = false) => {
      this.app.commit(label, false);
      this.lastRev = this.app.rev;
      this.repaintEntity(ent);
      if (rebuild) this.renderInspector();
    };
    const setP = (key, v, label, done = true) => {
      layer[key] = v;
      this.paintSettings[key] = v;
      if (done) update(label);
    };
    s.append(
      row('Nombre', text(layer.name, (v) => { layer.name = v; update('Renombrar capa'); })),
      row('Pincel', select(Object.entries(PAINT_BRUSHES).map(([k, v]) => [k, v.name]), layer.brush, (v) => {
        layer.brush = v;
        if (v === 'face') {
          layer.repeat = Array.isArray(layer.repeat) ? layer.repeat : [layer.repeat || 1, layer.repeat || 1];
          layer.texOffset = Array.isArray(layer.texOffset) ? layer.texOffset : [0, 0];
          layer.texRotation = Number.isFinite(layer.texRotation) ? layer.texRotation : 0;
        } else if (Array.isArray(layer.repeat)) layer.repeat = Math.max(1, layer.repeat[0] || 1);
        this.paintBrush = v;
        update('Pincel de pintura', true);
      })),
      row('Color', color(layer.color, (v, done) => setP('color', v, 'Color de pintura', done))),
      row('Opacidad', slider(layer.opacity, (v, done) => setP('opacity', v, 'Opacidad', done), { min: 0, max: 1, step: 0.01 })),
      row('Tamaño (m)', num(layer.size, (v) => setP('size', Math.max(0.08, v), 'Tamaño del pincel'), { step: 0.1, min: 0.08 })),
      row('Rugosidad', slider(layer.roughness, (v, done) => setP('roughness', v, 'Rugosidad', done), { min: 0, max: 1, step: 0.01 })),
      row('Metal', slider(layer.metalness, (v, done) => setP('metalness', v, 'Metal de la pintura', done), { min: 0, max: 1, step: 0.01 })),
      row('Emisión', color(layer.emissive, (v, done) => setP('emissive', v, 'Emisión de la pintura', done))),
      row('Intensidad', slider(layer.emissiveIntensity, (v, done) => setP('emissiveIntensity', v, 'Intensidad de emisión', done), { min: 0, max: 4, step: 0.05 })),
      row('Mezcla', select(Object.entries(PAINT_BLENDS).map(([k, v]) => [k, v]), layer.blend, (v) => setP('blend', v, 'Modo de mezcla'))),
      ...(layer.brush === 'face'
        ? [
          row('Repetición U/V',
            num(Array.isArray(layer.repeat) ? layer.repeat[0] : layer.repeat, (v) => { const r = Array.isArray(layer.repeat) ? layer.repeat : [1, 1]; r[0] = Math.max(0.01, v); setP('repeat', r, 'Repetición U'); }, { step: 0.1, min: 0.01 }),
            num(Array.isArray(layer.repeat) ? layer.repeat[1] : layer.repeat, (v) => { const r = Array.isArray(layer.repeat) ? layer.repeat : [1, 1]; r[1] = Math.max(0.01, v); setP('repeat', r, 'Repetición V'); }, { step: 0.1, min: 0.01 })),
          row('Mover U/V',
            num(layer.texOffset?.[0] || 0, (v) => { const o = Array.isArray(layer.texOffset) ? layer.texOffset : [0, 0]; o[0] = v; setP('texOffset', o, 'Mover textura U'); }, { step: 0.05 }),
            num(layer.texOffset?.[1] || 0, (v) => { const o = Array.isArray(layer.texOffset) ? layer.texOffset : [0, 0]; o[1] = v; setP('texOffset', o, 'Mover textura V'); }, { step: 0.05 })),
          row('Girar', num(layer.texRotation || 0, (v) => setP('texRotation', v, 'Girar textura'), { step: 15 })),
          hint('Clic en una cara plana de la pieza para pintarla. Repetición: más de 1 repite la textura (más pequeña); Mover: desplaza las UV; Girar: grados.'),
        ]
        : [row('Repetición', num(layer.repeat, (v) => setP('repeat', Math.max(1, v), 'Repetición de textura'), { step: 1, min: 1 }))]),
      el('div', { class: 'btn-row' },
        button('🖼️ ' + (layer.asset ? 'Cambiar textura' : 'Subir textura'), () => this.pickPaintTexture((id, name) => setP('asset', id, 'Textura de pintura', true)), 'small', 'PNG/JPG con transparencia para musgo, grafitis, óxido…'),
        layer.asset ? button('✕ Textura', () => setP('asset', '', 'Quitar textura'), 'small danger') : null,
        button('🧊 ' + (layer.normalMap ? 'Cambiar normal' : 'Subir normal map'), () => this.pickPaintTexture((id) => setP('normalMap', id, 'Normal map de pintura', true)), 'small'),
        layer.normalMap ? button('✕ Normal', () => setP('normalMap', '', 'Quitar normal map'), 'small danger') : null),
      hint(`${paintStrokeCount(ent)} trazo(s) en esta pieza${layer.asset ? ' · textura: ' + (this.project.assets?.[layer.asset]?.name || layer.asset) : ''}${layer.normalMap ? ' · normal map cargado' : ''}.`),
      el('div', { class: 'btn-row' },
        button('Vaciar capa', () => { layer.strokes = []; update('Vaciar capa de pintura', true); }, 'small'),
        button('Quitar capa', () => {
          const i = layers.indexOf(layer);
          if (i >= 0) layers.splice(i, 1);
          paint.active = this.paintLayerId = layers[layers.length - 1]?.id || '';
          this.syncPaintSettings(layers[layers.length - 1]);
          this.app.commit('Quitar capa de pintura', false);
          this.lastRev = this.app.rev;
          this.repaintEntity(ent);
          this.renderInspector();
        }, 'small danger')));
    return s;
  }

  // Sube una imagen al AssetStore y la asocia a la capa de pintura.
  pickPaintTexture(cb) {
    if (!this.paintFileInput) {
      this.paintFileInput = el('input', { type: 'file', accept: 'image/*,.svg', style: { display: 'none' } });
      this.paintFileInput.addEventListener('change', async () => {
        const f = this.paintFileInput.files[0];
        this.paintFileInput.value = '';
        if (!f || !this.paintOnTexture) return;
        const buf = await f.arrayBuffer();
        const ext = (f.name.split('.').pop() || 'png').toLowerCase();
        const id = uid('ast');
        await AssetStore.put(id, buf);
        this.project.assets ||= {};
        this.project.assets[id] = { name: f.name, ext, size: buf.byteLength };
        this.paintOnTexture(id, f.name);
      });
      document.body.append(this.paintFileInput);
    }
    this.paintOnTexture = cb;
    this.paintFileInput.click();
  }

  gripsSection(ent) {
    const P = this.project;
    const s = section('✋ Zonas de agarre', help("**Zonas de agarre**\nDefine los puntos o zonas por donde un objeto puede agarrarse.\n\n**Para qué sirve**\n- Permite configurar interacciones de agarre/holding con personajes.\n- Ayuda a que el objeto se sujete de forma natural en manos o puntos de anclaje.\n\n**Consejo**\nColoca las zonas de agarre donde tendría sentido coger el objeto en la vida real (asa, mango, lateral, etc.).", "assets/hints/scene-inspector-grips.gif"));
    s.append(el('div', { class: 'btn-row' },
      button(this.preview ? '✕ Cerrar preview' : '👤 Preview con personaje', () => this.toggleGripPreview(), this.preview ? 'small' : 'small primary', 'Muestra al personaje del jugador para probar el agarre y el rail')));
    const commit = (label, rebuild = true) => {
      this.app.commit(label);
      this.drawGrips();
      if (rebuild) this.renderInspector();
    };
    const evts = [...new Set((P.story?.triggers || []).map((t) => t.on).filter(Boolean))];
    const eventRow = (g, label, key, lbl) => row(label,
      text(g[key], (v) => { g[key] = v; commit(lbl, false); }, { placeholder: 'Ej. agarrarPala' }),
      evts.length ? select([['', 'eventos…'], ...evts.map((e) => [e, e])], '', (v) => { if (v) { g[key] = v; commit(lbl); } }) : null);
    (ent.grips || []).forEach((g, i) => {
      const card = el('div', { class: 'script-card' });
      card.append(el('div', { class: 'head' },
        el('span', { class: 'spacer' }, `Agarre ${i + 1}`),
        button('Editar', () => this.selectGrip(i, -1), this.gripIdx === i ? 'active small' : 'small', 'Mover con el gizmo (W/E/R)'),
        button('✕', () => { this.selectGrip(i, -1); this.deleteGripSelection(); }, 'small danger', 'Borrar zona de agarre')));
      card.append(
        row('Nombre', text(g.name, (v) => { g.name = v; commit('Renombrar agarre', false); })),
        row('', check(g.enabled !== false, (v) => { g.enabled = v; commit('Activar agarre'); }, 'Activo')),
        row('Mano', select({ auto: 'La más cercana', left: 'Izquierda', right: 'Derecha' }, g.hand, (v) => { g.hand = v; commit('Mano del agarre'); })),
        row('Alcance (m)', num(g.reach, (v) => { g.reach = Math.max(0.2, v); commit('Alcance del agarre', false); }, { step: 0.1, min: 0.2 })),
        row('', check(g.multi !== false, (v) => { g.multi = v; commit('Multimano', false); }, 'Cualquiera de las dos manos')),
        eventRow(g, 'Al agarrar', 'trigger', 'Evento al agarrar'),
        eventRow(g, 'Al soltar', 'endTrigger', 'Evento al soltar'),
        row('Duración rail (s)', num(g.duration ?? 1.2, (v) => { g.duration = Math.max(0.05, v); commit('Duración del rail', false); }, { step: 0.1, min: 0.05 })),
        row('Modo del rail', select({ once: 'Una sola vez', loop: 'Bucle', pingpong: 'Ping-pong' }, g.railMode || 'once', (v) => { g.railMode = v; commit('Modo del rail'); })),
        row('', check(g.releaseOnEnd !== false, (v) => { g.releaseOnEnd = v; commit('Soltar al terminar', false); }, 'Soltar al terminar el rail')),
        row('Segundos antes de soltar', num(g.releaseDelay ?? 0, (v) => { g.releaseDelay = Math.max(0, v); commit('Tiempo de soltar', false); }, { step: 0.1, min: 0 })),
        row('', check(!!g.oneShot, (v) => { g.oneShot = v; commit('Agarre de un solo uso', false); }, 'Solo una vez por partida')),
        row('Posición', vec3(g.pos, (v) => { g.pos = v; commit('Posición del agarre', false); }, { step: 0.1 })));
      const rail = g.rail || [];
      if (rail.length) {
        const r = el('div', { class: 'script-card' }, el('div', { class: 'head' }, el('span', {}, 'Rail de la mano')));
        rail.forEach((p, j) => r.append(el('div', { class: 'btn-row' },
          button(`Punto ${j + 1}`, () => this.selectGrip(i, j), this.gripIdx === i && this.gripPoint === j ? 'active small' : 'small'),
          button('✕', () => { this.selectGrip(i, j); this.deleteGripSelection(); }, 'small danger'))));
        if (this.gripIdx === i && this.gripPoint >= 0 && rail[this.gripPoint]) {
          const p = rail[this.gripPoint];
          r.append(row('Posición punto', vec3(p.pos, (v) => { p.pos = v; commit('Punto del rail', false); }, { step: 0.1 })),
            row('Rotación (º)', vec3(p.rot.map((v) => round(v / DEG, 1)), (v) => { p.rot = v.map((d) => round(d * DEG, 4)); commit('Rotación de la mano', false); }, { step: 5 })));
        }
        card.append(r);
      }
      card.append(el('div', { class: 'btn-row' },
        button('➕ Punto del rail', () => { this.selectGrip(i, -1); this.addRailPoint(); }, 'small', 'Añade un punto y muévelo con el gizmo'),
        rail.length ? button('Quitar último', () => { rail.pop(); this.gripPoint = -1; commit('Quitar punto del rail'); }, 'small') : null));
      s.append(card);
    });
    if (this.preview) {
      const pv = section('👤 Preview con personaje', help("**Preview con personaje**\nVista previa de cómo se ve o interactúa el objeto con un personaje.\n\n**Para qué sirve**\n- Comprobar escala real del objeto frente al personaje.\n- Revisar posición, agarre o apariencia antes de probar en juego.\n\n**Consejo**\nÚsalo para detectar objetos demasiado grandes/pequeños o mal alineados respecto al jugador/NPC.", "assets/hints/scene-inspector-preview.gif"));
      const names = this.previewAnimNames();
      pv.append(
        row('Personaje', hint(this.preview.ch?.name || 'Jugador')),
        row('Animación', select(names.length ? names.map((n) => [n, n]) : [['idle', 'idle']], this.preview.animName || names[0] || 'idle', (v) => this.setPreviewAnim(v))),
        el('div', { class: 'btn-row' },
          button(this.preview.playing ? '⏸ Pausar' : '▶ Reproducir', () => this.setPreviewPlaying(!this.preview.playing), this.preview.playing ? 'active small' : 'small'),
          button('↻ Repetir agarre', () => this.restartPreviewGrip(), 'small'),
          button('📍 Colocar en el agarre', () => this.placeGripPreview(), 'small'),
          button('🧍 Mover personaje', () => { this.previewSelected = true; this.attachGizmo(); }, 'small'),
          button('✕ Cerrar', () => this.stopGripPreview(), 'small danger')),
        hint('El rail empieza cuando la mano del personaje llega al punto. Modo bucle/ping-pong se repite hasta que te alejes. Puedes mover al personaje con el gizmo para probar distintas distancias.'));
      s.append(pv);
    }
    s.append(button('➕ Añadir zona de agarre', () => this.addGrip(), 'small'),
      hint('Marcadores morados: zonas de agarre. La línea curva es el rail que recorre la mano. Clic en un marcador (o «Editar») para moverlo con el gizmo; R/F suben y bajan el punto; Supr borra el punto o la zona; H añade una zona. En juego se agarra la mano más cercana, nunca las dos. Los eventos disparan gatillos de Historia (animación, sonido, escena, cinemática…).'));
    return s;
  }

  scriptsSection(ent) {
    const P = this.project;
    const s = section('⚡ Micro-códigos', help("**Micro-códigos (Scripts)**\nAsigna y configura scripts/micro-códigos al objeto seleccionado.\n\n**Qué puedes hacer**\n- Añadir scripts que definan comportamiento.\n- Editar parámetros públicos del script desde el inspector.\n- Activar/desactivar lógica sin programar desde cero.\n\n**Consejo**\nUsa scripts para comportamientos reutilizables: abrir puertas, activar zonas, mover plataformas, responder a eventos, etc.", "assets/hints/scene-inspector-scripts.gif"));
    ent.scripts.forEach((link, idx) => {
      const def = P.scripts.find((x) => x.id === link.scriptId);
      const card = el('div', { class: 'script-card' });
      card.append(el('div', { class: 'head' }, el('span', { class: 'spacer' }, def ? def.name : '⚠ (no existe)'),
        button('Editar', () => this.app.openScript(link.scriptId), 'small'),
        button('✕', () => { ent.scripts.splice(idx, 1); this.app.commit('Quitar micro-código'); this.renderInspector(); this.renderOutliner(); }, 'small danger')));
      if (def) {
        // variables públicas del micro-código (cada tipo con su control)
        link.params ??= {};
        card.append(...scriptParamsUI(P, def.code, link.params, (key, v) => { link.params[key] = v; this.app.commit('Variable ' + key); }, { self: ent }));
      }
      s.append(card);
    });
    const sel = select([['', '— Elegir micro-código —'], ...P.scripts.map((x) => [x.id, x.name])], '', (v) => {
      if (!v) return;
      ent.scripts.push({ scriptId: v, params: {} });
      this.app.commit('Añadir micro-código');
      this.renderInspector();
      this.renderOutliner();
    });
    s.append(el('div', { style: { marginTop: '8px' } }, sel));
    return s;
  }
}
