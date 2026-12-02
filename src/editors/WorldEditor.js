// Editor de mundos: terreno modular por casillas, rampas, generadores, decorado y mapas JSON
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Terrain, TILE_TYPES, HEIGHT_STEP, MIN_H, MAX_H, DIR_NAMES, worldToTile, getTile, tileCenterXZ, generateTerrain, resizeWorld } from '../engine/TerrainSystem.js';
import { setupEnvironment, DAY_DEFAULTS, fmtHour } from '../engine/Environment.js';
import { buildEntityObject } from '../engine/EntityFactory.js';
import { fitFloorsToWalls } from '../engine/BuildSystem.js';
import { PROPS } from '../engine/PropLibrary.js';
import { createEntity } from '../engine/ProjectData.js';
import { PATH_TYPES, PATH_MODES, createPath } from '../engine/PathSystem.js';
import { GRASS_LEVELS, setGrassLevel, ensureGrassString } from '../engine/GrassSystem.js';
import { WEATHER_PRESETS, WeatherSystem, defaultWeather, migrateWeather, migratePuddle, RAIN_TYPES, RAIN_MATERIAL_PRESETS, defaultRainTypes, migrateRainTypes, SNOW_TYPES, defaultSnowTypes, migrateSnowTypes } from '../engine/WeatherSystem.js';
import { WATER_DEFAULTS, LAVA_DEFAULTS, waterSettings, lavaSettings, paintWater, floodWater, removeWater, hasWater, setWaterAssetLoader } from '../engine/WaterSystem.js';
import { setMarineProject, marineSpecies, MARINE_KINDS, FISH_DIETS, HABITATS, DEFAULT_SPECIES, newSpecies } from '../engine/MarineLife.js';
import { AssetStore } from '../engine/AssetStore.js';
import { getGraphics } from '../engine/Graphics.js';
import { aiGenerateMap } from '../engine/AIGenerators.js';
import { openAIDialog } from '../ui/AIDialog.js';
import { clamp, round, disposeObject, uid } from '../engine/utils.js';
import { wettable, updateSnow, clearSnow } from '../engine/Wetness.js';
import { el, section, row, button, num, select, check, slider, color, clear, hint, text, vec3, help } from '../ui/ui.js';
import { withBadge } from '../ui/Loading.js';

const TOOLS = {
  paint: { label: '🖌️ Pintar', tip: 'Cambia el material de las casillas' },
  raise: { label: '⬆️ Elevar', tip: 'Sube un nivel' },
  lower: { label: '⬇️ Bajar', tip: 'Baja un nivel' },
  flatten: { label: '▬ Aplanar', tip: 'Iguala a la altura de la primera casilla pulsada' },
  ramp: { label: '◢ Rampa', tip: 'Convierte la casilla en rampa' },
  block: { label: '■ Bloque', tip: 'Quita la rampa (vuelve a bloque)' },
  erase: { label: '✕ Vacío', tip: 'Borra casillas (agujeros)' },
  prop: { label: '🌲 Decorar', tip: 'Coloca piezas de decorado' },
  unprop: { label: '🧹 Quitar deco', tip: 'Borra decorados con un clic' },
  path: { label: '🛣️ Caminos', tip: 'Caminos, carreteras, rampas y puentes' },
  grass: { label: '🌿 Hierba', tip: 'Pinta o borra el césped (tecla H)' },
  water: { label: '💧 Agua / Lava', tip: 'Lagos, ríos, piscinas, cascadas y lava con altura y profundidad' },
  cave: { label: '⛏️ Cuevas', tip: 'Excava cuevas y túneles en el terreno, hacia cualquier lado' },
};

import { installTunnelTool, tunnelsOf } from './TunnelTool.js';

