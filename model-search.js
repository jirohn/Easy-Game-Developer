// Búsqueda real de modelos 3D gratuitos en el proceso principal de Electron.
// Se hace fuera del renderer para no depender de CORS ni de la política de contenidos.
// Devuelve tarjetas normalizadas con miniatura en data URL (el renderer solo permite img-src data:).

const UA = 'Mozilla/5.0 (compatible; EasyGameDeveloper/0.1)';
const JSON_HEADERS = { 'user-agent': UA, accept: 'application/json,text/plain,*/*' };
const HTML_HEADERS = { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*' };
const IMG_HEADERS = { 'user-agent': UA, accept: 'image/avif,image/webp,image/*,*/*;q=0.8' };

const SITES = {
  sketchfab: { name: 'Sketchfab', icon: '🦊', license: 'Según modelo (CC0 / CC BY…)', format: 'GLB · glTF' },
  poly: { name: 'Poly Pizza', icon: '🍕', license: 'CC0 / CC BY', format: 'GLB' },
  kenney: { name: 'Kenney', icon: '🧰', license: 'CC0', format: 'GLB · FBX · OBJ' },
  quaternius: { name: 'Quaternius', icon: '🧸', license: 'CC0 / QAL', format: 'GLB · FBX' },
  polyhaven: { name: 'Poly Haven', icon: '🏛️', license: 'CC0', format: 'glTF · FBX' },
  khronos: { name: 'Khronos glTF Assets', icon: '🧪', license: 'CC0 / CC BY', format: 'GLB' },
  mixamo: { name: 'Mixamo', icon: '🧍', license: 'Gratis (cuenta Adobe)', format: 'FBX' },
  kaykit: { name: 'KayKit', icon: '🏰', license: 'CC0 (pay what you want)', format: 'GLB · FBX · OBJ' },
};

const strip = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const abs = (url, base) => { try { return new URL(String(url || ''), base).href; } catch { return ''; } };
const words = (q) => String(q || '').toLowerCase().split(/[^a-z0-9áéíóúñ]+/i).filter((w) => w.length > 2);

async function fetchText(url, { json = false, headers = JSON_HEADERS, timeout = 15000 } = {}) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeout), headers });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return json ? res.json() : res.text();
}

// Pasa una imagen remota a data URL para que el renderer pueda mostrarla sin CSP ni CORS.
const MAX_THUMB = 2 * 1024 * 1024;
async function proxyThumb(url) {
  if (!url) return '';
  if (/^data:image\//i.test(url)) return url;
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: IMG_HEADERS });
    if (!res.ok) return '';
    if (Number(res.headers.get('content-length') || 0) > MAX_THUMB) return '';
    const chunks = [];
    let size = 0;
    for await (const c of res.body) {
      size += c.byteLength;
      if (size > MAX_THUMB) return '';
      chunks.push(Buffer.from(c));
    }
    let mime = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    // Algunos CDN sirven las imágenes como binary/octet-stream: nos fiemos de la extensión.
    if (!mime.startsWith('image/')) {
      const ext = (u.pathname.split('.').pop() || '').toLowerCase();
      mime = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', avif: 'image/avif' }[ext] || '';
    }
    if (!mime.startsWith('image/')) return '';
    return `data:${mime};base64,${Buffer.concat(chunks).toString('base64')}`;
  } catch { return ''; }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

const card = (site, id, name, extra = {}) => ({
  id: site + ':' + id,
  name: strip(name) || 'Modelo',
  site: SITES[site].name,
  siteKey: site,
  icon: SITES[site].icon,
  license: SITES[site].license,
  format: SITES[site].format,
  author: '', thumbUrl: '', page: '', download: '', thumb: '',
  ...extra,
});

// ---------- Sketchfab (API pública: no da GLB sin cuenta, abre la ficha) ----------
async function sketchfab(q, n) {
  const url = `https://api.sketchfab.com/v3/search?type=models&count=${Math.min(24, n)}&downloadable=true&q=${encodeURIComponent(q)}`;
  const j = await fetchText(url, { json: true, timeout: 18000 });
  return (j.results || []).map((r) => {
    const imgs = [...(r.thumbnails?.images || [])].sort((a, b) => (a.width || 0) - (b.width || 0));
    const th = imgs.find((x) => (x.width || 0) >= 256) || imgs[imgs.length - 1] || null;
    return card('sketchfab', r.uid, r.name, {
      author: r.user?.displayName || '',
      license: r.license?.label || SITES.sketchfab.license,
      thumbUrl: th?.url || r.thumbnails?.url || '',
      page: r.viewerUrl || `https://sketchfab.com/3d-models/${r.uid}`,
    });
  });
}

