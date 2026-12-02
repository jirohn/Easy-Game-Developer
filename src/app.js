// Easy Game Developer - aplicación del editor
import { Engine } from './engine/Engine.js';
import { createDefaultProject, createEmptyProject, migrateProject, mapToJSON, applyMapJSON } from './engine/ProjectData.js';
import { PlayMode } from './engine/PlayMode.js';
import { createSanBorondonProject } from './engine/SanBorondon.js';
import { WorldEditor } from './editors/WorldEditor.js';
import { SceneEditor } from './editors/SceneEditor.js';
import { PartsEditor } from './editors/PartsEditor.js';
import { CharacterEditor } from './editors/CharacterEditor.js';
import { EquipmentEditor } from './editors/EquipmentEditor.js';
import { ScriptEditor } from './editors/ScriptEditor.js';
import { ModelEditor } from './editors/ModelEditor.js';
import { AudioEditor } from './editors/AudioEditor.js';
import { UIEditor } from './editors/UIEditor.js';
import { AgentEditor } from './editors/AgentEditor.js';
import { VehicleEditor } from './editors/VehicleEditor.js';
import { StoryEditor } from './editors/StoryEditor.js';
import { renderIcon, renderSplash } from './engine/UISystem.js';
import { loadGraphics, getGraphics, onGraphicsChange, openGraphicsPanel, setFullscreen } from './engine/Graphics.js';
import { syncProject, syncModels, syncModel, Gallery, galleryAuto } from './engine/Gallery.js';
import { openGalleryDialog } from './ui/GalleryDialog.js';
import { openAnimLibrary } from './ui/AnimLibraryDialog.js';
import { addAnimFile } from './engine/AnimLibrary.js';
import { withLoading, withBadge, modelLoadingBadge } from './ui/Loading.js';
import { ModelCache } from './engine/ModelSystem.js';
import { AssetStore, toBase64 } from './engine/AssetStore.js';
import { ensureProjectParts, syncBuildCatalog } from './engine/PartSystem.js';
import { openAISettings } from './ui/AIDialog.js';
import { openGitHubDialog } from './ui/GitHubDialog.js';
import { projectWindow, askUnsaved } from './ui/ProjectWindow.js';
import { UpdateUI } from './ui/UpdateUI.js';
import { openHelp, maybeStartOnboarding, startOnboarding } from './ui/HelpCenter.js';
import { uiMode, setUiMode, el } from './ui/ui.js';
import { openCommandPalette, toggleStats, statsWanted, openProblems, checkProject, openShortcuts } from './ui/DevTools.js';
import { Areas } from './ui/Areas.js';
import { mountGalleryArea } from './ui/GalleryArea.js';

// En los paneles, una sección opcional que no existe (null/undefined/false) no debe escribirse como texto «null».
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const fn of ['append', 'prepend']) {
    const orig = proto[fn];
    proto[fn] = function (...nodes) { return orig.apply(this, nodes.filter((n) => n !== null && n !== undefined && n !== false)); };
  }
}

