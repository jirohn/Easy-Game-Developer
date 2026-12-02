// Ventanas de la IA: pedir una generación y configurar los proveedores (una sección por proveedor)
import { el, button, row, text, hint, searchSelect } from './ui.js';
import {
  AI_PROVIDERS, AI_ICONS, AI_BLURB, AI_KEY_HELP, FALLBACK_MODELS, loadAISettings, saveAISettings, aiConfigured,
  listModels, getCatalog, catalogUsable, catalogModel, modelInfo, testAI, cancelAI, keyFor, modelFor, setAIProgressHook,
} from '../engine/AIService.js';
import { withLoading, withBadge } from './Loading.js';

function modal(title, ...content) {
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal' }, el('h2', {}, title), ...content);
  wrap.append(box);
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) wrap.remove(); });
  const onKey = (e) => { if (e.key === 'Escape' && document.body.contains(wrap)) { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  const close = () => { document.removeEventListener('keydown', onKey, true); wrap.remove(); };
  document.body.append(wrap);
  return { wrap, box, close };
}

const providerLabel = (s) => {
  const p = s.provider;
  return `${AI_ICONS[p] || ''} ${p === 'catalog' ? (s.catalogProvider || 'catálogo') : AI_PROVIDERS[p]} · ${modelFor(s) || 'sin modelo'}`;
};

// run(prompt, { onProgress }) → Promise<string mensaje>
export function openAIDialog({ title, intro = '', placeholder = '', examples = [], run, onDone }) {
  const area = el('textarea', { rows: 5, placeholder, class: 'ai-prompt' });
  const status = el('div', { class: 'ai-status' });
  const using = el('div', { class: 'hint' });
  const paintUsing = () => { const s = loadAISettings(); using.textContent = aiConfigured(s) ? 'Usando: ' + providerLabel(s) : ''; };
  const go = button('✨ Generar', async () => {
    const prompt = area.value.trim();
    if (!prompt) { area.focus(); return; }
    if (!aiConfigured()) { status.className = 'ai-status err'; status.textContent = 'Primero configura la IA.'; openAISettings({ onSave: paintUsing }); return; }
    go.disabled = true;
    status.className = 'ai-status busy';
    status.textContent = 'La IA está trabajando…';
    try {
      const msg = await withLoading('La IA está trabajando…', async (L) => {
        await L.step('Enviando la petición a ' + providerLabel(loadAISettings()) + '…', null);
        // la IA va escribiendo: se enseña cuánto lleva
        setAIProgressHook((chars) => L.step(`La IA está escribiendo… ${chars.toLocaleString('es-ES')} caracteres`, null));
        try {
          const r = await run(prompt);
          await L.step('Listo', 1);
          return r;
        } finally { setAIProgressHook(null); }
      }, { onCancel: () => cancelAI() });
      status.className = 'ai-status ok';
      status.textContent = '✓ ' + (msg || 'Hecho');
      onDone?.();
      setTimeout(() => m.close(), 1400);
    } catch (e) {
      status.className = 'ai-status err';
      status.textContent = '✗ ' + e.message;
    } finally { go.disabled = false; }
  }, 'primary');
  area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go.click(); } });
  const chips = el('div', { class: 'ai-chips' }, examples.map((ex) => el('button', { class: 'ai-chip', onclick: () => { area.value = ex; area.focus(); } }, ex)));
  const m = modal('✨ ' + title,
    intro ? el('p', { class: 'hint' }, intro) : null,
    area,
    examples.length ? chips : null,
    using,
    status,
    el('div', { class: 'btn-row', style: { justifyContent: 'space-between', marginTop: '10px' } },
      button('⚙ Configurar IA', () => openAISettings({ onSave: paintUsing }), 'small'),
      el('div', { class: 'btn-row', style: { marginTop: 0 } }, button('Cancelar', () => m.close()), go)));
  paintUsing();
  if (!aiConfigured()) { status.className = 'ai-status err'; status.textContent = 'La IA no está configurada todavía: pulsa ⚙ Configurar IA.'; }
  setTimeout(() => area.focus(), 50);
  return m;
}

const LISTS_KEY = 'egd-ai-models';
const loadLists = () => { try { return JSON.parse(localStorage.getItem(LISTS_KEY) || '{}'); } catch { return {}; } };
const saveLists = (l) => { try { localStorage.setItem(LISTS_KEY, JSON.stringify(l)); } catch { /* nada */ } };
const openUrl = (u) => (window.egd?.openExternal ? window.egd.openExternal(u) : window.open(u, '_blank'));
const listKey = (s, p) => (p === 'catalog' ? 'catalog:' + s.catalogProvider : p);

