// 🌀 Zonas dinámicas en 📦 Modelos: pintar sobre la malla qué partes son blandas (pelo, ropa, cuerpo…)
// y probarlas con viento, agua y movimiento.
import * as THREE from 'three';
import { el, section, row, button, slider, text, color, check, hint, help } from '../ui/ui.js';
import {
  BASE_BRUSHES, BRUSH_PARAMS, brushDef, brushesOf, dynMeshes, paintOf, b64,
  collisionCfg, collisionTargets, dynamicTypesOf, readCollisionCfg,
  setCollisionCfg, partTarget, typeTarget, DynZones,
} from '../engine/DynZones.js';

const V = THREE.Vector3;
const _envWind = new V();

export class DynPainter {
  constructor(ed) {
    this.ed = ed;
    this.brush = 0;
    this.radius = 0.08;
    this.strength = 0.6;
    this.erase = false;
    this.painting = false;
    this.shapeSelect = false;   // 🖱 modo: resaltar el shape bajo el ratón con outline y marcarlo como colisionable
    this.shapeTarget = null;    // id del tipo dinámico que está eligiendo sus shapes colisionables
    this.hoverShape = null;     // { id, kind, key?, brushId? } bajo el ratón
    this.outlines = [];
    this.showZones = false;
    this.test = { wind: 0.3, dir: 45, water: false, move: false, shake: 0, t: 0 };
    this.ray = new THREE.Raycaster();
    this.work = null;
    this.overlays = [];
    this.hidden = new Set();   // partes (mallas) ocultas en el visor: solo para pintar cómodo, no cambia el modelo
    this._bind();
  }

  get model() { return this.ed.model; }
  get rig() { return this.ed.rig; }

