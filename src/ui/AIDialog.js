// Ventanas de la IA: pedir una generación y configurar el proveedor
import { el, button, row, select, text, hint } from './ui.js';
import { AI_PROVIDERS, AI_KEY_HELP, FALLBACK_MODELS, loadAISettings, saveAISettings, aiConfigured, listModels } from '../engine/AIService.js';
import { withLoading, withBadge } from './Loading.js';

function modal(title, ...content) {
  const wrap = el('div', { class: 'modal-wrap' });
  const box = el('div', { class: 'modal' }, el('h2', {}, title), ...content);
  wrap.append(box);
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) wrap.remove(); });
  document.body.append(wrap);
  return { wrap, box, close: () => wrap.remove() };
}

// run(prompt) → Promise<string mensaje>
export function openAIDialog({ title, intro = '', placeholder = '', examples = [], run, onDone }) {
  const area = el('textarea', { rows: 5, placeholder, class: 'ai-prompt' });
  const status = el('div', { class: 'ai-status' });
  const go = button('✨ Generar', async () => {
    const prompt = area.value.trim();
    if (!prompt) { area.focus(); return; }
    if (!aiConfigured()) { status.className = 'ai-status err'; status.textContent = 'Primero configura la IA.'; openAISettings(); return; }
    go.disabled = true;
    status.className = 'ai-status busy';
    status.textContent = 'La IA está trabajando… (puede tardar entre 10 y 60 segundos)';
    try {
      const msg = await withLoading('La IA está trabajando…', async (L) => {
        await L.step('Preparando la petición…', 0.1);
        const r = await run(prompt);
        await L.step('Listo', 1);
        return r;
      });
      status.className = 'ai-status ok';
      status.textContent = '✓ ' + (msg || 'Hecho');
      onDone?.();
      setTimeout(() => m.close(), 1400);
    } catch (e) {
      status.className = 'ai-status err';
      status.textContent = '✗ ' + e.message;
    } finally { go.disabled = false; }
  }, 'primary');
  const chips = el('div', { class: 'ai-chips' }, examples.map((ex) => el('button', { class: 'ai-chip', onclick: () => { area.value = ex; area.focus(); } }, ex)));
  const m = modal('✨ ' + title,
    intro ? el('p', { class: 'hint' }, intro) : null,
    area,
    examples.length ? chips : null,
    status,
    el('div', { class: 'btn-row', style: { justifyContent: 'space-between', marginTop: '10px' } },
      button('⚙ Configurar IA', () => openAISettings(), 'small'),
      el('div', { class: 'btn-row', style: { marginTop: 0 } }, button('Cancelar', () => m.close()), go)));
  if (!aiConfigured()) { status.className = 'ai-status err'; status.textContent = 'La IA no está configurada todavía: pulsa ⚙ Configurar IA.'; }
  setTimeout(() => area.focus(), 50);
  return m;
}

const LISTS_KEY = 'egd-ai-models';
const loadLists = () => { try { return JSON.parse(localStorage.getItem(LISTS_KEY) || '{}'); } catch { return {}; } };
const saveLists = (l) => { try { localStorage.setItem(LISTS_KEY, JSON.stringify(l)); } catch { /* nada */ } };
const openUrl = (u) => (window.egd?.openExternal ? window.egd.openExternal(u) : window.open(u, '_blank'));

