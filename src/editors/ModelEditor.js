import { withLoading, withBadge } from '../ui/Loading.js';
import { wettable, drip, WET_DEFAULTS, WET_TIME } from '../engine/Wetness.js';
import { refractable, REFRACT_PRESETS, getRefractMap } from '../engine/Refraction.js';
import { Splashes } from '../engine/WaterSystem.js';
import { DynPainter } from './DynPaint.js';
import { AutoRigUI } from './AutoRigUI.js';
import { Modeler } from './Modeler.js';
import { stepDynZones } from '../engine/DynZones.js';
import { buildRig } from '../engine/Rigs.js';
// Editor de modelos 3D: importar FBX (Mixamo) / GLB / GLTF (con .bin y texturas), animaciones y personajes
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { ModelCache, instantiateModel, previewClip, newModel, extOf, MODEL_EXTS, GLTF_SIDECAR_EXTS, guessUpright, ANIM_SLOTS, ANIM_GROUPS, DIR_SLOTS, MAX_COMBO, modelMaterials, TEX_SLOTS, hasPbrVersion, mixamoName } from '../engine/ModelSystem.js';
import { MATERIAL_TYPES, materialTypeOf } from '../engine/MaterialTypes.js';
import { RULE_CONDS, COND_OPS, NUM_CONDS, newAnimRule } from '../engine/AnimRules.js';
import { AssetStore } from '../engine/AssetStore.js';
import { buildItem } from '../engine/ItemBuilder.js';
import { createCharacter, createEntity } from '../engine/ProjectData.js';
import { uid, disposeObject } from '../engine/utils.js';
import { el, section, row, button, num, text, select, check, vec3, listItem, clear, hint, slider, color, searchSelect, help, emptyState } from '../ui/ui.js';
import { overrideTargets, targetLabel, fitRows } from '../ui/ModelPicker.js';
import { openModelDownloadDialog } from '../ui/ModelDownloadDialog.js';
import { openModelLibraryDialog } from '../ui/ModelLibraryDialog.js';
import { openNormalMapDialog } from '../ui/NormalMapDialog.js';
import { inspectorTabs } from '../ui/InspectorTabs.js';
import { Gallery, importEntry, syncModel } from '../engine/Gallery.js';
import { exportEgdo, importEgdo, normalizeModel, EGDO_EXT } from '../engine/ObjectFile.js';
import { modelCategories, addModelCategory } from '../engine/ModelSources.js';
import { materialLayersPanel } from '../ui/MaterialLayersPanel.js';

// ---------- Animaciones (compartido con la pestaña Personajes) ----------
const ANIM_EXT = ['fbx', 'glb', 'gltf', 'zip'];
// Se pueden elegir varios archivos a la vez: el modelo y sus archivos aparte (.bin, texturas…)
const ACCEPT = '.fbx,.glb,.gltf,.obj,.zip,.egdo,.bin,.glbin,.buffer,.glsl,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tga,.tif,.tiff,.dds,.ktx,.ktx2';

// Portapapeles de texturas: vale para cualquier modelo y cualquier material del editor.
let texClip = null;
const safeFile = (s) => String(s || 'textura').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 100) || 'textura';

// Convierte la imagen de una textura original (incrustada en el GLB/FBX) a bytes PNG guardables.
function imageBytes(img) {
  return new Promise((resolve, reject) => {
    try {
      const w = img.naturalWidth || img.width || 0, h = img.naturalHeight || img.height || 0;
      if (!w || !h) throw new Error('La imagen de la textura no está disponible');
      const c = el('canvas', { width: w, height: h });
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      c.toBlob((b) => (b ? b.arrayBuffer().then(resolve, reject) : reject(new Error('No se pudo convertir la textura'))), 'image/png');
    } catch (e) { reject(e); }
  });
}

// Guarda los archivos de animación en el modelo y asigna las que reconoce por el nombre
export async function importAnimFiles(app, m, files) {
  const P = app.project;
  let n = 0;
  for (const f of files) {
    if (!ANIM_EXT.includes(extOf(f.name))) { app.toast(`${f.name}: formato no soportado (usa FBX, GLB, GLTF o ZIP)`); continue; }
    const buf = await f.arrayBuffer();
    const id = uid('ast');
    await AssetStore.put(id, buf);
    P.assets[id] = { name: f.name, ext: extOf(f.name), size: buf.byteLength };
    m.animFiles.push({ assetId: id, ext: extOf(f.name), name: f.name.replace(/\.[^.]+$/, '') });
    n++;
  }
  if (!n) return 0;
  ModelCache.invalidate(m.id);
  try {
    await withLoading(`Cargando ${n} animación(es)`, async (L) => {
    await L.step('Leyendo y adaptando las animaciones al esqueleto…', 0.4);
    const data = await ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || P.assets?.[id]), P.assets);
    m.anims = ModelCache.autoMap(m, data.allClips);
    ModelCache.invalidate(m.id);
    await L.step('Aplicando…', 0.85);
    await ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || P.assets?.[id]), P.assets);
    const bad = data.allClips.filter((c) => !c.lib && m.animFiles.some((f) => c.key.startsWith(f.assetId)) && c.match < 0.5);
    if (bad.length) app.toast(`⚠ ${bad.length} animación(es) no encajan con el esqueleto de «${m.name}»`, 5);
    });
  } catch (e) { app.log('Animaciones: ' + e.message, 'error'); }
  app.commit('Importar animaciones');
  app.toast(n + ' animación(es) cargada(s)');
  return n;
}

export function pickAnimFiles(app, m, onDone) {
  const inp = el('input', { type: 'file', accept: '.fbx,.glb,.gltf,.zip', multiple: true, style: { display: 'none' } });
  inp.addEventListener('change', async () => { const fs = [...inp.files]; inp.remove(); if (fs.length) { await importAnimFiles(app, m, fs); onDone?.(); } });
  document.body.append(inp);
  inp.click();
}