// ---------- Poly Pizza (HTML; la miniatura UUID permite derivar el GLB directo) ----------
const PP_RE = /<a href="(\/m\/[A-Za-z0-9_-]+)"><div class="MuiCardMedia-root" title="([^"]*)"[\s\S]{0,900}?<img src="([^"]+)"[^>]*alt="([^"]*)"/g;
async function polypizza(q, n) {
  const html = await fetchText(`https://poly.pizza/search/${encodeURIComponent(q)}`, { headers: HTML_HEADERS, timeout: 18000 });
  const out = [], seen = new Set();
  let m;
  PP_RE.lastIndex = 0;
  while ((m = PP_RE.exec(html)) && out.length < n) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const thumb = m[3].replace(/&amp;/g, '&');
    // en las tarjetas, static.poly.pizza/<uuid>.webp es también <uuid>.glb
    const hit = thumb.match(/^https:\/\/static\.poly\.pizza\/([^/?]+\.(webp|jpg|png))/i);
    const download = hit && !/asset-previews|dp%2F/i.test(thumb)
      ? `https://static.poly.pizza/${hit[1].replace(/\.(webp|jpg|png)$/i, '.glb')}` : '';
    out.push(card('poly', m[1].slice(3), m[2] || m[4], {
      thumbUrl: thumb,
      page: `https://poly.pizza${m[1]}`,
      download,
      license: 'CC0 / CC BY (ver ficha)',
    }));
  }
  return out;
}

