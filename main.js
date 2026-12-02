// Easy Game Developer - proceso principal de Electron
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, session, protocol, net } = require('electron');
const { pathToFileURL, fileURLToPath } = require('url');
const path = require('path');
const fs = require('fs');

const APP_VERSION = require('./package.json').version;
let win = null;
// al instalar una actualización la app se cierra sin volver a preguntar (la interfaz ya preguntó)
let updating = false;
app.on('before-quit', () => { if (updating) app.removeAllListeners('window-all-closed'); });
let splashWin = null;
let launcherChoice = null;
let launcherDoneResolve = null;
const launcherDone = new Promise((r) => { launcherDoneResolve = r; });
const SPLASH_W = 920;
const SPLASH_IMG_H = 265; // 920 * 396/1376
const SPLASH_PANEL_H = 540;

function createSplash() {
  splashWin = new BrowserWindow({
    width: SPLASH_W,
    height: SPLASH_IMG_H,
    frame: false,
    transparent: false,
    backgroundColor: '#101217',
    resizable: false,
    center: true,
    show: false,
    useContentSize: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  splashWin.loadFile(path.join(__dirname, 'src', 'assets', 'splash.html'));
  splashWin.once('ready-to-show', () => splashWin.show());
  splashWin.on('closed', () => { splashWin = null; if (launcherDoneResolve) { launcherDoneResolve(); launcherDoneResolve = null; } });
  return splashWin;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#14161b',
    title: `Easy Game Developer v${APP_VERSION}`,
    icon: path.join(__dirname, 'src', 'assets', 'egd-icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    win.webContents.executeJavaScript(`(function(){var e=document.getElementById('app-version');if(e)e.textContent='v${APP_VERSION}';})()`).catch(() => {});
  });
  if (process.argv.includes('--dev')) win.webContents.openDevTools();
  // Al cerrar: la interfaz pregunta si hay cambios sin guardar (Guardar / No guardar / Cancelar).
  let allowClose = false, asking = false, hung = false;
  win.on('unresponsive', () => { hung = true; });
  win.on('responsive', () => { hung = false; });
  win.on('close', (e) => {
    if (allowClose || updating || hung || win.webContents.isCrashed()) return;
    e.preventDefault();
    if (asking) return;
    asking = true;
    win.webContents.send('app:close-request');
  });
  ipcMain.removeHandler('app:close');
  ipcMain.handle('app:close', async (_e, ok) => {
    asking = false;
    if (ok && win && !win.isDestroyed()) { allowClose = true; win.close(); }
    return true;
  });
  return win;
}

ipcMain.handle('launcher:choose', async (_e, choice) => {
  launcherChoice = choice || { dismiss: true };
  if (win && !win.isDestroyed()) win.webContents.send('launcher:choice', launcherChoice);
  if (launcherDoneResolve) { launcherDoneResolve(); launcherDoneResolve = null; }
  return true;
});
ipcMain.handle('launcher:consume', async () => {
  await launcherDone;
  const c = launcherChoice;
  launcherChoice = null;
  return c;
});
ipcMain.handle('launcher:ready', async () => {
  // abierto con doble clic: la interfaz ya está lista, se abre el archivo
  if (launcherChoice?.fromFile && win && !win.isDestroyed()) { win.webContents.send('launcher:choice', launcherChoice); launcherChoice = null; }
  if (splashWin && !splashWin.isDestroyed()) {
    const b = splashWin.getContentBounds();
    const from = b.height;
    const to = SPLASH_IMG_H + SPLASH_PANEL_H;
    const centerY = b.y + Math.round(from / 2);
    const steps = 18;
    let i = 0;
    const tick = () => {
      if (!splashWin || splashWin.isDestroyed()) return;
      i++;
      const t = i / steps;
      const e = 1 - Math.pow(1 - t, 3);
      const h = Math.round(from + (to - from) * e);
      const y = Math.round(centerY - h / 2);
      splashWin.setContentBounds({ x: b.x, y, width: b.width, height: h });
      if (i < steps) setTimeout(tick, 16);
      else splashWin.webContents.send('launcher:open');
    };
    tick();
  }
  return true;
});
ipcMain.handle('launcher:about', async () => ({
  name: 'Easy Game Developer',
  version: APP_VERSION,
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
}));

// ---------- Abrir un .egdg con doble clic ----------
// Windows pasa el archivo como argumento. Si EGD ya estaba abierto, el archivo va a esa ventana.
const PROJ_ARG = /\.egdg$|\.gdeg$|\.egd\.json$/i;
function fileFromArgv(argv) {
  for (const a of (argv || []).slice(1)) {
    if (typeof a === 'string' && PROJ_ARG.test(a)) { try { if (fs.existsSync(a)) return path.resolve(a); } catch { /* nada */ } }
  }
  return null;
}
let pendingOpen = fileFromArgv(process.argv);
// Solo se reenvía a la ventana abierta cuando hay un archivo que abrir (sin archivo se puede abrir otro EGD).
const gotLock = app.requestSingleInstanceLock({ file: pendingOpen });
if (!gotLock && pendingOpen) app.quit();
function openInWindow(file) {
  if (!file) return;
  addRecent(file);
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    win.webContents.send('project:open-path', file);
  } else pendingOpen = file;
}
app.on('second-instance', (_e, argv, _cwd, data) => openInWindow(data?.file || fileFromArgv(argv)));
app.on('open-file', (e, file) => { e.preventDefault(); if (app.isReady()) openInWindow(file); else pendingOpen = file; });   // macOS