export class WorldEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1500);
    this.camera.position.set(0, 55, 50);
    this.content = new THREE.Group();
    this.scene.add(this.content);
    this.tool = 'raise';
    this.paintType = 'grass';
    this.brush = 1;
    this.rampDir = 0;
    this.rampRise = 2;
    this.propKey = 'tree';
    this.propRandomRot = true;
    this.propSnap = false;
    this.genKind = 'island';
    this.genSeed = 7;
    this.lastRev = -1;
    this.needsRebuild = false;
    this.pathId = null;
    this.pointIdx = -1;
    this.tunnelId = null; this.tPointIdx = -1; this.tunnelDrawing = false;
    this.drawing = false;
    this.newPathType = 'dirt';
    this.grassMode = 'add';
    this.grassLevel = 2;
    this.handles = new THREE.Group();
    this.scene.add(this.handles);
    this.waterMode = 'paint';
    this.waterKind = 'water';
    this.waterLevel = 1;      // altura de la superficie (m)
    this.waterDepth = 1;      // profundidad (m)
    this.waterAuto = false;
    this.flowSpeed = 1;       // corriente pintada (m/s)
    this.flowArrows = new THREE.Group();
    this.flowArrows.renderOrder = 15;
    this.fixedH = null;
    this.caveMode = 'dig';
    this.caveR = 1.5;
    this.tunnelR = 1.6;
    this.tunnelY = null;
    this.tunnel = null;       // túnel que se está dibujando { pts: [] }
    this.caveCursor = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffb020, wireframe: true, transparent: true, opacity: 0.5, depthTest: false }));
    this.caveCursor.visible = false;
    this.caveCursor.renderOrder = 20;
    this.tunnelPreview = new THREE.Group();       // altura fija para aplanar / subir hasta / bajar hasta (m)
    this.pathFixedY = null;   // altura fija para los puntos nuevos de caminos y puentes
    this.picking = null;      // { label, set(y) } mientras se elige una altura con el ratón
    // plano que enseña la altura que se va a elegir
    this.pickPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x4fd1ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
    this.pickPlane.rotation.x = -Math.PI / 2;
    this.pickPlane.renderOrder = 12;
    this.pickPlane.visible = false;
    this.scene.add(this.pickPlane);
    // indicador de unión con otro camino
    this.snapMarker = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.09, 8, 32), new THREE.MeshBasicMaterial({ color: 0x4fd1ff, depthTest: false }));
    this.snapMarker.rotation.x = Math.PI / 2;
    this.snapMarker.renderOrder = 11;
    this.snapMarker.visible = false;
    this.scene.add(this.snapMarker);
  }

  get path() { return (this.world.paths || []).find((p) => p.id === this.pathId) || null; }

  get project() { return this.app.project; }
  get world() { return this.app.project.world; }

  init() {
    const canvas = this.app.engine.canvas;
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.orbit.maxPolarAngle = Math.PI * 0.49;
    this.orbit.enabled = false;

    this.cursor = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffb020 }));
    this.cursor.visible = false;
    this.scene.add(this.cursor);

    // Ratón: clic izquierdo aplica, clic derecho orbita.
    // Táctil: un dedo aplica (o toca), dos dedos mueven la cámara; el botón ✋ Cámara cambia el modo.
    this.pointers = new Map();
    this.camMode = false;
    this.applyTouchMode();
    const tap = (e) => ({ clientX: e.clientX, clientY: e.clientY, button: 0 });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const touch = e.pointerType === 'touch';
      if (touch && this.pointers.size > 1) return this.cancelGesture();
      if ((touch && this.camMode) || e.button !== 0) return;
      if (this.picking) { this.finishPick(e); return; }
      const tunnelMode = this.tool === 'cave' && this.caveMode === 'tunnel';
      const tapTool = this.tool === 'prop' || this.tool === 'unprop' || (this.tool === 'path' && !this.hitHandle(e)) || (tunnelMode && !this.rayFrom(e).intersectObjects((this.tunnelHandles?.children || []).filter((c) => c.isMesh && c.userData.tPoint !== undefined), false)[0]);
      if (touch && tapTool) { this.pendingTap = { id: e.pointerId, e: tap(e) }; return; }
      if (this.tool === 'path') return this.pathDown(e);
      if (tunnelMode) return this.tunnelDown(e);
      this.stroke = { done: new Set(), flatH: null, changed: false };
      this.applyAt(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const pt = this.pointers.get(e.pointerId);
      if (this.pendingTap?.id === e.pointerId && pt && Math.hypot(e.clientX - pt.x, e.clientY - pt.y) > 12) this.pendingTap = null;
      if (e.pointerType === 'touch' && (this.camMode || this.pointers.size > 1)) return;
      this.touchWater(e);
      if (this.picking) { this.previewPick(e); return; }
      if (this.tool === 'cave' && this.caveMode === 'tunnel') { if (this.tunnelDrawing) this.caveHover(e); else this.caveCursor.visible = false; this.cursor.visible = false; this.tunnelMove(e); return; }
      if (this.tool === 'cave') { this.caveHover(e); if (this.stroke && e.buttons & 1) this.applyCave(e); return; }
      if (this.tool === 'path') return this.pathMove(e);
      this.hover(e);
      if (this.stroke && e.buttons & 1 && this.tool !== 'prop' && this.tool !== 'unprop') this.applyAt(e);
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (!this.active) return;
      if (this.pendingTap?.id === e.pointerId && e.type === 'pointerup' && this.pointers.size === 0) {
        const t = this.pendingTap.e;
        this.pendingTap = null;
        if (this.tool === 'path') this.pathDown(t);
        else if (this.tool === 'cave' && this.caveMode === 'tunnel') this.tunnelDown(t);
        else { this.stroke = { done: new Set(), flatH: null, changed: false }; this.applyAt(t); this.stroke = null; }
        return;
      }
      if (this.dragPoint) {
        this.dragPoint = false;
        this.orbit.enabled = true;
        this.snapMarker.visible = false;
        if (this.dragMoved) { this.app.commit('Mover punto del camino'); this.tryMergeAtPoint(); }
      }
      if (this.tunnelUp()) return;
      if (!this.stroke) return;
      if (this.stroke.changed) this.app.commit('Editar terreno');
      this.stroke = null;
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { this.cursor.visible = false; });
    this.inited = true;
  }

  activate() {
    setMarineProject(this.project);
    setWaterAssetLoader((id) => AssetStore.get(id, this.project.assets?.[id]));
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.renderModes = true;
    this.app.engine.setView(this);
    if (this.lastRev !== this.app.rev) this.refresh();
    this.renderPanels();
  }

  deactivate() { this.stopWeatherPreview(); this.tunnelDrawing = false; this.tunnelHandles?.clear(); this.active = false; this.orbit.enabled = false; this.cursor.visible = false; this.drawing = false; this.handles.clear(); this.snapMarker.visible = false; }

  // Previsualización del clima en el editor: usa el mismo WeatherSystem del juego,
  // pero sin sonido ni hooks, para ver cielo, lluvia, nieve, charcos, rayos y viento.
  startWeatherPreview(patch) {
    if (!this.env || !this.terrain) return;
    if (!this.weatherPreview) {
      this.weatherPreview = new WeatherSystem({
        env: this.env,
        project: { world: this.world },
        terrain: { water: this.terrain.water },
        camera: { position: new THREE.Vector3(0, 55, 0) },
        p: { pos: new THREE.Vector3() },
        spawnBaseY: this.terrain.heightAt(0, 0) || 0,
        timers: [], handles: [], audio: null, story: null, root: null,
        log: { log() {}, warn() {}, error() {} },
      });
    }
    this.weatherPreview.set(migrateWeather(patch), 0);
    this.weatherPreviewOn = true;
    // Nieve: superficie real (terreno + tejados de entidades) para que los copos
    // se detengan en la parte superior de los objetos y se acumule ahí.
    const S = this.terrain?.water?.splashes;
    const L = this.terrain?.water;
    if (S && L) {
      S._snowFollowCamera = false;
      L._snowFollowCamera = false;
      S.groundFn = (x, z, maxY) => this.terrain.heightAt(x, z) ?? 0;
      L.groundFn = S.groundFn;
      S.snowGroundFn = (x, z, y) => {
        this._ensureSnowIndex();
        const i = this._snowIdx;
        let best = this.terrain.heightAt(x, z);
        if (!Number.isFinite(best)) best = -Infinity;
        let handle = null;
        if (i) {
          const cell = i.cell;
          const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
          const bucket = i.grid.get(cx + ',' + cz);
          if (bucket) for (const k of bucket) {
            const e = i.list[k];
            if (!e) continue;
            if (x < e.box.min.x - 0.05 || x > e.box.max.x + 0.05 || z < e.box.min.z - 0.05 || z > e.box.max.z + 0.05) continue;
            const top = e.box.max.y;
            if (top <= y + 0.02 && top > best) { best = top; handle = e.obj; }
          }
        }
        if (!Number.isFinite(best)) return null;
        return { y: best, handle, kind: handle ? 'entity' : null };
      };
      L.snowGroundFn = S.snowGroundFn;
      S.snowHit = (x, y, z, size, info) => {
        const obj = info?.handle;
        if (!obj) return;
        this._snowHitObjs.add(obj);
        this._snowHitY.set(obj, y);
        this._snowObjs.add(obj);
      };
      L.snowHit = S.snowHit;
    }
    this._snowObjs = new Set();
    this._snowHitObjs = new Set();
    this._snowHitY = new Map();
    this._snowIdx = null;
    this._snowIdxBuiltAt = 0;
  }

  stopWeatherPreview() {
    this.weatherPreviewOn = false;
    if (this.weatherPreview) { this.weatherPreview.dispose(); this.weatherPreview = null; }
    const S = this.terrain?.water?.splashes;
    if (S) {
      S.count = 0; S.points.count = 0;
      S.clearWet?.();
      S.clearSnow?.();
      S.rain = 0;
      S.snow = 0;
    }
    // Limpia la nieve que se acumuló sobre los objetos del editor.
    if (this._snowObjs) { for (const obj of this._snowObjs) try { clearSnow(obj); } catch (e) {} this._snowObjs.clear(); }
    this._snowHitObjs?.clear();
    this._snowHitY?.clear();
  }

  _ensureSnowIndex() {
    const now = performance.now();
    const group = this.entityGroup;
    const n = group?.children?.length ?? 0;
    if (this._snowIdx && this._snowIdx.list.length === n && (now - this._snowIdxBuiltAt) < 3000) return;
    this._snowIdxBuiltAt = now;
    const cell = 4;
    const grid = new Map();
    const list = [];
    const box = new THREE.Box3();
    if (group) for (const obj of group.children) {
      if (obj.visible === false) continue;
      try { box.setFromObject(obj); } catch (e) { continue; }
      if (box.isEmpty()) continue;
      const clone = box.clone();
      const i = list.length;
      list.push({ obj, box: clone });
      for (let gx = Math.floor(clone.min.x / cell); gx <= Math.floor(clone.max.x / cell); gx++)
        for (let gz = Math.floor(clone.min.z / cell); gz <= Math.floor(clone.max.z / cell); gz++) {
          const key = gx + ',' + gz;
          const arr = grid.get(key);
          if (arr) arr.push(i); else grid.set(key, [i]);
        }
    }
    this._snowIdx = { cell, grid, list };
  }

  update(dt = 0) {
    this.orbit.update();
    this._fitBuilds(dt || 0.016);
    if (this.weatherPreviewOn && this.weatherPreview) {
      this.weatherPreview.game.spawnBaseY = this.terrain.heightAt(0, 0) || 0;
      // La nieve se genera sobre el terreno visible, no sobre la cámara (que
      // suele estar fuera del mapa). Así los copos caen dentro del terreno.
      this.weatherPreview.game.camera.position.set(0, this.camera.position.y, 0);
      const cam = this.camera.position;
      this.weatherPreview.update(dt);
      // El editor no tiene el bucle de agua del juego: sin esto los copos y
      // las gotas aparecen pero no caen ni dejan charco/nieve en el suelo.
      const renderer = this.app.engine.renderer;
      if (renderer) this.terrain?.water?.frame?.(renderer, this.camera, null, dt);
      // Nieve en objetos: los que no han recibido un copo este fotograma se
      // derriten poco a poco y se secan.
      if (this._snowObjs) {
        const hits = this._snowHitObjs;
        const hitY = this._snowHitY;
        const snow = this.weatherPreview.state?.snow ?? 0;
        for (const obj of [...this._snowObjs]) {
          try { wettable(obj); } catch (e) {}
          const s = obj.userData?.wet?.snow;
          const base = obj.position.y;
          if (snow > 0.01) {
            const top = hits.has(obj)
              ? (hitY.get(obj) ?? base)
              : (base + (s ? s.top + s.melt : 0));
            updateSnow(obj, dt || 0.016, true, top, snow);
          } else {
            updateSnow(obj, dt || 0.016, false, 0, snow);
            const s2 = obj.userData?.wet?.snow;
            if (!s2 || s2.k <= 0.001) { this._snowObjs.delete(obj); try { clearSnow(obj); } catch (e) {} }
          }
        }
        hits.clear();
        hitY.clear();
      }
    }
    if (this.needsRebuild) { this.needsRebuild = false; this.terrain.rebuild(); if (this.tool === 'water' && this.waterMode === 'flow') this.showFlowArrows(); }
    if (this.needsGrass) { this.needsGrass = false; this.terrain.rebuildGrass(); }
    if (this.needsCaves) { this.needsCaves = false; this.terrain.rebuildCaves(); }
    if (this.needsWaterOnly) { this.needsWaterOnly = false; this.terrain.rebuildWater(); this.showFlowArrows(); }
    if (this.needsPaths) { this.needsPaths = false; this.terrain.rebuildPaths(); this.refreshHandles(); }
  }

  refresh() {
    this.lastRev = this.app.rev;
    this.stopWeatherPreview();
    for (const c of [...this.content.children]) { this.content.remove(c); if (c !== this.terrain?.group) disposeObject(c); }
    this.terrain?.dispose();
    this.env = setupEnvironment(this.scene, this.world, this.content);
    this.terrain = new Terrain(this.world);
    this.content.add(this.terrain.group);
    this.entityGroup = new THREE.Group();
    this.content.add(this.entityGroup);
    for (const ent of this.project.entities) {
      if (ent.active === false || ent.visible === false) continue;
      this.entityGroup.add(buildEntityObject(ent, this.project, { editor: true }));
    }
    this._fitSig = '';
    this._fitT = 0;
    this._fitBuilds(1);
    this.refreshHandles();
  }

  // Igual que en Escena y en el juego: las paredes recortan los suelos donde se tocan,
  // el último muro manda en las esquinas y el techo tapa la punta del muro de abajo.
  _fitBuilds(dt) {
    this._fitT = (this._fitT || 0) - dt;
    if (this._fitT > 0 || !this.entityGroup) return;
    this._fitT = 0.5;
    const list = [];
    let sig = '';
    for (const o of this.entityGroup.children) {   // en orden de colocación: el último muro manda en las esquinas
      if (!o.userData.buildPiece) continue;
      list.push(o);
      let n = 0;
      o.traverse((m) => { if (m.isMesh) n++; });   // los modelos de las Parts llegan más tarde
      sig += o.id + ':' + n + ';';
    }
    if (sig === this._fitSig) return;
    this._fitSig = sig;
    try { fitFloorsToWalls(list); } catch (e) { console.warn('Suelos:', e); }
  }

  // ---------- Táctil ----------
  applyTouchMode() {
    this.orbit.touches = this.camMode
      ? { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
      : { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
  }

  // Un segundo dedo cancela el trazo en curso (era un gesto de cámara)
  cancelGesture() {
    this.pendingTap = null;
    const changed = this.stroke?.changed || (this.dragPoint && this.dragMoved);
    this.stroke = null;
    if (this.dragPoint) { this.dragPoint = false; this.orbit.enabled = true; }
    if (changed) { this.app.project = JSON.parse(this.app.snapshot); this.refresh(); this.renderPanels(); }
  }

  hitHandle(e) {
    return !!this.rayFrom(e).intersectObjects(this.handles.children.filter((c) => c.isMesh), false)[0];
  }

  // ---------- Caminos ----------
  refreshHandles() {
    for (const c of [...this.handles.children]) { this.handles.remove(c); c.geometry?.dispose(); }
    const p = this.path;
    if (!p || this.tool !== 'path' || !this.active) return;
    const pts = p.points.map((a) => new THREE.Vector3(a[0], a[1] + 0.15, a[2]));
    pts.forEach((v, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(i === this.pointIdx ? 0.45 : 0.32, 16, 12), new THREE.MeshBasicMaterial({ color: i === this.pointIdx ? 0xffb020 : 0xffffff, depthTest: false }));
      m.position.copy(v);
      m.renderOrder = 10;
      m.userData.pointIndex = i;
      this.handles.add(m);
      // línea vertical hasta el suelo para ver la altura
      const g = this.terrain.heightAt(v.x, v.z);
      if (isFinite(g) && v.y - g > 0.4) this.handles.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([v, new THREE.Vector3(v.x, g, v.z)]), new THREE.LineDashedMaterial({ color: 0xffb020 })));
    });
    if (pts.length > 1) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffb020, depthTest: false }));
      line.renderOrder = 9;
      this.handles.add(line);
    }
  }

  rayFrom(e) { const r = new THREE.Raycaster(); r.setFromCamera(this.app.engine.pointer(e), this.camera); return r; }

  // ---------- Uniones: los puntos se pegan a otros caminos (Alt para no pegar) ----------
  snapTarget(x, z, skipId, e) {
    if (e?.altKey) return null;
    let best = null;
    for (const q of this.world.paths || []) {
      if (q.id === skipId) continue;
      const S = this.terrain.paths.sample(q);
      if (S.length < 2) continue;
      const w = q.width || PATH_TYPES[q.type]?.width || 2, free = q.mode === 'free';
      const surf = (sx, sz, sy) => (free ? sy : this.terrain.heightAt(sx, sz));
      for (const [k, en] of [[0, S[0]], [q.points.length - 1, S[S.length - 1]]]) {
        const d = Math.hypot(en.x - x, en.z - z);
        if (d < Math.max(2.2, w * 0.7) && (!best || d < best.d)) best = { d, x: en.x, z: en.z, y: surf(en.x, en.z, en.y), kind: 'end', path: q, pointIndex: k };
      }
      const n = this.terrain.paths.nearestOn(S, x, z);
      if (n && n.d < Math.max(1.4, w * 0.55) && (!best || n.d + 0.6 < best.d)) best = { d: n.d, x: n.x, z: n.z, y: surf(n.x, n.z, n.y), kind: 'side', path: q };
    }
    return best;
  }

  showSnap(t) {
    this.snapMarker.visible = !!t;
    if (t) { this.snapMarker.position.set(t.x, t.y + 0.25, t.z); this.snapMarker.material.color.set(t.kind === 'end' ? 0x33d17a : 0x4fd1ff); }
  }

  // Si el extremo de este camino toca el extremo de otro del mismo tipo, se convierten en uno solo
  tryMergeAtPoint() {
    const p = this.path;
    if (!p || p.points.length < 2) return false;
    const last = this.pointIdx === p.points.length - 1, first = this.pointIdx === 0;
    if (!last && !first) return false;
    const pt = p.points[this.pointIdx];
    const other = (this.world.paths || []).find((q) => q.id !== p.id && q.type === p.type && q.mode === p.mode && q.points.length > 1 &&
      [q.points[0], q.points[q.points.length - 1]].some((e) => Math.hypot(e[0] - pt[0], e[2] - pt[2]) < 0.05));
    if (!other) return false;
    if (first) p.points.reverse();
    const op = Math.hypot(other.points[0][0] - pt[0], other.points[0][2] - pt[2]) < 0.05 ? other.points.slice(1) : other.points.slice(0, -1).reverse();
    p.points.push(...op.map((a) => [...a]));
    this.world.paths = this.world.paths.filter((q) => q !== other);
    this.pointIdx = -1;
    this.drawing = false;
    this.app.commit('Unir caminos');
    this.app.toast(`Unido con «${other.name}»`);
    this.needsPaths = true;
    this.refreshHandles();
    this.renderLeft();
    return true;
  }

  pathDown(e) {
    const ray = this.rayFrom(e);
    const h = ray.intersectObjects(this.handles.children.filter((c) => c.isMesh), false)[0];
    if (h) {
      this.pointIdx = h.object.userData.pointIndex;
      this.dragPoint = true;
      this.dragMoved = false;
      this.orbit.enabled = false;
      this.refreshHandles();
      this.renderLeft();
      return;
    }
    const p = this.path;
    if (this.drawing && p) {
      const hit = ray.intersectObjects([...this.terrain.meshes, ...this.terrain.paths.meshes], false)[0];
      if (!hit) return;
      const snap = this.snapTarget(hit.point.x, hit.point.z, p.id, e);
      // primer punto sobre el extremo de un camino igual: seguir ese camino en vez de crear otro
      if (snap?.kind === 'end' && !p.points.length && snap.path.type === p.type && snap.path.mode === p.mode) {
        const q = snap.path;
        if (snap.pointIndex === 0) q.points.reverse();
        this.world.paths = this.world.paths.filter((x) => x !== p);
        this.pathId = q.id;
        this.pointIdx = q.points.length - 1;
        this.app.commit('Continuar camino');
        this.app.toast(`Continuando «${q.name}»`);
        this.showSnap(null);
        this.refreshHandles();
        this.renderLeft();
        return;
      }
      const x = snap ? snap.x : hit.point.x, z = snap ? snap.z : hit.point.z;
      let y = snap ? snap.y : this.pathFixedY !== null ? this.pathFixedY : hit.point.y;
      if (!snap && this.pathFixedY !== null) p.mode = 'free';
      if (PATH_TYPES[p.type]?.bridge) y += snap ? 0.07 : 0.1;
      p.points.push([round(x, 2), round(y, 2), round(z, 2)]);
      this.pointIdx = p.points.length - 1;
      this.app.commit(snap ? (snap.kind === 'end' ? 'Unir al extremo de ' : 'Cruce con ') + snap.path.name : 'Añadir punto al camino');
      if (snap) this.app.toast(snap.kind === 'end' ? `Unido a «${snap.path.name}»` : `Intersección con «${snap.path.name}»`);
      this.showSnap(null);
      if (snap?.kind === 'end' && p.points.length > 1 && this.tryMergeAtPoint()) return;
      this.needsPaths = true;
      this.renderLeft();
      return;
    }
    // seleccionar un camino haciendo clic sobre él
    const ph = ray.intersectObjects(this.terrain.paths.meshes, false)[0];
    if (ph) { this.pathId = ph.object.userData.pathId; this.pointIdx = -1; this.refreshHandles(); this.renderLeft(); }
  }

  pathMove(e) {
    const p = this.path;
    if (!this.dragPoint || !p || this.pointIdx < 0) {
      // al dibujar, enseña dónde se pegaría el siguiente punto
      if (this.drawing && p && !this.pointers?.size) { const h = this.raycast(e); this.showSnap(h ? this.snapTarget(h.point.x, h.point.z, p.id, e) : null); }
      return;
    }
    const hit = this.raycast(e);
    if (!hit) return;
    const pt = p.points[this.pointIdx];
    const isEnd = this.pointIdx === 0 || this.pointIdx === p.points.length - 1;
    const snap = isEnd ? this.snapTarget(hit.point.x, hit.point.z, p.id, e) : null;
    this.showSnap(snap);
    pt[0] = round(snap ? snap.x : hit.point.x, 2);
    pt[2] = round(snap ? snap.z : hit.point.z, 2);
    if (snap) pt[1] = round(snap.y + (PATH_TYPES[p.type]?.bridge ? 0.07 : 0), 2);
    else if (p.mode !== 'free') pt[1] = round(hit.point.y, 2);
    this.dragMoved = true;
    this.needsPaths = true;
  }

  newPath() {
    const p = createPath(this.newPathType);
    this.world.paths.push(p);
    this.pathId = p.id;
    this.pointIdx = -1;
    this.drawing = true;
    this.app.commit('Nuevo camino');
    this.refreshHandles();
    this.renderLeft();
  }

  movePointY(dy) {
    const p = this.path;
    if (!p || this.pointIdx < 0) return;
    p.mode = 'free';
    p.points[this.pointIdx][1] = round(p.points[this.pointIdx][1] + dy, 2);
    this.app.commit('Altura del punto');
    this.needsPaths = true;
    this.renderLeft();
  }

  // Ajusta las casillas bajo el camino a su altura (crea la explanación)
  conformTerrain() {
    const p = this.path;
    if (!p) return;
    const S = this.terrain.paths.sample(p);
    const w = this.world, half = (p.width || 2) / 2 + w.tileSize * 0.35;
    const done = new Set();
    for (const s of S) {
      const y = p.mode === 'free' ? s.y : this.terrain.heightAt(s.x, s.z);
      if (!isFinite(y)) continue;
      for (let f = -half; f <= half; f += w.tileSize * 0.5) {
        const { ix, iz } = worldToTile(w, s.x + s.sx * f, s.z + s.sz * f);
        const t = getTile(w, ix, iz);
        const key = iz * w.size + ix;
        if (!t || done.has(key) || TILE_TYPES[t.t]?.liquid && PATH_TYPES[p.type]?.bridge) continue;
        done.add(key);
        t.h = clamp(Math.round(y / HEIGHT_STEP), MIN_H, MAX_H);
        t.m = 'block';
        if (TILE_TYPES[t.t]?.liquid || t.t === 'void') t.t = 'dirt';
      }
    }
    this.app.commit('Adaptar terreno al camino');
    this.refresh();
  }

  raycast(e) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    return ray.intersectObjects(this.terrain.meshes, false)[0] || null;
  }

  tileFromHit(hit) {
    const p = hit.point.clone();
    if (hit.face) p.addScaledVector(hit.face.normal.clone().transformDirection(hit.object.matrixWorld), -0.01);
    return worldToTile(this.world, p.x, p.z);
  }

  hover(e) {
    if (this.tool === 'unprop' || this.tool === 'path') { this.cursor.visible = false; return; }
    const hit = this.raycast(e);
    if (!hit) { this.cursor.visible = false; return; }
    const ts = this.world.tileSize;
    if (this.tool === 'prop') {
      this.cursor.visible = true;
      this.cursor.scale.set(1, 0.2, 1);
      const p = this.propPos(hit.point);
      this.cursor.position.set(p.x, p.y + 0.1, p.z);
      return;
    }
    const { ix, iz } = this.tileFromHit(hit);
    const t = getTile(this.world, ix, iz);
    if (!t) { this.cursor.visible = false; return; }
    const [cx, cz] = tileCenterXZ(this.world, ix, iz);
    const size = ts * this.brush;
    this.cursor.visible = true;
    this.cursor.scale.set(size, 0.3, size);
    const cy = this.terrain.heightAt(cx, cz);
    this.cursor.position.set(cx, (isFinite(cy) ? cy : t.h * HEIGHT_STEP) + 0.15, cz);
  }

  propPos(point) {
    if (!this.propSnap) return point;
    const { ix, iz } = worldToTile(this.world, point.x, point.z);
    const [cx, cz] = tileCenterXZ(this.world, ix, iz);
    return new THREE.Vector3(cx, this.terrain.heightAt(cx, cz), cz);
  }

  // ---------- Seleccionar altura (para agua, lava, aplanar, subir/bajar, caminos y puentes) ----------
  startPick(label, set) {
    this.picking = { label, set };
    this.app.toast(`🎯 ${label}: haz clic en el terreno, el agua, un camino o un objeto para tomar su altura (Esc para cancelar)`, 4);
    this.renderOverlay();
  }

  pickHit(e) {
    const ray = this.rayFrom(e);
    const objs = [...this.terrain.meshes, ...this.terrain.paths.meshes, ...(this.terrain.water?.meshes || []).filter((m) => m.isMesh), ...this.content.children];
    const hit = ray.intersectObjects(objs, true)[0];
    if (!hit) return null;
    let y = hit.point.y;
    // en el agua, la altura es la de su nivel
    if (hit.object.userData.level !== undefined) y = hit.object.userData.level * HEIGHT_STEP;
    return { y: Math.round(y / HEIGHT_STEP) * HEIGHT_STEP, p: hit.point };
  }

  previewPick(e) {
    const h = this.pickHit(e);
    this.pickPlane.visible = !!h;
    if (!h) return;
    const s = 6 * this.world.tileSize;
    this.pickPlane.scale.set(s, s, 1);
    this.pickPlane.position.set(h.p.x, h.y + 0.02, h.p.z);
    const info = this.app.overlay.querySelector('.pick-info');
    if (info) info.textContent = `🎯 ${this.picking.label}: ${h.y.toFixed(1)} m`;
  }

  finishPick(e) {
    const h = this.pickHit(e);
    if (!h) return;
    const pk = this.picking;
    this.picking = null;
    this.pickPlane.visible = false;
    pk.set(h.y);
    this.app.toast(`Altura: ${h.y.toFixed(1)} m`);
    this.renderPanels();
  }

  cancelPick() { this.picking = null; this.pickPlane.visible = false; this.renderPanels(); }

  // botón + número de altura (m) que se puede elegir con el ratón
  heightRow(label, value, set, { allowNone = false } = {}) {
    const n = num(value ?? 0, (v) => set(v), { step: HEIGHT_STEP });
    return el('div', {},
      row(label, n, allowNone && value !== null ? button('✕', () => set(null), 'small', 'Sin altura fija') : null),
      el('div', { class: 'btn-row', style: { marginBottom: '6px' } }, button('🎯 Seleccionar altura', () => this.startPick(label, (y) => set(y)), 'small', 'Haz clic en el mundo para tomar la altura')));
  }


  // ---------- Cuevas ----------
  caveHit(e) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    const hit = ray.intersectObjects(this.terrain.meshes, false)[0];
    return hit ? { hit, dir: ray.ray.direction.clone() } : null;
  }

  caveHover(e) {
    if (!this.caveCursor.parent) this.scene.add(this.caveCursor);
    const h = this.caveHit(e);
    this.cursor.visible = false;
    if (!h) { this.caveCursor.visible = false; return; }
    const r = this.caveMode === 'tunnel' ? (this.tunnelSel?.r ?? this.tunnelR) : this.caveR;
    const c = this.caveMode === 'dig' ? h.hit.point.clone().addScaledVector(h.dir, r * 0.55) : this.caveMode === 'fill' ? h.hit.point.clone().addScaledVector(h.dir, -r * 0.2) : this.tunnelPoint(h.hit.point);
    this.caveCursor.position.copy(c);
    this.caveCursor.scale.setScalar(r);
    this.caveCursor.material.color.set(this.caveMode === 'fill' ? 0x8fd16b : 0xffb020);
    this.caveCursor.visible = true;
  }

  tunnelPoint(p) {
    const r = this.tunnelSel?.r ?? this.tunnelR;
    return new THREE.Vector3(p.x, (this.tunnelY !== null ? this.tunnelY : p.y) + r * 0.55, p.z);
  }

  applyCave(e) {
    const h = this.caveHit(e);
    if (!h) return;
    const w = this.world;
    w.caves ??= { ops: [], tunnels: [] };
    w.caves.ops ??= []; w.caves.tunnels ??= [];
    if (this.caveMode === 'tunnel') {
      if (this.stroke?.tunnelDone) return;
      if (this.stroke) this.stroke.tunnelDone = true;
      this.tunnel ??= { pts: [] };
      const p = this.tunnelPoint(h.hit.point);
      this.tunnel.pts.push([round(p.x, 2), round(p.y, 2), round(p.z, 2)]);
      this.showTunnel();
      this.renderLeft();
      return;
    }
    const r = this.caveR;
    const c = this.caveMode === 'dig' ? h.hit.point.clone().addScaledVector(h.dir, r * 0.55) : h.hit.point.clone().addScaledVector(h.dir, -r * 0.2);
    if (this.stroke?.lastCave && this.stroke.lastCave.distanceTo(c) < r * 0.35) return;
    if (this.stroke) this.stroke.lastCave = c.clone();
    if (w.caves.ops.length > 6000) { this.app.toast('Demasiadas excavaciones: usa un tamaño mayor'); return; }
    w.caves.ops.push([this.caveMode === 'dig' ? 1 : 2, round(c.x, 2), round(c.y, 2), round(c.z, 2), round(r, 2)]);
    if (this.stroke) this.stroke.changed = true;
    this.needsCaves = true;
  }

  finishTunnel() {
    const t = this.tunnel;
    this.tunnel = null;
    this.showTunnel();
    if (!t || t.pts.length < 2) { this.app.toast('El túnel necesita al menos 2 puntos'); this.renderLeft(); return; }
    this.world.caves ??= { ops: [], tunnels: [] };
    (this.world.caves.tunnels ??= []).push({ r: round(this.tunnelR, 2), pts: t.pts });
    this.app.commit('Túnel');
    this.terrain.rebuildCaves();
    this.renderLeft();
  }

  showTunnel() {
    const G = this.tunnelPreview;
    if (!G.parent) this.scene.add(G);
    for (const o of [...G.children]) { G.remove(o); o.geometry.dispose(); }
    if (!this.tunnel?.pts.length) return;
    const pts = this.tunnel.pts.map((p) => new THREE.Vector3(...p));
    for (const p of pts) { const s = new THREE.Mesh(new THREE.SphereGeometry(this.tunnelR, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffb020, wireframe: true, depthTest: false, transparent: true, opacity: 0.6 })); s.position.copy(p); s.renderOrder = 20; G.add(s); }
    if (pts.length > 1) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffb020, depthTest: false })); l.renderOrder = 20; G.add(l); }
  }

  // Flechas de corriente (modo 🌊 Corriente)
  showFlowArrows() {
    const G = this.flowArrows;
    for (const o of [...G.children]) { G.remove(o); o.dispose?.(); }
    if (!G.parent) this.scene.add(G);
    G.visible = this.active && this.tool === 'water' && this.waterMode === 'flow';
    const W = this.terrain.water;
    if (!G.visible || !W?.flow) return;
    const w = this.world, S = w.size, ts = w.tileSize, o = -S * ts / 2;
    let n = 0;
    for (let iz = 0; iz < S && n < 600; iz++) for (let ix = 0; ix < S && n < 600; ix++) {
      const t = w.tiles[iz * S + ix];
      if (!hasWater(t) || t.lq === 'lava') continue;
      const i = (iz * S + ix) * 2, vx = W.flow[i], vz = W.flow[i + 1], l = Math.hypot(vx, vz);
      if (l < 0.05) continue;
      const painted = t.fd !== undefined && t.fd !== null;
      const a = new THREE.ArrowHelper(new THREE.Vector3(vx / l, 0, vz / l), new THREE.Vector3(o + (ix + 0.5) * ts - vx / l * ts * 0.3, W.surfaceAt(o + (ix + 0.5) * ts, o + (iz + 0.5) * ts) + 0.08, o + (iz + 0.5) * ts - vz / l * ts * 0.3), ts * (0.3 + Math.min(0.5, l * 0.25)), painted ? 0x4fd1ff : 0xffffff, 0.35, 0.25);
      a.line.material.depthTest = false; a.cone.material.depthTest = false;
      G.add(a); n++;
    }
  }

  // Sube una imagen (svg/png/jpg) al proyecto y devuelve su id
  pickImage(cb) {
    if (!this.fileInput) {
      this.fileInput = el('input', { type: 'file', accept: 'image/*,.svg', style: { display: 'none' } });
      this.fileInput.addEventListener('change', async () => {
        const f = this.fileInput.files[0]; this.fileInput.value = '';
        if (!f || !this.onImage) return;
        await withBadge(`Cargando imagen «${f.name}»…`, async () => {
          const buf = await f.arrayBuffer(), ext = (f.name.split('.').pop() || 'png').toLowerCase(), id = uid('ast');
          await AssetStore.put(id, buf);
          this.project.assets[id] = { name: f.name, ext, size: buf.byteLength };
          this.onImage(id, f.name);
        });
      });
      document.body.append(this.fileInput);
    }
    this.onImage = cb;
    this.fileInput.click();
  }

  rebuildMarine() { const W = this.terrain.water; if (W) W.marine.build(waterSettings(this.world), getGraphics()); }

  // Pasar el ratón (o el dedo) por el agua la mueve
  touchWater(e) {
    const W = this.terrain?.water;
    if (!W?.meshes.length || (this._wt && performance.now() - this._wt < 45)) return;
    this._wt = performance.now();
    const hit = this.rayFrom(e).intersectObjects(W.meshes.filter((m) => m.isMesh && m.userData.water), false)[0];
    if (!hit) return;
    const last = this._wLast, p = hit.point;
    const sp = last ? Math.min(3, Math.hypot(p.x - last.x, p.z - last.z) * 4) : 1;
    this._wLast = p.clone();
    W.disturb(p.x, p.z, 0.7, 0.25 + sp * 0.35);
    // las algas de debajo se apartan del ratón
    W.marine.touch = [{ x: p.x, y: this.terrain.heightAt(p.x, p.z), z: p.z, r: 0.9 }];
  }

  applyWater(hit, e) {
    const { ix, iz } = this.tileFromHit(hit);
    const w = this.world, t = getTile(w, ix, iz);
    if (!t) return;
    const lvl = Math.round(this.waterLevel / HEIGHT_STEP), depth = Math.max(1, Math.round(this.waterDepth / HEIGHT_STEP));
    // la lava que se desborda cae y baja por la ladera (sin muros), salvo que se desactive en sus ajustes
    const auto = this.waterKind === 'lava' ? !lavaSettings(w).overflow : waterSettings(w).autoWalls;
    if (this.waterMode === 'pick') {
      if (hasWater(t)) { this.waterLevel = t.w * HEIGHT_STEP; this.waterDepth = (t.w - t.h) * HEIGHT_STEP; this.waterKind = t.lq === 'lava' ? 'lava' : 'water'; } else this.waterLevel = t.h * HEIGHT_STEP;
      this.waterMode = 'paint'; this.renderLeft(); return;
    }
    if (this.waterMode === 'fill') {
      if (this.stroke.filled) return;
      this.stroke.filled = true;
      const level = this.waterAuto ? (hasWater(t) ? t.w : t.h + 1) : lvl;
      const r = floodWater(w, ix, iz, level, depth, { autoWalls: auto, kind: this.waterKind });
      this.app.toast(r.spilled ? (r.count ? `Rellenado hasta el borde (${(r.level * HEIGHT_STEP).toFixed(1)} m): lo que sobra se desborda por el punto más bajo` : 'No hay un hueco cerrado ahí: se desbordaría por todo el mapa') : r.capped ? `Rellenadas ${r.count} casillas (límite: la zona es muy grande o no está cerrada)` : `Rellenadas ${r.count} casillas`);
      this.stroke.changed = true; this.needsRebuild = true; return;
    }
    // nivel automático: el del suelo donde empiezas a pintar
    if (this.stroke.waterLvl === undefined) this.stroke.waterLvl = this.waterAuto ? (hasWater(t) ? t.w : t.h) : lvl;
    const r = Math.floor(this.brush / 2), cells = [];
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const key = (iz + dz) * w.size + ix + dx;
      if (ix + dx < 0 || iz + dz < 0 || ix + dx >= w.size || iz + dz >= w.size || this.stroke.done.has(key)) continue;
      this.stroke.done.add(key);
      cells.push([ix + dx, iz + dz]);
    }
    if (this.waterMode === 'flow') {
      // la dirección es la del arrastre del ratón
      const p = hit.point, last = this.stroke.flowLast;
      this.stroke.flowLast = p.clone();
      if (!last || Math.hypot(p.x - last.x, p.z - last.z) < 0.4) { for (const c of cells) this.stroke.done.delete(c[1] * w.size + c[0]); return; }
      const ang = Math.round(Math.atan2(p.z - last.z, p.x - last.x) * 180 / Math.PI);
      for (const [cx, cz] of cells) { const tt = getTile(w, cx, cz); if (hasWater(tt) && tt.lq !== 'lava') { tt.fd = ang; tt.fs = this.flowSpeed; } this.stroke.done.delete(cz * w.size + cx); }
      this.stroke.changed = true; this.needsWaterOnly = true;
      return;
    }
    if (!cells.length) return;
    if (this.waterMode === 'depth') {
      // cambia el fondo del agua que ya existe (la superficie se queda igual)
      for (const [cx, cz] of cells) { const tt = getTile(w, cx, cz); if (hasWater(tt)) tt.h = Math.max(MIN_H, tt.w - depth); }
      this.stroke.changed = true; this.needsRebuild = true;
      return;
    }
    if (this.waterMode === 'remove') removeWater(w, cells);
    else paintWater(w, cells, this.stroke.waterLvl, depth, { autoWalls: auto, kind: this.waterKind });
    this.stroke.changed = true;
    this.needsRebuild = true;
  }

  applyAt(e) {
    if (this.tool === 'cave') return this.applyCave(e);
    if (this.tool === 'unprop') return this.removePropAt(e);
    const hit = this.raycast(e);
    if (!hit) return;
    if (this.tool === 'water') return this.applyWater(hit, e);
    if (this.tool === 'prop') return this.placeProp(hit.point);
    const { ix, iz } = this.tileFromHit(hit);
    const r = Math.floor(this.brush / 2);
    const first = getTile(this.world, ix, iz);
    if (this.stroke.flatH === null && first) this.stroke.flatH = first.h;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const t = getTile(this.world, ix + dx, iz + dz);
        if (!t) continue;
        const key = (iz + dz) * this.world.size + ix + dx;
        if (this.stroke.done.has(key)) continue;
        this.stroke.done.add(key);
        this.applyTool(t, key);
        this.stroke.changed = true;
      }
    }
    if (this.tool === 'grass') this.needsGrass = true;
    else this.needsRebuild = true;
  }

  applyTool(t, i) {
    switch (this.tool) {
      case 'grass': setGrassLevel(this.world, i, this.grassMode === 'add' ? this.grassLevel : 0); break;
      case 'paint':
        t.t = this.paintType;
        if (typeof this.world.grass === 'string') setGrassLevel(this.world, i, this.paintType === 'grass' ? 2 : 0);
        break;
      case 'raise': {
        if (t.t === 'void') { t.t = this.paintType; break; }
        const lim = this.fixedH !== null ? Math.round(this.fixedH / HEIGHT_STEP) : MAX_H;
        if (t.h < lim) t.h = clamp(t.h + 1, MIN_H, Math.min(MAX_H, lim));
        break;
      }
      case 'lower': {
        const lim = this.fixedH !== null ? Math.round(this.fixedH / HEIGHT_STEP) : MIN_H;
        if (t.h > lim) t.h = clamp(t.h - 1, Math.max(MIN_H, lim), MAX_H);
        break;
      }
      case 'flatten': t.h = this.fixedH !== null ? clamp(Math.round(this.fixedH / HEIGHT_STEP), MIN_H, MAX_H) : this.stroke.flatH ?? t.h; if (t.t === 'void') t.t = this.paintType; break;
      case 'ramp': t.m = 'ramp'; t.d = this.rampDir; t.r = this.rampRise; break;
      case 'block': t.m = 'block'; break;
      case 'erase': t.t = 'void'; t.m = 'block'; break;
    }
  }

  placeProp(point) {
    const p = this.propPos(point);
    const ent = createEntity('prop', {
      name: PROPS[this.propKey].name, prop: this.propKey,
      position: [round(p.x), round(p.y), round(p.z)],
      rotation: [0, this.propRandomRot ? Math.round(Math.random() * 360) : 0, 0],
    });
    this.project.entities.push(ent);
    this.entityGroup.add(buildEntityObject(ent, this.project, { editor: true }));
    this.app.commit('Colocar ' + ent.name);
  }

  removePropAt(e) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.app.engine.pointer(e), this.camera);
    for (const h of ray.intersectObjects(this.entityGroup.children, true)) {
      let o = h.object;
      while (o && !o.userData.entityId) o = o.parent;
      const ent = o && this.project.entities.find((x) => x.id === o.userData.entityId);
      if (ent && ent.type === 'prop') {
        this.project.entities = this.project.entities.filter((x) => x !== ent);
        this.entityGroup.remove(o);
        disposeObject(o);
        this.app.commit('Quitar decorado');
        return;
      }
    }
  }

  snapEntitiesToGround() {
    for (const ent of this.project.entities) {
      if (['trigger', 'light'].includes(ent.type)) continue;
      const y = this.terrain.heightAt(ent.position[0], ent.position[2]);
      if (!isFinite(y)) continue;
      ent.position[1] = round(y + (ent.type === 'primitive' ? ent.scale[1] / 2 : 0));
    }
    this.app.commit('Ajustar objetos al terreno');
    this.refresh();
  }

  onKey(e) {
    if (this.tunnelKey(e)) return;
    if (this.picking && e.code === 'Escape') { this.cancelPick(); return; }
    if (this.picking && e.code === 'Escape') { this.cancelPick(); return; }
    if (e.ctrlKey || e.altKey) return;
    if (this.tool === 'path') {
      if (e.code === 'Enter' || e.code === 'Escape') { this.drawing = false; this.showSnap(null); this.renderLeft(); return; }
      if (e.code === 'PageUp' || e.code === 'KeyR') return this.movePointY(0.5);
      if (e.code === 'PageDown' || e.code === 'KeyF') return this.movePointY(-0.5);
      if (e.code === 'Delete' && this.path && this.pointIdx >= 0) {
        this.path.points.splice(this.pointIdx, 1);
        this.pointIdx = Math.min(this.pointIdx, this.path.points.length - 1);
        this.app.commit('Borrar punto'); this.needsPaths = true; this.renderLeft();
        return;
      }
    }
    const keys = { Digit1: 'paint', Digit2: 'raise', Digit3: 'lower', Digit4: 'flatten', Digit5: 'ramp', Digit6: 'block', Digit7: 'erase', Digit8: 'prop', Digit9: 'unprop', Digit0: 'path' };
    if (keys[e.code]) { this.tool = keys[e.code]; this.drawing = false; this.renderPanels(); this.refreshHandles(); }
    if (e.code === 'BracketRight' || e.code === 'NumpadAdd') { this.brush = Math.min(9, this.brush + 2); this.renderPanels(); }
    if (e.code === 'BracketLeft' || e.code === 'NumpadSubtract') { this.brush = Math.max(1, this.brush - 2); this.renderPanels(); }
    if (e.code === 'KeyH') { this.tool = 'grass'; this.renderPanels(); }
    if (e.code === 'KeyQ') { this.rampDir = (this.rampDir + 1) % 4; this.renderPanels(); }
  }

  // ---------- Paneles ----------
  renderPanels() { this.renderOverlay(); this.renderLeft(); this.renderRight(); }

  renderOverlay() {
    const o = clear(this.app.overlay);
    if (this.picking) o.append(el('div', { class: 'info pick-info', style: { background: '#0e4a63', color: '#fff' } }, `🎯 ${this.picking.label}: haz clic para tomar la altura · Esc cancela`));
    o.append(
      el('div', { class: 'tool-group touch-only' }, button(this.camMode ? '✋ Cámara: ON' : '✋ Cámara', () => { this.camMode = !this.camMode; this.applyTouchMode(); this.renderOverlay(); }, this.camMode ? 'active small' : 'small', 'Con un dedo: mover la cámara en vez de editar')),
      el('div', { class: 'tool-group' }, Object.entries(TOOLS).map(([k, v], i) =>
        button(v.label, () => { this.tool = k; this.drawing = false; this.renderPanels(); this.refreshHandles(); }, this.tool === k ? 'active small' : 'small', `${v.tip} (${i + 1})`))),
      el('div', { class: 'info' }, this.tool === 'path' || (this.tool === 'cave' && this.caveMode === 'tunnel')
        ? `Clic: añadir punto (dibujando) o elegir ${this.tool === 'path' ? 'camino' : 'túnel'} · Arrastrar puntos · R/F subir/bajar punto · Supr borrar punto · Clic der.: orbitar`
        : 'Clic izq.: aplicar · Clic der.: orbitar · Rueda: zoom · Clic central: desplazar · [ ] pincel · Q girar rampa'));
  }

  renderLeft() {
    const L = clear(this.app.left);
    const tool = TOOLS[this.tool];
    L.append(section('Herramienta: ' + tool.label, help("**Herramienta activa**\nMuestra la herramienta de mundo seleccionada y sus opciones contextuales.\n\n**Cómo usarla**\n- Elige una herramienta en la barra de herramientas del mundo (terreno, agua, hierba, caminos, cuevas, etc.).\n- Usa el pincel en la vista 3D para aplicar la acción.\n- Los controles de esta sección cambian según la herramienta activa.\n\n**Consejo**\nSi no ves el efecto, revisa el tamaño del pincel y que estás en la capa/herramienta correcta.", 'assets/hints/world-tool.gif'), hint(tool.tip)));

    if (this.tool === 'prop') {
      L.append(section('Pieza de decorado', help("**Pieza de decorado**\nSelecciona qué objeto de decorado vas a colocar en el mundo.\n\n**Cómo usarla**\n1. Escoge la pieza/decorado en esta sección.\n2. Haz clic en la vista 3D para colocarla.\n3. Ajusta tamaño, rotación o variantes si están disponibles.\n\n**Consejo**\nUsa decorado para dar vida al entorno: rocas, árboles, props y detalles visuales.", "assets/hints/world-decor.gif"),
        el('div', { class: 'swatches' }, Object.entries(PROPS).map(([k, v]) =>
          el('div', { class: 'swatch' + (this.propKey === k ? ' active' : ''), onclick: () => { this.propKey = k; this.renderLeft(); } }, v.name))),
        row('', check(this.propRandomRot, (v) => { this.propRandomRot = v; }, 'Rotación aleatoria')),
        row('', check(this.propSnap, (v) => { this.propSnap = v; }, 'Centrar en la casilla'))));
      return;
    }
    if (this.tool === 'unprop') return;
    if (this.tool === 'path') return this.renderPathPanel(L);
    if (this.tool !== 'cave') { this.caveCursor.visible = false; if (this.tunnelHandles?.children.length) this.refreshTunnelHandles(); }
    if (this.tool === 'cave') {
      const m = (k, label) => button(label, () => { this.caveMode = k; this.tunnelDrawing = false; this.snapMarker.visible = false; this.renderLeft(); this.renderOverlay(); }, this.caveMode === k ? 'active small' : 'small');
      const caves = this.world.caves || { ops: [], tunnels: [] };
      this.refreshTunnelHandles();
      L.append(section('⛏️ Cuevas y túneles', help("**Cuevas y túneles**\nHerramientas para crear y editar cuevas/túneles en el terreno.\n\n**Qué puedes hacer**\n- Escavar o modificar cavidades.\n- Ajustar parámetros del túnel/cueva según la herramienta.\n- Combinar con agua/iluminación para crear zonas subterráneas.\n\n**Consejo**\nRevisa la entrada y salida de las cuevas para que el jugador pueda transitar correctamente.", "assets/hints/world-caves.gif"),
        el('div', { class: 'btn-row' }, m('dig', '⛏️ Excavar'), m('fill', '🪨 Rellenar'), m('tunnel', '🚇 Túneles')),
        this.caveMode === 'tunnel' ? null : row('Tamaño (m)', slider(this.caveR, (v) => { this.caveR = v; }, { min: 0.5, max: 5, step: 0.1 })),
        this.caveMode === 'tunnel' ? null : hint({ dig: 'Haz clic o arrastra sobre una ladera o una pared: excava hacia donde miras. Puedes seguir excavando dentro de la cueva para hacerla más grande o abrir galerías.',
          fill: 'Rellena con roca (para tapar, hacer columnas o arreglar).' }[this.caveMode]),
        hint(`Hay ${caves.ops?.length || 0} excavaciones y ${tunnelsOf(this.world).length} túneles. En el juego se camina por dentro y la cámara no atraviesa la roca.`),
        el('div', { class: 'btn-row' }, button('Quitar todas las cuevas', () => {
          if (!confirm('¿Quitar todas las cuevas y túneles?')) return;
          this.world.caves = { ops: [], tunnels: [] }; this.tunnelId = null; this.tPointIdx = -1; this.app.commit('Quitar cuevas'); this.terrain.rebuild(); this.renderLeft();
        }, 'small danger'))));
      if (this.caveMode === 'tunnel') L.append(...this.renderTunnelPanel());
      return;
    }
    if (this.flowArrows) { const want = this.tool === 'water' && this.waterMode === 'flow'; if (want !== this.flowArrows.visible || want) this.showFlowArrows(); }
    if (this.tool === 'water') {
      const m = (k, label) => button(label, () => { this.waterMode = k; this.renderLeft(); }, this.waterMode === k ? 'active small' : 'small');
      const k = (kk, label) => button(label, () => { this.waterKind = kk; this.renderLeft(); }, this.waterKind === kk ? 'active' : '');
      L.append(section(this.waterKind === 'lava' ? '🌋 Lava' : '💧 Agua', help("**Agua / Lava**\nConfigura el tipo de fluido que estás pintando o editando.\n\n**Qué puedes hacer**\n- Cambiar entre agua y lava según el modo.\n- Ajustar propiedades del fluido en las secciones de Agua/Lava del panel derecho.\n- Pintar o rellenar zonas con el fluido seleccionado.\n\n**Consejo**\nUsa agua para ríos, lagos y zonas navegables; lava para zonas de peligro con comportamiento específico.", "assets/hints/world-water.gif"),
        el('div', { class: 'btn-row' }, k('water', '💧 Agua'), k('lava', '🌋 Lava')),
        el('div', { class: 'btn-row' }, m('paint', '🖌️ Pintar'), m('fill', '🪣 Rellenar'), m('remove', '✕ Quitar'), m('pick', '💉 Copiar nivel'), m('depth', '↕ Profundidad'), this.waterKind === 'lava' ? null : m('flow', '🌊 Corriente')),
        this.waterAuto ? null : this.heightRow('Altura (m)', this.waterLevel, (v) => { this.waterLevel = v; this.renderLeft(); }),
        row('Profundidad (m)', slider(this.waterDepth, (v) => { this.waterDepth = Math.max(0.5, v); }, { min: 0.5, max: 12, step: 0.5 })),
        this.waterMode === 'flow' ? row('Velocidad (m/s)', slider(this.flowSpeed, (v) => { this.flowSpeed = v; }, { min: 0, max: 4, step: 0.1 })) : null,
        this.waterMode === 'flow' ? el('div', { class: 'btn-row' }, button('Quitar corrientes pintadas', () => {
          for (const t of this.world.tiles) if (t) { delete t.fd; delete t.fs; }
          this.app.commit('Quitar corrientes'); this.terrain.rebuildWater(); this.showFlowArrows();
        }, 'small')) : null,
        row('', check(this.waterAuto, (v) => { this.waterAuto = v; this.renderLeft(); }, 'Altura automática (la del suelo donde haces clic)')),
        row('', check(waterSettings(this.world).autoWalls, (v) => { this.world.water = { ...(this.world.water || {}), autoWalls: v }; this.app.commit('Bordes automáticos'); }, 'Crear bordes para retener el agua')),
        hint({ paint: 'Pinta agua: el fondo baja a la profundidad elegida. Si alrededor el terreno es más bajo que el agua, se levantan bordes para que no se salga.',
          fill: 'Rellena como un cubo: inunda la zona cerrada donde haces clic (nivel automático = una altura por encima del suelo pulsado).',
          remove: 'Quita el agua (el fondo se queda como está).',
          pick: 'Haz clic en un agua para copiar su nivel y profundidad.',
          depth: 'Pasa el pincel por un agua que ya existe para cambiar su profundidad (la de arriba). La superficie se queda donde está; solo baja o sube el fondo.',
          flow: 'Arrastra sobre el agua en la dirección en la que quieres que corra (ríos, canales, corrientes del mar). Velocidad 0 = agua quieta. Las flechas muestran la corriente. Sin pintar, los ríos corren solos hacia sus cascadas.' }[this.waterMode]),
        hint('Cascadas: pinta agua a distinta altura en casillas vecinas y el agua caerá de la alta a la baja con espuma en la base. Pasa el ratón por el agua para ver las ondas.')));
      L.append(section('Pincel', help("**Pincel**\nControla el tamaño del pincel de la herramienta activa.\n\n**Cómo usarlo**\n- Ajusta el tamaño para pintar áreas grandes o detalles pequeños.\n- El pincel afecta a la herramienta actual (terreno, hierba, agua, etc.).\n\n**Consejo**\nUsa pinceles grandes para bloquear formas y pequeños para detalles finos.", "assets/hints/world-brush.gif"), row('Tamaño', slider(this.brush, (v) => { this.brush = v; }, { min: 1, max: 9, step: 2 }))));
      return;
    }

    if (this.tool === 'grass') {
      L.append(section('Hierba', help("**Hierba**\nConfigura y pinta hierba en el terreno.\n\n**Qué puedes hacer**\n- Seleccionar tipo/densidad de hierba.\n- Pintar o borrar hierba con el pincel.\n- Ajustar apariencia según el estilo del entorno.\n\n**Consejo**\nPinta hierba en zonas donde el jugador se mueva para dar más vida al paisaje, evitando exceso en áreas de rendimiento crítico.", "assets/hints/world-grass.gif"),
        el('div', { class: 'btn-row' },
          button('🌿 Plantar', () => { this.grassMode = 'add'; this.renderLeft(); }, this.grassMode === 'add' ? 'active' : ''),
          button('✂️ Segar', () => { this.grassMode = 'remove'; this.renderLeft(); }, this.grassMode === 'remove' ? 'active' : '')),
        row('Densidad', select(Object.entries(GRASS_LEVELS).filter(([k]) => k !== '0'), this.grassLevel, (v) => { this.grassLevel = +v; })),
        hint('Pinta con clic izquierdo. Los colores y la altura están en el panel derecho → Césped.')));
    }
    if (['raise', 'lower', 'flatten'].includes(this.tool)) {
      const lbl = { raise: 'Subir hasta', lower: 'Bajar hasta', flatten: 'Aplanar a' }[this.tool];
      L.append(section('Altura', help("**Altura**\nHerramientas para modificar la altura del terreno.\n\n**Qué puedes hacer**\n- Subir, bajar o suavizar el terreno.\n- Crear colinas, valles, mesetas y transiciones.\n\n**Consejo**\nTrabaja con pincel grande para la forma general y pequeño para detalles; usa suavizado para evitar bordes duros.", "assets/hints/world-height.gif"),
        this.fixedH === null
          ? el('div', { class: 'btn-row' }, button('🎯 Seleccionar altura', () => this.startPick(lbl, (y) => { this.fixedH = y; }), 'small'), button('Escribir', () => { this.fixedH = 0; this.renderLeft(); }, 'small'))
          : this.heightRow(lbl + ' (m)', this.fixedH, (v) => { this.fixedH = v; this.renderLeft(); }, { allowNone: true }),
        hint(this.fixedH === null
          ? { raise: 'Sin límite: sube un nivel en cada pasada.', lower: 'Sin límite: baja un nivel en cada pasada.', flatten: 'Iguala a la altura de la primera casilla que pulses.' }[this.tool]
          : { raise: `Sube hasta ${this.fixedH} m y no pasa de ahí (rampas y subidas uniformes).`, lower: `Baja hasta ${this.fixedH} m y no pasa de ahí.`, flatten: `Deja todo a ${this.fixedH} m exactos.` }[this.tool])));
    }
    L.append(section('Pincel', help("**Pincel (fuerza)**\nAjusta la fuerza/intensidad del pincel de terreno.\n\n**Cómo usarlo**\n- Fuerza baja: cambios suaves y controlados.\n- Fuerza alta: cambios rápidos y marcados.\n\n**Consejo**\nPara esculpido natural, usa fuerza media/baja y varias pasadas.", "assets/hints/world-brush-strength.gif"),
      row('Tamaño', slider(this.brush, (v) => { this.brush = v; }, { min: 1, max: 9, step: 2 }))));

    L.append(section('Material (pintar / rellenar)', help("**Material de terreno**\nSelecciona y aplica materiales al terreno.\n\n**Qué puedes hacer**\n- Pintar material en zonas específicas.\n- Rellenar áreas con un material.\n- Combinar materiales para crear caminos de tierra, roca, arena, etc.\n\n**Consejo**\nUsa transiciones suaves entre materiales para que el terreno se vea natural.", "assets/hints/world-material.gif"),
      el('div', { class: 'swatches' }, Object.entries(TILE_TYPES).map(([k, v]) =>
        el('div', { class: 'swatch' + (this.paintType === k ? ' active' : ''), onclick: () => { this.paintType = k; if (this.tool !== 'raise' && this.tool !== 'flatten') this.tool = 'paint'; this.renderPanels(); } },
          el('i', { style: { background: v.top } }), v.name)))));

    if (this.tool === 'ramp') {
      L.append(section('Rampa', help("**Rampa**\nCrea rampas y transiciones de altura en el terreno.\n\n**Para qué sirve**\n- Conectar zonas a distinta altura.\n- Hacer accesos jugables para el jugador y vehículos.\n\n**Consejo**\nComprueba la pendiente: si es muy pronunciada, puede dificultar el movimiento.", "assets/hints/world-ramp.gif"),
        row('Sube hacia', select(DIR_NAMES.map((n, i) => [i, n]), this.rampDir, (v) => { this.rampDir = +v; })),
        row('Altura', select([[1, '1 nivel'], [2, '2 niveles'], [3, '3 niveles'], [4, '4 niveles']], this.rampRise, (v) => { this.rampRise = +v; })),
        hint('La rampa empieza a la altura de la casilla y sube hacia la dirección elegida. Pulsa Q para girarla.')));
    }
  }

  renderPathPanel(L) {
    const W = this.world;
    const list = el('div', { class: 'list', style: { maxHeight: '200px' } });
    for (const p of W.paths) {
      list.append(el('div', { class: 'list-item' + (p.id === this.pathId ? ' active' : ''), onclick: () => { this.pathId = p.id; this.pointIdx = -1; this.drawing = false; this.refreshHandles(); this.renderLeft(); } },
        el('span', { class: 'li-icon' }, PATH_TYPES[p.type]?.bridge ? '🌉' : '🛣️'), el('span', { class: 'li-label' }, p.name), el('span', { class: 'tag' }, p.points.length + ' pts')));
    }
    L.append(section('Caminos del mapa', help("**Caminos del mapa**\nGestiona los caminos dibujados en el mundo.\n\n**Qué puedes hacer**\n- Ver la lista de caminos existentes.\n- Seleccionar un camino para editarlo.\n- Crear nuevos caminos según la herramienta activa.\n\n**Consejo**\nLos caminos ayudan a guiar al jugador y a estructurar el nivel.", "assets/hints/world-paths.gif"), list.children.length ? list : hint('Todavía no hay caminos.'),
      row('Tipo nuevo', select(Object.entries(PATH_TYPES).map(([k, v]) => [k, v.name]), this.newPathType, (v) => { this.newPathType = v; })),
      button('+ Nuevo camino', () => this.newPath(), 'primary block'),
      hint('Crea el camino y haz clic en el terreno para añadir puntos. Enter o Esc para terminar.'),
      this.pathFixedY === null
        ? el('div', { class: 'btn-row' }, button('🎯 Seleccionar altura', () => this.startPick('Altura de los puntos nuevos', (y) => { this.pathFixedY = y; }), 'small', 'Por defecto los puntos van a la altura del terreno'))
        : this.heightRow('Altura puntos (m)', this.pathFixedY, (v) => { this.pathFixedY = v; this.renderLeft(); }, { allowNone: true }),
      hint('Con una altura fija, los puntos nuevos se ponen a esa altura (puentes y pasos elevados a nivel).'),
      hint('Uniones: los puntos se pegan solos a otros caminos (círculo verde = extremo, azul = lateral). Así se hacen cruces en T y en X, rotondas, desvíos y puentes unidos a la carretera. Mantén Alt para no pegar. Si un extremo toca otro camino del mismo tipo, se unen en uno.')));

    const p = this.path;
    if (!p) return;
    const def = PATH_TYPES[p.type];
    const upd = (label, panel = false) => { this.app.commit(label); this.needsPaths = true; if (panel) this.renderLeft(); };
    L.append(section(this.drawing ? '✏️ Dibujando: clic para añadir puntos' : 'Camino seleccionado', help("**Camino seleccionado / Dibujo**\nEdita el camino seleccionado o dibuja uno nuevo.\n\n**Cómo usarlo**\n- En modo dibujo: haz clic en el mapa para añadir puntos al camino.\n- Con un camino seleccionado: ajusta sus propiedades y puntos.\n\n**Consejo**\nColoca puntos con separación uniforme para obtener curvas y trayectos más suaves.", "assets/hints/world-path-edit.gif"),
      row('Nombre', text(p.name, (v) => { p.name = v; upd('Nombre del camino', true); })),
      row('Tipo', select(Object.entries(PATH_TYPES).map(([k, v]) => [k, v.name]), p.type, (v) => {
        p.type = v; p.width = PATH_TYPES[v].width; if (PATH_TYPES[v].bridge) p.mode = 'free'; upd('Tipo de camino', true);
      })),
      row('Anchura', slider(p.width || def.width, (v, d) => { p.width = v; if (d) upd('Anchura'); else this.needsPaths = true; }, { min: 0.8, max: 12, step: 0.1 })),
      row('Altura', select(PATH_MODES, p.mode, (v) => {
        p.mode = v;
        if (v === 'ground') for (const pt of p.points) { const g = this.terrain.heightAt(pt[0], pt[2]); if (isFinite(g)) pt[1] = round(g, 2); }
        upd('Modo de altura', true);
      })),
      row('', check(p.smooth !== false, (v) => { p.smooth = v; upd('Curvas'); }, 'Curvas suaves')),
      el('div', { class: 'btn-row' },
        button(this.drawing ? '■ Terminar' : '✏️ Añadir puntos', () => { this.drawing = !this.drawing; this.renderLeft(); }, this.drawing ? 'active small' : 'small'),
        button('Invertir', () => { p.points.reverse(); upd('Invertir camino'); }, 'small'),
        button('Borrar camino', () => {
          W.paths = W.paths.filter((x) => x !== p); this.pathId = null; this.drawing = false;
          upd('Borrar camino', true); this.refreshHandles();
        }, 'small danger')),
      button('Adaptar terreno al camino', () => this.conformTerrain(), 'block'),
      hint(p.mode === 'free'
        ? 'Alturas libres: cada punto tiene su altura. Úsalo para rampas, terraplenes y puentes (los puentes ponen pilares y barandillas solos).'
        : 'El camino se pega al terreno. Cambia a "Alturas libres" para hacer rampas o puentes.')));

    const pt = p.points[this.pointIdx];
    if (pt) {
      L.append(section(`Punto ${this.pointIdx + 1} de ${p.points.length}`, help("**Punto de camino**\nEdita el punto seleccionado del camino.\n\n**Qué puedes hacer**\n- Mover el punto en el mapa.\n- Ajustar parámetros del punto si están disponibles.\n- Cambiar el trazado del camino punto a punto.\n\n**Consejo**\nSi el camino se ve brusco, ajusta los puntos intermedios para suavizar la curva.", "assets/hints/world-path-point.gif"),
        this.heightRow('Altura (m)', pt[1], (v) => { pt[1] = round(v + (PATH_TYPES[p.type]?.bridge ? 0.07 : 0), 2); p.mode = 'free'; upd('Altura del punto', true); }),
        row('Posición', vec3(pt, (v) => { p.points[this.pointIdx] = v; if (v[1] !== pt[1]) p.mode = 'free'; upd('Mover punto', true); }, { step: 0.5 })),
        el('div', { class: 'btn-row' },
          button('⬆ Subir (R)', () => this.movePointY(0.5), 'small'),
          button('⬇ Bajar (F)', () => this.movePointY(-0.5), 'small'),
          button('Al suelo', () => { const g = this.terrain.heightAt(pt[0], pt[2]); if (isFinite(g)) { pt[1] = round(g, 2); upd('Punto al suelo', true); } }, 'small'),
          button('Borrar (Supr)', () => { p.points.splice(this.pointIdx, 1); this.pointIdx = -1; upd('Borrar punto', true); }, 'small danger')),
        button('↳ Nuevo camino desde este punto (desvío)', () => {
          const np = createPath(this.newPathType, { points: [[...pt]] });
          if (PATH_TYPES[np.type]?.bridge) np.points[0][1] = round(pt[1] + 0.07, 2);
          this.world.paths.push(np);
          this.pathId = np.id; this.pointIdx = 0; this.drawing = true;
          this.app.commit('Desvío'); this.refreshHandles(); this.renderLeft();
        }, 'block'),
        hint('Arrastra los puntos en la vista para moverlos.')));
    }
  }

  renderRight() {
    const R = this.app.right;
    const scrollTop = R.scrollTop;
    const openKeys = new Set([...R.querySelectorAll('details[open]')].map((d) => d.dataset.key || d.querySelector('summary')?.textContent?.trim() || ''));
    clear(R);
    const w = this.world;
    const t = this.tool;
    const isTerrain = ['paint', 'raise', 'lower', 'flatten', 'ramp', 'block', 'erase'].includes(t);
    const isWater = t === 'water';
    const isGrass = t === 'grass';
    const isProp = t === 'prop' || t === 'unprop';
    const isPath = t === 'path';
    const isCave = t === 'cave';
    const showGlobal = isTerrain;
    const commitEnv = (done) => { this.env.apply(w); if (done) this.app.commit('Entorno'); };
    R.append(section('✨ Generar mapa con IA', help("**Generar mapa con IA**\nCrea o modifica un mapa usando generación asistida por IA.\n\n**Cómo usarlo**\n- Escribe una descripción del mapa que quieres.\n- Lanza la generación y revisa el resultado.\n- Ajusta manualmente después con las herramientas de terreno.\n\n**Consejo**\nPide cosas concretas: tipo de bioma, tamaño, ríos, montañas, zonas planas, etc.", "assets/hints/world-ai.gif"),
      button('✨ Describir y generar mapa', () => openAIDialog({
        title: 'Generar mapa',
        intro: 'Describe el mundo que quieres. La IA diseña el terreno, ríos, lagos, edificios modulares, caminos, puentes, vegetación, personajes y objetivos. Reemplaza el mapa actual (puedes deshacer).',
        placeholder: 'Ej.: un archipiélago tropical con un faro, un pueblo pesquero, piratas y un tesoro en la isla del volcán',
        examples: [
          'Pueblo medieval en un valle con río, puente de piedra, castillo con murallas y bandidos en el bosque',
          'Isla volcánica canaria con playas negras, pinos, ermita y un lago en el cráter',
          'Mapa battle royale de 96 m con colinas, casas rompibles repartidas y varias torres de vigilancia',
          'Desierto con oasis, ruinas de piedra y escorpiones (enemigos)',
          'Montaña nevada con cabaña de madera, lago helado y un yeti',
        ],
        run: async (prompt) => { const msg = await aiGenerateMap(this.project, prompt); this.app.commit('Mapa generado con IA'); this.refresh(); this.renderPanels(); return msg; },
      }), 'primary block'),
      hint('Funciona con Claude o con una IA local (Ollama). Configúrala en ⚙ Configurar IA.')));

    R.append(section('🗺️ Mapa', help("**Mapa**\nConfiguración general del mapa/mundo.\n\n**Qué puedes editar**\n- Parámetros globales del mapa.\n- Ajustes base que afectan a la escena del mundo.\n\n**Consejo**\nConfigura primero los parámetros generales del mapa antes de entrar en detalles finos de terreno.", "assets/hints/world-map.gif"),
      row('Nombre', text(w.name || 'Mapa principal', (v) => { w.name = v; this.app.commit('Nombre del mapa'); })),
      row('Tamaño', select([[16, '16 × 16'], [24, '24 × 24'], [32, '32 × 32'], [48, '48 × 48'], [64, '64 × 64'], [96, '96 × 96']], w.size, (v) => {
        resizeWorld(w, +v); this.app.commit('Tamaño del mapa'); this.refresh(); this.renderRight();
      })),
      row('Casilla', select([[1, '1 m'], [2, '2 m'], [3, '3 m'], [4, '4 m']], w.tileSize, (v) => {
        w.tileSize = +v; this.app.commit('Tamaño de casilla'); this.refresh();
      })),
      hint(`${w.size * w.size} casillas · ${w.size * w.tileSize} m de lado`),
      el('div', { class: 'btn-row' },
        button('💾 Guardar mapa (.json)', () => this.app.saveMap()),
        button('📂 Cargar mapa (.json)', () => this.app.loadMap())),
      hint('Los mapas se guardan como JSON (terreno + objetos colocados). Al guardar el proyecto también se escriben en la carpeta maps/.')));

    const restyle = (done) => { if (done) { this.app.commit('Estilo del terreno'); this.refresh(); } };
    if (isTerrain || isGrass || isCave) R.append(section('Estilo del terreno', help("**Estilo del terreno**\nDefine el aspecto visual general del terreno.\n\n**Qué puedes hacer**\n- Elegir preset/estilo de terreno.\n- Cambiar la apariencia base (colores, materiales, look general).\n\n**Consejo**\nElige el estilo antes de pintar muchos detalles para mantener coherencia visual.", "assets/hints/world-terrain-style.gif"),
      row('Estilo', select({ smooth: 'Suave (bordes redondeados)', blocks: 'Bloques' }, w.style || 'smooth', (v) => { w.style = v; restyle(true); this.renderRight(); })),
      w.style !== 'blocks' ? row('Redondeo', slider(w.round ?? 0.8, (v, d) => { w.round = v; restyle(d); }, { min: 0, max: 3, step: 0.1 })) : null,
      w.style !== 'blocks' ? row('Fundido', slider(w.fade ?? 1.2, (v, d) => { w.fade = v; restyle(d); }, { min: 0, max: 4, step: 0.1 })) : null,
      hint(w.style !== 'blocks' ? 'Redondeo: suaviza los bordes y escalones (metros). Fundido: mezcla suave entre materiales vecinos.' : 'Estilo clásico de bloques con aristas marcadas.')));

    const regrass = (done) => { if (done) { this.app.commit('Césped'); this.terrain.rebuildGrass(); } };
    if (isTerrain || isGrass) R.append(section('🌿 Césped', help("**Césped**\nAjustes globales del césped/hierba en el mundo.\n\n**Qué puedes hacer**\n- Configurar apariencia y comportamiento general del césped.\n- Activar/desactivar o ajustar parámetros visuales.\n\n**Consejo**\nAjusta el césped junto con el estilo del terreno para que el bioma se vea consistente.", "assets/hints/world-grass-settings.gif"),
      row('', check(w.grassOn !== false, (v) => { w.grassOn = v; regrass(true); }, 'Mostrar césped')),
      row('Altura', slider(w.grassHeight ?? 0.55, (v, d) => { w.grassHeight = v; regrass(d); }, { min: 0.15, max: 1.6, step: 0.05 })),
      row('Color base', color(w.grassBase || '#2f7d32', (v, d) => { w.grassBase = v; regrass(d); })),
      row('Color punta', color(w.grassTip || '#b7e35a', (v, d) => { w.grassTip = v; regrass(d); })),
      el('div', { class: 'btn-row' },
        button('Césped en todo el verde', () => { delete w.grass; regrass(true); }, 'small', 'Vuelve al modo automático: hierba en todas las casillas de césped'),
        button('Quitar toda', () => { ensureGrassString(w); w.grass = '0'.repeat(w.tiles.length); regrass(true); }, 'small danger')),
      hint('Estilo Zelda: briznas con viento que se apartan al pasar el jugador. Píntalo con la herramienta 🌿 Hierba (H).')));

    const ws = waterSettings(w);
    const setW = (k, v, rebuild = false) => { w.water = { ...(w.water || {}), [k]: v }; this.terrain.water?.applySettings(); if (rebuild) { this.app.commit('Agua'); this.terrain.rebuildWater(); } };
    const doneW = (d) => { if (d) this.app.commit('Agua'); };
    if (isWater) R.append(section('💧 Agua', help("**Agua (configuración)**\nAjustes globales del agua del mundo.\n\n**Qué puedes hacer**\n- Configurar color, nivel, comportamiento y apariencia del agua.\n- Ajustar parámetros visuales y de simulación según opciones disponibles.\n\n**Consejo**\nCombina estos ajustes con la herramienta de pintar agua para dar forma a ríos, lagos y costas.", "assets/hints/world-water-settings.gif"),
      row('Color orilla', color(ws.shallow, (v, d) => { setW('shallow', v); doneW(d); })),
      row('Color fondo', color(ws.deep, (v, d) => { setW('deep', v); doneW(d); })),
      row('Opacidad', slider(ws.opacity, (v, d) => { setW('opacity', v); doneW(d); }, { min: 0, max: 1, step: 0.05 })),
      row('Claridad (m)', slider(ws.clarity, (v, d) => { setW('clarity', v); doneW(d); }, { min: 0.3, max: 15, step: 0.1 })),
      row('Olas', slider(ws.waves, (v, d) => { setW('waves', v); doneW(d); }, { min: 0, max: 1.5, step: 0.05 })),
      row('Velocidad', slider(ws.waveSpeed, (v, d) => { setW('waveSpeed', v); doneW(d); }, { min: 0, max: 3, step: 0.05 })),
      row('Ondas al tocar', slider(ws.ripples, (v, d) => { setW('ripples', v); doneW(d); }, { min: 0, max: 2, step: 0.05 })),
      row('Reflejo', slider(ws.reflectStrength, (v, d) => { setW('reflectStrength', v); doneW(d); }, { min: 0, max: 1, step: 0.05 })),
      row('', check(ws.reflections, (v) => setW('reflections', v, true), 'Reflejos reales (más pesado)')),
      row('', check(ws.foam, (v) => setW('foam', v), 'Espuma en orillas y ondas')),
      row('', check(ws.falls, (v) => setW('falls', v, true), 'Cascadas entre niveles')),
      row('Viento (°)', slider(ws.wind, (v, d) => { setW('wind', v); doneW(d); }, { min: 0, max: 360, step: 5 })),
      row('', check(ws.autoFlow, (v) => setW('autoFlow', v, true), 'Los ríos corren solos hacia sus cascadas')),
      row('Corriente (m/s)', slider(ws.flowSpeed, (v, d) => { setW('flowSpeed', v); if (d) { this.app.commit('Agua'); this.terrain.rebuildWater(); } }, { min: 0, max: 3, step: 0.05 })),
      row('Textura agua', button(ws.texture ? '🖼 ' + (this.project.assets?.[ws.texture]?.name || 'imagen') : 'Por defecto · Subir', () => this.pickImage((id) => { setW('texture', id); this.app.commit('Textura del agua'); this.renderRight(); }), 'small'),
        ws.texture ? button('✕', () => { setW('texture', null); this.app.commit('Textura del agua'); this.renderRight(); }, 'small', 'Volver a la de por defecto') : null),
      ws.texture ? row('Tamaño / fuerza', slider(ws.textureScale, (v, d) => { setW('textureScale', v); doneW(d); }, { min: 0.02, max: 1, step: 0.01 }), slider(ws.textureStrength, (v, d) => { setW('textureStrength', v); doneW(d); }, { min: 0, max: 1, step: 0.05 })) : null,
      row('Textura espuma', button(ws.foamTexture ? '🖼 ' + (this.project.assets?.[ws.foamTexture]?.name || 'imagen') : 'Por defecto · Subir', () => this.pickImage((id) => { setW('foamTexture', id); this.app.commit('Textura de la espuma'); this.renderRight(); }), 'small'),
        ws.foamTexture ? button('✕', () => { setW('foamTexture', null); this.app.commit('Textura de la espuma'); this.renderRight(); }, 'small', 'Volver a la de por defecto') : null),
      ws.foamTexture ? row('Tamaño espuma', slider(ws.foamTextureScale, (v, d) => { setW('foamTextureScale', v); doneW(d); }, { min: 0.05, max: 2, step: 0.05 })) : null,
      el('div', { class: 'btn-row' },
        button('Agua cristalina', () => { w.water = { ...(w.water || {}), shallow: '#5fe3e0', deep: '#127a9e', opacity: 0.25, clarity: 9, waves: 0.25 }; this.terrain.water?.applySettings(); this.app.commit('Agua'); this.renderRight(); }, 'small'),
        button('Mar', () => { w.water = { ...(w.water || {}), shallow: '#3fc6d4', deep: '#0b3a66', opacity: 0.55, clarity: 3, waves: 0.6 }; this.terrain.water?.applySettings(); this.app.commit('Agua'); this.renderRight(); }, 'small'),
        button('Pantano', () => { w.water = { ...(w.water || {}), shallow: '#6f7d3a', deep: '#26301a', opacity: 0.85, clarity: 0.8, waves: 0.08 }; this.terrain.water?.applySettings(); this.app.commit('Agua'); this.renderRight(); }, 'small'),
        button('Restablecer', () => { const a = w.water?.autoWalls; w.water = { ...WATER_DEFAULTS, autoWalls: a ?? true }; this.terrain.water?.applySettings(); this.app.commit('Agua'); this.renderRight(); }, 'small')),
      hint('Opacidad 0 = transparente. Claridad = cuántos metros se ve a través del agua. Las ondas reaccionan al ratón, al jugador, a los vehículos y a cualquier objeto según su tamaño.')));

    // vida marina: especies (algas, piedras, caracoles, crustáceos, peces). Todo se puede cambiar.
    const species = marineSpecies(ws).map((x) => ({ ...x }));
    const saveSp = (d = true, rebuild = true) => { w.water = { ...(w.water || {}), species, speciesV: 2 }; if (d) this.app.commit('Vida marina'); if (rebuild) this.rebuildMarine(); };
    const models = this.project.models || [];
    const spSec = section('🐟 Vida marina', help("**Vida marina**\nConfigura la fauna y elementos marinos del agua.\n\n**Qué puedes hacer**\n- Activar o ajustar especies/vida marina según el entorno.\n- Definir cómo se comporta la vida acuática.\n\n**Consejo**\nUsa vida marina con moderación para dar ambiente sin sobrecargar la escena.", "assets/hints/world-marine-life.gif"));
    for (const sp of species) {
      const K = MARINE_KINDS[sp.kind] || MARINE_KINDS.algae;
      const det = el('details', { class: 'species' });
      det.dataset.key = 'marine:' + sp.id;
      det.append(el('summary', {}, `${K.icon} ${sp.name} · ${Math.round(sp.amount * 100)}%`));
      const rows = [
        row('Nombre', text(sp.name, (v) => { sp.name = v; saveSp(true, false); })),
        row('Cantidad', slider(sp.amount, (v, d) => { sp.amount = v; if (d) saveSp(); }, { min: 0, max: 2, step: 0.05 })),
        row('Tamaño', slider(sp.size, (v, d) => { sp.size = v; if (d) saveSp(); }, { min: 0.2, max: 5, step: 0.05 })),
      ];
      if (sp.kind === 'algae' || sp.kind === 'fish') rows.push(row('Imagen', button(sp.image ? '🖼 ' + (this.project.assets?.[sp.image]?.name || 'imagen') : (sp.kind === 'algae' ? 'SVG por defecto · Subir' : 'Pez 3D · Subir imagen'), () => this.pickImage((id) => { sp.image = id; saveSp(); this.renderRight(); }), 'small'),
        sp.image ? button('✕', () => { delete sp.image; saveSp(); this.renderRight(); }, 'small') : null));
      if (sp.kind === 'algae' && !sp.image) rows.push(row('Forma', select([['blade', 'Cinta (como césped)'], [0, 'Kelp alto'], [1, 'Hierba marina'], [2, 'Coral'], [3, 'Esponjosa'], [4, 'Abanico']], sp.shape === 'blade' ? 'blade' : sp.svg ?? 0, (v) => { if (v === 'blade') sp.shape = 'blade'; else { delete sp.shape; sp.svg = +v; } saveSp(); this.renderRight(); })));
      if (sp.kind === 'algae' && sp.shape === 'blade') rows.push(row('Color', color(sp.color || '#3f8f3a', (v, d) => { sp.color = v; if (d) saveSp(); })));
      rows.push(row('Dónde vive', select(HABITATS, sp.habitat || 'any', (v) => { sp.habitat = v; saveSp(); })));
      if (sp.kind === 'rock' || sp.kind === 'snail' || sp.kind === 'crab') rows.push(row('Color', color(sp.color || '#888888', (v, d) => { sp.color = v; if (d) saveSp(); })));
      if (sp.kind === 'fish') {
        const cols = sp.colors || (sp.colors = ['#ffd23f']);
        rows.push(
          row('Colores', ...cols.map((c, i) => color(c, (v, d) => { cols[i] = v; if (d) saveSp(); })), button('+', () => { cols.push('#ffffff'); saveSp(); this.renderRight(); }, 'small'), cols.length > 1 ? button('−', () => { cols.pop(); saveSp(); this.renderRight(); }, 'small') : null),
          row('Come', select(FISH_DIETS, sp.diet || 'none', (v) => { sp.diet = v; saveSp(); })),
          row('Por banco', num(sp.school ?? 5, (v) => { sp.school = Math.max(1, Math.round(v)); saveSp(); }, { step: 1, min: 1 })),
          row('Velocidad', slider(sp.speed ?? 1, (v, d) => { sp.speed = v; if (d) saveSp(); }, { min: 0.2, max: 3, step: 0.05 })),
          row('', check(!!sp.jump, (v) => { sp.jump = v; saveSp(); }, 'Salta fuera del agua río arriba (como los salmones)')));
      }
      rows.push(row('Modelo 3D', select([['', sp.kind === 'rock' || sp.kind === 'snail' || sp.kind === 'crab' ? '— forma por defecto —' : sp.image ? '— la imagen —' : '— por defecto —'], ...models.map((m) => [m.id, (m.kind === 'character' ? '🧍 ' : '📦 ') + m.name])], sp.modelId || '', (v) => { if (v) sp.modelId = v; else delete sp.modelId; saveSp(); this.renderRight(); })));
      if (sp.modelId) rows.push(row('Giro modelo', select([[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], sp.rot ?? (sp.kind === 'fish' ? 90 : 0), (v) => { sp.rot = +v; saveSp(); })));
      rows.push(el('div', { class: 'btn-row' }, button('Duplicar', () => { species.push({ ...sp, id: sp.kind + '_' + Math.random().toString(36).slice(2, 7), name: sp.name + ' 2', colors: sp.colors ? [...sp.colors] : undefined }); saveSp(); this.renderRight(); }, 'small'),
        button('Quitar', () => { species.splice(species.indexOf(sp), 1); saveSp(); this.renderRight(); }, 'small danger')));
      det.append(...rows.filter(Boolean));
      spSec.append(det);
    }
    spSec.append(
      el('div', { class: 'btn-row' }, ...Object.entries(MARINE_KINDS).map(([k, K]) => button('➕ ' + K.icon + ' ' + K.name, () => { species.push(newSpecies(k)); saveSp(); this.renderRight(); }, 'small'))),
      el('div', { class: 'btn-row' }, button('Restablecer vida marina', () => { w.water = { ...(w.water || {}), species: DEFAULT_SPECIES.map((x) => ({ ...x, colors: x.colors ? [...x.colors] : undefined })), speciesV: 2 }; this.app.commit('Vida marina'); this.rebuildMarine(); this.renderRight(); }, 'small')));
    if (isWater) R.append(spSec);

    const ls = lavaSettings(w);
    const setL = (k, v, d) => { w.lava = { ...(w.lava || {}), [k]: v }; this.terrain.water?.applySettings(); if (d) this.app.commit('Lava'); };
    if (isWater) R.append(section('🌋 Lava', help("**Lava (configuración)**\nAjustes globales de la lava del mundo.\n\n**Qué puedes hacer**\n- Configurar apariencia, daño/comportamiento y parámetros de lava.\n- Ajustar el look para zonas volcánicas o peligrosas.\n\n**Consejo**\nMarca claramente las zonas de lava para que el jugador identifique el peligro.", "assets/hints/world-lava-settings.gif"),
      row('Color caliente', color(ls.hot, (v, d) => setL('hot', v, d))),
      row('Color medio', color(ls.mid, (v, d) => setL('mid', v, d))),
      row('Costra', color(ls.crust, (v, d) => setL('crust', v, d))),
      row('Brillo', slider(ls.glow, (v, d) => setL('glow', v, d), { min: 0.3, max: 4, step: 0.05 })),
      row('Cantidad de costra', slider(ls.crustAmount, (v, d) => setL('crustAmount', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Velocidad', slider(ls.speed, (v, d) => setL('speed', v, d), { min: 0, max: 1.5, step: 0.05 })),
      row('', check(ls.embers, (v) => { w.lava = { ...(w.lava || {}), embers: v }; this.app.commit('Lava'); this.terrain.rebuildWater(); }, 'Chispas')),
      row('Burbujas', slider(ls.bubbles, (v, d) => setL('bubbles', v, d), { min: 0, max: 2, step: 0.05 })),
      row('Gotas que saltan', slider(ls.bombs, (v, d) => setL('bombs', v, d), { min: 0, max: 4, step: 0.05 })),
      row('', check(ls.overflow, (v) => { w.lava = { ...(w.lava || {}), overflow: v }; this.app.commit('Lava'); this.terrain.rebuildWater(); this.renderRight(); }, 'Se desborda: cae y baja por la ladera')),
      ls.overflow ? row('Enfriamiento (s)', slider(ls.coolTime, (v, d) => { w.lava = { ...(w.lava || {}), coolTime: v }; if (d) { this.app.commit('Lava'); this.terrain.rebuildWater(); } }, { min: 3, max: 120, step: 1 })) : null,
      ls.overflow ? row('Velocidad colada', slider(ls.flowSpeed, (v, d) => { w.lava = { ...(w.lava || {}), flowSpeed: v }; this.terrain.water?.applySettings(); if (d) { this.app.commit('Lava'); this.terrain.rebuildWater(); } }, { min: 0.1, max: 4, step: 0.05 })) : null,
      ls.overflow ? hint(`La colada baja por lo más bajo del terreno y se solidifica en roca a los ${ls.coolTime} s de salir: llega a unos ${Math.round(Math.min(120, ls.coolTime * ls.flowSpeed))} m. Mientras está caliente, quema.`) : null,
      button('Restablecer', () => { w.lava = { ...LAVA_DEFAULTS }; this.terrain.water?.applySettings(); this.app.commit('Lava'); this.renderRight(); }, 'small')));

    if (showGlobal) R.append(section('Entorno', help("**Entorno**\nAjustes generales del entorno de la escena.\n\n**Qué puedes hacer**\n- Configurar parámetros ambientales globales.\n- Ajustar la atmósfera general del mundo.\n\n**Consejo**\nEl entorno afecta mucho al tono visual: ajústalo junto con hora, clima y viento.", "assets/hints/world-environment.gif"),
      row('Cielo', color(w.sky, (v, d) => { w.sky = v; commitEnv(d); })),
      row('Sol', slider(w.sun, (v, d) => { w.sun = v; commitEnv(d); }, { min: 0, max: 6, step: 0.1 })),
      row('Ambiente', slider(w.ambient, (v, d) => { w.ambient = v; commitEnv(d); }, { min: 0, max: 3, step: 0.05 })),
      row('', check(w.fog !== false, (v) => { w.fog = v; commitEnv(true); }, 'Niebla')),
      row('Bruma', slider(w.mist || 0, (v, d) => { w.mist = v; commitEnv(d); }, { min: 0, max: 1, step: 0.05 })),
      row('', check(w.showParticleHelpers !== false, (v) => { w.showParticleHelpers = v; this.app.commit('Ayudas de partículas'); }, 'Mostrar ayudas de partículas'))));

    // hora del día y ciclo día/noche
    const dayRow = el('span', { class: 'hint' }, fmtHour(w.time ?? DAY_DEFAULTS.time));
    if (showGlobal) R.append(section('🌗 Hora del día', help("**Hora del día**\nControla la hora y la iluminación solar/lunar del mundo.\n\n**Qué puedes hacer**\n- Cambiar la hora del día para ajustar luz, sombras y ambiente.\n- Simular amanecer, día, atardecer o noche.\n\n**Consejo**\nLa hora del día cambia totalmente la lectura del nivel; prueba tu escena en varias horas.", "assets/hints/world-time.gif"),
      row('Hora', slider(w.time ?? DAY_DEFAULTS.time, (v, d) => { w.time = v; this.env._ownTime = undefined; this.env.setTime(v); this.env._ownTime = undefined; dayRow.textContent = fmtHour(v); if (d) this.app.commit('Hora del día'); }, { min: 0, max: 24, step: 0.25 })),
      row('', dayRow),
      row('', check(!!w.dayCycle, (v) => { w.dayCycle = v; this.app.commit('Ciclo día/noche'); this.renderRight(); }, 'Ciclo día/noche (el tiempo pasa solo al jugar)')),
      w.dayCycle ? row('Duración de un día (min)', slider(w.dayMinutes ?? DAY_DEFAULTS.dayMinutes, (v, d) => { w.dayMinutes = v; if (d) this.app.commit('Duración del día'); }, { min: 1, max: 120, step: 1 })) : null,
      row('Amanecer', slider(w.sunrise ?? DAY_DEFAULTS.sunrise, (v, d) => { w.sunrise = v; this.env.setTime(w.time ?? DAY_DEFAULTS.time); this.env._ownTime = undefined; if (d) this.app.commit('Amanecer'); }, { min: 3, max: 10, step: 0.25 })),
      row('Anochecer', slider(w.sunset ?? DAY_DEFAULTS.sunset, (v, d) => { w.sunset = v; this.env.setTime(w.time ?? DAY_DEFAULTS.time); this.env._ownTime = undefined; if (d) this.app.commit('Anochecer'); }, { min: 15, max: 23, step: 0.25 })),
      el('div', { class: 'btn-row' }, ...[['🌅', 7], ['☀️', 13], ['🌇', 19.5], ['🌙', 23]].map(([ic, hh]) => button(ic + ' ' + fmtHour(hh), () => { w.time = hh; this.env.setTime(hh); this.env._ownTime = undefined; this.app.commit('Hora del día'); this.renderRight(); }, 'small'))),
      hint('De noche se encienden las luces de los vehículos y salen las estrellas. Micro-códigos: api.world.setTime(hora), api.world.time, api.world.setDayCycle(true/false, minutos), api.world.isNight.')));

    // viento: mueve el pelo, la ropa y lo que tenga zonas dinámicas
    w.wind ??= {};
    if (showGlobal) R.append(section('🌬 Viento', help("**Viento**\nAjustes del viento en el mundo.\n\n**Qué puedes hacer**\n- Configurar intensidad y dirección del viento.\n- Afectar elementos que respondan al viento (hierba, partículas, etc.).\n\n**Consejo**\nUn viento suave añade vida; valores altos pueden distraer o afectar la jugabilidad según el caso.", "assets/hints/world-wind.gif"),
      row('Fuerza', slider(w.wind.strength ?? 0.25, (v, d) => { w.wind.strength = v; if (d) this.app.commit('Viento'); }, { min: 0, max: 2, step: 0.05 })),
      row('Dirección (°)', slider(w.wind.dir ?? 45, (v, d) => { w.wind.dir = v; if (d) this.app.commit('Viento'); }, { min: 0, max: 360, step: 5 })),
      row('Rachas', slider(w.wind.gusts ?? 0.5, (v, d) => { w.wind.gusts = v; if (d) this.app.commit('Viento'); }, { min: 0, max: 1, step: 0.05 })),
      hint('Mueve el pelo, la ropa y las zonas dinámicas pintadas en 📦 Modelos.')));

    // clima inicial: capas combinables (se puede cambiar después desde micro-códigos o gatillos)
    const rainTypes = (w.rainTypes = migrateRainTypes(w.rainTypes, w.weather));
    const snowTypes = (w.snowTypes = migrateSnowTypes(w.snowTypes, w.weather));
    const cw = (w.weather = migrateWeather(w.weather));
    cw.rainType ||= rainTypes[0]?.id || 'agua';
    cw.snowType ||= snowTypes[0]?.id || 'copo';
    const previewWeather = () => {
      if (!this.env) return;
      Object.assign(this.env.weather, { rain: cw.rain, snow: cw.snow, clouds: cw.clouds, sun: cw.sun, wind: cw.wind, haze: cw.haze, flash: 0, rainType: cw.rainType || 'agua', snowType: cw.snowType || 'copo' });
      this.env.applyWeather?.();
      if (this.weatherPreviewOn) this.weatherPreview?.set(migrateWeather(cw), 0.4);
    };
    const setC = (k, v, d) => { cw[k] = v; previewWeather(); if (d) this.app.commit('Clima'); };
    const weatherNames = { despejado: 'Despejado', soleado: 'Soleado', nublado: 'Nublado', lluvia: 'Lluvia', tormenta: 'Tormenta', huracan: 'Huracán', niebla: 'Niebla', nevada: 'Nevada', ventisca: 'Ventisca' };
    if (showGlobal) R.append(section('🌦️ Clima', help("**Clima**\nConfigura el clima del mundo.\n\n**Qué puedes hacer**\n- Seleccionar tipo de clima (despejado, lluvia, nieve, etc.).\n- Ajustar intensidad y comportamiento climático.\n\n**Consejo**\nEl clima impacta en visibilidad, ambientación y mecánicas; pruébalo junto con iluminación y materiales mojados/nieve.", "assets/hints/world-weather.gif"),
      row('Preset', select([['', '— Elegir preset —'], ...Object.entries(WEATHER_PRESETS).map(([k]) => [k, weatherNames[k] || k])], '', (v) => {
        if (!v) return;
        Object.assign(cw, defaultWeather(), WEATHER_PRESETS[v]);
        previewWeather(); this.app.commit('Clima'); this.renderRight();
      })),
      row('Lluvia', slider(cw.rain, (v, d) => setC('rain', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Charcos', slider(cw.puddles, (v, d) => setC('puddles', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Nevada (cantidad)', slider(cw.snow ?? 0, (v, d) => setC('snow', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Nublado', slider(cw.clouds, (v, d) => setC('clouds', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Sol', slider(cw.sun, (v, d) => setC('sun', v, d), { min: 0, max: 2, step: 0.05 })),
      row('Viento', slider(cw.wind, (v, d) => setC('wind', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Dirección (°)', slider(cw.windDir, (v, d) => setC('windDir', v, d), { min: 0, max: 360, step: 5 })),
      row('Rachas', slider(cw.gusts, (v, d) => setC('gusts', v, d), { min: 0, max: 2, step: 0.05 })),
      row('Rayos', slider(cw.lightning, (v, d) => setC('lightning', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Niebla', slider(cw.haze, (v, d) => setC('haze', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Tipo de lluvia', select(rainTypes.map((t) => [t.id, t.name || t.id]), cw.rainType || rainTypes[0].id, (v) => { setC('rainType', v, true); this.renderRight(); })),
      row('Tipo de nieve', select(snowTypes.map((t) => [t.id, t.name || t.id]), cw.snowType || snowTypes[0].id, (v) => {
        setC('snowType', v, true);
        this.renderRight();
      })),
      el('div', { class: 'btn-row' },
        button(this.weatherPreviewOn ? '⏹ Detener preview' : '▶ Preview clima', () => {
          if (this.weatherPreviewOn) this.stopWeatherPreview();
          else this.startWeatherPreview(cw);
          this.renderRight();
        }, 'small', 'Muestra lluvia, nieve, charcos, rayos, niebla y viento en la vista del editor'),
      ),
      hint('Aquí va el clima con el que empieza el juego. Igual que con la lluvia: «Lluvia» y «Charcos» son la intensidad global; el estilo de las gotas se ajusta en «🌧️ Tipos de lluvia». Con la nieve pasa lo mismo: «Nevada (cantidad)» es la intensidad y «Tipo de nieve» elige el copo; su tamaño, velocidad, cantidad de copos, acumulación, expansión, deshielo, color y charco al derretirse se configuran solo en «❄️ Tipos de nieve». Pulsa «▶ Preview clima» para verlo en el editor. Se pueden activar varias capas a la vez (lluvia + nieve + viento + rayos + nublado): la lluvia moja de arriba abajo y la nieve deja copos que se acumulan sobre suelo, tejados y personajes, se extienden sin saltos, se hunden al pisarlos con normal map procedural y solo se derriten cuando deja de nevar. Durante la partida: api.weather.set({ rain: 1, snow: 0.5, wind: 1, clouds: 1 }, 3) o un gatillo de Historia → «Cambiar el clima». Micro-códigos: api.weather.lluvia(v), nieve(v), nevada(), ventisca(), nublado, soleado, viento, rayos, niebla, tormenta(), huracan(), despejar(), rayo(), clearSnow().')));

    // Tipos de lluvia configurables: gotas, textura, normal, brillo, dureza y emisión.
    const selType = rainTypes.find((t) => t.id === cw.rainType) || rainTypes[0];
    const setT = (k, v, d = true) => { selType[k] = v; previewWeather(); if (d) this.app.commit('Tipo de lluvia'); };
    // El charco se guarda dentro del tipo: cada lluvia puede tener el suyo.
    const setTP = (k, v, d = true) => {
      selType.puddle = migratePuddle({ ...(selType.puddle || {}), [k]: v });
      previewWeather(); if (d) this.app.commit('Charco del tipo de lluvia');
    };
    const puddleRows = (p, set, label) => [
      row(`${label}: tinte`, color(p.tint || '#b7dbe8', (v, d) => set('tint', v, d))),
      row(`${label}: reacción de onda`, slider(p.wave ?? 0.35, (v, d) => set('wave', v, d), { min: 0, max: 2, step: 0.05 })),
      row(`${label}: velocidad de onda`, slider(p.waveSpeed ?? 0.85, (v, d) => set('waveSpeed', v, d), { min: 0.1, max: 3, step: 0.05 })),
      row(`${label}: secado`, slider(p.dry ?? 1.5, (v, d) => set('dry', v, d), { min: 0, max: 3, step: 0.05 })),
      row(`${label}: expansión`, slider(p.spread ?? 0.5, (v, d) => set('spread', v, d), { min: 0, max: 3, step: 0.05 })),
      row(`${label}: viscosidad`, slider(p.viscosity ?? 0.8, (v, d) => set('viscosity', v, d), { min: 0, max: 2, step: 0.05 })),
    ];
    const matNames = Object.fromEntries(Object.entries(RAIN_MATERIAL_PRESETS).map(([k, p]) => [k, p.name]));
    const texRow = (label, key) => row(label,
      button(selType[key] ? '🖼 ' + (this.project.assets?.[selType[key]]?.name || 'imagen') : 'Por defecto · Subir', () => this.pickImage((id) => { setT(key, id); this.renderRight(); }), 'small'),
      selType[key] ? button('Quitar', () => { setT(key, null); this.renderRight(); }, 'small') : null);
    const tRows = [
      row('Nombre', text(selType.name, (v) => setT('name', v))),
      row('Cantidad de gotas', num(selType.drops, (v) => setT('drops', Math.max(0, v)), { step: 0.1, min: 0 }), el('span', { class: 'hint' }, 'sin límite · 0 = sin gotas')),
      row('Tamaño de gota (m, 0=auto)', num(selType.dropSize ?? 0, (v) => setT('dropSize', Math.max(0, v)), { step: 0.005, min: 0 })),
      row('Factor de tamaño', num(selType.size, (v) => setT('size', v), { step: 0.05, min: 0.2, max: 4 })),
      row('Billboard estirado', check(selType.stretched !== false, (v) => { setT('stretched', v); this.renderRight(); })),
      ...(selType.stretched === false ? [] : [row('Estiramiento', slider(selType.stretch ?? 3, (v, d) => setT('stretch', v, d), { min: 0, max: 20, step: 0.1 }))]),
      row('Velocidad de caída', slider(selType.fallSpeed ?? 13, (v, d) => setT('fallSpeed', v, d), { min: 0.1, max: 60, step: 0.1 })),
      row('Material', select(matNames, selType.material || 'agua', (v) => {
        const p = RAIN_MATERIAL_PRESETS[v];
        if (p) Object.assign(selType, { color: p.color, roughness: p.roughness, metalness: p.metalness, emissive: p.emissive, emissiveIntensity: p.emissiveIntensity, normalScale: p.normalScale, opacity: p.opacity });
        setT('material', v); this.renderRight();
      })),
      row('Color de gota', color(selType.color, (v, d) => setT('color', v, d))),
      texRow('Textura (color)', 'texture'),
      texRow('Mapa de normales', 'normalMap'),
      texRow('Textura de emisión', 'emissiveMap'),
      row('Fuerza relieve', slider(selType.normalScale ?? 0.6, (v, d) => setT('normalScale', v, d), { min: 0, max: 3, step: 0.05 })),
      row('Brillo (lisura)', slider(1 - (selType.roughness ?? 0.18), (v, d) => setT('roughness', +(1 - v).toFixed(3), d), { min: 0, max: 1, step: 0.01 })),
      row('Dureza / metal', slider(selType.metalness ?? 0.05, (v, d) => setT('metalness', v, d), { min: 0, max: 1, step: 0.01 })),
      row('Color de emisión', color(selType.emissive || '#000000', (v, d) => setT('emissive', v, d))),
      row('Intensidad emisión', slider(selType.emissiveIntensity ?? 0, (v, d) => setT('emissiveIntensity', v, d), { min: 0, max: 10, step: 0.05 })),
      row('Opacidad', slider(selType.opacity ?? 0.95, (v, d) => setT('opacity', v, d), { min: 0, max: 1, step: 0.05 })),
      ...puddleRows(migratePuddle(selType.puddle), setTP, 'Charco'),
    ];
    if (showGlobal) R.append(section('🌧️ Tipos de lluvia', help("**Tipos de lluvia**\nGestiona los tipos/presets de lluvia disponibles.\n\n**Qué puedes hacer**\n- Elegir o configurar variantes de lluvia.\n- Ajustar cómo se ve y se comporta la lluvia en la escena.\n\n**Consejo**\nCombina el tipo de lluvia con la intensidad del clima para conseguir el efecto deseado.", "assets/hints/world-rain-types.gif"),
      hint('Cada gota lleva su material: color, textura, mapa de normales, brillo, dureza y emisión (imprescindible para lava, plasma o lluvia radioactiva). «Cantidad de gotas» es un valor libre, sin límite. «Tamaño de gota (m)» fija el tamaño real (0 = automático según la intensidad) y «Factor de tamaño» escala el modo automático. «Billboard estirado» alarga la gota en la dirección de caída y «Estiramiento» controla cuánto; «Velocidad de caída» es la velocidad real en m/s. El charco también es de cada tipo: tinte, onda, secado, expansión y viscosidad viajan con cada gota. Crea tantos tipos como quieras y elige cuál usar en 🌦️ Clima, desde api.weather.rainType(id) o desde una acción de Historia.'),
      ...tRows,
      el('div', { class: 'btn-row' },
        button('＋ Nuevo tipo', () => {
          let n = rainTypes.length + 1;
          while (rainTypes.some((t) => t.id === 'tipo' + n)) n++;
          rainTypes.push({ ...RAIN_MATERIAL_PRESETS.agua, id: 'tipo' + n, name: 'Lluvia ' + n, drops: 1, size: 1, dropSize: 0, stretched: true, stretch: 3, fallSpeed: 13, material: 'agua', texture: null, normalMap: null, emissiveMap: null, puddle: migratePuddle(RAIN_TYPES[0].puddle) });
          setC('rainType', 'tipo' + n, true);
          this.app.commit('Nuevo tipo de lluvia');
          this.renderRight();
        }, 'small'),
        button('🗑 Quitar tipo', () => {
          if (rainTypes.length <= 1) return;
          const i = rainTypes.indexOf(selType);
          rainTypes.splice(i, 1);
          setC('rainType', rainTypes[Math.max(0, i - 1)].id, true);
          this.app.commit('Quitar tipo de lluvia');
          this.renderRight();
        }, 'small')),
    ));

    // Tipos de copo: una sola configuración por tipo, igual que las gotas.
    // En 🌦️ Clima solo se elige el tipo y la intensidad de la nevada.
    const selSnow = snowTypes.find((t) => t.id === cw.snowType) || snowTypes[0];
    const setS = (k, v, d = true) => { selSnow[k] = v; previewWeather(); if (d) this.app.commit('Tipo de nieve'); };
    const setSP = (k, v, d = true) => {
      selSnow.puddle = migratePuddle({ ...(selSnow.puddle || {}), [k]: v });
      previewWeather(); if (d) this.app.commit('Charco del tipo de nieve');
    };
    if (showGlobal) R.append(section('❄️ Tipos de nieve', help("**Tipos de nieve**\nGestiona los tipos/presets de nieve disponibles.\n\n**Qué puedes hacer**\n- Elegir o configurar variantes de nieve.\n- Ajustar apariencia y acumulación según opciones disponibles.\n\n**Consejo**\nPrueba la nieve con distintas horas del día para comprobar legibilidad y contraste.", "assets/hints/world-snow-types.gif"),
      hint('Aquí se configura TODO el copo: cantidad, tamaño real en metros, velocidad de caída, manto (acumulación, expansión, deshielo y altura), color, opacidad, textura y charco al derretirse. En 🌦️ Clima solo se elige este tipo y cuánto nieva. Cada copo es un cristal procedural de seis brazos; pinta la nieve donde aterriza (suelo, tejados y personajes), se extiende sin saltos y deja huellas hundidas con normal map procedural. El «charco al derretirse» es propio de cada tipo y solo aparece cuando deja de nevar. También se puede editar en partida con api.weather.snowType(id, { ... }).'),
      row('Nombre', text(selSnow.name, (v) => setS('name', v))),
      row('Cantidad de copos', num(selSnow.drops, (v) => setS('drops', Math.max(0, v)), { step: 0.1, min: 0 }), el('span', { class: 'hint' }, 'sin límite')),
      row('Tamaño del copo (m)', num(selSnow.flakeSize ?? 0.014, (v) => setS('flakeSize', Math.max(0.002, Math.min(0.12, v))), { step: 0.001, min: 0.002, max: 0.12 })),
      row('Velocidad de caída', slider(selSnow.fallSpeed ?? 1.2, (v, d) => setS('fallSpeed', v, d), { min: 0.05, max: 12, step: 0.05 })),
      row('Acumulación', slider(selSnow.build ?? 1, (v, d) => setS('build', v, d), { min: 0, max: 5, step: 0.05 })),
      row('Expansión de nieve', slider(selSnow.spread ?? 1, (v, d) => setS('spread', v, d), { min: 0, max: 5, step: 0.05 })),
      row('Deshielo', slider(selSnow.melt ?? 1, (v, d) => setS('melt', v, d), { min: 0, max: 5, step: 0.05 })),
      row('Altura del manto (m)', num(selSnow.height ?? 0.16, (v) => setS('height', Math.max(0.02, Math.min(0.4, v))), { step: 0.01, min: 0.02, max: 0.4 })),
      row('Color del copo', color(selSnow.color || '#f7fbff', (v, d) => setS('color', v, d))),
      row('Opacidad', slider(selSnow.opacity ?? 0.92, (v, d) => setS('opacity', v, d), { min: 0, max: 1, step: 0.05 })),
      row('Textura (opcional)', button(selSnow.texture ? '🖼 ' + (this.project.assets?.[selSnow.texture]?.name || 'imagen') : 'Por defecto · Subir', () => this.pickImage((id) => { setS('texture', id); this.renderRight(); }), 'small'),
        selSnow.texture ? button('Quitar', () => { setS('texture', null); this.renderRight(); }, 'small') : null),
      ...puddleRows(migratePuddle(selSnow.puddle), setSP, 'Charco al derretirse'),
      el('div', { class: 'btn-row' },
        button('＋ Nuevo tipo', () => {
          let n = snowTypes.length + 1;
          while (snowTypes.some((t) => t.id === 'copo' + n)) n++;
          const t = { ...SNOW_TYPES[0], id: 'copo' + n, name: 'Copo ' + n, puddle: migratePuddle(SNOW_TYPES[0].puddle) };
          snowTypes.push(t);
          setC('snowType', t.id, true);
          this.app.commit('Nuevo tipo de nieve');
          this.renderRight();
        }, 'small'),
        button('🗑 Quitar tipo', () => {
          if (snowTypes.length <= 1) return;
          const i = snowTypes.indexOf(selSnow);
          snowTypes.splice(i, 1);
          setC('snowType', snowTypes[Math.max(0, i - 1)].id, true);
          this.app.commit('Quitar tipo de nieve');
          this.renderRight();
        }, 'small')),
    ));

    if (isTerrain || isCave) R.append(section('Generador de terreno', help("**Generador de terreno**\nGenera terreno proceduralmente con parámetros configurables.\n\n**Qué puedes hacer**\n- Ajustar parámetros de generación (altura, ruido, forma, etc.).\n- Generar una base de terreno rápidamente y luego editarla a mano.\n\n**Consejo**\nUsa el generador para crear la base y después refina con las herramientas de altura/material para darle intención de diseño.", "assets/hints/world-terrain-gen.gif"),
      row('Tipo', select({ flat: 'Plano', hills: 'Colinas', island: 'Isla', mountains: 'Montañas', canyon: 'Cañón con río', sanborondon: 'Isla volcánica (San Borondón)' }, this.genKind, (v) => { this.genKind = v; })),
      row('Semilla', num(this.genSeed, (v) => { this.genSeed = Math.round(v); }, { step: 1 })),
      el('div', { class: 'btn-row' },
        button('Generar', () => {
          if (!confirm('Esto reemplaza todo el terreno actual. ¿Continuar?')) return;
          generateTerrain(w, this.genKind, this.genSeed);
          this.app.commit('Generar terreno');
          this.refresh();
        }, 'primary'),
        button('🎲', () => { this.genSeed = Math.floor(Math.random() * 99999); this.renderRight(); }, '', 'Semilla aleatoria')),
      hint('Después de cambiar el terreno puedes recolocar los objetos sobre el suelo:'),
      button('Ajustar objetos al terreno', () => this.snapEntitiesToGround(), 'block')));
    R.scrollTop = scrollTop;
    R.querySelectorAll('details').forEach((d) => {
      const k = d.dataset.key || d.querySelector('summary')?.textContent?.trim() || '';
      if (openKeys.has(k)) d.open = true;
    });
  }
}

// túneles: igual que los caminos (lista, puntos, R/F, uniones)
installTunnelTool(WorldEditor.prototype);