export function openAISettings() {
  const s = loadAISettings();
  const lists = loadLists();
  const body = el('div');
  const status = el('div', { class: 'ai-status' });
  let customOpen = false;

  const refreshModels = async (quiet = false) => {
    const p = s.provider;
    status.className = 'ai-status busy';
    status.textContent = 'Descargando la lista de modelos de ' + AI_PROVIDERS[p] + '…';
    try {
      const list = await withBadge('Descargando la lista de modelos de IA…', () => listModels(s), { key: 'ai-models' });
      if (!list.length) throw new Error('El proveedor no devolvió modelos.');
      lists[p] = list;
      saveLists(lists);
      if (!list.some((m) => m.id === s.models[p])) s.models[p] = pickDefault(p, list);
      status.className = 'ai-status ok';
      status.textContent = `✓ ${list.length} modelos disponibles`;
    } catch (e) {
      status.className = quiet ? 'ai-status' : 'ai-status err';
      status.textContent = quiet ? '' : '✗ ' + e.message;
    }
    render();
  };

  const pickDefault = (p, list) => {
    const pref = { anthropic: [/sonnet/i, /opus/i], openai: [/^gpt-5(?!.*(nano|mini))/i, /^gpt-4\.1$/i, /^gpt-4o$/i], gemini: [/pro/i, /flash/i], local: [/.*/] }[p] || [/.*/];
    for (const re of pref) { const m = list.find((x) => re.test(x.id)); if (m) return m.id; }
    return list[0].id;
  };

  const render = () => {
    body.innerHTML = '';
    const p = s.provider, help = AI_KEY_HELP[p];
    body.append(row('Proveedor', select(AI_PROVIDERS, p, (v) => { s.provider = v; status.textContent = ''; render(); if (s.keys[v] || v === 'local') refreshModels(true); })));
    if (p === 'local') body.append(row('URL', text(s.baseUrl, (v) => { s.baseUrl = v.trim(); }, { live: true })));
    const key = el('input', { type: 'password', value: s.keys[p] || '', placeholder: help.placeholder });
    key.addEventListener('input', () => { s.keys[p] = key.value.trim(); });
    key.addEventListener('change', () => { if (s.keys[p]) refreshModels(); });
    body.append(row(p === 'local' ? 'Clave (opc.)' : 'Clave API', key, button('Conseguir', () => openUrl(help.url), 'small')));
    body.append(hint('Dónde conseguirla: ' + help.text));

    // desplegable de modelos (lista en directo del proveedor)
    const list = lists[p]?.length ? lists[p] : FALLBACK_MODELS[p];
    const cur = s.models[p] || '';
    const opts = list.map((m) => [m.id, m.name && m.name !== m.id ? `${m.name} — ${m.id}` : m.id]);
    if (cur && !list.some((m) => m.id === cur)) opts.unshift([cur, cur + ' (personalizado)']);
    opts.push(['__custom', 'Otro modelo (escribir)…']);
    const sel = select(opts, cur || (opts[0]?.[0] ?? ''), (v) => {
      if (v === '__custom') { customOpen = true; render(); return; }
      customOpen = false;
      s.models[p] = v;
    });
    if (!cur && opts[0]) s.models[p] = opts[0][0] === '__custom' ? '' : opts[0][0];
    body.append(row('Modelo', sel, button('↻', () => refreshModels(), 'small', 'Actualizar la lista de modelos')));
    if (customOpen) body.append(row('Nombre', text(cur, (v) => { s.models[p] = v.trim(); }, { live: true, placeholder: 'nombre exacto del modelo' })));
    body.append(hint(lists[p]?.length ? `Lista descargada de ${AI_PROVIDERS[p]} (${lists[p].length} modelos). Pulsa ↻ para actualizarla.` : 'Pega la clave y pulsa ↻ para descargar la lista actualizada de modelos.'));
    body.append(status);
    body.append(hint('Las claves se guardan solo en este ordenador. Para mapas grandes funcionan mejor los modelos más potentes (Claude Opus/Sonnet, GPT-5, Gemini Pro).'));
  };
  render();
  const m = modal('⚙ Configurar IA', body,
    el('div', { class: 'btn-row', style: { justifyContent: 'flex-end', marginTop: '12px' } },
      button('Cancelar', () => m.close()),
      button('Guardar', () => { saveAISettings(s); m.close(); }, 'primary')));
  if (s.keys[s.provider] || s.provider === 'local') refreshModels(true);
}
