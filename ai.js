// IA desde el proceso principal de Electron (sin límites de CORS del navegador).
// El protocolo de cada proveedor está en src/engine/AIProtocol.js (el mismo que usa la versión web).
const path = require('path');
const fs = require('fs');

// AIProtocol.js es un módulo ES (lo usa también el navegador). Node lo trataría como CommonJS por la
// extensión .js, así que se carga desde su texto como módulo ES (funciona igual dentro del .exe).
let protoP = null;
const proto = () => (protoP ||= import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, 'src', 'engine', 'AIProtocol.js')).toString('base64')));

// Catálogo de modelos (el mismo que usa OpenCode: models.dev), guardado 24 h en la carpeta de la app
let catalogMem = null;
async function catalog({ force = false, cacheDir = null } = {}) {
  const P = await proto();
  const file = cacheDir ? path.join(cacheDir, 'catalogo-modelos.json') : null;
  const fresh = (c) => c && Date.now() - c.t < 24 * 3600e3;
  if (!force && fresh(catalogMem)) return catalogMem;
  if (!force && file) {
    try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (fresh(c)) return (catalogMem = c); } catch { /* sin caché */ }
  }
  try {
    const res = await fetch(P.CATALOG_URL, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('El catálogo respondió ' + res.status);
    const c = { t: Date.now(), data: P.trimCatalog(await res.json()) };
    catalogMem = c;
    if (file) { try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(c)); } catch { /* sin caché */ } }
    return c;
  } catch (e) {
    // sin internet: el último catálogo guardado, aunque sea viejo
    if (catalogMem) return catalogMem;
    if (file) { try { return (catalogMem = JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { /* nada */ } }
    throw e;
  }
}
const catData = async (opts) => { try { return (await catalog(opts)).data; } catch { return {}; } };

// Peticiones en curso (para poder cancelarlas desde la interfaz)
const running = new Map();

async function chat(s, system, user, maxTokens = 8000, opts = {}) {
  const P = await proto();
  const ctl = new AbortController();
  if (opts.id) running.set(opts.id, ctl);
  try {
    const cat = s.provider === 'catalog' ? await catData(opts) : null;
    return await P.chatWith(fetch, s, cat, { system, user, maxTokens, signal: ctl.signal, onText: opts.onText });
  } finally { if (opts.id) running.delete(opts.id); }
}
function cancel(id) { const c = running.get(id); if (c) { c.abort(); running.delete(id); return true; } return false; }

async function models(s, opts = {}) {
  const P = await proto();
  const cat = await catData(opts);
  const list = await P.modelsWith(fetch, s, cat);
  return list;
}

module.exports = { chat, models, catalog, cancel };