app.whenReady().then(async () => {
  if (!gotLock && pendingOpen) return;
  // Limpia solo la caché de recursos (JS/CSS). NO borra localStorage ni IndexedDB:
  // ahí viven los proyectos, ajustes y partidas guardadas del usuario.
  try { await session.defaultSession.clearCache(); } catch { /* sin caché que limpiar */ }
  // En la app instalada three.js va aparte (resources/three): el instalador quita las carpetas «examples»
  // de node_modules y ahí están los cargadores de modelos. Las peticiones a node_modules/three se sirven desde allí.
  if (app.isPackaged) {
    const threeRes = path.join(process.resourcesPath, 'three');
    protocol.handle('file', (req) => {
      let p = '';
      try { p = fileURLToPath(req.url); } catch { /* url rara */ }
      const m = /[\\/]node_modules[\\/]three[\\/](.*)$/.exec(p);
      if (m) return net.fetch(pathToFileURL(path.join(threeRes, m[1])).toString(), { bypassCustomProtocolHandlers: true });
      return net.fetch(req, { bypassCustomProtocolHandlers: true });
    });
  }
  // abierto con doble clic en un .egdg: sin ventana de inicio, directo al proyecto
  let splash = null;
  if (pendingOpen) {
    addRecent(pendingOpen);
    launcherChoice = { file: pendingOpen, fromFile: true };
    pendingOpen = null;
    if (launcherDoneResolve) { launcherDoneResolve(); launcherDoneResolve = null; }
  } else splash = createSplash();
  const main = createWindow();
  const mainReady = new Promise((resolve) => {
    main.once('ready-to-show', resolve);
    main.webContents.once('did-fail-load', resolve);
  });
  await Promise.all([mainReady, launcherDone]);
  if (splash && !splash.isDestroyed()) splash.close();
  if (!main.isDestroyed()) { main.show(); main.focus(); }
});
// ---------- 🧍 Mixamo dentro de EGD ----------
// Se abre mixamo.com con la cuenta de Adobe del usuario (sesión aparte, se recuerda). Lo que descargue
// (FBX o ZIP) se pasa a la ventana principal, que lo añade a la biblioteca de animaciones del proyecto.
let mixamoWin = null;
ipcMain.handle('mixamo:open', async () => {
  if (mixamoWin && !mixamoWin.isDestroyed()) { mixamoWin.show(); mixamoWin.focus(); return true; }
  mixamoWin = new BrowserWindow({
    width: 1300, height: 860, title: 'Mixamo — Easy Game Developer', autoHideMenuBar: true,
    icon: path.join(__dirname, 'src', 'assets', 'egd-icon.png'),
    webPreferences: { partition: 'persist:mixamo', contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const ses = mixamoWin.webContents.session;
  if (!ses.egdHooked) {
    ses.egdHooked = true;
    ses.on('will-download', (_e, item) => {
      const name = item.getFilename() || 'mixamo.fbx';
      const tmp = path.join(app.getPath('temp'), `egd-mixamo-${Date.now()}-${name}`);
      item.setSavePath(tmp);
      item.once('done', (_ev, state) => {
        if (state !== 'completed') return;
        try {
          const data = fs.readFileSync(tmp);
          if (win && !win.isDestroyed()) win.webContents.send('mixamo:file', { name, data });
          fs.unlink(tmp, () => {});
        } catch (err) { console.warn('Mixamo:', err); }
      });
    });
  }
  // el inicio de sesión de Adobe abre ventanas propias: se permiten (misma sesión)
  mixamoWin.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: 'persist:mixamo', sandbox: true } } }));
  mixamoWin.on('closed', () => { mixamoWin = null; });
  await mixamoWin.loadURL('https://www.mixamo.com/').catch(() => {});
  return true;
});

