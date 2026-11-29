// Llamadas a la IA desde el proceso principal de Electron (sin CORS): Claude, OpenAI, Gemini y servidores locales
const PROVIDERS = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
};

async function json(r) {
  const t = await r.text();
  let j = {};
  try { j = t ? JSON.parse(t) : {}; } catch { j = { raw: t }; }
  if (!r.ok) throw new Error(`La IA respondió ${r.status}: ${(j.error?.message || j.message || t || '').toString().slice(0, 300)}`);
  return j;
}

const keyOf = (s) => (s.keys || {})[s.provider] || '';
const modelOf = (s) => (s.models || {})[s.provider] || '';
const localUrl = (s) => String(s.baseUrl || 'http://localhost:11434/v1').replace(/\/+$/, '');

// Lee una respuesta en streaming (Server-Sent Events). La conexión no queda inactiva aunque la respuesta tarde minutos.
async function readSSE(r, pick) {
  if (!r.ok) await json(r);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', out = '', stop = false;
  const handle = (block) => {
    for (const line of block.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') { if (data === '[DONE]') stop = true; continue; }
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      if (j.type === 'error' || (j.error && !j.choices)) throw new Error('La IA respondió con un error: ' + (j.error?.message || JSON.stringify(j.error)).slice(0, 300));
      out += pick(j) || '';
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

async function chat(s, system, user, maxTokens = 8000) {
  const key = keyOf(s), model = modelOf(s);
  if (s.provider === 'anthropic') {
    const r = await fetch(PROVIDERS.anthropic + '/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, system, messages: [{ role: 'user', content: user }] }),
    });
    return readSSE(r, (j) => (j.type === 'content_block_delta' ? j.delta?.text : ''));
  }
  if (s.provider === 'gemini') {
    const id = model.replace(/^models\//, '');
    const r = await fetch(`${PROVIDERS.gemini}/models/${id}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { maxOutputTokens: maxTokens } }),
    });
    return readSSE(r, (j) => (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(''));
  }
  const base = s.provider === 'openai' ? PROVIDERS.openai : localUrl(s);
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  const body = { model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (s.provider === 'openai') body.max_completion_tokens = maxTokens; else body.max_tokens = maxTokens;
  const r = await fetch(base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body) });
  // algunos servidores locales ignoran "stream" y devuelven JSON normal
  if ((r.headers.get('content-type') || '').includes('application/json')) return (await json(r)).choices?.[0]?.message?.content || '';
  return readSSE(r, (j) => j.choices?.[0]?.delta?.content || '');
}

// Lista de modelos disponibles para la clave configurada: [{ id, name }]
async function models(s) {
  const key = keyOf(s);
  if (s.provider === 'anthropic') {
    const j = await json(await fetch(PROVIDERS.anthropic + '/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } }));
    return (j.data || []).map((m) => ({ id: m.id, name: m.display_name || m.id }));
  }
  if (s.provider === 'gemini') {
    const j = await json(await fetch(PROVIDERS.gemini + '/models?pageSize=200', { headers: { 'x-goog-api-key': key } }));
    return (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName || m.name }));
  }
  const base = s.provider === 'openai' ? PROVIDERS.openai : localUrl(s);
  const headers = key ? { authorization: 'Bearer ' + key } : {};
  const j = await json(await fetch(base + '/models', { headers }));
  let list = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, name: m.id || m.name }));
  if (s.provider === 'openai') list = list.filter((m) => /^(gpt|o\d|chatgpt)/i.test(m.id) && !/audio|realtime|transcribe|tts|image|search|embedding/i.test(m.id));
  return list.sort((a, b) => b.id.localeCompare(a.id));
}

module.exports = { chat, models };
