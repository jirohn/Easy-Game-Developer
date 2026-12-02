// Genera los archivos del juego exportado (PC con Electron + Android con Capacitor + compilación en GitHub Actions)
const fs = require('fs');
const path = require('path');

const safeName = (s) => String(s || 'juego').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-') || 'juego';
const EGD_VERSION = (() => { try { return require('./package.json').version; } catch { return ''; } })();
const slugOf = (name) => safeName(name).toLowerCase().replace(/[^a-z0-9]/g, '') || 'juego';

// Archivos de three.js que necesita el motor (los copia scripts/copy-three.js tras "npm install")
const THREE_FILES_BASE = {
  'build/three.module.js': 'build/three.module.js',
  'examples/jsm/loaders/FBXLoader.js': 'addons/loaders/FBXLoader.js',
  'examples/jsm/loaders/GLTFLoader.js': 'addons/loaders/GLTFLoader.js',
  'examples/jsm/libs/fflate.module.js': 'addons/libs/fflate.module.js',
  'examples/jsm/curves/NURBSCurve.js': 'addons/curves/NURBSCurve.js',
  'examples/jsm/curves/NURBSUtils.js': 'addons/curves/NURBSUtils.js',
  'examples/jsm/utils/BufferGeometryUtils.js': 'addons/utils/BufferGeometryUtils.js',
  'examples/jsm/utils/SkeletonUtils.js': 'addons/utils/SkeletonUtils.js',
  'examples/jsm/objects/Reflector.js': 'addons/objects/Reflector.js',
  'examples/jsm/postprocessing/EffectComposer.js': 'addons/postprocessing/EffectComposer.js',
  'examples/jsm/postprocessing/RenderPass.js': 'addons/postprocessing/RenderPass.js',
  'examples/jsm/postprocessing/ShaderPass.js': 'addons/postprocessing/ShaderPass.js',
  'examples/jsm/postprocessing/MaskPass.js': 'addons/postprocessing/MaskPass.js',
  'examples/jsm/postprocessing/Pass.js': 'addons/postprocessing/Pass.js',
  'examples/jsm/postprocessing/UnrealBloomPass.js': 'addons/postprocessing/UnrealBloomPass.js',
  'examples/jsm/postprocessing/SMAAPass.js': 'addons/postprocessing/SMAAPass.js',
  'examples/jsm/postprocessing/OutputPass.js': 'addons/postprocessing/OutputPass.js',
  'examples/jsm/postprocessing/GTAOPass.js': 'addons/postprocessing/GTAOPass.js',
  'examples/jsm/shaders/CopyShader.js': 'addons/shaders/CopyShader.js',
  'examples/jsm/shaders/LuminosityHighPassShader.js': 'addons/shaders/LuminosityHighPassShader.js',
  'examples/jsm/shaders/SMAAShader.js': 'addons/shaders/SMAAShader.js',
  'examples/jsm/shaders/OutputShader.js': 'addons/shaders/OutputShader.js',
  'examples/jsm/shaders/GTAOShader.js': 'addons/shaders/GTAOShader.js',
  'examples/jsm/shaders/PoissonDenoiseShader.js': 'addons/shaders/PoissonDenoiseShader.js',
  'examples/jsm/shaders/FXAAShader.js': 'addons/shaders/FXAAShader.js',
  'examples/jsm/math/SimplexNoise.js': 'addons/math/SimplexNoise.js',
  // decodificadores de modelos comprimidos (se cargan aparte, no por import)
  'examples/jsm/libs/draco/gltf/draco_decoder.js': 'addons/libs/draco/gltf/draco_decoder.js',
  'examples/jsm/libs/draco/gltf/draco_decoder.wasm': 'addons/libs/draco/gltf/draco_decoder.wasm',
  'examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js': 'addons/libs/draco/gltf/draco_wasm_wrapper.js',
  'examples/jsm/libs/basis/basis_transcoder.js': 'addons/libs/basis/basis_transcoder.js',
  'examples/jsm/libs/basis/basis_transcoder.wasm': 'addons/libs/basis/basis_transcoder.wasm',
};

