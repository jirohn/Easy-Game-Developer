// Ventana de GitHub: conectar la cuenta, subir el juego y descargar el .exe / .apk compilados en la nube
import { el, button, row, text, check, hint } from './ui.js';
import { withLoading, withBadge } from './Loading.js';

const KEY = 'egd-github';
const DEF = { token: '', repo: '', isPrivate: true, includeSource: true, platforms: ['windows', 'android'] };
const load = () => { try { return { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEF }; } };
export const GH_PLATFORMS = {
  windows: ['🪟 Windows', '.exe portable, sin instalación'],
  linux: ['🐧 Linux', '.AppImage'],
  android: ['🤖 Android', '.apk para el móvil'],
  web: ['🌐 Web', '.zip para itch.io o tu web'],
};
const pname = (p) => GH_PLATFORMS[p][0].replace(/^\S+ /, '');
const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* nada */ } };
const slug = (n) => String(n || 'mi-juego').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mi-juego';
const fmt = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');
const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,workflow&description=Easy%20Game%20Developer';

// getPayload(): Promise<{ json, name, assets }>
export function openGitHubDialog(app, getPayload) {
  const gh = window.egd?.github;
  const open = (url) => (window.egd?.openExternal ? window.egd.openExternal(url) : window.open(url, '_blank'));
  const s = load();
  if (!s.repo) s.repo = slug(app.project.name);

  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal gh-modal' });
  wrap.append(box);
  document.body.append(wrap);
  let timer = null, offProgress = null;
  const close = () => { clearInterval(timer); offProgress?.(); wrap.remove(); };
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });

  box.append(el('h2', {}, '🐙 GitHub: subir y compilar'));
  if (!gh) {
    box.append(
      el('p', { class: 'hint' }, 'La conexión con GitHub funciona en la app de escritorio. Abre EASYGAMEDEV con INICIAR.bat (o "npm start") y vuelve a esta opción.'),
      el('div', { class: 'btn-row', style: { justifyContent: 'flex-end' } }, button('Cerrar', close)));
    return;
  }

  const who = el('span', { class: 'hint', style: { margin: 0 } }, '');
  const tokenIn = el('input', { type: 'password', value: s.token, placeholder: 'ghp_...' });
  tokenIn.addEventListener('change', () => { s.token = tokenIn.value.trim(); save(s); checkUser(); });
  const status = el('div', { class: 'ai-status' });
  const build = el('div', { class: 'gh-build' });

  const checkUser = async () => {
    if (!s.token) { who.textContent = ''; return; }
    who.textContent = 'Comprobando…';
    try { const u = await withBadge('Conectando con GitHub…', () => gh.user(s.token), { key: 'github-user' }); s.login = u.login; save(s); who.textContent = '✓ Conectado como @' + u.login; who.style.color = 'var(--ok)'; refresh(); }
    catch (e) { who.textContent = '✗ ' + e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); who.style.color = '#ff7080'; }
  };

  const renderBuild = (st) => {
    build.innerHTML = '';
    if (!st) return;
    const r = st.run;
    if (r) {
      const label = r.status !== 'completed'
        ? (r.status === 'queued' ? '⏳ En cola…' : '🔨 Compilando Windows y Android… (unos 10 minutos)')
        : r.conclusion === 'success' ? '✅ Compilación terminada' : `❌ La compilación falló (${r.conclusion})`;
      build.append(row(`Versión ${r.number}`, el('span', {}, label), button('Ver en GitHub', () => open(r.url), 'small')));
    } else build.append(hint('Todavía no hay compilaciones en este repositorio.'));
    if (st.release?.assets?.length) {
      build.append(el('div', { class: 'section-title', style: { marginTop: '10px' } }, '⬇ Descargas · ' + st.release.name));
      for (const a of st.release.assets) {
        const icon = a.name.endsWith('.apk') ? '🤖 Android' : a.name.endsWith('.exe') ? '🪟 Windows' : /\.appimage$/i.test(a.name) ? '🐧 Linux' : a.name.endsWith('.zip') ? '🌐 Web' : '📦';
        build.append(row(icon, el('span', { class: 'hint', style: { margin: 0 } }, `${a.name} · ${fmt(a.size)}`), button('Descargar', () => open(a.url), 'small primary')));
      }
      build.append(hint('Android: abre el .apk en el móvil y permite "instalar apps de origen desconocido". Windows: el .exe funciona sin instalar (si SmartScreen avisa: "Más información → Ejecutar de todas formas"). Linux: da permiso de ejecución al .AppImage. Web: sube el .zip a itch.io como juego HTML.'));
    }
  };

  const refresh = async () => {
    if (!s.token || !s.login || !s.repo) return;
    try { renderBuild(await withBadge('Consultando GitHub…', () => gh.status({ token: s.token, owner: s.login, repo: s.repo }), { key: 'github-status' })); } catch { /* repo aún no existe */ }
  };

  const pushBtn = button('⬆ Subir y compilar', async () => {
    if (!s.token) { status.className = 'ai-status err'; status.textContent = 'Pega primero tu token de GitHub.'; return; }
    if (!s.platforms.length) { status.className = 'ai-status err'; status.textContent = 'Elige al menos una plataforma.'; return; }
    s.repo = slug(s.repo);
    save(s);
    pushBtn.disabled = true;
    status.className = 'ai-status busy';
    status.textContent = 'Preparando el juego…';
    try {
      let res = null;
      await withLoading('Subiendo a GitHub', async (L) => {
        await L.step('Preparando el juego…', 0.1);
        const payload = await getPayload();
        const platforms = Object.keys(GH_PLATFORMS).filter((p) => s.platforms.includes(p));
        const offLoadingProgress = gh.onProgress((msg) => L.step(msg));
        try {
          await L.step('Subiendo los archivos a GitHub…', 0.3);
          res = await gh.push({ token: s.token, repo: s.repo, isPrivate: s.isPrivate, includeSource: s.includeSource, platforms, ...payload });
        } finally { offLoadingProgress(); }
        await L.step('Listo', 1);
      });
      s.login = res.owner;
      s.lastPlatforms = platforms;
      save(s);
      status.className = 'ai-status ok';
      status.textContent = `✓ Subido a ${res.owner}/${res.repo}. GitHub está compilando: ${platforms.map(pname).join(', ')}.`;
      repoLink.textContent = res.url;
      setTimeout(refresh, 5000);
    } catch (e) {
      status.className = 'ai-status err';
      status.textContent = '✗ ' + e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    } finally { pushBtn.disabled = false; }
  }, 'primary');
  offProgress = gh.onProgress((msg) => { status.className = 'ai-status busy'; status.textContent = msg; });

  const repoLink = el('a', { href: '#', class: 'hint', onclick: (e) => { e.preventDefault(); if (s.login) open(`https://github.com/${s.login}/${s.repo}`); } }, s.login ? `https://github.com/${s.login}/${s.repo}` : '');

  box.append(
    el('p', { class: 'hint' }, 'El juego se sube a un repositorio de tu cuenta y GitHub Actions lo compila gratis en la nube para las plataformas que elijas. Cada subida crea una versión nueva (release) con sus descargas.'),
    row('Token', tokenIn, button('Crear token', () => open(TOKEN_URL), 'small')),
    row('', who),
    hint('Crea un token "classic" con los permisos repo y workflow (el botón lo deja marcado) y pégalo aquí. Se guarda solo en este ordenador.'),
    row('Repositorio', text(s.repo, (v) => { s.repo = slug(v); save(s); refresh(); })),
    row('', check(s.isPrivate, (v) => { s.isPrivate = v; save(s); }, 'Privado (solo lo ves tú)')),
    row('', check(s.includeSource, (v) => { s.includeSource = v; save(s); }, 'Guardar también el proyecto editable (copia de seguridad)')),
    el('div', { class: 'section-title', style: { marginTop: '10px' } }, 'Compilar para'),
    el('div', { class: 'gh-platforms' }, ...Object.entries(GH_PLATFORMS).map(([k, [label, desc]]) => {
      const c = check(s.platforms.includes(k), (v) => { s.platforms = v ? [...new Set([...s.platforms, k])] : s.platforms.filter((x) => x !== k); save(s); }, label);
      c.append(el('span', { class: 'hint', style: { margin: '0 0 0 4px' } }, desc));
      return c;
    })),
    hint('Menos plataformas = compilación más rápida. Android es la que más tarda (unos 8-10 minutos).'),
    row('', repoLink),
    status,
    build,
    el('div', { class: 'btn-row', style: { justifyContent: 'space-between', marginTop: '12px' } },
      button('↻ Actualizar estado', refresh, 'small'),
      el('div', { class: 'btn-row', style: { marginTop: 0 } }, button('Cerrar', close), pushBtn)));

  if (s.token) checkUser();
  timer = setInterval(refresh, 15000);
}
