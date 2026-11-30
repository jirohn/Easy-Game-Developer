// Protocolo común de la IA: a qué dirección se llama, con qué formato y cómo se lee la respuesta.
// Lo usan el proceso principal de Electron (ai.js) y el navegador (AIService.js): una sola implementación.
//
// Proveedores:
//  - anthropic / openai / gemini: sus APIs oficiales
//  - opencode: OpenCode Zen (una clave para Claude, GPT, Gemini, Grok, Qwen, Kimi, GLM, DeepSeek…)
//  - catalog: cualquier proveedor del catálogo que usa OpenCode (models.dev): OpenRouter, Groq, Mistral, xAI…
//  - local: servidor compatible con OpenAI (Ollama, LM Studio…)

export const BASES = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  opencode: 'https://opencode.ai/inference',
};
export const CATALOG_URL = 'https://models.dev/api.json';
export const OPENCODE_MODELS_URL = BASES.opencode + '/v1/models';

// Paquete del catálogo (npm del AI SDK) → dirección compatible con OpenAI cuando el catálogo no trae «api»
export const NPM_BASES = {
  '@ai-sdk/openai': BASES.openai,
  '@ai-sdk/mistral': 'https://api.mistral.ai/v1',
  '@ai-sdk/groq': 'https://api.groq.com/openai/v1',
  '@ai-sdk/deepseek': 'https://api.deepseek.com/v1',
  '@ai-sdk/xai': 'https://api.x.ai/v1',
  '@ai-sdk/cerebras': 'https://api.cerebras.ai/v1',
  '@ai-sdk/togetherai': 'https://api.together.xyz/v1',
  '@ai-sdk/perplexity': 'https://api.perplexity.ai',
  '@ai-sdk/fireworks': 'https://api.fireworks.ai/inference/v1',
  '@ai-sdk/deepinfra': 'https://api.deepinfra.com/v1/openai',
  '@openrouter/ai-sdk-provider': 'https://openrouter.ai/api/v1',
};
// estos tienen su propio formato y ya están como proveedores principales
const NATIVE_NPM = { '@ai-sdk/anthropic': 'anthropic', '@ai-sdk/google': 'google' };
// proveedores del catálogo que no se pueden usar con una clave simple (nube con firma, cuentas de empresa…)
const SKIP_NPM = /amazon-bedrock|google-vertex|azure|sap|gateway|@ai-sdk\/vercel/i;

// ---------- catálogo (models.dev): se guarda recortado ----------
export function trimCatalog(api) {
  const out = {};
  for (const [pid, p] of Object.entries(api || {})) {
    if (!p || typeof p !== 'object' || !p.models) continue;
    const models = {};
    for (const [mid, m] of Object.entries(p.models)) {
      if (!m || m.status === 'deprecated') continue;
      // solo modelos de texto (los de imagen, audio o embeddings no sirven para generar juegos)
      const outMods = m.modalities?.output;
      if (Array.isArray(outMods) && !outMods.includes('text')) continue;
      models[mid] = {
        name: m.name || mid,
        ctx: m.limit?.context || 0,
        out: m.limit?.output || 0,
        cin: m.cost?.input ?? null,
        cout: m.cost?.output ?? null,
        reasoning: !!m.reasoning,
        tools: !!m.tool_call,
        date: m.release_date || m.last_updated || '',
      };
    }
    if (!Object.keys(models).length) continue;
    out[pid] = { name: p.name || pid, api: p.api || '', npm: p.npm || '', env: p.env || [], doc: p.doc || '', models };
  }
  return out;
}

