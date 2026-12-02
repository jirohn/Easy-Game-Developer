// Búsqueda de sonidos y música gratis (licencias libres) en el proceso principal de Electron.
// Fuentes, sin cuenta ni clave:
//  · Openverse (api.openverse.org): reúne Freesound, Jamendo, ccMixter, Wikimedia…
//  · Wikimedia Commons: todo con licencia libre (también para juegos comerciales)
// Si con los filtros no sale nada, se reintenta quitando primero el filtro de tipo y luego el de licencia.
// Cada resultado trae su licencia y su autor para poder citarlo en el juego.

const UA = 'EasyGameDeveloper/0.1 (https://github.com/jirohn/Easy-Game-Developer)';
const MAX_BYTES = 40 * 1024 * 1024;
const AUDIO_EXT = new Set(['mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'aac', 'opus', 'webm']);

const LICENSES = {
  cc0: 'CC0 (dominio público)', pdm: 'Dominio público', by: 'CC BY (cita al autor)', 'by-sa': 'CC BY-SA (cita al autor)',
  'by-nc': 'CC BY-NC (no comercial)', 'by-nd': 'CC BY-ND', 'by-nc-sa': 'CC BY-NC-SA (no comercial)', 'by-nc-nd': 'CC BY-NC-ND (no comercial)',
  sampling: 'Sampling+', 'sampling+': 'Sampling+',
};

function ovNormalize(r) {
  // mejor un formato que el navegador sepa reproducir (mp3/ogg) que el original (a veces AIFF o FLAC enorme)
  const alts = [{ url: r.url, filetype: r.filetype }, ...(r.alt_files || [])].filter((a) => a?.url);
  const best = alts.find((a) => ['mp3', 'ogg'].includes(String(a.filetype || '').toLowerCase())) || alts[0] || {};
  const lic = String(r.license || '').toLowerCase();
  return {
    id: 'ov_' + r.id,
    title: r.title || 'Sin título',
    creator: r.creator || '',
    license: lic,
    licenseName: LICENSES[lic] || (lic ? 'CC ' + lic.toUpperCase() : 'Licencia libre'),
    licenseUrl: r.license_url || '',
    commercial: !/nc/.test(lic),
    attribution: r.attribution || '',
    url: best.url || r.url,
    filetype: String(best.filetype || r.filetype || '').toLowerCase(),
    duration: r.duration ? r.duration / 1000 : 0,
    source: r.source || r.provider || 'openverse',
    landing: r.foreign_landing_url || '',
    category: r.category || '',
  };
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, accept: 'application/json' } });
  if (res.status === 429) throw new Error('Demasiadas búsquedas seguidas: espera un minuto y vuelve a probar.');
  if (!res.ok) throw new Error('El buscador respondió ' + res.status);
  return res.json();
}

async function openverse(q, { kind, page, commercial, useCategory }) {
  const u = new URL('https://api.openverse.org/v1/audio/');
  u.searchParams.set('q', q);
  u.searchParams.set('page_size', '20');
  u.searchParams.set('page', String(Math.max(1, page | 0)));
  if (useCategory && kind === 'sfx') u.searchParams.set('category', 'sound_effect');
  if (useCategory && kind === 'music') u.searchParams.set('category', 'music');
  if (commercial) u.searchParams.set('license_type', 'commercial');
  const j = await getJson(u);
  return { results: (j.results || []).map(ovNormalize), total: j.result_count || 0, pages: j.page_count || 1 };
}

// Wikimedia Commons: archivos de audio (ogg, wav, mp3, flac…)
const stripHtml = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
async function commons(q, { page }) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  const per = 20;
  Object.entries({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `${q} filetype:audio`, gsrnamespace: '6',
    gsrlimit: String(per), gsroffset: String((Math.max(1, page | 0) - 1) * per),
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|ObjectName',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await getJson(u);
  const pages = Object.values(j.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const results = pages.map((p) => {
    const ii = p.imageinfo?.[0] || {}, md = ii.extmetadata || {};
    const lic = stripHtml(md.LicenseShortName?.value) || 'Licencia libre';
    const title = stripHtml(md.ObjectName?.value) || String(p.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '');
    const creator = stripHtml(md.Artist?.value).slice(0, 80);
    const ext = String(ii.url || '').split('.').pop().toLowerCase();
    return {
      id: 'wc_' + p.pageid, title, creator, license: lic.toLowerCase(), licenseName: lic, licenseUrl: stripHtml(md.LicenseUrl?.value),
      commercial: !/nc/i.test(lic), attribution: `«${title}»${creator ? ' de ' + creator : ''} (${lic}), Wikimedia Commons`,
      url: ii.url, filetype: ext, duration: 0, source: 'Wikimedia Commons', landing: ii.descriptionurl || '', category: '',
    };
  }).filter((r) => r.url && AUDIO_EXT.has(r.filetype));
  return { results, total: j.query?.searchinfo?.totalhits || results.length, pages: j.continue ? Math.max(1, page | 0) + 1 : Math.max(1, page | 0) };
}

// kind: 'sfx' | 'music' | 'all' · commercial: solo licencias que permiten vender el juego
async function search(query, { kind = 'all', page = 1, commercial = true } = {}) {
  const q = String(query || '').trim();
  if (!q) return { results: [], total: 0, pages: 1, notes: [] };
  const notes = [];
  // 1) Openverse con todos los filtros → sin el de tipo (muchos sonidos no tienen categoría) → sin el de licencia
  const tries = [
    { useCategory: kind !== 'all', commercial },
    ...(kind !== 'all' ? [{ useCategory: false, commercial, note: 'Sin filtrar por tipo (muchos sonidos no indican si son efecto o música).' }] : []),
    ...(commercial ? [{ useCategory: false, commercial: false, note: 'No había resultados para uso comercial: se muestran también los de uso no comercial (marcados).' }] : []),
  ];
  let ov = { results: [], total: 0, pages: 1 }, ovError = null;
  for (const t of tries) {
    try {
      ov = await openverse(q, { kind, page, ...t });
      if (ov.results.length) { if (t.note) notes.push(t.note); break; }
    } catch (e) { ovError = e; break; }
  }
  // 2) Wikimedia Commons (siempre libre para uso comercial)
  let wc = { results: [], total: 0, pages: 1 }, wcError = null;
  try { wc = await commons(q, { page }); } catch (e) { wcError = e; }
  if (!ov.results.length && !wc.results.length && (ovError || wcError)) throw ovError || wcError;
  if (ovError) notes.push('Openverse no respondió (' + ovError.message + '); solo resultados de Wikimedia Commons.');
  // intercalados: uno de cada fuente
  const results = [];
  for (let i = 0; i < Math.max(ov.results.length, wc.results.length); i++) {
    if (ov.results[i]) results.push(ov.results[i]);
    if (wc.results[i]) results.push(wc.results[i]);
  }
  return { results, total: (ov.total || 0) + (wc.total || 0), pages: Math.max(ov.pages || 1, wc.pages || 1), notes };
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

module.exports = { search, download, openverse, commons };
