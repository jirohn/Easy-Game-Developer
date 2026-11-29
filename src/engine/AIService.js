// Conexión con la IA: Claude (Anthropic), OpenAI, Gemini (Google) o un servidor local compatible (Ollama, LM Studio…)
export const AI_PROVIDERS = {
  anthropic: 'Claude (Anthropic)',
  openai: 'OpenAI (ChatGPT)',
  gemini: 'Gemini (Google)',
  local: 'Local / compatible OpenAI (Ollama, LM Studio…)',
};

export const AI_KEY_HELP = {
  anthropic: { url: 'https://console.anthropic.com/settings/keys', text: 'console.anthropic.com → API Keys', placeholder: 'sk-ant-…' },
  openai: { url: 'https://platform.openai.com/api-keys', text: 'platform.openai.com → API keys', placeholder: 'sk-…' },
  gemini: { url: 'https://aistudio.google.com/apikey', text: 'aistudio.google.com → Get API key (tiene nivel gratuito)', placeholder: 'AIza…' },
  local: { url: 'https://ollama.com', text: 'Ollama (gratis, en tu PC): "ollama pull llama3.1"', placeholder: '(opcional)' },
};

// Modelos de respaldo por si no se puede descargar la lista
export const FALLBACK_MODELS = {
  anthropic: [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
    { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
    { id: 'claude-fable-5-2', name: 'Claude Fable 5.2' },
  ],
  openai: [],
  gemini: [],
  local: [{ id: 'llama3.1', name: 'llama3.1' }],
};

export const AI_DEFAULTS = {
  provider: 'anthropic',
  keys: { anthropic: '', openai: '', gemini: '', local: '' },
  models: { anthropic: 'claude-sonnet-5-5', openai: '', gemini: '', local: 'llama3.1' },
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
  delete s.apiKey; delete s.model; delete s.openaiModel;
  return s;
}

export function saveAISettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sin almacenamiento */ }
}

export function aiConfigured(s = loadAISettings()) {
  if (s.provider === 'local') return !!s.baseUrl && !!s.models.local;
  return !!s.keys[s.provider] && !!s.models[s.provider];
}

const errText = async (r) => { const t = await r.text(); try { const j = JSON.parse(t); return j.error?.message || j.message || t; } catch { return t; } };
async function okJson(r) { if (!r.ok) throw new Error(`La IA respondió ${r.status}: ${String(await errText(r)).slice(0, 300)}`); return r.json(); }
const localUrl = (s) => String(s.baseUrl || '').replace(/\/+$/, '');

// Llamada directa (navegador). En Electron se hace desde el proceso principal.
export async function directChat(s, system, user, maxTokens = 8000) {
  const key = s.keys[s.provider], model = s.models[s.provider];
  if (s.provider === 'anthropic') {
    const j = await okJson(await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    }));
    return (j.content || []).map((c) => c.text || '').join('');
  }
  if (s.provider === 'gemini') {
    const j = await okJson(await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model.replace(/^models\//, '')}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { maxOutputTokens: maxTokens } }),
    }));
    return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  }
  const base = s.provider === 'openai' ? 'https://api.openai.com/v1' : localUrl(s);
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (s.provider === 'openai') body.max_completion_tokens = maxTokens; else body.max_tokens = maxTokens;
  const j = await okJson(await fetch(base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body) }));
  return j.choices?.[0]?.message?.content || '';
}

async function directModels(s) {
  const key = s.keys[s.provider];
  if (s.provider === 'anthropic') {
    const j = await okJson(await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } }));
    return (j.data || []).map((m) => ({ id: m.id, name: m.display_name || m.id }));
  }
  if (s.provider === 'gemini') {
    const j = await okJson(await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } }));
    return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName || m.name }));
  }
  const base = s.provider === 'openai' ? 'https://api.openai.com/v1' : localUrl(s);
  const j = await okJson(await fetch(base + '/models', { headers: key ? { authorization: 'Bearer ' + key } : {} }));
  let list = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, name: m.id || m.name }));
  if (s.provider === 'openai') list = list.filter((m) => /^(gpt|o\d|chatgpt)/i.test(m.id) && !/audio|realtime|transcribe|tts|image|search|embedding/i.test(m.id));
  return list.sort((a, b) => b.id.localeCompare(a.id));
}

// Lista de modelos del proveedor (en directo). Devuelve [{ id, name }]
export async function listModels(s) {
  if (s.provider !== 'local' && !s.keys[s.provider]) throw new Error('Pega primero la clave de API.');
  const desktop = typeof window !== 'undefined' && !!window.egd?.aiModels;
  try {
    if (desktop) return await window.egd.aiModels({ settings: s });
    return await directModels(s);
  } catch (e) { throw friendlyError(e, s, desktop); }
}

export async function aiChat(system, user, { maxTokens = 8000 } = {}) {
  const s = loadAISettings();
  if (!aiConfigured(s)) throw new Error('Configura la IA primero (⚙ Configurar IA): elige proveedor, pega la clave y elige un modelo.');
  if (typeof window !== 'undefined' && window.egd?.aiChat) {
    try { return await window.egd.aiChat({ settings: s, system, user, maxTokens }); } catch (e) { throw friendlyError(e, s, true); }
  }
  if (typeof window !== 'undefined' && window.egd && !window.egd.aiChat) throw new Error('Cierra y vuelve a abrir la app (INICIAR.bat) para activar la IA.');
  try { return await directChat(s, system, user, maxTokens); } catch (e) { throw friendlyError(e, s, false); }
}

// Traduce los errores de red a mensajes útiles
function friendlyError(e, s, desktop) {
  const msg = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const name = AI_PROVIDERS[s.provider];
  if (/failed to fetch|fetch failed|networkerror|load failed|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
    if (!desktop) return new Error('Este navegador no deja conectar con la IA (la vista previa web bloquea las conexiones externas). Usa la app de escritorio: abre INICIAR.bat en la carpeta EASYGAMEDEV.');
    if (s.provider === 'local') return new Error(`No se puede conectar con ${s.baseUrl}. ¿Está abierto Ollama / LM Studio?`);
    return new Error(`No hay conexión con ${name}. Revisa tu conexión a internet, el firewall o el antivirus.`);
  }
  if (/\b401\b|\b403\b|authentication|invalid.*key|api key not valid|permission/i.test(msg)) return new Error(`La clave de ${name} no es válida o no tiene permisos. Cópiala de nuevo.`);
  if (/\b404\b/.test(msg) && /model/i.test(msg)) return new Error(`El modelo «${s.models[s.provider]}» no existe o no tienes acceso. Pulsa ↻ para actualizar la lista y elige otro.`);
  if (/\b429\b|rate|quota/i.test(msg)) return new Error('Límite de uso alcanzado o sin saldo: espera un momento o revisa tu cuenta del proveedor.');
  if (/credit|billing|balance|insufficient/i.test(msg)) return new Error(`Tu cuenta de ${name} no tiene saldo.`);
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