// ---------- Actualizaciones ----------
const updater = require('./updater').setup(() => win);
ipcMain.handle('update:prepare', async () => { updating = true; return true; });
app.on('window-all-closed', () => app.quit());

const safeName = (s) => String(s || 'juego').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-') || 'juego';

// ---------- Proyecto (JSON) ----------
// Guarda el proyecto completo y, junto a él, cada mapa en maps/<nombre>.map.json
// carpeta «proyectos» junto a la app: ahí viven los proyectos (y su miniatura <nombre>.thumb.jpg)
// En la versión instalada (.exe) la carpeta de la app es de solo lectura: los proyectos van a Documentos.
const PROJ_DIR = app.isPackaged ? path.join(app.getPath('documents'), 'Easy Game Developer', 'proyectos') : path.join(__dirname, 'proyectos');
// Formato de proyecto: .egdg (EGD Game). Los antiguos .gdeg / .egd.json / .json se siguen abriendo (y al guardar pasan a .egdg).
const GDEG = 'egdg';
const IS_CURRENT = /\.egdg$/i;
const PROJ_FILE = /\.egdg$|\.gdeg$|\.egd\.json$/i;
const BACKUP_FILE = /\.egdg$|\.gdeg$/i;
const baseOf = (f) => f.replace(/(\.egdg|\.gdeg|\.egd\.json|\.json)+$/i, '');   // también «x.egdg.gdeg» (guardados con versiones anteriores)
const rankOf = (f) => (IS_CURRENT.test(f) ? 3 : /\.gdeg$/i.test(f) ? 2 : 1);
const thumbOf = (f) => baseOf(f) + '.thumb.jpg';
const insideProj = (f) => path.resolve(f).startsWith(path.resolve(PROJ_DIR) + path.sep);
const OPEN_FILTERS = [{ name: 'Juego de Easy Game Developer (.egdg)', extensions: [GDEG, 'gdeg', 'json'] }];

// proyectos abiertos o guardados en otras carpetas (para «Proyectos recientes»)
const recentFile = () => path.join(app.getPath('userData'), 'recientes.json');
const readRecent = () => { try { return JSON.parse(fs.readFileSync(recentFile(), 'utf8')).filter((f) => typeof f === 'string'); } catch { return []; } };
function addRecent(file) {
  try {
    const f = path.resolve(file);
    const list = [f, ...readRecent().filter((x) => path.resolve(x) !== f)].slice(0, 30);
    fs.mkdirSync(path.dirname(recentFile()), { recursive: true });
    fs.writeFileSync(recentFile(), JSON.stringify(list), 'utf8');
  } catch { /* sin recientes */ }
}
const isKnown = (f) => insideProj(f) || readRecent().some((x) => path.resolve(x) === path.resolve(f));

