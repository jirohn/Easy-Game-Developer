// Conexión con la IA: Claude, OpenAI, Gemini, OpenCode Zen, cualquier proveedor del catálogo de OpenCode
// (models.dev: OpenRouter, Groq, Mistral, xAI, DeepSeek…) o un servidor local (Ollama, LM Studio…).
import { chatWith, modelsWith, trimCatalog, catalogUsable, keyFor, modelFor, CATALOG_URL, sortModels, modelInfo } from './AIProtocol.js';
export { modelInfo, catalogUsable, keyFor, modelFor };

export const AI_PROVIDERS = {
  anthropic: 'Claude (Anthropic)',
  openai: 'OpenAI (ChatGPT)',
  gemini: 'Gemini (Google)',
  opencode: 'OpenCode Zen',
  catalog: 'Más proveedores (catálogo de OpenCode)',
  local: 'Local (Ollama, LM Studio…)',
};
export const AI_ICONS = { anthropic: '🟠', openai: '⚪', gemini: '🔷', opencode: '⬛', catalog: '🗂️', local: '💻' };
export const AI_BLURB = {
  anthropic: 'Los modelos Claude (Opus, Sonnet, Haiku, Fable). Muy buenos para juegos completos y código.',
  openai: 'Los modelos GPT de OpenAI.',
  gemini: 'Los modelos Gemini de Google. Tiene nivel gratuito con límites diarios.',
  opencode: 'Una sola clave para muchos modelos: Claude, GPT, Gemini, Grok, Qwen, Kimi, GLM, DeepSeek, MiniMax… Pagas por uso con saldo de OpenCode.',
  catalog: 'Todos los proveedores que admite OpenCode: OpenRouter, Groq, Mistral, xAI, DeepSeek, Together, Fireworks, Cerebras… Cada uno con su clave.',
  local: 'Modelos en tu propio PC, gratis y sin internet (Ollama, LM Studio o cualquier servidor compatible con OpenAI).',
};

export const AI_KEY_HELP = {
  anthropic: { url: 'https://console.anthropic.com/settings/keys', text: 'console.anthropic.com → API Keys', placeholder: 'sk-ant-…' },
  openai: { url: 'https://platform.openai.com/api-keys', text: 'platform.openai.com → API keys', placeholder: 'sk-…' },
  gemini: { url: 'https://aistudio.google.com/apikey', text: 'aistudio.google.com → Get API key (tiene nivel gratuito)', placeholder: 'AIza…' },
  opencode: { url: 'https://opencode.ai/auth', text: 'opencode.ai → inicia sesión, añade saldo y copia tu clave de API', placeholder: 'sk-…' },
  catalog: { url: 'https://models.dev', text: 'la web del proveedor elegido (abajo tienes el enlace)', placeholder: 'clave del proveedor' },
  local: { url: 'https://ollama.com', text: 'Ollama (gratis, en tu PC): "ollama pull llama3.1"', placeholder: '(opcional)' },
};

// Modelos de respaldo por si no hay internet ni catálogo
export const FALLBACK_MODELS = {
  anthropic: [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
    { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
    { id: 'claude-fable-5-2', name: 'Claude Fable 5.2' },
  ],
  openai: [{ id: 'gpt-5.5', name: 'GPT-5.5' }, { id: 'gpt-5.4-mini', name: 'GPT-5.4 mini' }],
  gemini: [{ id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash' }, { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite' }],
  opencode: [
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }, { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
    { id: 'gpt-5.5', name: 'GPT 5.5' }, { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash' },
    { id: 'kimi-k3', name: 'Kimi K3' }, { id: 'glm-5.3', name: 'GLM 5.3' }, { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    { id: 'qwen3.8-max', name: 'Qwen 3.8 Max' }, { id: 'minimax-m3', name: 'MiniMax M3' },
  ],
  catalog: [],
  local: [{ id: 'llama3.1', name: 'llama3.1' }],
};

// del catálogo: proveedor de cada sección (para nombres, contexto y precios)
export const CATALOG_ID = { anthropic: 'anthropic', openai: 'openai', gemini: 'google', opencode: 'opencode' };

export const AI_DEFAULTS = {
  provider: 'anthropic',
  catalogProvider: 'openrouter',
  keys: { anthropic: '', openai: '', gemini: '', opencode: '', local: '' },
  models: { anthropic: 'claude-sonnet-5-5', openai: '', gemini: '', opencode: 'claude-sonnet-5-5', local: 'llama3.1' },
  baseUrl: 'http://localhost:11434/v1',
};

const KEY = 'egd-ai-settings';

export function loadAISettings() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* nada */ }
  const s = { ...AI_DEFAULTS, ...raw, keys: { ...AI_DEFAULTS.keys, ...(raw.keys || {}) }, models: { ...AI_DEFAULTS.models, ...(raw.models || {}) } };
  // formato antiguo (una sola clave)
  if (raw.apiKey !== undefined && !raw.keys) {
    if (raw.provider === 'openai') { s.provider = 'local'; s.keys.local = raw.apiKey; s.models.local = raw.openaiModel || 'llama3.1'; }
    else { s.keys.anthropic = raw.apiKey; if (raw.model) s.models.anthropic = raw.model; }
  }
  if (!AI_PROVIDERS[s.provider]) s.provider = 'anthropic';
  delete s.apiKey; delete s.model; delete s.openaiModel;
  return s;
}

export function saveAISettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sin almacenamiento */ }
}

