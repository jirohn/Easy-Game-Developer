// Herramientas de desarrollo: paleta de comandos (Ctrl+K), monitor de rendimiento (F3),
// panel de problemas del proyecto y copias de seguridad.
import { el } from './ui.js';
import { compile } from '../engine/ScriptSystem.js';
import { AssetStore } from '../engine/AssetStore.js';

const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------------------------------------------------------------------------
// Paleta de comandos
// ---------------------------------------------------------------------------
// Coincidencia aproximada: las letras de la búsqueda en orden (más puntos si van seguidas o al principio de palabra)
function fuzzy(q, text) {
  const t = norm(text);
  if (!q) return 1;
  let i = 0, score = 0, run = 0;
  for (let k = 0; k < t.length && i < q.length; k++) {
    if (t[k] === q[i]) {
      run++; score += 1 + run * 2 + (k === 0 || /[\s·/(«-]/.test(t[k - 1]) ? 4 : 0); i++;
    } else run = 0;
  }
  return i === q.length ? score - t.length * 0.02 : 0;
}

const SHORTCUTS = [
  ['Ctrl+K', 'Paleta de comandos'], ['Ctrl+S', 'Guardar'], ['Ctrl+Shift+S', 'Guardar como'], ['Ctrl+Z / Ctrl+Y', 'Deshacer / Rehacer'],
  ['F5', 'Jugar / parar'], ['F3', 'Monitor de rendimiento'], ['Ctrl+Shift+P', 'Problemas del proyecto'], ['F1', 'Centro de ayuda'],
  ['W / E / R', 'Mover / Rotar / Escalar (Escena)'], ['F', 'Enfocar la selección'], ['Ctrl+D', 'Duplicar'], ['Supr', 'Borrar'],
];

function commandList(app) {
  const cmds = [];
  const add = (group, icon, label, run, keys = '') => cmds.push({ group, icon, label, run, keys });
  const click = (id) => () => document.getElementById(id)?.click();
  // editores (del propio menú, así salen todos aunque se añadan nuevos)
  for (const b of document.querySelectorAll('#editor-dropdown button[data-tab]')) {
    const name = b.querySelector('.em-name')?.textContent || b.title;
    add('Editor', b.querySelector('.em-icon')?.textContent || '🧊', 'Ir a ' + name, () => app.switchTab(b.dataset.tab));
  }
  add('Archivo', '📄', 'Nuevo proyecto…', click('btn-new'));
  add('Archivo', '📂', 'Abrir proyecto…', click('btn-open'));
  add('Archivo', '💾', 'Guardar', () => app.save(false), 'Ctrl+S');
  add('Archivo', '💾', 'Guardar como…', () => app.save(true), 'Ctrl+Shift+S');
  add('Archivo', '🕘', 'Copias de seguridad del proyecto…', () => openBackups(app));
  add('Archivo', '📤', 'Exportar juego…', click('btn-export'));
  add('Archivo', '🐙', 'Subir a GitHub y compilar…', click('btn-github'));
  add('Archivo', '🗂', 'Galería', click('btn-gallery'));
  add('Ajustes', '🖥', 'Gráficos y pantalla…', click('btn-gfx'));
  add('Ajustes', '⚙', 'Configurar la IA…', click('btn-ai'));
  add('Juego', '▶', app.playing ? 'Parar el juego' : 'Jugar', () => (app.playing ? app.stopPlay() : app.play()), 'F5');
  add('Editar', '↶', 'Deshacer', () => app.undo(), 'Ctrl+Z');
  add('Editar', '↷', 'Rehacer', () => app.redo(), 'Ctrl+Y');
  add('Herramientas', '📊', 'Monitor de rendimiento', () => toggleStats(app), 'F3');
  add('Herramientas', '🩺', 'Problemas del proyecto', () => openProblems(app), 'Ctrl+Shift+P');
  add('Herramientas', '🧾', 'Consola', click('btn-console'));
  add('Ayuda', '❓', 'Centro de ayuda', () => import('./HelpCenter.js').then((m) => m.openHelp(app)), 'F1');
  add('Ayuda', '✅', 'Primeros pasos (guía)', () => import('./HelpCenter.js').then((m) => m.startOnboarding(app, true)));
  add('Ayuda', '⌨', 'Atajos de teclado', () => openShortcuts());
  add('Ayuda', '⬇', 'Buscar actualizaciones', () => { app.updates?.check(); app.updates?.open(); });
  // contenido del proyecto
  const P = app.project || {};
  for (const m of P.models || []) add('Modelo', '📦', m.name, async () => { await app.switchTab('models'); const ed = app.editors.models; ed.selectedId = m.id; ed.refresh?.(); });
  for (const c of P.characters || []) add('Personaje', '🧍', c.name, async () => { await app.switchTab('characters'); const ed = app.editors.characters; ed.selectedId = c.id; ed.refresh?.(); ed.renderPanels?.(); });
  for (const s of P.scripts || []) add('Micro-código', '⚡', s.name, async () => { await app.switchTab('scripts'); app.editors.scripts.open(s.id); });
  for (const e of P.entities || []) if (e.name) add('Objeto de la escena', '🔹', e.name, async () => { await app.switchTab('scene'); const se = app.editors.scene; se.select(e.id); se.focusSelected?.(); });
  return cmds;
}

let paletteOpen = null;
export function openCommandPalette(app) {
  if (paletteOpen) return paletteOpen.focus();
  const cmds = commandList(app);
  const inp = el('input', { type: 'search', class: 'cp-input', placeholder: 'Escribe un comando, un editor o el nombre de algo del proyecto…', autocomplete: 'off' });
  const list = el('div', { class: 'cp-list' });
  const wrap = el('div', { class: 'cp-wrap' }, el('div', { class: 'cp-box' }, inp, list, el('div', { class: 'cp-foot' }, '↑↓ moverse · Enter ejecutar · Esc cerrar')));
  let shown = [], idx = 0;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); paletteOpen = null; };
  const run = (c) => { close(); try { const r = c.run(); r?.catch?.((e) => app.log('Comando: ' + e.message, 'error')); } catch (e) { app.log('Comando: ' + e.message, 'error'); } };
  const draw = () => {
    const q = norm(inp.value.trim());
    shown = cmds.map((c) => ({ c, s: Math.max(fuzzy(q, c.label), fuzzy(q, c.group + ' ' + c.label) * 0.8) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, 60).map((x) => x.c);
    idx = Math.min(idx, Math.max(0, shown.length - 1));
    list.innerHTML = '';
    shown.forEach((c, i) => {
      const row = el('div', { class: 'cp-item' + (i === idx ? ' on' : ''), onclick: () => run(c), onmousemove: () => { if (idx !== i) { idx = i; draw(); } } },
        el('span', { class: 'cp-ic' }, c.icon), el('span', { class: 'cp-lb' }, c.label), el('span', { class: 'cp-gr' }, c.group), c.keys ? el('kbd', {}, c.keys) : null);
      list.append(row);
    });
    if (!shown.length) list.append(el('div', { class: 'cp-empty' }, 'Nada coincide'));
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(shown.length - 1, idx + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[idx]) run(shown[idx]); }
  };
  inp.addEventListener('input', () => { idx = 0; draw(); });
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  draw();
  inp.focus();
  paletteOpen = inp;
  return wrap;
}