// Configurar IA: a la izquierda los proveedores (con su estado), a la derecha la sección del elegido
export function openAISettings({ onSave = null } = {}) {
  const s = loadAISettings();
  const lists = loadLists();
  let view = s.provider;           // sección que se está viendo (no tiene por qué ser la activa)
  let cat = null;
  let filter = '';
  let customOpen = false;
  const status = el('div', { class: 'ai-status' });
  const left = el('div', { class: 'ai-provs' });
  const pane = el('div', { class: 'ai-pane' });

  const setStatus = (cls, t) => { status.className = 'ai-status ' + cls; status.textContent = t; };

  const pickDefault = (p, list) => {
    const pref = {
      anthropic: [/sonnet/i, /opus/i], openai: [/^gpt-5(?!.*(nano|mini))/i, /^gpt/i], gemini: [/pro/i, /flash/i],
      opencode: [/claude-sonnet/i, /claude-opus/i, /gpt-5/i], catalog: [/sonnet|gpt-5|pro|large|max/i], local: [/.*/],
    }[p] || [/.*/];
    for (const re of pref) { const m = list.find((x) => re.test(x.id) && !x.free); if (m) return m.id; }
    return list[0]?.id || '';
  };

  const refreshModels = async (quiet = false) => {
    const p = view, t = { ...s, provider: p };
    if (p === 'catalog' && !s.catalogProvider) return;
    setStatus('busy', 'Descargando la lista de modelos…');
    try {
      const list = await withBadge('Descargando la lista de modelos de IA…', () => listModels(t), { key: 'ai-models' });
      if (!list.length) throw new Error('El proveedor no devolvió modelos.');
      lists[listKey(s, p)] = list;
      saveLists(lists);
      const cur = modelFor(t);
      if (!list.some((m) => m.id === cur)) setModel(p, pickDefault(p, list));
      setStatus('ok', `✓ ${list.length} modelos disponibles`);
    } catch (e) {
      if (quiet) setStatus('', ''); else setStatus('err', '✗ ' + e.message);
    }
    render();
  };

  const setKey = (p, v) => { if (p === 'catalog') s.keys['catalog:' + s.catalogProvider] = v; else s.keys[p] = v; };
  const setModel = (p, v) => { if (p === 'catalog') s.models['catalog:' + s.catalogProvider] = v; else s.models[p] = v; };

  const renderLeft = () => {
    left.innerHTML = '';
    for (const p of Object.keys(AI_PROVIDERS)) {
      const ok = aiConfigured(s, p);
      left.append(el('button', { class: 'ai-prov' + (p === view ? ' sel' : ''), onclick: () => { view = p; filter = ''; customOpen = false; setStatus('', ''); render(); if (!lists[listKey(s, p)]?.length) refreshModels(true); } },
        el('span', { class: 'ai-dot' + (ok ? ' ok' : ''), title: ok ? 'Configurado' : 'Sin configurar' }),
        el('span', { class: 'nm' }, `${AI_ICONS[p]} ${AI_PROVIDERS[p]}`),
        s.provider === p ? el('span', { class: 'ai-tag', title: 'Es el que usa la IA del editor' }, 'EN USO') : null));
    }
  };

  const render = () => {
    renderLeft();
    pane.innerHTML = '';
    const p = view, t = { ...s, provider: p }, help = AI_KEY_HELP[p];
    pane.append(el('h3', {}, `${AI_ICONS[p]} ${AI_PROVIDERS[p]}`), el('p', { class: 'blurb' }, AI_BLURB[p]));

    // catálogo: elegir proveedor
    if (p === 'catalog') {
      const usable = catalogUsable(cat || {});
      if (!usable.length) pane.append(hint(cat ? 'No se pudo cargar el catálogo de proveedores (¿sin internet?).' : 'Cargando el catálogo de proveedores…'));
      else {
        pane.append(row('Proveedor', searchSelect(usable.map((u) => [u.id, `${u.name} (${u.count})`]), s.catalogProvider, (v) => {
          s.catalogProvider = v; customOpen = false; filter = ''; render(); refreshModels(true);
        }, { placeholder: 'Buscar proveedor…' })));
        const cp = cat?.[s.catalogProvider];
        if (cp?.doc) pane.append(hint(`Documentación y clave: ${cp.doc}` + (cp.env?.length ? ` · variable: ${cp.env[0]}` : '')));
      }
    }
    if (p === 'local') pane.append(row('URL', text(s.baseUrl, (v) => { s.baseUrl = v.trim(); }, { live: true, placeholder: 'http://localhost:11434/v1' })));

    // clave
    const key = el('input', { type: 'password', value: keyFor(t), placeholder: help.placeholder, autocomplete: 'off' });
    key.addEventListener('input', () => { setKey(p, key.value.trim()); renderLeft(); });
    key.addEventListener('change', () => { if (keyFor({ ...s, provider: p })) refreshModels(); });
    const show = button('👁', () => { key.type = key.type === 'password' ? 'text' : 'password'; }, 'small', 'Mostrar u ocultar la clave');
    const getUrl = p === 'catalog' ? (cat?.[s.catalogProvider]?.doc || help.url) : help.url;
    pane.append(row(p === 'local' ? 'Clave (opc.)' : 'Clave API', key, show, button('Conseguir', () => openUrl(getUrl), 'small')));
    pane.append(hint('Dónde conseguirla: ' + help.text));

    // modelos: lista con buscador y datos del catálogo
    const lk = listKey(s, p);
    const base = lists[lk]?.length ? lists[lk] : (FALLBACK_MODELS[p] || []);
    const cur = modelFor(t);
    const q = filter.toLowerCase();
    const shown = base.filter((m) => !q || m.id.toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q));
    const search = el('input', { type: 'search', placeholder: `Buscar entre ${base.length} modelos…`, value: filter });
    search.addEventListener('input', () => { filter = search.value; paintList(); });
    const box = el('div', { class: 'ai-models' });
    const info = el('div', { class: 'ai-info' });
    const paintInfo = () => {
      const cm = catalogModel(cat, s, p, modelFor({ ...s, provider: p }));
      const sel = base.find((m) => m.id === modelFor({ ...s, provider: p }));
      info.textContent = [modelInfo(cm), sel?.free ? 'gratis (puede funcionar solo dentro de OpenCode)' : ''].filter(Boolean).join(' · ');
    };
    const paintList = () => {
      box.innerHTML = '';
      const qq = filter.toLowerCase();
      const items = base.filter((m) => !qq || m.id.toLowerCase().includes(qq) || (m.name || '').toLowerCase().includes(qq));
      const now = modelFor({ ...s, provider: p });
      if (now && !base.some((m) => m.id === now)) items.unshift({ id: now, name: now + ' (personalizado)' });
      for (const m of items.slice(0, 400)) {
        const btn = el('button', { class: 'ai-model' + (m.id === now ? ' sel' : ''), title: m.id, onclick: () => { setModel(p, m.id); customOpen = false; paintList(); paintInfo(); renderLeft(); } },
          el('span', {}, m.name || m.id), m.free ? el('span', { class: 'free' }, 'GRATIS') : null, el('span', { class: 'id' }, m.id));
        box.append(btn);
      }
      if (!items.length) box.append(el('div', { class: 'hint', style: { padding: '8px' } }, base.length ? 'Ningún modelo coincide con la búsqueda.' : 'Pega la clave y pulsa ↻ para descargar la lista de modelos.'));
      box.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    };
    pane.append(row('Modelo', search, button('↻', () => refreshModels(), 'small', 'Actualizar la lista de modelos'), button('✎', () => { customOpen = !customOpen; render(); }, 'small', 'Escribir el nombre de un modelo a mano')));
    if (customOpen) pane.append(row('Nombre', text(cur, (v) => { setModel(p, v.trim()); paintInfo(); renderLeft(); }, { live: true, placeholder: 'nombre exacto del modelo' })));
    pane.append(box, info);
    paintList();
    paintInfo();
    pane.append(hint(lists[lk]?.length ? `Lista actualizada (${lists[lk].length} modelos). Los más nuevos y potentes salen arriba.` : (p === 'opencode' ? 'La lista de OpenCode se descarga sin clave; para usarlos necesitas tu clave de opencode.ai.' : 'Pega la clave y pulsa ↻ para descargar la lista actualizada de modelos.')));

    // probar / usar
    const use = button(s.provider === p ? '✓ En uso' : 'Usar este proveedor', () => { s.provider = p; render(); }, s.provider === p ? 'small' : 'small primary', 'La IA del editor usará este proveedor y modelo');
    if (s.provider === p) use.disabled = true;
    const test = button('🔌 Probar conexión', async () => {
      const tt = { ...s, provider: p };
      if (!aiConfigured(tt, p)) return setStatus('err', '✗ Falta la clave o el modelo.');
      test.disabled = true;
      setStatus('busy', 'Probando ' + (modelFor(tt) || '') + '…');
      try {
        const r = await testAI(tt);
        setStatus('ok', `✓ Funciona: respondió «${r.text || '…'}» en ${(r.ms / 1000).toFixed(1)} s`);
      } catch (e) { setStatus('err', '✗ ' + e.message); }
      finally { test.disabled = false; }
    }, 'small');
    pane.append(el('div', { class: 'btn-row' }, test, use), status);
  };

  const wrap = el('div', { class: 'ai-set' }, left, pane);
  const m = modal('⚙ Configurar IA', wrap,
    hint('Las claves se guardan solo en este ordenador. Para juegos y mapas grandes funcionan mejor los modelos más potentes (Claude Opus/Sonnet, GPT-5, Gemini Pro, Kimi, GLM…).'),
    el('div', { class: 'btn-row', style: { justifyContent: 'flex-end', marginTop: '12px' } },
      button('Cancelar', () => m.close()),
      button('Guardar', () => { saveAISettings(s); m.close(); onSave?.(s); }, 'primary')));
  m.box.classList.add('modal-wide');
  render();
  getCatalog().then((c) => { cat = c || {}; if (s.provider === 'catalog' && !cat[s.catalogProvider]) s.catalogProvider = catalogUsable(cat)[0]?.id || ''; render(); });
  if (keyFor(s) || ['local', 'opencode', 'catalog'].includes(s.provider)) refreshModels(true);
  return m;
}