// Sección de animaciones de un modelo: huecos del juego, animaciones extra, archivos y vista previa
// h = { previewKey, preview(clipEntry), changed(label), refresh() }
export function animationsSection(app, m, data, h) {
  const P = app.project;
  const sec = section(`🎬 Animaciones (${data?.allClips.length ?? '…'})`, help("**Animaciones**\nLista y control de animaciones del modelo.\n\n**Qué puedes hacer**\n- Ver clips de animación disponibles.\n- Reproducir, previsualizar y ajustar animaciones.\n- Configurar animaciones para uso en juego/personaje.\n\n**Consejo**\nComprueba que las animaciones principales (idle, caminar, correr) se vean bien antes de usar el modelo en escena.", "assets/hints/model-animations.gif"));
  // soltar archivos encima
  sec.addEventListener('dragover', (e) => { e.preventDefault(); sec.classList.add('drop'); });
  sec.addEventListener('dragleave', () => sec.classList.remove('drop'));
  sec.addEventListener('drop', async (e) => { e.preventDefault(); sec.classList.remove('drop'); const fs = [...(e.dataTransfer?.files || [])]; if (fs.length && await importAnimFiles(app, m, fs)) h.refresh(); });
  sec.append(button('⬆ Cargar animaciones (puedes elegir varias)', () => pickAnimFiles(app, m, () => h.refresh()), 'primary block'),
    hint('FBX de Mixamo («Without Skin»), GLB/GLTF o ZIP. También puedes arrastrarlas aquí. Se asignan solas por el nombre del archivo (idle, walk, run, jump, attack…); cámbialas en los desplegables.'));
  const others = (P.models || []).filter((x) => x !== m && x.animFiles?.length);
  if (others.length) {
    sec.append(row('Copiar de', select([['', '— otro modelo —'], ...others.map((x) => [x.id, `${x.name} (${x.animFiles.length})`])], '', (v) => {
      const src = others.find((x) => x.id === v);
      if (!src) return;
      let n = 0;
      for (const f of src.animFiles) if (!m.animFiles.some((g) => g.assetId === f.assetId)) { m.animFiles.push({ ...f }); n++; }
      const animAssetIds = new Set(m.animFiles.map((f) => f.assetId));
      const hasAnimKey = (key) => typeof key === 'string' && animAssetIds.has(key.split('#')[0]);
      m.anims = { ...(m.anims || {}) };
      for (const [slot, key] of Object.entries(src.anims || {})) {
        if (!hasAnimKey(key)) continue;
        m.anims[slot] = key;
        if (src.animDirs?.[slot]) { (m.animDirs ??= {})[slot] = src.animDirs[slot]; }
        if (src.animLoops?.[slot]) { (m.animLoops ??= {})[slot] = src.animLoops[slot]; }
      }
      if (src.combo?.length) {
        const combo = src.combo.filter(hasAnimKey);
        if (combo.length) m.combo = combo;
      }
      if (src.idles?.length) {
        const idles = src.idles.filter(hasAnimKey);
        if (idles.length) m.idles = idles;
      }
      if (src.idleRandom) m.idleRandom = true; else delete m.idleRandom;
      if (src.runAttack && hasAnimKey(src.anims?.attack_run)) m.runAttack = { ...src.runAttack };
      if (src.nearPush !== undefined && hasAnimKey(src.anims?.attack_near)) m.nearPush = src.nearPush;
      ModelCache.invalidate(m.id);
      ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || P.assets?.[id]), P.assets).then((d) => { m.anims = ModelCache.autoMap(m, d.allClips); h.changed(`Copiar ${n} animaciones`); }).catch(() => h.changed('Copiar animaciones'));
    })), hint('Reutiliza las animaciones ya cargadas en otro personaje de Mixamo (no ocupa más espacio).'));
  }
  sec.append(row('Adaptar', select({ auto: 'Automático', pose: 'Corregir pose de reposo (siempre)', names: 'Solo por nombres de huesos' }, m.retarget || 'auto', (v) => { m.retarget = v; h.changed('Modo de adaptación'); })),
    row('', check(!!m.mirror, (v) => { m.mirror = v; h.changed('Espejo de huesos'); }, '↔ Mirror (huesos en espejo: izquierda/derecha invertida)'), 'small'),
    hint('Si las animaciones FBX se ven retorcidas o no se mueven en un modelo GLB (pasado por Blender u otro programa), usa «Corregir pose de reposo». 🔧 = animación adaptada a la pose del modelo. Marca «Mirror» si el esqueleto del modelo trae los lados invertidos.'));
  if (!data) { sec.append(hint('Cargando…')); return sec; }
  const label = (c) => (c.lib ? c.name : `${c.name}${c.clip.userData?.pose ? ' 🔧' : ''}${c.match < 0.5 ? ' ⚠' : ''}`);
  const opts = [['', '— ninguna —'], ...data.allClips.map((c) => [c.key, label(c)])];
  const play = (key) => { const c = data.allClips.find((x) => x.key === key); if (c) h.preview(c); };
  sec.append(el('div', { class: 'section-title', style: { marginTop: '8px' } }, 'Animaciones del juego'),
    hint('Las que no pongas no se usan (se usa la básica: reposo, andar, correr…). ↔ = tiene lado: pon la de un lado y marca cuál es; el otro lado se crea solo en espejo. Los giros se usan cuando el jugador gira con el ratón o la cámara; «Girar en el sitio» solo con el autogiro activado (🧊 Escena → punto de inicio).'));
  const slotRow = (slot, lbl, dir) => {
    const r = row(lbl, searchSelect(opts, m.anims[slot] || '', (v) => { if (v) m.anims[slot] = v; else delete m.anims[slot]; h.changed('Asignar animación'); if (v) play(v); }),
      button('▶', () => play(m.anims[slot]), 'small', 'Ver'));
    if (dir && m.anims[slot]) {
      const cur = m.animDirs?.[slot] === 'left' ? 'left' : 'right';
      const sw = el('div', { class: 'seg' }, ...[['right', 'Derecha ▶'], ['left', '◀ Izquierda']].map(([k, l]) => {
        const b = el('button', { class: cur === k ? 'on' : '', title: 'Hacia dónde va esta animación (el otro lado se hace en espejo)' }, l);
        b.onclick = () => { m.animDirs ??= {}; m.animDirs[slot] = k; h.changed('Lado de la animación'); };
        return b;
      }));
      return el('div', {}, r, row('', sw));
    }
    return r;
  };
  for (const g of ANIM_GROUPS) {
    const used = g.slots.filter(([k]) => m.anims[k]).length;
    const box = el('details', { class: 'anim-group', ...(g.title.includes('Movimiento') || used ? { open: '' } : {}) }, el('summary', {}, `${g.title} (${used}/${g.slots.length})`));
    for (const [slot, lbl, dir] of g.slots) {
      box.append(slotRow(slot, (dir ? '↔ ' : '') + lbl, dir));
      // reposo con variantes: varias animaciones de idle que se van alternando
      if (slot === 'idle' && m.anims.idle) {
        m.idles ??= [];
        m.idles.forEach((key, i) => box.append(row(`Reposo ${i + 2} (variante)`, searchSelect(opts, key, (v) => { if (v) m.idles[i] = v; else m.idles.splice(i, 1); h.changed('Variante de reposo'); if (v) play(v); }),
          button('▶', () => play(key), 'small', 'Ver'),
          button('✕', () => { m.idles.splice(i, 1); h.changed('Quitar variante de reposo'); }, 'small danger'))));
        if (m.idles.length < 7) box.append(row(`Reposo ${m.idles.length + 2} (añadir)`, searchSelect([['', '— añadir variante —'], ...opts.slice(1)], '', (v) => { if (v) { m.idles.push(v); h.changed('Añadir variante de reposo'); play(v); } })));
        if (m.idles.length) box.append(row('', check(!!m.idleRandom, (v) => { m.idleRandom = v; h.changed('Reposo al azar'); }, '🔀 Reposo al azar (en vez de seguir el orden)')));
        if (m.idles.length) box.append(row('Fade entre reposos (s)', slider(m.idleFade ?? 0.25, (v, d) => { m.idleFade = v; if (d) h.changed('Fade del reposo'); }, { min: 0, max: 2, step: 0.05 })));
        if (m.idles.length) box.append(hint('Al terminar una animación de reposo se pasa a la siguiente (o a una al azar), para que no sea siempre la misma. El «fade» suaviza el cambio (0 = corte seco).'));
      }
      // combos: Golpe 2, 3… (al poner uno aparece el siguiente)
      if (slot === 'attack' && m.anims.attack) {
        m.combo ??= [];
        m.combo.forEach((key, i) => box.append(row(`Golpe ${i + 2} (combo)`, searchSelect(opts, key, (v) => { if (v) m.combo[i] = v; else m.combo.splice(i, 1); h.changed('Combo'); if (v) play(v); }),
          button('▶', () => play(key), 'small'), button('✕', () => { m.combo.splice(i, 1); h.changed('Quitar golpe del combo'); }, 'small danger'))));
        if (m.combo.length < MAX_COMBO - 1) box.append(row(`Golpe ${m.combo.length + 2} (añadir)`, searchSelect([['', '— añadir al combo —'], ...opts.slice(1)], '', (v) => { if (v) { m.combo.push(v); h.changed('Añadir golpe al combo'); play(v); } })));
        box.append(hint('Combo: cada clic durante un golpe encadena el siguiente; al terminar vuelve al primero.'));
      }
      if (slot === 'attack_run' && m.anims.attack_run) {
        const ra = (m.runAttack ??= { mode: 'keep', slow: 0.5, lock: 0 });
        box.append(row('Durante el ataque', select({ keep: 'Sigue a la misma velocidad', slow: 'Reduce la velocidad', stop: 'Se frena (se para)' }, ra.mode || 'keep', (v) => { ra.mode = v; h.changed('Ataque corriendo'); })));
        if (ra.mode === 'slow') box.append(row('Velocidad (%)', slider(Math.round((ra.slow ?? 0.5) * 100), (v, d) => { ra.slow = v / 100; if (d) h.changed('Velocidad del ataque corriendo'); }, { min: 5, max: 95, step: 5 })));
        box.append(row('Espera para moverse (s)', slider(ra.lock ?? 0, (v, d) => { ra.lock = v; if (d) h.changed('Espera tras el ataque'); }, { min: 0, max: 3, step: 0.05 })),
          hint('Al terminar el ataque, el personaje no se puede mover durante ese tiempo (0 = enseguida).'));
      }
      if (slot === 'attack_near' && m.anims.attack_near) box.append(row('Fuerza de empuje', slider(m.nearPush ?? 6, (v, d) => { m.nearPush = v; if (d) h.changed('Fuerza de empuje'); }, { min: 0, max: 20, step: 0.5 })),
        hint('Se usa cuando hay un personaje muy cerca delante: lo golpea y lo empuja.'));
    }
    if (g.title.includes('Agua') && !m.anims.swim) box.append(hint('Sin «Nadar» el personaje nada con la animación de andar.'));
    if (g.slots.some(([k]) => k === 'dive')) box.append(hint('Salto de cabeza: al saltar hacia agua profunda se tira de cabeza, entra, baja un poco y sube nadando. Trepar: Espacio delante de un muro o roca alcanzable (las manos se agarran al borde) y para salir del agua.'));
    sec.append(box);
  }
  // animaciones extra con nombre propio
  sec.append(el('div', { class: 'section-title', style: { marginTop: '8px' } }, 'Animaciones extra (micro-códigos)'));
  const extra = Object.keys(m.anims).filter((k) => !ANIM_SLOTS[k]);
  for (const k of extra) {
    sec.append(row(k, searchSelect(opts, m.anims[k], (v) => { if (v) m.anims[k] = v; else delete m.anims[k]; h.changed('Animación extra'); }),
      check(!!m.animLoops?.[k], (v) => { m.animLoops ??= {}; if (v) m.animLoops[k] = true; else delete m.animLoops[k]; h.changed('Repetir animación'); }, '🔁'),
      button('▶', () => play(m.anims[k]), 'small'),
      button('✕', () => { delete m.anims[k]; delete m.animLoops?.[k]; h.changed('Quitar animación extra'); }, 'small danger')));
  }
  const nameIn = el('input', { type: 'text', placeholder: 'bailar, saludar, sentarse…' });
  sec.append(row('Nueva', nameIn, button('+ Añadir', () => {
    const k = nameIn.value.trim().toLowerCase().replace(/\s+/g, '_');
    if (!k || ANIM_SLOTS[k] || m.anims[k]) return app.toast('Pon un nombre nuevo');
    m.anims[k] = h.previewKey || data.allClips[0]?.key || '';
    h.changed('Nueva animación extra');
  }, 'small')), hint("Úsalas desde un micro-código: self.play('bailar') o self.playOnce('saludar'). 🔁 = se repite en bucle."));

  // 🎭 reglas de animación: sustituir una animación por otra según una condición (+ efectos)
  {
    m.animRules ??= [];
    const slotOpts = [
      ...Object.entries(ANIM_SLOTS).map(([k, l]) => [k, l]),
      ...Object.keys(m.anims).filter((k) => !ANIM_SLOTS[k]).map((k) => [k, k]),
    ];
    const ruleRows = m.animRules.map((r, i) => {
      const cond = (r.cond ??= {});
      const numeric = NUM_CONDS.has(cond.kind);
      const uses = el('div', { class: 'btn-row', style: { flexWrap: 'wrap' } },
        ...(r.use || []).map((key, j) => el('span', { class: 'btn-row', style: { gap: '2px' } },
          searchSelect(opts, key, (v) => { if (v) r.use[j] = v; else r.use.splice(j, 1); h.changed('Regla de animación'); }),
          button('✕', () => { r.use.splice(j, 1); h.changed('Quitar variante'); }, 'small danger'))),
        button('+ variante', () => { r.use.push(h.previewKey || data.allClips[0]?.key || ''); h.changed('Añadir variante'); }, 'small'));
      return el('div', { class: 'mat-row' },
        row('Sustituir', select(slotOpts, r.slot, (v) => { r.slot = v; h.changed('Regla de animación'); })),
        row('Cuando', select(RULE_CONDS, cond.kind || 'health', (v) => { cond.kind = v; h.changed('Regla de animación'); }),
          numeric ? select(COND_OPS, cond.op || '<', (v) => { cond.op = v; h.changed('Regla de animación'); }) : null,
          numeric ? num(cond.value ?? 50, (v) => { cond.value = v; h.changed('Regla de animación'); }, { step: 1, min: 0 }) : null),
        row('Usar', uses),
        row('', check(!!r.random, (v) => { r.random = v; h.changed('Regla de animación'); }, '🔀 Variar al azar (si hay varias)')),
        row('Velocidad de movimiento (×)', slider(r.speed ?? 1, (v, d) => { r.speed = v; if (d) h.changed('Velocidad de la regla'); }, { min: 0.1, max: 1.5, step: 0.05 })),
        button('🗑 Quitar regla', () => { m.animRules.splice(i, 1); h.changed('Quitar regla'); }, 'small danger'));
    });
    sec.append(section('🎭 Reglas de animación', help("**Reglas de animación**\nSustituye una animación por otra cuando se cumple una condición. Por ejemplo: «Sustituir andar → Cuando vida < 50 → Usar andar_herido». Puede tener varias variantes (al azar) y bajar la velocidad para que camine más lento.", "assets/hints/model-animations.gif"),
      hint('Las condiciones se evalúan con el estado del jugador: vida, en movimiento, corriendo, en el suelo, en el agua o con arma. La velocidad (×) multiplica la velocidad de movimiento mientras la regla esté activa.'),
      ...ruleRows,
      button('+ Añadir regla', () => { m.animRules.push(newAnimRule()); h.changed('Añadir regla'); }, 'small primary')));
  }

  // todas las animaciones
  const list = el('div', { class: 'list', style: { maxHeight: '180px', marginTop: '8px' } });
  const libN = data.allClips.filter((c) => c.lib).length;
  for (const c of data.allClips) {
    if (c.lib) continue;   // las de la biblioteca se ven en 🎞 Biblioteca (con su GIF)
    list.append(listItem(`${label(c)} · ${c.clip.duration.toFixed(1)} s`, { icon: '▶', active: c.key === h.previewKey, onClick: () => h.preview(c),
      extra: c.match < 0.5 ? el('span', { class: 'tag', title: 'Los huesos de esta animación no coinciden con los del modelo' }, Math.round(c.match * 100) + '%') : null }));
  }
  sec.append(el('div', { class: 'hint' }, 'Todas (toca para verla):'), list);
  if (libN) sec.append(row('', button(`🎞 Biblioteca de animaciones (${libN})`, () => app.openAnimLibrary?.(m), 'small', 'Todas las animaciones compartidas del proyecto, con vista previa'), hint('Aparecen con 🎞 en las listas de arriba: elígelas como cualquier otra.')));
  else sec.append(row('', button('🎞 Biblioteca de animaciones', () => app.openAnimLibrary?.(m), 'small', 'Añade animaciones que pueden usar todos tus personajes')));
  if (data.allClips.some((c) => !c.lib && c.match < 0.5)) sec.append(hint('⚠ = la animación es de otro esqueleto y no encaja bien. Las de Mixamo funcionan entre personajes de Mixamo; las de otros programas necesitan el mismo esqueleto.'));
  if (m.animFiles.length) {
    sec.append(el('div', { class: 'hint' }, 'Archivos de animación:'));
    m.animFiles.forEach((f, i) => sec.append(row(f.name, button('✕', () => {
      m.animFiles.splice(i, 1);
      for (const [k, v] of Object.entries(m.anims)) if (String(v).startsWith(f.assetId)) delete m.anims[k];
      if (m.idles) { m.idles = m.idles.filter((v) => !String(v).startsWith(f.assetId)); if (!m.idles.length) delete m.idles; }
      if (!P.models.some((x) => x.animFiles?.some((g) => g.assetId === f.assetId))) { delete P.assets[f.assetId]; AssetStore.remove(f.assetId); }
      h.changed('Quitar animación');
    }, 'small danger'))));
  }
  return sec;
}

const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');

// Etiqueta 3D del medidor de referencia (un cartel que siempre mira a la cámara).
function refLabel(text, big = false, color = null) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,12,20,.78)'; g.fillRect(0, 0, c.width, c.height);
  g.font = `bold ${big ? 32 : 27}px sans-serif`;
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillStyle = color || (big ? '#ffe082' : '#9ee9ff');
  g.fillText(text, 10, 34);
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(big ? 0.78 : 0.5, big ? 0.2 : 0.13, 1);
  return s;
}

