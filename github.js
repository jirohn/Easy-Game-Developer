// Conexión con GitHub: crea el repositorio, sube el juego en un commit y consulta la compilación
const API = 'https://api.github.com';

async function gh(token, method, url, body) {
  const r = await fetch(API + url, {
    method,
    headers: {
      authorization: 'Bearer ' + token,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'EasyGameDeveloper',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let j = {};
  try { j = text ? JSON.parse(text) : {}; } catch { j = { message: text }; }
  if (!r.ok) {
    const e = new Error(friendly(r.status, j.message || String(r.status)));
    e.status = r.status;
    throw e;
  }
  return j;
}

function friendly(status, msg) {
  if (status === 401) return 'El token de GitHub no es válido o ha caducado.';
  if (/workflow/i.test(msg)) return 'El token necesita el permiso "workflow" para subir la compilación automática. Crea uno nuevo con los permisos repo + workflow.';
  if (status === 403) return 'El token no tiene permisos suficientes (necesita repo + workflow): ' + msg;
  if (status === 422 && /name already exists/i.test(msg)) return 'Ya existe un repositorio con ese nombre en tu cuenta.';
  return `GitHub respondió ${status}: ${msg}`;
}

async function user(token) {
  const u = await gh(token, 'GET', '/user');
  return { login: u.login, name: u.name, avatar: u.avatar_url };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// Sube todos los archivos como un único commit (reemplaza el contenido del repositorio)
async function push({ token, repo, isPrivate = true, files, message, onProgress = () => {} }) {
  const me = await user(token);
  const owner = me.login;
  let info;
  try {
    info = await gh(token, 'GET', `/repos/${owner}/${repo}`);
  } catch (e) {
    if (e.status !== 404) throw e;
    onProgress(`Creando el repositorio ${owner}/${repo}…`);
    info = await gh(token, 'POST', '/user/repos', { name: repo, private: !!isPrivate, auto_init: true, description: 'Juego creado con Easy Game Developer' });
    await sleep(2000);
  }
  const branch = info.default_branch || 'main';
  let parent = null;
  try {
    const ref = await gh(token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    parent = ref.object.sha;
  } catch (e) { if (e.status !== 409 && e.status !== 404) throw e; }

  let done = 0;
  const blobs = await pool(files, 6, async (f) => {
    const content = Buffer.isBuffer(f.data) ? f.data.toString('base64') : Buffer.from(String(f.data), 'utf8').toString('base64');
    const b = await gh(token, 'POST', `/repos/${owner}/${repo}/git/blobs`, { content, encoding: 'base64' });
    onProgress(`Subiendo archivos ${++done}/${files.length}…`);
    return { path: f.path, mode: '100644', type: 'blob', sha: b.sha };
  });
  onProgress('Creando la versión…');
  const tree = await gh(token, 'POST', `/repos/${owner}/${repo}/git/trees`, { tree: blobs });
  const commit = await gh(token, 'POST', `/repos/${owner}/${repo}/git/commits`, { message, tree: tree.sha, parents: parent ? [parent] : [] });
  if (parent) await gh(token, 'PATCH', `/repos/${owner}/${repo}/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
  else await gh(token, 'POST', `/repos/${owner}/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
  onProgress('Subido. GitHub empieza a compilar…');
  return { owner, repo, branch, url: info.html_url || `https://github.com/${owner}/${repo}`, commit: commit.sha };
}

// Estado de la última compilación y descargas de la última versión publicada
async function status({ token, owner, repo }) {
  const out = { run: null, release: null };
  try {
    const runs = await gh(token, 'GET', `/repos/${owner}/${repo}/actions/runs?per_page=1`);
    const r = runs.workflow_runs?.[0];
    if (r) out.run = { status: r.status, conclusion: r.conclusion, url: r.html_url, number: r.run_number, sha: r.head_sha, created: r.created_at };
  } catch { /* sin acciones todavía */ }
  try {
    const rel = await gh(token, 'GET', `/repos/${owner}/${repo}/releases/latest`);
    out.release = { name: rel.name, url: rel.html_url, assets: (rel.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size })) };
  } catch { /* sin versiones todavía */ }
  return out;
}

module.exports = { user, push, status };
