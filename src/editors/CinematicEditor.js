// 🎞 Editor visual de cinemáticas (pestaña Historia): línea de tiempo con pistas y clips, y la escena en 3D
// para poner los caminos (invisibles en el juego) como las carreteras: clic para añadir puntos, arrastrar con el
// gizmo, R/F subir y bajar, Supr borrar. Cámaras con su camino y su enfoque, caminos de personajes,
// manos/pies/mirada con IK (siguiendo un camino, en un punto o agarradas a otro personaje), animaciones,
// diálogos, fundidos y acciones.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { el, section, row, button, num, text, check, select, hint, clear, vec3, slider, textarea, help, searchSelect } from '../ui/ui.js';
import { voiceButtons, voiceSettings, voiceLine, voiceMany, soundOf } from '../ui/VoiceUI.js';
import { TRACK_TYPES, LIMBS, ATTACH_BONES, IK_MODES, LOOK_MODES, newTrack, newClip, migrateTimeline, pathCurve, pathAt, activeClip, clipU, evalCamera, clipPath, stepsToTimeline, STEP_KINDS, stepLabel } from '../engine/CinematicTimeline.js';
import { BUILTIN_SOUNDS } from '../engine/AudioSystem.js';

const V = THREE.Vector3;
const r2 = (n) => Math.round(n * 100) / 100;
const PATH_COL = { camera: 0xe0a030, look: 0xffe08a, actor: 0x4aa8ff, ik: 0xff7aa8 };

export class CinematicEditor {
  constructor(app, storyEd) {
    this.app = app;
    this.storyEd = storyEd;
    this.edCam = new THREE.PerspectiveCamera(55, 1, 0.1, 2000);
    this.cineCam = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
    this.t = 0;
    this.pps = 60;          // píxeles por segundo
    this.playing = false;
    this.camPreview = false;
    this.sel = { track: null, clip: null };
    this.pathKey = 'path';
    this.addMode = false;
    this.pointIdx = -1;
    this.renderModes = false;
    this.open = false;
  }

  get se() { return this.app.editors.scene; }
  get scene() { return this.se.scene; }
  get project() { return this.app.project; }
  get tl() { return this.cin ? (this.cin.timeline = migrateTimeline(this.cin.timeline)) : null; }
  track(id = this.sel.track) { return this.tl?.tracks.find((t) => t.id === id) || null; }
  clip() { const t = this.track(); return t?.clips.find((c) => c.id === this.sel.clip) || null; }

  // ---------- abrir / cerrar ----------
  start(cin) {
    const se = this.se, app = this.app;
    if (!se.inited) se.init();
    if (se.lastRev !== app.rev) se.refresh();
    this.cin = cin;
    this.open = true;
    this.orig = new Map();
    // cinemática hecha como lista de pasos (JSON o versiones antiguas): se pasa a la línea de tiempo para verla y editarla
    if (cin.steps?.length && !cin.timeline?.tracks?.length) {
      cin.timeline = stepsToTimeline(cin.steps, (r) => this._posOf(r));
      cin.pasosAntiguos = cin.steps;
      cin.steps = [];
      this.commit('Cinemática a línea de tiempo');
      app.toast('Esta cinemática era una lista de pasos: ahora está en la línea de tiempo');
    }
    if (!this.inited) this._init();
    this.orbit.enabled = true;
    // la cámara empieza donde estaba la de la escena
    if (!this._placed) { this.edCam.position.copy(se.camera.position); this.orbit.target.copy(se.orbit?.target || new V()); this._placed = true; }
    this.scene.add(this.helpers);
    this.scene.add(this.tcHelper);
    app.center.classList.add('hidden');
    app.engine.paused = false;
    app.engine.setView(this);
    this._panel();
    this.apply();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.playing = false;
    this.addMode = false;
    this.tc.detach();
    this.orbit.enabled = false;
    this.helpers.parent?.remove(this.helpers);
    this.tcHelper.parent?.remove(this.tcHelper);
    // los personajes vuelven a su sitio
    for (const [o, s] of this.orig) { o.position.copy(s.p); o.rotation.y = s.ry; }
    this.orig.clear();
    this.panel?.remove(); this.panel = null;
    clear(this.app.overlay);
    if (this.app.currentName === 'story') this.app.engine.paused = true;
  }

