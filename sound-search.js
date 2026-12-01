// Búsqueda de sonidos y música gratis (licencias libres) en el proceso principal de Electron.
// Fuente: Openverse (api.openverse.org), sin cuenta ni clave: reúne Freesound, Jamendo, Wikimedia Commons…
// Cada resultado trae su licencia y su autor para poder citarlo en el juego.

const UA = 'Mozilla/5.0 (compatible; EasyGameDeveloper/0.1)';
const API = 'https://api.openverse.org/v1/audio/';
const MAX_BYTES = 40 * 1024 * 1024;
const AUDIO_EXT = new Set(['mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'aac', 'opus', 'webm']);

const LICENSES = {
  cc0: 'CC0 (dominio público)', pdm: 'Dominio público', by: 'CC BY (cita al autor)', 'by-sa': 'CC BY-SA (cita al autor)',
  'by-nc': 'CC BY-NC (no comercial)', 'by-nd': 'CC BY-ND', 'by-nc-sa': 'CC BY-NC-SA (no comercial)', 'by-nc-nd': 'CC BY-NC-ND (no comercial)',
  sampling: 'Sampling+', 'sampling+': 'Sampling+',
};

function normalize(r) {
  // mejor un formato que el navegador sepa reproducir (mp3/ogg) que el original (a veces AIFF o FLAC enorme)
  const alts = [{ url: r.url, filetype: r.filetype }, ...(r.alt_files || [])].filter((a) => a?.url);
  const best = alts.find((a) => ['mp3', 'ogg'].includes(String(a.filetype || '').toLowerCase())) || alts[0] || {};
  const lic = String(r.license || '').toLowerCase();
  return {
    id: r.id,
    title: r.title || 'Sin título',
    creator: r.creator || '',
    creatorUrl: r.creator_url || '',
    license: lic,
    licenseName: LICENSES[lic] || (lic ? 'CC ' + lic.toUpperCase() : 'Licencia libre'),
    licenseUrl: r.license_url || '',
    commercial: !/nc/.test(lic),
    attribution: r.attribution || '',
    url: best.url || r.url,
    filetype: String(best.filetype || r.filetype || '').toLowerCase(),
    duration: r.duration ? r.duration / 1000 : 0,
    source: r.source || r.provider || '',
    landing: r.foreign_landing_url || '',
    category: r.category || '',
    tags: (r.tags || []).map((t) => t?.name).filter(Boolean).slice(0, 6),
  };
}

// kind: 'sfx' | 'music' | 'all' · commercial: solo licencias que permiten vender el juego
async function search(query, { kind = 'all', page = 1, commercial = true, short = false } = {}) {
  const q = String(query || '').trim();
  if (!q) return { results: [], total: 0 };
  const u = new URL(API);
  u.searchParams.set('q', q);
  u.searchParams.set('page_size', '20');
  u.searchParams.set('page', String(Math.max(1, page | 0)));
  u.searchParams.set('mature', 'false');
  if (kind === 'sfx') u.searchParams.set('category', 'sound_effect');
  if (kind === 'music') u.searchParams.set('category', 'music');
  if (commercial) u.searchParams.set('license_type', 'commercial');
  if (short) u.searchParams.set('length', 'short,medium');
  const res = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, accept: 'application/json' } });
  if (res.status === 429) throw new Error('Demasiadas búsquedas seguidas: espera un minuto y vuelve a probar.');
  if (!res.ok) throw new Error('El buscador respondió ' + res.status);
  const j = await res.json();
  return { results: (j.results || []).map(normalize), total: j.result_count || 0, pages: j.page_count || 1 };
}

// Descarga el archivo de audio (máx. 40 MB)
async function download(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl)); } catch { throw new Error('La URL no es válida'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Solo se permiten enlaces http o https');
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(90000), headers: { 'user-agent': UA, accept: 'audio/*,*/*' } });
  if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
  if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('El archivo pesa más de 40 MB');
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.byteLength;
    if (size > MAX_BYTES) throw new Error('El archivo pesa más de 40 MB');
    chunks.push(Buffer.from(c));
  }
  const type = String(res.headers.get('content-type') || '').toLowerCase();
  let ext = (url.pathname.split('.').pop() || '').toLowerCase();
  if (!AUDIO_EXT.has(ext)) ext = /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : /flac/.test(type) ? 'flac' : /mp4|m4a|aac/.test(type) ? 'm4a' : 'mp3';
  return { data: new Uint8Array(Buffer.concat(chunks)), ext, size };
}

module.exports = { search, download, normalize };
