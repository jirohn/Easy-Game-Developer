// Editor de vehículos: ver cómo queda un personaje dentro, colocar asientos, puertas y volante,
// probar la entrada y ajustar el IK (manos al volante, pies al suelo, cadera en el asiento).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { VEHICLE_KINDS, buildVehicle, vehicleLights } from '../engine/VehicleSystem.js';
import { rideConfig, rideBones, seatWorld, poseSeated, poseEntering, poseLeaving, poseStanding, poseSnapshot, poseBlend, seatTargets, seatIK, seatSide, rideAnim, rideTiming } from '../engine/VehicleRide.js';
import { applyModelOverride, ModelCache } from '../engine/ModelSystem.js';
import { buildRig, createAnimator } from '../engine/Rigs.js';
import { modelSection } from '../ui/ModelPicker.js';
import { disposeObject, round } from '../engine/utils.js';
import { el, section, row, button, num, text, check, select, slider, vec3, listItem, clear, hint, help } from '../ui/ui.js';

const KIND_ICON = { car: '🚗', buggy: '🏎️', boat: '🚤', helicopter: '🚁', plane: '✈️' };

export class VehicleEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#262a33');
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
    this.camera.position.set(4.5, 3, 4.5);
    this.kind = 'car';
    this.seatIdx = 0;
    this.sel = null;        // { type: 'seat'|'door'|'wheel', i }
    this.test = null;       // prueba de entrada { t }
    this.preview = false;   // prueba de luces nocturna (solo en este editor)
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 1.4);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);
    this.sun = sun;
    this.scene.add(new THREE.GridHelper(12, 24, 0x444a57, 0x353a45));
    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.markers = new THREE.Group();
    this.scene.add(this.markers);
    // suelo y focos para probar las luces: en el juego no existe ninguna malla de guía
    this.lightGround = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#4b505c', roughness: 1 }));
    this.lightGround.rotation.x = -Math.PI / 2;
    this.lightGround.position.y = -0.02;
    this.lightGround.visible = false;
    this.scene.add(this.lightGround);
    this.previewSpots = [0, 1].map(() => {
      const s = new THREE.SpotLight('#fff2d0', 0, 28, 0.55, 0.6, 1.4);
      s.visible = false;
      this.scene.add(s, s.target);
      return s;
    });
    this.previewTails = [0, 1].map(() => {
      const l = new THREE.PointLight('#ff2a2a', 0, 6, 2);
      l.visible = false;
      this.scene.add(l);
      return l;
    });
  }

  get project() { return this.app.project; }
  get cfg() { return rideConfig(this.project, this.kind); }

  save(label = 'Vehículo', cfg) {
    this.project.vehicleRide ??= {};
    const ride = { seats: cfg.seats, wheel: cfg.wheel, ik: cfg.ik };
    if (cfg.lights && Object.keys(cfg.lights).length) ride.lights = cfg.lights;
    this.project.vehicleRide[this.kind] = ride;
    this.app.commit(label);
  }

  init() {
    const canvas = this.app.engine.canvas;
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.target.set(0, 0.9, 0);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    this.tc = new TransformControls(this.camera, canvas);
    this.tc.setSize(0.8);
    this.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.tc.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value && this.active;
      if (!e.value && this._moved) { this._moved = false; this.save('Mover punto', this._cfgDrag); this.renderRight(); }
      if (e.value) this._cfgDrag = this.cfg;
    });
    this.tc.addEventListener('objectChange', () => {
      const m = this.tc.object, s = this.sel, c = this._cfgDrag;
      if (!m || !s || !c) return;
      const p = m.position.toArray().map((v) => round(v, 3));
      if (s.type === 'seat') c.seats[s.i].pos = p;
      else if (s.type === 'door') c.seats[s.i].door = [p[0], 0, p[2]];
      else if (s.type === 'wheel') c.wheel.pos = p;
      else if (['handL', 'handR', 'footL', 'footR'].includes(s.type)) c.seats[s.i].ik[s.type] = p;
      else if (s.type === 'head' || s.type === 'tail') {
        c.lights ??= {};
        const arr = (c.lights[s.type] || this.lightCfg[s.type]).map((v) => [...v]);
        arr[s.i] = p;
        c.lights[s.type] = arr;
      }
      this._moved = true;
      this.project.vehicleRide ??= {};
      const ride = { seats: c.seats, wheel: c.wheel, ik: c.ik };   // en vivo
      if (c.lights && Object.keys(c.lights).length) ride.lights = c.lights;
      this.project.vehicleRide[this.kind] = ride;
      this.buildMarkers(false);
    });
    // clic en un marcador para moverlo
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { if (this.active) down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.active || !down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4;
      down = null;
      if (moved || this.tc.dragging || this.tc.axis) return;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(this.app.engine.pointer(e), this.camera);
      const hit = ray.intersectObjects(this.markers.children, true)[0];
      this.select(hit ? hit.object.userData.sel : null);
    });
    this.inited = true;
  }

  activate() {
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.app.engine.setView(this);
    this.charId ??= this.project.characters.find((c) => c.modelId)?.id || this.project.characters[0]?.id;
    this.refresh();
    this.renderPanels();
  }

  deactivate() { this.active = false; this.orbit.enabled = false; this.tc?.detach(); }

  refresh() {
    disposeObject(this.holder);
    this.holder.clear();
    // vehículo (con su modelo 3D si se ha cambiado)
    this.vehicle = buildVehicle(this.kind);
    const ov = this.project.modelOverrides?.['vehicle:' + this.kind];
    if (ov?.modelId) applyModelOverride(this.vehicle, ov, { fit: 'length' });
    this.holder.add(this.vehicle);
    // personaje de prueba
    const ch = this.project.characters.find((c) => c.id === this.charId);
    this.rig = buildRig(ch);
    this.anim = createAnimator(this.rig, ch);
    this.bones = rideBones(this.rig);
    this.holder.add(this.rig.root);
    this.hasSit = !!this.anim.has?.('sit');
    this.hasEnter = !!this.anim.has?.('enter');
    this.hasExit = !!this.anim.has?.('exit');
    this.anim.play(this.hasSit ? 'sit' : 'idle', { force: true });
    this.test = null;
    this.buildMarkers(true);
  }

  buildMarkers(reattach = true) {
    const c = this.cfg;
    const keep = this.sel;
    for (const o of [...this.markers.children]) { this.markers.remove(o); o.geometry?.dispose(); }
    const mk = (geo, color, pos, sel) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.85 }));
      m.position.fromArray(pos); m.renderOrder = 10; m.userData.sel = sel;
      this.markers.add(m);
      return m;
    };
    c.seats.forEach((s, i) => {
      mk(new THREE.SphereGeometry(0.09, 14, 10), i === this.seatIdx ? 0x4fd1ff : 0x2f7fa8, s.pos, { type: 'seat', i });
      const d = mk(new THREE.TorusGeometry(0.22, 0.03, 8, 24), 0x6fd16b, s.door || [1.4, 0, 0], { type: 'door', i });
      d.rotation.x = Math.PI / 2;
    });
    // postura del asiento elegido: manos (morado) y pies (cian)
    const cur = c.seats[this.seatIdx];
    if (cur) {
      const T = seatTargets(cur);
      if (!cur.driver) { mk(new THREE.BoxGeometry(0.07, 0.07, 0.07), 0xd16bff, T.handL, { type: 'handL', i: this.seatIdx }); mk(new THREE.BoxGeometry(0.07, 0.07, 0.07), 0xa64fd6, T.handR, { type: 'handR', i: this.seatIdx }); }
      mk(new THREE.BoxGeometry(0.08, 0.05, 0.12), 0x4fe0d1, T.footL, { type: 'footL', i: this.seatIdx });
      mk(new THREE.BoxGeometry(0.08, 0.05, 0.12), 0x2fb0a3, T.footR, { type: 'footR', i: this.seatIdx });
    }
    const w = mk(new THREE.TorusGeometry(c.wheel.radius, 0.02, 8, 28), 0xffb020, c.wheel.pos, { type: 'wheel' });
    w.rotation.x = -((c.wheel.tilt ?? 60) * Math.PI) / 180 + Math.PI / 2;
    // luces: 💛 faros delanteros y ❤️ pilotos traseros (se pueden arrastrar)
    this.lightCfg = vehicleLights(this.project, this.kind, this.vehicle);
    for (const [key, color] of [['head', 0xffe680], ['tail', 0xff5a5a]]) {
      const r = Math.max(0.05, Math.min(0.16, this.lightCfg.lens));
      (this.lightCfg[key] || []).forEach((p, i) => mk(new THREE.SphereGeometry(r, 10, 8), color, p, { type: key, i }));
    }
    this.markers.visible = this.showMarkers !== false;
    if (reattach && keep) this.select(keep, false);
    this.updateLightPreview();
  }

  // Prueba de luces: baja la luz ambiental y coloca focos/pilotos donde están las guías 💛/❤️.
  // Así se ve el resultado exacto que dará en el juego, sin añadir esferas ni conos visibles.
  setLightPreview(on) {
    this.preview = on ?? !this.preview;
    this.hemi.intensity = this.preview ? 0.16 : 1.4;
    this.sun.intensity = this.preview ? 0.04 : 2.2;
    this.lightGround.visible = this.preview;
    for (const s of this.previewSpots) s.visible = this.preview;
    for (const l of this.previewTails) l.visible = this.preview;
    this.updateLightPreview();
    this.renderRight();
    this.renderOverlay();
  }

  updateLightPreview() {
    if (!this.preview || !this.lightCfg || !this.vehicle) return;
    const C = this.lightCfg, mode = C.mode || 'auto';   // la prueba simula una noche
    const on = mode !== 'off';
    this.vehicle.updateMatrixWorld(true);
    const at = (p) => this.vehicle.localToWorld(new V(...p));
    this.previewSpots.forEach((s, i) => {
      const p = on ? (C.head[i] || C.head[0]) : null;
      s.intensity = p ? 70 : 0;
      if (!p) return;
      s.position.copy(at(p));
      s.target.position.copy(at([p[0], p[1] - 1.4, p[2] + 8]));
      s.distance = Math.max(6, (C.beam || 9) * 2.4);
    });
    this.previewTails.forEach((l, i) => {
      const p = on ? (C.tail[i] || C.tail[0]) : null;
      l.intensity = p ? 6 : 0;
      if (p) l.position.copy(at(p));
    });
  }

  select(sel, render = true) {
    this.sel = sel;
    const m = sel && this.markers.children.find((o) => o.userData.sel.type === sel.type && o.userData.sel.i === sel.i);
    if (m) { this.tc.attach(m); this.tc.setMode('translate'); if (sel.type === 'seat') this.seatIdx = sel.i; } else this.tc.detach();
    if (render) this.renderPanels();
  }

  update(dt) {
    this.orbit?.update();
    if (!this.rig) return;
    const c = this.cfg, seat = c.seats[this.seatIdx] || c.seats[0];
    if (!seat) return;
    this.anim.update(dt);
    const S = seatWorld(this.vehicle, c, seat);
    const ik = seatIK(c, seat);
    const T = this.test;
    if (T) {
      T.t += dt;
      if (T.mode === 'enter') {
        // de pie junto a la puerta → (fundido) → entrar
        const dur = T.dur;
        if (T.t < dur) poseEntering(this.rig, this.bones, S, ik, T.t / dur, { enterAnim: this.hasEnter, sitAnim: this.hasSit });
        else { this.test = null; this.anim.play(this.hasSit ? 'sit' : 'idle', { force: true }); }
      } else if (T.mode === 'exit') {
        const dur = T.dur;
        if (!this.hasExit && T.t / dur > 0.55 && !T.stood) { T.stood = true; this.anim.play('idle', { force: true }); }
        poseLeaving(this.rig, this.bones, S, ik, Math.min(1, T.t / dur), { exitAnim: this.hasExit, sitAnim: this.hasSit });
        if (T.t >= dur) { this.test = { mode: 'stand', t: 0, snap: poseSnapshot(this.rig) }; this.anim.play('idle', { force: true }); }
      } else if (T.mode === 'stand') {
        // ya fuera: de pie (reposo) fundido con el final de la bajada; luego vuelve a sentarse
        poseStanding(this.rig, S, { outward: true });
        if (T.t > 2) { this.test = null; this.anim.play(this.hasSit ? 'sit' : 'idle', { force: true }); }
      }
      if (this.test?.snap) { poseBlend(this.rig, this.test.snap, this.test.t / (this.test.mode === 'stand' ? 0.35 : 0.4)); }
    }
    if (!this.test) poseSeated(this.rig, this.bones, S, ik, { sitAnim: this.hasSit });
    this.updateLightPreview();
  }

  // de pie en la puerta mirando al asiento, y desde ahí se funde con la entrada
  testEnter() {
    const c = this.cfg, seat = c.seats[this.seatIdx] || c.seats[0];
    if (!seat) return;
    this.anim.play('idle', { force: true });
    this.anim.update(0.5);
    poseStanding(this.rig, seatWorld(this.vehicle, c, seat), { outward: false });
    const snap = poseSnapshot(this.rig);
    // la del lado de la puerta de este asiento (izquierda / derecha, la otra en espejo)
    const name = rideAnim(this.anim, 'enter', seat), tm = rideTiming(this.anim, name, c, 'enter');
    this.hasEnter = !!name;
    this.test = { mode: 'enter', t: 0, snap, dur: tm.dur };
    if (name) this.anim.playOnce(name, () => {}, tm.speed); else this.anim.play(this.hasSit ? 'sit' : 'idle', { force: true });
  }

  testExit() {
    const c = this.cfg, seat = c.seats[this.seatIdx] || c.seats[0];
    const snap = poseSnapshot(this.rig);
    const name = rideAnim(this.anim, 'exit', seat), tm = rideTiming(this.anim, name, c, 'exit');
    this.hasExit = !!name;
    this.test = { mode: 'exit', t: 0, snap, dur: tm.dur };
    if (name) this.anim.play(name, { force: true, speed: tm.speed });
  }

  renderPanels() { this.renderLeft(); this.renderRight(); this.renderOverlay(); }

  renderOverlay() {
    const o = clear(this.app.overlay);
    o.append(
      el('div', { class: 'tool-group' },
        button('▶ Probar entrar', () => this.testEnter(), 'small'),
        button('▶ Probar bajar', () => this.testExit(), 'small'),
        button(this.showMarkers === false ? '👁 Mostrar puntos' : '🙈 Ocultar puntos', () => { this.showMarkers = this.showMarkers === false; this.markers.visible = this.showMarkers; if (!this.showMarkers) this.tc.detach(); this.renderOverlay(); }, 'small'),
        button(this.preview ? '☀️ Dejar de probar luces' : '🌙 Probar luces', () => this.setLightPreview(), 'small')),
      el('div', { class: 'info' }, 'Clic en un punto para moverlo: 🔵 asiento · 🟢 puerta · 🟠 volante · 🟪 manos · 🟦 pies · 💛 faros · ❤️ pilotos · Arrastrar: orbitar'));
  }

  renderLeft() {
    const L = clear(this.app.left);
    L.append(section('🚗 Vehículos', help("**Vehículos**\nSección de configuración: Vehículos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/vehicle-vehiculos.gif"), ...Object.entries(VEHICLE_KINDS).map(([k, d]) => listItem({ icon: KIND_ICON[k] || '🚗', label: d.name, active: k === this.kind, onClick: () => { this.kind = k; this.seatIdx = 0; this.sel = null; this.tc.detach(); this.refresh(); this.renderPanels(); } }))));
    const chars = this.project.characters;
    const ch = chars.find((c) => c.id === this.charId);
    const data = ch?.modelId && ModelCache.get(ch.modelId);
    L.append(section('🧍 Personaje de prueba', help("**Personaje de prueba**\nSección de configuración: Personaje de prueba.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/vehicle-personaje-de-prueba.gif"),
      row('Personaje', select(chars.map((c) => [c.id, (c.modelId ? '📦 ' : '🧍 ') + c.name]), this.charId || '', (v) => { this.charId = v; this.refresh(); this.renderPanels(); })),
      hint(this.hasSit ? '✔ Tiene animación «Sentado (vehículo)».' : '✖ Sin animación «Sentado»: se sienta con IK (cadera al asiento, pies al suelo, manos al volante).'),
      hint(this.hasEnter ? '✔ Tiene animación «Entrar al vehículo».' : '✖ Sin animación «Entrar»: va a la puerta, se agacha y se mete con IK.'),
      ch?.modelId ? button('Ir a 📦 Modelos para añadir animaciones', () => this.app.switchTab('models'), 'small') : null,
      hint('Las animaciones se añaden en 📦 Modelos: cárgalas (FBX de Mixamo como «Sitting» o «Entering Car») y elígelas en «Sentado (vehículo)» y «Entrar al vehículo».'),
      null));
  }

  // IK del asiento: el conductor agarra el volante; los pasajeros ponen manos y pies en sus puntos (postura)
  seatIKRows(c, s, i, up) {
    const ik = s.ik;
    const live = () => { this.project.vehicleRide ??= {}; this.project.vehicleRide[this.kind] = { seats: c.seats, wheel: c.wheel, ik: c.ik }; };
    const setIK = (k, v, d = true) => { ik[k] = v; if (d) up('IK del asiento', false); else live(); };
    return [
      el('div', { class: 'hint', style: { marginTop: '6px' } }, s.driver ? '🦾 IK del conductor: manos al volante 🟠' : '🦾 IK del pasajero: manos y pies en sus puntos (🟪 / 🟦) para hacer la postura que quieras'),
      row('', check(ik.hands, (v) => setIK('hands', v), s.driver ? 'Manos al volante' : 'Manos en sus puntos')),
      row('Fuerza manos', slider(ik.handsW, (v, d) => setIK('handsW', v, d), { min: 0, max: 1, step: 0.05 })),
      row('', check(ik.legs, (v) => setIK('legs', v), 'Pies en sus puntos')),
      row('Fuerza piernas', slider(ik.legsW, (v, d) => setIK('legsW', v, d), { min: 0, max: 1, step: 0.05 })),
      row('', check(ik.hips, (v) => setIK('hips', v), 'Cadera a la altura del asiento')),
      row('Fuerza cadera', slider(ik.hipsW, (v, d) => setIK('hipsW', v, d), { min: 0, max: 1, step: 0.05 })),
      el('div', { class: 'btn-row' },
        s.driver ? null : button('🟪 Mano izq.', () => { this.seatIdx = i; this.buildMarkers(); this.select({ type: 'handL', i }); }, 'small'),
        s.driver ? null : button('🟪 Mano der.', () => { this.seatIdx = i; this.buildMarkers(); this.select({ type: 'handR', i }); }, 'small'),
        button('🟦 Pie izq.', () => { this.seatIdx = i; this.buildMarkers(); this.select({ type: 'footL', i }); }, 'small'),
        button('🟦 Pie der.', () => { this.seatIdx = i; this.buildMarkers(); this.select({ type: 'footR', i }); }, 'small'),
        (ik.handL || ik.handR || ik.footL || ik.footR) ? button('↺ Postura', () => { delete ik.handL; delete ik.handR; delete ik.footL; delete ik.footR; up('Postura por defecto'); this.renderRight(); }, 'small', 'Manos y pies en su sitio por defecto') : null),
    ];
  }

  renderRight() {
    const R = clear(this.app.right);
    const c = this.cfg;
    const up = (label, rebuild = true) => { this.save(label, c); if (rebuild) this.buildMarkers(); };
    // asientos
    const sec = section('💺 Asientos', help("**Asientos**\nSección de configuración: Asientos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/vehicle-asientos.gif"));
    c.seats.forEach((s, i) => {
      const det = el('details', i === this.seatIdx ? { class: 'species', open: '' } : { class: 'species' });
      det.append(el('summary', {}, `${s.driver ? '🕹️' : '💺'} ${s.name || 'Asiento ' + (i + 1)}`));
      det.append(
        row('Nombre', text(s.name || '', (v) => { s.name = v; up('Asiento', false); this.renderRight(); })),
        row('', check(!!s.driver, (v) => { c.seats.forEach((x) => { x.driver = false; }); s.driver = v; up('Conductor'); this.renderRight(); }, 'Conductor (lleva el volante)')),
        row('Asiento', vec3(s.pos, (v) => { s.pos = v; up('Asiento'); }, { step: 0.02 })),
        row('Lado de la puerta', select([['left', '⬅ Izquierda'], ['right', 'Derecha ➡']], seatSide(s), (v) => { s.side = v; up('Lado del asiento', false); })),
        row('Giro (°)', slider(s.yaw || 0, (v, d) => { s.yaw = v; if (d) up('Giro del asiento'); else { this.project.vehicleRide ??= {}; this.project.vehicleRide[this.kind] = { seats: c.seats, wheel: c.wheel, ik: c.ik }; } }, { min: -180, max: 180, step: 5 })),
        row('Puerta', vec3(s.door || [1.4, 0, 0], (v) => { s.door = v; up('Puerta'); }, { step: 0.05 })),
        ...this.seatIKRows(c, s, i, up),
        el('div', { class: 'btn-row' },
          button('🔵 Mover asiento', () => this.select({ type: 'seat', i }), 'small'),
          button('🟢 Mover puerta', () => this.select({ type: 'door', i }), 'small'),
          button('👁 Ver aquí', () => { this.seatIdx = i; this.buildMarkers(); this.renderRight(); }, 'small'),
          c.seats.length > 1 ? button('Quitar', () => { c.seats.splice(i, 1); this.seatIdx = 0; up('Quitar asiento'); this.renderRight(); }, 'small danger') : null));
      sec.append(det);
    });
    sec.append(el('div', { class: 'btn-row' },
      button('➕ Añadir asiento', () => { const last = c.seats[c.seats.length - 1]; c.seats.push({ ik: { hands: true, handsW: 1, legs: true, legsW: 1, hips: true, hipsW: 1 }, name: 'Pasajero ' + c.seats.length, pos: [(last?.pos[0] || 0) * -1, last?.pos[1] ?? 0.7, (last?.pos[2] ?? 0) - 0.8], yaw: 0, door: [-(last?.door?.[0] ?? 1.4), 0, (last?.pos[2] ?? 0) - 0.8] }); this.seatIdx = c.seats.length - 1; up('Añadir asiento'); this.renderRight(); }, 'small'),
      button('Restablecer', () => { if (this.project.vehicleRide) delete this.project.vehicleRide[this.kind]; this.app.commit('Restablecer vehículo'); this.buildMarkers(); this.renderRight(); }, 'small')),
      hint('El conductor entra por su puerta al pulsar E y se sienta. Los demás asientos quedan listos para pasajeros.'));
    R.append(sec);
    // volante
    R.append(section('🟠 Volante / mando', help("**Volante / mando**\nSección de configuración: Volante / mando.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/vehicle-volante-mando.gif"),
      row('Posición', vec3(c.wheel.pos, (v) => { c.wheel.pos = v; up('Volante'); }, { step: 0.02 })),
      row('Radio (m)', slider(c.wheel.radius, (v, d) => { c.wheel.radius = v; if (d) up('Volante'); }, { min: 0.04, max: 0.4, step: 0.01 })),
      row('Inclinación (°)', slider(c.wheel.tilt ?? 60, (v, d) => { c.wheel.tilt = v; if (d) up('Volante'); }, { min: 0, max: 90, step: 1 })),
      button('🟠 Mover volante', () => this.select({ type: 'wheel' }), 'small')));

    // luces: posición de faros y pilotos sobre el vehículo (también con modelo 3D propio)
    const LC = this.lightCfg || vehicleLights(this.project, this.kind, this.vehicle);
    const ls = section('💡 Luces', help("**Luces**\nSección de configuración: Luces.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/vehicle-luces.gif"));
    const setLight = (key, i, v) => {
      c.lights ??= {};
      const arr = (c.lights[key] || LC[key]).map((p) => [...p]);
      arr[i] = v; c.lights[key] = arr;
      up('Posición de la luz');
    };
    const setLightNum = (k, v) => { c.lights ??= {}; c.lights[k] = v; up('Luces'); };
    ls.append(row('Modo', select({ auto: '🌙 Automáticas (de noche)', on: 'Siempre encendidas', off: 'Apagadas' }, c.lights?.mode || LC.mode || 'auto', (v) => { c.lights ??= {}; c.lights.mode = v; up('Modo de luces', false); if (this.lightCfg) this.lightCfg.mode = v; this.updateLightPreview(); })),
      hint('Arrastra 💛 los faros delanteros y ❤️ los pilotos traseros, o escribe sus coordenadas. Las esferas son solo guías de este editor: en el juego no se ven, los coches usan sus propios faros y lo que haces aquí solo emite luz.'),
      button(this.preview ? '☀️ Dejar de probar' : '🌙 Probar luces (de noche)', () => this.setLightPreview(), 'small'));
    LC.head.forEach((p, i) => ls.append(row(`Faro del. ${i + 1}`, vec3(p, (v) => setLight('head', i, v), { step: 0.02 }), button('💛 Mover', () => this.select({ type: 'head', i }), 'small'))));
    LC.tail.forEach((p, i) => ls.append(row(`Piloto ${i + 1}`, vec3(p, (v) => setLight('tail', i, v), { step: 0.02 }), button('❤️ Mover', () => this.select({ type: 'tail', i }), 'small'))));
    ls.append(row('Alcance del haz', num(LC.beam, (v) => setLightNum('beam', Math.max(1, v)), { step: 0.5, min: 1, max: 40 })),
      row('Tamaño del faro', num(LC.lens, (v) => setLightNum('lens', Math.max(0.01, v)), { step: 0.01, min: 0.01, max: 1 })),
      el('div', { class: 'btn-row' },
        LC.head.length ? button('💛 Mover faro', () => this.select({ type: 'head', i: 0 }), 'small') : null,
        LC.tail.length ? button('❤️ Mover piloto', () => this.select({ type: 'tail', i: 0 }), 'small') : null,
        button('↺ Restablecer posiciones', () => {
          const own = this.project.vehicleRide?.[this.kind];
          if (own) delete own.lights;
          this.app.commit('Restablecer luces');
          this.buildMarkers();
          this.renderRight();
        }, 'small')));
    R.append(ls);
    // tiempo de entrada (común a todos los asientos)
    const setK = (k, label) => (v, d = true) => { c.ik[k] = v; if (d) up(label, false); else { this.project.vehicleRide ??= {}; this.project.vehicleRide[this.kind] = { seats: c.seats, wheel: c.wheel, ik: c.ik }; } };
    const pct = (k, label) => slider(c.ik[k], (v, d) => setK(k, label)(v, d), { min: 0, max: 1, step: 0.05 });
    R.append(section('🚪 Entrar y bajar', help("**Entrar y bajar**\nSección de configuración: Entrar y bajar.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/vehicle-entrar-y-bajar.gif"),
      row('Tiempo entrar (s)', slider(c.ik.enterTime, (v, d) => setK('enterTime', 'Tiempo de entrada')(v, d), { min: 0.3, max: 5, step: 0.1 })),
      row('', check(!!c.ik.enterFit, (v) => setK('enterFit', 'Ajustar entrada')(v), 'Ajustar la animación de entrar a este tiempo')),
      row('Pasa al asiento desde', pct('enterFrom', 'IK entrar')),
      row('…hasta', pct('enterTo', 'IK entrar')),
      row('Tiempo bajar (s)', slider(c.ik.exitTime ?? c.ik.enterTime, (v, d) => setK('exitTime', 'Tiempo de bajada')(v, d), { min: 0.3, max: 5, step: 0.1 })),
      row('', check(!!c.ik.exitFit, (v) => setK('exitFit', 'Ajustar bajada')(v), 'Ajustar la animación de bajar a este tiempo')),
      row('Sale del asiento desde', pct('exitFrom', 'IK bajar')),
      row('…hasta', pct('exitTo', 'IK bajar')),
      row('Suelta el volante en', pct('exitHands', 'Manos al bajar')),
      hint('Sin animación: se usan estos tiempos y el IK lo hace todo. Con animación («Entrar al vehículo» / «Bajar del vehículo» en 📦 Modelos): dura lo que dura la animación o, con «Ajustar», el tiempo de aquí. «Desde / hasta» (0 = principio, 1 = final) es cuándo el cuerpo pasa de la puerta al asiento (y entra el IK del asiento) o al revés al bajar.'),
      hint('Cada asiento tiene su lado de la puerta: si la animación es de un lado (se elige en 📦 Modelos, como los giros), para el otro lado se usa en espejo.')));
    // modelo 3D del vehículo
    const key = 'vehicle:' + this.kind;
    R.append(modelSection(this.app, {
      own: this.project.modelOverrides?.[key] || null,
      set: (ov) => { this.project.modelOverrides ??= {}; if (ov) this.project.modelOverrides[key] = ov; else delete this.project.modelOverrides[key]; this.app.commit('Modelo del vehículo'); this.refresh(); this.renderRight(); },
      defFit: 'length', title: '🧊 Modelo 3D del vehículo',
    }));
  }
}