  _init() {
    const canvas = this.app.engine.canvas;
    this.orbit = new OrbitControls(this.edCam, canvas);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    this.tc = new TransformControls(this.edCam, canvas);
    this.tcHelper = this.tc.getHelper ? this.tc.getHelper() : this.tc;
    this.tc.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value && this.open; if (!e.value) this.commit('Mover punto'); });
    this.tc.addEventListener('objectChange', () => {
      const pts = this._pts(), o = this.tc.object;
      if (!pts || !o) return;
      pts[o.userData.pi] = o.position.clone().sub(this._base(this.clip())).toArray().map(r2);
      this._drawPaths(false);
      this.apply(false);
    });
    this.helpers = new THREE.Group();
    this.helpers.name = 'Cinemática';
    this.ray = new THREE.Raycaster();
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { if (this.open && e.button === 0) down = { x: e.clientX, y: e.clientY }; }, true);
    canvas.addEventListener('pointerup', (e) => {
      if (!this.open || !down) return;
      const d = down; down = null;
      if (this.camPreview) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4 || this.tc.dragging || this.tc.axis) return;
      this._click(e);
    });
    this.inited = true;
  }

  // la vista que pinta el motor: la del editor o, al previsualizar, la de la cinemática
  get camera() { return this.camPreview && this._cam ? this.cineCam : this.edCam; }

  update(dt) {
    if (!this.open) return;
    this.orbit.update();
    if (this.playing) {
      this.t += dt;
      if (this.t >= this.tl.duration) { this.t = this.tl.duration; this.playing = false; this._toolbar(); }
      this.apply(false);
      this._playhead();
    }
    const c = this.app.engine.canvas;
    for (const cam of [this.edCam, this.cineCam]) { const a = c.clientWidth / Math.max(1, c.clientHeight); if (Math.abs(cam.aspect - a) > 1e-3) { cam.aspect = a; cam.updateProjectionMatrix(); } }
  }

  commit(label = 'Cinemática') { this.storyEd._pending = true; this.storyEd.flush(); this.app.status?.(label); }

  // ---------- previsualizar el tiempo t en la escena del editor ----------
  _objOf(ref) {
    if (!ref) return null;
    const P = this.project;
    const ent = ref === 'player' ? P.entities.find((e) => e.type === 'spawn') : P.entities.find((e) => e.name === ref || e.id === ref);
    return ent ? this.se.objects.get(ent.id) || null : null;
  }

  _posOf(ref) { const o = this._objOf(ref); return o ? o.position.clone() : null; }
  // caminos «pegados» a un personaje: sus puntos son desplazamientos desde él
  _base(c, key = this.pathKey) { const r = key === 'look' ? c?.look?.rel : c?.rel; return (r && this._posOf(r)) || new V(); }
  _abs(c, key) { const pts = clipPath(c, (r) => this._posOf(r), key); return pts; }

  apply(redraw = true) {
    const tl = this.tl; if (!tl) return;
    const t = this.t;
    // personajes por su camino
    for (const tr of tl.tracks) {
      if (tr.type !== 'actor' || tr.muted) continue;
      const o = this._objOf(tr.target); if (!o) continue;
      if (!this.orig.has(o)) this.orig.set(o, { p: o.position.clone(), ry: o.rotation.y });
      const { cur, last } = activeClip(tr, t);
      const k = cur || last;
      if (!k?.path?.length) { const s = this.orig.get(o); o.position.copy(s.p); o.rotation.y = s.ry; continue; }
      const u = cur ? clipU(k, t) : 1;
      let path = this._abs(k, 'path');
      if (k.fromCurrent) path = [this.orig.get(o).p.toArray(), ...path];
      o.position.copy(pathAt(path, u));
      const tan = pathCurve(path).getTangentAt?.(Math.min(0.999, Math.max(0.001, u)));
      if (tan && k.face !== 'keep') o.rotation.y = Math.atan2(tan.x, tan.z);
    }
    // cámara
    this._cam = null;
    const camTr = tl.tracks.find((x) => x.type === 'camera' && !x.muted && x.clips.length);
    if (camTr) {
      const cam = evalCamera(camTr, t, { pos: (r) => this._posOf(r) });
      if (cam) { this._cam = cam; this.cineCam.position.copy(cam.pos); this.cineCam.lookAt(cam.look); this.cineCam.fov = cam.fov || 50; this.cineCam.updateProjectionMatrix(); }
    }
    if (redraw) this._drawPaths();
    else this._drawCamMarker();
  }

  // ---------- caminos en 3D ----------
  // puntos del camino que se está editando
  _pts(create = false) {
    const c = this.clip(), tr = this.track();
    if (!c || !tr) return null;
    if (this.pathKey === 'look') { c.look ??= { mode: 'path' }; if (create) c.look.path ??= []; return c.look.path || null; }
    if (create) c.path ??= [];
    return c.path || null;
  }

  _drawPaths(points = true) {
    const G = this.helpers;
    for (const ch of [...G.children]) { G.remove(ch); ch.traverse?.((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
    const tl = this.tl; if (!tl) return;
    const line = (pts, col, sel, pathOf) => {
      if (pts.length < 2) return;
      const curve = pathCurve(pts), n = Math.max(8, pts.length * 12);
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints ? curve.getPoints(n) : pts.map((p) => new V(...p))), new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: sel ? 1 : 0.55 }));
      l.renderOrder = 30; l.userData.pathOf = pathOf; G.add(l);
      // flecha de dirección al final
      const a = curve.getPointAt(0.96), b = curve.getPointAt(1);
      const ar = new THREE.ArrowHelper(b.clone().sub(a).normalize(), a, Math.max(0.3, a.distanceTo(b)), col, 0.3, 0.18);
      ar.traverse((o) => { if (o.material) { o.material.depthTest = false; o.material.transparent = true; } o.renderOrder = 30; });
      G.add(ar);
    };
    for (const tr of tl.tracks) {
      for (const c of tr.clips) {
        const sel = c.id === this.sel.clip;
        if (c.path?.length) line(this._abs(c, 'path'), PATH_COL[tr.type] ?? 0xffffff, sel, { track: tr.id, clip: c.id, key: 'path' });
        if (tr.type === 'camera' && c.look?.mode === 'path' && c.look.path?.length) line(this._abs(c, 'look'), PATH_COL.look, sel, { track: tr.id, clip: c.id, key: 'look' });
        if (tr.type === 'ik' && c.mode === 'point' && c.point && sel) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: PATH_COL.ik, depthTest: false })); m.position.fromArray(c.point); m.renderOrder = 31; G.add(m); }
      }
    }
    // puntos del camino seleccionado
    const pts = this._pts();
    if (pts && points !== false) {
      const tr = this.track();
      const col = this.pathKey === 'look' ? PATH_COL.look : PATH_COL[tr.type];
      const base = this._base(this.clip());
      pts.forEach((p, i) => {
        const on = i === this.pointIdx;
        const m = new THREE.Mesh(new THREE.SphereGeometry(on ? 0.22 : 0.15, 14, 10), new THREE.MeshBasicMaterial({ color: on ? 0xffffff : col, depthTest: false }));
        m.position.fromArray(p).add(base); m.renderOrder = 32; m.userData.pi = i; m.userData.cinePoint = true;
        G.add(m);
        // palito hasta el suelo, para ver a qué altura está
        this.ray.set(m.position.clone().add(new V(0, 0.05, 0)), new V(0, -1, 0));
        const g = this.ray.intersectObjects(this.se.content.children, true)[0];
        if (g && g.distance > 0.1) {
          const st = new THREE.Line(new THREE.BufferGeometry().setFromPoints([m.position.clone(), g.point]), new THREE.LineDashedMaterial({ color: col, dashSize: 0.15, gapSize: 0.1, depthTest: false, transparent: true, opacity: 0.7 }));
          st.computeLineDistances(); st.renderOrder = 31; G.add(st);
        }
        if (on && this.tc.object !== m) { this.tc.attach(m); }
      });
      if (this.pointIdx < 0 || this.pointIdx >= pts.length) this.tc.detach();
    } else if (points !== false) this.tc.detach();
    this._drawCamMarker();
  }

  // cámara de la cinemática en el tiempo actual (una pirámide) y hacia dónde mira
  _drawCamMarker() {
    const G = this.helpers;
    G.children.filter((c) => c.userData.camMark).forEach((c) => { G.remove(c); c.geometry?.dispose(); c.material?.dispose(); });
    if (!this._cam || this.camPreview) return;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe0a030, wireframe: true, depthTest: false }));
    cone.position.copy(this._cam.pos); cone.lookAt(this._cam.look); cone.userData.camMark = true; cone.renderOrder = 33;
    const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([this._cam.pos, this._cam.look]), new THREE.LineDashedMaterial({ color: 0xffe08a, dashSize: 0.3, gapSize: 0.2, depthTest: false }));
    ln.computeLineDistances(); ln.userData.camMark = true; ln.renderOrder = 33;
    G.add(cone, ln);
  }

  _click(e) {
    const ndc = this.app.engine.pointer(e);
    this.ray.setFromCamera(ndc, this.edCam);
    // ¿un punto del camino?
    const hp = this.ray.intersectObjects(this.helpers.children.filter((c) => c.userData.cinePoint), false)[0];
    if (hp) { this.pointIdx = hp.object.userData.pi; this._drawPaths(); this.renderRight(); this._overlay(); return; }
    // ¿un camino? (clic en su línea: se elige para editarlo)
    if (!this.addMode && !this.pickPoint) {
      this.ray.params.Line.threshold = 0.35;
      const hl = this.ray.intersectObjects(this.helpers.children.filter((c) => c.userData.pathOf), false)[0];
      if (hl) { const o = hl.object.userData.pathOf; this.sel = { track: o.track, clip: o.clip }; this.pathKey = o.key; this.pointIdx = -1; this._tracks(); this.renderRight(); this._drawPaths(); this._overlay(); return; }
    }
    const c = this.clip(), tr = this.track();
    if (!c || !tr) return;
    // elegir el punto de una mano quieta
    if (this.pickPoint) {
      const hit = this.ray.intersectObjects(this.se.content.children, true)[0];
      if (hit) { c.point = hit.point.toArray().map(r2); this.pickPoint = false; this.commit('Punto de la mano'); this._drawPaths(); this.renderRight(); }
      return;
    }
    if (!this.addMode) return;
    const hit = this.ray.intersectObjects(this.se.content.children, true)[0];
    if (!hit) return;
    // el punto va justo donde se hace clic (en el terreno, una pared, un objeto…); luego R/F lo suben o bajan
    this._addPoint(hit.point.clone());
  }

  _addPoint(p) {
    const pts = this._pts(true);
    if (!pts) return;
    const at = this.pointIdx >= 0 && this.pointIdx < pts.length - 1 ? this.pointIdx + 1 : pts.length;
    pts.splice(at, 0, p.clone().sub(this._base(this.clip())).toArray().map(r2));
    this.pointIdx = at;
    this.commit('Añadir punto');
    this.apply();
    this._overlay();
    this._tracks();
    this.renderRight();
  }

  onKey(e) {
    if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
    const pts = this._pts();
    if (e.code === 'Space') { e.preventDefault(); this.togglePlay(); return; }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { this.addMode = false; this.renderRight(); this._overlay(); return; }
    if (!pts || this.pointIdx < 0 || !pts[this.pointIdx]) { if (e.code === 'Escape') { this.addMode = false; this.renderRight(); this._overlay(); } return; }
    if (e.code === 'KeyR' || e.code === 'KeyF') {
      // R sube, F baja (Shift: de metro en metro); el gizmo se mueve con el punto
      const st = e.shiftKey ? 1 : 0.25;
      pts[this.pointIdx][1] = r2(pts[this.pointIdx][1] + (e.code === 'KeyR' ? st : -st));
      clearTimeout(this._rfT); this._rfT = setTimeout(() => this.commit('Subir/bajar punto'), 400);
      this.apply(); this.renderRight();
    }
    if (e.code === 'Delete' || e.code === 'Backspace') { pts.splice(this.pointIdx, 1); this.pointIdx = Math.min(this.pointIdx, pts.length - 1); this.commit('Borrar punto'); this.apply(); this.renderRight(); }
    if (e.code === 'Escape') { this.addMode = false; this.pointIdx = -1; this._drawPaths(); this.renderRight(); this._overlay(); }
  }

  togglePlay() {
    if (this.t >= this.tl.duration - 0.01) this.t = 0;
    this.playing = !this.playing;
    this._toolbar();
  }

  // ---------- línea de tiempo (abajo) ----------
  _panel() {
    this.panel?.remove();
    // la línea de tiempo va en el panel 🎬 Historia si alguno lo muestra; si no, sobre la vista 3D
    const A = this.app.areas, docked = !!A?.shown('timeline');
    const host = docked ? A.node('timeline') : this.app.engine.container;
    if (docked) host.replaceChildren();
    this.panel = el('div', { class: 'cine-tl' + (docked ? ' docked' : '') });
    host.append(this.panel);
    this.bar = el('div', { class: 'cine-bar' });
    this.body = el('div', { class: 'cine-body' });
    this.panel.append(this.bar, this.body);
    this._toolbar();
    this._tracks();
    this.renderRight();
    this._overlay();
  }

  // barra de herramientas sobre la vista (como la de las carreteras)
  _overlay() {
    if (!this.open) return;
    const O = clear(this.app.overlay), tr = this.track();
    const adding = this.addMode;
    O.append(
      el('div', { class: 'tool-group' },
        button('🎥 Nueva cámara', () => this.newPath('camera'), 'small' + (adding && tr?.type === 'camera' ? ' active' : ''), 'Clic en el terreno para poner los puntos del camino de la cámara'),
        button('🚶 Camino de personaje', () => this.newPath('actor'), 'small' + (adding && tr?.type === 'actor' ? ' active' : '')),
        button('✋ Camino de mano', () => this.newPath('ik'), 'small' + (adding && tr?.type === 'ik' ? ' active' : ''))),
      ...(adding ? [el('div', { class: 'tool-group' }, button('✔ Terminar (Intro)', () => { this.addMode = false; this.renderRight(); this._overlay(); }, 'small primary'))] : []),
      el('div', { class: 'info' }, adding
        ? 'Clic en el terreno: añadir punto · R/F subir/bajar el punto (Shift: 1 m) · Supr borrar · Intro: terminar'
        : 'Clic en un camino: elegirlo · clic en un punto: moverlo con el gizmo · R/F subir/bajar (Shift: 1 m) · Supr borrar · Espacio: reproducir'));
  }

  // crea un camino nuevo y se empieza a poner puntos con clics (en una pista de ese tipo; si no hay, se crea)
  newPath(type) {
    const tl = this.tl;
    let tr = this.track();
    if (tr?.type !== type) tr = [...tl.tracks].reverse().find((x) => x.type === type);
    if (!tr) { tr = newTrack(type, type === 'ik' ? { limb: 'handR' } : {}); tl.tracks.push(tr); }
    // el clip va desde el momento actual; si ya hay otro ahí en esa pista, a continuación del último
    let start = Math.min(this.t, Math.max(0, tl.duration - 1));
    const busy = tr.clips.find((c) => start >= c.start && start < c.end);
    if (busy) start = Math.max(...tr.clips.map((c) => c.end));
    const len = !tr.clips.length && type === 'camera' && start === 0 ? tl.duration : 4;
    if (start + len > tl.duration) tl.duration = +(start + len).toFixed(1);
    const c = newClip(type, start, start + len, type === 'ik' ? { mode: 'path' } : {});
    tr.clips.push(c);
    this.sel = { track: tr.id, clip: c.id };
    this.pathKey = 'path'; this.pointIdx = -1; this.addMode = true; this.pickPoint = false;
    this.commit('Nuevo camino');
    this._toolbar(); this._tracks(); this.renderRight(); this._drawPaths(); this._overlay();
  }

  _toolbar() {
    const B = clear(this.bar), tl = this.tl;
    const add = select([['', '+ Añadir pista…'], ...Object.entries(TRACK_TYPES).map(([k, v]) => [k, v.icon + ' ' + v.name])], '', (v) => {
      if (!v) return;
      const tr = newTrack(v);
      tl.tracks.push(tr);
      this.sel = { track: tr.id, clip: null };
      this.commit('Nueva pista');
      this._tracks(); this.renderRight();
    });
    this.timeLbl = el('span', { class: 'cine-time' }, `${this.t.toFixed(2)} / ${tl.duration.toFixed(1)} s`);
    B.append(
      button('⏮', () => { this.t = 0; this.playing = false; this.apply(false); this._playhead(); this._toolbar(); }, 'small', 'Al principio'),
      button(this.playing ? '⏸' : '▶', () => this.togglePlay(), 'small primary', 'Espacio'),
      this.timeLbl,
      el('span', { class: 'hint' }, 'Duración'),
      num(tl.duration, (v) => { tl.duration = Math.max(0.5, v); this.commit('Duración'); this._tracks(); this._toolbar(); }, { step: 0.5, min: 0.5 }),
      add,
      button(this.camPreview ? '🎥 Viendo por la cámara' : '🎥 Ver por la cámara', () => { this.camPreview = !this.camPreview; this.apply(); this._toolbar(); }, 'small' + (this.camPreview ? ' active' : '')),
      el('span', { class: 'hint' }, 'Zoom'),
      slider(this.pps, (v) => { this.pps = v; this._tracks(); }, { min: 15, max: 200, step: 5 }),
      this._sayClips().length ? button('🗣 Voces para todos', async (e) => {
        const all = !!e?.shiftKey;
        if (await voiceMany(this.app, this._sayClips(), { all })) { this._tracks(); this._toolbar(); this.renderRight(); }
      }, 'small', 'Convierte a voz todos los subtítulos que aún no la tienen (Mayús+clic: rehacerlas todas)') : null,
      el('div', { class: 'spacer' }),
      this.storyEd.modeTabs(),
      button('▶ Probar en el juego', () => { this.storyEd.flush(); this.app.play({ cinematic: this.cin.id }); }, 'small primary'));
  }

  _tracks() {
    const Bd = clear(this.body), tl = this.tl, pps = this.pps;
    const W = Math.max(400, tl.duration * pps + 40);
    const names = el('div', { class: 'cine-names' }), lanes = el('div', { class: 'cine-lanes' });
    const inner = el('div', { class: 'cine-inner', style: { width: W + 'px' } });
    // regla con los segundos (clic o arrastrar: mover el tiempo)
    const ruler = el('div', { class: 'cine-ruler' });
    const step = pps < 30 ? 5 : pps < 70 ? 1 : 0.5;
    for (let s = 0; s <= tl.duration + 1e-6; s += step) ruler.append(el('span', { style: { left: s * pps + 'px' } }, Number.isInteger(s) ? s + 's' : ''));
    const scrub = (e) => { const r = inner.getBoundingClientRect(); this.t = Math.max(0, Math.min(tl.duration, (e.clientX - r.left) / pps)); this.apply(false); this._playhead(); };
    ruler.addEventListener('pointerdown', (e) => { scrub(e); const mv = (ev) => scrub(ev); const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); });
    inner.append(ruler);
    names.append(el('div', { class: 'cine-name head' }, 'Pistas'));
    for (const tr of tl.tracks) {
      const T = TRACK_TYPES[tr.type] || { icon: '?', color: '#888' };
      const nm = el('div', { class: 'cine-name' + (this.sel.track === tr.id && !this.sel.clip ? ' sel' : ''), title: 'Ajustes de la pista' },
        el('span', {}, `${T.icon} ${tr.name}${tr.target ? ' · ' + (tr.target === 'player' ? 'Jugador' : tr.target) : ''}`),
        button(tr.muted ? '🔇' : '👁', (e) => { e?.stopPropagation?.(); tr.muted = !tr.muted; this.commit('Pista'); this._tracks(); this.apply(); }, 'small', tr.muted ? 'Activar' : 'Silenciar'));
      nm.addEventListener('click', () => { this.sel = { track: tr.id, clip: null }; this.pointIdx = -1; this._tracks(); this.renderRight(); this._drawPaths(); });
      names.append(nm);
      const lane = el('div', { class: 'cine-lane' });
      lane.addEventListener('dblclick', (e) => {
        const r = inner.getBoundingClientRect(), s = Math.max(0, (e.clientX - r.left) / pps);
        const len = tr.type === 'event' ? 0.2 : tr.type === 'fade' ? 1 : 3;
        const c = newClip(tr.type, s, Math.min(tl.duration, s + len));
        if (tr.type === 'say' && tr.target) c.speaker = tr.target === 'player' ? 'Jugador' : tr.target;
        tr.clips.push(c);
        this.sel = { track: tr.id, clip: c.id }; this.pathKey = 'path'; this.pointIdx = -1;
        this.addMode = ['camera', 'actor', 'ik'].includes(tr.type);
        this.commit('Nuevo clip'); this._tracks(); this.renderRight(); this.apply();
      });
      for (const c of tr.clips) lane.append(this._clipEl(tr, c, T, inner));
      inner.append(lane);
    }
    this.head = el('div', { class: 'cine-head' });
    inner.append(this.head);
    lanes.append(inner);
    Bd.append(names, lanes);
    // mismo desplazamiento vertical en nombres y carriles
    lanes.addEventListener('scroll', () => { names.scrollTop = lanes.scrollTop; });
    this._playhead();
    if (!tl.tracks.length) lanes.append(el('div', { class: 'hint', style: { padding: '30px 12px' } }, 'Añade una pista arriba (+ Añadir pista) y haz doble clic en su carril para crear un clip en ese momento.'));
  }

  _clipEl(tr, c, T, inner) {
    const pps = this.pps, sel = c.id === this.sel.clip;
    const label = tr.type === 'say' ? `${c.speaker ? c.speaker + ': ' : ''}${c.text || ''}` : tr.type === 'anim' ? c.anim : tr.type === 'ik' ? IK_MODES[c.mode] || '' : tr.type === 'actor' ? `${c.anim || ''} · ${c.path?.length || 0} puntos` : tr.type === 'camera' ? `${c.path?.length || 0} puntos · ${LOOK_MODES[c.look?.mode] || ''}` : tr.type === 'event' ? `${c.actions?.length || 0} acciones` : tr.type === 'step' ? stepLabel(c.step) : `→ ${c.to}`;
    let vb = null;
    if (tr.type === 'say') {
      // 🗣 en cada subtítulo: convertirlo a voz (🔊 = ya tiene voz; clic para rehacerla)
      const has = !!soundOf(this.app, c.sound);
      vb = el('b', { class: 'clip-voice' + (has ? ' on' : ''), title: has ? 'Tiene voz · clic para rehacerla' : 'Convertir a voz' }, has ? '🔊' : '🗣');
      vb.addEventListener('pointerdown', (e) => e.stopPropagation());
      vb.addEventListener('click', async (e) => { e.stopPropagation(); this.sel = { track: tr.id, clip: c.id }; if (await voiceLine(this.app, c)) { this._tracks(); this.renderRight(); } });
    }
    const d = el('div', { class: 'cine-clip' + (sel ? ' sel' : ''), title: label, style: { left: c.start * pps + 'px', width: Math.max(8, (c.end - c.start) * pps) + 'px', background: T.color } },
      el('i', { class: 'h l' }), vb, el('span', {}, label), el('i', { class: 'h r' }));
    d.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const edge = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm';
      const x0 = e.clientX, s0 = c.start, e0 = c.end, dur = this.tl.duration;
      if (this.sel.clip !== c.id) { this.sel = { track: tr.id, clip: c.id }; this.pathKey = 'path'; this.pointIdx = -1; this.addMode = false; this.renderRight(); this._drawPaths(); }
      d.classList.add('sel');
      let moved = false;
      const mv = (ev) => {
        const ds = (ev.clientX - x0) / pps;
        if (Math.abs(ev.clientX - x0) > 2) moved = true;
        if (edge === 'l') c.start = r2(Math.max(0, Math.min(e0 - 0.1, s0 + ds)));
        else if (edge === 'r') c.end = r2(Math.min(dur, Math.max(s0 + 0.1, e0 + ds)));
        else { const len = e0 - s0; c.start = r2(Math.max(0, Math.min(dur - len, s0 + ds))); c.end = r2(c.start + len); }
        d.style.left = c.start * pps + 'px'; d.style.width = Math.max(8, (c.end - c.start) * pps) + 'px';
        this.apply(false);
      };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (moved) { this.commit('Mover clip'); this.renderRight(); } this._tracks(); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    return d;
  }

  // si la voz dura más que el subtítulo, se alarga el clip (y la cinemática si hace falta)
  _fitClip(c, dur) {
    const need = Math.round((dur + 0.25) * 100) / 100;
    if (c.end - c.start < need) {
      c.end = Math.round((c.start + need) * 100) / 100;
      if (c.end > this.tl.duration) this.tl.duration = Math.ceil(c.end);
    }
  }

  _sayClips() { return this.tl.tracks.filter((t) => t.type === 'say').flatMap((t) => t.clips); }

  // Música y efectos disponibles para los clips «sound» / «music» (los del proyecto + los integrados)
  soundOptions(kind = null) {
    const P = this.project;
    const custom = kind === 'sfx' ? (P.audio?.custom || []).map((c) => [c.name, '🎭 ' + c.name]) : [];
    const all = [...(P.sounds || []), ...BUILTIN_SOUNDS].filter((x) => !kind || x.kind === kind)
      .map((x) => [x.id, (x.kind === 'music' ? '🎼 ' : '🔊 ') + x.name]);
    return [['', '— Ninguno —'], ...custom, ...all];
  }

  // 🎵 soltar un sonido/música de la galería sobre la línea de tiempo (crea un clip «sound»/«music»)
  dropSound(sound, clientX) {
    if (!this.open || !this.body) return false;
    const tl = this.tl;
    const inner = this.body.querySelector('.cine-inner');
    if (!inner) return false;
    const r = inner.getBoundingClientRect();
    const t = Math.max(0, Math.min(tl.duration, (clientX - r.left) / this.pps));
    const kind = sound.kind === 'music' ? 'music' : 'sound';
    let tr = [...tl.tracks].reverse().find((x) => x.type === 'step');
    if (!tr) { tr = newTrack('step', { name: '🔊 Sonido y música' }); tl.tracks.push(tr); }
    const len = kind === 'music' ? 3 : 1;
    const c = newClip('step', t, Math.min(tl.duration, t + len), { step: { type: kind, name: sound.id } });
    tr.clips.push(c);
    this.sel = { track: tr.id, clip: c.id };
    this.commit('Añadir ' + (kind === 'music' ? 'música' : 'sonido') + ' de la galería');
    this._tracks(); this.renderRight(); this.apply();
    return true;
  }

  _playhead() {
    if (this.head) this.head.style.left = this.t * this.pps + 'px';
    if (this.timeLbl) this.timeLbl.textContent = `${this.t.toFixed(2)} / ${this.tl.duration.toFixed(1)} s`;
  }

  // ---------- inspector (derecha) ----------
  _actorOptions(withNone = false) {
    const P = this.project;
    const ents = P.entities.filter((e) => ['npc', 'prop', 'model', 'primitive', 'composite', 'vehicle', 'pickup', 'build'].includes(e.type) && e.name);
    return [...(withNone ? [['', '— nadie —']] : []), ['player', '🧍 Jugador'], ...ents.map((e) => [e.name, (e.type === 'npc' ? '🧑 ' : '📦 ') + e.name])];
  }

  _pathTools(label) {
    const pts = this._pts() || [];
    return [
      el('div', { class: 'section-title' }, label + ` (${pts.length} puntos)`),
      el('div', { class: 'btn-row' },
        button(this.addMode ? '✔ Terminar' : '＋ Añadir puntos', () => { this.addMode = !this.addMode; this.pickPoint = false; this.renderRight(); this._overlay(); }, 'small' + (this.addMode ? ' active' : '')),
        this.track()?.type === 'camera' ? button('📷 Punto = vista actual', () => this._addPoint(this.edCam.position.clone()), 'small', 'Añade la posición de la cámara del editor') : null,
        pts.length ? button('Borrar camino', () => { pts.length = 0; this.pointIdx = -1; this.commit('Borrar camino'); this.apply(); this.renderRight(); }, 'small danger') : null),
      this.pointIdx >= 0 && pts[this.pointIdx] ? row('Punto ' + (this.pointIdx + 1), vec3(pts[this.pointIdx], (v) => { pts[this.pointIdx] = v.map(r2); this.commit('Punto'); this.apply(); }, { step: 0.1 })) : null,
      hint('Como las carreteras: clic en el terreno (o en una pared, un objeto…) pone un punto justo ahí; R/F lo sube o baja (Shift: 1 m) y el gizmo lo mueve. Se insertan después del punto elegido. Supr lo borra. En el juego los caminos no se ven.'),
    ];
  }

  renderRight() {
    if (!this.open) return;
    const R = clear(this.app.right), tl = this.tl, tr = this.track(), c = this.clip();
    const commit = (l) => { this.commit(l); this._tracks(); this.apply(); };
    if (!tr) {
      R.append(section('🎞 Cinemática', help("**Cinemática**\nSección de configuración: Cinemática.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/cinematic-cinematica.gif"), hint('Elige una pista o un clip abajo. Doble clic en el carril de una pista crea un clip en ese momento; arrástralo para moverlo o por los bordes para alargarlo.'),
        hint('Tipos de pista: 🎥 cámara (camino + enfoque), 🚶 camino de un personaje, ✋ mano/pie/mirada con IK (sigue un camino, se queda en un punto o se agarra a otro personaje), 💃 animación, 💬 diálogo, 🌓 fundido, ⚡ acciones.'),
        hint('También se puede seguir usando la lista de pasos en { } JSON: los pasos y la línea de tiempo van a la vez.'),
        this.cin.pasosAntiguos?.length ? el('div', { class: 'btn-row' }, button('↩ Volver a la lista de pasos de antes', () => {
          if (!confirm('¿Deshacer la conversión? Se borra la línea de tiempo y vuelve la lista de pasos de antes.')) return;
          this.cin.steps = this.cin.pasosAntiguos; delete this.cin.pasosAntiguos; this.cin.timeline = { duration: 10, tracks: [] };
          this.sel = { track: null, clip: null }; this.commit('Volver a los pasos'); this.storyEd.setMode?.('code');
        }, 'small')) : null));
      return;
    }
    const T = TRACK_TYPES[tr.type];
    // ajustes de la pista
    const trackRows = [row('Nombre', text(tr.name, (v) => { tr.name = v; commit('Pista'); }))];
    if (['actor', 'anim', 'ik'].includes(tr.type)) trackRows.push(row('Personaje', select(this._actorOptions(), tr.target || 'player', (v) => { tr.target = v; commit('Pista'); this.renderRight(); })));
    if (tr.type === 'ik') trackRows.push(row('Parte', select(Object.entries(LIMBS), tr.limb || 'handR', (v) => { tr.limb = v; commit('Pista'); })));
    trackRows.push(el('div', { class: 'btn-row' },
      button('🗑 Borrar pista', () => { if (!confirm('¿Borrar la pista ' + tr.name + '?')) return; tl.tracks = tl.tracks.filter((x) => x !== tr); this.sel = { track: null, clip: null }; commit('Borrar pista'); this._tracks(); this.renderRight(); this._drawPaths(); }, 'small danger'),
      button('⬆', () => { const i = tl.tracks.indexOf(tr); if (i > 0) { tl.tracks.splice(i, 1); tl.tracks.splice(i - 1, 0, tr); commit('Orden'); } }, 'small', 'Subir'),
      button('⬇', () => { const i = tl.tracks.indexOf(tr); if (i < tl.tracks.length - 1) { tl.tracks.splice(i, 1); tl.tracks.splice(i + 1, 0, tr); commit('Orden'); } }, 'small', 'Bajar')));
    R.append(section(`${T.icon} Pista: ${T.name}`, help(`**${T.icon} Pista: ${T.name}**\nSección de configuración: ${T.icon} Pista: ${T.name}.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/cinematic-t-icon-pista-t-name.gif"), ...trackRows, !c ? hint('Doble clic en su carril (abajo) para crear un clip.') : null));
    if (!c) return;
    // ajustes del clip
    const rows = [
      row('Empieza (s)', num(c.start, (v) => { c.start = Math.max(0, Math.min(c.end - 0.1, v)); commit('Clip'); }, { step: 0.1 })),
      row('Termina (s)', num(c.end, (v) => { c.end = Math.min(tl.duration, Math.max(c.start + 0.1, v)); commit('Clip'); }, { step: 0.1 })),
    ];
    switch (tr.type) {
      case 'camera': {
        const L = (c.look ??= { mode: 'actor', target: 'player', offset: [0, 1.5, 0] });
        rows.push(
          row('Movimiento', select({ smooth: 'Suave', linear: 'Constante', in: 'Acelera', out: 'Frena' }, c.ease || 'smooth', (v) => { c.ease = v; commit('Cámara'); })),
          row('Zoom (FOV °)', slider(c.fov || 50, (v, d) => { c.fov = v; this.apply(false); if (d) commit('Zoom'); }, { min: 10, max: 100, step: 1 })),
          el('div', { class: 'btn-row' },
            button('Camino de la cámara', () => { this.pathKey = 'path'; this.pointIdx = -1; this._drawPaths(); this.renderRight(); }, 'small' + (this.pathKey === 'path' ? ' active' : '')),
            L.mode === 'path' ? button('Camino del enfoque', () => { this.pathKey = 'look'; this.pointIdx = -1; this._drawPaths(); this.renderRight(); }, 'small' + (this.pathKey === 'look' ? ' active' : '')) : null),
          ...this._pathTools(this.pathKey === 'look' ? 'Camino del enfoque' : 'Camino de la cámara'),
          row('Pegada a', select(this._actorOptions(true), c.rel || '', (v) => {
            // se cambian los puntos para que la cámara no salte
            const b0 = this._base(c, 'path'); c.rel = v || undefined; const b1 = this._base(c, 'path');
            c.path = (c.path || []).map((p) => [r2(p[0] + b0.x - b1.x), r2(p[1] + b0.y - b1.y), r2(p[2] + b0.z - b1.z)]);
            commit('Cámara pegada'); this.renderRight();
          })),
          hint('«Pegada a» un personaje: el camino de la cámara se mueve con él (como en una persecución).'),
          el('div', { class: 'section-title' }, 'Enfoque (hacia dónde mira)'),
          row('Mira a', select(Object.entries(LOOK_MODES), L.mode || 'actor', (v) => { L.mode = v; if (v !== 'path' && this.pathKey === 'look') this.pathKey = 'path'; commit('Enfoque'); this.renderRight(); })));
        if (L.mode === 'actor') rows.push(row('Personaje / objeto', select(this._actorOptions(), L.target || 'player', (v) => { L.target = v; commit('Enfoque'); })), row('Desplazamiento', vec3(L.offset || [0, 1.5, 0], (v) => { L.offset = v; commit('Enfoque'); }, { step: 0.1 })), hint('Sigue al personaje u objeto aunque se mueva (1,5 de altura = la cara).'));
        if (L.mode === 'point') rows.push(row('Punto', vec3(L.point || [0, 1, 0], (v) => { L.point = v; commit('Enfoque'); }, { step: 0.1 })), button('🎯 = centro de la vista actual', () => { const d = this.edCam.getWorldDirection(new V()); L.point = this.edCam.position.clone().addScaledVector(d, 10).toArray().map(r2); commit('Enfoque'); this.renderRight(); }, 'small'));
        if (L.mode === 'path') rows.push(hint('El enfoque recorre su propio camino a la vez que la cámara (pulsa «Camino del enfoque» para ponerle puntos).'));
        break;
      }
      case 'actor':
        rows.push(
          row('Animación', text(c.anim || 'walk', (v) => { c.anim = v; commit('Animación'); })),
          row('Al llegar', text(c.endAnim || 'idle', (v) => { c.endAnim = v; commit('Animación'); })),
          row('', check(c.ground !== false, (v) => { c.ground = v; commit('Suelo'); }, 'Pegado al suelo')),
          row('', check(c.face !== 'keep', (v) => { c.face = v ? 'path' : 'keep'; commit('Mirar'); }, 'Mira hacia donde camina')),
          ...this._pathTools('Camino'),
          hint('Tarda lo que dure el clip: alárgalo para que vaya más despacio. Animaciones: walk, run, idle, sit… (las de su modelo).'));
        break;
      case 'ik':
        rows.push(
          row('Hace', select(Object.entries(IK_MODES), c.mode || 'path', (v) => { c.mode = v; commit('IK'); this.renderRight(); })),
          row('Entra/sale (s)', num(c.blend ?? 0.4, (v) => { c.blend = Math.max(0, v); commit('IK'); }, { step: 0.1 })),
          row('', check(!!c.hold, (v) => { c.hold = v; commit('IK'); }, 'Se queda así al terminar (agarrado)')));
        if (c.mode === 'path') rows.push(...this._pathTools('Camino de la mano / pie'), hint('Ejemplo: andando junto a una pared, pon el camino sobre la pared a la altura de la mano: la mano la va tocando mientras camina.'));
        if (c.mode === 'point') rows.push(button(this.pickPoint ? '… clic en la vista' : '📍 Elegir el punto en la vista', () => { this.pickPoint = !this.pickPoint; this.addMode = false; this.renderRight(); }, 'small' + (this.pickPoint ? ' active' : '')), c.point ? row('Punto', vec3(c.point, (v) => { c.point = v; commit('IK'); }, { step: 0.05 })) : null);
        if (c.mode === 'attach') {
          const A = (c.attach ??= { target: '', bone: 'head', offset: [0, 0, 0.1] });
          rows.push(
            row('A quién', select(this._actorOptions(true), A.target || '', (v) => { A.target = v; commit('IK'); })),
            row('Dónde', select(Object.entries(ATTACH_BONES), A.bone || 'head', (v) => { A.bone = v; commit('IK'); })),
            row('Desplazamiento', vec3(A.offset || [0, 0, 0], (v) => { A.offset = v; commit('IK'); }, { step: 0.02 })),
            hint('La mano va pegada a esa parte del otro personaje y le sigue si se mueve. Ejemplo: la abuela coge los mofletes del nieto → Mano derecha, a «Nieto», Cabeza, desplazamiento [0.08, -0.05, 0.08] (y otra pista con la mano izquierda en -0.08).'));
        }
        break;
      case 'anim':
        rows.push(row('Animación', text(c.anim || 'idle', (v) => { c.anim = v; commit('Animación'); })), row('', check(!!c.once, (v) => { c.once = v; commit('Animación'); }, 'Una vez (y vuelve)')));
        break;
      case 'say':
        rows.push(row('Quién', text(c.speaker || '', (v) => { c.speaker = v; commit('Diálogo'); this.renderRight(); })), row('Texto', textarea(c.text || '', (v) => { c.text = v; commit('Diálogo'); this.renderRight(); }, { rows: 3 })), row('Animación', text(c.anim || '', (v) => { c.anim = v || undefined; commit('Diálogo'); })), hint('Se ve el subtítulo lo que dure el clip.'),
          el('div', { class: 'voice-box' }, el('b', {}, '🗣 Voz'),
            voiceButtons(this.app, c, { onChange: () => { this._tracks(); this.renderRight(); } }),
            voiceSettings(this.app, c.speaker || '', { onChange: () => this.renderRight() })));
        break;
      case 'fade':
        rows.push(row('Hasta', slider(c.to ?? 1, (v, d) => { c.to = v; if (d) commit('Fundido'); }, { min: 0, max: 1, step: 0.05 })), row('Color', el('input', { type: 'color', value: c.color || '#000000', onchange: (e) => { c.color = e.target.value; commit('Fundido'); } })), hint('1 = pantalla de ese color, 0 = se ve todo.'));
        break;
      case 'step': {
        const st = (c.step ??= { type: 'title' });
        const setT = (k) => (v) => { st[k] = v; commit('Paso'); };
        rows.push(row('Qué hace', select(Object.entries(STEP_KINDS), st.type, (v) => { c.step = { type: v }; commit('Paso'); this.renderRight(); })));
        if (st.type === 'title') rows.push(row('Título', text(st.text || '', setT('text'))), row('Debajo', text(st.sub || '', setT('sub'))), hint('Se ve lo que dure el clip.'));
        else if (st.type === 'sound' || st.type === 'music') rows.push(row(st.type === 'music' ? 'Música' : 'Sonido', searchSelect(this.soundOptions(st.type === 'music' ? 'music' : 'sfx'), st.name || '', setT('name'))), st.type === 'music' ? hint('Vacío = parar la música.') : hint('Elige un sonido del proyecto o uno integrado.'));
        else if (st.type === 'shake') rows.push(row('Fuerza', slider(st.strength ?? 0.25, (v, d) => { st.strength = v; if (d) commit('Temblor'); }, { min: 0.01, max: 1, step: 0.01 })), hint('Tiembla lo que dure el clip.'));
        else if (st.type === 'letterbox') rows.push(row('', check(st.on !== false, (v) => { st.on = v; commit('Bandas'); }, 'Bandas negras arriba y abajo')));
        else if (st.type === 'wait') rows.push(hint('No hace nada: deja pasar el tiempo.'));
        else {
          const area = textarea(JSON.stringify(st, null, 1), (v) => { try { c.step = JSON.parse(v); commit('Paso'); } catch { this.app.toast('JSON no válido'); } }, { rows: 7 });
          rows.push(row('Datos', area), hint(st.type === 'choice' ? 'La cinemática se para hasta que el jugador responde.' : 'La cinemática espera a que terminen las acciones.'));
        }
        break;
      }
      case 'event': {
        const area = textarea(JSON.stringify(c.actions || [], null, 1), (v) => { try { c.actions = JSON.parse(v); commit('Acciones'); } catch { this.app.toast('JSON no válido'); } }, { rows: 6 });
        rows.push(row('Acciones', area), hint('Acciones de la historia, p. ej. [{ "do": "sound", "name": "puerta" }, { "do": "setFlag", "name": "visto" }].'));
        break;
      }
    }
    rows.push(el('div', { class: 'btn-row' },
      button('Duplicar', () => { const k = JSON.parse(JSON.stringify(c)); k.id = newClip(tr.type, 0, 1).id; const len = c.end - c.start; k.start = Math.min(tl.duration - len, c.end); k.end = k.start + len; tr.clips.push(k); this.sel.clip = k.id; commit('Duplicar clip'); this.renderRight(); }, 'small'),
      button('🗑 Borrar clip', () => { tr.clips = tr.clips.filter((x) => x !== c); this.sel.clip = null; commit('Borrar clip'); this.renderRight(); this._drawPaths(); }, 'small danger')));
    R.append(section(`Clip de ${T.name.toLowerCase()}`, help(`**Clip de ${T.name.toLowerCase()}**\nSección de configuración: Clip de ${T.name.toLowerCase()}.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/cinematic-clip-de-t-name-tolowercase.gif"), ...rows));
  }
}
