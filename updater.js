// Actualizaciones automáticas de Easy Game Developer.
//  - Instalador (NSIS): electron-updater descarga, comprueba (sha512) e instala en silencio y reinicia.
//  - Portable: se descarga el .exe nuevo junto al actual, se abre y se cierra el viejo.
//  - Desde el código (INICIAR.bat / npm start): solo avisa y abre la página de la versión.
// La interfaz recibe el estado por 'update:status' y pide acciones con update:check / update:download / update:install.
const { app, ipcMain, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const OWNER = 'jirohn';
const REPO = 'Easy-Game-Developer';
const RELEASES = `https://github.com/${OWNER}/${REPO}/releases`;
const CHECK_EVERY = 4 * 3600e3;

const portableExe = () => process.env.PORTABLE_EXECUTABLE_FILE || '';
const mode = () => (!app.isPackaged ? 'source' : portableExe() ? 'portable' : process.platform === 'win32' ? 'installer' : 'source');

// 1.2.10 > 1.2.9
function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

async function latestRelease() {
  const res = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'EasyGameDeveloper' },
  });
  if (!res.ok) throw new Error('GitHub respondió ' + res.status);
  const j = await res.json();
  return {
    version: String(j.tag_name || '').replace(/^v/, ''),
    notes: j.body || '',
    url: j.html_url || RELEASES,
    date: j.published_at,
    assets: (j.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size })),
  };
}

function setup(getWin) {
  let state = { state: 'idle', mode: mode(), current: app.getVersion() };
  let release = null, updater = null, checking = null, downloadedPortable = '';
  const send = (patch) => {
    state = { ...state, ...patch };
    const w = getWin();
    if (w && !w.isDestroyed()) w.webContents.send('update:status', state);
  };

  // electron-updater solo en la versión instalada
  if (state.mode === 'installer') {
    try {
      ({ autoUpdater: updater } = require('electron-updater'));
      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = true;   // si la descargas y cierras, se instala al salir
      updater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent || 0), transferred: p.transferred, total: p.total, speed: p.bytesPerSecond }));
      updater.on('update-downloaded', () => send({ state: 'ready', percent: 100 }));
      updater.on('error', (e) => send({ state: 'error', error: friendly(e) }));
    } catch (e) {
      console.warn('electron-updater no disponible:', e.message);
      updater = null;
    }
  }

  async function check(manual = false) {
    if (checking) return checking;
    checking = (async () => {
      if (manual) send({ state: 'checking' });
      try {
        release = await latestRelease();
        if (!release.version || !newer(release.version, app.getVersion())) {
          send({ state: 'latest', latest: release.version || app.getVersion() });
          return state;
        }
        // con el instalador, electron-updater también tiene que ver la versión (lee latest.yml de la release)
        if (updater) { try { await updater.checkForUpdates(); } catch (e) { console.warn('checkForUpdates:', e.message); } }
        send({ state: 'available', latest: release.version, notes: release.notes, url: release.url, date: release.date });
      } catch (e) {
        if (manual) send({ state: 'error', error: friendly(e) });
      } finally { checking = null; }
      return state;
    })();
    return checking;
  }

  async function downloadPortable() {
    const a = release?.assets.find((x) => /Portable\.exe$/i.test(x.name));
    if (!a) throw new Error('Esta versión no trae el .exe portable');
    const dir = path.dirname(portableExe());
    const dst = path.join(dir, a.name);
    const tmp = dst + '.descargando';
    const res = await net.fetch(a.url);
    if (!res.ok || !res.body) throw new Error('La descarga respondió ' + res.status);
    const total = Number(res.headers.get('content-length')) || a.size || 0;
    const out = fs.createWriteStream(tmp);
    const reader = res.body.getReader();
    let got = 0, last = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        got += value.length;
        if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
        const now = Date.now();
        if (now - last > 200) { last = now; send({ state: 'downloading', percent: total ? Math.round(got / total * 100) : 0, transferred: got, total }); }
      }
    } finally { await new Promise((r) => out.end(r)); }
    if (total && got < total) { fs.rmSync(tmp, { force: true }); throw new Error('La descarga se cortó. Inténtalo otra vez.'); }
    fs.renameSync(tmp, dst);
    downloadedPortable = dst;
    send({ state: 'ready', percent: 100, file: dst });
  }

  ipcMain.handle('update:check', async () => check(true));
  ipcMain.handle('update:state', async () => state);
  ipcMain.handle('update:download', async () => {
    try {
      if (!release) await check(true);
      if (state.mode === 'installer' && updater) { send({ state: 'downloading', percent: 0 }); await updater.downloadUpdate(); return true; }
      if (state.mode === 'portable') { send({ state: 'downloading', percent: 0 }); await downloadPortable(); return true; }
      shell.openExternal(release?.url || RELEASES);   // desde el código: la página de la versión
      return false;
    } catch (e) { send({ state: 'error', error: friendly(e) }); return false; }
  });
  ipcMain.handle('update:install', async () => {
    if (state.state !== 'ready') return false;
    send({ state: 'installing' });
    // la interfaz ya ha preguntado por los cambios sin guardar antes de llamar aquí
    setTimeout(() => {
      if (state.mode === 'installer' && updater) {
        updater.quitAndInstall(true, true);   // en silencio y vuelve a abrir la app
      } else if (state.mode === 'portable' && downloadedPortable) {
        spawn(downloadedPortable, [], { detached: true, stdio: 'ignore', cwd: path.dirname(downloadedPortable) }).unref();
        app.exit(0);
      }
    }, 300);
    return true;
  });
  ipcMain.handle('update:open', async () => { shell.openExternal(release?.url || RELEASES); return true; });

  // primera comprobación al poco de abrir, y luego cada 4 horas
  setTimeout(() => check(false), 8000);
  setInterval(() => check(false), CHECK_EVERY).unref?.();
  return { check };
}

function friendly(e) {
  const m = String(e?.message || e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|fetch failed|net::/i.test(m)) return 'Sin conexión con GitHub. Revisa internet e inténtalo más tarde.';
  if (/sha512|checksum/i.test(m)) return 'El archivo descargado está dañado. Inténtalo otra vez.';
  if (/EPERM|EACCES/i.test(m)) return 'No hay permiso para escribir en la carpeta de la app.';
  return m.slice(0, 200);
}

module.exports = { setup, newer };