ipcMain.handle('project:save', async (_e, { json, filePath, maps, assets, thumb, name }) => {
  let target = filePath;
  if (!target) {
    fs.mkdirSync(PROJ_DIR, { recursive: true });
    const r = await dialog.showSaveDialog(win, {
      title: 'Guardar proyecto',
      defaultPath: path.join(PROJ_DIR, safeName(name || 'mi-juego').toLowerCase() + '.' + GDEG),
      filters: [{ name: 'Juego de Easy Game Developer (.egdg)', extensions: [GDEG] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  // siempre se guarda como .egdg (un proyecto .gdeg o .json antiguo se guarda a su lado como .egdg)
  if (!IS_CURRENT.test(target)) target = baseOf(target) + '.' + GDEG;
  backupBefore(target, json);
  fs.writeFileSync(target, json, 'utf8');
  addRecent(target);
  // miniatura de la escena (para la ventana de «Nuevo»)
  if (typeof thumb === 'string' && thumb.startsWith('data:image/jpeg;base64,')) {
    try { fs.writeFileSync(thumbOf(target), Buffer.from(thumb.slice(23), 'base64')); } catch { /* sin miniatura */ }
  }
  // modelos y animaciones (FBX/GLB) en la carpeta assets/ junto al proyecto
  if (Array.isArray(assets) && assets.length) {
    const dir = path.dirname(target);
    for (const a of assets) {
      const file = path.resolve(dir, a.rel);
      if (!file.startsWith(path.resolve(dir))) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (!fs.existsSync(file) || fs.statSync(file).size !== a.data.byteLength) fs.writeFileSync(file, Buffer.from(a.data));
    }
  }
  if (Array.isArray(maps) && maps.length) {
    const mapsDir = path.join(path.dirname(target), 'maps');
    fs.mkdirSync(mapsDir, { recursive: true });
    for (const m of maps) fs.writeFileSync(path.join(mapsDir, safeName(m.name) + '.map.json'), m.json, 'utf8');
  }
  return target;
});

ipcMain.handle('project:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Cargar proyecto desde una carpeta',
    filters: OPEN_FILTERS,
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  addRecent(r.filePaths[0]);
  return { filePath: r.filePaths[0], json: fs.readFileSync(r.filePaths[0], 'utf8') };
});

// Copias de seguridad: antes de guardar, la versión anterior va a «.copias/<proyecto>/» (se guardan las 15 últimas)
const BACKUPS = 15;
const backupDir = (file) => path.join(path.dirname(file), '.copias', path.basename(baseOf(file)));
function backupBefore(target, json) {
  try {
    if (!fs.existsSync(target)) return;
    const old = fs.readFileSync(target, 'utf8');
    if (old === json || old.length < 20) return;
    const dir = backupDir(target);
    fs.mkdirSync(dir, { recursive: true });
    const st = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    fs.writeFileSync(path.join(dir, `${path.basename(baseOf(target))}-${st}.egdg`), old, 'utf8');
    const all = fs.readdirSync(dir).filter((f) => BACKUP_FILE.test(f)).sort();
    for (const f of all.slice(0, Math.max(0, all.length - BACKUPS))) fs.rmSync(path.join(dir, f), { force: true });
  } catch (e) { console.warn('No se pudo hacer la copia de seguridad:', e.message); }
}
ipcMain.handle('backups:list', async (_e, file) => {
  try {
    if (!file || !isKnown(file)) return [];
    const dir = backupDir(file);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => BACKUP_FILE.test(f)).map((f) => {
      const p = path.join(dir, f), st = fs.statSync(p);
      return { file: p, date: st.mtimeMs, size: st.size };
    }).sort((a, b) => b.date - a.date);
  } catch { return []; }
});
ipcMain.handle('backups:read', async (_e, file) => {
  // solo archivos dentro de una carpeta «.copias»
  if (!file || !/[\\/]\.copias[\\/]/.test(file) || !BACKUP_FILE.test(file) || !fs.existsSync(file)) return null;
  return { filePath: null, json: fs.readFileSync(file, 'utf8') };
});
ipcMain.handle('backups:folder', async (_e, file) => {
  if (!file || !isKnown(file)) return false;
  const dir = backupDir(file);
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
  return true;
});

// proyectos de la carpeta «proyectos» y los recientes de otras carpetas (con su miniatura)
function projectInfo(file) {
  const st = fs.statSync(file);
  // el nombre está al principio del archivo: no hace falta leerlo entero
  const fd = fs.openSync(file, 'r'), buf = Buffer.alloc(4096); fs.readSync(fd, buf, 0, 4096, 0); fs.closeSync(fd);
  const m = /"name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(buf.toString('utf8'));
  let name = path.basename(baseOf(file));
  try { if (m) name = JSON.parse('"' + m[1] + '"'); } catch { /* nombre del archivo */ }
  const t = thumbOf(file);
  const thumb = fs.existsSync(t) ? 'data:image/jpeg;base64,' + fs.readFileSync(t).toString('base64') : null;
  return { file, name, date: st.mtimeMs, size: st.size, thumb, legacy: !IS_CURRENT.test(file), folder: path.dirname(file), local: insideProj(file) };
}
ipcMain.handle('projects:list', async () => {
  fs.mkdirSync(PROJ_DIR, { recursive: true });
  const files = [...fs.readdirSync(PROJ_DIR).filter((f) => PROJ_FILE.test(f)).map((f) => path.join(PROJ_DIR, f)), ...readRecent()];
  const byBase = new Map();
  for (const file of files) {
    try {
      if (!fs.existsSync(file)) continue;
      const key = path.resolve(baseOf(file)).toLowerCase();
      const prev = byBase.get(key);
      // si hay varias versiones del mismo proyecto (.egdg, .gdeg, .json), se enseña la más nueva en formato
      if (prev && rankOf(prev.file) >= rankOf(file)) continue;
      byBase.set(key, projectInfo(file));
    } catch { /* archivo raro */ }
  }
  return [...byBase.values()].sort((a, b) => b.date - a.date);
});
ipcMain.handle('projects:read', async (_e, file) => {
  if (!file || !isKnown(file) || !fs.existsSync(file)) return null;
  addRecent(file);
  return { filePath: file, json: fs.readFileSync(file, 'utf8') };
});
ipcMain.handle('projects:forget', async (_e, file) => {
  try { fs.writeFileSync(recentFile(), JSON.stringify(readRecent().filter((x) => path.resolve(x) !== path.resolve(file))), 'utf8'); } catch { /* nada */ }
  return true;
});
// importar un proyecto de otra carpeta: se copia (con sus modelos, mapas y miniatura) a «proyectos»
ipcMain.handle('projects:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar proyecto', filters: OPEN_FILTERS, properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0], srcDir = path.dirname(src);
  fs.mkdirSync(PROJ_DIR, { recursive: true });
  if (path.resolve(srcDir) === path.resolve(PROJ_DIR)) return { filePath: src, json: fs.readFileSync(src, 'utf8') };
  const json = fs.readFileSync(src, 'utf8');
  const base = path.basename(baseOf(src));
  let dst = path.join(PROJ_DIR, base + '.' + GDEG), n = 2;
  while (fs.existsSync(dst)) dst = path.join(PROJ_DIR, `${base}-${n++}.${GDEG}`);
  fs.writeFileSync(dst, json, 'utf8');
  const copy = (a, b) => { try { if (fs.existsSync(a) && !fs.existsSync(b)) { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); } } catch { /* sigue */ } };
  copy(thumbOf(src), thumbOf(dst));
  // archivos de modelos que usa (assets/<id>.<ext>) y sus mapas
  try {
    const p = JSON.parse(json);
    for (const [id, m] of Object.entries(p.assets || {})) { const rel = m.rel || `assets/${id}.${m.ext || 'bin'}`; copy(path.resolve(srcDir, rel), path.resolve(PROJ_DIR, rel)); }
  } catch { /* sin assets */ }
  try { for (const f of fs.readdirSync(path.join(srcDir, 'maps'))) copy(path.join(srcDir, 'maps', f), path.join(PROJ_DIR, 'maps', f)); } catch { /* sin mapas */ }
  return { filePath: dst, json };
});
ipcMain.handle('projects:folder', async () => { fs.mkdirSync(PROJ_DIR, { recursive: true }); await shell.openPath(PROJ_DIR); });

