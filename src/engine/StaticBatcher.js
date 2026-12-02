// Dibujo por lotes de los objetos del mundo (casas, muros, árboles, rocas…).
//
// Cada objeto tiene sus propias mallas y su propio material (se clonan al crearlo para poder teñirlo),
// así que la tarjeta gráfica los dibujaba uno a uno: cientos de llamadas por fotograma.
// Aquí las mallas que se ven igual (mismo tipo de material, color, texturas, sombras y forma de los datos)
// se juntan en un THREE.BatchedMesh: una sola llamada por grupo.
//
// Las mallas originales NO se borran: siguen en la escena para la física, los disparos, los micro-códigos
// y para romperse. Solo dejan de dibujarse por su cuenta (visible = false + userData.egdBatched).
// Cada fotograma se copia al lote su posición y si se ven (si un objeto se mueve, se oculta por distancia,
// se rompe o se borra, el lote lo refleja). Un objeto que cambia de aspecto (al recibir un golpe) sale del lote.
import * as THREE from 'three';

const BATCH_TYPES = new Set(['build', 'prop', 'primitive']);
const MATS = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshLambertMaterial', 'MeshPhongMaterial', 'MeshBasicMaterial', 'MeshToonMaterial']);
const MIN_GROUP = 2;           // un grupo de una sola malla no ahorra nada
const MAX_VERTS = 1 << 20;     // un lote no pasa de ~1 millón de vértices (si no, se parte)

const texKey = (t) => (t ? t.uuid : '-');
function materialKey(m) {
  const c = (x) => (x?.isColor ? x.getHexString() : '-');
  return [
    m.type, c(m.color), c(m.emissive), m.emissiveIntensity ?? '-', m.roughness ?? '-', m.metalness ?? '-',
    texKey(m.map), texKey(m.normalMap), texKey(m.roughnessMap), texKey(m.metalnessMap), texKey(m.emissiveMap), texKey(m.aoMap),
    m.vertexColors ? 'vc' : '', m.flatShading ? 'flat' : '', m.side, m.alphaTest, m.opacity, m.fog ? 'f' : '',
    m.envMapIntensity ?? '-', m.wireframe ? 'w' : '', m.customProgramCacheKey?.() || '', m.onBeforeCompile?.toString().length || 0,
    JSON.stringify(m.defines || {}), m.userData?.wetPatched ? 'wet' : '',
  ].join('|');
}
function geometryKey(g) {
  const a = Object.keys(g.attributes).sort().map((k) => {
    const at = g.attributes[k];
    return `${k}:${at.itemSize}:${at.normalized ? 1 : 0}:${at.array?.constructor?.name}`;
  }).join(',');
  return a + (g.index ? '|i' : '|n') + (Object.keys(g.morphAttributes || {}).length ? '|morph' : '');
}

function eligibleMesh(o) {
  if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh) return false;
  if (!o.visible || o.userData.noBatch || o.userData.egdBatched || o.userData.egdSeen || o.userData.egdLods) return false;   // con LOD cambia de malla: va aparte
  if (Array.isArray(o.material) || !o.material || !MATS.has(o.material.type)) return false;
  const m = o.material;
  // Los decales de pintura son transparentes, pero son miles de trocitos casi planos
  // pegados al muro: se agrupan igual (cada capa de pintura es su propio material, así
  // que dentro del lote no hay mezclas raras de transparencia).
  const decal = o.userData.paintDecal === true;
  if (!decal && (m.transparent || m.opacity < 1)) return false;
  if (m.visible === false) return false;
  const g = o.geometry;
  // los «grupos» de la geometría no cuentan: con un solo material three.js ya dibuja la geometría entera
  if (!g?.attributes?.position || Object.keys(g.morphAttributes || {}).length) return false;
  if (g.drawRange && (g.drawRange.start !== 0 || (g.drawRange.count !== Infinity && g.drawRange.count < (g.index ? g.index.count : g.attributes.position.count)))) return false;
  if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;   // espejos, reflejos…
  if (o.customDepthMaterial || o.customDistanceMaterial) return false;
  return true;
}

