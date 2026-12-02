// Túneles del editor de mapas: funcionan como los caminos.
// Lista de túneles, puntos que se arrastran con el ratón, R/F suben y bajan el punto, Supr lo borra,
// los puntos se pegan a los de otros túneles (cruces y uniones) y si dos extremos se tocan se unen en uno.
import * as THREE from 'three';
import { el, section, row, button, text, slider, check, hint, vec3, help } from '../ui/ui.js';
import { round, uid } from '../engine/utils.js';

const FLOOR = 0.55;   // el suelo del túnel está a r·0.55 por debajo de su eje

export function tunnelsOf(world) {
  world.caves ??= { ops: [], tunnels: [] };
  const list = (world.caves.tunnels ??= []);
  list.forEach((t, i) => { t.id ??= uid('tun'); t.name ??= 'Túnel ' + (i + 1); t.r ??= 1.6; t.pts ??= []; });
  return list;
}

export const TunnelTool = {
  get tunnelSel() { return tunnelsOf(this.world).find((t) => t.id === this.tunnelId) || null; },

  // ---------- puntos en la vista ----------
  refreshTunnelHandles() {
    const G = (this.tunnelHandles ??= new THREE.Group());
    if (!G.parent) this.scene.add(G);
    for (const c of [...G.children]) { G.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
    if (!this.active || this.tool !== 'cave' || this.caveMode !== 'tunnel') return;
    for (const t of tunnelsOf(this.world)) {
      const sel = t.id === this.tunnelId;
      const pts = t.pts.map((a) => new THREE.Vector3(...a));
      if (pts.length > 1) {
        const curve = pts.length > 2 && t.smooth !== false ? new THREE.CatmullRomCurve3(pts).getPoints(pts.length * 8) : pts;
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve), new THREE.LineBasicMaterial({ color: sel ? 0xffb020 : 0x8a93a3, depthTest: false, transparent: true, opacity: sel ? 1 : 0.6 }));
        l.renderOrder = 19; G.add(l);
      }
      if (!sel) continue;
      pts.forEach((v, i) => {
        const on = i === this.tPointIdx;
        const m = new THREE.Mesh(new THREE.SphereGeometry(on ? 0.45 : 0.32, 16, 12), new THREE.MeshBasicMaterial({ color: on ? 0xffb020 : 0xffffff, depthTest: false }));
        m.position.copy(v); m.renderOrder = 21; m.userData.tPoint = i; G.add(m);
        // aro del tamaño del túnel y línea hasta el terreno (para ver la profundidad)
        const ring = new THREE.Mesh(new THREE.TorusGeometry(t.r, 0.03, 6, 40), new THREE.MeshBasicMaterial({ color: on ? 0xffb020 : 0xffffff, depthTest: false, transparent: true, opacity: 0.45 }));
        const nb = pts[Math.min(pts.length - 1, i + 1)], pb = pts[Math.max(0, i - 1)];
        const dir = nb.clone().sub(pb); dir.y = 0;
        if (dir.lengthSq() > 1e-6) ring.lookAt(dir.normalize()); else ring.rotation.y = Math.PI / 2;
        ring.position.copy(v); ring.renderOrder = 20; G.add(ring);
        const g = this.terrain.heightAt(v.x, v.z);
        if (isFinite(g) && Math.abs(g - v.y) > 0.4) {
          const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v, new THREE.Vector3(v.x, g, v.z)]), new THREE.LineDashedMaterial({ color: 0xffb020, dashSize: 0.3, gapSize: 0.2, depthTest: false }));
          ln.computeLineDistances(); ln.renderOrder = 20; G.add(ln);
        }
      });
    }
  },

  tunnelRay(e) { const r = new THREE.Raycaster(); r.setFromCamera(this.app.engine.pointer(e), this.camera); return r; },
  tunnelGroundHit(ray) { return ray.intersectObjects([...this.terrain.meshes, ...(this.terrain.caves?.meshes || [])], false)[0] || null; },

  // punto de otro túnel donde pegarse (Alt = no pegar)
  tunnelSnap(x, y, z, skipId, e) {
    if (e?.altKey) return null;
    let best = null;
    for (const t of tunnelsOf(this.world)) {
      if (t.id === skipId) continue;
      t.pts.forEach((p, i) => {
        const d = Math.hypot(p[0] - x, p[2] - z);
        if (d < Math.max(1.3, t.r) && Math.abs(p[1] - y) < t.r * 3 && (!best || d < best.d)) best = { d, t, i, end: i === 0 || i === t.pts.length - 1, p };
      });
    }
    return best;
  },

  showTunnelSnap(s) {
    this.snapMarker.visible = !!s;
    if (s) { this.snapMarker.position.set(s.p[0], s.p[1] + 0.3, s.p[2]); this.snapMarker.material.color.set(s.end ? 0x33d17a : 0x4fd1ff); }
  },

  tunnelDown(e) {
    const ray = this.tunnelRay(e);
    const G = this.tunnelHandles;
    const h = G && ray.intersectObjects(G.children.filter((c) => c.isMesh && c.userData.tPoint !== undefined), false)[0];
    if (h) {
      this.tPointIdx = h.object.userData.tPoint;
      this.dragTunnel = true; this.dragMoved = false; this.orbit.enabled = false;
      this.refreshTunnelHandles(); this.renderLeft();
      return;
    }
    const hit = this.tunnelGroundHit(ray);
    const t = this.tunnelSel;
    if (this.tunnelDrawing && t) {
      if (!hit) return;
      const y = (this.tunnelY !== null ? this.tunnelY : hit.point.y) + t.r * FLOOR;
      const s = this.tunnelSnap(hit.point.x, y, hit.point.z, t.id, e);
      // primer punto sobre el extremo de otro túnel: se sigue ese túnel
      if (s?.end && !t.pts.length) {
        if (s.i === 0) s.t.pts.reverse();
        this.world.caves.tunnels = tunnelsOf(this.world).filter((x) => x !== t);
        this.tunnelId = s.t.id; this.tPointIdx = s.t.pts.length - 1;
        this.app.commit('Continuar túnel'); this.app.toast(`Continuando «${s.t.name}»`);
        this.showTunnelSnap(null); this.refreshTunnelHandles(); this.renderLeft();
        return;
      }
      t.pts.push(s ? [...s.p] : [round(hit.point.x, 2), round(y, 2), round(hit.point.z, 2)]);
      this.tPointIdx = t.pts.length - 1;
      this.app.commit(s ? 'Unir túnel con ' + s.t.name : 'Añadir punto al túnel');
      if (s) this.app.toast(s.end ? `Unido al extremo de «${s.t.name}»` : `Cruce con «${s.t.name}»`);
      this.showTunnelSnap(null);
      if (s?.end && t.pts.length > 1 && this.tryMergeTunnel()) return;
      if (t.pts.length > 1) this.needsCaves = true;
      this.refreshTunnelHandles(); this.renderLeft();
      return;
    }
    // elegir un túnel haciendo clic cerca de él
    if (!hit) return;
    let best = null;
    for (const tt of tunnelsOf(this.world)) {
      for (let i = 0; i < tt.pts.length; i++) {
        const a = new THREE.Vector3(...tt.pts[i]), b = new THREE.Vector3(...tt.pts[Math.min(i + 1, tt.pts.length - 1)]);
        const d = new THREE.Line3(a, b).closestPointToPoint(hit.point, true, new THREE.Vector3()).distanceTo(hit.point);
        if (d < tt.r + 1.2 && (!best || d < best.d)) best = { d, tt };
      }
    }
    if (best) { this.tunnelId = best.tt.id; this.tPointIdx = -1; this.refreshTunnelHandles(); this.renderLeft(); }
  },

  tunnelMove(e) {
    const t = this.tunnelSel;
    if (!this.dragTunnel || !t || this.tPointIdx < 0) {
      if (this.tunnelDrawing && t && !this.pointers?.size) {
        const hit = this.tunnelGroundHit(this.tunnelRay(e));
        this.showTunnelSnap(hit ? this.tunnelSnap(hit.point.x, (this.tunnelY ?? hit.point.y) + t.r * FLOOR, hit.point.z, t.id, e) : null);
      }
      return;
    }
    const hit = this.tunnelGroundHit(this.tunnelRay(e));
    if (!hit) return;
    const pt = t.pts[this.tPointIdx];
    const s = this.tunnelSnap(hit.point.x, pt[1], hit.point.z, t.id, e);
    this.showTunnelSnap(s);
    if (s) { pt[0] = s.p[0]; pt[1] = s.p[1]; pt[2] = s.p[2]; } else { pt[0] = round(hit.point.x, 2); pt[2] = round(hit.point.z, 2); }
    this.dragMoved = true;
    this.refreshTunnelHandles();
  },

  tunnelUp() {
    if (!this.dragTunnel) return false;
    this.dragTunnel = false; this.orbit.enabled = true; this.snapMarker.visible = false;
    if (this.dragMoved) {
      this.app.commit('Mover punto del túnel');
      if (!this.tryMergeTunnel()) { this.needsCaves = true; this.renderLeft(); }
    }
    return true;
  },

  // dos túneles cuyos extremos coinciden se convierten en uno
  tryMergeTunnel() {
    const t = this.tunnelSel;
    if (!t || t.pts.length < 2) return false;
    const first = this.tPointIdx === 0, last = this.tPointIdx === t.pts.length - 1;
    if (!first && !last) return false;
    const pt = t.pts[this.tPointIdx];
    const same = (a) => Math.hypot(a[0] - pt[0], a[1] - pt[1], a[2] - pt[2]) < 0.05;
    const other = tunnelsOf(this.world).find((q) => q.id !== t.id && q.pts.length > 1 && (same(q.pts[0]) || same(q.pts[q.pts.length - 1])));
    if (!other) return false;
    if (first) t.pts.reverse();
    const rest = same(other.pts[0]) ? other.pts.slice(1) : other.pts.slice(0, -1).reverse();
    t.pts.push(...rest.map((a) => [...a]));
    this.world.caves.tunnels = tunnelsOf(this.world).filter((q) => q !== other);
    this.tPointIdx = -1; this.tunnelDrawing = false;
    this.app.commit('Unir túneles'); this.app.toast(`Unido con «${other.name}»`);
    this.needsCaves = true; this.refreshTunnelHandles(); this.renderLeft();
    return true;
  },

  moveTunnelPointY(dy) {
    const t = this.tunnelSel;
    if (!t || this.tPointIdx < 0) return;
    t.pts[this.tPointIdx][1] = round(t.pts[this.tPointIdx][1] + dy, 2);
    this.app.commit('Altura del punto del túnel');
    this.needsCaves = true; this.refreshTunnelHandles(); this.renderLeft();
  },

  deleteTunnelPoint() {
    const t = this.tunnelSel;
    if (!t || this.tPointIdx < 0) return;
    t.pts.splice(this.tPointIdx, 1);
    this.tPointIdx = Math.min(this.tPointIdx, t.pts.length - 1);
    this.app.commit('Borrar punto del túnel');
    this.needsCaves = true; this.refreshTunnelHandles(); this.renderLeft();
  },

  newTunnel(from = null) {
    const list = tunnelsOf(this.world);
    let n = list.length + 1;
    while (list.some((x) => x.name === 'Túnel ' + n)) n++;
    const t = { id: uid('tun'), name: 'Túnel ' + n, r: round(this.tunnelR, 2), smooth: true, pts: from ? [[...from]] : [] };
    list.push(t);
    this.tunnelId = t.id; this.tPointIdx = from ? 0 : -1; this.tunnelDrawing = true;
    this.app.commit(from ? 'Desvío de túnel' : 'Nuevo túnel');
    this.refreshTunnelHandles(); this.renderLeft();
  },

  tunnelKey(e) {
    if (this.tool !== 'cave' || this.caveMode !== 'tunnel' || e.ctrlKey || e.altKey) return false;
    if (e.code === 'Enter' || e.code === 'Escape') { this.tunnelDrawing = false; this.showTunnelSnap(null); this.renderLeft(); return true; }
    if (e.code === 'KeyR' || e.code === 'PageUp') { this.moveTunnelPointY(0.5); return true; }
    if (e.code === 'KeyF' || e.code === 'PageDown') { this.moveTunnelPointY(-0.5); return true; }
    if (e.code === 'Delete' || (e.code === 'Backspace' && this.tunnelDrawing)) { this.deleteTunnelPoint(); return true; }
    return false;
  },

  // ---------- panel ----------
  renderTunnelPanel() {
    const W = this.world, out = [];
    const list = el('div', { class: 'list', style: { maxHeight: '180px' } });
    for (const t of tunnelsOf(W)) {
      list.append(el('div', { class: 'list-item' + (t.id === this.tunnelId ? ' active' : ''), onclick: () => { this.tunnelId = t.id; this.tPointIdx = -1; this.tunnelDrawing = false; this.refreshTunnelHandles(); this.renderLeft(); } },
        el('span', { class: 'li-icon' }, '🚇'), el('span', { class: 'li-label' }, t.name), el('span', { class: 'tag' }, t.pts.length + ' pts')));
    }
    out.push(section('🚇 Túneles del mapa', help("**Túneles del mapa**\nSección de configuración: Túneles del mapa.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/tunneltool-tuneles-del-mapa.gif"), list.children.length ? list : hint('Todavía no hay túneles.'),
      row('Radio nuevo (m)', slider(this.tunnelR, (v) => { this.tunnelR = v; }, { min: 0.8, max: 6, step: 0.1 })),
      button('+ Nuevo túnel', () => this.newTunnel(), 'primary block'),
      this.tunnelY === null
        ? el('div', { class: 'btn-row' }, button('🎯 Seleccionar altura', () => this.startPick('Altura del suelo de los puntos nuevos', (y) => { this.tunnelY = y; }), 'small', 'Por defecto cada punto va a la altura donde haces clic'))
        : this.heightRow('Suelo puntos nuevos (m)', this.tunnelY, (v) => { this.tunnelY = v; this.renderLeft(); }, { allowNone: true }),
      hint('Crea el túnel y haz clic en la entrada, en los puntos intermedios y en la salida. Enter o Esc para terminar. Arrastra los puntos para moverlos; R/F los suben y bajan.'),
      hint('Uniones: los puntos se pegan a los de otros túneles (círculo verde = extremo, azul = punto intermedio): así se hacen cruces y galerías. Si un extremo toca el de otro túnel, se unen en uno. Alt para no pegar.')));

    const t = this.tunnelSel;
    if (!t) return out;
    const upd = (label, panel = false) => { this.app.commit(label); this.needsCaves = true; this.refreshTunnelHandles(); if (panel) this.renderLeft(); };
    out.push(section(this.tunnelDrawing ? '✏️ Dibujando: clic para añadir puntos' : 'Túnel seleccionado',
      row('Nombre', text(t.name, (v) => { t.name = v; this.app.commit('Nombre del túnel'); this.renderLeft(); })),
      row('Radio (m)', slider(t.r, (v, d) => {
        // el suelo se queda donde estaba
        const dr = v - t.r; for (const p of t.pts) p[1] = round(p[1] + dr * FLOOR, 2); t.r = v;
        if (d) upd('Radio del túnel'); else this.refreshTunnelHandles();
      }, { min: 0.8, max: 6, step: 0.1 })),
      row('', check(t.smooth !== false, (v) => { t.smooth = v; upd('Curvas del túnel'); }, 'Curvas suaves')),
      el('div', { class: 'btn-row' },
        button(this.tunnelDrawing ? '■ Terminar' : '✏️ Añadir puntos', () => { this.tunnelDrawing = !this.tunnelDrawing; this.renderLeft(); }, this.tunnelDrawing ? 'active small' : 'small'),
        button('Invertir', () => { t.pts.reverse(); upd('Invertir túnel'); }, 'small'),
        button('Borrar túnel', () => {
          W.caves.tunnels = tunnelsOf(W).filter((x) => x !== t); this.tunnelId = null; this.tunnelDrawing = false; this.tPointIdx = -1;
          upd('Borrar túnel', true);
        }, 'small danger'))));

    const pt = t.pts[this.tPointIdx];
    if (pt) {
      const floor = round(pt[1] - t.r * FLOOR, 2);
      out.push(section(`Punto ${this.tPointIdx + 1} de ${t.pts.length}`, help(`**Punto ${this.tPointIdx + 1} de ${t.pts.length}**\nSección de configuración: Punto ${this.tPointIdx + 1} de ${t.pts.length}.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/tunneltool-punto-this-tpointidx-1-de-t-pts-length.gif"),
        this.heightRow('Suelo (m)', floor, (v) => { pt[1] = round(v + t.r * FLOOR, 2); upd('Altura del punto del túnel', true); }),
        row('Posición', vec3(pt, (v) => { t.pts[this.tPointIdx] = v; upd('Mover punto del túnel', true); }, { step: 0.5 })),
        el('div', { class: 'btn-row' },
          button('⬆ Subir (R)', () => this.moveTunnelPointY(0.5), 'small'),
          button('⬇ Bajar (F)', () => this.moveTunnelPointY(-0.5), 'small'),
          button('A ras de suelo', () => { const g = this.terrain.heightAt(pt[0], pt[2]); if (isFinite(g)) { pt[1] = round(g + t.r * FLOOR, 2); upd('Punto a ras de suelo', true); } }, 'small'),
          button('Borrar (Supr)', () => this.deleteTunnelPoint(), 'small danger')),
        button('↳ Nuevo túnel desde este punto (galería)', () => this.newTunnel(pt), 'block'),
        hint('Arrastra los puntos en la vista para moverlos (se pegan a otros túneles).')));
    }
    return out;
  },
};

export function installTunnelTool(proto) {
  for (const k of Object.getOwnPropertyNames(TunnelTool)) {
    const d = Object.getOwnPropertyDescriptor(TunnelTool, k);
    Object.defineProperty(proto, k, d);
  }
}