ipcMain.handle('asset:read', async (_e, { projectFile, rel }) => {
  const dir = path.resolve(path.dirname(projectFile));
  const file = path.resolve(dir, rel);
  if (!file.startsWith(dir) || !fs.existsSync(file)) return null;
  return new Uint8Array(fs.readFileSync(file));
});

// ---------- Descargar modelos (GLB/GLB) desde una URL ----------
// Se hace aquí, fuera del renderer, para no depender de CORS ni de la política de contenidos.
const MAX_MODEL_BYTES = 200 * 1024 * 1024;
ipcMain.handle('asset:download', async (_e, rawUrl) => {
  let url;
  try { url = new URL(String(rawUrl)); } catch { throw new Error('La URL no es válida'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Solo se permiten enlaces http o https');

  let res;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(90000),
      headers: { 'user-agent': 'EasyGameDeveloper/0.1', accept: '*/*' },
    });
  } catch (e) {
    if (e.name === 'TimeoutError' || /abort/i.test(e.message)) throw new Error('La descarga tardó demasiado (90 s). Prueba con otro enlace o descarga el archivo a mano.');
    throw new Error('No se pudo conectar con el servidor: ' + e.message);
  }
  if (!res.ok) throw new Error(`El servidor respondió ${res.status} ${res.statusText}`.trim());
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_MODEL_BYTES) throw new Error('El archivo pesa más de 200 MB: descárgalo tú y usa «⬆ Importar modelo».');

  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > MAX_MODEL_BYTES) throw new Error('El archivo pesa más de 200 MB: descárgalo tú y usa «⬆ Importar modelo».');
    chunks.push(Buffer.from(chunk));
  }

  let name = '';
  try { name = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || ''); } catch { /* nombre raro */ }
  name = name.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'modelo.glb';
  let ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const type = String(res.headers.get('content-type') || '').toLowerCase();
  if (!['glb', 'gltf', 'fbx', 'obj', 'zip'].includes(ext)) {
    if (/zip/.test(type)) ext = 'zip';
    else if (/gltf-binary|model\/glb|\bglb\b/.test(type)) ext = 'glb';
    else if (/model\/gltf|application\/json/.test(type)) ext = 'gltf';
    else if (/\bfbx\b/.test(type)) ext = 'fbx';
  }
  if (!ext) throw new Error('El enlace no parece un modelo (GLB, FBX, OBJ o ZIP). Usa el enlace directo al archivo.');
  name = name.replace(/\.[^.]*$/, '') + '.' + ext;
  return { data: new Uint8Array(Buffer.concat(chunks)), name, size };
});