export function aiConfigured(s = loadAISettings(), p = s.provider) {
  const t = { ...s, provider: p };
  if (p === 'local') return !!s.baseUrl && !!s.models.local;
  if (p === 'catalog') return !!s.catalogProvider && !!keyFor(t) && !!modelFor(t);
  return !!s.keys[p] && !!s.models[p];
}

const desktop = () => typeof window !== 'undefined' && !!window.egd?.aiChat;

// ---------- catálogo de modelos (models.dev, el que usa OpenCode) ----------
const CAT_KEY = 'egd-ai-catalog';
let catMem = null;
export async function getCatalog({ force = false } = {}) {
  if (catMem && !force) return catMem;
  if (typeof window !== 'undefined' && window.egd?.aiCatalog) {
    try { catMem = await window.egd.aiCatalog({ force }); return catMem; } catch { return catMem || {}; }
  }
  // navegador: caché de 24 h en el almacenamiento local
  try {
    const c = JSON.parse(localStorage.getItem(CAT_KEY) || 'null');
    if (c && !force && Date.now() - c.t < 24 * 3600e3) return (catMem = c.data);
  } catch { /* sin caché */ }
  try {
    const r = await fetch(CATALOG_URL);
    if (!r.ok) throw new Error(String(r.status));
    catMem = trimCatalog(await r.json());
    try { localStorage.setItem(CAT_KEY, JSON.stringify({ t: Date.now(), data: catMem })); } catch { /* demasiado grande */ }
  } catch {
    try { catMem = JSON.parse(localStorage.getItem(CAT_KEY) || 'null')?.data || {}; } catch { catMem = {}; }
  }
  return catMem;
}
// datos del catálogo de un modelo de una sección
export function catalogModel(cat, s, p, id) {
  const pid = p === 'catalog' ? s.catalogProvider : CATALOG_ID[p];
  return cat?.[pid]?.models?.[id] || (p === 'opencode' ? findAnywhere(cat, id) : null);
}
const findAnywhere = (cat, id) => {
  for (const pid of ['anthropic', 'openai', 'google', 'xai', 'deepseek', 'moonshotai', 'zhipuai', 'alibaba', 'minimax', 'mistral']) {
    const m = cat?.[pid]?.models?.[id];
    if (m) return m;
  }
  return null;
};

// Lista de modelos de una sección. Devuelve [{ id, name, free? }] ordenada (nuevos y grandes arriba)
export async function listModels(s) {
  const cat = await getCatalog();
  if (s.provider === 'local' || s.provider === 'opencode' || s.provider === 'catalog') { /* no hace falta clave para ver la lista */ }
  else if (!s.keys[s.provider] && !cat?.[CATALOG_ID[s.provider]]) throw new Error('Pega primero la clave de API.');
  try {
    const list = desktop() && window.egd.aiModels
      ? await window.egd.aiModels({ settings: s })
      : await modelsWith(fetch, s, cat, { browser: true });
    const pid = s.provider === 'catalog' ? s.catalogProvider : CATALOG_ID[s.provider];
    if (s.provider === 'opencode') {
      // OpenCode sirve modelos de muchos laboratorios: nombres y fechas se buscan en todo el catálogo
      const info = {};
      for (const m of list) {
        const c = catalogModel(cat, s, 'opencode', m.id);
        if (c) { info[m.id] = c; if (!m.name || m.name === m.id) m.name = c.name; }
      }
      return sortModels(list, info);
    }
    return sortModels(list, cat?.[pid]?.models || {});
  } catch (e) { throw friendlyError(e, s, desktop()); }
}

// ---------- llamadas ----------
let reqN = 0;
const active = new Set();
// Cancela todas las peticiones a la IA en curso
export function cancelAI() {
  for (const a of active) a.cancel();
}
export const aiBusy = () => active.size > 0;