// ---------- Kenney (HTML; solo categoría 3D, la descarga pasa por su web) ----------
const KENNEY_RE = /<div class='asset'>\s*<a href='([^']+)'>\s*<div class='cover' style='background-image:url\("([^"]+)"\)'><\/div>\s*<\/a>\s*<h2><a[^>]*>([^<]+)<\/a><\/h2>\s*<span class='bold text-muted'><span><a href='https:\/\/kenney\.nl\/assets\/category:(\dD)/g;
async function kenney(q, n) {
  const html = await fetchText(`https://kenney.nl/assets?search=${encodeURIComponent(q)}`, { headers: HTML_HEADERS, timeout: 18000 });
  const out = [], seen = new Set();
  let m;
  KENNEY_RE.lastIndex = 0;
  while ((m = KENNEY_RE.exec(html)) && out.length < n) {
    if (m[4] !== '3D' || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push(card('kenney', m[1].split('/').filter(Boolean).pop(), m[3], {
      thumbUrl: abs(m[2], 'https://kenney.nl'),
      page: abs(m[1], 'https://kenney.nl'),
    }));
  }
  return out;
}

// ---------- Quaternius (HTML; el buscador de la web es de JS, filtramos aquí) ----------
const Q_RE = /<div class="pack">[\s\S]{0,1400}?<a href="([^"]+)"[^>]*><img[^>]+src="([^"]+)"[^>]*><\/a>[\s\S]{0,500}?<div class="PackText">([\s\S]*?)<\/div>[\s\S]{0,800}?<noscript>([^<]*)<\/noscript>/g;
async function quaternius(q, n) {
  const html = await fetchText(`https://quaternius.com/?s=${encodeURIComponent(q)}`, { headers: HTML_HEADERS, timeout: 18000 });
  const w = words(q), out = [], seen = new Set();
  let m;
  Q_RE.lastIndex = 0;
  while ((m = Q_RE.exec(html)) && out.length < n) {
    const name = strip(m[3]).split(' ').slice(0, 6).join(' ');
    const tags = (m[4] || '').toLowerCase();
    if (w.length && !w.some((x) => (name + ' ' + tags).toLowerCase().includes(x))) continue;
    const page = abs(m[1], 'https://quaternius.com');
    if (seen.has(page)) continue;
    seen.add(page);
    out.push(card('quaternius', page.split('/').filter(Boolean).pop(), name, {
      thumbUrl: abs(m[2], 'https://quaternius.com'),
      page,
      license: /qal/.test(tags) ? 'QAL (ver licencia del pack)' : 'CC0',
      author: 'Quaternius',
    }));
  }
  return out;
}

// ---------- Poly Haven (API JSON; glTF/FBX con texturas separadas → abre la ficha) ----------
async function polyhaven(q, n) {
  const j = await fetchText('https://api.polyhaven.com/assets?t=models', { json: true, timeout: 18000 });
  const w = words(q);
  return Object.entries(j || {}).filter(([id, a]) => {
    if (!w.length) return true;
    const hay = `${id} ${a?.name || ''} ${a?.category || ''} ${(a?.categories || []).join(' ')} ${(a?.tags || []).join(' ')} ${a?.description || ''}`.toLowerCase();
    return w.some((x) => hay.includes(x));
  }).slice(0, n).map(([id, a]) => card('polyhaven', id, a?.name || id, {
    author: Object.keys(a?.authors || {})[0] || '',
    thumbUrl: a?.thumbnail_url || '',
    page: `https://polyhaven.com/a/${encodeURIComponent(id)}`,
  }));
}

// ---------- Khronos glTF Sample Assets (GitHub API; GLB directo + captura) ----------
const pretty = (s) => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ');
async function khronos(q, n) {
  const j = await fetchText('https://api.github.com/repos/KhronosGroup/glTF-Sample-Assets/contents/Models', { json: true, timeout: 18000 });
  const w = words(q);
  const names = (j || []).filter((x) => x.type === 'dir' && (!w.length || w.some((k) => x.name.toLowerCase().includes(k))))
    .slice(0, n).map((x) => x.name);
  return names.map((name) => {
    const base = `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/${name}`;
    return card('khronos', name, pretty(name), {
      thumbUrl: `${base}/screenshot/screenshot.jpg`,
      thumbFallback: `${base}/screenshot/screenshot_large.jpg`,
      page: `https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/${name}`,
      download: `${base}/glTF-Binary/${name}.glb`,
      license: 'CC0 / CC BY (ver LICENSE.md)',
      author: 'Khronos Group',
    });
  });
}

// Enrutado por tipo de modelo: cuando no hay descarga directa, abrimos la web adecuada.
function routed(q) {
  const t = String(q || '').toLowerCase(), out = [];
  if (/(character|person|human|anim|rig|soldier|zombie|personaje|humano|gente|correr|andar|walk|run)/.test(t)) {
    out.push(card('mixamo', 'search', 'Personajes y animaciones (Mixamo)', {
      page: `https://www.mixamo.com/#/?query=${encodeURIComponent(q)}`,
    }));
  }
  if (/(kit|dungeon|castle|city|fantasy|medieval|mazmorra|castillo|ciudad|fantas|pixel)/.test(t)) {
    out.push(card('kaykit', 'search', 'Kits de mazmorras y ciudades (KayKit)', {
      page: 'https://kaykit.itch.io/',
    }));
  }
  return out;
}

// Sin texto: destacados de cada web. Con texto: resultados reales de todas ellas.
async function search(query, opts = {}) {
  const q = String(query || '').trim();
  const n = Math.min(8, Math.max(1, Number(opts?.limit) || (q ? 5 : 2)));
  const jobs = q
    ? [() => sketchfab(q, n), () => polypizza(q, n), () => kenney(q, n), () => quaternius(q, n), () => polyhaven(q, n), () => khronos(q, Math.min(n, 4))]
    : [() => sketchfab('tree', 2), () => polypizza('tree', 2), () => kenney('nature', 2), () => quaternius('character', 2), () => polyhaven('chair', 2), () => khronos('', 3)];
  const labels = ['Sketchfab', 'Poly Pizza', 'Kenney', 'Quaternius', 'Poly Haven', 'Khronos'];
  const settled = await Promise.allSettled(jobs.map((fn) => fn()));
  const errors = [];
  settled.forEach((r, i) => { if (r.status === 'rejected') errors.push(`${labels[i]}: ${r.reason?.message || r.reason}`); });
  let raw = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (q) raw.push(...routed(q));

  const seen = new Set(), picked = [];
  for (const r of raw) {
    const key = r.id || r.site + '|' + r.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(r);
    if (picked.length >= (q ? 34 : 14)) break;
  }
  const thumbs = await mapLimit(picked, 6, async (r) => {
    const t = r.thumbUrl ? await proxyThumb(r.thumbUrl) : '';
    return t || (r.thumbFallback ? proxyThumb(r.thumbFallback) : '');
  });
  picked.forEach((r, i) => { r.thumb = thumbs[i]; delete r.thumbUrl; delete r.thumbFallback; });
  return { results: picked, errors, query: q };
}

module.exports = { search };
