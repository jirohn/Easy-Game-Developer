// Construcción modular con medidas estándar (rejilla de 4 m × 3 m de altura por planta)
import * as THREE from 'three';
import { buildPartObject, resolvePart } from './PartSystem.js';

export const MODULE = { cell: 4, height: 3, thick: 0.25, roofRise: 2, pyramidRise: 2.5 };
const C = MODULE.cell, H = MODULE.height, T = MODULE.thick, R = MODULE.roofRise;

export const BUILD_MATERIALS = {
  wood: { name: 'Madera', color: '#a9773f', trim: '#6b4426', hp: 150, harvest: 'Madera' },
  stone: { name: 'Piedra', color: '#9a9ca3', trim: '#6d7077', hp: 300, harvest: 'Piedra' },
  volcanic: { name: 'Piedra volcánica', color: '#5a5354', trim: '#3a3436', hp: 320, harvest: 'Piedra' },
  brick: { name: 'Ladrillo', color: '#b0553a', trim: '#e8dcc0', hp: 250, harvest: 'Piedra' },
  plaster: { name: 'Encalado canario', color: '#f1ece1', trim: '#2f6b4a', hp: 200, harvest: 'Piedra' },
  tile: { name: 'Teja', color: '#b5502f', trim: '#8a3b22', hp: 120, harvest: 'Piedra' },
  metal: { name: 'Metal', color: '#7d858e', trim: '#4f565e', hp: 400, harvest: 'Metal' },
};

// Piezas: posición = centro de la celda (o del borde) a nivel del suelo de la planta
export const BUILD_PIECES = {
  floor: { name: 'Suelo', icon: '▭', hint: '4×4 m, se coloca en el centro de la celda' },
  wall: { name: 'Muro', icon: '▮', hint: '4×3 m, en el borde de la celda' },
  wallDoor: { name: 'Muro con puerta', icon: '🚪', hint: 'Hueco de 1,3×2,3 m' },
  wallWindow: { name: 'Muro con ventana', icon: '🪟', hint: 'Ventana de 1,4×1,1 m' },
  halfWall: { name: 'Barandilla / muro bajo', icon: '▬', hint: '4×1,1 m' },
  pillar: { name: 'Pilar', icon: '┃', hint: '0,45×3 m, en las esquinas' },
  stairs: { name: 'Escalera', icon: '◢', hint: 'Sube 3 m en 4 m (sube hacia +Z)' },
  switchback: { name: 'Escalera de ida y vuelta', icon: '⇅', hint: 'Sube 3 m dentro de una celda; apilable para torres' },
  roof: { name: 'Tejado inclinado', icon: '⟋', hint: 'Sube 2 m hacia +Z' },
  pyramid: { name: 'Tejado pirámide', icon: '▲', hint: '4×4 m, 2,5 m de alto' },
  gable: { name: 'Hastial', icon: '◣', hint: 'Triángulo para cerrar los tejados' },
};

const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

function makeBox(g, w, h, d, x, y, z, color, solid = true, rx = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
  m.position.set(x, y, z);
  m.rotation.x = rx;
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.solid = solid;
  g.add(m);
  return m;
}