// Además de la lista fija, se copian todos los «three/addons/...» que usa el motor y lo que esos archivos importan
// (antes faltaban OBJLoader, TGALoader, DecalGeometry... y el juego exportado no arrancaba).
function threeFileMap(threeDir, engineDir, fs, path) {
  const map = Object.assign({}, THREE_FILES_BASE);
  const queue = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.js$/.test(f.name)) {
        const src = fs.readFileSync(p, 'utf8');
        const re = /three\/addons\/([A-Za-z0-9_\/.-]+\.js)/g;
        let m;
        while ((m = re.exec(src))) queue.push(m[1]);
      }
    }
  };
  try { walk(engineDir); } catch (e) { /* sin motor */ }
  const jsm = path.join(threeDir, 'examples', 'jsm');
  const seen = new Set();
  while (queue.length) {
    const rel = path.posix.normalize(queue.shift());
    if (seen.has(rel) || rel.startsWith('..')) continue;
    seen.add(rel);
    const abs = path.join(jsm, rel);
    if (!fs.existsSync(abs)) continue;
    map['examples/jsm/' + rel] = 'addons/' + rel;
    const src = fs.readFileSync(abs, 'utf8');
    const re = /(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g;
    let m;
    while ((m = re.exec(src))) queue.push(path.posix.join(path.posix.dirname(rel), m[1]));
  }
  return map;
}

function readDir(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) readDir(p, base, out);
    else out.push({ rel: path.relative(base, p).split(path.sep).join('/'), abs: p });
  }
  return out;
}

// Plataformas que se pueden compilar en GitHub Actions
const PLATFORMS = {
  windows: 'Windows (.exe)',
  linux: 'Linux (.AppImage)',
  android: 'Android (.apk)',
  web: 'Web (.zip para itch.io o tu web)',
};

const SETUP = `      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
`;

const JOBS = {
  windows: `  windows:
    name: Windows (.exe)
    runs-on: windows-latest
    steps:
${SETUP}      - run: npm install
      - run: npx electron-builder --win portable --publish never
        env:
          CSC_IDENTITY_AUTO_DISCOVERY: false
      - uses: actions/upload-artifact@v5
        with:
          name: juego-windows
          path: dist/*.exe
`,
  linux: `  linux:
    name: Linux (.AppImage)
    runs-on: ubuntu-latest
    steps:
${SETUP}      - run: npm install
      - run: npx electron-builder --linux AppImage --publish never
      - uses: actions/upload-artifact@v5
        with:
          name: juego-linux
          path: dist/*.AppImage
`,
  android: `  android:
    name: Android (.apk)
    runs-on: ubuntu-latest
    steps:
${SETUP}      - uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: 17
      # el SDK de Android ya viene instalado en los servidores de GitHub (ANDROID_HOME)
      - run: npm install
      - run: npx cap add android
      - name: Icono y pantalla de arranque
        run: if [ -f assets/icon-only.png ]; then npx @capacitor/assets generate --android || echo "Sin iconos personalizados"; fi
      - run: npx cap sync android
      - name: Pantalla horizontal y pantalla completa
        run: sed -i 's/<activity/<activity android:screenOrientation="sensorLandscape"/' android/app/src/main/AndroidManifest.xml
      - name: Compilar APK
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug --no-daemon
      - run: cp android/app/build/outputs/apk/debug/app-debug.apk "juego-android.apk"
      - uses: actions/upload-artifact@v5
        with:
          name: juego-android
          path: juego-android.apk
`,
  web: `  web:
    name: Web (.zip)
    runs-on: ubuntu-latest
    steps:
${SETUP}      - run: npm install --no-audit --no-fund
      - name: Empaquetar
        run: cd game && zip -r ../juego-web.zip . -x "project.json"
      - uses: actions/upload-artifact@v5
        with:
          name: juego-web
          path: juego-web.zip
`,
};