// Quien enseña el progreso (la ventana de la IA) lo recibe aunque el generador no lo pida
let progressHook = null;
export function setAIProgressHook(fn) { progressHook = fn; }

// aiChat(system, user, { maxTokens, onProgress(chars, cola) })
export async function aiChat(system, user, { maxTokens = 8000, onProgress = null, settings = null } = {}) {
  const s = settings || loadAISettings();
  onProgress = onProgress || progressHook;
  if (!aiConfigured(s)) throw new Error('Configura la IA primero (⚙ Configurar IA): elige proveedor, pega la clave y elige un modelo.');
  if (typeof window !== 'undefined' && window.egd && !window.egd.aiChat) throw new Error('Cierra y vuelve a abrir la app para activar la IA.');
  const id = 'ai' + (++reqN) + '-' + Date.now();
  let cancelled = false;
  if (desktop()) {
    const off = onProgress && window.egd.onAIProgress ? window.egd.onAIProgress((d) => { if (d.id === id) onProgress(d.chars, d.tail); }) : null;
    const h = { cancel: () => { cancelled = true; window.egd.aiCancel?.(id); } };
    active.add(h);
    try { return await window.egd.aiChat({ settings: s, system, user, maxTokens, id }); }
    catch (e) { if (cancelled) throw new Error('Cancelado'); throw friendlyError(e, s, true); }
    finally { active.delete(h); off?.(); }
  }
  const ctl = new AbortController();
  const h = { cancel: () => { cancelled = true; ctl.abort(); } };
  active.add(h);
  try {
    const cat = s.provider === 'catalog' ? await getCatalog() : null;
    return await chatWith(fetch, s, cat, { system, user, maxTokens, browser: true, signal: ctl.signal, onText: onProgress ? (_t, all) => onProgress(all.length, all.slice(-160)) : null });
  } catch (e) { if (cancelled) throw new Error('Cancelado'); throw friendlyError(e, s, false); }
  finally { active.delete(h); }
}

// Prueba rápida: ¿la clave y el modelo funcionan?
export async function testAI(s) {
  const t0 = performance.now();
  const txt = await aiChat('Eres una prueba de conexión.', 'Responde solo con la palabra OK.', { maxTokens: 30, settings: s });
  return { ms: Math.round(performance.now() - t0), text: String(txt || '').trim().slice(0, 40) };
}

// Traduce los errores de red a mensajes útiles
export function friendlyError(e, s, isDesktop) {
  const msg = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const name = s.provider === 'catalog' ? (catMem?.[s.catalogProvider]?.name || 'el proveedor') : AI_PROVIDERS[s.provider];
  if (/abort/i.test(msg)) return new Error('Cancelado');
  if (/failed to fetch|fetch failed|networkerror|load failed|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
    if (!isDesktop) return new Error('Este navegador no deja conectar con la IA (la vista previa web bloquea las conexiones externas). Usa la app de escritorio.');
    if (s.provider === 'local') return new Error(`No se puede conectar con ${s.baseUrl}. ¿Está abierto Ollama / LM Studio?`);
    return new Error(`No hay conexión con ${name}. Revisa tu conexión a internet, el firewall o el antivirus.`);
  }
  if (/\b401\b|\b403\b|authentication|invalid.*key|api key not valid|permission|unauthorized/i.test(msg)) return new Error(`La clave de ${name} no es válida o no tiene permisos. Cópiala de nuevo.`);
  if (/\b404\b/.test(msg) && /model/i.test(msg)) return new Error(`El modelo «${modelFor(s)}» no existe o no tienes acceso. Pulsa ↻ para actualizar la lista y elige otro.`);
  if (/\b429\b|rate|quota/i.test(msg)) return new Error('Límite de uso alcanzado o sin saldo: espera un momento o revisa tu cuenta del proveedor.');
  if (/credit|billing|balance|insufficient|payment/i.test(msg)) return new Error(`Tu cuenta de ${name} no tiene saldo.`);
  return new Error(msg);
}

// Saca el primer JSON de la respuesta (con o sin bloque ```json)
export function extractJSON(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let src = fence ? fence[1] : text;
  const a = src.indexOf('{'), b = src.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('La IA no devolvió JSON');
  src = src.slice(a, b + 1);
  try { return JSON.parse(src); } catch {
    const clean = src.replace(/\/\/[^\n]*/g, '').replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
    return JSON.parse(clean);
  }
}

export function extractCode(text) {
  const fence = text.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i);
  return (fence ? fence[1] : text).trim();
}