export class StaticBatcher {
  constructor(scene, { types = null } = {}) {
    this.scene = scene;
    this.types = new Set(types || BATCH_TYPES);
    this.groups = new Map();   // clave → { key, material, cast, receive, items: [], batch, dirty }
    this.byObject = new Map(); // objeto raíz de la entidad → [items]
    this.root = new THREE.Group();
    this.root.name = 'Lotes (dibujo agrupado)';
    scene.add(this.root);
    this.enabled = true;
    this._scanT = 0;
    this._scans = 0;
  }

  // Busca mallas nuevas en las entidades (los modelos se cargan poco a poco, por eso se repite)
  scan(handles) {
    if (!this.enabled) return;
    const touched = new Set();
    for (const h of handles) {
      if (h.destroyed || !this.types.has(h.type) || h.body || h.data?.noBatch) continue;
      const obj = h.object;
      if (!obj?.parent || obj.userData.noBatchAgain) continue;
      obj.updateMatrixWorld(true);
      obj.traverse((o) => {
        if (!eligibleMesh(o)) return;
        // las mallas de un objeto oculto (por distancia o por el juego) también se agrupan: el lote las sigue
        let key = materialKey(o.material) + '#' + geometryKey(o.geometry) + '#' + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
        const geoVerts = o.geometry.attributes.position.count;
        let g = this.groups.get(key);
        // si el lote ya va lleno se abre otra tanda con el mismo aspecto (§2, §3…)
        if (g && g.verts + geoVerts > MAX_VERTS) {
          for (let i = 2; ; i++) {
            const k = key + '§' + i;
            const g2 = this.groups.get(k);
            if (!g2) { g = { key: k, material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder || 0, verts: 0, items: [], batch: null, dirty: true }; this.groups.set(k, g); key = k; break; }
            if (g2.verts + geoVerts <= MAX_VERTS) { g = g2; break; }
          }
        }
        if (!g) { g = { key, material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder || 0, verts: 0, items: [], batch: null, dirty: true }; this.groups.set(key, g); }
        g.verts += geoVerts;
        o.userData.egdSeen = true;
        const it = { mesh: o, owner: obj, handle: h, group: g, id: -1, geoId: -1, mat: new THREE.Matrix4(), vis: null };
        g.items.push(it);
        g.dirty = true;
        touched.add(g);
        let list = this.byObject.get(obj);
        if (!list) this.byObject.set(obj, (list = []));
        list.push(it);
      });
    }
    for (const g of touched) if (g.items.length >= MIN_GROUP) this._rebuild(g);
  }

  _rebuild(g) {
    // vértices e índices que hacen falta (las geometrías iguales se comparten dentro del lote)
    const geos = new Map();
    let verts = 0, idx = 0;
    const live = g.items.filter((it) => !it.released && it.mesh.parent);
    for (const it of live) {
      const geo = it.mesh.geometry;
      if (geos.has(geo)) continue;
      geos.set(geo, -1);
      verts += geo.attributes.position.count;
      idx += geo.index ? geo.index.count : 0;
    }
    if (live.length < MIN_GROUP || verts > MAX_VERTS) {
      // no compensa (o es demasiado grande para un lote): se dibujan como antes
      for (const it of live) this._restore(it);
      g.items = [];
      if (g.batch) { g.batch.removeFromParent(); g.batch.dispose(); g.batch = null; }
      return;
    }
    if (g.batch) { g.batch.removeFromParent(); g.batch.dispose(); }
    const b = new THREE.BatchedMesh(live.length, verts, Math.max(idx, 1), g.material);
    b.name = 'Lote';
    b.castShadow = g.cast;
    b.receiveShadow = g.receive;
    b.renderOrder = g.order || 0;   // los decales de pintura van después de los muros
    b.frustumCulled = false;          // cada objeto del lote se recorta por su cuenta
    b.perObjectFrustumCulled = true;
    b.sortObjects = true;
    b.userData.noAO = false;
    for (const [geo] of geos) geos.set(geo, b.addGeometry(geo));
    for (const it of live) {
      it.geoId = geos.get(it.mesh.geometry);
      it.id = b.addInstance(it.geoId);
      it.mesh.updateWorldMatrix(true, false);
      it.mat.copy(it.mesh.matrixWorld);
      b.setMatrixAt(it.id, it.mat);
      it.vis = null;
      // la original deja de dibujarse (sigue para colisiones, disparos y micro-códigos)
      if (!it.mesh.userData.egdBatched) { it.mesh.userData.egdBatched = true; it.mesh.visible = false; }
    }
    g.items = live;
    g.batch = b;
    g.dirty = false;
    this.root.add(b);
  }

