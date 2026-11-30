// Aviso de versión nueva y botón ⬇ (azul) arriba a la derecha.
// En la app de escritorio el trabajo lo hace updater.js (proceso principal); en Android y en la web
// se consulta GitHub desde aquí y se ofrece descargar la versión nueva.
import { el } from './ui.js';

const OWNER = 'jirohn', REPO = 'Easy-Game-Developer';
const RELEASES = `https://github.com/${OWNER}/${REPO}/releases`;
const SEEN_KEY = 'egd-update-seen';
const MB = (b) => (b / 1048576).toFixed(1) + ' MB';

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// notas de la versión (markdown sencillo: títulos, listas, negrita y código)
function notesHtml(md) {
  return esc(md || '').split('\n').map((l) => {
    let t = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    if (/^###?\s/.test(l)) return `<h4>${t.replace(/^###?\s/, '')}</h4>`;
    if (/^\s*[-*]\s/.test(l)) return `<li>${t.replace(/^\s*[-*]\s/, '')}</li>`;
    return t.trim() ? `<p>${t}</p>` : '';
  }).join('').replace(/(<li>[\s\S]*?<\/li>)(?!<li>)/g, '$1').replace(/(?:<li>[\s\S]*?<\/li>)+/g, (m) => `<ul>${m}</ul>`);
}

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

export class UpdateUI {
  constructor(app) {
    this.app = app;
    this.st = { state: 'idle' };
    this.btn = document.getElementById('btn-update');
    this.dlg = null;
    this.E = window.egd?.update || null;
    this.btn?.addEventListener('click', () => this.open());
    if (this.E) {
      this.E.onStatus((s) => this.onStatus(s));
      this.E.state().then((s) => s && this.onStatus(s)).catch(() => {});
    } else {
      // Android / web: GitHub directamente
      setTimeout(() => this.checkWeb(false), 8000);
    }
  }

  get current() { return this.st.current || (document.getElementById('app-version')?.textContent || '').replace(/^v/, ''); }

  onStatus(s) {
    const prev = this.st.state;
    this.st = { ...this.st, ...s };
    const has = ['available', 'downloading', 'ready', 'installing'].includes(this.st.state) || (this.st.state === 'error' && this.st.latest && newer(this.st.latest, this.current));
    if (this.btn) {
      this.btn.classList.toggle('hidden', !has);
      this.btn.classList.toggle('busy', this.st.state === 'downloading');
      this.btn.classList.toggle('ready', this.st.state === 'ready');
      this.btn.title = this.st.state === 'ready' ? `Versión ${this.st.latest} lista: pulsa para instalarla`
        : this.st.state === 'downloading' ? `Descargando la versión ${this.st.latest}… ${this.st.percent || 0}%`
          : `Hay una versión nueva (${this.st.latest}): pulsa para actualizar`;
    }
    // primera vez que se ve esta versión: aviso con la opción de actualizar
    if (s.state === 'available' && prev !== 'available' && localStorage.getItem(SEEN_KEY) !== this.st.latest) {
      localStorage.setItem(SEEN_KEY, this.st.latest);
      this.notify();
    }
    if (s.state === 'latest' && this._manual) { this._manual = false; this.app.toast(`Tienes la última versión (${this.current})`); }
    if (s.state === 'error' && this._manual) { this._manual = false; this.app.toast('No se pudo buscar actualizaciones: ' + (s.error || '')); }
    if (s.state === 'ready' && prev === 'downloading' && !this.dlg) this.app.toast('Actualización descargada: pulsa ⬇ para instalarla', 6);
    this.paint();
  }

  // Buscar actualizaciones a mano (paleta de comandos)
  async check() {
    this._manual = true;
    if (this.E) return this.E.check();
    return this.checkWeb(true);
  }

  async checkWeb(manual) {
    try {
      const r = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error('GitHub respondió ' + r.status);
      const j = await r.json();
      const v = String(j.tag_name || '').replace(/^v/, '');
      const apk = (j.assets || []).find((a) => /\.apk$/i.test(a.name));
      const isAndroid = /Android/i.test(navigator.userAgent);
      this._web = { url: (isAndroid && apk?.browser_download_url) || j.html_url || RELEASES, apk: !!(isAndroid && apk) };
      this.st.mode = isAndroid ? 'android' : 'web';
      if (v && newer(v, this.current)) this.onStatus({ state: 'available', latest: v, notes: j.body || '', url: j.html_url });
      else this.onStatus({ state: 'latest', latest: v || this.current });
    } catch (e) {
      if (manual) this.onStatus({ state: 'error', error: e.message });
    }
  }

  // tarjeta abajo a la derecha: «Hay una versión nueva» con Actualizar / Más tarde
  notify() {
    document.querySelector('.upd-toast')?.remove();
    const card = el('div', { class: 'upd-toast' },
      el('div', { class: 'upd-ic' }, '⬇'),
      el('div', { class: 'upd-tx' }, el('b', {}, `Versión ${this.st.latest} disponible`), el('span', {}, `Tienes la ${this.current}.`)),
      el('button', { class: 'btn small primary', onclick: () => { card.remove(); this.open(); } }, 'Actualizar'),
      el('button', { class: 'btn small', onclick: () => card.remove() }, 'Más tarde'));
    document.body.append(card);
    setTimeout(() => card.remove(), 30000);
  }

  // ventana de actualización
  open() {
    if (this.dlg) return;
    const body = el('div', { class: 'upd-body' });
    const wrap = el('div', { class: 'modal-wrap' }, el('div', { class: 'modal upd-modal' }, el('h2', {}, '⬇ Actualizar Easy Game Developer'), body));
    const close = () => { wrap.remove(); this.dlg = null; document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape' && this.st.state !== 'installing') { e.stopPropagation(); close(); } };
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap && this.st.state !== 'installing') close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(wrap);
    this.dlg = { wrap, body, close };
    this.paint();
  }

  paint() {
    if (!this.dlg) return;
    const { body, close } = this.dlg, s = this.st;
    body.innerHTML = '';
    const mode = s.mode || (this.E ? 'installer' : 'web');
    body.append(el('div', { class: 'upd-vers' },
      el('span', {}, 'Tienes la ', el('b', {}, 'v' + this.current)),
      s.latest && newer(s.latest, this.current) ? el('span', { class: 'upd-new' }, '→ nueva ', el('b', {}, 'v' + s.latest)) : null));
    if (s.notes) { const n = el('div', { class: 'upd-notes' }); n.innerHTML = notesHtml(s.notes); body.append(n); }
    const bar = (pct) => el('div', { class: 'upd-bar' }, el('div', { style: { width: (pct || 0) + '%' } }));
    const row = (...b) => el('div', { class: 'btn-row', style: { justifyContent: 'flex-end', marginTop: '14px' } }, ...b);
    const btn = (t, fn, cls = '') => el('button', { class: 'btn ' + cls, onclick: fn }, t);

    if (s.state === 'downloading') {
      body.append(el('p', { class: 'hint' }, `Descargando… ${s.percent || 0}%` + (s.total ? ` (${MB(s.transferred || 0)} de ${MB(s.total)})` : '') + ' · puedes seguir trabajando mientras tanto.'), bar(s.percent));
      body.append(row(btn('Seguir trabajando', close)));
    } else if (s.state === 'ready') {
      body.append(el('p', {}, '✓ La versión nueva está descargada. Al instalarla, la app se cerrará y se volverá a abrir sola ya actualizada.'));
      body.append(row(btn('Más tarde', close), btn('🔄 Reiniciar y actualizar', () => this.install(), 'primary')));
      if (mode === 'installer') body.append(el('p', { class: 'hint' }, 'Si eliges «Más tarde», se instalará sola la próxima vez que cierres la app.'));
    } else if (s.state === 'installing') {
      body.append(el('p', {}, 'Instalando la actualización… la app se volverá a abrir en unos segundos.'), bar(100));
    } else if (s.state === 'checking') {
      body.append(el('p', { class: 'hint' }, 'Buscando actualizaciones…'));
    } else if (s.state === 'available' || (s.state === 'error' && s.latest && newer(s.latest, this.current))) {
      if (s.state === 'error') body.append(el('p', { class: 'ai-status err' }, '✗ ' + s.error));
      const how = {
        installer: 'Se descargará y se instalará automáticamente. Tus proyectos y ajustes no se tocan.',
        portable: 'Se descargará el .exe nuevo en la misma carpeta que este y se abrirá en su lugar. Tus proyectos y ajustes no se tocan.',
        source: 'Estás usando la app desde el código (INICIAR.bat): se abrirá la página de la versión para descargarla.',
        android: 'Se descargará el .apk nuevo: ábrelo para instalarlo encima (tus proyectos se mantienen).',
        web: 'Se abrirá la página de la versión nueva.',
      }[mode] || '';
      body.append(el('p', {}, '¿Quieres actualizar ahora? ' + how));
      const go = mode === 'installer' || mode === 'portable' ? '⬇ Descargar y actualizar' : mode === 'android' ? '⬇ Descargar el APK' : '🌐 Abrir la página';
      body.append(row(btn('Ahora no', close), btn(go, () => this.download(), 'primary')));
    } else if (s.state === 'error') {
      body.append(el('p', { class: 'ai-status err' }, '✗ ' + (s.error || 'Error')), row(btn('Cerrar', close), btn('Reintentar', () => this.check())));
    } else {
      body.append(el('p', {}, `✓ Tienes la última versión (${this.current}).`), row(btn('Cerrar', close), btn('Buscar otra vez', () => this.check())));
    }
  }

  async download() {
    if (this.E) { await this.E.download(); return; }
    window.open(this._web?.url || RELEASES, '_blank');
  }

  async install() {
    // antes de cerrar, los cambios sin guardar (Guardar / No guardar / Cancelar)
    if (!(await this.app.confirmLeave('actualizar y reiniciar'))) return;
    this.app.autosave?.();
    await this.E.prepare();
    await this.E.install();
  }
}