export class ModelEditor {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#262a33');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
    this.camera.position.set(3, 2.2, 4.5);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(3, 6, 4);
    sun.castShadow = true;
    this.scene.add(sun);
    this.scene.add(new THREE.GridHelper(10, 20, 0x444a57, 0x353a45));
    this.selectedId = null;
    this.previewKey = null;
    this.heldItemId = '';
    this.status = '';
    this.refractPreview = false;   // vista previa de refracción sobre una imagen de fondo
    this.refractBgTex = null;
    this.testShape = null;         // { mesh, shape, radius, rig? } del objeto de prueba de física
    this.testShapeSel = 'sphere';  // forma elegida en el panel 🧪 Physics test
    this.testCharId = null;        // personaje elegido para el test (null = genérico)
    this.testRadius = 0.45;
    this.gizmoMode = 'translate';
    this.showRefs = false;   // casilla «Referencias» del visor: medidor de altura de personaje
    this.refs = null;
    this.modeling = false;   // 🧊 modo modelado (crear modelos desde formas básicas)
    this.modeler = null;
  }

  get project() { return this.app.project; }
  get model() { return (this.project.models || []).find((m) => m.id === this.selectedId) || null; }

  init() {
    this.orbit = new OrbitControls(this.camera, this.app.engine.canvas);
    this.orbit.target.set(0, 0.9, 0);
    this.orbit.enableDamping = true;
    this.orbit.enabled = false;
    // gizmo del visor: mueve / gira / escala el shape de prueba de física
    const canvas = this.app.engine.canvas;
    this.tc = new TransformControls(this.camera, canvas);
    this.tc.setSize(0.85);
    this.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.tc.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value && this.active; });
    window.addEventListener('keydown', (e) => {
      if (!this.active || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      const mode = { KeyW: 'translate', KeyE: 'rotate', KeyR: 'scale' }[e.code];
      if (mode) { this.setGizmo(mode); e.preventDefault(); }
    });
    // 🧗 bolitas del gizmo de alturas (enganche / agachado): se arrastran arriba y abajo
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active || e.button !== 0 || !this.ledgeGizmo) return;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(this.app.engine.pointer(e), this.camera);
      const hit = ray.intersectObjects(this.ledgeGizmo.userData.handles, false)[0];
      if (!hit) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const key = hit.object.userData.ledgeKey, m = this.model;
      const n = this.camera.getWorldDirection(new THREE.Vector3()).setY(0);
      if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), hit.point);
      const wasOrbit = this.orbit.enabled;
      this.orbit.enabled = false;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* nada */ }
      const mv = (ev) => {
        const r = new THREE.Raycaster();
        r.setFromCamera(this.app.engine.pointer(ev), this.camera);
        const pt = r.ray.intersectPlane(plane, new THREE.Vector3());
        if (!pt) return;
        this.setLedgeValue(m, key, pt.y, false);
      };
      const up = () => {
        canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
        this.orbit.enabled = wasOrbit && this.active;
        this.app.commit(key === 'crouch' ? 'Altura agachado' : 'Altura de enganche');
        this.renderRight();
      };
      canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    }, { capture: true });
    // clic sobre el shape de prueba lo selecciona para enganchar el gizmo
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active || e.button !== 0 || !this.testShape || this.tc?.dragging) return;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(this.app.engine.pointer(e), this.camera);
      if (ray.intersectObject(this.testShape.mesh, true).length) this.attachGizmo();
    });
    this.fileInput = el('input', { type: 'file', accept: ACCEPT, multiple: true, style: { display: 'none' } });
    this.gltfDirInput = el('input', { type: 'file', webkitdirectory: true, directory: true, multiple: true, style: { display: 'none' } });
    this.animInput = el('input', { type: 'file', accept: '.fbx,.glb,.gltf,.zip', multiple: true, style: { display: 'none' } });
    this.fileInput.addEventListener('change', () => { const fs = [...this.fileInput.files]; this.fileInput.value = ''; if (fs.length) this.importFiles(fs); });
    this.gltfDirInput.addEventListener('change', () => { const fs = [...this.gltfDirInput.files]; this.gltfDirInput.value = ''; if (fs.length) this.importFiles(fs); });
    this.animInput.addEventListener('change', () => { const fs = [...this.animInput.files]; this.animInput.value = ''; if (fs.length) this.importAnims(fs); });
    document.body.append(this.fileInput, this.gltfDirInput, this.animInput);
    this.clock = new THREE.Clock();
    this.dyn = new DynPainter(this);
    this.autorig = new AutoRigUI(this);
    this.inited = true;
  }

  activate() {
    if (!this.inited) this.init();
    this.active = true;
    this.orbit.enabled = true;
    this.app.engine.setView(this);
    this.project.models ??= [];
    if (!this.model) this.selectedId = this.project.models[0]?.id || null;
    this.refresh();
    this.modeler?.reattachGizmo?.();
  }

  deactivate() { this.active = false; this.orbit.enabled = false; this.tc?.detach(); this.modeler?.tc?.detach?.(); }

  update(dt) {
    this.orbit.update();
    if (this.modeling) return;   // en modelado no hay rig ni zonas dinámicas
    this.rig?.mixer.update(dt);
    WET_TIME.value += dt;
    // zonas dinámicas: se mueven con la animación, el viento y el agua de prueba
    if (this.dyn && !this.dyn.painting && !this.dyn.shapeSelect && !this.autorig?.active) stepDynZones(dt, this.dyn.env(dt));
    this.updateWetDrips(dt);
    // vista previa del secado: se va secando con el tiempo de secado del modelo
    const ws = this.wetSim;
    if (ws && this.rig?.root.userData.wet) {
      ws.k = Math.max(0, ws.k - dt / Math.max(0.5, ws.dry));
      this.rig.root.userData.wet.u.uWet.value = ws.k;
      if (ws.k <= 0) { this.wetSim = null; this.renderOverlay?.(); }
    }
  }

  // Gotas que caen del modelo al suelo en la vista previa (las mismas del juego, con manchas en el suelo)
  updateWetDrips(dt) {
    const w = this.rig?.root.userData.wet;
    if (!this.wetPreview || !w) { if (this.splash) this.splash.group.visible = this.splash.count > 0 || this.splash.marks.length > 0 || this.splash.puddles.length > 0; this.splash?.update(dt, this.camera, this.app.engine.renderer); return; }
    if (!this.splash) {
      const fake = { uniforms: { uSunColor: { value: new THREE.Color('#fff4e0') } }, surfaceAt: () => null, terrain: { heightAt: () => 0 }, groundFn: () => 0, world: {}, sim: { disturb() {}, addFoam() {} } };
      this.splash = new Splashes(fake);
      this.scene.add(this.splash.group);
    }
    this.splash.group.visible = true;
    // quieto: gotea sin parar; «ver cómo se seca»: gotea mucho al principio y cada vez menos
    w.out = this.wetSim ? (1 - this.wetSim.k) * this.wetSim.dry : 1.2;
    if (w.k === 0 && !this.wetSim) w.k = 1;
    const H = Math.max(0.1, this.data?.height || 1.8);
    w.h = (this.wetLevel ?? 1) * H * 1.02;
    const box = new THREE.Box3().setFromObject(this.rig.root);
    if (!this.wetSim || this.wetSim.k > 0) drip(this.rig.root, dt, this.splash, box);
    this.splash.update(dt, this.camera, this.app.engine.renderer);
  }

  // 💧 Vista previa del modo mojado (con la altura del agua elegida)
  applyWetPreview() {
    if (!this.rig || !this.wetPreview) return;
    const w = wettable(this.rig.root);
    const H = Math.max(0.1, this.data?.height || 1.8);
    w.u.uWet.value = this.wetSim ? this.wetSim.k : 1;
    w.u.uWetY.value = this.rig.root.position.y + (this.wetLevel ?? 1) * H * 1.02;
    w.u.uWetFresh.value = 1;
    w.u.uWetOrigin.value.copy(this.rig.root.position);
    w.u.uWetYaw.value = this.rig.root.rotation.y;
  }

  // Ajustes del modo mojado del modelo + vista previa
  wetSection(m) {
    const W = { ...WET_DEFAULTS, ...(m.wet || {}) };
    const sec = el('details', { class: 'species', open: this.wetOpen ? '' : null });
    sec.addEventListener('toggle', () => { this.wetOpen = sec.open; });
    sec.append(el('summary', {}, '💧 Modo mojado (al entrar en el agua)'));
    const rebuild = async () => { await ModelCache.applyMaterials(m, this.app.getBuffer); if (this.wetPreview) { await this.buildPreview(); } };
    const set = (k, v, d = true) => { m.wet = { ...(m.wet || {}), [k]: v }; if (d) { this.app.commit('Modo mojado'); rebuild(); } };
    const preview = () => { this.wetPreview = !this.wetPreview; this.wetSim = null; this.buildPreview(); this.renderRight(); };
    sec.append(
      row('', check(W.enabled !== false, (v) => set('enabled', v), 'Se moja (oscurece, brilla y gotea)')),
      row('Oscurecer', slider(W.darken, (v, d) => set('darken', v, d), { min: 0, max: 0.9, step: 0.05 })),
      row('Brillo (rugosidad)', slider(W.gloss, (v, d) => set('gloss', v, d), { min: 0, max: 1, step: 0.01 })),
      row('Reflejo del cielo', slider(W.reflect, (v, d) => set('reflect', v, d), { min: 0, max: 2, step: 0.05 })),
      row('Tinte', color(W.tint, (v, d) => set('tint', v, d))),
      row('Secado (s)', slider(W.dry, (v, d) => set('dry', v, d), { min: 1, max: 120, step: 1 })),
      el('div', { class: 'section-title' }, 'Gotas pegadas al cuerpo'),
      row('Cantidad / intensidad', slider(W.drops ?? 1, (v, d) => set('drops', v, d), { min: 0, max: 2, step: 0.1 })),
      row('Regueros que resbalan', slider(W.runoff ?? 1, (v, d) => set('runoff', v, d), { min: 0, max: 2.5, step: 0.1 })),
      el('div', { class: 'section-title' }, 'Gotas que caen al suelo (billboard)'),
      row('Cantidad de goteo', slider(W.drip, (v, d) => set('drip', v, d), { min: 0, max: 3, step: 0.1 })),
      row('Tamaño de gota', slider(W.dropSize ?? 1, (v, d) => set('dropSize', v, d), { min: 0.3, max: 3, step: 0.1 })),
      row('Alargamiento (chorro)', slider(W.streak ?? 1, (v, d) => set('streak', v, d), { min: 0, max: 3, step: 0.1 })),
      el('div', { class: 'btn-row' },
        button(this.wetPreview ? '💧 Quitar vista mojado' : '💧 Ver mojado', preview, this.wetPreview ? 'small active' : 'small'),
        this.wetPreview ? button('▶ Ver cómo se seca', () => { this.wetSim = { k: 1, dry: W.dry }; this.applyWetPreview(); }, 'small') : null,
        m.wet ? button('Restablecer', () => { delete m.wet; this.app.commit('Modo mojado'); rebuild(); this.renderRight(); }, 'small') : null),
      this.wetPreview ? row('Altura del agua', slider(this.wetLevel ?? 1, (v) => { this.wetLevel = v; this.applyWetPreview(); }, { min: 0, max: 1, step: 0.01 })) : null,
      hint('Oscurecer: cuánto se oscurece al empaparse. Brillo: 0 = como un espejo, 1 = mate (no brilla). Tinte: color que toma lo mojado (blanco = sin tinte). Cada material puede no mojarse o mojarse más o menos (dentro de cada material, abajo).'));

    return sec;
  }

  // ---------- 🧪 Physics test: probar la tela sin lanzar el juego ----------
  // Este panel vive en la pestaña «Dinámico» (donde están los pinceles y la colisión).
  physicsSection() {
    const shape = this.testShapeSel;
    const R = () => this.renderRight();
    const chars = this.project.characters || [];
    const charOptions = { __default__: '🧍 Personaje genérico', ...Object.fromEntries(chars.map((c) => [c.id, c.name || 'Personaje'])) };
    const charId = chars.some((c) => c.id === this.testCharId) ? this.testCharId : '__default__';
    const sec = section('🧪 Physics test (sin lanzar el juego)', help("**Physics test**\nPrueba la física del modelo directamente en el editor, sin lanzar el juego.\n\n**Para qué sirve**\n- Verificar colisiones, caída, rebote y comportamiento físico.\n- Probar la ropa contra un shape o contra un personaje real.\n- Ajustar parámetros antes de probar en una partida.\n\n**Consejo**\nÚsalo después de cambiar colisionadores o propiedades físicas para validar rápido.", "assets/hints/model-physics-test.gif"),
      hint('Crea una esfera, un cubo o un personaje en el visor y muévelo con los gizmos. La tela pintada choca con él en tiempo real, igual que chocaría con el jugador.'),
      row('Objeto', select({ sphere: '● Esfera', box: '■ Cubo', character: '🧍 Personaje' }, shape, (v) => { this.testShapeSel = v; R(); })),
      shape === 'character'
        ? row('Personaje', select(charOptions, charId, (v) => {
          this.testCharId = v === '__default__' ? null : v;
          if (this.testShape?.shape === 'character') this.testPhysics();
          else R();
        }))
        : row('Tamaño (m)', slider(this.testRadius, (v) => { this.testRadius = v; }, { min: 0.1, max: 1.5, step: 0.05 })),
      el('div', { class: 'btn-row' },
        button(this.testShape ? '🧪 Cambiar test' : '🧪 Test Physics', () => this.testPhysics(), 'primary small'),
        this.testShape ? button('🗑 Quitar test', () => this.clearPhysicsTest(), 'small danger') : null),
      el('div', { class: 'section-title' }, 'Gizmos'),
      el('div', { class: 'btn-row' },
        ...[['translate', '✥ Mover (W)'], ['rotate', '⟲ Girar (E)'], ['scale', '⤢ Escalar (R)']]
          .map(([k, l]) => button(l, () => this.setGizmo(k), this.gizmoMode === k ? 'active small' : 'small'))),
      hint('Arrastra el gizmo sobre la ropa: se adapta a la forma y no la atraviesa aunque la muevas rápido. Si no ves el shape, acércalo con la rueda del ratón.'));
    return sec;
  }

  setGizmo(mode) {
    this.gizmoMode = mode;
    this.attachGizmo();
    this.renderRight();
  }

  attachGizmo() {
    if (!this.tc) return;
    this.tc.detach();
    if (!this.active || !this.testShape?.mesh) return;
    this.tc.setMode(this.gizmoMode);
    this.tc.setSpace('local');
    this.tc.attach(this.testShape.mesh);
  }

  // Crea (o reconstruye) el objeto de prueba. Se añade a this.scene, que ya es
  // collideRoots del editor, así que DynZones lo detecta como obstáculo del mundo.
  // Con un personaje, además se pasa como playerRig para probar la colisión exacta
  // del jugador (cilindro + mallas del cuerpo) sin lanzar el juego.
  async testPhysics() {
    if (this.testShape) this.clearPhysicsTest(false);
    const kind = this.testShapeSel === 'character' ? 'character' : (this.testShapeSel === 'box' ? 'box' : 'sphere');
    const target = this.orbit?.target || new THREE.Vector3(0, 0.9, 0);
    if (kind === 'character') {
      const ch = this.testCharId ? (this.project.characters || []).find((c) => c.id === this.testCharId) : null;
      if (ch?.modelId) {
        const m = (this.project.models || []).find((x) => x.id === ch.modelId);
        if (m) {
          try { await ModelCache.prepare(m, this.app.getBuffer, this.project.assets); }
          catch (e) { this.app.log?.warn?.('Modelo de prueba: ' + e.message); }
        }
      }
      const rig = buildRig(ch || null);
      rig.dyn?.dispose(); rig.dyn = null;   // el personaje de test solo es obstáculo
      const root = rig.root;
      root.position.copy(target).add(new THREE.Vector3(0, -0.9, 0.35));
      root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) o.userData.dynCollide = true; });
      this.scene.add(root);
      root.updateMatrixWorld(true);
      this.testShape = { mesh: root, shape: 'character', radius: 0.35, rig };
      this.status = '🧍 Personaje de prueba en el visor. Muévelo con W/E/R sobre la tela para probar la colisión del jugador.';
    } else {
      const r = Math.max(0.1, Number(this.testRadius) || 0.45);
      const geometry = kind === 'box'
        ? new THREE.BoxGeometry(r * 2, r * 2, r * 2, 4, 4, 4)
        : new THREE.SphereGeometry(r, 24, 16);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xff3344, roughness: 0.45 }));
      mesh.position.copy(target).add(new THREE.Vector3(0, 0.55, 0.35));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.dynCollide = true;   // marcado como obstáculo para la tela
      this.scene.add(mesh);
      this.testShape = { mesh, shape: kind, radius: r };
      this.status = `🧪 ${kind === 'box' ? 'Cubo' : 'Esfera'} de prueba en el visor. Muévelo con W/E/R sobre la tela para ver cómo choca.`;
    }
    this.attachGizmo();
    this.renderOverlay();
    this.renderRight();
  }

  clearPhysicsTest(rerender = true) {
    if (!this.testShape) return;
    this.tc?.detach();
    const { mesh, rig } = this.testShape;
    this.scene.remove(mesh);
    if (rig) { rig.dyn?.dispose(); disposeObject(mesh); }
    else { mesh.geometry.dispose(); mesh.material.dispose(); }
    this.testShape = null;
    this.status = '';
    if (rerender) { this.renderOverlay(); this.renderRight(); }
  }

  refresh() {
    if (!this.modeling) this.buildPreview();
    this.renderPanels();
  }

  async buildPreview() {
    this.clearReferences();
    if (this.rig) { this.rig.dyn?.dispose(); this.scene.remove(this.rig.root); disposeObject(this.rig.root); this.rig = null; }
    const m = this.model;
    if (!m?.assetId) return;
    this.status = 'Cargando…';
    this.renderOverlay();
    try {
      const data = await ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || this.project.assets?.[id]), this.project.assets);
      if (this.model !== m) return;
      if (this.rig) { this.rig.dyn?.dispose(); this.scene.remove(this.rig.root); disposeObject(this.rig.root); }
      this.rig = instantiateModel(data);
      if (this.refractPreview) {
        // si el material no tiene refracción, se la damos solo en la vista previa
        // (no se guarda en el proyecto) para que el efecto se vea al instante
        this.rig.root.traverse((o) => {
          if (!o.isMesh && !o.isSkinnedMesh) return;
          for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
            if (m?.userData && !(m.userData.refractCfg?.k > 0)) {
              m.userData.refractCfg = { preset: 'cristal', k: 0.62, scale: 1.4, chroma: 0.12, tint: '#dff3ff', mode: 0 };
            }
          }
        });
      }
      refractable(this.rig.root);
      this.scene.add(this.rig.root);
      const it = this.project.items.find((i) => i.id === this.heldItemId);
      if (it) this.rig.handR.add(buildItem(it));
      const clip = data.allClips.find((c) => c.key === this.previewKey) || data.allClips.find((c) => c.key === m.anims.idle) || data.allClips[0];
      this.previewKey = clip?.key || null;
      if (this.autorig?.active) { this.rig.root.userData.autoRigPose = true; this.rig.mixer.stopAllAction(); }
      else previewClip(this.rig, clip?.clip);
      const h = Math.max(1, data.height);
      if (this.camera.far < h * 20) { this.camera.far = Math.max(500, h * 20); this.camera.updateProjectionMatrix(); }
      this.orbit.target.set(0, h * 0.5, 0);
      if (this._fitFor !== m.id) { this.camera.position.set(h * 1.6, h * 1.1, h * 2.4); this._fitFor = m.id; }
      this.status = '';
      this.data = data;
      this.autorig?.onPreview();
      this.dyn?.onPreview();
      if (this.wetPreview) this.applyWetPreview();
      const k0 = Math.max(0.0001, Number(m.scale) || 1), a0 = m.scaleXYZ || [1, 1, 1];
      this._appliedScale = [0, 1, 2].map((i) => k0 * Math.max(0.0001, Number(a0[i]) || 1));
      this.renderPanels();
      if (this.showRefs) this.buildReferences();
    } catch (e) {
      this.status = '⚠ ' + e.message;
      this.renderOverlay();
    }
  }

  // Mueve el deslizador de escala sin volver a leer el archivo; al soltar, changed() guarda y reconstruye.
  previewScale() {
    const rig = this.rig, m = this.model;
    if (!rig?.root?.children?.[0] || !m) return;
    const inner = rig.root.children[0];
    const k = Math.max(0.0001, Number(m.scale) || 1), a = m.scaleXYZ || [1, 1, 1];
    const want = [0, 1, 2].map((i) => k * Math.max(0.0001, Number(a[i]) || 1));
    const prev = this._appliedScale || [1, 1, 1];
    const ratio = want.map((v, i) => v / (prev[i] || 1));
    for (let i = 0; i < 3; i++) inner.scale.setComponent(i, inner.scale.getComponent(i) * ratio[i]);
    inner.position.y = (rig.data?.yOffset || 0) * ratio[1];
    this._appliedScale = want;
    if (this.showRefs) this.buildReferences();
  }

  async readBuffer(name, ext, buffer) {
    const id = uid('ast');
    await AssetStore.put(id, buffer);
    this.project.assets[id] = { name, ext, size: buffer.byteLength };
    return { id, ext, size: buffer.byteLength };
  }

  // Añade un modelo desde un archivo ya leído (importación local o descarga) y lo comparte en la galería.
  // files: archivos que acompañan al modelo (.bin y texturas de un .gltf), si se eligieron varios.
  async importBuffer({ name, ext, buffer, files = [] }, L = null) {
    if (!MODEL_EXTS.includes(ext)) throw new Error('Formato no soportado: usa FBX, GLB, GLTF, OBJ o un ZIP con el modelo y sus texturas');
    // se guarda como GLB optimizado (más rápido y menos memoria) con los huesos con nombres de Mixamo
    let conv = null;
    if (ext !== 'gltf') {
      try {
        const { importAsGLB } = await import('../engine/ModelImport.js');
        conv = await importAsGLB(buffer, ext, { onStep: (t, p) => L?.step(t, 0.15 + p * 0.3) });
      } catch (e) { this.app.log(`No se pudo pasar «${name}» a GLB (se usa el archivo original): ${e.message}`, 'warn'); }
    }
    if (conv) {
      buffer = conv.buffer; ext = 'glb'; name = String(name).replace(/\.[^.]+$/, '') + '.glb';
      this.app.log(`«${name}» guardado como GLB optimizado: ${fmtSize(conv.before)} → ${fmtSize(conv.after)}${conv.renamed ? ` · ${conv.renamed} huesos con nombre de Mixamo` : ''}`);
    }
    const a = await this.readBuffer(name, ext, buffer);
    const ids = [a.id];
    let m = null;
    try {
      const extra = [];
      for (const f of files) {
        const fe = extOf(f.name);
        if (!GLTF_SIDECAR_EXTS.has(fe)) continue;
        const fname = f.webkitRelativePath || f.name;
        const r = await this.readBuffer(fname, fe, await f.arrayBuffer());
        ids.push(r.id);
        extra.push({ assetId: r.id, name: fname, ext: fe, size: r.size });
      }
      m = newModel({ name: String(name).replace(/\.[^.]+$/, ''), assetId: a.id, ext, files: extra });
      this.project.models.push(m);
      this.selectedId = m.id;
      this.previewKey = null;
      await L?.step('Leyendo el modelo, texturas y animaciones… (los modelos grandes tardan un poco; luego queda en memoria)', 0.45);
      const data = await ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || this.project.assets?.[id]), this.project.assets);
      await L?.step('Preparando animaciones…', 0.85);
      let skinned = false;
      data.template.traverse((o) => { if (o.isSkinnedMesh) skinned = true; });
      if (!skinned) m.kind = 'object';
      // GLB/FBX a veces vienen en centímetros o en unidades enormes: si el tamaño
      // está fuera de escala, se normaliza a ~1 m al importar (se puede cambiar después).
      let fitted = null;
      if (m.kind === 'object' && Number.isFinite(data.height) && data.height > 0 && (data.height > 3 || data.height < 0.3)) {
        const k = Math.min(100, Math.max(0.0001, 1 / data.height));
        m.scale = +k.toFixed(5);
        fitted = data.height * k;
      }
      // formato real (el de dentro del zip) y ¿viene tumbado?
      const file = await ModelCache.loadFile(m.assetId, m.ext, (id, meta) => AssetStore.get(id, meta || this.project.assets?.[id]), this.project.assets);
      if (file.ext && file.ext !== m.ext) m.srcExt = file.ext;
      const up = guessUpright(file.scene, skinned);
      if (up) { m.upFix = up; this.app.toast('El modelo venía tumbado: lo he puesto de pie (si no, usa «Orientación»)'); }
      m.anims = ModelCache.autoMap(m, data.allClips);
      ModelCache.invalidate(m.id);
      await ModelCache.prepare(m, (id, meta) => AssetStore.get(id, meta || this.project.assets?.[id]), this.project.assets);
      this.app.commit('Importar modelo');
      this.app.toast(`Modelo importado (${fmtSize(a.size)}, ${data.allClips.length} animaciones${extra.length ? `, ${extra.length} archivo(s) aparte` : ''}${fitted ? ` · tamaño ajustado a ${fitted.toFixed(2)} m` : ''})`);
      this.app.shareModels?.()?.then?.(() => this.loadGallery(true));   // galería compartida + miniatura, también con autoguardado desactivado
      return m;
    } catch (e) {
      if (m) {
        this.project.models = this.project.models.filter((x) => x !== m);
        ModelCache.invalidate(m.id);
        this.selectedId = this.project.models[0]?.id || null;
      }
      for (const id of ids) { delete this.project.assets[id]; AssetStore.remove(id); ModelCache.invalidateFile(id); }
      throw e;
    }
  }

  // ⚡ Optimizar: archivo más pequeño (texturas WebP y más pequeñas, geometría comprimida, animaciones sin claves repetidas)
  optimizeSection(m, meta) {
    if ((m.ext || '').toLowerCase() !== 'glb') {
      if (!['fbx', 'obj', 'zip'].includes((m.ext || '').toLowerCase())) return section('⚡ Optimizar', hint('Este formato (.gltf con archivos aparte) se queda como está.'));
      return section('⚡ Optimizar',
        hint(`Este modelo está en ${String(m.ext).toUpperCase()}. Pásalo a GLB optimizado: carga más rápido, gasta menos memoria y sus huesos toman los nombres de Mixamo. Sus animaciones y ajustes se conservan.`),
        el('div', { class: 'btn-row' }, button('⚡ Convertir a GLB optimizado', () => this.convertModel(m), 'primary')));
    }
    this._optMax ??= 2048;
    return section('⚡ Optimizar',
      help('**Optimizar el modelo**\nHace el archivo mucho más pequeño sin que se note de cerca:\n- Las texturas pasan a WebP y las muy grandes se reducen al tamaño elegido.\n- La geometría se comprime sin perder nada.\n- Se quitan datos repetidos y claves de animación que no cambian nada.\n\n**Consejo**\nAl compilar el juego los modelos GLB se optimizan solos; esto sirve para que tu proyecto también ocupe menos y cargue antes.'),
      row('Texturas como máximo', select({ 1024: '1024 px', 2048: '2048 px (recomendado)', 4096: '4096 px', 0: 'No reducir (solo WebP)' }, String(this._optMax), (v) => { this._optMax = +v; })),
      hint(meta ? `Ahora ocupa ${fmtSize(meta.size)}.` : ''),
      el('div', { class: 'btn-row' }, button('⚡ Optimizar modelo', () => this.optimizeModel(m), 'primary', 'Comprime texturas y geometría. Se puede deshacer con Ctrl+Z mientras no cierres el proyecto')));
  }

  // FBX/OBJ/ZIP ya importado → GLB optimizado, conservando las animaciones asignadas
  async convertModel(m) {
    await withLoading('Convirtiendo ' + m.name, async (L) => {
      const old = m.assetId;
      const buf = await this.app.getBuffer(old);
      const { importAsGLB } = await import('../engine/ModelImport.js');
      let r;
      try { r = await importAsGLB(buf, (m.ext || '').toLowerCase(), { onStep: (t, p) => L.step(t, p * 0.85) }); } catch (e) { this.app.toast('No se pudo convertir: ' + e.message); return; }
      if (!r) { this.app.toast('Este modelo no se puede convertir'); return; }
      await this.replaceModelBuffer(m, r.buffer, L);
      // las animaciones del propio archivo se llamaban «archivo#n»: se pasan al archivo nuevo
      const swap = (k) => (typeof k === 'string' && k.startsWith(old + '#') ? m.assetId + k.slice(old.length) : k);
      for (const k of Object.keys(m.anims || {})) m.anims[k] = swap(m.anims[k]);
      if (m.combo) m.combo = m.combo.map(swap);
      const { assets, ...rest } = this.project;
      if (!JSON.stringify(rest).includes(old)) delete this.project.assets[old];
      ModelCache.invalidate(m.id);
      this.app.commit('Convertir a GLB');
      this.app.toast(`Convertido a GLB: ${fmtSize(r.before)} → ${fmtSize(r.after)}${r.renamed ? ` · ${r.renamed} huesos con nombre de Mixamo` : ''}`);
      this.previewKey = null;
      await this.buildPreview?.();
      this.renderRight?.();
    });
  }

  async optimizeModel(m) {
    await withLoading('Optimizando ' + m.name, async (L) => {
      const old = m.assetId;
      const buf = await this.app.getBuffer(old);
      const { optimizeGLB } = await import('../engine/ModelOptimizer.js');
      let r;
      try { r = await optimizeGLB(buf, { maxTex: this._optMax, rename: mixamoName, onStep: (t, p) => L.step(t, p * 0.85) }); } catch (e) { this.app.toast('No se pudo optimizar: ' + e.message); return; }
      if (r.after >= r.before * 0.97) { this.app.toast('Este modelo ya estaba optimizado'); return; }
      await this.replaceModelBuffer(m, r.buffer, L);
      // el archivo anterior deja de guardarse si ya nada lo usa (sigue en memoria por si se deshace con Ctrl+Z)
      const { assets, ...rest } = this.project;
      if (!JSON.stringify(rest).includes(old)) delete this.project.assets[old];
      this.app.commit('Optimizar modelo');
      this.app.toast(`Modelo optimizado: ${fmtSize(r.before)} → ${fmtSize(r.after)}${r.resized ? ` · ${r.resized} texturas reducidas` : ''}`);
      this.app.log(`Optimizado «${m.name}»: ${fmtSize(r.before)} → ${fmtSize(r.after)} (${r.textures} texturas a WebP)`);
      this.renderRight?.();
    });
  }

  // Cambia el archivo de un modelo por otro (p. ej. al rehacer sus huesos) sin perder sus ajustes ni animaciones.
  async replaceModelBuffer(m, buffer, L = null) {
    const old = m.assetId;
    const a = await this.readBuffer(m.name + '.glb', 'glb', buffer);
    m.assetId = a.id;
    m.ext = 'glb';
    delete m.srcExt;
    m.files = [];
    ModelCache.invalidateFile(old);
    ModelCache.invalidate(m.id);
    await L?.step('Cargando el modelo actualizado…', 0.9);
    this.previewKey = null;
    await this.buildPreview();
    return m;
  }

  // Elige el archivo de modelo entre los seleccionados; el resto son archivos aparte.
  async importFiles(files) {
    const list = [...files];
    const egdo = list.find((f) => extOf(f.name) === EGDO_EXT);
    if (egdo) return this.importEgdoFile(egdo);
    const main = list.find((f) => MODEL_EXTS.includes(extOf(f.name)));
    if (!main) return this.app.toast('Elige el archivo del modelo (.fbx, .glb, .gltf, .obj o .zip) junto a sus archivos aparte');
    await this.importModel(main, list.filter((f) => f !== main));
  }

  // Objeto EGD (.egdo): el modelo con todos sus valores, telas, animaciones y archivos
  async importEgdoFile(file) {
    await withLoading('Abriendo ' + file.name, async (L) => {
      await L.step('Leyendo el Objeto EGD…', 0.3);
      try {
        const r = await importEgdo(this.project, await file.arrayBuffer());
        this.selectedId = r.model.id;
        this.previewKey = null;
        this.dyn?.hidden?.clear?.();
        await L.step('Preparando el modelo…', 0.7);
        this.app.commit('Importar objeto EGD');
        await this.app.loadModels?.();
        this.app.toast(`Objeto «${r.model.name}» importado con todos sus ajustes`);
        this.app.shareModels?.()?.then?.(() => this.loadGallery(true));
      } catch (e) { this.app.log('No se pudo abrir el Objeto EGD: ' + e.message, 'error'); this.app.toast('No se pudo abrir: ' + e.message); }
      await L.step('Listo', 1);
    });
    this.refresh();
  }

  // ZIP (OBJ + MTL + texturas) para subir a Mixamo
  async exportForMixamo(m = this.model) {
    if (!m) return;
    try {
      const data = await ModelCache.prepare(m, this.app.getBuffer, this.project.assets);
      const { mixamoZip } = await import('../engine/MixamoExport.js');
      const bytes = await mixamoZip(data.template, m.name);
      const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: safeFile(m.name) + '-mixamo.zip' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      this.app.toast(`«${m.name}» listo para Mixamo (${fmtSize(bytes.byteLength)}): súbelo en mixamo.com → Upload Character`);
    } catch (e) { this.app.log('No se pudo exportar para Mixamo: ' + e.message, 'error'); this.app.toast('No se pudo exportar: ' + e.message); }
  }

  async exportEgdoFile(m = this.model) {
    if (!m) return;
    try {
      const thumb = this.gal?.find((x) => x.gid === 'model:' + m.id)?.thumb || '';
      const bytes = await exportEgdo(this.project, m, this.app.getBuffer, thumb);
      const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: safeFile(m.name) + '.' + EGDO_EXT });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      this.app.toast(`«${m.name}» guardado como .${EGDO_EXT} (${fmtSize(bytes.byteLength)})`);
    } catch (e) { this.app.log('No se pudo guardar el Objeto EGD: ' + e.message, 'error'); this.app.toast('No se pudo guardar: ' + e.message); }
  }

  async importModel(file, sidecars = []) {
    const ext = extOf(file.name);
    if (ext === EGDO_EXT) return this.importEgdoFile(file);
    if (!MODEL_EXTS.includes(ext)) return this.app.toast('Formato no soportado: usa FBX, GLB, GLTF, OBJ o un ZIP (modelo + texturas)');
    const mb = (file.size / 1048576).toFixed(1);
    await withLoading('Subiendo ' + file.name, async (L) => {
      await L.step(`Guardando el archivo (${mb} MB)…`, 0.15);
      try { await this.importBuffer({ name: file.name, ext, buffer: await file.arrayBuffer(), files: sidecars }, L); }
      catch (e) {
        this.app.log('No se pudo leer el modelo: ' + e.message, 'error');
        this.app.toast(ext === 'gltf'
          ? 'No se pudo leer el .gltf. Si usa .bin o texturas aparte, selecciónalos todos juntos o importa la carpeta completa.'
          : 'No se pudo leer el modelo');
      }
      await L.step('Listo', 1);
    });
    this.refresh();
  }

  async importAnims(files) {
    const m = this.model;
    if (m && await importAnimFiles(this.app, m, files)) this.refresh();
  }

  changed(label) {
    ModelCache.invalidate(this.model.id);
    this.app.commit(label);
    this.refresh();
  }

  // Guardar de verdad un modelo: atributos, zonas dinámicas, texturas y assets.
  // El projecto se escribe a disco y el modelo queda también en la galería.
  async saveModel(m = this.model) {
    if (!m) return;
    const nombre = m.name || 'Modelo';
    this.app.commit('Guardar modelo ' + nombre);
    try {
      await syncModel(this.app.project, m, this.app.getBuffer, null, (this.gal || []).find((x) => x.gid === 'model:' + m.id));
      this.loadGallery(true);
    } catch (e) {
      this.app.log?.('No se pudo guardar el modelo en la galería: ' + e.message, 'warn');
    }
    await this.app.save();
    this.app.toast('Modelo «' + nombre + '» guardado: atributos, zonas dinámicas y texturas');
  }

  // ---------- 🧊 Modelado (crear modelos desde formas básicas) ----------
  startModeling() {
    if (this.modeling) return;
    if (this.modeler) this.modeler.dispose();
    this.modeler = new Modeler(this);
    this._modelerName ??= 'Mi modelo';
    if (this.rig) this.rig.root.visible = false;
    this.modeling = true;
    this.modeler.start();
    this.renderPanels();
  }

  stopModeling() {
    if (!this.modeling) return;
    this.modeler?.stop();
    this.modeling = false;
    if (this.rig) this.rig.root.visible = true;
    this.renderPanels();
  }

  async saveModeled() {
    const name = (this._modelerName || 'Mi modelo').trim() || 'Mi modelo';
    try {
      const buffer = await this.modeler.toGLB();
      const a = await this.readBuffer(name + '.glb', 'glb', buffer);
      const m = newModel({ name, assetId: a.id, ext: 'glb', kind: 'object' });
      this.project.models.push(m);
      this.selectedId = m.id;
      this.previewKey = null;
      this.stopModeling();
      this.app.commit('Crear modelo');
      await this.app.loadModels?.();
      this.app.toast(`Modelo «${name}» creado y guardado`);
      this.app.shareModels?.()?.then?.(() => this.loadGallery(true));
      this.refresh();
    } catch (e) {
      this.app.log('No se pudo guardar el modelo: ' + e.message, 'error');
      this.app.toast('No se pudo guardar el modelo: ' + e.message);
    }
  }

  async exportModeledMixamo() {
    const name = (this._modelerName || 'Mi modelo').trim() || 'modelo';
    try {
      const { mixamoZip } = await import('../engine/MixamoExport.js');
      // exportar solo las mallas (sin el gizmo ni las capas de selección del editor)
      const root = new THREE.Group();
      for (const m of this.modeler.meshes) root.add(m.mesh.clone(false));
      const bytes = await mixamoZip(root, name);
      const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: safeFile(name) + '-mixamo.zip' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      this.app.toast(`«${name}» listo para Mixamo: súbelo en mixamo.com → Upload Character`);
    } catch (e) {
      this.app.toast('No se pudo exportar para Mixamo: ' + e.message);
    }
  }

  async exportModeledEgdo() {
    await this.saveModeled();
    const m = this.model;
    if (!m) return;
    try {
      const bytes = await exportEgdo(this.project, m, this.app.getBuffer, '');
      const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: safeFile(m.name) + '.' + EGDO_EXT });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      this.app.toast(`«${m.name}» exportado como Objeto EGD`);
    } catch (e) {
      this.app.toast('No se pudo exportar el Objeto EGD: ' + e.message);
    }
  }

  // ---------- Paneles ----------
  renderPanels() { this.renderOverlay(); this.renderLeft(); this.renderRight(); }

  renderOverlay() {
    const o = clear(this.app.overlay);
    if (this.modeling) {
      o.append(el('div', { class: 'info' }, this.modeler.mode === 'edit'
        ? `Editar: ${this.modeler.editSel === 'vertex' ? 'vértices' : this.modeler.editSel === 'edge' ? 'aristas' : 'caras'} · clic para seleccionar · Shift+clic añadir · ✥ mover · rueda zoom`
        : 'Modo Objeto: clic para seleccionar una malla · ✥/⟲/⤢ para transformarla · añade formas a la izquierda'));
      return;
    }
    o.append(el('div', { class: 'tool-group' }, check(this.showRefs, (v) => this.setReferences(v), 'Referencias')));
    o.append(el('div', { class: 'info' }, this.status || (this.model ? 'Arrastra para orbitar · Rueda para zoom' : 'Importa un modelo FBX, GLB o GLTF para empezar')));
  }

  // Medidor colocado al lado del modelo: altura real de un personaje y sus marcas.
  setReferences(on) {
    this.showRefs = !!on;
    if (this.showRefs) this.buildReferences(); else this.clearReferences();
  }

  clearReferences() {
    if (!this.refs) return;
    this.scene.remove(this.refs);
    this.refs.traverse((o) => {
      if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); return; } // la geometría del Sprite es compartida
      o.geometry?.dispose(); o.material?.dispose();
    });
    this.refs = null;
  }

  // ---------- 🧗 Alturas del jugador: desde / hasta dónde se engancha al saltar y altura agachado ----------
  ledgeValues(m) {
    const H = this.data?.height || Number(m.height) || 1.8;
    return { H, min: m.ledge?.min ?? 0.9, max: m.ledge?.max ?? Math.round(H * 1.3 * 100) / 100, crouch: m.crouchHeight ?? Math.round(H * 0.62 * 100) / 100 };
  }

  setLedgeValue(m, key, y, commit = true) {
    const v = this.ledgeValues(m);
    y = Math.round(Math.max(0.1, Math.min(v.H * 3, y)) * 100) / 100;
    if (key === 'crouch') m.crouchHeight = Math.min(v.H, Math.max(0.3, y));
    else {
      const L = { min: v.min, max: v.max };
      L[key] = y;
      if (key === 'min') L.min = Math.min(L.min, L.max - 0.1); else L.max = Math.max(L.max, L.min + 0.1);
      m.ledge = L;
    }
    this.buildLedgeGizmo();
    if (commit) this.app.commit(key === 'crouch' ? 'Altura agachado' : 'Altura de enganche');
  }

  clearLedgeGizmo() {
    const g = this.ledgeGizmo;
    if (!g) return;
    g.parent?.remove(g);
    g.traverse((o) => { if (o.isSprite) o.material.map?.dispose(); o.geometry?.dispose?.(); o.material?.dispose?.(); });
    this.ledgeGizmo = null;
  }

  buildLedgeGizmo() {
    this.clearLedgeGizmo();
    const m = this.model;
    if (this.showLedge === false || !m || m.kind !== 'character' || !this.rig || this.modeling || this.inspectorTab !== 'main') return;
    const v = this.ledgeValues(m);
    const g = new THREE.Group();
    g.name = 'Alturas del jugador';
    g.userData.handles = [];
    const R = Math.max(0.45, v.H * 0.3);
    const level = (key, y, color, text) => {
      const c = new THREE.Color(color);
      const grp = new THREE.Group();
      grp.position.y = y;
      const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.025, R, 64), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(R - 0.025, 64), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true, opacity: 0.1, depthWrite: false }));
      ring.rotation.x = fill.rotation.x = -Math.PI / 2;
      ring.renderOrder = 997;
      const handle = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.05, v.H * 0.035), 16, 12), new THREE.MeshBasicMaterial({ color: c, depthTest: false }));
      handle.position.set(R, 0, 0);
      handle.renderOrder = 999;
      handle.userData.ledgeKey = key;
      g.userData.handles.push(handle);
      const lab = refLabel(text, false, color);
      lab.scale.multiplyScalar(1.5);
      lab.position.set(-R - 0.42, 0.02, 0);
      grp.add(fill, ring, handle, lab);
      g.add(grp);
    };
    // zona en la que se engancha: entre las dos alturas
    const band = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Math.max(0.01, v.max - v.min), 48, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false }));
    band.position.y = (v.min + v.max) / 2;
    g.add(band);
    level('min', v.min, '#7dff9a', `🧗 desde ${v.min.toFixed(2)} m`);
    level('max', v.max, '#ffb84d', `🧗 hasta ${v.max.toFixed(2)} m`);
    level('crouch', v.crouch, '#6fb7ff', `🧎 agachado ${v.crouch.toFixed(2)} m`);
    this.scene.add(g);
    this.ledgeGizmo = g;
  }

  ledgeSection(m) {
    const v = this.ledgeValues(m);
    return section('🧗 Salto, enganche y agachado', help("**Salto, enganche y agachado**\nSi este modelo es el del jugador:\n\n- **Se engancha desde / hasta**: al saltar delante de un muro, un bordillo o una roca, se agarra y trepa si el borde está entre estas dos alturas (medidas desde los pies). Más alto = llega a bordes más altos.\n- **Altura agachado**: lo que mide agachado (con **Ctrl**). Así puede pasar por debajo de mesas o conductos.\n\nEn la vista 3D se ven como discos de colores: **arrastra las bolitas** arriba o abajo para cambiarlas.\n\nAnimaciones de agachado: pestaña 🎬 Animaciones → 🧎 Agachado."),
      row('', check(this.showLedge !== false, (x) => { this.showLedge = x; this.buildLedgeGizmo(); }, '👁 Ver las alturas en la vista 3D')),
      row('🧗 Se engancha desde (m)', num(v.min, (x) => this.setLedgeValue(m, 'min', x), { step: 0.05, min: 0.1 })),
      row('🧗 Hasta (m)', num(v.max, (x) => this.setLedgeValue(m, 'max', x), { step: 0.05, min: 0.2 })),
      row('🧎 Altura agachado (m)', num(v.crouch, (x) => this.setLedgeValue(m, 'crouch', x), { step: 0.05, min: 0.3 })),
      hint(`Mide ${v.H.toFixed(2)} m de pie. Arrastra las bolitas 🟢 🟠 🔵 en la vista para cambiarlas.`),
      el('div', { class: 'btn-row' }, button('↺ Valores por defecto', () => { delete m.ledge; delete m.crouchHeight; this.app.commit('Alturas por defecto'); this.renderRight(); }, 'small')));
  }

  buildReferences() {
    this.clearReferences();
    if (!this.showRefs || !this.rig?.root) return;
    const H = Math.max(0.05, Number(this.model?.height) || 1.8);
    const box = new THREE.Box3().setFromObject(this.rig.root);
    const wide = Number.isFinite(box.max.x) ? Math.max(0.2, box.max.x - box.min.x) : 1;
    const x = (Number.isFinite(box.max.x) ? box.max.x : wide * 0.5) + Math.max(0.35, wide * 0.35);
    const g = new THREE.Group();
    g.name = 'Referencias';
    const lineMat = new THREE.LineBasicMaterial({ color: 0x58d0ff, transparent: true, opacity: 0.95, depthTest: false });
    const line = (a, b, mat = lineMat) => {
      const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
      const l = new THREE.Line(geo, mat);
      l.renderOrder = 999;
      return l;
    };
    const V = THREE.Vector3;
    g.add(line(new V(x, 0, 0), new V(x, H, 0)));
    const step = H <= 0.6 ? 0.1 : H <= 3 ? 0.25 : 0.5;
    for (let y = 0; y <= H + 1e-6; y += step) {
      const major = Math.abs(y / 1 - Math.round(y / 1)) < 1e-4;
      g.add(line(new V(x - (major ? 0.16 : 0.09), y, 0), new V(x + (major ? 0.16 : 0.09), y, 0)));
      const t = y.toFixed(2).replace(/\.00$/, '');
      const lab = refLabel(t + ' m');
      lab.position.set(x + 0.12, y, 0);
      g.add(lab);
    }
    const top = refLabel('Personaje ' + H.toFixed(2).replace(/\.?0+$/, '') + ' m', true);
    top.position.set(x + 0.42, H + 0.16, 0);
    g.add(top);
    // Silueta translúcida para comparar de un vistazo la altura del modelo.
    const ghost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, H, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x58d0ff, wireframe: true, transparent: true, opacity: 0.22, depthTest: false }));
    ghost.position.set(x + 0.5, H * 0.5, 0);
    ghost.renderOrder = 998;
    g.add(ghost);
    this.scene.add(g);
    this.refs = g;
  }

  // modelos de la galería compartida (de todos los proyectos)
  loadGallery(force = false) {
    if (this._galP && !force) return this._galP;
    this._galP = withBadge('Leyendo la galería de modelos…', () => Gallery.list()).then((l) => { this.gal = (l || []).filter((x) => x.kind === 'model'); this.renderLeft(); return this.gal; }).catch(() => { this.gal = []; return []; });
    return this._galP;
  }

  catOf(m) { return m.category || this.gal?.find((x) => x.gid === 'model:' + m.id)?.category || ''; }

  // un modelo de otro proyecto: se trae a este (con sus archivos y su configuración)
  async useGalleryModel(x) {
    try {
      await withLoading('Trayendo modelo de la galería', async (L) => {
        await L.step('Copiando los archivos…', 0.3);
        const r = await importEntry(this.project, x.gid);
        await L.step('Preparando el modelo…', 0.7);
        if (r.main) { normalizeModel(r.main); if (x.category && !r.main.category) r.main.category = x.category; }
        this.app.commit('Modelo de la galería');
        this.app.loadModels();
        this.selectedId = r.main?.id || null;
        this.previewKey = null;
        this.refresh();
        await L.step('Listo', 1);
      });
    } catch (e) { this.app.toast('No se pudo traer el modelo: ' + e.message); }
  }

  renderLeft() {
    const L = clear(this.app.left);
    if (this.modeling) {
      L.append(section('🧊 Modelando', hint('Estás creando un modelo con formas básicas. Usa el panel de la derecha para añadir formas, editar y guardar.'),
        el('div', { class: 'btn-row' },
          button('💾 Guardar modelo', () => this.saveModeled(), 'primary small'),
          button('✕ Salir sin guardar', () => this.stopModeling(), 'small danger'))));
    }
    const list = el('div', { class: 'list' });
    if (!this.gal) this.loadGallery();
    // todos los modelos: los del proyecto y los de los demás proyectos (🌐), por categorías
    const mine = new Set(this.project.models.map((m) => 'model:' + m.id));
    const rows = [
      ...this.project.models.map((m) => ({ m, cat: this.catOf(m), name: m.name })),
      ...(this.gal || []).filter((x) => !mine.has(x.gid)).map((x) => ({ x, cat: x.category || '', name: x.name })),
    ];
    const cats = [...new Set(rows.map((r) => r.cat))].sort((a, b) => (!a) - (!b) || a.localeCompare(b));
    for (const c of cats) {
      if (cats.length > 1 || c) list.append(el('div', { class: 'ml-cat' }, c || 'Sin categoría'));
      for (const r of rows.filter((q) => q.cat === c).sort((a, b) => a.name.localeCompare(b.name))) {
        if (r.m) {
          const m = r.m;
          list.append(listItem(m.name, {
            icon: m.kind === 'character' ? '🧍' : '📦',
            active: m.id === this.selectedId,
            onClick: () => { if (this.selectedId !== m.id) this.dyn?.hidden.clear(); this.selectedId = m.id; this.previewKey = null; this.refresh(); },
            extra: el('span', { class: 'row-inputs' },
              button('💾', (ev) => { ev.stopPropagation(); this.saveModel(m); }, 'small', 'Guardar este modelo (atributos, zonas dinámicas y texturas)'),
              el('span', { class: 'tag' }, (m.srcExt || m.ext).toUpperCase())),
          }));
        } else {
          const x = r.x;
          list.append(listItem(x.name, { icon: x.thumb ? el('img', { src: x.thumb, style: { width: '18px', height: '18px', borderRadius: '3px', objectFit: 'cover' } }) : '📦', onClick: () => this.useGalleryModel(x), extra: el('span', { class: 'tag', title: 'De otro proyecto' + (x.from ? ': ' + x.from : '') + ' · clic para usarlo aquí' }, '🌐') }));
        }
      }
    }
    L.append(section('📦 Modelos 3D', help("**Modelos 3D**\nLista de modelos 3D importados en el proyecto.\n\n**Qué puedes hacer**\n- Importar modelos FBX/GLB/GLTF (con .bin y texturas) u OBJ.\n- Seleccionar un modelo para editar sus materiales, escala, animaciones y física.\n- Organizar assets 3D del proyecto.\n\n**Consejo**\nPara un .gltf con archivos aparte, selecciónalos todos a la vez o importa la carpeta completa.", "assets/hints/model-list.gif"),
      list.children.length ? list : emptyState('📦', 'Aún no hay modelos 3D', 'Los modelos 3D son personajes, objetos o edificios hechos en otros programas o descargados gratis. Impórtalos con el botón de abajo o búscalos en «Descargar modelos gratis».'),
      button('⬆ Importar modelo (FBX, GLB, GLTF, ZIP, EGDO…)', () => this.fileInput.click(), 'primary block'),
      button('🧊 Crear modelo desde formas básicas', () => this.startModeling(), 'block', 'Crea un modelo 3D nuevo con cubos, esferas, extrusión y materiales, estilo Blender'),
      button('📁 Importar carpeta GLTF (.gltf + .bin + texturas)', () => this.gltfDirInput.click(), 'block'),
      hint('Con GLTF, elige el .gltf y su .bin/texturas a la vez (o importa la carpeta). Un ZIP con todo también funciona.'),
      button('🌐 Descargar modelos gratis', () => openModelDownloadDialog(this.app), 'block'),
      button('🖼 Galería de modelos', () => openModelLibraryDialog(this.app), 'block'),
      button(`🎞 Biblioteca de animaciones (${(this.project.animations || []).length})`, () => this.app.openAnimLibrary(this.model), 'block', 'Animaciones compartidas por todos los personajes, con vista previa')));
    L.append(section('Cómo usar Mixamo', help("**Cómo usar Mixamo**\nGuía rápida para importar y usar personajes/animaciones de Mixamo.\n\n**Flujo típico**\n1. Descarga el personaje o animación desde Mixamo.\n2. Impórtalo en el proyecto.\n3. Ajusta escala, materiales y asigna animaciones.\n\n**Consejo**\nMantén una convención de nombres para clips (Idle, Walk, Run) para facilitar su uso en personajes.", "assets/hints/model-mixamo.gif"),
      el('ol', { class: 'hint', style: { paddingLeft: '18px', margin: '4px 0' } },
        el('li', {}, 'Entra en mixamo.com (gratis con cuenta de Adobe) y elige un personaje o sube el tuyo.'),
        el('li', {}, 'Descarga el personaje: Format FBX Binary, Skin "With Skin", Pose "T-pose".'),
        el('li', {}, 'Busca animaciones (Idle, Walking, Running, Jump, Sword Slash, Hit Reaction…) y descárgalas en FBX con "Without Skin". En andar y correr marca "In Place".'),
        el('li', {}, 'Importa aquí el personaje y luego sus animaciones: se asignan solas por el nombre del archivo.'),
        el('li', {}, 'Pulsa "Crear personaje" y elígelo como jugador o NPC.')),
      hint('También sirven modelos GLB/GLTF (Sketchfab, Blender…). Los objetos sin esqueleto se usan como decorado con "Colocar en la escena".')));
  }

  renderRight() {
    const R = clear(this.app.right);
    queueMicrotask(() => this.buildLedgeGizmo());   // discos de alturas (solo en la pestaña 📝 Modelo de un personaje)
    if (this.modeling) { R.append(this.modeler.section()); return; }
    const m = this.model;
    if (!m) { R.append(section('Modelo', help("**Modelo**\nPanel de propiedades del modelo seleccionado.\n\n**Qué puedes hacer**\n- Ver información del modelo.\n- Acceder a ajustes de escala, materiales, física, animaciones y uso.\n\n**Consejo**\nSi importas un modelo nuevo, revisa primero escala y orientación antes de configurar animaciones.", "assets/hints/model-inspector.gif"), hint('Selecciona o importa un modelo.'))); return; }
    const data = ModelCache.get(m.id);
    const meta = this.project.assets[m.assetId];
    // Pestañas del inspector: todo lo del modelo seleccionado, sin tener que buscar entre secciones.
    const tabs = [
      { id: 'main', icon: '📝', label: 'Modelo' },
      { id: 'scale', icon: '📏', label: 'Escala' },
      ...(data ? [{ id: 'materials', icon: '🎨', label: 'Materiales' }] : []),
      ...(data && this.dyn ? [{ id: 'dyn', icon: '🌀', label: 'Dinámico' }] : []),
      ...(data && this.autorig ? [{ id: 'bones', icon: '🦴', label: 'Huesos' }] : []),
      { id: 'anim', icon: '🎬', label: 'Animaciones' },
      { id: 'uses', icon: '🔗', label: 'Usos' },
    ];
    if (!tabs.some((t) => t.id === this.inspectorTab)) this.inspectorTab = tabs[0].id;
    R.append(inspectorTabs(tabs, this.inspectorTab, (id) => {
      // al salir de «Huesos» se quitan los puntos; al volver, salen como los dejaste
      if (this.autorig?.active && id !== 'bones') this.autorig.stop();
      this.inspectorTab = id;
      this.app.right.scrollTop = 0;
      if (id === 'bones' && this.autorig && !this.autorig.active && this.model?.rigMarkers && this.rig) return this.autorig.start();
      this.renderRight();
    }));
    const tab = this.inspectorTab;
    if (data && this.dyn) this.dyn.applyHidden();

    if (tab === 'main') {
      R.append(section('Modelo', help("**Modelo**\nSección de configuración: Modelo.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/model-modelo.gif"),
        row('Nombre', text(m.name, (v) => { m.name = v; Gallery.update('model:' + m.id, { name: v }).catch(() => {}); const g = this.gal?.find((x) => x.gid === 'model:' + m.id); if (g) g.name = v; this.app.commit('Renombrar modelo'); this.renderLeft(); })),
        this.categoryRow(m),
        row('Tipo', select({ character: 'Personaje (con animaciones)', object: 'Objeto / decorado' }, m.kind, (v) => { m.kind = v; this.changed('Tipo de modelo'); })),
        m.kind === 'character' ? row('Altura (m)', num(m.height, (v) => { m.height = Math.max(0.01, v); this.changed('Altura'); }, { step: 0.01, min: 0.01 })) : null,
        this.orientRow(m),
        hint('Todas las animaciones van siempre «en el sitio»: se quita el desplazamiento de la cadera (también la subida de trepar) y el motor mueve al personaje.'),
        hint(`${meta?.name || ''} · ${meta ? fmtSize(meta.size) : ''}${data ? ` · ${data.height.toFixed(2)} m de alto` : ''}`),
        el('div', { class: 'btn-row' },
          m.kind === 'character' ? button('🧍 Crear personaje', () => this.createCharacter(), 'primary') : null,
          button('📍 Colocar en la escena', () => this.placeInScene()),
          button('💾 Guardar modelo', () => this.saveModel(m), 'primary', 'Guarda atributos, zonas dinámicas y texturas de este modelo'),
          button('📦 Exportar .egdo', () => this.exportEgdoFile(m), '', 'Objeto EGD: el modelo con sus telas, animaciones y ajustes en un solo archivo para llevarlo a otro proyecto'),
          button('🧍 Exportar para Mixamo', () => this.exportForMixamo(m), '', 'ZIP con el modelo (OBJ + texturas) en pose de reposo: súbelo a mixamo.com para ponerle huesos y animarlo'),
          button('Borrar', () => this.deleteModel(), 'danger'))),
        m.kind === 'character' ? this.ledgeSection(m) : null,
        this.optimizeSection(m, meta));
    } else if (tab === 'scale') {
      R.append(this.scaleSection(m, data));
    } else if (tab === 'materials') {
      m.layers ??= [];
      R.append(materialLayersPanel({ layers: m.layers, project: this.project, title: '🎨 Capas de material (encima de todo el modelo)', changed: async (label, rebuild) => {
        this.app.commit(label);
        if (!rebuild) return;
        await ModelCache.applyMaterials(m, this.app.getBuffer);
        this.buildPreview?.();
        this.app.editors.scene.lastRev = -1;
      } }), this.materialsSection(m, data));
    } else if (tab === 'dyn') {
      // En Modo Básico todas las secciones de esta pestaña son avanzadas y se ocultan con CSS.
      // Para que no quede vacía, se muestra una explicación con acceso directo al modo Avanzado
      // (solo visible en Básico: en Avanzado la oculta la regla `.ui-advanced .basic-only`).
      R.append(el('div', { class: 'basic-only' },
        section('🌀 Dinámico',
          hint('Pinta sobre el modelo qué partes son blandas (pelo, ropa, cuerpo…) para que se muevan solas con el viento, el agua y el movimiento.'),
          el('div', { class: 'btn-row' },
            button('🛠 Ver esta sección (Modo Avanzado)', () => document.querySelector('#ui-mode button[data-m="advanced"]')?.click(), 'small primary')),
          hint('Esta pestaña completa es avanzada: pinceles, colisión de tipos y prueba de física están en Modo Avanzado.'))));
      R.append(this.physicsSection());
      const ps = this.dyn.partsSection();
      if (ps) R.append(ps);
      R.append(this.dyn.section(m));
      R.append(this.dyn.collisionSection(m));
    } else if (tab === 'bones') {
      R.append(this.autorig.section(m, data));
    } else if (tab === 'anim') {
      R.append(animationsSection(this.app, m, data, {
        previewKey: this.previewKey,
        preview: (c) => { this.previewKey = c.key; if (this.rig) previewClip(this.rig, c.clip); this.renderRight(); },
        changed: (label) => this.changed(label),
        refresh: () => this.refresh(),
      }));
    } else if (tab === 'uses') {
      R.append(this.usesSection(m));
      if (m.kind === 'character') {
        R.append(section('✋ Objeto en la mano', help("**Objeto en la mano**\nConfigura cómo se coloca este modelo cuando un personaje lo sostiene.\n\n**Qué puedes hacer**\n- Ajustar posición, rotación y escala de agarre.\n- Definir el punto de anclaje en la mano.\n\n**Consejo**\nPrueba con el preview de personaje para que el objeto no atraviese la mano ni quede flotando.", "assets/hints/model-hand.gif"),
          row('Probar con', select([['', '— ninguno —'], ...this.project.items.map((i) => [i.id, i.name])], this.heldItemId, (v) => { this.heldItemId = v; this.buildPreview(); })),
          row('Rotación', vec3(m.handRot, (v) => { m.handRot = v; this.changed('Mano'); }, { step: 15 })),
          row('Desplaz.', vec3(m.handOffset, (v) => { m.handOffset = v; this.changed('Mano'); }, { step: 0.02 })),
          hint('Ajusta cómo se agarran las armas y herramientas (grados y metros).')));
      }
    }
  }

  // categoría (la misma en todos los proyectos: se guarda también en la galería)
  categoryRow(m) {
    const cur = this.catOf(m);
    const all = [...new Set([...modelCategories(), ...(this.gal || []).map((x) => x.category).filter(Boolean), ...this.project.models.map((x) => x.category).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
    const set = (v) => {
      m.category = v || undefined;
      Gallery.update('model:' + m.id, { category: v || '' }).catch(() => {});
      const g = this.gal?.find((x) => x.gid === 'model:' + m.id); if (g) g.category = v || '';
      this.app.commit('Categoría del modelo'); this.renderLeft(); this.renderRight();
    };
    return row('Categoría', select([['', 'Sin categoría'], ...all.map((c) => [c, c]), ['__new', '＋ Nueva categoría…']], cur, (v) => {
      if (v !== '__new') return set(v);
      const n = prompt('Nombre de la categoría nueva:');
      if (!n?.trim()) return this.renderRight();
      addModelCategory(n.trim()); set(n.trim());
    }));
  }

  // si el modelo viene tumbado o mirando hacia otro lado: se gira de 90 en 90 (también lo usa el generador de huesos)
  orientRow(m) {
    const f = m.upFix || [0, 0, 0];
    const turn = (i, d) => { const v = [...(m.upFix || [0, 0, 0])]; v[i] = ((v[i] + d + 540) % 360) - 180; m.upFix = v.some((x) => x) ? v : undefined; this.changed('Orientación'); };
    return el('div', {},
      el('div', { class: 'section-title' }, 'Orientación'),
      el('div', { class: 'btn-row' },
        button('⤴ De pie', () => turn(0, -90), 'small', 'Gira 90° hacia atrás (para modelos tumbados)'),
        button('⤵', () => turn(0, 90), 'small', 'Gira 90° hacia delante'),
        button('↻ Girar', () => turn(1, 90), 'small', 'Gira 90° sobre sí mismo (para que mire hacia delante)'),
        button('⟲ Lado', () => turn(2, 90), 'small', 'Gira 90° hacia un lado'),
        f.some((x) => x) ? button('↺', () => { m.upFix = undefined; this.changed('Orientación'); }, 'small', 'Como venía en el archivo') : null),
      f.some((x) => x) ? hint(`Girado X ${f[0]}° · Y ${f[1]}° · Z ${f[2]}°`) : null);
  }

  // ---------- Escala ----------
  scaleSection(m, data) {
    const k = Math.max(0.0001, Number(m.scale) || 1);
    const a = m.scaleXYZ || [1, 1, 1];
    const sec = section('📏 Escala', help("**Escala**\nAjusta el tamaño y proporciones del modelo.\n\n**Qué puedes hacer**\n- Cambiar escala uniforme o por ejes según opciones.\n- Adaptar el modelo al tamaño del mundo y del personaje.\n\n**Consejo**\nComprueba la escala con el preview con personaje o en la escena para evitar modelos desproporcionados.", "assets/hints/model-scale.gif"),
      row('Tamaño', slider(k, (v, done) => {
        m.scale = Math.max(0.0001, v);
        if (done) this.changed('Escala'); else this.previewScale();
      }, { min: 0.001, max: 5, step: 0.001 }),
        num(k, (v) => { m.scale = Math.max(0.0001, v); this.changed('Escala'); }, { step: 0.001, min: 0.0001 })),
      row('Por ejes X/Y/Z', vec3(a, (v) => { m.scaleXYZ = v; this.changed('Escala por ejes'); }, { step: 0.001, min: 0.0001 })),
      el('div', { class: 'btn-row' },
        button('↺ 1× (original)', () => { m.scale = 1; m.scaleXYZ = [1, 1, 1]; this.changed('Restablecer escala'); }, 'small'),
        m.kind !== 'character' && data ? button('📐 Ajustar a 1 m de alto', () => {
          const native = data.height / (k * (a[1] || 1));
          if (native > 0) { m.scale = +(1 / native).toFixed(4); m.scaleXYZ = [1, 1, 1]; this.changed('Ajustar escala'); }
        }, 'small') : null),
      hint(m.kind === 'character'
        ? 'Los personajes se escalan con «Altura (m)»; este valor la multiplica. La escala se guarda con el modelo y se aplica en la Escena y en el juego.'
        : 'Estira o encoge el modelo; se guarda con él y se aplica en los objetos colocados en la Escena y en el juego. Arrastra para verlo al momento.'),
      data ? hint(`Tamaño final: ${data.height.toFixed(2)} m de alto · ${data.width.toFixed(2)} m de ancho`)
        : null);
    return sec;
  }

  // ---------- Materiales ----------
  materialsSection(m, data) {
    const P = this.project;
    const list = modelMaterials(data.template);
    const sec = section(`🎨 Materiales y texturas (${list.length})`, help("**Materiales y texturas**\nEdita los materiales del modelo importado.\n\n**Qué puedes hacer**\n- Revisar materiales detectados en el modelo.\n- Ajustar colores, texturas y parámetros de material.\n- Corregir apariencia tras la importación.\n\n**Consejo**\nSi un material se ve mal, revisa primero rutas/texturas y luego parámetros de color/metal/roughness.", "assets/hints/model-materials.gif"));
    if (!list.length) { sec.append(hint('Este modelo no tiene materiales.')); return sec; }
    const texMsg = el('span', { class: 'hint tex-msg' }, texClip ? `📋 Portapapeles: ${texClip.name}` : '');
    const apply = async (label, rerender = false) => {
      this.app.commit(label);
      await ModelCache.applyMaterials(m, this.app.getBuffer);
      if (rerender) { this.buildPreview?.(); this.renderRight(); }
    };
    const thumb = (mat) => {
      const c = el('canvas', { width: 28, height: 28, class: 'mat-thumb' });
      const g = c.getContext('2d');
      g.fillStyle = mat.color ? '#' + mat.color.getHexString() : '#888'; g.fillRect(0, 0, 28, 28);
      const img = mat.map?.image;
      try { if (img && (img.width || img.videoWidth)) { g.drawImage(img, 0, 0, 28, 28); if (mat.color) { g.globalCompositeOperation = 'multiply'; g.fillStyle = '#' + mat.color.getHexString(); g.fillRect(0, 0, 28, 28); } } } catch { /* imagen no dibujable */ }
      return c;
    };
    const texThumb = (tex) => {
      const c = el('canvas', { width: 40, height: 40, class: 'mat-thumb' });
      try { if (tex?.image) c.getContext('2d').drawImage(tex.image, 0, 0, 40, 40); } catch { /* */ }
      return c;
    };
    m.materials ??= {};
    sec.append(this.wetSection(m));
    sec.append(el('div', { class: 'btn-row' },
      button(this.refractPreview ? '👓 Quitar vista vidrio' : '👓 Ver vidrio sobre imagen', () => this.toggleRefractPreview(), this.refractPreview ? 'small active' : 'small', 'Muestra el modelo sobre una imagen y deforma lo que hay detrás'),
      button('🖼 Cambiar imagen de fondo', () => this.pickRefractBg(), 'small', 'Poner cualquier imagen como fondo de prueba')));
    sec.append(hint('La vista de vidrio usa una ciudad de ejemplo; si el material no tiene deformación, se le aplica «Cristal» solo en la vista previa. Cambia la imagen para probar con una foto real.'));
    for (const e of list) {
      const mat = e.current || e.mat, ed = (m.materials[e.key] ??= {});
      const type = mat.isMeshStandardMaterial ? 'PBR' : mat.isMeshToonMaterial ? 'Toon' : mat.isMeshPhongMaterial ? 'Phong' : mat.isMeshLambertMaterial ? 'Lambert' : mat.isMeshBasicMaterial ? 'Sin luz' : mat.type;
      const det = el('details', { class: 'species' });
      det.append(el('summary', {}, thumb(mat), ` ${mat.name || 'Material'} `, el('span', { class: 'hint', style: { margin: 0, display: 'inline' } }, `· ${type} · ${e.meshes.length} malla${e.meshes.length === 1 ? '' : 's'}`)));
      const set = (k, v, d = true, rerender = false) => { ed[k] = v; if (d) apply('Material', rerender); else ModelCache.applyMaterials(m, this.app.getBuffer); };
      const rows = [];
      // tipo de material (shader), como en Blender: PBR, Toon, Sin luz, Emisión, Lambert, Phong
      {
        const origType = materialTypeOf(e.mat);
        const curType = ed.type || origType || 'pbr';
        rows.push(row('Tipo de material', select(MATERIAL_TYPES, curType, (v) => {
          if (origType && v === origType) delete ed.type; else ed.type = v;
          apply('Tipo de material', true);
        })));
      }
      if (mat.color) rows.push(row('Color', color('#' + mat.color.getHexString(), (v, d) => set('color', v, d))));
      // texturas: copiar a otro material/modelo, pegar y descargar
      for (const [slot, label] of Object.entries(TEX_SLOTS)) {
        if (!(slot in mat)) continue;
        const tex = mat[slot];
        const bytesFor = async () => {
          const id = ed[slot];
          if (id && id !== 'none') {
            const meta = P.assets[id] || {};
            return { buf: await this.app.getBuffer(id), name: meta.name || safeFile(`${mat.name}_${slot}.png`), ext: meta.ext || 'png' };
          }
          const img = tex?.image;
          if (!img) throw new Error('Ese hueco no tiene textura');
          return { buf: await imageBytes(img), name: safeFile(`${mat.name || 'material'}_${slot}.png`), ext: 'png' };
        };
        const copy = async () => {
          try {
            const { buf, name, ext } = await bytesFor();
            let assetId = ed[slot];
            if (!assetId || assetId === 'none') {
              assetId = uid('ast');
              await AssetStore.put(assetId, buf);
              P.assets[assetId] = { name, ext, size: buf.byteLength };
            }
            texClip = { assetId, ext, name };
            texMsg.textContent = `📋 Copiada «${name}». Pégala en cualquier material de este u otro modelo.`;
          } catch (err) { texMsg.textContent = '⚠ ' + err.message; }
        };
        const save = async () => {
          try {
            const { buf, name, ext } = await bytesFor();
            if (!window.egd?.saveAsset) throw new Error('Descargar texturas necesita abrir el editor con Electron (npm start).');
            const dest = await withBadge(`Guardando «${name}»…`, () => window.egd.saveAsset({ name, ext, data: new Uint8Array(buf) }));
            if (dest) texMsg.textContent = `⬇ Guardada en ${dest}`;
          } catch (err) { texMsg.textContent = '⚠ ' + err.message; }
        };
        const acts = el('div', { class: 'tex-actions' },
          button(tex ? 'Cambiar' : 'Añadir', () => this.pickTexture((id) => set(slot, id, true, true)), 'small'),
          slot === 'normalMap' ? button('✨ Crear de textura original', () => this.createNormalMap(mat, ed, set, texMsg), 'small', 'Genera un normal map a partir de la textura de color del material') : null,
          tex ? button('📋 Copiar', copy, 'small', 'Copiar esta textura para pegarla en otro material o modelo') : null,
          button('📄 Pegar', () => {
            if (!texClip) { texMsg.textContent = 'Primero copia una textura con 📋.'; return; }
            set(slot, texClip.assetId, true, true);
            texMsg.textContent = `📄 Pegada «${texClip.name}» en ${label}.`;
          }, 'small', 'Pegar la textura copiada aquí'),
          tex ? button('⬇ Descargar', save, 'small', 'Guardar la textura en el ordenador') : null,
          tex ? button('Quitar', () => set(slot, 'none', true, true), 'small') : null,
          ed[slot] !== undefined ? button('↺', () => { delete ed[slot]; apply('Textura original', true); }, 'small', 'Volver a la original') : null);
        rows.push(row(label, tex ? texThumb(tex) : el('span', { class: 'hint', style: { margin: 0 } }, 'ninguna'), acts));
      }
      if (mat.isMeshStandardMaterial) {
        rows.push(
          row('Brillo (lisura)', slider(1 - mat.roughness, (v, d) => set('roughness', +(1 - v).toFixed(3), d), { min: 0, max: 1, step: 0.01 })),
          row('Metal', slider(mat.metalness, (v, d) => set('metalness', v, d), { min: 0, max: 1, step: 0.01 })),
          row('Reflejos', slider(mat.envMapIntensity ?? 1, (v, d) => set('envMapIntensity', v, d), { min: 0, max: 3, step: 0.05 })));
        if (mat.normalMap) rows.push(row('Fuerza relieve', slider(mat.normalScale?.x ?? 1, (v, d) => set('normalScale', v, d), { min: 0, max: 3, step: 0.05 })));
      } else if (mat.isMeshPhongMaterial) {
        rows.push(
          row('Brillo', slider(mat.shininess, (v, d) => set('shininess', v, d), { min: 0, max: 200, step: 1 })),
          row('Color del brillo', color('#' + mat.specular.getHexString(), (v, d) => set('specular', v, d))));
      }
      if (mat.emissive) rows.push(
        row('Emisión (luz propia)', color('#' + mat.emissive.getHexString(), (v, d) => set('emissive', v, d))),
        row('Intensidad emisión', slider(mat.emissiveIntensity ?? 1, (v, d) => set('emissiveIntensity', v, d), { min: 0, max: 10, step: 0.05 })));
      rows.push(
        row('Opacidad', slider(mat.opacity, (v, d) => { ed.transparent = v < 1 || ed.transparent; set('opacity', v, d); }, { min: 0, max: 1, step: 0.01 })),
        row('Recorte (alpha)', slider(mat.alphaTest || 0, (v, d) => set('alphaTest', v, d, d), { min: 0, max: 1, step: 0.01 })),
        row('', check(mat.transparent, (v) => set('transparent', v), 'Transparente')),
        row('', check(mat.side === THREE.DoubleSide, (v) => set('doubleSide', v), 'Doble cara (hojas, pelo, telas)')),
        row('', check(!!mat.flatShading, (v) => set('flatShading', v), 'Sombreado plano (estilo low poly)')));
      // mojado de este material: no se moja (cristal, luces…) o se moja más / menos que el resto
      const wed = ed.wet || {};
      const setWet = (k, v, d = true) => { ed.wet = { ...(ed.wet || {}), [k]: v }; if (d) { this.app.commit('Mojado del material'); ModelCache.applyMaterials(m, this.app.getBuffer).then(() => { if (this.wetPreview) this.buildPreview(); }); } };
      rows.push(
        row('', check(!wed.off, (v) => setWet('off', !v), '💧 Se moja')),
        !wed.off ? row('Fuerza mojado', slider(wed.k ?? 1, (v, d) => setWet('k', v, d), { min: 0, max: 2, step: 0.05 })) : null);
      // refracción por textura: deforma lo que se ve a través del material (cristal, hielo, burbuja…)
      const rfr = ed.refract || {}, rpr = REFRACT_PRESETS[rfr.preset || 'none'] || REFRACT_PRESETS.none;
      const setR = (k, v, d = true) => { ed.refract = { ...rfr, [k]: v }; if (d) apply('Refracción', true); else ModelCache.applyMaterials(m, this.app.getBuffer); };
      const refrOn = !!rfr.preset && rfr.preset !== 'none';
      const refrMap = getRefractMap(rfr.map);
      rows.push(
        row('Deformación / refracción', select(Object.entries(REFRACT_PRESETS).map(([v, p]) => [v, p.label]), rfr.preset || 'none', (v) => setR('preset', v))),
        refrOn ? row('Fuerza refracción', slider(rfr.k ?? rpr.k, (v, d) => setR('k', v, d), { min: 0, max: 1, step: 0.05 })) : null,
        refrOn ? row('Tamaño del patrón', slider(rfr.scale ?? rpr.scale, (v, d) => setR('scale', v, d), { min: 0.2, max: 6, step: 0.1 })) : null,
        refrOn ? row('Aberración cromática', slider(rfr.chroma ?? rpr.chroma, (v, d) => setR('chroma', v, d), { min: 0, max: 1, step: 0.05 })) : null,
        refrOn ? row('Tinte', color(rfr.tint || rpr.tint, (v, d) => setR('tint', v, d))) : null,
        refrOn ? row('Mapa de deformación',
          refrMap ? texThumb(refrMap) : el('span', { class: 'hint', style: { margin: 0 } }, 'ninguno (usa el patrón del preset)'),
          el('div', { class: 'tex-actions' },
            button(rfr.map ? 'Cambiar' : 'Añadir', () => this.pickTexture((id) => setR('map', id)), 'small'),
            button('✨ Crear de textura original', () => this.createNormalMap(mat, ed, set, texMsg, (id) => setR('map', id)), 'small', 'Genera un normal map y lo usa para deformar la refracción'),
            rfr.map ? button('Quitar', () => setR('map', 'none'), 'small') : null)) : null);
      rows.push(el('div', { class: 'btn-row' },
        !mat.isMeshStandardMaterial && !hasPbrVersion(e.mat) ? button('Convertir a PBR (brillo y metal reales)', () => set('pbr', true, true, true), 'small') : null,
        ed.pbr ? button('Volver al material original', () => { delete ed.pbr; apply('Material original', true); }, 'small') : null,
        Object.keys(ed).length ? button('Restablecer', () => { m.materials[e.key] = {}; apply('Restablecer material', true); }, 'small') : null));
      det.append(...rows);
      sec.append(det);
    }
    sec.append(el('div', { class: 'btn-row' },
      button('⬇ Descargar todas las texturas', () => this.downloadAllTextures(m, data, texMsg), 'small'), texMsg));
    sec.append(hint('📋 Copiar guarda la textura seleccionada y 📄 Pegar la coloca en el hueco que quieras, de este material, de otro material o de otro modelo. También puedes descargarla. Los cambios se ven al momento en todos los personajes y objetos que usan este modelo.'));
    return sec;
  }

  // Guarda todas las texturas visibles del modelo en una carpeta elegida por el usuario.
  async downloadAllTextures(m, data, msg) {
    try {
      if (!window.egd?.saveAssets) throw new Error('Descargar texturas necesita abrir el editor con Electron (npm start).');
      const files = [];
      for (const e of modelMaterials(data.template)) {
        for (const slot of Object.keys(TEX_SLOTS)) {
          const tex = (e.current || e.mat)?.[slot];
          if (!tex?.image) continue;
          const id = m.materials?.[e.key]?.[slot];
          if (id && id !== 'none' && this.project.assets?.[id]) {
            files.push({ name: this.project.assets[id].name, data: new Uint8Array(await this.app.getBuffer(id)) });
          } else {
            files.push({ name: safeFile(`${e.mat.name || 'material'}_${slot}.png`), data: new Uint8Array(await imageBytes(tex.image)) });
          }
        }
      }
      if (!files.length) { msg.textContent = 'Este modelo no tiene texturas que guardar.'; return; }
      const n = await withBadge(`Guardando ${files.length} textura(s)…`, () => window.egd.saveAssets(files));
      msg.textContent = n ? `⬇ ${n} textura(s) guardada(s)` : 'Descarga cancelada';
    } catch (err) { msg.textContent = '⚠ ' + err.message; }
  }

  // Fondo de prueba para ver la refracción: una ciudad con líneas rectas y ventanas,
  // donde se aprecia claramente cómo se deforma lo que hay detrás del cristal.
  makeCityTexture() {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, c.height);
    sky.addColorStop(0, '#1d3f6e'); sky.addColorStop(0.55, '#6fa8d6'); sky.addColorStop(1, '#f2c98c');
    g.fillStyle = sky; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = 'rgba(255,244,200,0.9)';
    g.beginPath(); g.arc(800, 120, 48, 0, Math.PI * 2); g.fill();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // dos capas de edificios: claros al fondo, oscuros delante
    for (let layer = 0; layer < 2; layer++) {
      const base = layer ? 430 : 350, maxH = layer ? 260 : 150, col = layer ? '#25303f' : '#54708c';
      let x = -20;
      while (x < c.width + 20) {
        const w = 34 + rnd() * 70, h = 60 + rnd() * maxH;
        g.fillStyle = col; g.fillRect(x, base - h, w, h + 80);
        const stepX = 12, stepY = 16;
        for (let wy = base - h + 12; wy < base - 8; wy += stepY) {
          for (let wx = x + 7; wx < x + w - 7; wx += stepX) {
            if (rnd() > 0.32) {
              g.fillStyle = rnd() > 0.55 ? '#ffe9a8' : 'rgba(210,235,255,0.55)';
              g.fillRect(wx, wy, 6, 9);
            }
          }
        }
        x += w + 6 + rnd() * 14;
      }
    }
    // calle con rejilla en perspectiva: ideal para ver el desplazamiento del patrón
    g.fillStyle = '#1b2029'; g.fillRect(0, 455, c.width, 57);
    g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 2;
    for (let i = 0; i <= 16; i++) { const x = i * 64; g.beginPath(); g.moveTo(c.width / 2 + (x - c.width / 2) * 0.18, 455); g.lineTo(x, 512); g.stroke(); }
    for (let y = 462; y < 512; y += 10) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  setRefractBackground(tex, revoke) {
    const old = this.refractBgTex;
    this.refractBgTex = tex;
    if (revoke) setTimeout(revoke, 2000);
    if (this.refractPreview) this.scene.background = tex;
    if (old && old !== tex) old.dispose();
    this.renderOverlay?.();
  }

  toggleRefractPreview() {
    this.refractPreview = !this.refractPreview;
    if (this.refractPreview) {
      if (!this.refractBgTex) this.refractBgTex = this.makeCityTexture();
      this._bgSaved = this.scene.background;
      this.scene.background = this.refractBgTex;
    } else {
      this.scene.background = this._bgSaved || new THREE.Color('#262a33');
      this._bgSaved = null;
    }
    this.buildPreview();
    this.renderRight();
  }

  // Permite poner cualquier imagen (foto de una ciudad, un patrón, etc.) como fondo de prueba.
  pickRefractBg() {
    if (!this.bgInput) {
      this.bgInput = el('input', { type: 'file', accept: 'image/*,.svg', style: { display: 'none' } });
      this.bgInput.addEventListener('change', async () => {
        const f = this.bgInput.files[0]; this.bgInput.value = '';
        if (!f) return;
        try {
          const url = URL.createObjectURL(f);
          const img = new Image();
          await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
          if (!this.refractPreview) { this._bgSaved = this.scene.background; this.refractPreview = true; }
          this.setRefractBackground(tex, () => URL.revokeObjectURL(url));
          this.buildPreview(); this.renderRight();
        } catch (e) { this.status = '⚠ No se pudo abrir la imagen: ' + e.message; this.renderOverlay?.(); }
      });
      document.body.append(this.bgInput);
    }
    this.bgInput.click();
  }

  pickTexture(cb) {
    if (!this.texInput) {
      this.texInput = el('input', { type: 'file', accept: 'image/*,.svg', style: { display: 'none' } });
      this.texInput.addEventListener('change', async () => {
        const f = this.texInput.files[0]; this.texInput.value = '';
        if (!f || !this.onTex) return;
        await withBadge(`Cargando textura «${f.name}»…`, async () => {
          const buf = await f.arrayBuffer(), ext = (f.name.split('.').pop() || 'png').toLowerCase(), id = uid('ast');
          await AssetStore.put(id, buf);
          this.project.assets[id] = { name: f.name, ext, size: buf.byteLength };
          this.onTex(id);
        });
      });
      document.body.append(this.texInput);
    }
    this.onTex = cb;
    this.texInput.click();
  }

  // Imagen de la que se genera el normal: la textura de color que tenga ahora
  // el material (original del modelo o la que se haya puesto en el hueco «map»).
  async normalSource(mat, ed) {
    const id = ed.map;
    if (id && id !== 'none') {
      const buf = await this.app.getBuffer(id);
      const ext = this.project.assets?.[id]?.ext || 'png';
      const url = URL.createObjectURL(new Blob([buf], { type: ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png' }));
      const img = new Image();
      try {
        img.src = url;
        await new Promise((res, rej) => {
          if (img.complete && img.naturalWidth) return res();
          img.onload = res; img.onerror = () => rej(new Error('No se pudo leer la textura guardada'));
        });
        return { image: img, name: this.project.assets[id]?.name || safeFile(`${mat.name}_map.png`), revoke: () => URL.revokeObjectURL(url) };
      } catch (e) { URL.revokeObjectURL(url); throw e; }
    }
    const img = mat.map?.image;
    if (img && (img.naturalWidth || img.width)) return { image: img, name: safeFile(`${mat.name || 'material'}_map.png`) };
    return null;
  }

  createNormalMap(mat, ed, set, msg, apply) {
    try {
      openNormalMapDialog({
        getSource: () => this.normalSource(mat, ed),
        name: safeFile(`${mat.name || 'material'}_normal.png`),
        onApply: async ({ blob, name }) => {
          const id = uid('ast');
          const buf = await blob.arrayBuffer();
          await AssetStore.put(id, buf);
          this.project.assets[id] = { name, ext: 'png', size: buf.byteLength };
          if (apply) {
            apply(id);
            msg.textContent = `✨ Normal map creado y usado como mapa de deformación de ${mat.name || 'este material'}.`;
            return;
          }
          if (mat.normalScale) set('normalScale', 1, false);
          set('normalMap', id, true, true);
          msg.textContent = `✨ Normal map creado desde la textura de color y aplicado a ${mat.name || 'este material'}.`;
        },
      });
    } catch (e) { msg.textContent = '⚠ ' + e.message; }
  }

  // Usar este modelo en lugar de la forma de un tipo de elemento (todos los pinos, todas las paredes…) o de un arma
  usesSection(m) {
    const P = this.project;
    P.modelOverrides ??= {};
    const T = overrideTargets();
    this.useCat ??= 'prop';
    const sec = section('🔁 Usar este modelo en lugar de…', help("**Usar este modelo en lugar de...**\nReemplaza assets/objetos por este modelo 3D.\n\n**Para qué sirve**\n- Sustituir la representación visual de elementos por el modelo seleccionado.\n- Reutilizar un modelo importado en distintos tipos de objetos.\n\n**Consejo**\nRevisa el encaje y la escala después de reemplazar para que la colisión y la apariencia queden correctas.", "assets/hints/model-use-as.gif"));
    const keySel = select(this.useCat === 'item' ? P.items.map((i) => [i.id, i.name]) : T[this.useCat].keys, '', () => {});
    sec.append(row('Tipo', select([...Object.entries(T).map(([k, v]) => [k, v.label]), ['item', '⚔️ Arma u objeto de equipo']], this.useCat, (v) => { this.useCat = v; this.renderRight(); })),
      row('Cuál', keySel),
      button('Aplicar a todos', () => {
        const k = keySel.value;
        if (!k) return;
        const fit = { prop: 'height', piece: 'size', vehicle: 'length', item: 'length' }[this.useCat];
        if (this.useCat === 'item') { const it = P.items.find((i) => i.id === k); it.model = { modelId: m.id, fit }; }
        else P.modelOverrides[this.useCat + ':' + k] = { modelId: m.id, fit };
        this.app.commit('Usar modelo');
        this.app.loadModels();
        this.app.toast('Listo: se verá en la Escena, el Mundo y el juego');
        this.renderRight();
      }, 'primary block'),
      hint('Ejemplos: un pino de Sketchfab para todos los «Pino», una pared de piedra para todos los «Muro», un coche GLB para todos los «Coche», una espada para la «Espada». Para cambiar solo un elemento, selecciónalo en la Escena (sección 🧊 Modelo 3D).'));
    // dónde se usa
    const uses = [
      ...Object.entries(P.modelOverrides).filter(([, ov]) => ov?.modelId === m.id).map(([k, ov]) => ({ label: targetLabel(k, P), ov, remove: () => delete P.modelOverrides[k] })),
      ...P.items.filter((i) => i.model?.modelId === m.id).map((i) => ({ label: '⚔️ ' + i.name, ov: i.model, remove: () => delete i.model })),
    ];
    const single = P.entities.filter((e) => e.model?.modelId === m.id).length;
    if (uses.length || single) {
      sec.append(el('div', { class: 'section-title', style: { marginTop: '8px' } }, 'Se usa en'));
      for (const u of uses) {
        const box = el('details', { class: 'use-card' }, el('summary', {}, u.label, button('✕', (e) => { e.preventDefault(); u.remove(); this.app.commit('Quitar modelo'); this.renderRight(); }, 'small danger')));
        box.append(...fitRows(u.ov, (l) => { this.app.commit(l); }, u.ov.fit));
        sec.append(box);
      }
      if (single) sec.append(hint(`Y en ${single} elemento(s) sueltos de la Escena.`));
    }
    return sec;
  }

  createCharacter() {
    const m = this.model;
    const c = createCharacter(m.name);
    c.modelId = m.id;
    this.project.characters.push(c);
    this.app.commit('Personaje desde modelo');
    this.app.toast(`Personaje «${c.name}» creado. Elígelo como jugador en la pestaña Personajes.`);
  }

  placeInScene() {
    const m = this.model;
    const sp = this.project.entities.find((e) => e.type === 'spawn');
    const pos = sp ? [sp.position[0] + 3, sp.position[1], sp.position[2] + 3] : [0, 0, 0];
    const ent = m.kind === 'character'
      ? createEntity('npc', { name: m.name, characterId: this.ensureCharacter(m).id, position: pos })
      : createEntity('model', { name: m.name, modelId: m.id, position: pos, anim: 'idle' });
    this.project.entities.push(ent);
    this.app.commit('Colocar modelo');
    this.app.toast('Colocado junto al inicio del jugador (pestaña Escena)');
  }

  ensureCharacter(m) {
    let c = this.project.characters.find((x) => x.modelId === m.id);
    if (!c) { c = createCharacter(m.name); c.modelId = m.id; this.project.characters.push(c); }
    return c;
  }

  deleteModel() {
    const m = this.model;
    if (!confirm(`¿Borrar el modelo «${m.name}»? Los personajes que lo usan volverán a ser procedurales.`)) return;
    this.project.models = this.project.models.filter((x) => x !== m);
    for (const c of this.project.characters) if (c.modelId === m.id) delete c.modelId;
    this.project.entities = this.project.entities.filter((e) => !(e.type === 'model' && e.modelId === m.id));
    const used = new Set(this.project.models.flatMap((x) => [x.assetId, ...(x.files || []).map((f) => f.assetId), ...(x.animFiles || []).map((f) => f.assetId)]));
    for (const id of [m.assetId, ...(m.files || []).map((f) => f.assetId), ...(m.animFiles || []).map((f) => f.assetId)]) {
      if (used.has(id)) continue;
      delete this.project.assets[id];
      AssetStore.remove(id);
      ModelCache.invalidateFile(id);
    }
    ModelCache.invalidate(m.id);
    this.selectedId = this.project.models[0]?.id || null;
    this.app.commit('Borrar modelo');
    this.refresh();
  }
}