export function openShortcuts() {
  const wrap = el('div', { class: 'cp-wrap' });
  const close = () => wrap.remove();
  wrap.append(el('div', { class: 'cp-box sc-box' }, el('h3', {}, '⌨ Atajos de teclado'),
    el('div', { class: 'sc-grid' }, SHORTCUTS.flatMap(([k, t]) => [el('kbd', {}, k), el('span', {}, t)])),
    el('div', { class: 'cp-foot' }, 'Esc o clic fuera para cerrar')));
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); document.removeEventListener('keydown', onKey, true); } };
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
}

// ---------------------------------------------------------------------------
// Monitor de rendimiento (F3): FPS, tiempo por fotograma, llamadas de dibujo, triángulos, memoria
// ---------------------------------------------------------------------------
let stats = null;
export function toggleStats(app) {
  if (stats) {
    cancelAnimationFrame(stats.raf); stats.box.remove();
    for (const r of stats.renderers) r.info.autoReset = true;
    stats = null; localStorage.setItem('egd-stats', '0'); return;
  }
  const box = el('div', { class: 'perf-hud', title: 'Monitor de rendimiento (F3 para ocultar)' });
  const canvas = el('canvas', { width: 160, height: 36 });
  const txt = el('div');
  box.append(txt, canvas);
  document.body.append(box);
  const g = canvas.getContext('2d');
  const hist = [];
  let frames = 0, last = performance.now(), prev = last, worst = 0;
  // three.js reinicia el contador en cada pasada (posprocesado, sombras…): se suma el fotograma entero
  let frameCalls = 0, frameTris = 0;
  const renderers = new Set();
  const current = () => (app.playing ? (app.game?.renderer || app.engine?.renderer) : app.engine?.renderer);
  const loop = (now) => {
    frames++;
    const rr = current();
    if (rr?.info) {
      if (!renderers.has(rr)) { renderers.add(rr); rr.info.autoReset = false; rr.info.reset(); }
      frameCalls = rr.info.render.calls; frameTris = rr.info.render.triangles;
      rr.info.reset();
    }
    const dt = now - prev; prev = now;
    worst = Math.max(worst, dt);
    hist.push(dt); if (hist.length > 80) hist.shift();
    if (now - last >= 500) {
      const fps = frames * 1000 / (now - last);
      frames = 0; last = now;
      const info = current()?.info;
      const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : '—';
      txt.innerHTML = '';
      const line = (k, v, cls = '') => txt.append(el('div', { class: 'ph-row ' + cls }, el('span', {}, k), el('b', {}, v)));
      line('FPS', fps.toFixed(0), fps < 30 ? 'bad' : fps < 50 ? 'mid' : 'good');
      line('Peor fotograma', worst.toFixed(1) + ' ms', worst > 50 ? 'bad' : worst > 25 ? 'mid' : '');
      line('Dibujos', info ? String(frameCalls) : '—', frameCalls > 1500 ? 'bad' : frameCalls > 600 ? 'mid' : '');
      const bt = app.playing ? app.game?.batcher?.stats?.() : app.current?.batcher?.stats?.();
      if (bt?.batches) line('Mallas en lotes', `${bt.meshes.toLocaleString('es')} en ${bt.batches} lotes`);
      line('Triángulos', info ? (frameTris >= 1e6 ? (frameTris / 1e6).toFixed(2) + 'M' : (frameTris / 1000).toFixed(1) + 'k') : '—');
      const lod = app.playing ? app.game?.lod?.stats : null;
      if (lod?.meshes) line('Simplificado lejos (LOD)', `${lod.meshes} mallas · −${lod.savedTris >= 1e6 ? (lod.savedTris / 1e6).toFixed(2) + 'M' : (lod.savedTris / 1000).toFixed(1) + 'k'} tri.`);
      line('Geometrías / texturas', info ? `${info.memory.geometries} / ${info.memory.textures}` : '—');
      line('Memoria JS', mem);
      worst = 0;
    }
    // gráfica de tiempos por fotograma (verde < 16,7 ms, amarillo < 33 ms, rojo)
    g.clearRect(0, 0, 160, 36);
    const w = 160 / 80;
    hist.forEach((d, i) => {
      g.fillStyle = d < 17.5 ? '#4cc38a' : d < 34 ? '#e8b45e' : '#e5484d';
      const h = Math.min(36, d / 50 * 36);
      g.fillRect(i * w, 36 - h, w - 0.5, h);
    });
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(0, 36 - 16.7 / 50 * 36, 160, 1);
    stats.raf = requestAnimationFrame(loop);
  };
  stats = { box, renderers, raf: requestAnimationFrame(loop) };
  localStorage.setItem('egd-stats', '1');
}
export const statsWanted = () => localStorage.getItem('egd-stats') === '1';