function buildWorkflow(platforms) {
  const list = (platforms || []).filter((p) => JOBS[p]);
  if (!list.length) list.push('windows', 'android');
  const names = list.map((p) => PLATFORMS[p].split(' (')[0]).join(', ');
  return `name: Compilar juego (${names})

on:
  push:
    branches: [main, master]
  workflow_dispatch:

permissions:
  contents: write

env:
  FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true

jobs:
${list.map((p) => JOBS[p]).join('\n')}
  release:
    name: Publicar descargas
    needs: [${list.join(', ')}]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@v6
        with:
          path: out
      - uses: softprops/action-gh-release@v2
        with:
          tag_name: build-\${{ github.run_number }}
          name: Versión \${{ github.run_number }}
          body: "Compilado automáticamente con Easy Game Developer para: ${names}."
          files: out/**/*
`;
}

const COPY_THREE = `// Copia los archivos de three.js que usa el juego a game/lib (se ejecuta solo tras "npm install")
const fs = require('fs');
const path = require('path');
const THREE_FILES_BASE = ${JSON.stringify(THREE_FILES_BASE, null, 2)};
${threeFileMap.toString()}
const src = path.join(__dirname, '..', 'node_modules', 'three');
const files = threeFileMap(src, path.join(__dirname, '..', 'game', 'engine'), fs, path);
const dst = path.join(__dirname, '..', 'game', 'lib', 'three');
for (const [from, to] of Object.entries(files)) {
  const target = path.join(dst, to);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(src, from), target);
}
console.log('three.js copiado en game/lib');
`;