  // Los sliders avisan en «input» y el «change» no siempre llega (teclado, Electron,
  // soltar fuera del control). Sin commit, app.snapshot sigue con el valor viejo y
  // el cambio no se guarda ni marca el proyecto como modificado. Confirmar también
  // en «input», agrupando los eventos para no llenar el historial de undo.
  _commitSoon(label) {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => { this._saveTimer = null; this.ed.app.commit(label); }, 250);
  }
  _commitNow(label) {
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    this.ed.app.commit(label);
  }

  // pinceles del modelo (la primera vez se copian los básicos)
  brushes(m = this.model) {
    m.dyn ??= {};
    if (!m.dyn.brushes?.length) m.dyn.brushes = BASE_BRUSHES.map((b) => ({ ...b }));
    return m.dyn.brushes;
  }

  // ---------- ratón: pintar sobre el modelo ----------
  _bind() {
    const cv = this.ed.app.engine.canvas;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
    cv.addEventListener('pointerdown', (e) => {
      if (!this.ed.active || e.button !== 0) return;
      if (this.shapeSelect) {
        const hit = this._hit(pos(e));
        const sh = hit ? this._shapeAt(hit) : null;
        if (!sh) return;
        e.stopImmediatePropagation(); e.preventDefault();
        this._toggleShape(sh);
        return;
      }
      if (!this.painting) return;
      const hit = this._hit(pos(e));
      if (!hit) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (this.fill) { this._fill(hit.object); return; }
      this.ed.orbit.enabled = false;
      this.stroke = true;
      cv.setPointerCapture?.(e.pointerId);
      this._dab(hit.point);
    }, true);
    cv.addEventListener('pointermove', (e) => {
      if (!this.ed.active) { if (this.cursor) this.cursor.visible = false; return; }
      if (this.shapeSelect) {
        const hit = this._hit(pos(e));
        const sh = hit ? this._shapeAt(hit) : null;
        this._cursor(hit, sh);
        if ((sh?.id || null) !== (this.hoverShape?.id || null)) { this.hoverShape = sh; this._refreshOverlays(); }
        return;
      }
      if (!this.painting) { if (this.cursor) this.cursor.visible = false; return; }
      const hit = this._hit(pos(e));
      this._cursor(hit);
      if (this.stroke && hit) this._dab(hit.point);
    }, true);
    cv.addEventListener('pointerleave', () => {
      if (this.cursor) this.cursor.visible = false;
      if (this.shapeSelect && this.hoverShape) { this.hoverShape = null; this._refreshOverlays(); }
    });
    const up = () => {
      if (!this.stroke) return;
      this.stroke = false;
      this.ed.orbit.enabled = true;
      this._save();
    };
    cv.addEventListener('pointerup', up, true);
    cv.addEventListener('pointercancel', up, true);
  }

  _hit(ndc) {
    if (!this.rig) return null;
    this.ray.setFromCamera(ndc, this.ed.camera);
    const targets = dynMeshes(this.rig.root).map((d) => d.mesh).filter((m) => m.visible);
    return this.ray.intersectObjects(targets, false)[0] || null;
  }

  // ---------- 🖱 modo shape: qué shape (parte del modelo u otro tipo) hay bajo el ratón ----------
  _meshKey(mesh) {
    for (const [key, W] of this.work || []) if (W.mesh === mesh) return key;
    return null;
  }

  _shapeAt(hit) {
    if (!hit?.face || !this.work) return null;
    const key = this._meshKey(hit.object);
    const W = key && this.work.get(key);
    if (!W) return null;
    let brush = 0, best = 32;   // el tipo con más fuerza en esa cara manda
    for (const i of [hit.face.a, hit.face.b, hit.face.c]) {
      const b = W.b?.[i] || 0, w = W.w?.[i] || 0;
      if (b && w > best) { best = w; brush = b; }
    }
    if (brush) {
      const bid = this.brushes()[brush - 1]?.id || null;
      if (!bid || bid === this.shapeTarget) return null;   // un tipo no choca consigo mismo
      return { id: typeTarget(bid), kind: 'type', brushId: bid };
    }
    return { id: partTarget(key), kind: 'part', key };
  }

  _selectedTargets() {
    if (!this.shapeSelect || !this.shapeTarget) return new Set();
    return new Set(readCollisionCfg(this.model, this.shapeTarget).targets);
  }

  _clearOutline() {
    for (const o of this.outlines) { o.parent?.remove(o); o.geometry.dispose(); o.material.dispose(); }
    this.outlines = [];
  }

  // Contorno (outline) del shape señalado (parte del modelo u otro tipo dinámico), sigue al esqueleto.
  _updateOutline() {
    this._clearOutline();
    const sh = this.hoverShape;
    if (!this.shapeSelect || !sh || !this.work) return;
    const bi = sh.kind === 'type' ? this.brushes().findIndex((b) => b.id === sh.brushId) : -1;
    if (sh.kind === 'type' && bi < 0) return;
    for (const [key, W] of this.work) {
      if (sh.kind === 'part' && key !== sh.key) continue;
      const mesh = W.mesh, src = mesh.geometry;
      if (!mesh.visible || !mesh.parent || !W.overlay) continue;
      const count = src.attributes.position.count, c = new Float32Array(count * 4);
      let any = false;
      for (let i = 0; i < count; i++) {
        const match = sh.kind === 'type'
          ? (W.b[i] || 0) === bi + 1 && (W.w[i] || 0) > 32
          : !(W.b[i] && (W.w[i] || 0) > 32);
        if (match) { c[i * 4] = 0; c[i * 4 + 1] = 0.9; c[i * 4 + 2] = 1; c[i * 4 + 3] = 1; any = true; }
      }
      if (!any) continue;
      const geo = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) if (src.attributes[k]) geo.setAttribute(k, src.attributes[k]);
      if (src.index) geo.setIndex(src.index);
      geo.setAttribute('color', new THREE.BufferAttribute(c, 4));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, wireframe: true });
      let ov;
      if (mesh.isSkinnedMesh) { ov = new THREE.SkinnedMesh(geo, mat); ov.bind(mesh.skeleton, mesh.bindMatrix); ov.bindMode = mesh.bindMode; }
      else ov = new THREE.Mesh(geo, mat);
      ov.position.copy(mesh.position); ov.quaternion.copy(mesh.quaternion); ov.scale.copy(mesh.scale);
      ov.userData.dynOverlay = true;
      ov.raycast = () => {};
      ov.frustumCulled = false;
      ov.renderOrder = 12;
      mesh.parent.add(ov);
      this.outlines.push(ov);
    }
  }

  _refreshOverlays() {
    for (const [key, W] of this.work || []) if (W.overlay) this._paintOverlay(W, key);
    this._updateOutline();
  }

  // El clic marca o desmarca el shape como colisionable con el tipo dinámico elegido.
  _toggleShape(sh) {
    if (!this.shapeTarget || !sh) return;
    const cfg = collisionCfg(this.model, this.shapeTarget);
    const cur = new Set(cfg.targets);
    const add = !cur.has(sh.id);
    if (add) cur.add(sh.id); else cur.delete(sh.id);
    setCollisionCfg(this.model, this.shapeTarget, { on: add ? true : cfg.on, targets: [...cur] });
    this.ed.app.commit('Colisión del tipo dinámico');
    this.hoverShape = sh;
    this._refreshOverlays();
    this.ed.renderRight();
  }

  setShapeSelect(on, targetId = null) {
    const nextTarget = on ? (targetId || this.shapeTarget || dynamicTypesOf(this.model)[0]?.brush.id || null) : null;
    if (on === this.shapeSelect && nextTarget === this.shapeTarget) return;
    if (on && this.painting) this.setPainting(false);
    this.shapeSelect = on;
    this.shapeTarget = nextTarget;
    this.hoverShape = null;
    const rig = this.rig;
    if (!rig) return;
    if (on) {
      // NO tocamos el esqueleto ni la animación: el modelo se queda exactamente como se veía.
      rig.dyn?.dispose(); rig.dyn = null;
      this.work = null;
      this._overlayOn(false);
      this._overlayOn(true);
      this._refreshOverlays();
    } else {
      if (this.cursor) this.cursor.visible = false;
      this._clearOutline();
      this._overlayOn(false);
      this.work = null;
      refreshPreviewDyn(rig, this.model);   // misma postura, misma animación; solo vuelve la simulación
    }
  }

  _cursor(hit, type = null) {
    if (!this.cursor) {
      this.cursor = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true, transparent: true, opacity: 0.35, depthTest: false }));
      this.cursor.renderOrder = 999;
      this.cursor.raycast = () => {};
      this.ed.scene.add(this.cursor);
    }
    this.cursor.visible = !!hit;
    if (!hit) return;
    this.cursor.position.copy(hit.point);
    if (this.shapeSelect) {
      this.cursor.scale.setScalar(0.025);
      this.cursor.material.color.set(type ? '#00e5ff' : '#888888');
    } else {
      this.cursor.scale.setScalar(this.radius);
      this.cursor.material.color.set(this.erase ? '#ff4040' : (this.brushes()[this.brush]?.color || '#ffffff'));
    }
  }

  // ---------- pintar ----------
  _ensureWork() {
    if (this.work) return;
    const m = this.model;
    this.work = new Map();
    for (const { mesh, key } of dynMeshes(this.rig.root)) {
      const n = mesh.geometry.attributes.position.count;
      this.work.set(key, { key, mesh, ...paintOf(m, key, n) });
    }
  }

  _dab(point) {
    this._ensureWork();
    const bi = this.brush + 1, s = this.strength;
    const inv = new THREE.Matrix4(), lp = new V(), ws = new V();
    for (const [, W] of this.work) {
      const mesh = W.mesh;
      if (!mesh.visible) continue;   // lo oculto no se pinta
      mesh.updateMatrixWorld(true);
      inv.copy(mesh.matrixWorld).invert();
      lp.copy(point).applyMatrix4(inv);
      mesh.getWorldScale(ws);
      const r = this.radius / Math.max(1e-6, (Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3), r2 = r * r;
      const P = mesh.geometry.attributes.position, A = P.array, st = P.itemSize;
      let touched = false;
      for (let i = 0; i < P.count; i++) {
        const dx = A[i * st] - lp.x, dy = A[i * st + 1] - lp.y, dz = A[i * st + 2] - lp.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r2) continue;
        const f = 1 - d2 / r2, add = Math.round(255 * s * f * f * 0.45);
        if (this.erase) {
          W.w[i] = Math.max(0, W.w[i] - add * 1.5);
          if (!W.w[i]) W.b[i] = 0;
        } else {
          if (W.b[i] !== bi) { W.b[i] = bi; W.w[i] = 0; }
          W.w[i] = Math.min(255, Math.max(W.w[i], Math.min(255, W.w[i] + add)));
        }
        touched = true;
      }
      if (touched) this._paintOverlay(W);
    }
  }

  // 🪣 rellenar toda una parte (camisa, pantalón, pelo…) con el pincel y la fuerza elegidos
  _fill(mesh) {
    this._ensureWork();
    const W = [...this.work.values()].find((x) => x.mesh === mesh);
    if (!W) return;
    const bi = this.brush + 1, v = Math.round(255 * this.strength);
    for (let i = 0; i < W.b.length; i++) {
      if (this.erase) { W.b[i] = 0; W.w[i] = 0; } else { W.b[i] = bi; W.w[i] = v; }
    }
    this._paintOverlay(W);
    this._save();
  }

  _save() {
    if (!this.work) return;
    const m = this.model;
    m.dyn ??= {};
    m.dyn.paint ??= {};
    for (const [key, W] of this.work) {
      const any = W.w.some((x) => x > 0);
      if (any) m.dyn.paint[key] = { b: b64(W.b), w: b64(W.w) };
      else delete m.dyn.paint[key];
    }
    this.ed.app.commit('Zonas dinámicas');
  }

  // ---------- ver lo pintado (capa de colores encima del modelo) ----------
  _overlayOn(on) {
    if (!on) {
      this._clearOutline();
      for (const o of this.overlays) { o.parent?.remove(o); o.geometry.dispose(); o.material.dispose(); }
      this.overlays = [];
      return;
    }
    if (this.overlays.length || !this.rig) return;
    this._ensureWork();
    for (const [, W] of this.work) {
      const mesh = W.mesh, g = mesh.geometry, geo = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) if (g.attributes[k]) geo.setAttribute(k, g.attributes[k]);
      if (g.index) geo.setIndex(g.index);
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      let ov;
      if (mesh.isSkinnedMesh) { ov = new THREE.SkinnedMesh(geo, mat); ov.bind(mesh.skeleton, mesh.bindMatrix); ov.bindMode = mesh.bindMode; }
      else ov = new THREE.Mesh(geo, mat);
      ov.position.copy(mesh.position); ov.quaternion.copy(mesh.quaternion); ov.scale.copy(mesh.scale);
      ov.userData.dynOverlay = true;
      ov.raycast = () => {};
      ov.frustumCulled = false;
      ov.renderOrder = 10;
      mesh.parent.add(ov);
      W.overlay = ov;
      this.overlays.push(ov);
      this._paintOverlay(W);
    }
  }

  _paintOverlay(W, key = W.key) {
    const ov = W.overlay;
    if (!ov) return;
    const C = ov.geometry.attributes.color, a = C.array;
    const B = this.brushes(), cols = B.map((b) => new THREE.Color(b.color || '#ffffff'));
    const selected = this._selectedTargets();
    const hover = new THREE.Color('#00e5ff'), mark = new THREE.Color('#7dff8a');
    const partId = partTarget(key);
    const partSel = this.shapeSelect && selected.has(partId);
    const partHov = this.shapeSelect && this.hoverShape?.id === partId;
    for (let i = 0; i < W.b.length; i++) {
      const b = W.b[i] || 0, w = W.w[i] || 0;
      if (!b || w <= 32) {
        if (partHov) { a[i * 4] = hover.r; a[i * 4 + 1] = hover.g; a[i * 4 + 2] = hover.b; a[i * 4 + 3] = 0.25; }
        else if (partSel) { a[i * 4] = mark.r; a[i * 4 + 1] = mark.g; a[i * 4 + 2] = mark.b; a[i * 4 + 3] = 0.28; }
        else a[i * 4 + 3] = 0;
        continue;
      }
      const c = cols[b - 1], id = B[b - 1]?.id;
      if (!c || !id) { a[i * 4 + 3] = 0; continue; }
      const alpha = 0.25 + 0.6 * (w / 255);
      const tId = typeTarget(id);
      if (this.shapeSelect && this.hoverShape?.id === tId) {
        a[i * 4] = hover.r; a[i * 4 + 1] = hover.g; a[i * 4 + 2] = hover.b; a[i * 4 + 3] = 0.85;
      } else if (this.shapeSelect && selected.has(tId)) {
        a[i * 4] = c.r * 0.45 + mark.r * 0.55; a[i * 4 + 1] = c.g * 0.45 + mark.g * 0.55; a[i * 4 + 2] = c.b * 0.45 + mark.b * 0.55; a[i * 4 + 3] = Math.max(0.6, alpha);
      } else {
        a[i * 4] = c.r; a[i * 4 + 1] = c.g; a[i * 4 + 2] = c.b; a[i * 4 + 3] = alpha;
      }
    }
    C.needsUpdate = true;
  }

  // ---------- modos ----------
  _refreshPaintView() {
    // Repinta encima del MISMO rig: no recargamos el modelo ni tocamos huesos/animación.
    this.work = null;
    this._overlayOn(false);
    if (this.rig) refreshPreviewDyn(this.rig, this.model);
    if (this.showZones || this.painting || this.shapeSelect) this._overlayOn(true);
  }

  setPainting(on) {
    if (on && this.shapeSelect) this.setShapeSelect(false);
    this.painting = on;
    const rig = this.rig;
    if (!rig) return;
    if (on) {
      // El modelo se queda en la postura/animación que tenía; solo se detiene la simulación.
      rig.dyn?.dispose(); rig.dyn = null;
      this.work = null;
      this._overlayOn(false);
      this._overlayOn(true);
    } else {
      if (this.cursor) this.cursor.visible = false;
      this._clearOutline();
      this._save();
      this._refreshPaintView();
    }
  }

  // la vista previa se ha rehecho (otro modelo, cambios…)
  onPreview() {
    this.applyHidden();
    this.work = null;
    this.overlays = [];
    this.outlines = [];
    if (!this.rig) return;
    if (this.painting) { this.painting = false; this.setPainting(true); return; }
    if (this.shapeSelect) { this.shapeSelect = false; this.setShapeSelect(true, this.shapeTarget); return; }
    if (this.showZones) this._overlayOn(true);
  }

  // entorno de prueba para la simulación del visor
  env(dt) {
    const T = this.test, r = this.rig?.root;
    T.t += dt;
    if (r) {
      // sacudida / ir y venir para ver cómo se mueve
      let x = 0, y = 0;
      if (T.shake > 0) { T.shake = Math.max(0, T.shake - dt); const k = T.shake / 0.8; x += Math.sin(T.t * 28) * 0.12 * k; y += Math.abs(Math.sin(T.t * 22)) * 0.06 * k; }
      if (T.move) x += Math.sin(T.t * 2.2) * 0.6;
      r.position.x = x; r.position.y = y;
    }
    const dir = T.dir * Math.PI / 180, gust = 0.6 + 0.3 * Math.sin(T.t * 1.4) + 0.2 * Math.sin(T.t * 4.1);
    return {
      wind: _envWind.set(Math.sin(dir), 0, Math.cos(dir)).multiplyScalar(T.wind * 6 * gust),
      waterAt: T.water ? () => 1e6 : null,
      groundAt: () => 0,
      collideRoots: [this.ed.scene],
      // Si el test tiene un personaje, se usa como jugador: así se prueba la
      // colisión real (cilindro + cuerpo) sin lanzar el juego.
      playerRig: this.ed.testShape?.shape === 'character' ? this.ed.testShape.mesh : null,
      camera: this.ed.camera,
    };
  }

  // ---------- panel ----------
  // ---------- partes del modelo (ocultar el cuerpo para pintar la ropa, o al revés) ----------
  applyHidden() {
    if (!this.rig) return;
    for (const { mesh, key } of dynMeshes(this.rig.root)) {
      if (mesh.userData._vis0 === undefined) mesh.userData._vis0 = mesh.visible;
      mesh.visible = mesh.userData._vis0 && !this.hidden.has(key);
    }
  }

  showAll() { this.hidden.clear(); this.applyHidden(); }

  partsSection() {
    if (!this.rig) return null;
    const parts = dynMeshes(this.rig.root).filter((d) => d.mesh.userData._vis0 !== false);
    if (parts.length < 2) return null;
    const R = () => { this.applyHidden(); this.ed.renderRight(); };
    return section('👁 Partes del modelo', help("**Partes del modelo**\nSección de configuración: Partes del modelo.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/dynpaint-partes-del-modelo.gif"),
      ...parts.map(({ mesh, key }, i) => el('div', { class: 'btn-row', style: { alignItems: 'center' } },
        check(!this.hidden.has(key), (v) => { if (v) this.hidden.delete(key); else this.hidden.add(key); R(); }, (mesh.name || 'Parte ' + (i + 1)).replace(/_/g, ' ')),
        el('div', { class: 'spacer', style: { flex: '1' } }),
        button('Solo esta', () => { this.hidden = new Set(parts.map((p) => p.key).filter((k) => k !== key)); R(); }, 'small'))),
      el('div', { class: 'btn-row' }, this.hidden.size ? button('👁 Ver todo', () => { this.hidden.clear(); R(); }, 'small') : null),
      hint('Oculta partes (cuerpo, ropa, pelo…) para pintar las zonas dinámicas o mirar sin que estorben. Solo se ocultan aquí, en el visor: en el juego se ve todo.'));
  }

  section(m) {
    const B = this.brushes(m);
    if (this.brush >= B.length) this.brush = 0;
    const cur = B[this.brush];
    const R = () => this.ed.renderRight();
    const commit = (l) => this.ed.app.commit(l);
    const painted = !!(m.dyn?.paint && Object.keys(m.dyn.paint).length);
    const list = el('div', { class: 'btn-row', style: { flexWrap: 'wrap' } }, ...B.map((b, i) => {
      const bt = button('', () => { this.brush = i; this.erase = false; R(); }, 'small' + (i === this.brush && !this.erase ? ' active' : ''));
      bt.append(el('span', { style: { display: 'inline-block', width: '10px', height: '10px', borderRadius: '50%', background: b.color, marginRight: '5px' } }), b.name);
      return bt;
    }));
    const params = BRUSH_PARAMS.map(([k, label, min, max, step]) => row(label, slider(brushDef(cur, k) ?? 0, (v, d) => {
      cur[k] = v;
      if (d) this._commitNow('Pincel ' + cur.name); else this._commitSoon('Pincel ' + cur.name);
    }, { min, max, step })));
    const sec = section('🌀 Zonas dinámicas', help("**Zonas dinámicas**\nSección de configuración: Zonas dinámicas.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/dynpaint-zonas-dinamicas.gif"),
      hint('Pinta las partes blandas del modelo: el pelo, la ropa o partes del cuerpo se moverán solas con la gravedad, el viento, el agua y el movimiento. Cada pincel se mueve a su manera.'),
      hint('En el agua la ropa se llena: se hincha hacia fuera, sube y se arruga en pliegues que se mueven; al salir se deshincha despacio. Pruébalo con «Dentro del agua».'),
      el('div', { class: 'btn-row' },
        button(this.painting ? '✋ Dejar de pintar' : '🖌 + Añadir zonas dinámicas', () => { this.setPainting(!this.painting); R(); }, this.painting ? 'small active' : 'small primary'),
        row('', check(this.showZones, (v) => { this.showZones = v; if (!this.painting) { this._overlayOn(false); this.work = null; if (v) this._overlayOn(true); } }, 'Ver zonas'))),
      el('div', { class: 'section-title' }, 'Pinceles'),
      list,
      el('div', { class: 'btn-row' },
        button('+ Nuevo pincel', () => { B.push({ ...cur, id: 'b' + Date.now().toString(36), name: cur.name + ' 2', color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0') }); this.brush = B.length - 1; commit('Nuevo pincel'); R(); }, 'small'),
        B.length > 1 ? button('🗑 Quitar pincel', () => { this._removeBrush(m, this.brush); R(); }, 'small') : null),
      row('Nombre', text(cur.name, (v) => { cur.name = v || cur.name; commit('Pincel'); R(); })),
      row('Color', color(cur.color || '#ffffff', (v, d) => {
        cur.color = v;
        if (d) { this._commitNow('Pincel'); this.work = null; if (this.overlays.length) { this._overlayOn(false); this._overlayOn(true); } }
        else this._commitSoon('Pincel');
      })),
      ...params,
      (cur.id === 'cloth' || cur.vertex) && m.dyn?.vertexCloth !== false ? hint('👕 La ropa por vértice se desliza sin tope. Marca «Movimiento máximo» si quieres limitar cuánto se aleja de su sitio.') : null,
      hint('💥 La colisión se ajusta por TIPO dinámico (pelo, ropa, cuerpo…), no por zona: mira «Colisión de tipos» más abajo.'),
      row('', check(m.dyn?.vertexCloth !== false, (v) => { m.dyn ??= {}; m.dyn.vertexCloth = v; commit('Ropa realista'); this._refreshPaintView(); R(); }, 'Ropa realista (simular por vértice)')),
      hint('La ropa se simula vértice a vértice: pliegues, cizalla, flexión, fricción y autocolisión, sin atravesar shapes. El pelo y el cuerpo siguen por grupos (más barato). Desactívalo si necesitas más FPS.'),
      row('', check(!!m.dyn?.clothMaxDist, (v) => { m.dyn ??= {}; m.dyn.clothMaxDist = v; commit('Movimiento máximo'); this._refreshPaintView(); R(); }, 'Movimiento máximo (ropa por vértice)')),
      hint('Sin marcar, la ropa por vértice puede deslizarse lateralmente sin límite. Márcalo para que ningún vértice se aleje más de «Movimiento máximo» del pincel «Ropa» (el resto de tipos no se ven afectados).'),
      el('div', { class: 'section-title' }, 'Pintar'),
      el('div', { class: 'btn-row' },
        button('🖌 Pintar', () => { this.erase = false; this.fill = false; R(); }, 'small' + (!this.erase && !this.fill ? ' active' : '')),
        button('🪣 Rellenar parte', () => { this.erase = false; this.fill = true; R(); }, 'small' + (this.fill && !this.erase ? ' active' : ''), 'Clic en una parte (camisa, pantalón, pelo…): se pinta entera con este pincel y la fuerza elegida'),
        button('🧽 Borrar', () => { this.erase = true; R(); }, 'small' + (this.erase ? ' active' : ''))),
      this.fill ? hint(this.erase ? '🪣🧽 Clic en una parte: se borra entera.' : '🪣 Clic en una parte del modelo: se rellena entera con «' + cur.name + '» y la fuerza de abajo. Oculta las demás partes (👁) si estorban.') : null,
      row('Tamaño (m)', slider(this.radius, (v) => { this.radius = v; }, { min: 0.01, max: 0.6, step: 0.005 })),
      row('Fuerza', slider(this.strength, (v) => { this.strength = v; }, { min: 0.05, max: 1, step: 0.05 })),
      hint('Pinta más fuerte donde se tiene que mover más (por ejemplo, las puntas del pelo) y suave cerca de donde está sujeto. Arrastra sobre el modelo para pintar; fuera del modelo, la cámara gira como siempre.'),
      painted ? el('div', { class: 'btn-row' },
        button('Borrar este pincel', () => { this._clear(m, this.brush); R(); }, 'small'),
        button('Borrar todo', () => { if (confirm('¿Borrar todas las zonas dinámicas pintadas?')) { delete m.dyn.paint; m.dyn.collision = {}; commit('Zonas dinámicas'); this._refreshPaintView(); R(); } }, 'small danger')) : null,
      el('div', { class: 'section-title' }, 'Probar'),
      row('Viento', slider(this.test.wind, (v) => { this.test.wind = v; }, { min: 0, max: 2, step: 0.05 })),
      row('Dirección (°)', slider(this.test.dir, (v) => { this.test.dir = v; }, { min: 0, max: 360, step: 5 })),
      row('', check(this.test.water, (v) => { this.test.water = v; }, 'Dentro del agua (flota)')),
      row('', check(this.test.move, (v) => { this.test.move = v; }, 'Ir y venir')),
      el('div', { class: 'btn-row' }, button('💥 Sacudir', () => { this.test.shake = 0.8; }, 'small')),
      hint('En el juego usan el viento del mundo (🌍 Mundo → Viento), el agua y cómo se mueve el personaje.'));
    return sec;
  }

  // 💥 Configuración por TIPO dinámico. Cada tipo elige contra qué partes y otros tipos choca;
  // el mundo (otros modelos, decorado y suelo) choca siempre cuando el tipo está activo.
  collisionSection(m) {
    const types = dynamicTypesOf(m);
    const targets = this.rig ? collisionTargets(m, this.rig.root) : [];
    const parts = targets.filter((t) => t.kind === 'part');
    const R = () => this.ed.renderRight();
    const commit = (l) => this.ed.app.commit(l);
    const activeBrush = this.shapeSelect && types.find((t) => t.brush.id === this.shapeTarget)?.brush;
    const mode = types.length ? el('div', { class: 'btn-row' },
      this.shapeSelect
        ? button('✋ Salir del modo shape', () => { this.setShapeSelect(false); R(); }, 'small active')
        : null,
      el('span', { class: 'hint', style: { margin: '0' } }, this.shapeSelect
        ? `Eligiendo shapes colisionables para «${activeBrush?.name || this.shapeTarget}»: pasa el ratón sobre una parte del modelo (se verá con contorno) y haz clic para marcarla en verde.`
        : 'Pulsa «🖱 Elegir shapes» en un tipo dinámico y haz clic sobre las partes del modelo con las que debe chocar.')) : null;
    const dot = (t) => el('span', { class: 'target-label' },
      t.kind === 'type' ? el('i', { class: 'target-dot', style: { background: t.color || '#ffffff' } }) : null,
      t.label);
    const rows = types.map(({ brush, index }) => {
      const id = brush.id;
      const cfg = collisionCfg(m, id);
      const available = targets.filter((t) => t.id !== typeTarget(id));
      const setTargets = (list) => { setCollisionCfg(m, id, { targets: list }); commit('Objetivos de colisión del tipo'); };
      const toggle = (t) => {
        const cur = new Set(collisionCfg(m, id).targets);
        if (cur.has(t.id)) cur.delete(t.id); else cur.add(t.id);
        setTargets([...cur]);
      };
      const box = (t) => check(cfg.targets.includes(t.id), () => toggle(t), dot(t));
      const picking = this.shapeSelect && this.shapeTarget === id;
      return el('div', { class: 'shape-row' + (picking ? ' hovered' : '') },
        el('div', { class: 'section-title' },
          el('i', { class: 'target-dot', style: { background: brush.color || '#ffffff' } }),
          '💥 ' + (brush.name || 'Pincel ' + (index + 1)).replace(/_/g, ' ')),
        el('div', { class: 'btn-row' },
          button(picking ? '✋ Listo (shapes)' : '🖱 Elegir shapes', () => { this.setShapeSelect(!picking, id); R(); }, 'small' + (picking ? ' active' : ' primary'))),
        row('', check(cfg.on, (v) => { setCollisionCfg(m, id, { on: v }); commit('Colisión del tipo dinámico'); }, 'Aplicar colisiones')),
        cfg.on ? row('Grosor (m)', slider(cfg.radius, (v, d) => {
          setCollisionCfg(m, id, { radius: v });
          if (d) this._commitNow('Colisión del tipo dinámico'); else this._commitSoon('Colisión del tipo dinámico');
        }, { min: 0.005, max: 0.4, step: 0.005 })) : null,
        cfg.on ? row('Fuerza', slider(cfg.force, (v, d) => {
          setCollisionCfg(m, id, { force: v });
          if (d) this._commitNow('Colisión del tipo dinámico'); else this._commitSoon('Colisión del tipo dinámico');
        }, { min: 0, max: 1, step: 0.05 })) : null,
        cfg.on && available.length ? el('div', { class: 'shape-parts' },
          parts.length ? el('div', { class: 'section-title' }, 'Partes no dinámicas del modelo') : null,
          ...parts.map(box),
          available.some((t) => t.kind === 'type') ? el('div', { class: 'section-title' }, 'Otros tipos dinámicos') : null,
          ...available.filter((t) => t.kind === 'type').map(box),
          el('div', { class: 'btn-row' },
            button('Ninguno', () => setTargets([]), 'small'),
            button('Todos', () => setTargets(available.map((t) => t.id)), 'small'))) : null);
    });
    return section('💥 Colisión de tipos dinámicos', help("**Colisión de tipos dinámicos**\nSección de configuración: Colisión de tipos dinámicos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/dynpaint-colision-de-tipos-dinamicos.gif"),
      mode,
      ...rows,
      hint(types.length
        ? 'Cada tipo (pelo, ropa, cuerpo, pincel personalizado) elige con qué choca: partes no dinámicas del modelo y otros tipos. El mundo choca siempre en los tipos con «Aplicar colisiones» activado. La fuerza ajusta lo suave del contacto, pero la ropa nunca atraviesa: si entra en un shape, sale hasta la superficie.'
        : 'Pinta zonas dinámicas en la pestaña «Dinámico»: cada tipo podrá elegir sus colisiones aquí.'));
  }

  _removeBrush(m, k) {
    const B = this.brushes(m);
    const removedId = B[k]?.id;
    // la pintura de ese pincel se borra y los demás se renumeran
    for (const [key, p] of Object.entries(m.dyn.paint || {})) {
      const n = atob(p.b).length, { b, w } = paintOf(m, key, n);
      for (let i = 0; i < n; i++) { if (b[i] === k + 1) { b[i] = 0; w[i] = 0; } else if (b[i] > k + 1) b[i]--; }
      if (w.some((x) => x)) m.dyn.paint[key] = { b: b64(b), w: b64(w) }; else delete m.dyn.paint[key];
    }
    if (removedId) {
      if (m.dyn.collision) delete m.dyn.collision[removedId];
      for (const cfg of Object.values(m.dyn.collision || {})) {
        if (Array.isArray(cfg.targets)) cfg.targets = cfg.targets.filter((t) => t !== typeTarget(removedId));
      }
    }
    B.splice(k, 1);
    this.brush = Math.max(0, k - 1);
    this.ed.app.commit('Quitar pincel');
    this._refreshPaintView();
  }

  _clear(m, k) {
    const id = this.brushes(m)[k]?.id;
    for (const [key, p] of Object.entries(m.dyn.paint || {})) {
      const n = atob(p.b).length, { b, w } = paintOf(m, key, n);
      for (let i = 0; i < n; i++) if (b[i] === k + 1) { b[i] = 0; w[i] = 0; }
      if (w.some((x) => x)) m.dyn.paint[key] = { b: b64(b), w: b64(w) }; else delete m.dyn.paint[key];
    }
    if (id) {
      if (m.dyn.collision) delete m.dyn.collision[id];
      for (const cfg of Object.values(m.dyn.collision || {})) {
        if (Array.isArray(cfg.targets)) cfg.targets = cfg.targets.filter((t) => t !== typeTarget(id));
      }
    }
    this.ed.app.commit('Zonas dinámicas');
    this._refreshPaintView();
  }
}

// la vista previa del editor: zonas nuevas con lo pintado ahora
export function refreshPreviewDyn(rig, model) {
  rig.dyn?.dispose();
  rig.dyn = model.dyn?.paint && Object.keys(model.dyn.paint).length ? new DynZones(rig, model) : null;
}
