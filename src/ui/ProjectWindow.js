// Ventana de proyectos (Abrir y Nuevo): como la del inicio, con el splash arriba,
// las plantillas, los proyectos recientes y el botón «Cargar desde carpeta».
// También el aviso de «cambios sin guardar» (Guardar / No guardar / Cancelar).

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (t) => { try { return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

export const TEMPLATES = [
  ['empty', '📄 Proyecto vacío', 'Terreno plano y un punto de inicio. Para empezar desde cero.'],
  ['demo', '🏝️ Isla de ejemplo', 'Nivel pequeño con monedas, llave, puerta, enemigo y meta.'],
  ['sanborondon', '🌋 Isla de San Borondón', 'Isla volcánica con pueblo canario, ermita, torre, barranco y muelle.'],
];

// Devuelve { template } | { file } | { browse } | { import } | null (cancelado)
export function projectWindow({ mode = 'open', current = null } = {}) {
  return new Promise((resolve) => {
    const E = window.egd?.projects;
    const wrap = document.createElement('div');
    wrap.className = 'pw-wrap';
    const tplHtml = TEMPLATES.map(([k, t, d]) => `<button class="pw-tpl" data-t="${k}"><b>${t}</b><span>${d}</span></button>`).join('');
    const sections = {
      tpl: `<div class="pw-section"><h3>Crear nuevo</h3><div class="pw-templates">${tplHtml}</div></div>`,
      recent: `<div class="pw-section"><h3>Proyectos recientes</h3><div class="pw-projects">${E ? '<div class="pw-empty">Cargando proyectos…</div>' : '<div class="pw-empty">Los proyectos recientes se ven en la app de escritorio. Usa «Cargar desde carpeta».</div>'}</div></div>`,
    };
    wrap.innerHTML = `<div class="pw-win" role="dialog" aria-label="${mode === 'new' ? 'Nuevo proyecto' : 'Abrir proyecto'}">
      <div class="pw-splash"><img src="assets/egd-splash.jpg" alt="Easy Game Developer"><div class="art-ver"><span>${(document.getElementById('app-version')?.textContent || '').trim()} Alpha</span></div></div>
      <div class="pw-panel">
        <div class="pw-head">
          <img class="pw-logo" src="assets/egd-logo.png" alt="EGD">
          <div><div class="pw-title">${mode === 'new' ? 'Nuevo proyecto' : 'Abrir proyecto'}</div>
          <div class="pw-sub">${mode === 'new' ? 'Elige una plantilla o sigue con uno de tus juegos' : 'Tus juegos recientes, las plantillas o cualquier archivo .egdg'}</div></div>
          <div class="pw-spacer"></div>
          <button class="pw-x" data-act="cancel" title="Cerrar (Esc)">✕</button>
        </div>
        <div class="pw-content">${mode === 'new' ? sections.tpl + sections.recent : sections.recent + sections.tpl}</div>
        <div class="pw-footer">
          <button class="pw-btn primary" data-act="browse" title="Abre un juego .egdg (o un proyecto .json antiguo) de cualquier carpeta">📂 Cargar desde carpeta…</button>
          ${E ? '<button class="pw-btn" data-act="import" title="Copia un proyecto de otra carpeta (con sus modelos y mapas) a la carpeta «proyectos»">📥 Importar a «proyectos»…</button><button class="pw-btn" data-act="folder" title="Abrir la carpeta «proyectos»">🗂 Carpeta</button>' : ''}
          <div class="pw-spacer"></div>
          <button class="pw-btn" data-act="cancel">Cancelar</button>
        </div>
      </div></div>`;
    const done = (v) => { document.removeEventListener('keydown', onKey, true); wrap.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) return done(null);
      const b = e.target.closest('[data-t],[data-act],[data-file],[data-forget]');
      if (!b) return;
      if (b.dataset.forget) {
        e.stopPropagation();
        E?.forget?.(b.dataset.forget).then(load);
        return;
      }
      if (b.dataset.t) return done({ template: b.dataset.t });
      if (b.dataset.file) return done({ file: b.dataset.file });
      const a = b.dataset.act;
      if (a === 'folder') { E?.folder(); return; }
      if (a === 'import') return done({ import: true });
      if (a === 'browse') return done({ browse: true });
      done(null);
    });
    document.body.appendChild(wrap);
    function load() {
      if (!E) return;
      E.list().then((list) => {
        const g = wrap.querySelector('.pw-projects');
        if (!list.length) { g.innerHTML = '<div class="pw-empty">Todavía no hay proyectos guardados. Guarda uno (💾) y aparecerá aquí con su miniatura.</div>'; return; }
        g.innerHTML = list.map((p) => {
          const cur = current && p.file === current;
          return `<button class="pw-proj${cur ? ' current' : ''}" data-file="${esc(p.file)}" title="${esc(p.file)}">
            ${p.thumb ? `<img class="pw-thumb" src="${p.thumb}" alt="">` : '<div class="pw-noimg">🎮</div>'}
            <div class="pw-meta"><b>${esc(p.name)}</b><span>${when(p.date)} · ${(p.size / 1048576).toFixed(1)} MB${p.legacy ? ' · JSON' : ''}${cur ? ' · abierto' : ''}</span>
            ${p.local ? '' : `<span class="pw-folder">📁 ${esc(p.folder)}</span>`}</div>
            ${p.local ? '' : `<span class="pw-forget" data-forget="${esc(p.file)}" title="Quitar de recientes (no borra el archivo)">✕</span>`}
          </button>`;
        }).join('');
      }).catch(() => { wrap.querySelector('.pw-projects').innerHTML = '<div class="pw-empty">No se pudieron leer los proyectos recientes.</div>'; });
    }
    load();
  });
}

// Aviso de cambios sin guardar. Devuelve 'save' | 'discard' | 'cancel'.
export function askUnsaved({ name = 'el proyecto', action = 'continuar' } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'pw-wrap pw-ask';
    wrap.innerHTML = `<div class="pw-dialog" role="alertdialog">
      <h2>💾 Cambios sin guardar</h2>
      <p>Hay cambios en <b>${esc(name)}</b> que no has guardado. ¿Quieres guardarlos antes de ${esc(action)}?</p>
      <div class="pw-dialog-btns">
        <button class="pw-btn primary" data-r="save">💾 Guardar</button>
        <button class="pw-btn danger" data-r="discard">No guardar</button>
        <div class="pw-spacer"></div>
        <button class="pw-btn" data-r="cancel">Cancelar</button>
      </div></div>`;
    const done = (r) => { document.removeEventListener('keydown', onKey, true); wrap.remove(); resolve(r); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); done('cancel'); }
      else if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); done('save'); }
    };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) return done('cancel');
      const b = e.target.closest('[data-r]');
      if (b) done(b.dataset.r);
    });
    document.body.appendChild(wrap);
    wrap.querySelector('[data-r="save"]').focus();
  });
}