// dirección y formato para un proveedor del catálogo (null si no se puede usar desde aquí)
export function catalogRoute(p) {
  if (!p || SKIP_NPM.test(p.npm || '')) return null;
  const native = NATIVE_NPM[p.npm];
  if (native === 'anthropic') return { kind: 'anthropic', base: (p.api || BASES.anthropic).replace(/\/+$/, '') };
  if (native === 'google') return { kind: 'google', base: (p.api || BASES.gemini).replace(/\/+$/, '') };
  const base = (p.api || NPM_BASES[p.npm] || '').replace(/\/+$/, '');
  return base ? { kind: 'chat', base } : null;
}
export const catalogUsable = (cat) => Object.entries(cat || {})
  .filter(([, p]) => catalogRoute(p))
  .map(([id, p]) => ({ id, name: p.name, count: Object.keys(p.models).length }))
  .sort((a, b) => a.name.localeCompare(b.name));

// ---------- OpenCode Zen: cada familia de modelos tiene su dirección ----------
export function opencodeKind(id) {
  const m = String(id || '').toLowerCase();
  if (/^jev/.test(m)) return null;                                   // formato propio: no disponible fuera de OpenCode
  if (/^claude|^qwen3\.(8-flash|6-plus|5-plus)/.test(m)) return 'anthropic';
  if (/^gemini/.test(m)) return 'google';
  if (/^(gpt|grok|muse|o\d)/.test(m)) return 'responses';
  return 'chat';
}
export const opencodeFree = (id) => /-free$|^big-pickle$/i.test(id || '');

// ---------- a dónde se llama ----------
export const keyFor = (s, p = s.provider) => (p === 'catalog' ? (s.keys?.['catalog:' + s.catalogProvider] || '') : (s.keys?.[p] || ''));
export const modelFor = (s, p = s.provider) => (p === 'catalog' ? (s.models?.['catalog:' + s.catalogProvider] || '') : (s.models?.[p] || ''));

export function route(s, catalog = null) {
  const p = s.provider, model = modelFor(s), key = keyFor(s);
  if (p === 'anthropic') return { kind: 'anthropic', base: BASES.anthropic, model, key };
  if (p === 'gemini') return { kind: 'google', base: BASES.gemini, model, key };
  if (p === 'openai') return { kind: 'chat', base: BASES.openai, model, key, openai: true };
  if (p === 'opencode') {
    const kind = opencodeKind(model);
    if (!kind) throw new Error(`El modelo «${model}» solo funciona dentro de OpenCode. Elige otro.`);
    const base = kind === 'anthropic' ? BASES.opencode + '/anthropic/v1' : kind === 'google' ? BASES.opencode + '/google/v1beta' : BASES.opencode + '/openai/v1';
    return { kind, base, model, key, bearer: true };
  }
  if (p === 'catalog') {
    const cp = catalog?.[s.catalogProvider];
    const r = catalogRoute(cp);
    if (!r) throw new Error('Ese proveedor del catálogo no se puede usar desde aquí. Elige otro.');
    return { ...r, model, key, openai: r.base === BASES.openai };
  }
  return { kind: 'chat', base: String(s.baseUrl || 'http://localhost:11434/v1').replace(/\/+$/, ''), model, key };
}