export function buildPieceObject(ent, { ghost = false, project = null } = {}) {
  // Las piezas antiguas conservan su geometría original. Solo usa la definición
  // editable de 🧩 Parts cuando la entidad la pide explícitamente (partId), para
  // no cambiar puertas, ventanas ni prefabricados existentes sin querer.
  const part = ent.partId ? (project?.parts || []).find((p) => p.id === ent.partId) : null;
  if (part && part.active !== false) {
    // La pieza colocada guarda qué variante usa; si no hay ninguna se dibuja la base.
    const obj = buildPartObject(resolvePart(part, ent.variant), { editor: false, materialId: ent.material || part.material });
    obj.userData.buildPiece = ent.piece;
    if (['stairs', 'switchback', 'roof', 'pyramid'].includes(part.id)) obj.userData.surface = part.id;
    if (ghost) {
      obj.traverse((o) => {
        if (o.isMesh) {
          o.material = new THREE.MeshBasicMaterial({ color: '#58d0ff', transparent: true, opacity: 0.45, depthWrite: false });
          o.castShadow = false;
        }
      });
    }
    return obj;
  }
  const g = new THREE.Group();
  const mat = BUILD_MATERIALS[ent.material] || BUILD_MATERIALS.wood;
  const jitter = 0.94 + hash(ent.position[0], ent.position[1], ent.position[2]) * 0.1;
  const col = new THREE.Color(mat.color).multiplyScalar(jitter).getStyle();
  const trim = mat.trim;
  const B = (w, h, d, x, y, z, solid = true, c = col, rx = 0) => makeBox(g, w, h, d, x, y, z, c, solid, rx);

  switch (ent.piece) {
    case 'floor': B(C, T, C, 0, -T / 2, 0); break;
    case 'wall': B(C, H, T, 0, H / 2, 0); break;
    case 'wallDoor': {
      const dw = 1.3, dh = 2.3, sw = (C - dw) / 2;
      B(sw, H, T, -(dw / 2 + sw / 2), H / 2, 0);
      B(sw, H, T, dw / 2 + sw / 2, H / 2, 0);
      B(dw, H - dh, T, 0, dh + (H - dh) / 2, 0);
      B(0.12, dh, T + 0.08, -dw / 2, dh / 2, 0, false, trim);
      B(0.12, dh, T + 0.08, dw / 2, dh / 2, 0, false, trim);
      B(dw + 0.24, 0.12, T + 0.08, 0, dh, 0, false, trim);
      break;
    }
    case 'wallWindow': {
      const ww = 1.4, wh = 1.1, sill = 1.0, sw = (C - ww) / 2;
      B(sw, H, T, -(ww / 2 + sw / 2), H / 2, 0);
      B(sw, H, T, ww / 2 + sw / 2, H / 2, 0);
      B(ww, sill, T, 0, sill / 2, 0);
      B(ww, H - sill - wh, T, 0, sill + wh + (H - sill - wh) / 2, 0);
      B(ww + 0.2, 0.1, T + 0.12, 0, sill, 0, false, trim);
      B(ww + 0.2, 0.1, T + 0.12, 0, sill + wh, 0, false, trim);
      B(0.1, wh, T + 0.12, -ww / 2, sill + wh / 2, 0, false, trim);
      B(0.1, wh, T + 0.12, ww / 2, sill + wh / 2, 0, false, trim);
      B(0.08, wh, T * 0.4, 0, sill + wh / 2, 0, false, trim);
      break;
    }
    case 'halfWall':
      B(C, 1.1, T, 0, 0.55, 0);
      B(C, 0.1, T + 0.1, 0, 1.12, 0, false, trim);
      break;
    case 'pillar': B(0.45, H, 0.45, 0, H / 2, 0); break;
    case 'stairs': {
      const n = 12;
      for (let i = 0; i < n; i++) B(C - 0.3, 0.16, C / n + 0.02, 0, ((i + 1) * H) / n - 0.08, -C / 2 + (i + 0.5) * (C / n), false);
      const L = Math.hypot(C, H), a = Math.atan2(H, C);
      for (const sx of [-1, 1]) B(0.15, 0.35, L, sx * (C / 2 - 0.075), H / 2 - 0.1, 0, false, trim, -a);
      break;
    }
    case 'switchback': {
      for (let i = 0; i < 6; i++) B(1.9, 0.16, 0.52, -1, (i + 1) * 0.25 - 0.08, -2 + (i + 0.5) * 0.5, false);
      B(C - 0.1, 0.16, 1, 0, 1.5 - 0.08, 1.5, false);
      for (let i = 0; i < 6; i++) B(1.9, 0.16, 0.35, 1, 1.5 + (i + 1) * 0.25 - 0.08, 1 - (i + 0.5) / 3, false);
      B(1.9, 0.16, 1, 1, H - 0.08, -1.5, false);
      B(0.12, H, 2, 0, H / 2, 0, true, trim);
      break;
    }
    case 'roof': {
      const L = Math.hypot(C, R) + 0.3, a = Math.atan2(R, C);
      B(C + 0.2, 0.2, L, 0, R / 2, 0, false, col, -a);
      for (let i = 1; i < 5; i++) B(C + 0.22, 0.05, 0.08, 0, (R * i) / 5 + 0.1, -C / 2 + (C * i) / 5, false, trim);
      break;
    }
    case 'pyramid': {
      const m = new THREE.Mesh(new THREE.ConeGeometry(C / Math.SQRT2, MODULE.pyramidRise, 4, 1), new THREE.MeshStandardMaterial({ color: col, roughness: 0.85, flatShading: true }));
      m.rotation.y = Math.PI / 4;
      m.position.y = MODULE.pyramidRise / 2;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      break;
    }
    case 'gable': {
      const s = new THREE.Shape();
      s.moveTo(-C / 2, 0); s.lineTo(C / 2, 0); s.lineTo(C / 2, R); s.lineTo(-C / 2, 0);
      const geo = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false });
      geo.translate(0, 0, -T / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 }));
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      break;
    }
    default: B(1, 1, 1, 0, 0.5, 0);
  }

  if (['stairs', 'switchback', 'roof', 'pyramid'].includes(ent.piece)) g.userData.surface = ent.piece;
  g.userData.buildPiece = ent.piece;
  if (ghost) {
    g.traverse((o) => {
      if (o.isMesh) {
        o.material = new THREE.MeshBasicMaterial({ color: '#58d0ff', transparent: true, opacity: 0.45, depthWrite: false });
        o.castShadow = false;
      }
    });
  }
  return g;
}