// PNG de un solo color (fondo del icono adaptable de Android)
function solidPng(hex, size = 1024) {
  const zlib = require('zlib');
  const h = String(hex).replace('#', '').padEnd(6, '0');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const rowLen = size * 3 + 1, raw = Buffer.alloc(rowLen * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const o = y * rowLen + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Devuelve la lista de archivos del juego: [{ path, data }]
function gameFiles({ json, name, assets, engineDir, includeSource = false, branding = null, platforms = null }) {
  const slug = slugOf(name);
  let appCfg = {};
  try { appCfg = JSON.parse(json).app || {}; } catch { /* sin datos */ }
  const title = String(appCfg.title || name || 'Mi juego');
  let graphicsFs = true;
  try { const gfx = JSON.parse(json).graphics; if (gfx && gfx.fullscreen === false) graphicsFs = false; } catch { /* nada */ }
  const icon = branding?.icon ? Buffer.from(branding.icon, 'base64') : null;
  const splash = branding?.splash ? Buffer.from(branding.splash, 'base64') : null;
  const files = [];
  const add = (p, data) => files.push({ path: p, data });

  for (const f of readDir(engineDir)) add('game/engine/' + f.rel, fs.readFileSync(f.abs));
  add('game/project.js', 'export default ' + json + ';\n');
  add('game/project.json', json);
  add('game/assets.js', 'export default ' + JSON.stringify(assets || {}) + ';\n');
  // Logos de la presentación (en todos los juegos compilados con EGD)
  const ASSETS = path.join(__dirname, 'src', 'assets');
  for (const f of ['egd-logo.png', 'nir-logo.png']) { try { add('game/' + f, fs.readFileSync(path.join(ASSETS, f))); } catch { /* sin logo */ } }
  add('game/index.html', `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>${title.replace(/</g, '')}</title>${icon ? '\n<link rel="icon" href="icon.png">' : ''}
<meta name="theme-color" content="#07090d">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden;overscroll-behavior:none;-webkit-tap-highlight-color:transparent}#game{position:fixed;inset:0}
#egd-splash{position:fixed;inset:0;z-index:2147483000;background:radial-gradient(ellipse at 50% 42%,#18202c 0%,#07090d 70%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3.2vmin;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#cfd8e3;transition:opacity .6s ease;cursor:pointer;user-select:none}
#egd-splash .made{font-size:clamp(11px,2.1vmin,18px);letter-spacing:.32em;text-transform:uppercase;opacity:0;animation:egdIn .7s ease .15s forwards}
#egd-splash .egd{width:min(62vmin,420px);height:auto;opacity:0;transform:scale(.9);animation:egdIn .8s cubic-bezier(.2,.9,.3,1.2) .3s forwards;filter:drop-shadow(0 6px 22px rgba(0,0,0,.6))}
#egd-splash .ver{margin-top:-2.4vmin;font-size:clamp(10px,1.7vmin,14px);font-weight:700;letter-spacing:.08em;color:#e8c48a;opacity:0;animation:egdIn .7s ease .5s forwards}
#egd-splash .by{display:flex;align-items:center;gap:2vmin;font-size:clamp(10px,1.8vmin,15px);letter-spacing:.2em;text-transform:uppercase;color:#8d9aab;opacity:0;animation:egdIn .7s ease .9s forwards}
#egd-splash .nir{height:min(22vmin,130px);width:auto}
#egd-splash.out{opacity:0;pointer-events:none}
@keyframes egdIn{to{opacity:1;transform:none}}</style>
<script type="importmap">{"imports":{"three":"./lib/three/build/three.module.js","three/addons/":"./lib/three/addons/"}}</script>
</head><body><div id="game"></div>
<div id="egd-splash"><div class="made">Hecho con</div><img class="egd" src="egd-logo.png" alt="Easy Game Developer"><div class="ver">v${EGD_VERSION} Alpha</div><div class="by"><span>por</span><img class="nir" src="nir-logo.png" alt="Nerds in Room"></div></div>
<script type="module">
import { PlayMode } from './engine/PlayMode.js';
import project from './project.js';
import assets from './assets.js';
// Presentación de Easy Game Developer y Nerds in Room (≈2,8 s; un toque o una tecla la salta tras 1 s).
// Después empieza el juego (con su propia pantalla de carga, si tiene).
const sp = document.getElementById('egd-splash');
const t0 = performance.now();
let started = false;
const go = () => {
  if (started) return; started = true;
  sp.classList.add('out');
  setTimeout(() => sp.remove(), 700);
  new PlayMode(document.getElementById('game'), project, { standalone: true, assets }).start();
};
const skip = () => { if (performance.now() - t0 > 1000) go(); };
sp.addEventListener('pointerdown', skip);
addEventListener('keydown', skip, { once: false });
setTimeout(go, 2800);
</script></body></html>
`);

  add('main.js', `const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
app.whenReady().then(() => {
  const icon = path.join(__dirname, 'game', 'icon.png');
  const w = new BrowserWindow({ width: 1280, height: 800, fullscreen: ${JSON.stringify(graphicsFs)}, backgroundColor: ${JSON.stringify(appCfg.splash?.bg || '#000000')}, title: ${JSON.stringify(title)}, icon: require('fs').existsSync(icon) ? icon : undefined });
  Menu.setApplicationMenu(null);
  // F11: pantalla completa · Alt+Enter también
  w.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && (i.key === 'F11' || (i.alt && i.key === 'Enter'))) { e.preventDefault(); w.setFullScreen(!w.isFullScreen()); }
  });
  w.loadFile(path.join(__dirname, 'game', 'index.html'));
});
app.on('window-all-closed', () => app.quit());
`);

  add('package.json', JSON.stringify({
    name: safeName(name).toLowerCase(),
    version: '1.0.0',
    description: title,
    author: 'Easy Game Developer',
    main: 'main.js',
    scripts: {
      postinstall: 'node scripts/copy-three.js',
      start: 'electron .',
      'dist:win': 'electron-builder --win portable --publish never',
      'dist:linux': 'electron-builder --linux AppImage --publish never',
      'android:add': 'cap add android',
      'android:sync': 'cap sync android',
      'android:open': 'cap open android',
    },
    dependencies: { '@capacitor/core': '^6.1.0' },
    devDependencies: {
      three: '0.170.0',
      electron: '^33.0.0',
      'electron-builder': '^25.1.8',
      '@capacitor/cli': '^6.1.0',
      '@capacitor/android': '^6.1.0',
      '@capacitor/assets': '^3.0.5',
    },
    build: {
      appId: 'com.easygamedev.' + slug,
      productName: title,
      files: ['main.js', 'game/**/*'],
      directories: { output: 'dist', buildResources: 'build' },
      win: icon ? { target: 'portable', icon: 'build/icon.png' } : { target: 'portable' },
      linux: { target: 'AppImage', category: 'Game', ...(icon ? { icon: 'build/icon.png' } : {}) },
    },
  }, null, 2));

  add('capacitor.config.json', JSON.stringify({ appId: 'com.easygamedev.' + slug, appName: title, webDir: 'game', android: { backgroundColor: appCfg.splash?.bg || '#000000' } }, null, 2));
  if (icon) {
    add('build/icon.png', icon);          // Windows (.exe)
    add('game/icon.png', icon);           // ventana y favicon
    add('assets/icon-only.png', icon);    // Android (@capacitor/assets)
    add('assets/icon-foreground.png', icon);
    add('assets/icon-background.png', solidPng(appCfg.iconBg || '#0b1d2a'));
  }
  if (splash) { add('assets/splash.png', splash); add('assets/splash-dark.png', splash); }
  add('scripts/copy-three.js', COPY_THREE);
  add('.github/workflows/build.yml', buildWorkflow(platforms));
  add('.gitignore', 'node_modules/\ndist/\nandroid/\ngame/lib/\n');
  add('README.md', `# ${title}

Juego creado con **Easy Game Developer**.

## Descargar

Cada vez que se sube una versión, GitHub compila el juego automáticamente (pestaña **Actions**, unos 10 minutos) y publica las descargas en **Releases**:

- **Windows**: archivo \`.exe\` (portable, no necesita instalación).
- **Linux**: archivo \`.AppImage\` (dale permiso de ejecución y ábrelo).
- **Web**: \`juego-web.zip\` para subir a itch.io (tipo HTML) o a tu web.
- **Android**: \`juego-android.apk\` (en el móvil, permite "instalar apps de origen desconocido").

## Compilar en tu PC

\`\`\`bash
npm install
npm start            # jugar en PC
npm run dist:win     # crear el .exe en dist/
npm run dist:linux   # crear el .AppImage en dist/
npm run android:add  # Android (necesita Android Studio), solo la primera vez
npm run android:sync
npm run android:open
\`\`\`
`);
  add('LEEME.txt', [
    'Juego exportado con Easy Game Developer.',
    '',
    'PC: npm install  y  npm start   (npm run dist:win crea el .exe)',
    'Android: npm install, npm run android:add, npm run android:sync, npm run android:open (Android Studio).',
    'GitHub: sube esta carpeta a un repositorio y GitHub Actions compilará el .exe y el .apk solo (ver README.md).',
    '',
  ].join('\r\n'));

  if (includeSource) {
    add(`proyecto/${safeName(name)}.egd.json`, json);
    const meta = JSON.parse(json).assets || {};
    for (const [id, b64] of Object.entries(assets || {})) add(`proyecto/assets/${id}.${meta[id]?.ext || 'bin'}`, Buffer.from(b64, 'base64'));
  }
  return files;
}

// Archivos de three.js para una exportación local (sin tener que ejecutar npm install)
function threeLibFiles(threeDir, engineDir = path.join(__dirname, 'src', 'engine')) {
  return Object.entries(threeFileMap(threeDir, engineDir, fs, path)).map(([from, to]) => ({ path: 'game/lib/three/' + to, data: fs.readFileSync(path.join(threeDir, from)) }));
}

module.exports = { PLATFORMS, buildWorkflow, gameFiles, threeLibFiles, safeName, slugOf };