// ---------- Guardar texturas de modelos en el ordenador ----------
const IMG_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif']);
const imgName = (s) => String(s || 'textura').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
ipcMain.handle('asset:saveAs', async (_e, { name, ext, data } = {}) => {
  const e = String(ext || '').replace(/^\./, '').toLowerCase();
  if (!IMG_EXT.has(e)) throw new Error('Formato de imagen no soportado: ' + (e || 'desconocido'));
  const base = imgName(name);
  const r = await dialog.showSaveDialog(win, {
    title: 'Guardar textura',
    defaultPath: base.toLowerCase().endsWith('.' + e) ? base : base + '.' + e,
    filters: [{ name: 'Imagen ' + e.toUpperCase(), extensions: [e] }, { name: 'Todas', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(data || []));
  return r.filePath;
});

ipcMain.handle('asset:saveMany', async (_e, files = []) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Carpeta donde guardar las texturas',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return 0;
  let n = 0;
  for (const f of files) {
    if (!f?.name || !f?.data) continue;
    fs.writeFileSync(path.join(r.filePaths[0], imgName(f.name)), Buffer.from(f.data));
    n++;
  }
  return n;
});

// ---------- Buscar modelos gratis en varias webs (y traer sus miniaturas) ----------
const modelSearch = require('./model-search');
const soundSearch = require('./sound-search');
ipcMain.handle('sound:search', async (_e, { query, opts } = {}) => soundSearch.search(String(query || ''), opts || {}));
ipcMain.handle('sound:download', async (_e, url) => soundSearch.download(url));
ipcMain.handle('model:search', async (_e, { query, opts } = {}) => modelSearch.search(String(query || ''), opts || {}));

// ---------- 🎙 Voces realistas (Gemini / ElevenLabs) desde el proceso principal: sin CORS ----------
// El protocolo está en src/engine/VoiceCloud.js (módulo ES que también usa la versión web).
let voiceCloudP = null;
const voiceCloud = () => (voiceCloudP ||= import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, 'src', 'engine', 'VoiceCloud.js')).toString('base64')));
ipcMain.handle('voice:tts', async (_e, req) => { try { return await (await voiceCloud()).cloudTTS(fetch, req || {}); } catch (e) { return { error: e.message }; } });
ipcMain.handle('voice:voices', async (_e, req) => { try { return { voices: await (await voiceCloud()).cloudVoices(fetch, req || {}) }; } catch (e) { return { error: e.message }; } });

