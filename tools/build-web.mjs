// Versión web del editor (para Android y navegador): un solo app.js con three.js dentro,
// la misma interfaz y los recursos. Sale en la carpeta www/.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = path.join(root, 'www');
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src', 'app.js')],
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  alias: { 'three/addons': 'three/examples/jsm' },
  outfile: path.join(out, 'app.js'),
  logLevel: 'info',
});

// index.html sin el importmap (three.js ya va dentro de app.js)
let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
html = html.replace(/<script type="module" src="app\.js[^"]*"><\/script>/, '<script>window.EGD_THREE_LIBS = "libs/";</script><script type="module" src="app.js"></script>');
// la versión que se ve arriba a la izquierda (en la app de escritorio la pone main.js)
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
html = html.replace(/(id="app-version">)v[^<]*</, `$1v${version}<`);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(root, 'src', 'styles.css'), path.join(out, 'styles.css'));
fs.cpSync(path.join(root, 'src', 'assets'), path.join(out, 'assets'), { recursive: true, force: true });
// decodificadores de modelos comprimidos (Draco y KTX2/Basis): se cargan aparte, no van dentro de app.js
const libs = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs');
for (const d of ['draco', 'basis']) {
  const dest = path.join(out, 'libs', d);
  if (!fs.existsSync(dest)) fs.cpSync(path.join(libs, d), dest, { recursive: true });
}
console.log('Versión web lista en', out);