const $ = (s) => document.querySelector(s);
const AUTOSAVE_KEY = 'egd-autosave-v5';
const LAYOUT_KEY = 'egd-layout';
// Autoguardado en IndexedDB (sin el límite de ~5 MB de localStorage, que con proyectos grandes fallaba
// en silencio y al reabrir salía una versión vieja: modelos de árboles, cambios… «sin guardar»)
let autoDb = null;
const autoIdb = () => (autoDb ??= new Promise((res, rej) => {
  const r = indexedDB.open('egd-autosave', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
const autoTx = async (mode, fn) => { const d = await autoIdb(); return new Promise((res, rej) => { const t = d.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
const MAX_UNDO = 60;
const MAX_UNDO_CHARS = 40e6;   // ~80 MB de historial como máximo
// Texto de la pantalla de carga al abrir cada editor
const TAB_STEPS = {
  world: 'Generando el terreno y el clima…',
  scene: 'Colocando los objetos de la escena…',
  parts: 'Preparando las piezas modulares…',
  characters: 'Preparando los personajes…',
  equipment: 'Preparando el equipo…',
  vehicles: 'Preparando los vehículos…',
  models: 'Preparando los modelos 3D…',
  scripts: 'Preparando los micro-códigos…',
  story: 'Preparando la historia…',
  ui: 'Preparando la interfaz…',
  audio: 'Preparando el audio…',
  agent: 'Preparando el agente…',
};

class App {
  constructor() {
    loadGraphics();
    // paneles flexibles (estilo Blender): cada panel elige qué muestra; los editores pintan sus herramientas
    // en this.left y su inspector en this.right, estén en el panel que estén
    this.left = document.createElement('div'); this.left.id = 'left-content'; this.left.className = 'area-content';
    this.right = document.createElement('div'); this.right.id = 'right-content'; this.right.className = 'area-content';
    // el panel inferior (antes solo la consola) ocupa su sitio, no tapa la vista
    { const c = $('#console'), sb = $('#statusbar'); if (c && sb) sb.before(c); }
    this.consoleBody = $('#console-body');   // puede no estar en la página (otro contenido en ese panel)
    this.areas = new Areas(this, { left: $('#left-panel'), right: $('#right-panel'), bottom: $('#console'), nodes: { tools: this.left, inspector: this.right, console: this.consoleBody } });
    mountGalleryArea(this);
    // 🌳 Jerarquía: la lista de objetos de la escena (la pinta el editor de escena)
    const hierEmpty = (n) => n.replaceChildren(el('div', { class: 'area-empty' }, '🌳 La jerarquía muestra los objetos de la escena: abre el editor 🧊 Escena.'));
    this.areas.register('hierarchy', (n) => { if (this.currentName === 'scene' && this.current?.active) this.current.renderLeft(); else hierEmpty(n); });
    this.areas.register('timeline', (n) => { const st = this.editors?.story; if (this.currentName === 'story' && st?.active) st.onAreasChanged(); else if (st) n.replaceChildren(st._idleNode()); });
    this.areas.onChange(() => {
      if (this.currentName === 'scene' && this.current?.active) this.current.renderLeft();
      else if (!this.areas.shown('hierarchy')) hierEmpty(this.areas.node('hierarchy'));
      this.current?.onAreasChanged?.();
      requestAnimationFrame(() => this.engine?.resize?.());
    });
    this.overlay = $('#viewport-overlay');
    this.center = $('#center-panel');
    this.rev = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.filePath = null;
    this.dirty = false;
    this.consoleCount = 0;
    this.logger = {
      log: (m) => this.log(m, 'log'),
      warn: (m) => this.log(m, 'warn'),
      error: (m) => this.log(m, 'error'),
    };

    this.project = this.loadAutosave() || migrateProject(createSanBorondonProject());
    this.prepareParts();
    this.snapshot = JSON.stringify(this.project);

    this.loadLayout();
    this.engine = new Engine($('#canvas-host'));
    this.engine.onAutoQuality = (q) => this.toast?.(`El editor iba lento: calidad gráfica ${({ high: 'Alta', medium: 'Media', low: 'Baja', minimal: 'Mínima', res: 'con menos resolución' })[q] || q}. Se cambia en 🖥 Gráficos.`, 5);
    this.editors = {
      world: new WorldEditor(this),
      scene: new SceneEditor(this),
      parts: new PartsEditor(this),
      characters: new CharacterEditor(this),
      equipment: new EquipmentEditor(this),
      scripts: new ScriptEditor(this),
      models: new ModelEditor(this),
      audio: new AudioEditor(this),
      ui: new UIEditor(this),
      agent: new AgentEditor(this),
      vehicles: new VehicleEditor(this),
      story: new StoryEditor(this),
    };
    this.areas.node('timeline').replaceChildren(this.editors.story._idleNode());
    this.current = null;
    this._tabToken = 0;
    this._tabReady = Promise.resolve();
    this.bindUI();
    this.updateTitle();
    if (statsWanted()) toggleStats(this);
    // aviso de versión nueva y botón ⬇ de actualizar
    this.updates = new UpdateUI(this);
    // la primera vez: guía de «Primeros pasos»
    maybeStartOnboarding(this);
    this.switchTab('scene');
    this.log('Easy Game Developer listo. Proyecto: ' + this.project.name);
    // Modelos 3D: se cargan en segundo plano y el editor activo se refresca al terminar
    ModelCache.on('ready', () => { if (!this.playing && this.current?.active && !['models', 'scripts', 'audio', 'agent', 'story'].includes(this.currentName)) { this.current.lastRev = -1; this.current.refresh?.(); this.current.renderPanels?.(); } });
    ModelCache.on('error', (m, e) => this.log(`No se pudo cargar el modelo «${m.name}»: ${e.message}`, 'error'));
    this.loadModels();
    // versión bajo el logo: la del programa (la del HTML solo vale para la versión web)
    window.egd?.launcher?.about?.().then((a) => { const v = document.getElementById('app-version'); if (a?.version && v) v.textContent = 'v' + a.version; }).catch(() => {});
    // 🧍 Mixamo dentro de EGD: lo que se descarga entra en la biblioteca de animaciones
    window.egd?.mixamo?.onFile?.(async ({ name, data }) => {
      try {
        const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        const added = await addAnimFile(this, { name, buffer: buf, source: 'mixamo' });
        ModelCache.setLibrary(this.project.animations);
        for (const m of this.project.models || []) ModelCache.invalidate(m.id);
        this.commit('Animación de Mixamo');
        this.loadModels();
        this.toast(`🧍 Mixamo: «${added.map((a) => a.name).join('», «')}» en la biblioteca de animaciones`);
        window.dispatchEvent(new Event('egd-anim-added'));
      } catch (e) { this.toast('Mixamo: ' + e.message); }
    });
    window.egd?.launcher?.onChoice?.((choice) => (choice?.fromFile ? this.applyProjectChoice({ file: choice.file }) : this.applyLauncherChoice(choice)));
    // doble clic en un .egdg con EGD ya abierto
    window.egd?.onOpenPath?.((file) => this.applyProjectChoice({ file }));
    // cerrar la ventana con cambios sin guardar: Guardar / No guardar / Cancelar
    window.egd?.app?.onCloseRequest?.(async () => {
      let ok = false;
      try { ok = await this.confirmLeave('salir'); } catch (e) { console.error(e); ok = true; }
      if (ok) this.autosave();
      window.egd.app.close(ok);
    });
    this.restoreAutosave();
  }

  // Las piezas modulares viven en el proyecto; asegura que los proyectos antiguos
  // tengan el catálogo editable y que el catálogo de construcción esté sincronizado.
  prepareParts() {
    syncBuildCatalog(ensureProjectParts(this.project));
    if (this.editors?.scene) this.editors.scene.lastRev = -1;
    if (this.editors?.parts) this.editors.parts.lastRev = -1;
  }

  // ---------- Pestañas ----------
  // Cada cambio de editor (pantalla, escena, mundo, vehículos…) muestra la pantalla
  // de carga mientras se prepara su vista, igual que al subir un objeto. El trabajo
  // pesado se hace después de pintar el modal para que se vea desde el primer momento.
  switchTab(name) {
    if (this.playing) return Promise.resolve();
    const ed = this.editors[name];
    if (!ed) return Promise.resolve();
    // Si ya es el editor activo, devuelve su carga en curso (no una promesa ya
    // resuelta): así quien espere puede usar la vista sin pillarla a medias.
    if (this.current === ed) return this._tabReady;
    const token = ++this._tabToken;
    this.current?.deactivate();
    clearPanel(this.left); clearPanel(this.right); clearPanel(this.overlay);
    if (name !== 'scene') this.areas?.node('hierarchy')?.replaceChildren(el('div', { class: 'area-empty' }, '🌳 La jerarquía muestra los objetos de la escena: abre el editor 🧊 Escena.'));
    this.closeDrawers();
    this.current = ed;
    this.currentName = name;
    const item = document.querySelector(`#editor-dropdown button[data-tab="${name}"]`);
    document.querySelectorAll('#editor-dropdown button').forEach((b) => b.classList.toggle('active', b === item));
    const label = item?.querySelector('.em-name')?.textContent || name;
    if (item) {
      $('#editor-current-icon').textContent = item.querySelector('.em-icon')?.textContent || '';
      $('#editor-current-name').textContent = label;
    }
    this.engine.paused = ['scripts', 'audio', 'ui', 'agent', 'story'].includes(name);
    this._tabReady = withLoading(`Cargando ${label}`, async (L) => {
      await L.step(TAB_STEPS[name] || 'Preparando el editor…', 0.15);
      if (token !== this._tabToken) return;   // se cambió de editor mientras cargaba
      ed.activate();
      // Pinta ya la nueva vista: si el primer fotograma tarda (ventana oculta,
      // carga pesada…) la zona 3D no se queda vacía al quitar el modal.
      try { this.engine.resize(); this.engine.tick(); } catch (e) { this.log('No se pudo pintar la vista: ' + e.message, 'warn'); }
      await L.step('Listo', 1);
    }, { minMs: 400 }).catch((e) => this.log(`No se pudo abrir «${label}»: ${e.message}`, 'error'));
    return this._tabReady;
  }

  async openScript(id) {
    await this.switchTab('scripts');
    this.editors.scripts.open(id);
  }

  // ---------- Historial / guardado ----------
  commit(label = 'Cambio') {
    clearTimeout(this._modelsTimer);
    this._modelsTimer = setTimeout(() => this.loadModels(), 300);
    this.undoStack.push(this.snapshot);
    // el historial guarda copias enteras: con modelos pintados (telas) pesan mucho, así que también tiene tope de memoria
    let mem = this.snapshot.length;
    for (let i = this.undoStack.length - 1; i >= 0; i--) { mem += this.undoStack[i].length; if (mem > MAX_UNDO_CHARS && i > 0) { this.undoStack.splice(0, i); break; } }
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.snapshot = JSON.stringify(this.project);
    this.rev++;
    // el editor activo ya muestra el cambio
    if (this.current && 'lastRev' in this.current) this.current.lastRev = this.rev;
    this.setDirty(true);
    this.status(label);
    this.galleryArea?.changed();
    clearTimeout(this._autosave);
    this._autosave = setTimeout(() => this.autosave(), 800);
    // lo creado pasa a la galería (compartida entre proyectos) un rato después de dejar de editar
    clearTimeout(this._galTimer);
    this._galTimer = setTimeout(() => this.syncGallery(), 20000);
    // y el modelo que se está editando (telas, animaciones, ajustes) enseguida
    if (this.current === this.editors.models) {
      const m = this.editors.models.model;
      clearTimeout(this._shareT);
      if (m) this._shareT = setTimeout(() => this.shareModel(m).then((ok) => ok && this.editors.models.loadGallery?.(true)), 1500);
    }
  }

  // Guarda en la galería todo lo creado en el proyecto (personajes, vehículos, modelos, equipamiento…)
  async syncGallery(force = false) {
    if ((!force && !galleryAuto()) || this.playing) return 0;
    if (this._galP) { await this._galP; if (!force) return 0; }
    this._galP = withBadge('Guardando en la galería…', () => syncProject(this.project, (id) => AssetStore.get(id, this.project.assets?.[id])), { key: 'gallery' })
      .catch((e) => { this.log('Galería: ' + e.message, 'warn'); return 0; })
      .finally(() => { this._galP = null; });
    return this._galP;
  }

  // Los modelos (descargados o importados a mano) se comparten entre proyectos con su miniatura
  async shareModels() {
    try {
      const n = await withBadge('Compartiendo modelos con la galería…', () => syncModels(this.project, this.getBuffer), { key: 'model-gallery' });
      if (n) this.log(`Galería: ${n} modelo(s) compartido(s) entre proyectos`);
      return n;
    } catch (e) { this.log('Galería de modelos: ' + e.message, 'warn'); return 0; }
  }

  // Un solo modelo (el que se está editando) a la galería compartida: así los cambios (telas, animaciones, orientación…)
  // llegan a los demás proyectos enseguida y no solo a los 20 s de dejar de editar.
  async shareModel(m) {
    try {
      const old = (await Gallery.list()).find((x) => x.gid === 'model:' + m.id) || null;
      return await syncModel(this.project, m, this.getBuffer, null, old);
    } catch (e) { this.log('Galería de modelos: ' + e.message, 'warn'); return false; }
  }

  undo() { this.restore(this.undoStack, this.redoStack, 'Deshacer'); }
  redo() { this.restore(this.redoStack, this.undoStack, 'Rehacer'); }

  // Vuelve a un estado guardado (lo usa el Agente IA para retroceder una petición).
  // Deja el estado actual en el historial, así Ctrl+Z puede volver a aplicarlo.
  restoreTo(snap, label = 'Restaurar') {
    if (!snap) return;
    this.undoStack.push(this.snapshot);
    this.snapshot = snap;
    this.project = JSON.parse(snap);
    this.invalidateModels?.();
    this.prepareParts();
    this.rev++;
    this.redoStack = [];
    this.setDirty(true);
    this.reloadCurrent();
    this.status(label);
    this.autosave();
  }

  restore(from, to, label) {
    if (!from.length) return this.status('Nada que ' + label.toLowerCase());
    to.push(this.snapshot);
    this.snapshot = from.pop();
    this.project = JSON.parse(this.snapshot);
    this.invalidateModels?.();
    this.prepareParts();
    this.rev++;
    this.setDirty(true);
    this.reloadCurrent();
    this.status(label);
    this.autosave();
  }

  getBuffer = (id, meta) => AssetStore.get(id, meta || this.project.assets?.[id]);

  // Descarta los modelos preparados con otro objeto de proyecto (deshacer, abrir
  // otro archivo, etc.): sin esto la vista previa y la partida pueden usar copias
  // distintas de las zonas dinámicas pintadas.
  invalidateModels() {
    for (const m of this.project?.models || []) ModelCache.invalidate?.(m.id);
  }

  // Alias de compatibilidad con versiones antiguas que escribían el nombre mal.
  invaledateModels() { this.invalidateModels(); }

  openAnimLibrary(model = null) { openAnimLibrary(this, model); }

  loadModels() {
    ModelCache.prepareAll(this.project, this.getBuffer).catch(() => {});
    // aviso de «Cargando modelos 3D…» mientras haya modelos preparándose
    clearInterval(this._ldTimer);
    const tick = () => { const n = ModelCache.pending.size; modelLoadingBadge(n); if (!n) clearInterval(this._ldTimer); };
    tick();
    this._ldTimer = setInterval(tick, 300);
  }

  reloadCurrent() {
    this.updateTitle();
    const c = this.current;
    // Mientras un editor se está abriendo (pantalla de carga) no se refresca a
    // medias: su activate() ya reconstruye la vista con los datos nuevos.
    if (!c?.active) return;
    if (c.refresh) c.refresh();
    c.renderPanels?.();
  }

  // p puede ser el proyecto ya parseado o el JSON leído del archivo
  async replaceProject(p, filePath = null) {
    await withLoading('Abriendo proyecto', async (L) => {
      await L.step('Leyendo el proyecto…', 0.1);
      const data = typeof p === 'string' ? JSON.parse(p) : p;
      await L.step('Adaptando datos y ajustes…', 0.35);
      this.project = migrateProject(data);
      this.galleryArea?.refresh();
      this.invalidateModels?.();
      this.prepareParts();
      this.snapshot = JSON.stringify(this.project);
      this.undoStack = [];
      this.redoStack = [];
      this.filePath = filePath;
      this.rev++;
      this.setDirty(false);
      await L.step('Preparando modelos 3D…', 0.7);
      this.setAssetResolver();
      this.loadModels();
      await L.step('Actualizando el editor…', 0.9);
      await this._tabReady;   // espera a que el editor activo termine de abrirse
      this.reloadCurrent();
      this.autosave();
      await L.step('Listo', 1);
    });
    // revisión rápida del proyecto: si hay errores se avisa (Ctrl+Shift+P para verlos)
    setTimeout(() => {
      try {
        const errs = checkProject(this).filter((x) => x.level === 'error');
        if (errs.length) { this.toast(`⚠ El proyecto tiene ${errs.length} problema${errs.length > 1 ? 's' : ''}: Ctrl+Shift+P para verlos`, 6); this.log(`Problemas del proyecto: ${errs.map((x) => x.text).join(' · ')}`, 'warn'); }
      } catch (e) { console.warn(e); }
    }, 1500);
  }

  // En Electron los archivos de modelos se leen de la carpeta assets/ junto al proyecto
  setAssetResolver() {
    AssetStore.resolver = window.egd?.readAsset && this.filePath
      ? async (id, meta) => { const u8 = await window.egd.readAsset(this.filePath, meta?.rel || `assets/${id}.${meta?.ext || 'bin'}`); return u8 ? u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) : null; }
      : null;
  }

  // Archivos para un juego compilado: los modelos GLB van optimizados (texturas WebP ≤ 2048 px y geometría
  // comprimida): el juego ocupa mucho menos y carga antes. Se recuerda el resultado para la siguiente vez.
  async gameAssets(L = null) {
    const list = await this.collectAssets();
    const out = {};
    const glbs = list.filter((a) => (this.project.assets?.[a.id]?.ext || '').toLowerCase() === 'glb');
    let i = 0, before = 0, after = 0;
    this._optCache ??= new Map();
    for (const a of list) {
      let data = a.data;
      if (glbs.includes(a)) {
        i++;
        try {
          let opt = this._optCache.get(a.id);
          if (!opt) {
            const { glbExtensions } = await import('./engine/ModelCompression.js');
            const used = glbExtensions(a.data);
            if (!used.includes('EXT_meshopt_compression') && !used.includes('KHR_draco_mesh_compression')) {
              await L?.step(`Comprimiendo modelos (${i}/${glbs.length})…`, 0.2 + (0.3 * i) / glbs.length);
              const { optimizeGLB } = await import('./engine/ModelOptimizer.js');
              const r = await optimizeGLB(a.data.buffer.slice(a.data.byteOffset, a.data.byteOffset + a.data.byteLength), { maxTex: 2048 });
              opt = r.after < r.before ? new Uint8Array(r.buffer) : a.data;
            } else opt = a.data;
            this._optCache.set(a.id, opt);
          }
          before += a.data.byteLength; after += opt.byteLength;
          data = opt;
        } catch (e) { this.log('No se pudo comprimir el modelo ' + (this.project.assets?.[a.id]?.name || a.id) + ': ' + e.message, 'warn'); }
      }
      out[a.id] = toBase64(data);
    }
    if (before > after) this.log(`Modelos comprimidos para el juego: ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB`);
    return out;
  }

  async collectAssets() {
    const out = [];
    for (const [id, meta] of Object.entries(this.project.assets || {})) {
      try {
        const buf = await AssetStore.get(id, meta);
        meta.rel = `assets/${id}.${meta.ext}`;
        out.push({ id, rel: meta.rel, data: new Uint8Array(buf) });
      } catch (e) { this.log('Falta el archivo ' + (meta.name || id) + ': ' + e.message, 'warn'); }
    }
    return out;
  }

  autosave() {
    const t = Date.now(), json = this.snapshot;
    autoTx('readwrite', (st) => st.put({ json, filePath: this.filePath, t, dirty: !!this.dirty }, 'current'))
      .catch((e) => this.log('No se pudo autoguardar: ' + e.message, 'error'));
    // copia rápida en localStorage solo si cabe (si no, se quita para que nunca se cargue una vieja)
    try {
      if (json.length < 4_000_000) { localStorage.setItem(AUTOSAVE_KEY, json); localStorage.setItem(AUTOSAVE_KEY + '-t', String(t)); }
      else { localStorage.removeItem(AUTOSAVE_KEY); localStorage.removeItem(AUTOSAVE_KEY + '-t'); }
    } catch { try { localStorage.removeItem(AUTOSAVE_KEY); localStorage.removeItem(AUTOSAVE_KEY + '-t'); } catch { /* nada */ } }
  }

  // Al abrir EGD: recupera autoguardado y luego avisa al launcher para mostrar opciones.
  async restoreAutosave() {
    try {
      const rec = await autoTx('readonly', (st) => st.get('current'));
      if (!rec?.json) { /* sin autoguardado */ }
      else {
        const lsT = +localStorage.getItem(AUTOSAVE_KEY + '-t') || 0;
        const fromLS = !!localStorage.getItem(AUTOSAVE_KEY);
        // Si ambas copias tienen la misma marca de tiempo, gana IndexedDB: es la
        // que se escribe primero y la que conserva proyectos grandes cuando
        // localStorage se queda corto. Antes, con `>` en igualdad, se cargaba la
        // copia vieja de localStorage y parecía que los cambios no se guardaban.
        if (!fromLS || rec.t >= lsT) {
          await this.replaceProject(rec.json, rec.filePath || null);
          // si quedaron cambios sin guardar en el archivo, se sigue avisando
          if (rec.dirty) this.setDirty(true);
          this.log('Recuperado el último estado del proyecto');
        } else if (rec.filePath && !this.filePath) { this.filePath = rec.filePath; this.setAssetResolver(); this.setDirty(false); }
      }
    } catch (e) { this.log('Autoguardado: ' + e.message, 'warn'); }
    finally {
      try { await this._tabReady; } catch {}
      try { window.egd?.launcher?.ready?.(); } catch {}
    }
  }

  async applyLauncherChoice(choice) {
    if (!choice || choice.dismiss) return;
    try {
      if (choice.template) {
        const make = { sanborondon: createSanBorondonProject, demo: createDefaultProject, empty: createEmptyProject }[choice.template];
        if (make) { await this.replaceProject(make()); this.setDirty(false); this.log('Proyecto nuevo: ' + (this.project?.name || choice.template)); }
        return;
      }
      if (choice.browse) {
        // el diálogo de archivos necesita la ventana del editor ya visible
        for (let i = 0; i < 50 && document.visibilityState !== 'visible'; i++) await new Promise((r) => setTimeout(r, 100));
        return this.applyProjectChoice({ browse: true }, true);
      }
      if (choice.file && window.egd?.projects?.read) {
        const r = await window.egd.projects.read(choice.file);
        if (r?.json) { await this.replaceProject(r.json, r.filePath || choice.file); this.log('Proyecto abierto: ' + (this.project?.name || '')); }
      }
    } catch (e) { this.log('Launcher: ' + e.message, 'warn'); }
  }

  loadAutosave() {
    try {
      const s = localStorage.getItem(AUTOSAVE_KEY);
      return s ? migrateProject(JSON.parse(s)) : null;
    } catch { return null; }
  }

  setDirty(d) {
    this.dirty = d;
    $('#file-text').textContent = (this.filePath ? this.filePath.split(/[\\/]/).pop() : 'Sin guardar') + (d ? ' •' : '');
  }

  updateTitle() {
    $('#project-name').value = this.project.name;
    document.title = this.project.name + ' — Easy Game Developer';
  }

  projectJSON() { return JSON.stringify(this.project, null, 2); }

  async save(saveAs = false) {
    let cancelado = false;
    await withLoading('Guardando proyecto', async (L) => {
      await L.step('Preparando los archivos…', 0.15);
      this.editors.scripts.flush();
      const json = this.projectJSON();
      const maps = [{ name: this.project.world.name || 'mapa', json: mapToJSON(this.project) }];
      if (window.egd) {
        const assets = await this.collectAssets();
        await L.step(`Guardando ${assets.length} archivo(s)…`, 0.4);
        const path = await window.egd.saveProject(this.projectJSON(), saveAs ? null : this.filePath, maps, assets.map(({ rel, data }) => ({ rel, data })), { thumb: this.captureThumb(), name: this.project.name });
        if (!path) { cancelado = true; return; }
        this.filePath = path;
        this.setAssetResolver();
      } else download((this.project.name || 'juego') + '.egdg', json);
      await L.step('Actualizando el autoguardado…', 0.8);
      this.setDirty(false);
      this.snapshot = JSON.stringify(this.project);
      this.autosave();
      this.toast('Proyecto guardado (.egdg)');
      await L.step('Listo', 1);
    });
    if (cancelado) return;
    this.syncGallery();
  }

  // ¿se puede dejar el proyecto actual? Si hay cambios sin guardar pregunta (Guardar / No guardar / Cancelar).
  async confirmLeave(action = 'continuar') {
    if (!this.dirty) return true;
    const r = await askUnsaved({ name: this.project?.name || 'el proyecto', action });
    if (r === 'cancel') return false;
    if (r === 'save') { await this.save(); return !this.dirty; }   // si cancela el «Guardar como», no se sale
    return true;
  }

  // 📂 Abrir: ventana como la del inicio (splash, recientes, plantillas y «Cargar desde carpeta»)
  async open() {
    const choice = await projectWindow({ mode: 'open', current: this.filePath });
    if (choice) await this.applyProjectChoice(choice);
  }

  async newProject() {
    const choice = await projectWindow({ mode: 'new', current: this.filePath });
    if (choice) await this.applyProjectChoice(choice);
  }

  async applyProjectChoice(choice, fromLauncher = false) {
    try {
      if (choice.template) {
        const make = { sanborondon: createSanBorondonProject, demo: createDefaultProject, empty: createEmptyProject }[choice.template];
        if (!make || !(await this.confirmLeave('crear un proyecto nuevo'))) return;
        await this.replaceProject(make());
        this.toast('Proyecto nuevo creado');
        return;
      }
      if (choice.file && choice.file === this.filePath && !fromLauncher) return this.toast('Ese proyecto ya está abierto');
      // primero se elige el archivo y luego, si hay cambios, se pregunta
      const r = choice.import ? await window.egd.projects.import()
        : choice.file ? await window.egd.projects.read(choice.file)
          : choice.browse ? (window.egd ? await window.egd.openProject() : await pickFile()) : null;
      if (!r) { if (choice.file) this.toast('No se encontró el proyecto (¿se movió o se borró?)'); return; }
      if (!fromLauncher && !(await this.confirmLeave('abrir otro proyecto'))) return;
      await this.replaceProject(r.json, r.filePath);
      const legacy = r.filePath && !/\.egdg$/i.test(r.filePath);
      this.toast(choice.import ? 'Proyecto importado a la carpeta «proyectos»' : legacy ? 'Proyecto abierto (formato antiguo: al guardar se guardará como .egdg)' : 'Proyecto abierto');
      // lo que tenga este proyecto pasa también a la galería
      setTimeout(() => this.syncGallery(), 3000);
    } catch (e) { alert('No se pudo abrir: ' + e.message); }
  }

  // miniatura de la escena (se guarda junto al proyecto para la ventana de «Nuevo»)
  captureThumb() {
    try {
      const se = this.editors.scene, r = this.engine.renderer;
      if (!se.inited) se.init();
      if (se.lastRev !== this.rev) se.refresh();
      const W = 320, H = 180, cam = se.camera, a0 = cam.aspect;
      const src = r.domElement;
      cam.aspect = src.width / Math.max(1, src.height); cam.updateProjectionMatrix();
      r.render(se.scene, cam);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      // recorte centrado 16:9
      const sw = Math.min(src.width, src.height * W / H), sh = sw * H / W;
      c.getContext('2d').drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
      cam.aspect = a0; cam.updateProjectionMatrix();
      return c.toDataURL('image/jpeg', 0.72);
    } catch (e) { console.warn('Miniatura', e); return null; }
  }

  async saveMap() {
    await withLoading('Guardando mapa', async (L) => {
      await L.step('Preparando el mapa…', 0.3);
      const json = mapToJSON(this.project);
      const name = this.project.world.name || 'mapa';
      if (window.egd) {
        const path = await window.egd.saveMap(json, name);
        if (path) this.toast('Mapa guardado: ' + path.split(/[\\/]/).pop());
      } else download(name + '.map.json', json);
    });
  }

  async loadMap() {
    if (!confirm('Cargar un mapa reemplaza el terreno y los objetos colocados actuales. ¿Continuar?')) return;
    try {
      const r = window.egd ? await window.egd.openMap() : await pickFile();
      if (!r) return;
      await withLoading('Cargando mapa', async (L) => {
        await L.step('Leyendo el mapa…', 0.2);
        applyMapJSON(this.project, r.json);
        await L.step('Colocando el terreno y los objetos…', 0.6);
        this.commit('Cargar mapa');
        this.rev++;
        this.reloadCurrent();
        await L.step('Listo', 1);
      });
      this.toast('Mapa cargado');
    } catch (e) { alert('No se pudo cargar el mapa: ' + e.message); }
  }

  async exportGame() {
    if (!window.egd) return alert('La exportación necesita ejecutar el editor con Electron (npm start).');
    await withLoading('Exportando juego', async (L) => {
      this.editors.scripts.flush();
      await L.step('Recogiendo los archivos del proyecto…', 0.2);
      const assets = await this.gameAssets(L);
      await L.step('Creando el icono y la pantalla de arranque…', 0.5);
      const branding = await this.branding();
      await L.step('Generando el juego…', 0.7);
      // los chats del Agente IA son del editor: no viajan dentro del juego exportado
      const exportProject = { ...this.project };
      delete exportProject.agentChats;
      delete exportProject.agentChatActive;
      const out = await window.egd.exportGame(JSON.stringify(exportProject), this.project.name, assets, branding);
      if (!out) return;
      await L.step('Listo', 1);
      this.toast('Juego exportado');
      this.log('Juego exportado en: ' + out);
    });
  }

  // Icono y pantalla de arranque en PNG (base64) para Windows y Android
  async branding() {
    const app = this.project.app || {};
    const url = async (id) => {
      if (!id) return null;
      try { const buf = await this.getBuffer(id); return URL.createObjectURL(new Blob([buf])); } catch { return null; }
    };
    const png = (c) => c.toDataURL('image/png').split(',')[1];
    const [iconUrl, splashUrl] = await Promise.all([url(app.icon), url(app.splash?.image)]);
    const out = { icon: png(await renderIcon(app, iconUrl, 1024)), splash: png(await renderSplash(app, splashUrl)) };
    [iconUrl, splashUrl].forEach((u) => u && URL.revokeObjectURL(u));
    return out;
  }

  // ---------- Modo juego ----------
  openGraphics() {
    openGraphicsPanel(document.body, {
      title: '🖥 Gráficos',
      extra: () => {
        const d = document.createElement('div');
        d.style.cssText = 'margin-top:12px;padding:10px;border-radius:8px;background:#1d2430;font-size:12px';
        const b = document.createElement('button');
        b.className = 'b';
        b.textContent = 'Usar como calidad por defecto del juego exportado';
        b.onclick = () => { const g = getGraphics(); this.project.graphics = { ...g }; this.commit('Gráficos del juego'); this.toast('Guardado: los juegos exportados empezarán con esta calidad'); };
        d.append('Estos ajustes se guardan en este ordenador (editor y vista de juego). ', b,
          this.project.graphics ? ` · El juego exportado empieza en «${this.project.graphics.quality}».` : ' · El juego exportado elegirá Alta (Media en móviles).');
        return d;
      },
    });
  }

  play(opts = {}) {
    if (this.playing) return;
    if (getGraphics().fullscreen) setFullscreen($('#play-host'), true);
    this.closeDrawers();
    this.editors.scripts.flush();
    this.editors.story?.flush();
    this.playing = true;
    document.body.classList.add('playing');
    this.engine.paused = true;
    const host = $('#play-host');
    host.classList.remove('hidden');
    $('#btn-play').textContent = '■ Detener';
    this.log('▶ Iniciando juego...');
    // Un modelo con zonas dinámicas que no se usa en ningún personaje/objeto no
    // puede simularse en la partida: avisar para no confundirlo con un fallo de tela.
    try {
      const p = this.project;
      const rest = JSON.stringify({ ...p, models: undefined });
      const orphan = (p.models || []).filter((m) => m.dyn?.paint && Object.keys(m.dyn.paint).length && !rest.includes('"' + m.id + '"'));
      const pc = p.player || {};
      const pch = (p.characters || []).find((c) => c.id === pc.characterId) || (p.characters || [])[0];
      const loUsaElJuego = !!pch && !pch.modelId;   // PlayMode lo asigna al jugador automáticamente
      if (orphan.length && !loUsaElJuego) this.toast('Aviso: ' + orphan.map((m) => m.name || m.id).join(', ') + ' tiene zonas dinámicas pero no está asignado a ningún personaje u objeto de la escena');
    } catch {}
    this.game = new PlayMode(host, this.project, {
      logger: this.logger,
      onExit: () => this.stopPlay(),
      onRestart: (pm) => { this.game = pm; },
      skipMenu: !!(opts.screen || opts.cinematic || opts.chapter),
      testCinematic: opts.cinematic || null,
      startChapter: opts.chapter || null,
      openScreen: opts.screen || null,
      // Si el proyecto define su propia calidad gráfica, se usa al probar para ver el
      // juego tal y como se exportará; si no, se mantiene la del editor.
      keepGraphics: !this.project.graphics,
    }).start();
  }

  stopPlay() {
    if (!this.playing) return;
    if (document.fullscreenElement) setFullscreen(null, false);
    this.game?.dispose();
    this.game = null;
    this.playing = false;
    document.body.classList.remove('playing');
    $('#play-host').classList.add('hidden');
    $('#btn-play').textContent = '▶ Jugar';
    // la historia con el editor visual de cinemáticas abierto sí pinta la escena
    this.engine.paused = ['scripts', 'audio', 'ui', 'agent', 'story'].includes(this.currentName) && !this.current?.needsRender;
    this.log('■ Juego detenido');
  }

  // ---------- Cajones laterales (móvil) ----------
  toggleDrawer(side) {
    const panel = side === 'left' ? this.left : this.right;
    const other = side === 'left' ? this.right : this.left;
    const open = !panel.classList.contains('open');
    other.classList.remove('open');
    panel.classList.toggle('open', open);
    $('#drawer-backdrop').classList.toggle('show', open);
    $('#mb-left').classList.toggle('active', open && side === 'left');
    $('#mb-right').classList.toggle('active', open && side === 'right');
  }

  closeDrawers() {
    this.left.classList.remove('open');
    this.right.classList.remove('open');
    $('#drawer-backdrop')?.classList.remove('show');
    $('#mb-left')?.classList.remove('active');
    $('#mb-right')?.classList.remove('active');
  }

  // ---------- Paneles redimensionables ----------
  loadLayout() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch { /* nada */ }
    const px = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
    this.layout = {
      left: px(saved.left, 290, 180, 560),
      right: px(saved.right, 330, 220, 600),
      console: px(saved.console, 220, 90, 600),
    };
    this.applyLayout();
  }

  applyLayout() {
    const s = document.documentElement.style;
    s.setProperty('--left-w', `${Math.round(this.layout.left)}px`);
    s.setProperty('--right-w', `${Math.round(this.layout.right)}px`);
    s.setProperty('--console-h', `${Math.round(this.layout.console)}px`);
  }

  saveLayout() {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(this.layout)); } catch { /* nada */ }
  }

  bindLayoutResizers() {
    const mobile = () => matchMedia('(max-width: 900px), (max-height: 520px)').matches;
    const start = (handle, row, move) => {
      if (!handle) return;
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || mobile()) return;
        e.preventDefault();
        try { handle.setPointerCapture(e.pointerId); } catch { /* ratón sintético / sin captura */ }
        handle.classList.add('dragging');
        document.body.classList.add(row ? 'layout-dragging-row' : 'layout-dragging');
        const onMove = (ev) => { move(ev); this.applyLayout(); this.engine?.resize?.(); };
        const stop = () => {
          handle.classList.remove('dragging');
          document.body.classList.remove('layout-dragging', 'layout-dragging-row');
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', stop);
          handle.removeEventListener('pointercancel', stop);
          this.saveLayout();
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', stop);
        handle.addEventListener('pointercancel', stop);
      });
    };
    const main = $('#main');
    start($('#left-resizer'), false, (e) => {
      const r = main.getBoundingClientRect();
      const max = Math.max(180, r.width - this.layout.right - 260);
      this.layout.left = Math.max(180, Math.min(max, e.clientX - r.left));
    });
    start($('#right-resizer'), false, (e) => {
      const r = main.getBoundingClientRect();
      const max = Math.max(220, r.width - this.layout.left - 260);
      this.layout.right = Math.max(220, Math.min(max, r.right - e.clientX));
    });
    start($('#console-resizer'), true, (e) => {
      // el panel inferior empuja (no tapa) a la vista y a los paneles laterales: siempre les deja sitio
      const bottom = $('#statusbar')?.getBoundingClientRect().top || window.innerHeight - 28;
      const top = $('#main')?.getBoundingClientRect().top || 50;
      const max = Math.max(120, bottom - top - 140);
      this.layout.console = Math.max(90, Math.min(max, bottom - e.clientY));
    });
  }

  // ---------- Interfaz ----------
  bindUI() {
    this.bindLayoutResizers();
    const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    document.documentElement.classList.toggle('touch', touch);
    $('#btn-undo').onclick = () => this.undo();
    $('#btn-ai').onclick = () => openAISettings();
    $('#btn-gfx').onclick = () => this.openGraphics();
    $('#btn-palette').onclick = () => openCommandPalette(this);
    $('#btn-help').onclick = () => openHelp(this);
    // modo Básico / Avanzado (solo cambia lo que se ve: las opciones técnicas se esconden en Básico)
    const paintMode = () => { const m = uiMode(); for (const b of document.querySelectorAll('#ui-mode button')) b.classList.toggle('on', b.dataset.m === m); };
    for (const b of document.querySelectorAll('#ui-mode button')) b.onclick = () => {
      setUiMode(b.dataset.m); paintMode();
      this.toast(b.dataset.m === 'basic' ? '🌱 Modo Básico: solo lo esencial. Cámbialo a Avanzado cuando quieras más opciones.' : '🛠 Modo Avanzado: todas las opciones a la vista.');
    };
    setUiMode(uiMode()); paintMode();
    $('#btn-gallery').onclick = () => { $('#topbar').classList.remove('menu-open'); openGalleryDialog(this); };
    // F11 en el juego: pantalla completa dedicada (solo el juego, sin el editor)
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F11' && this.playing) { e.preventDefault(); setFullscreen($('#play-host'), !document.fullscreenElement); }
    });
    onGraphicsChange((g, prev) => {
      if (g.water !== prev.water || g.particles !== prev.particles || g.marineDensity !== prev.marineDensity) this.current?.terrain?.rebuildWater?.();
      if (g.grassDensity !== prev.grassDensity) this.current?.terrain?.rebuildGrass?.();
    });
    $('#btn-github').onclick = () => openGitHubDialog(this, async () => {
      this.editors.scripts.flush();
      const assets = await this.gameAssets();
      return { json: JSON.stringify(this.project), name: this.project.name, assets, branding: await this.branding() };
    });
    $('#btn-redo').onclick = () => this.redo();
    $('#btn-menu').onclick = (e) => { e.stopPropagation(); $('#topbar').classList.toggle('menu-open'); };
    // selector de editor: un único botón con menú desplegable (como Blender)
    const edBtn = $('#editor-current'), edMenu = $('#editor-dropdown'), edSearch = $('#editor-search');
    const items = () => [...edMenu.querySelectorAll('.editor-item')];
    const closeEditorMenu = () => {
      edMenu.classList.add('hidden');
      edBtn.setAttribute('aria-expanded', 'false');
      edSearch.value = '';
      for (const b of items()) { b.hidden = false; b.classList.remove('pick'); }
      for (const g of edMenu.querySelectorAll('.em-group')) g.hidden = false;
    };
    const pick = (item) => {
      for (const b of items()) b.classList.toggle('pick', b === item);
      item?.scrollIntoView?.({ block: 'nearest' });
    };
    const choose = (item) => { if (!item) return; closeEditorMenu(); this.switchTab(item.dataset.tab); };
    edBtn.onclick = (e) => {
      e.stopPropagation();
      const open = edMenu.classList.toggle('hidden') === false;
      edBtn.setAttribute('aria-expanded', String(open));
      if (open) { edSearch.value = ''; edSearch.focus(); }
    };
    edMenu.addEventListener('click', (e) => {
      const item = e.target.closest('.editor-item');
      if (!item) return;
      e.stopPropagation();
      choose(item);
    });
    edSearch.addEventListener('input', () => {
      const q = edSearch.value.trim().toLowerCase();
      const all = items(), matches = all.filter((b) => !q || b.textContent.toLowerCase().includes(q));
      for (const b of all) b.hidden = !matches.includes(b);
      for (const g of edMenu.querySelectorAll('.em-group')) {
        let n = g.nextElementSibling, has = false;
        while (n && !n.classList.contains('em-group')) { if (n.classList.contains('editor-item') && !n.hidden) has = true; n = n.nextElementSibling; }
        g.hidden = !has;
      }
      // el primero que empieza por lo escrito queda preseleccionado, y si solo
      // hay una coincidencia se abre directamente (sin necesidad de hacer clic)
      const best = matches.find((b) => b.querySelector('.em-name')?.textContent.toLowerCase().startsWith(q)) || matches[0];
      pick(best);
      if (q.length >= 2 && matches.length === 1) choose(best);
    });
    edSearch.addEventListener('keydown', (e) => {
      const list = items().filter((b) => !b.hidden);
      if (!list.length) return;
      if (e.key === 'Enter') { e.preventDefault(); choose(edMenu.querySelector('.editor-item.pick') || list[0]); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = list.indexOf(edMenu.querySelector('.editor-item.pick'));
        pick(list[e.key === 'ArrowDown' ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1)]);
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !edMenu.classList.contains('hidden')) { closeEditorMenu(); e.stopPropagation(); } });
    document.querySelectorAll('.file-menu .btn').forEach((b) => b.addEventListener('click', () => $('#topbar').classList.remove('menu-open')));
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.file-menu, #btn-menu')) $('#topbar').classList.remove('menu-open');
      if (!e.target.closest('#editor-select')) closeEditorMenu();
    });
    $('#mb-left').onclick = () => this.toggleDrawer('left');
    $('#mb-right').onclick = () => this.toggleDrawer('right');
    $('#drawer-backdrop').addEventListener('click', () => this.closeDrawers());
    $('#btn-new').onclick = () => this.newProject();
    $('#btn-open').onclick = () => this.open();
    $('#btn-save').onclick = (e) => this.save(e.shiftKey);
    $('#btn-export').onclick = () => this.exportGame();
    $('#btn-play').onclick = () => (this.playing ? this.stopPlay() : this.play());
    $('#project-name').addEventListener('change', (e) => { this.project.name = e.target.value || 'Mi juego'; this.commit('Nombre del juego'); this.updateTitle(); });
    $('#btn-console').onclick = () => { if (this.areas.where('console') !== 'bottom' || !this.areas.bottomOpen()) { if (this.areas.where('console') === 'bottom') this.areas.openBottom(true); else this.areas.set('bottom', 'console'); } else this.areas.openBottom(false); };
    $('#console-close').onclick = () => this.areas.openBottom(false);
    // los botones de la consola pueden no estar en la página (si el panel de abajo muestra otra cosa)
    const cbtn = (id) => document.getElementById(id) || this.areas?.consoleButtons?.querySelector('#' + id) || document.createElement('button');
    cbtn('console-clear').onclick = () => { this.consoleBody.innerHTML = ''; this.consoleCount = 0; $('#console-count').textContent = '0'; };
    // Copiar la consola (todo, o solo avisos y errores) para pegarla donde haga falta
    const copyConsole = async (onlyProblems, btn) => {
      const lines = [...this.consoleBody.children]
        .filter((d) => !onlyProblems || d.classList.contains('error') || d.classList.contains('warn'))
        .map((d) => (d.classList.contains('error') ? '[ERROR] ' : d.classList.contains('warn') ? '[AVISO] ' : '') + d.textContent);
      const text = lines.join('\n');
      if (!text) { this.toast(onlyProblems ? 'No hay avisos ni errores en la consola' : 'La consola está vacía'); return; }
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch { /* sin permiso: método clásico */ }
      if (!ok) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0';
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        ta.remove();
      }
      this.toast(ok ? `📋 Copiadas ${lines.length} línea${lines.length > 1 ? 's' : ''} de la consola` : 'No se pudo copiar la consola');
      if (ok && btn) { const t = btn.textContent; btn.textContent = '✓ Copiado'; setTimeout(() => { btn.textContent = t; }, 1500); }
    };
    cbtn('console-copy').onclick = (e) => copyConsole(false, e.currentTarget);
    cbtn('console-copy-errors').onclick = (e) => copyConsole(true, e.currentTarget);
    // y que el texto también se pueda seleccionar a mano (Ctrl+C)
    this.consoleBody.style.userSelect = 'text';
    this.consoleBody.style.webkitUserSelect = 'text';
    this.consoleBody.style.cursor = 'text';

    window.addEventListener('keydown', (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
      if (e.ctrlKey && e.code === 'KeyS' && !this.playing) { e.preventDefault(); return this.save(e.shiftKey); }
      // herramientas: paleta de comandos, rendimiento, problemas y atajos
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK' && !this.playing) { e.preventDefault(); return openCommandPalette(this); }
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyP' && !this.playing) { e.preventDefault(); return openProblems(this); }
      if (e.code === 'F3') { e.preventDefault(); return toggleStats(this); }
      if (e.code === 'F1') { e.preventDefault(); return openHelp(this); }
      if (e.code === 'F5') { e.preventDefault(); return this.playing ? this.stopPlay() : this.play(); }
      if (this.playing || typing) return;
      if (e.ctrlKey && e.code === 'KeyZ') { e.preventDefault(); return e.shiftKey ? this.redo() : this.undo(); }
      if (e.ctrlKey && e.code === 'KeyY') { e.preventDefault(); return this.redo(); }
      this.current?.onKey?.(e);
    });
    window.addEventListener('beforeunload', (e) => {
      this.autosave();
      // en el navegador (sin la app de escritorio) el propio navegador avisa de los cambios sin guardar
      if (this.dirty && !window.egd) { e.preventDefault(); e.returnValue = ''; }
    });
    window.addEventListener('error', (e) => this.log('Error: ' + e.message, 'error'));
  }

  status(msg) { $('#status-text').textContent = msg; }

  toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toast-host').appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  log(msg, level = 'log') {
    const line = document.createElement('div');
    line.className = level;
    line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    const body = this.consoleBody;
    body.appendChild(line);
    body.scrollTop = body.scrollHeight;
    $('#console-count').textContent = ++this.consoleCount;
    if (level === 'error') { this.status('⚠ ' + msg); console.error(msg); }
  }
}

function clearPanel(n) { while (n.firstChild) n.firstChild.remove(); }

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function pickFile() {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = '.egdg,.gdeg,.json,application/json';
    i.onchange = async () => { const f = i.files[0]; resolve(f ? { filePath: null, json: await f.text() } : null); };
    i.click();
  });
}

window.app = new App();