  _restore(it) {
    if (it.mesh.userData.egdBatched) { it.mesh.visible = true; delete it.mesh.userData.egdBatched; }
    delete it.mesh.userData.egdSeen;
    it.released = true;
  }

  // Un objeto cambia de geometría (p. ej. un suelo recortado por un muro): se
  // reconstruyen solo los lotes a los que pertenece.
  rebuildObject(obj) {
    const list = this.byObject.get(obj);
    if (!list?.length) return;
    const groups = new Set();
    for (const it of list) groups.add(it.group);
    for (const g of groups) this._rebuild(g);
  }

  // Un objeto sale de los lotes y vuelve a dibujarse solo (p. ej. cuando cambia de color al recibir un golpe)
  release(obj) {
    const list = this.byObject.get(obj);
    if (!list) return;
    this.byObject.delete(obj);
    const groups = new Set();
    for (const it of list) {
      if (it.id >= 0 && it.group.batch) { try { it.group.batch.setVisibleAt(it.id, false); } catch { /* ya no está */ } }
      this._restore(it);
      groups.add(it.group);
    }
    for (const g of groups) g.items = g.items.filter((it) => !it.released);
    obj.userData.noBatchAgain = true;
  }

  // ¿se ve? (la malla está oculta a propósito, así que se mira el resto de la cadena hasta la escena)
  _visible(it) {
    if (!it.mesh.parent) return false;
    for (let p = it.mesh.parent; p; p = p.parent) {
      if (p === this.scene) return true;
      if (p.visible === false) return false;
    }
    return false;   // ya no está en la escena (borrado o roto)
  }

  // Cada fotograma: posición y visibilidad de cada objeto del lote
  update() {
    if (!this.enabled) return;
    for (const g of this.groups.values()) {
      const b = g.batch;
      if (!b) continue;
      let gone = 0;
      for (const it of g.items) {
        if (it.released) continue;
        const vis = this._visible(it);
        if (vis !== it.vis) { it.vis = vis; b.setVisibleAt(it.id, vis); }
        if (!vis) { if (!it.mesh.parent || !it.owner.parent) gone++; continue; }
        const mw = it.mesh.matrixWorld.elements, me = it.mat.elements;
        for (let k = 0; k < 16; k++) {
          if (mw[k] !== me[k]) { it.mat.copy(it.mesh.matrixWorld); b.setMatrixAt(it.id, it.mat); break; }
        }
      }
      // si se borraron muchos, se rehace el lote para no dibujar huecos
      if (gone > 8 && gone > g.items.length * 0.4) {
        for (const it of g.items) if (!it.mesh.parent || !it.owner.parent) it.released = true;
        this._rebuild(g);
      }
    }
  }

  stats() {
    let batches = 0, meshes = 0;
    for (const g of this.groups.values()) if (g.batch) { batches++; meshes += g.items.filter((i) => !i.released).length; }
    return { batches, meshes };
  }

  dispose() {
    for (const g of this.groups.values()) { if (g.batch) { g.batch.removeFromParent(); g.batch.dispose(); } for (const it of g.items) this._restore(it); }
    this.groups.clear();
    this.byObject.clear();
    this.root.removeFromParent();
  }
}