// ---------- 🔊 Efectos (ElevenLabs) y música (Suno) desde el proceso principal: sin CORS ----------
let audioCloudP = null;
const audioCloud = () => (audioCloudP ||= import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, 'src', 'engine', 'AudioCloud.js')).toString('base64')));
ipcMain.handle('audio:sfx', async (e, req) => { try { const onStatus = (text) => { try { e.sender.send('audio:progress', { text }); } catch { /* ventana cerrada */ } }; return await (await audioCloud()).elevenSfx(fetch, { ...(req || {}), onStatus }); } catch (e) { return { error: e.message }; } });
ipcMain.handle('audio:music', async (e, req) => { try { const c = await audioCloud(); const onStatus = (text) => { try { e.sender.send('audio:progress', { text }); } catch { /* ventana cerrada */ } }; return await (req?.engine === 'eleven' ? c.elevenMusic(fetch, { ...req, onStatus }) : c.sunoMusic(fetch, { ...req, onStatus })); } catch (e) { return { error: e.message }; } });

// ---------- IA (desde el proceso principal: sin problemas de CORS) ----------
const ai = require('./ai');
const aiCache = () => path.join(app.getPath('userData'), 'ia');
// el texto va llegando a la interfaz mientras la IA escribe (para enseñar el progreso y poder cancelar)
ipcMain.handle('ai:chat', async (e, { settings, system, user, maxTokens, id }) => {
  let last = 0;
  const onText = id ? (_t, all) => { const now = Date.now(); if (now - last > 250) { last = now; try { e.sender.send('ai:progress', { id, chars: all.length, tail: all.slice(-160) }); } catch { /* ventana cerrada */ } } } : null;
  return ai.chat(settings, system, user, maxTokens, { id, onText, cacheDir: aiCache() });
});
ipcMain.handle('ai:cancel', async (_e, id) => ai.cancel(id));
ipcMain.handle('ai:models', async (_e, { settings }) => ai.models(settings, { cacheDir: aiCache() }));
ipcMain.handle('ai:catalog', async (_e, { force } = {}) => (await ai.catalog({ force, cacheDir: aiCache() })).data);