// petición lista para fetch
export function buildRequest(r, { system, user, maxTokens = 8000, stream = true, browser = false }) {
  const headers = { 'content-type': 'application/json' };
  if (r.kind === 'anthropic') {
    if (r.key) headers['x-api-key'] = r.key;
    if (r.key && r.bearer) headers.authorization = 'Bearer ' + r.key;
    headers['anthropic-version'] = '2023-06-01';
    if (browser) headers['anthropic-dangerous-direct-browser-access'] = 'true';
    return { url: r.base + '/messages', init: { method: 'POST', headers, body: JSON.stringify({ model: r.model, max_tokens: maxTokens, stream, system, messages: [{ role: 'user', content: user }] }) } };
  }
  if (r.kind === 'google') {
    if (r.key) headers['x-goog-api-key'] = r.key;
    if (r.key && r.bearer) headers.authorization = 'Bearer ' + r.key;
    const id = String(r.model).replace(/^models\//, '');
    const url = `${r.base}/models/${id}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
    return { url, init: { method: 'POST', headers, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { maxOutputTokens: maxTokens } }) } };
  }
  if (r.key) headers.authorization = 'Bearer ' + r.key;
  if (r.kind === 'responses') {
    return { url: r.base + '/responses', init: { method: 'POST', headers, body: JSON.stringify({ model: r.model, instructions: system, input: user, max_output_tokens: maxTokens, stream }) } };
  }
  const body = { model: r.model, stream, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (r.openai) body.max_completion_tokens = maxTokens; else body.max_tokens = maxTokens;
  return { url: r.base + '/chat/completions', init: { method: 'POST', headers, body: JSON.stringify(body) } };
}

// texto de un trozo de la respuesta en streaming
export function pickDelta(kind, j) {
  if (kind === 'anthropic') return j.type === 'content_block_delta' ? (j.delta?.text || '') : '';
  if (kind === 'google') return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (kind === 'responses') return j.type === 'response.output_text.delta' ? (j.delta || '') : '';
  return j.choices?.[0]?.delta?.content || '';
}
// texto de una respuesta completa (sin streaming)
export function pickFull(kind, j) {
  if (kind === 'anthropic') return (j.content || []).map((c) => c.text || '').join('');
  if (kind === 'google') return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (kind === 'responses') return j.output_text || (j.output || []).flatMap((o) => o.content || []).map((c) => c.text || '').join('');
  return j.choices?.[0]?.message?.content || '';
}
// error dentro del streaming
export function streamError(j) {
  if (j.type === 'error' || j.type === 'response.failed' || (j.error && !j.choices && !j.candidates)) {
    return new Error('La IA respondió con un error: ' + String(j.error?.message || j.response?.error?.message || JSON.stringify(j.error || j)).slice(0, 300));
  }
  return null;
}

// Lee el streaming (Server-Sent Events). La conexión no se corta aunque la respuesta tarde minutos.
export async function readStream(res, kind, onText = null) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', out = '', stop = false;
  const handle = (block) => {
    for (const line of block.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      if (data === '[DONE]') { stop = true; continue; }
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      const err = streamError(j);
      if (err) throw err;
      const t = pickDelta(kind, j);
      if (t) { out += t; onText?.(t, out); }
    }
  };
  while (!stop) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
  }
  if (buf.trim()) handle(buf);
  try { reader.cancel(); } catch { /* nada */ }
  return out;
}

async function errorOf(res) {
  const t = await res.text();
  let msg = t;
  try { const j = JSON.parse(t); msg = j.error?.message || j.message || j.detail || t; } catch { /* texto */ }
  return new Error(`La IA respondió ${res.status}: ${String(msg || '').slice(0, 300)}`);
}

// Llamada completa: devuelve el texto. fetchFn permite usar el fetch de Node (Electron) o el del navegador.
export async function chatWith(fetchFn, s, catalog, { system, user, maxTokens = 8000, browser = false, onText = null, signal = null }) {
  const r = route(s, catalog);
  if (!r.model) throw new Error('Elige un modelo.');
  const { url, init } = buildRequest(r, { system, user, maxTokens, stream: true, browser });
  if (signal) init.signal = signal;
  const res = await fetchFn(url, init);
  if (!res.ok) throw await errorOf(res);
  // algunos servidores ignoran «stream» y devuelven JSON normal
  if ((res.headers.get('content-type') || '').includes('application/json')) return pickFull(r.kind, await res.json());
  return readStream(res, r.kind, onText);
}

const getJson = async (fetchFn, url, headers = {}) => {
  const res = await fetchFn(url, { headers });
  if (!res.ok) throw await errorOf(res);
  return res.json();
};

// Lista de modelos en directo [{ id, name }] (si el proveedor no la da, sale del catálogo)
export async function modelsWith(fetchFn, s, catalog, { browser = false } = {}) {
  const p = s.provider, key = keyFor(s);
  const fromCat = (pid) => Object.entries(catalog?.[pid]?.models || {}).map(([id, m]) => ({ id, name: m.name }));
  if (p === 'anthropic') {
    if (!key) return fromCat('anthropic');
    const h = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
    if (browser) h['anthropic-dangerous-direct-browser-access'] = 'true';
    const j = await getJson(fetchFn, BASES.anthropic + '/models?limit=1000', h);
    return (j.data || []).map((m) => ({ id: m.id, name: m.display_name || m.id }));
  }
  if (p === 'gemini') {
    if (!key) return fromCat('google');
    const all = [];
    let token = '';
    for (let page = 0; page < 10; page++) {
      const j = await getJson(fetchFn, `${BASES.gemini}/models?pageSize=1000${token ? '&pageToken=' + encodeURIComponent(token) : ''}`, { 'x-goog-api-key': key });
      all.push(...(j.models || []));
      token = j.nextPageToken;
      if (!token) break;
    }
    return all.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && !/embedding|aqa|imagen|veo|tts|image-generation/i.test(m.name))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName || m.name }));
  }
  if (p === 'opencode') {
    // la lista de OpenCode es pública: se ve aunque todavía no tengas la clave
    let ids = [];
    try {
      const j = await getJson(fetchFn, OPENCODE_MODELS_URL, key ? { authorization: 'Bearer ' + key } : {});
      ids = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, name: m.name || m.display_name || '' }));
    } catch (e) {
      const c = fromCat('opencode');
      if (!c.length) throw e;
      ids = c;
    }
    const names = catalog?.opencode?.models || {};
    return ids.filter((m) => opencodeKind(m.id)).map((m) => ({ id: m.id, name: names[m.id]?.name || m.name || m.id, free: opencodeFree(m.id) }));
  }
  if (p === 'catalog') {
    const cp = catalog?.[s.catalogProvider];
    const list = fromCat(s.catalogProvider);
    const r = catalogRoute(cp);
    // si el proveedor tiene lista propia (OpenRouter, Groq…), se añaden los modelos que el catálogo aún no tiene
    if (key && r?.kind === 'chat') {
      try {
        const j = await getJson(fetchFn, r.base + '/models', { authorization: 'Bearer ' + key });
        const have = new Set(list.map((m) => m.id));
        for (const m of j.data || j.models || []) { const id = m.id || m.name; if (id && !have.has(id)) list.push({ id, name: m.name || id }); }
      } catch { /* con el catálogo basta */ }
    }
    return list;
  }
  // OpenAI y servidores locales
  const base = p === 'openai' ? BASES.openai : String(s.baseUrl || '').replace(/\/+$/, '');
  if (p === 'openai' && !key) return fromCat('openai');
  const j = await getJson(fetchFn, base + '/models', key ? { authorization: 'Bearer ' + key } : {});
  let list = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, name: m.id || m.name }));
  if (p === 'openai') list = list.filter((m) => /^(gpt|o\d|chatgpt)/i.test(m.id) && !/audio|realtime|transcribe|tts|image|search|embedding/i.test(m.id));
  return list;
}

// Ordena: los más nuevos y potentes arriba
export function sortModels(list, catModels = {}) {
  const score = (m) => {
    const c = catModels[m.id] || {};
    return (c.date ? Date.parse(c.date) || 0 : 0) / 1e9 + (/(opus|pro|max|large|ultra)/i.test(m.id) ? 0.5 : 0);
  };
  return list.slice().sort((a, b) => score(b) - score(a) || b.id.localeCompare(a.id));
}

// Texto corto con los datos del modelo (contexto, precio)
export function modelInfo(m) {
  if (!m) return '';
  const parts = [];
  if (m.ctx) parts.push((m.ctx >= 1e6 ? (m.ctx / 1e6).toFixed(m.ctx % 1e6 ? 1 : 0) + 'M' : Math.round(m.ctx / 1000) + 'k') + ' de contexto');
  if (m.cin != null && m.cout != null) parts.push(m.cin === 0 && m.cout === 0 ? 'gratis' : `$${m.cin} / $${m.cout} por millón (entrada / salida)`);
  if (m.reasoning) parts.push('razona');
  return parts.join(' · ');
}