// Altura de la superficie transitable de una pieza en coordenadas locales (o null)
export function pieceSurface(kind, lx, lz, sx = 1, sz = 1) {
  lx /= sx; lz /= sz;
  if (Math.abs(lx) > C / 2 || Math.abs(lz) > C / 2) return null;
  switch (kind) {
    case 'stairs': { const h = ((lz + 2) / 4) * H; return { h, bottom: h - 0.35 }; }
    case 'roof': { const h = ((lz + 2) / 4) * R + 0.1; return { h, bottom: h - 0.3 }; }
    case 'pyramid': return { h: MODULE.pyramidRise * (1 - Math.max(Math.abs(lx), Math.abs(lz)) / 2), bottom: 0 };
    case 'switchback': {
      let h;
      if (lz >= 1) h = 1.5;
      else if (lx < 0) h = Math.max(0, (lz + 2) / 3) * 1.5;
      else if (lz <= -1) h = 3;
      else h = 1.5 + ((1 - lz) / 2) * 1.5;
      return { h, bottom: h - 0.35 };
    }
  }
  return null;
}

// ---------- Prefabricados ----------
function placer(ox, oy, oz, rot, defaults) {
  const r = (rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const list = [];
  const add = (piece, lx, ly, lz, lrot = 0, o = {}) => {
    list.push({
      type: 'build', piece, material: o.material || defaults.material, breakable: o.breakable ?? defaults.breakable,
      position: [round(ox + lx * c + lz * s), round(oy + ly), round(oz - lx * s + lz * c)],
      rotation: [0, (((lrot + rot) % 360) + 360) % 360, 0],
      scale: o.scale || [1, 1, 1],
      name: (o.namePrefix || defaults.name || '') + BUILD_PIECES[piece].name,
    });
  };
  return { add, list };
}
const round = (v) => Math.round(v * 1000) / 1000;

// Casa de 2×2 celdas (8×8 m) y una planta. La puerta mira hacia +Z local.
export function prefabHouse(x, y, z, { rot = 0, wall = 'plaster', roof = 'tile', floor = 'wood', breakable = true, name = '' } = {}) {
  const P = placer(x, y, z, rot, { material: wall, breakable, name });
  for (const cx of [-2, 2]) for (const cz of [-2, 2]) P.add('floor', cx, 0, cz, 0, { material: floor });
  addGroundWalls(P, 0);
  addGableRoof(P, 3, roof, wall);
  return P.list;
}

// Casa de dos plantas con escalera interior y balcón canario de madera
export function prefabHouse2(x, y, z, { rot = 0, wall = 'plaster', roof = 'tile', floor = 'wood', breakable = true, name = '' } = {}) {
  const P = placer(x, y, z, rot, { material: wall, breakable, name });
  for (const cx of [-2, 2]) for (const cz of [-2, 2]) P.add('floor', cx, 0, cz, 0, { material: floor });
  addGroundWalls(P, 0);
  P.add('stairs', -2, 0, -2, 0, { material: 'wood' });
  for (const [cx, cz] of [[2, -2], [2, 2], [-2, 2]]) P.add('floor', cx, 3, cz, 0, { material: floor });
  P.add('wallWindow', -2, 3, 4); P.add('wallDoor', 2, 3, 4);
  P.add('wallWindow', -2, 3, -4); P.add('wallWindow', 2, 3, -4);
  P.add('wall', -4, 3, -2, 90); P.add('wallWindow', -4, 3, 2, 90);
  P.add('wallWindow', 4, 3, -2, 90); P.add('wall', 4, 3, 2, 90);
  // balcón
  P.add('floor', 2, 3, 6, 0, { material: 'wood' });
  P.add('halfWall', 2, 3, 8, 0, { material: 'wood' });
  P.add('halfWall', 0, 3, 6, 90, { material: 'wood' });
  P.add('halfWall', 4, 3, 6, 90, { material: 'wood' });
  addGableRoof(P, 6, roof, wall);
  return P.list;
}

function addGroundWalls(P, ly) {
  P.add('wallDoor', -2, ly, 4); P.add('wallWindow', 2, ly, 4);
  P.add('wallWindow', -2, ly, -4); P.add('wall', 2, ly, -4);
  P.add('wallWindow', -4, ly, -2, 90); P.add('wall', -4, ly, 2, 90);
  P.add('wall', 4, ly, -2, 90); P.add('wallWindow', 4, ly, 2, 90);
}

function addGableRoof(P, ly, roof, wall) {
  for (const cx of [-2, 2]) { P.add('roof', cx, ly, -2, 0, { material: roof }); P.add('roof', cx, ly, 2, 180, { material: roof }); }
  for (const gx of [-4, 4]) { P.add('gable', gx, ly, -2, -90, { material: wall }); P.add('gable', gx, ly, 2, 90, { material: wall }); }
}

// Torre de vigilancia: 2×2 celdas, 4 tramos de escalera de ida y vuelta, mirador a 12 m y tejado
export function prefabWatchtower(x, y, z, { rot = 0, material = 'wood', roof = 'tile', breakable = true, name = '' } = {}) {
  const P = placer(x, y, z, rot, { material, breakable, name });
  for (const [cx, cz] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) P.add('floor', cx, 0, cz, 0, { material: 'stone' });
  for (let L = 0; L < 4; L++) {
    P.add('switchback', -2, L * 3, -2);
    for (const [px, pz] of [[-4, -4], [4, -4], [4, 4], [-4, 4], [4, 0], [0, 4]]) P.add('pillar', px, L * 3, pz);
  }
  const top = 12;
  for (const [cx, cz] of [[2, -2], [2, 2], [-2, 2]]) P.add('floor', cx, top, cz);
  for (const [px, pz, r] of [[-2, 4, 0], [2, 4, 0], [4, -2, 90], [4, 2, 90], [2, -4, 0], [-2, -4, 0], [-4, 2, 90], [-4, -2, 90], [-2, 0, 0]]) P.add('halfWall', px, top, pz, r);
  for (const [px, pz] of [[-4, -4], [4, -4], [4, 4], [-4, 4]]) P.add('pillar', px, top, pz);
  P.add('pyramid', 0, top + 3, 0, 0, { material: roof, scale: [2, 1, 2] });
  return P.list;
}

// Muralla recta de n módulos con pilares
export function prefabWall(x, y, z, { rot = 0, n = 4, material = 'stone', breakable = true, levels = 1 } = {}) {
  const P = placer(x, y, z, rot, { material, breakable });
  for (let l = 0; l < levels; l++) {
    for (let i = 0; i < n; i++) P.add('wall', -((n - 1) * C) / 2 + i * C, l * 3, 0);
    for (let i = 0; i <= n; i++) P.add('pillar', -(n * C) / 2 + i * C, l * 3, 0);
  }
  return P.list;
}

export const PREFABS = {
  house: { name: 'Casa (1 planta)', make: prefabHouse },
  house2: { name: 'Casa canaria (2 plantas)', make: prefabHouse2 },
  tower: { name: 'Torre de vigilancia', make: prefabWatchtower },
  wall: { name: 'Muralla', make: prefabWall },
};

// Posición encajada en la rejilla modular para una pieza
export function snapPiece(piece, x, y, z, rotDeg = 0) {
  const cellC = (v) => (Math.floor(v / C) + 0.5) * C;
  const edge = (v) => Math.round(v / C) * C;
  const yy = Math.round(y * 2) / 2;
  const alongX = Math.round(((rotDeg % 180) + 180) % 180) === 90;
  if (piece === 'pillar') return [edge(x), yy, edge(z)];
  if (['wall', 'wallDoor', 'wallWindow', 'halfWall', 'gable'].includes(piece)) return alongX ? [edge(x), yy, cellC(z)] : [cellC(x), yy, edge(z)];
  return [cellC(x), yy, cellC(z)];
}

// ---------- Suelos recortados por las paredes ----------
// Los suelos (4×4 m) llegan hasta el centro de la pared, que mide 25 cm de grosor. En los pisos de arriba
// la parte alta de la pared de abajo y el borde del suelo ocupaban el mismo sitio (parpadeo, «montados»).
// Aquí cada pared hace de cutter: el borde del suelo que pisa se recorta hasta la cara de la pared.
// Vale para las piezas originales y para las de 🧩 Parts (se mira la forma real, no el nombre).
// Se puede llamar las veces que haga falta: siempre parte de la malla original.
const _bx = new THREE.Box3(), _bw = new THREE.Box3(), _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _v = new THREE.Vector3();

function meshesOfPiece(obj) {
  const out = [];
  obj.traverse((o) => { if (o.isMesh && o.visible !== false && !o.userData.noCollide && o.geometry?.attributes?.position) out.push(o); });
  return out;
}

// Caja de las mallas de `obj` en el espacio local de `ref` (inv = inversa de ref.matrixWorld)
function localBox(meshes, inv, target) {
  target.makeEmpty();
  for (const m of meshes) {
    const g = m.userData.egdFitOrig || m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    _m.multiplyMatrices(inv, m.matrixWorld);
    _bw.copy(g.boundingBox).applyMatrix4(_m);
    target.union(_bw);
  }
  return target;
}

export function fitFloorsToWalls(objects) {
  const floors = [], walls = [], posts = [];
  for (const obj of objects) {
    if (!obj?.userData?.buildPiece || obj.userData.noFloorFit) continue;
    obj.updateMatrixWorld(true);
    const meshes = meshesOfPiece(obj);
    if (!meshes.length) continue;
    // primero se deja todo como era (por si se movió algo desde la última vez)
    for (const m of meshes) if (m.userData.egdFitOrig) { m.geometry.dispose(); m.geometry = m.userData.egdFitOrig; delete m.userData.egdFitOrig; }
    if (obj.visible === false) continue;   // lo invisible no recorta ni se recorta
    const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
    const lb = localBox(meshes, inv, new THREE.Box3());
    if (lb.isEmpty()) continue;
    const s = lb.getSize(new THREE.Vector3());
    const world = localBox(meshes, new THREE.Matrix4(), new THREE.Box3());
    if (s.y <= 0.6 && s.x >= 1.5 && s.z >= 1.5) floors.push({ obj, meshes, inv, lb, world });
    else if (s.y >= 0.8 && Math.min(s.x, s.z) <= 0.8 && Math.max(s.x, s.z) >= 1.5) walls.push({ obj, meshes, world });
    else if (s.y >= 0.8 && Math.max(s.x, s.z) <= 0.8) posts.push({ obj, meshes, world });   // pilares
  }
  // Pilares: es el suelo el que corta la punta (un suelo con muescas en las esquinas no merece la pena)
  for (const p of posts) {
    let top = Infinity;
    for (const f of floors) {
      const fw = f.world;
      if (p.world.max.x <= fw.min.x || p.world.min.x >= fw.max.x || p.world.max.z <= fw.min.z || p.world.min.z >= fw.max.z) continue;
      // el pilar entra en el grosor del suelo desde abajo (sin atravesarlo)
      if (p.world.max.y > fw.min.y + 0.02 && p.world.max.y <= fw.max.y + 0.02 && p.world.min.y < fw.min.y - 0.02) top = Math.min(top, fw.min.y);
    }
    if (top === Infinity) continue;
    for (const m of p.meshes) {
      const orig = m.geometry, g = orig.clone();
      _mi.copy(m.matrixWorld).invert();
      const pa = g.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        _v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld);
        if (_v.y > top) { _v.y = top; _v.applyMatrix4(_mi); pa.setXYZ(i, _v.x, _v.y, _v.z); }
      }
      pa.needsUpdate = true;
      g.computeBoundingBox(); g.computeBoundingSphere();
      m.userData.egdFitOrig = orig;
      orig.dispose();
      m.geometry = g;
    }
  }
  let trimmed = 0;
  const E = 0.02;
  for (const f of floors) {
    const lb = f.lb;
    let x0 = lb.min.x, x1 = lb.max.x, z0 = lb.min.z, z1 = lb.max.z;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const near = f.world.clone().expandByScalar(0.05);
    for (const w of walls) {
      if (w.obj === f.obj || !near.intersectsBox(w.world)) continue;
      const wb = localBox(w.meshes, f.inv, _bx);
      // ¿ocupan la misma altura? (pared de abajo que llega al suelo, o que lo atraviesa)
      const overlapY = wb.min.y < lb.max.y - E && wb.max.y > lb.min.y + E;
      if (!overlapY) continue;
      const wx = wb.max.x - wb.min.x, wz = wb.max.z - wb.min.z;
      const ovZ = Math.min(wb.max.z, lb.max.z) - Math.max(wb.min.z, lb.min.z);
      const ovX = Math.min(wb.max.x, lb.max.x) - Math.max(wb.min.x, lb.min.x);
      // pared a lo largo de Z (fina en X), en el borde derecho o izquierdo
      if (wx <= 0.8 && ovZ >= 0.5) {
        const wc = (wb.min.x + wb.max.x) / 2;
        if (wc > cx && wb.max.x > lb.max.x - E && wb.min.x < lb.max.x - E) x1 = Math.min(x1, wb.min.x);
        else if (wc < cx && wb.min.x < lb.min.x + E && wb.max.x > lb.min.x + E) x0 = Math.max(x0, wb.max.x);
      }
      // pared a lo largo de X (fina en Z), en el borde de delante o detrás
      if (wz <= 0.8 && ovX >= 0.5) {
        const wc = (wb.min.z + wb.max.z) / 2;
        if (wc > cz && wb.max.z > lb.max.z - E && wb.min.z < lb.max.z - E) z1 = Math.min(z1, wb.min.z);
        else if (wc < cz && wb.min.z < lb.min.z + E && wb.max.z > lb.min.z + E) z0 = Math.max(z0, wb.max.z);
      }
    }
    if (x0 === lb.min.x && x1 === lb.max.x && z0 === lb.min.z && z1 === lb.max.z) continue;
    if (x1 - x0 < 0.5 || z1 - z0 < 0.5) continue;   // algo raro: mejor no tocar
    // recorte: los vértices que quedan fuera se llevan a la cara de la pared
    for (const m of f.meshes) {
      const orig = m.geometry;
      const g = orig.clone();
      _m.multiplyMatrices(f.inv, m.matrixWorld);
      _mi.copy(_m).invert();
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        _v.fromBufferAttribute(p, i).applyMatrix4(_m);
        const nx = Math.min(x1, Math.max(x0, _v.x)), nz = Math.min(z1, Math.max(z0, _v.z));
        if (nx !== _v.x || nz !== _v.z) { _v.x = nx; _v.z = nz; _v.applyMatrix4(_mi); p.setXYZ(i, _v.x, _v.y, _v.z); }
      }
      p.needsUpdate = true;
      g.computeBoundingBox(); g.computeBoundingSphere();
      m.userData.egdFitOrig = orig;
      orig.dispose();          // libera la copia de la tarjeta gráfica (los datos se conservan para volver atrás)
      m.geometry = g;
    }
    trimmed++;
  }
  return trimmed;
}