// ---------------------------------------------------------------------------
// Problemas del proyecto
// ---------------------------------------------------------------------------
// Devuelve [{ level: 'error'|'warn'|'info', text, where, go? }]
export function checkProject(app) {
  const P = app.project || {}, out = [];
  const add = (level, text, where, go = null) => out.push({ level, text, where, go });
  const assets = P.assets || {};
  const hasAsset = (id) => !!id && (!!assets[id] || AssetStore.has(id));
  const models = new Map((P.models || []).map((m) => [m.id, m]));
  const chars = new Map((P.characters || []).map((c) => [c.id, c]));
  const scripts = new Map((P.scripts || []).map((s) => [s.id, s]));
  const goModel = (id) => async () => { await app.switchTab('models'); app.editors.models.selectedId = id; app.editors.models.refresh?.(); };
  const goScript = (id) => async () => { await app.switchTab('scripts'); app.editors.scripts.open(id); };
  const goEnt = (id) => async () => { await app.switchTab('scene'); app.editors.scene.select(id); app.editors.scene.focusSelected?.(); };
  const goChar = (id) => async () => { await app.switchTab('characters'); app.editors.characters.selectedId = id; app.editors.characters.refresh?.(); app.editors.characters.renderPanels?.(); };

  for (const m of P.models || []) {
    if (!hasAsset(m.assetId)) add('error', `Falta el archivo 3D del modelo «${m.name}»`, 'Modelos', goModel(m.id));
    for (const f of m.animFiles || []) if (!hasAsset(f.assetId)) add('warn', `Falta un archivo de animación de «${m.name}» (${f.name || f.assetId})`, 'Modelos', goModel(m.id));
    for (const f of m.files || []) if (!hasAsset(f.assetId)) add('warn', `Falta un archivo complementario de «${m.name}» (${f.name || 'textura o .bin'})`, 'Modelos', goModel(m.id));
    if (m.kind === 'character' && !Object.keys(m.anims || {}).length && !(m.animFiles || []).length) add('info', `El personaje 3D «${m.name}» no tiene animaciones asignadas`, 'Modelos', goModel(m.id));
  }
  for (const c of P.characters || []) {
    if (c.modelId && !models.has(c.modelId)) add('error', `El personaje «${c.name}» usa un modelo 3D que ya no existe`, 'Personajes', goChar(c.id));
  }
  if (P.player?.characterId && !chars.has(P.player.characterId)) add('error', 'El jugador usa un personaje que ya no existe', 'Personajes');
  for (const s of P.scripts || []) {
    try { compile(s.code || ''); } catch (e) { add('error', `El micro-código «${s.name}» tiene un error de escritura: ${e.message}`, 'Micro-códigos', goScript(s.id)); }
  }
  const used = new Set();
  for (const e of P.entities || []) {
    const nm = e.name || e.type || e.id;
    if (e.modelId && !models.has(e.modelId)) add('error', `«${nm}» usa un modelo 3D que ya no existe`, 'Escena', goEnt(e.id));
    if (e.characterId && !chars.has(e.characterId)) add('error', `«${nm}» usa un personaje que ya no existe`, 'Escena', goEnt(e.id));
    for (const sc of e.scripts || []) {
      if (!scripts.has(sc.scriptId)) add('error', `«${nm}» usa un micro-código que ya no existe`, 'Escena', goEnt(e.id));
      else used.add(sc.scriptId);
    }
    const pos = e.position || [0, 0, 0];
    if (pos.some((v) => !Number.isFinite(v))) add('error', `«${nm}» tiene una posición no válida`, 'Escena', goEnt(e.id));
    else if (pos[1] < -200) add('warn', `«${nm}» está muy por debajo del suelo (y = ${pos[1].toFixed(0)})`, 'Escena', goEnt(e.id));
  }
  for (const it of P.items || []) if (it.scriptId && !scripts.has(it.scriptId)) add('error', `El objeto de equipo «${it.name}» usa un micro-código que ya no existe`, 'Equipo');
  if (!(P.entities || []).some((e) => e.type === 'spawn')) add('warn', 'No hay punto de inicio del jugador: se empezará en el centro del mapa', 'Escena');
  const big = (P.models || []).filter((m) => assets[m.assetId]?.size > 60 * 1048576);
  for (const m of big) add('info', `El modelo «${m.name}» pesa mucho (${(assets[m.assetId].size / 1048576).toFixed(0)} MB): puede tardar en cargar en móviles`, 'Modelos', goModel(m.id));
  const order = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

export function openProblems(app) {
  const wrap = el('div', { class: 'cp-wrap' });
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const body = el('div', { class: 'pr-list' });
  const head = el('h3', {});
  const paint = () => {
    const list = checkProject(app);
    const n = (l) => list.filter((x) => x.level === l).length;
    head.textContent = list.length ? `🩺 Problemas del proyecto — ${n('error')} errores · ${n('warn')} avisos · ${n('info')} consejos` : '🩺 Problemas del proyecto';
    body.innerHTML = '';
    if (!list.length) body.append(el('div', { class: 'pr-ok' }, '✓ No se ha encontrado ningún problema.'));
    for (const p of list) {
      body.append(el('div', { class: 'pr-item ' + p.level + (p.go ? ' link' : ''), onclick: p.go ? () => { close(); p.go(); } : null, title: p.go ? 'Ir allí' : '' },
        el('span', { class: 'pr-ic' }, p.level === 'error' ? '⛔' : p.level === 'warn' ? '⚠️' : '💡'),
        el('span', { class: 'pr-tx' }, p.text), el('span', { class: 'pr-wh' }, p.where)));
    }
  };
  wrap.append(el('div', { class: 'cp-box pr-box' }, head, body,
    el('div', { class: 'cp-foot pr-foot' }, el('button', { class: 'btn small', onclick: paint }, '↻ Volver a revisar'), el('span', {}, 'Clic en un problema para ir allí · Esc para cerrar'))));
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  paint();
}

// ---------------------------------------------------------------------------
// Copias de seguridad (las crea main.js al guardar; aquí se listan y se restauran)
// ---------------------------------------------------------------------------
export async function openBackups(app) {
  const B = window.egd?.backups;
  if (!B) return app.toast('Las copias de seguridad están en la app de escritorio');
  if (!app.filePath) return app.toast('Guarda el proyecto primero: las copias se hacen al guardar');
  const list = await B.list(app.filePath);
  const wrap = el('div', { class: 'cp-wrap' });
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const body = el('div', { class: 'pr-list' });
  if (!list.length) body.append(el('div', { class: 'pr-ok' }, 'Todavía no hay copias. Se crea una cada vez que guardas (se guardan las 15 últimas).'));
  for (const b of list) {
    body.append(el('div', { class: 'pr-item link', title: 'Abrir esta versión (el proyecto actual no se borra)', onclick: async () => {
      if (!(await app.confirmLeave('abrir una copia de seguridad'))) return;
      const r = await B.read(b.file);
      if (!r) return app.toast('No se pudo leer la copia');
      close();
      // se abre en el mismo proyecto (así encuentra sus modelos y mapas). Si la guardas, la versión
      // que había pasa a su vez a las copias: siempre se puede volver atrás.
      const original = app.filePath;
      await app.replaceProject(r.json, original);
      app.setDirty(true);
      app.toast('Versión anterior abierta. Si la guardas, sustituye a la actual (que queda en las copias de seguridad).', 7);
    } },
    el('span', { class: 'pr-ic' }, '🕘'),
    el('span', { class: 'pr-tx' }, new Date(b.date).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })),
    el('span', { class: 'pr-wh' }, (b.size / 1048576).toFixed(1) + ' MB')));
  }
  wrap.append(el('div', { class: 'cp-box pr-box' }, el('h3', {}, '🕘 Copias de seguridad de «' + (app.project?.name || 'proyecto') + '»'), body,
    el('div', { class: 'cp-foot pr-foot' }, el('button', { class: 'btn small', onclick: () => B.folder(app.filePath) }, '📁 Abrir la carpeta'), el('span', {}, 'Se guardan solas al guardar · Esc para cerrar'))));
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
}