// ---------- Mapas sueltos (JSON) ----------
ipcMain.handle('map:save', async (_e, { json, name }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Guardar mapa',
    defaultPath: safeName(name) + '.map.json',
    filters: [{ name: 'Mapa Easy Game Dev', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, json, 'utf8');
  return r.filePath;
});

ipcMain.handle('map:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Cargar mapa',
    filters: [{ name: 'Mapa Easy Game Dev', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return { filePath: r.filePaths[0], json: fs.readFileSync(r.filePaths[0], 'utf8') };
});

// ---------- Exportar juego jugable ----------
const exporter = require('./exporter');
const github = require('./github');
const ENGINE_DIR = path.join(__dirname, 'src', 'engine');
const THREE_DIR = app.isPackaged ? path.join(process.resourcesPath, 'three') : path.join(__dirname, 'node_modules', 'three');

ipcMain.handle('project:export', async (_e, { json, name, assets, branding }) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Elige la carpeta donde exportar el juego',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const out = path.join(r.filePaths[0], exporter.safeName(name));
  const files = [...exporter.gameFiles({ json, name, assets, branding, engineDir: ENGINE_DIR }), ...exporter.threeLibFiles(THREE_DIR)];
  for (const f of files) {
    const target = path.join(out, f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.data);
  }
  return out;
});

// ---------- GitHub: subir y compilar en la nube ----------
ipcMain.handle('github:user', async (_e, { token }) => github.user(token));

ipcMain.handle('github:push', async (e, { token, repo, isPrivate, includeSource, platforms, json, name, assets, branding }) => {
  const files = exporter.gameFiles({ json, name, assets, branding, platforms, engineDir: ENGINE_DIR, includeSource });
  const stamp = new Date().toLocaleString('es-ES');
  return github.push({
    token, repo, isPrivate, files,
    message: `Actualizar «${name}» desde Easy Game Developer (${stamp}) · ${(platforms || []).join(', ')}`,
    onProgress: (msg) => e.sender.send('github:progress', msg),
  });
});

ipcMain.handle('github:status', async (_e, payload) => github.status(payload));

ipcMain.handle('shell:open', async (_e, url) => {
  if (/^https:\/\//.test(String(url))) await shell.openExternal(url);
});

// ---------- Galería de EGD (compartida entre todos los proyectos) ----------
// En la carpeta de datos de la app: galeria/index.json, galeria/items/<id>.json y galeria/assets/<archivo>
const galDir = () => path.join(app.getPath('userData'), 'galeria');
const galFile = (gid) => path.join(galDir(), 'items', String(gid).replace(/[^a-zA-Z0-9_-]/g, '_') + '.json');
const galAsset = (id, ext) => path.join(galDir(), 'assets', String(id).replace(/[^a-zA-Z0-9_-]/g, '_') + '.' + String(ext || 'bin').replace(/[^a-zA-Z0-9]/g, ''));
function galIndex() {
  try { return JSON.parse(fs.readFileSync(path.join(galDir(), 'index.json'), 'utf8')); } catch { return []; }
}
function galWriteIndex(list) {
  fs.mkdirSync(galDir(), { recursive: true });
  fs.writeFileSync(path.join(galDir(), 'index.json'), JSON.stringify(list), 'utf8');
}
ipcMain.handle('gallery:list', async () => galIndex());
ipcMain.handle('gallery:get', async (_e, gid) => { try { return JSON.parse(fs.readFileSync(galFile(gid), 'utf8')); } catch { return null; } });
ipcMain.handle('gallery:hasAssets', async (_e, list) => (list || []).filter((a) => fs.existsSync(galAsset(a.id, a.ext))).map((a) => a.id));
ipcMain.handle('gallery:put', async (_e, { entry, assets }) => {
  fs.mkdirSync(path.join(galDir(), 'items'), { recursive: true });
  fs.mkdirSync(path.join(galDir(), 'assets'), { recursive: true });
  for (const a of assets || []) {
    const f = galAsset(a.id, a.ext);
    if (!fs.existsSync(f) || fs.statSync(f).size !== a.data.byteLength) fs.writeFileSync(f, Buffer.from(a.data));
  }
  fs.writeFileSync(galFile(entry.gid), JSON.stringify(entry), 'utf8');
  const { data, ...head } = entry;
  const list = galIndex().filter((x) => x.gid !== entry.gid);
  list.push(head);
  galWriteIndex(list);
  return true;
});
ipcMain.handle('gallery:asset', async (_e, { id, ext }) => {
  const f = galAsset(id, ext);
  return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : null;
});
ipcMain.handle('gallery:delete', async (_e, gid) => {
  const list = galIndex().filter((x) => x.gid !== gid);
  galWriteIndex(list);
  try { fs.unlinkSync(galFile(gid)); } catch { /* ya no estaba */ }
  // borra los archivos que ya no usa nadie
  const used = new Set(list.flatMap((x) => Object.keys(x.assets || {})));
  try {
    for (const f of fs.readdirSync(path.join(galDir(), 'assets'))) if (!used.has(f.replace(/\.[^.]+$/, ''))) fs.unlinkSync(path.join(galDir(), 'assets', f));
  } catch { /* sin carpeta */ }
  return true;
});
ipcMain.handle('gallery:folder', async () => { fs.mkdirSync(galDir(), { recursive: true }); await shell.openPath(galDir()); });
