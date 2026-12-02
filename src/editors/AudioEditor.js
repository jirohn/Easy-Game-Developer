// Editor de audio: biblioteca de música y efectos (integrados libres + importados), música del juego y sonidos de eventos
import { AudioEngine, BUILTIN_SOUNDS, SOUND_EVENTS, SOUND_CONDS, SOUND_RULE_WHEN, newSoundRule, newCustomSound, defaultAudio } from '../engine/AudioSystem.js';
import { COND_OPS } from '../engine/AnimRules.js';
import { AssetStore } from '../engine/AssetStore.js';
import { uid } from '../engine/utils.js';
import { el, section, row, button, select, slider, text, clear, hint, help, check, num, searchSelect } from '../ui/ui.js';
import { withLoading } from '../ui/Loading.js';
import { SFX_PRESETS, MUSIC_STYLES, sfxPreset, cleanSfx, renderSfx, composeSong, renderSong, encodeWav, SFX_AI_PROMPT, MUSIC_AI_PROMPT } from '../engine/SoundGen.js';
import { aiChat, aiConfigured, extractJSON } from '../engine/AIService.js';
import { openAISettings } from '../ui/AIDialog.js';
import { makeEntry, saveEntry } from '../engine/Gallery.js';
import { genSfxEleven, genMusicSuno, genMusicEleven, elevenKey, sunoKey, sunoBase, setElevenKey, setSunoKey, setSunoBase } from '../engine/AudioAI.js';

// Búsqueda en Openverse (sonidos y música con licencia libre, sin cuenta). En la app de escritorio va por el
// proceso principal; en el navegador / Android se pide directamente.
const OV_LIC = { cc0: 'CC0 (dominio público)', pdm: 'Dominio público', by: 'CC BY (cita al autor)', 'by-sa': 'CC BY-SA (cita al autor)', 'by-nc': 'CC BY-NC (no comercial)', 'by-nd': 'CC BY-ND', 'by-nc-sa': 'CC BY-NC-SA (no comercial)', 'by-nc-nd': 'CC BY-NC-ND (no comercial)' };
// (en el navegador / Android: la misma lógica que sound-search.js, pedida directamente)
const stripHtml = (x) => String(x || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
async function ovSearch(q, { kind, page, commercial, useCategory }) {
  const u = new URL('https://api.openverse.org/v1/audio/');
  u.searchParams.set('q', q); u.searchParams.set('page_size', '20'); u.searchParams.set('page', String(page || 1));
  if (useCategory && kind === 'sfx') u.searchParams.set('category', 'sound_effect');
  if (useCategory && kind === 'music') u.searchParams.set('category', 'music');
  if (commercial) u.searchParams.set('license_type', 'commercial');
  const res = await fetch(u);
  if (!res.ok) throw new Error('El buscador respondió ' + res.status);
  const j = await res.json();
  return {
    total: j.result_count || 0, pages: j.page_count || 1,
    results: (j.results || []).map((r) => {
      const alts = [{ url: r.url, filetype: r.filetype }, ...(r.alt_files || [])].filter((x) => x?.url);
      const best = alts.find((x) => ['mp3', 'ogg'].includes(String(x.filetype || '').toLowerCase())) || alts[0] || {};
      const lic = String(r.license || '').toLowerCase();
      return { id: 'ov_' + r.id, title: r.title || 'Sin título', creator: r.creator || '', license: lic, licenseName: OV_LIC[lic] || 'CC ' + lic.toUpperCase(), licenseUrl: r.license_url || '', commercial: !/nc/.test(lic), attribution: r.attribution || '', url: best.url || r.url, filetype: String(best.filetype || '').toLowerCase(), duration: r.duration ? r.duration / 1000 : 0, source: r.source || r.provider || 'openverse', landing: r.foreign_landing_url || '' };
    }),
  };
}
async function wcSearch(q, { page }) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `${q} filetype:audio`, gsrnamespace: '6', gsrlimit: '20', gsroffset: String(((page || 1) - 1) * 20), prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|ObjectName' }).forEach(([k, v]) => u.searchParams.set(k, v));
  const res = await fetch(u);
  if (!res.ok) throw new Error('Wikimedia respondió ' + res.status);
  const j = await res.json();
  const results = Object.values(j.query?.pages || {}).sort((x, y) => (x.index || 0) - (y.index || 0)).map((p) => {
    const ii = p.imageinfo?.[0] || {}, md = ii.extmetadata || {}, lic = stripHtml(md.LicenseShortName?.value) || 'Licencia libre';
    const title = stripHtml(md.ObjectName?.value) || String(p.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''), creator = stripHtml(md.Artist?.value).slice(0, 80);
    return { id: 'wc_' + p.pageid, title, creator, license: lic.toLowerCase(), licenseName: lic, licenseUrl: stripHtml(md.LicenseUrl?.value), commercial: !/nc/i.test(lic), attribution: `«${title}»${creator ? ' de ' + creator : ''} (${lic}), Wikimedia Commons`, url: ii.url, filetype: String(ii.url || '').split('.').pop().toLowerCase(), duration: 0, source: 'Wikimedia Commons', landing: ii.descriptionurl || '' };
  }).filter((r) => r.url && ['mp3', 'ogg', 'oga', 'wav', 'flac', 'opus', 'webm', 'm4a'].includes(r.filetype));
  return { results, total: j.query?.searchinfo?.totalhits || results.length, pages: j.continue ? (page || 1) + 1 : (page || 1) };
}
async function searchSounds(query, opts) {
  if (window.egd?.searchSounds) return window.egd.searchSounds(query, opts);
  const { kind = 'all', page = 1, commercial = true } = opts || {};
  const notes = [];
  const tries = [{ useCategory: kind !== 'all', commercial },
    ...(kind !== 'all' ? [{ useCategory: false, commercial, note: 'Sin filtrar por tipo (muchos sonidos no indican si son efecto o música).' }] : []),
    ...(commercial ? [{ useCategory: false, commercial: false, note: 'No había resultados para uso comercial: se muestran también los de uso no comercial (marcados).' }] : [])];
  let ov = { results: [], total: 0, pages: 1 }, ovErr = null;
  for (const t of tries) { try { ov = await ovSearch(query, { kind, page, ...t }); if (ov.results.length) { if (t.note) notes.push(t.note); break; } } catch (e) { ovErr = e; break; } }
  let wc = { results: [], total: 0, pages: 1 }, wcErr = null;
  try { wc = await wcSearch(query, { page }); } catch (e) { wcErr = e; }
  if (!ov.results.length && !wc.results.length && (ovErr || wcErr)) throw ovErr || wcErr;
  if (ovErr) notes.push('Openverse no respondió; solo resultados de Wikimedia Commons.');
  const results = [];
  for (let i = 0; i < Math.max(ov.results.length, wc.results.length); i++) { if (ov.results[i]) results.push(ov.results[i]); if (wc.results[i]) results.push(wc.results[i]); }
  return { results, total: ov.total + wc.total, pages: Math.max(ov.pages, wc.pages), notes };
}
async function downloadSound(url) {
  if (window.egd?.downloadSound) { const r = await window.egd.downloadSound(url); return { buf: r.data.buffer.slice(r.data.byteOffset, r.data.byteOffset + r.data.byteLength), ext: r.ext }; }
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo descargar (' + res.status + ')');
  const ext = (new URL(url).pathname.split('.').pop() || 'mp3').toLowerCase();
  return { buf: await res.arrayBuffer(), ext: ['mp3', 'ogg', 'wav', 'flac', 'm4a'].includes(ext) ? ext : 'mp3' };
}
const fmtDur = (s) => (s >= 60 ? Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0') : s.toFixed(1) + ' s');

const fmt = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');

export class AudioEditor {
  constructor(app) {
    this.app = app; this.scene = null; this.playing = null;
    this.view = 'library';          // library | search | generate
    this.search = { q: '', kind: 'sfx', commercial: true, page: 1, results: [], total: 0, pages: 1, busy: false, error: '' };
    this.cache = new Map();         // url → { buf, ext } (lo ya escuchado no se vuelve a bajar)
    this.generated = [];            // sonidos generados aún sin guardar
    this.genDesc = ''; this.musicDesc = ''; this.musicStyle = 'adventure'; this.musicBars = 16;
    this.sunoInstrumental = true;   // la música de Suno, instrumental por defecto
  }

  get project() { return this.app.project; }
  get audio() { return (this.project.audio ??= defaultAudio()); }

  engine() {
    if (!this._engine) this._engine = new AudioEngine(this.project, (id) => AssetStore.get(id, this.project.assets?.[id]));
    this._engine.project = this.project;
    this._engine.unlock();
    return this._engine;
  }

  activate() {
    this.active = true;
    this.app.center.classList.remove('hidden');
    clear(this.app.overlay);
    if (!this.input) {
      this.input = el('input', { type: 'file', accept: 'audio/*,.mp3,.ogg,.wav,.m4a', multiple: true, style: { display: 'none' } });
      this.input.addEventListener('change', () => { const fs = [...this.input.files]; this.input.value = ''; this.importFiles(fs); });
      document.body.append(this.input);
    }
    this.renderPanels();
  }

  deactivate() { this.active = false; this.stop(); this.app.center.classList.add('hidden'); }
  refresh() { if (this.active) this.renderPanels(); }

  all() { return [...(this.project.sounds || []), ...BUILTIN_SOUNDS]; }

  async preview(s) {
    const eng = this.engine();
    if (this.playing === s.id) { this.stop(); return; }
    this.stop();
    this.playing = s.id;
    this.renderCenter();
    if (s.kind === 'music') {
      this.status('Preparando música…');
      eng.setMusicVolume(this.audio.musicVolume);
      await eng.playMusic(s.id, { fade: 0.3 });
      this.status('');
    } else {
      eng.setSfxVolume(this.audio.sfxVolume);
      await eng.play(s.id, { throttle: 0 });
      setTimeout(() => { if (this.playing === s.id) { this.playing = null; this.renderCenter(); } }, 1200);
    }
  }

  stop() {
    try { this._src?.stop(); } catch { /* ya parado */ }
    this._src = null;
    this._engine?.stopMusic(0.2);
    if (this.playing) { this.playing = null; if (this.active) this.renderCenter(); }
  }

  status(t) { if (this.statusEl) this.statusEl.textContent = t; }

  async importFiles(files) {
    await withLoading('Importando audio', async (L) => {
      this.project.sounds ??= [];
      let n = 0;
      for (const f of files) {
        await L.step(`Leyendo «${f.name}» (${++n}/${files.length})…`, n / files.length);
        const buf = await f.arrayBuffer();
        const ext = (f.name.split('.').pop() || 'mp3').toLowerCase();
        const assetId = uid('ast');
        await AssetStore.put(assetId, buf);
        this.project.assets[assetId] = { name: f.name, ext, size: buf.byteLength };
        let duration = 0;
        try { duration = (await this.engine().ctx.decodeAudioData(buf.slice(0))).duration; } catch { /* formato no soportado */ }
        this.project.sounds.push({ id: uid('snd'), name: f.name.replace(/\.[^.]+$/, ''), kind: duration > 12 ? 'music' : 'sfx', assetId, ext, volume: 1, duration });
      }
      await L.step('Listo', 1);
      this.app.commit('Importar audio');
      this.app.toast(files.length + ' sonido(s) importado(s)');
      this.renderPanels();
    });
  }

  // ---------- Paneles ----------
  renderPanels() { this.renderLeft(); this.renderCenter(); this.renderRight(); }

  renderLeft() {
    const L = clear(this.app.left);
    L.append(section('🎵 Audio', help("**Audio**\nSección de configuración: Audio.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-audio.gif"),
      button('⬆ Importar música o sonidos', () => this.input.click(), 'primary block'),
      hint('Formatos: MP3, OGG, WAV o M4A. Los de más de 12 s se marcan como música (puedes cambiarlo).'),
      hint('Los sonidos y músicas «integrados» los genera el propio motor: son originales y libres de uso (CC0), también en juegos comerciales.')));
    // ---- buscador de sonidos y música gratis ----
    const S = this.search;
    const q = el('input', { type: 'search', placeholder: 'lluvia, explosión, puerta, piano triste…', value: S.q });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { S.q = q.value; S.page = 1; this.runSearch(); } });
    L.append(section('🔎 Buscar sonidos y música gratis', help("**Buscador de sonidos y música gratis**\nBusca entre cientos de miles de sonidos y canciones con licencia libre (Freesound, Jamendo, Wikimedia… a través de Openverse). No hace falta cuenta.\n\n**Cómo usarlo**\n1. Escribe qué buscas (mejor en inglés: *rain*, *explosion*, *door creak*… aunque en español también encuentra).\n2. Pulsa ▶ para escucharlo.\n3. «Añadir» lo guarda en tu proyecto **y en la galería global**, con su autor y licencia.\n\n**Licencias**\nCon «Solo uso comercial» activado solo salen sonidos que puedes usar en un juego que vendas. Algunos piden que cites al autor (CC BY): el autor queda guardado en el sonido."),
      q,
      row('Tipo', select({ sfx: '🔊 Efectos de sonido', music: '🎼 Música', all: 'Todo' }, S.kind, (v) => { S.kind = v; })),
      row('', check(S.commercial, (v) => { S.commercial = v; }, 'Solo los que se pueden usar en juegos comerciales')),
      button('🔎 Buscar', () => { S.q = q.value; S.page = 1; this.runSearch(); }, 'primary block'),
      hint('Lo que añadas se guarda también en la galería global (🎵 Sonidos), para usarlo en otros proyectos.')));
    // ---- generador ----
    const desc = el('textarea', { rows: 2, placeholder: 'Describe el efecto: «disparo de pistola láser con eco», «moneda brillante»…' });
    desc.value = this.genDesc;
    desc.addEventListener('input', () => { this.genDesc = desc.value; });
    const mdesc = el('textarea', { rows: 2, placeholder: 'Describe la música: «tema tranquilo de pueblo con flauta», «persecución tensa»…' });
    mdesc.value = this.musicDesc;
    mdesc.addEventListener('input', () => { this.musicDesc = mdesc.value; });
    L.append(section('✨ Generar sonidos y música', help("**Generador de sonidos y música**\nCrea efectos y canciones nuevos al momento. Todo se sintetiza en tu ordenador: es gratis, sin conexión y el resultado es tuyo (libre de derechos).\n\n**Sin IA**\nPulsa un botón (Salto, Moneda, Láser…) o un estilo de música: cada vez sale una variante distinta.\n\n**Con IA**\nDescribe lo que quieres y pulsa «✨ Con IA». La IA que tengas configurada en EGD diseña la receta del sonido o la partitura y EGD la sintetiza. Sirve cualquier proveedor, también los gratuitos o una IA local (Ollama).\n\n**Guardar**\nEscucha el resultado y pulsa «Añadir»: se guarda en el proyecto y en la galería global."),
      el('div', { class: 'hint', style: { margin: '2px 0' } }, 'Efectos (cada clic, una variante nueva):'),
      el('div', { class: 'grid-buttons' }, Object.entries(SFX_PRESETS).map(([k, v]) => button(v.name, () => this.genSfx(k), 'small'))),
      desc,
      button('✨ Efecto con IA', () => this.genSfxAI(desc.value), 'block'),
      button('🎙 Efecto con ElevenLabs', () => this.genSfxEleven(desc.value), 'block'),
      el('div', { class: 'hint', style: { margin: '8px 0 2px' } }, 'Música en bucle:'),
      el('div', { class: 'hint', style: { margin: '0 0 4px', color: 'var(--ok)' } }, '🎁 Gratis y sin internet ni claves: «🎲 Componer música» (cada clic, una canción nueva) o «✨ Música con IA» si tienes una IA configurada en EGD. ElevenLabs y Suno son opcionales y de pago.'),
      row('Estilo', select(Object.entries(MUSIC_STYLES).map(([k, v]) => [k, v.name]), this.musicStyle, (v) => { this.musicStyle = v; })),
      row('Compases', select([[8, '8 (corta)'], [16, '16'], [32, '32 (larga)']], this.musicBars, (v) => { this.musicBars = +v; })),
      button('🎲 Componer música', () => this.genMusic(), 'block primary'),
      mdesc,
      button('✨ Música con IA', () => this.genMusicAI(mdesc.value), 'block primary'),
      row('', check(this.sunoInstrumental, (v) => { this.sunoInstrumental = v; }, 'Música instrumental (sin voz)')),
      button('🎵 Música con ElevenLabs', () => this.genMusicEleven(mdesc.value), 'block'),
      button('🎵 Música con Suno', () => this.genMusicSuno(mdesc.value), 'block'),
      button('🔑 Claves de audio (ElevenLabs / Suno)', () => this.openAudioKeys(), 'small'),
      hint(aiConfigured() ? 'La IA que tienes en EGD escribe la receta (o ElevenLabs y Suno generan el audio en la nube con su clave).' : 'Para «Con IA», configura antes una IA en ⚙. ElevenLabs y Suno usan su propia clave. Los botones sin IA funcionan siempre.')));
    L.append(section('Desde los micro-códigos', help("**Desde los micro-códigos**\nSección de configuración: Desde los micro-códigos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-desde-los-micro-codigos.gif"),
      el('pre', { class: 'api-doc', style: { whiteSpace: 'pre-wrap', margin: 0 } },
        "api.music.play('Batalla')\napi.music.stop(2)\napi.sound.play('Moneda')\nself.playSound('Golpe')")));
  }

  renderCenter() {
    const C = clear(this.app.center);
    this.statusEl = el('span', { class: 'hint', style: { margin: 0 } });
    const tab = (id, label) => button(label, () => { this.view = id; this.renderCenter(); }, 'small' + (this.view === id ? ' active' : ''));
    C.append(el('div', { class: 'code-toolbar' },
      tab('library', '🎵 Biblioteca'), tab('search', `🔎 Buscar${this.search.results.length ? ' (' + this.search.results.length + ')' : ''}`), tab('generate', `✨ Generados${this.generated.length ? ' (' + this.generated.length + ')' : ''}`),
      el('div', { class: 'spacer' }), this.statusEl, button('■ Parar', () => this.stop(), 'small')));
    if (this.view === 'search') return this.renderSearch(C);
    if (this.view === 'generate') return this.renderGenerated(C);
    const wrap = el('div', { class: 'audio-lib' });
    for (const kind of ['music', 'sfx']) {
      const items = this.all().filter((s) => s.kind === kind);
      wrap.append(el('h3', {}, kind === 'music' ? '🎼 Música' : '🔊 Efectos de sonido'));
      const grid = el('div', { class: 'audio-grid' });
      for (const s of items) {
        const imported = !s.gen && !s.song;
        const isGame = this.audio.music === s.id, isMenu = this.audio.menuMusic === s.id;
        grid.append(el('div', { class: 'audio-card' + (this.playing === s.id ? ' playing' : '') },
          button(this.playing === s.id ? '■' : '▶', () => this.preview(s), 'small play-btn'),
          el('div', { class: 'audio-info' },
            el('b', {}, s.name),
            el('span', {}, imported ? `${s.credit ? '🌐 ' + (s.licenseName || 'Libre') : s.generated ? '✨ Generado' : 'Importado'} · ${fmt(this.project.assets[s.assetId]?.size || 0)}${s.duration ? ' · ' + s.duration.toFixed(1) + ' s' : ''}` : 'Integrado · libre (CC0)'),
            s.credit ? el('span', { class: 'hint', style: { margin: 0, fontSize: '11px' }, title: s.credit }, '© ' + s.credit.slice(0, 70)) : null,
            isGame || isMenu ? el('span', { class: 'tag star' }, isGame ? '♪ Juego' : '♪ Menú') : null),
          kind === 'music' ? button('Usar en el juego', () => { this.audio.music = s.id; this.app.commit('Música del juego'); this.renderPanels(); }, 'small') : null,
          imported ? button('✕', () => this.remove(s), 'small danger', 'Borrar') : null));
      }
      wrap.append(grid);
    }
    C.append(wrap);
  }


  // ---------- Búsqueda ----------
  async runSearch() {
    const S = this.search;
    if (!S.q.trim()) { this.app.toast('Escribe qué sonido buscas'); return; }
    S.busy = true; S.error = ''; this.view = 'search'; this.renderCenter();
    try {
      const r = await searchSounds(S.q.trim(), { kind: S.kind, page: S.page, commercial: S.commercial });
      S.results = r.results; S.total = r.total; S.pages = r.pages || 1; S.notes = r.notes || [];
    } catch (e) {
      S.results = []; S.notes = []; S.error = /failed to fetch|network/i.test(e.message) ? 'No hay conexión con el buscador. Revisa tu conexión a internet.' : String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    }
    S.busy = false;
    this.renderCenter();
  }

  async getRemote(r) {
    if (!this.cache.has(r.url)) this.cache.set(r.url, downloadSound(r.url).catch((e) => { this.cache.delete(r.url); throw e; }));
    return this.cache.get(r.url);
  }

  // escucha un audio (ArrayBuffer o canales ya sintetizados) sin guardarlo
  async playBuffer(key, src) {
    const eng = this.engine();
    if (this.playing === key) { this.stop(); return; }
    this.stop();
    this.playing = key; this.renderCenter();
    try {
      let ab;
      if (src.channels) {
        ab = eng.ctx.createBuffer(src.channels.length, src.channels[0].length, 44100);
        src.channels.forEach((c, i) => ab.copyToChannel(c, i));
      } else ab = await eng.ctx.decodeAudioData(src.buf.slice(0));
      if (this.playing !== key) return;
      const n = eng.ctx.createBufferSource(); n.buffer = ab;
      const g = eng.ctx.createGain(); g.gain.value = 0.9;
      n.connect(g).connect(eng.ctx.destination);
      n.onended = () => { if (this.playing === key) { this.playing = null; this._src = null; this.renderCenter(); } };
      n.start(); this._src = n;
    } catch (e) {
      this.playing = null; this.renderCenter();
      this.app.toast('No se pudo reproducir: ' + (e.message || e));
    }
  }

  renderSearch(C) {
    const S = this.search, wrap = el('div', { class: 'audio-lib' });
    if (S.busy) wrap.append(el('p', { class: 'hint' }, `Buscando «${S.q}»…`));
    else if (S.error) wrap.append(el('p', { class: 'hint', style: { color: '#ff8a7a' } }, S.error));
    else if (!S.results.length) wrap.append(el('p', { class: 'hint' }, S.q ? `No hay resultados para «${S.q}». Prueba con otras palabras (en inglés suele encontrar más: «rain», «door», «sword»…).` : 'Escribe a la izquierda qué sonido o música buscas.'));
    else {
      wrap.append(el('h3', {}, `${S.total.toLocaleString('es')} resultados para «${S.q}» · página ${S.page} de ${S.pages}`));
      for (const n of S.notes || []) wrap.append(el('p', { class: 'hint', style: { margin: '0 0 6px' } }, 'ℹ️ ' + n));
      const grid = el('div', { class: 'audio-grid' });
      for (const r of S.results) {
        const key = 'ov:' + r.id, added = (this.project.sounds || []).some((x) => x.remoteId === r.id);
        grid.append(el('div', { class: 'audio-card' + (this.playing === key ? ' playing' : '') },
          button(this.playing === key ? '■' : '▶', async () => {
            if (this.playing === key) return this.stop();
            this.status('Descargando para escuchar…');
            try { const d = await this.getRemote(r); this.status(''); await this.playBuffer(key, d); } catch (e) { this.status(''); this.app.toast('No se pudo descargar: ' + (e.message || e)); }
          }, 'small play-btn'),
          el('div', { class: 'audio-info' },
            el('b', { title: r.title }, r.title.slice(0, 60)),
            el('span', {}, `${r.creator ? r.creator + ' · ' : ''}${r.duration ? fmtDur(r.duration) + ' · ' : ''}${r.source}`),
            el('span', { class: 'tag' + (r.commercial ? '' : ' warn'), title: r.licenseUrl }, r.licenseName)),
          added ? el('span', { class: 'tag star' }, '✓ Añadido') : button('⬇ Añadir', () => this.addRemote(r), 'small primary', 'Guardar en el proyecto y en la galería global')));
      }
      wrap.append(grid);
      wrap.append(el('div', { class: 'btn-row', style: { marginTop: '10px' } },
        S.page > 1 ? button('← Anteriores', () => { S.page--; this.runSearch(); }, 'small') : null,
        S.page < S.pages ? button('Más resultados →', () => { S.page++; this.runSearch(); }, 'small') : null));
      wrap.append(el('p', { class: 'hint' }, 'Resultados de Openverse (Freesound, Jamendo…) y Wikimedia Commons. Si la licencia es CC BY, cita al autor en los créditos de tu juego: queda guardado en cada sonido.'));
    }
    C.append(wrap);
  }

  // Guarda un audio en el proyecto y en la galería global
  async saveSound({ name, kind, buf, ext, extra = {} }) {
    this.project.sounds ??= [];
    const assetId = uid('ast');
    await AssetStore.put(assetId, buf);
    const clean = String(name || 'Sonido').replace(/[\\/:*?"<>|]/g, '').slice(0, 60).trim() || 'Sonido';
    this.project.assets[assetId] = { name: clean + '.' + ext, ext, size: buf.byteLength };
    let duration = 0;
    try { duration = (await this.engine().ctx.decodeAudioData(buf.slice(0))).duration; } catch { /* formato no soportado */ }
    const snd = { id: uid('snd'), name: clean, kind: kind || (duration > 12 ? 'music' : 'sfx'), assetId, ext, volume: 1, duration, ...extra };
    this.project.sounds.push(snd);
    this.app.commit('Añadir sonido');
    try {
      const entry = makeEntry(this.project, 'sound', snd);
      await saveEntry(entry, (id) => AssetStore.get(id, this.project.assets?.[id]), null, true);
    } catch (e) { console.warn('Galería', e); }
    return snd;
  }

  async addRemote(r) {
    try {
      this.status('Descargando…');
      const d = await this.getRemote(r);
      const kind = this.search.kind === 'music' ? 'music' : this.search.kind === 'sfx' ? 'sfx' : null;
      await this.saveSound({
        name: r.title, kind, buf: d.buf, ext: d.ext,
        extra: { remoteId: r.id, credit: r.attribution || `«${r.title}» de ${r.creator || 'autor desconocido'} (${r.licenseName})`, license: r.license, licenseName: r.licenseName, licenseUrl: r.licenseUrl, sourceUrl: r.landing, creator: r.creator },
      });
      this.status('');
      this.app.toast(`«${r.title.slice(0, 40)}» añadido al proyecto y a la galería`);
      this.renderPanels();
    } catch (e) { this.status(''); this.app.toast('No se pudo añadir: ' + (e.message || e)); }
  }

  // ---------- Generador ----------
  pushGenerated(g) {
    this.generated.unshift(g);
    this.generated = this.generated.slice(0, 24);
    this.view = 'generate';
    this.renderCenter();
    this.playBuffer('gen:' + g.id, g);
  }

  genSfx(kind) {
    const recipe = sfxPreset(kind);
    const ch = renderSfx(recipe);
    const n = this.generated.filter((x) => x.preset === kind).length + 1;
    this.pushGenerated({ id: uid('gen'), name: (SFX_PRESETS[kind]?.name || 'Efecto').replace(/^\S+\s/, '') + ' ' + n, kind: 'sfx', preset: kind, recipe, channels: [ch] });
  }

  genMusic(recipe = null, name = null) {
    const song = recipe || composeSong(this.musicStyle, { bars: this.musicBars });
    this.status('Componiendo…');
    setTimeout(() => {
      const ch = renderSong(song);
      this.status('');
      const st = MUSIC_STYLES[this.musicStyle];
      this.pushGenerated({ id: uid('gen'), name: name || ((st?.name || 'Música').replace(/^\S+\s/, '') + ' ' + (this.generated.filter((x) => x.kind === 'music').length + 1)), kind: 'music', recipe: song, channels: ch });
    }, 30);
  }

  async askAI(system, user, label) {
    if (!aiConfigured()) { this.app.toast('Configura primero una IA (⚙): vale una gratuita o una local'); openAISettings({ onSave: () => this.renderLeft() }); return null; }
    this.status(label);
    try { return extractJSON(await aiChat(system, user, { maxTokens: 6000 })); }
    catch (e) { this.app.toast('La IA no pudo: ' + (e.message || e)); return null; }
    finally { this.status(''); }
  }

  async genSfxAI(desc) {
    desc = String(desc || '').trim();
    if (!desc) { this.app.toast('Describe el efecto que quieres'); return; }
    const j = await this.askAI(SFX_AI_PROMPT, desc, 'La IA está diseñando el sonido…');
    if (!j) return;
    const recipe = cleanSfx(j);
    this.pushGenerated({ id: uid('gen'), name: String(j.name || desc).slice(0, 40), kind: 'sfx', recipe, channels: [renderSfx(recipe)], ai: desc });
  }

  async genMusicAI(desc) {
    desc = String(desc || '').trim();
    if (!desc) { this.app.toast('Describe la música que quieres'); return; }
    const j = await this.askAI(MUSIC_AI_PROMPT, desc + `\\n(${this.musicBars} compases)`, 'La IA está componiendo…');
    if (!j) return;
    this.genMusic(j, String(j.name || desc).slice(0, 40));
  }

  // ---------- Efectos (ElevenLabs) y música (Suno) en la nube ----------
  async _decodeDur(buf) { try { return (await this.engine().ctx.decodeAudioData(buf.slice(0))).duration; } catch { return 0; } }

  async genSfxEleven(desc) {
    desc = String(desc || '').trim();
    if (!desc) { this.app.toast('Describe el efecto que quieres'); return; }
    if (!elevenKey()) { this.openAudioKeys('eleven'); return; }
    let r;
    try {
      await withLoading('🎙 Efecto con ElevenLabs', async (L) => {
        r = await genSfxEleven({ text: desc, onStatus: (t) => L.step(t) });
        await L.step('Descargando el audio…');
      });
      const duration = await this._decodeDur(r.buf);
      this.pushGenerated({ id: uid('gen'), name: String(desc).slice(0, 40), kind: 'sfx', buf: r.buf, ext: r.ext, duration, engine: 'eleven', ai: desc });
    } catch (e) { this.app.toast('No se pudo generar el efecto: ' + (e.message || e)); }
  }

  async genMusicSuno(desc) {
    desc = String(desc || '').trim();
    if (!desc) { this.app.toast('Describe la música que quieres'); return; }
    if (!sunoKey()) { this.openAudioKeys('suno'); return; }
    let r;
    try {
      await withLoading('🎵 Música con Suno', async (L) => {
        r = await genMusicSuno({ prompt: desc, instrumental: this.sunoInstrumental, onStatus: (t) => L.step(t) });
        await L.step('Descargando el audio…');
      });
      const duration = await this._decodeDur(r.buf);
      this.pushGenerated({ id: uid('gen'), name: String(desc).slice(0, 40), kind: 'music', buf: r.buf, ext: r.ext, duration, engine: 'suno', ai: desc });
    } catch (e) { this.app.toast('No se pudo generar la música: ' + (e.message || e)); }
  }

  async genMusicEleven(desc) {
    desc = String(desc || '').trim();
    if (!desc) { this.app.toast('Describe la música que quieres'); return; }
    if (!elevenKey()) { this.openAudioKeys('eleven'); return; }
    let r;
    try {
      await withLoading('🎵 Música con ElevenLabs', async (L) => {
        r = await genMusicEleven({ prompt: desc, instrumental: this.sunoInstrumental, onStatus: (t) => L.step(t) });
        await L.step('Descargando el audio…');
      });
      const duration = await this._decodeDur(r.buf);
      this.pushGenerated({ id: uid('gen'), name: String(desc).slice(0, 40), kind: 'music', buf: r.buf, ext: r.ext, duration, engine: 'eleven', ai: desc });
    } catch (e) { this.app.toast('No se pudo generar la música: ' + (e.message || e)); }
  }

  // Ventana para pegar las claves de ElevenLabs y Suno (se guardan solo en este ordenador)
  openAudioKeys(focus = 'eleven') {
    const open = (url) => { if (window.egd?.openExternal) window.egd.openExternal(url); else window.open(url, '_blank'); };
    const wrap = el('div', { class: 'modal-wrap' });
    const close = () => wrap.remove();
    const eKey = el('input', { type: 'password', class: 'gal-search', value: elevenKey(), placeholder: 'sk_…', style: { width: '100%' } });
    const sKey = el('input', { type: 'password', class: 'gal-search', value: sunoKey(), placeholder: 'Token de Suno…', style: { width: '100%' } });
    const sBase = el('input', { type: 'text', class: 'gal-search', value: sunoBase(), placeholder: 'https://studio-api-prod.suno.com', style: { width: '100%' } });
    wrap.append(el('div', { class: 'modal', style: { width: 'min(520px, 94vw)' } },
      el('h2', {}, '🔑 Claves de audio'),
      el('p', { class: 'hint' }, 'ElevenLabs genera efectos de sonido a partir de una frase; Suno compone música. Las claves se guardan solo en este ordenador y lo generado queda en el proyecto como audio normal (el juego no necesita internet).'),
      el('b', {}, 'ElevenLabs (efectos de sonido)'), eKey,
      el('div', { class: 'hint' }, 'Consíguela en ', el('a', { href: '#', onclick: (e) => { e.preventDefault(); open('https://elevenlabs.io/app/settings/api-keys'); } }, 'elevenlabs.io → Settings → API Keys')),
      el('b', {}, 'Suno (música)'), sKey,
      el('div', { class: 'hint' }, 'Token de la API de Suno. Si usas un proxy compatible (servidor propio, api.suno.work…), cambia también la base de abajo.'),
      el('b', {}, 'Base de Suno'), sBase,
      el('div', { class: 'btn-row', style: { justifyContent: 'flex-end' } },
        button('Cancelar', close, 'small'),
        button('Guardar', () => { setElevenKey(eKey.value); setSunoKey(sKey.value); setSunoBase(sBase.value); close(); this.app.toast?.('🔑 Claves de audio guardadas en este ordenador'); }, 'small primary'))));
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
    document.body.append(wrap);
    setTimeout(() => (focus === 'suno' ? sKey : eKey)?.focus(), 30);
  }

  renderGenerated(C) {
    const wrap = el('div', { class: 'audio-lib' });
    if (!this.generated.length) wrap.append(el('p', { class: 'hint' }, 'Pulsa un efecto o «Componer música» a la izquierda. Cada clic genera una variante nueva; escúchalas y añade las que te gusten.'));
    else {
      wrap.append(el('h3', {}, '✨ Generados (aún sin guardar)'));
      const grid = el('div', { class: 'audio-grid' });
      for (const g of this.generated) {
        const key = 'gen:' + g.id, secs = g.duration ?? (g.channels ? g.channels[0].length / 44100 : 0);
        const name = el('input', { type: 'text', value: g.name, style: { width: '100%' } });
        name.addEventListener('change', () => { g.name = name.value; });
        const srcLabel = g.engine === 'suno' ? ' · 🎵 Suno' : g.engine === 'eleven' ? (g.kind === 'music' ? ' · 🎵 ElevenLabs' : ' · 🎙 ElevenLabs') : g.ai ? ' · ✨ IA' : '';
        grid.append(el('div', { class: 'audio-card' + (this.playing === key ? ' playing' : '') },
          button(this.playing === key ? '■' : '▶', () => this.playBuffer(key, g), 'small play-btn'),
          el('div', { class: 'audio-info' }, name,
            el('span', {}, `${g.kind === 'music' ? '🎼 Música en bucle' : '🔊 Efecto'} · ${fmtDur(secs)}${srcLabel}`)),
          g.saved ? el('span', { class: 'tag star' }, '✓ Añadido') : button('⬇ Añadir', async () => {
            const buf = g.buf || encodeWav(g.channels);
            const ext = g.ext || 'wav';
            await this.saveSound({ name: g.name, kind: g.kind, buf, ext, extra: { generated: true, recipe: g.recipe, ai: g.ai } });
            g.saved = true;
            this.app.toast(`«${g.name}» añadido al proyecto y a la galería`);
            this.renderPanels();
          }, 'small primary', 'Guardar en el proyecto y en la galería global'),
          g.preset ? button('🎲', () => this.genSfx(g.preset), 'small', 'Otra variante') : null));
      }
      wrap.append(grid);
      wrap.append(el('p', { class: 'hint' }, 'Los sonidos generados son tuyos: libres de derechos, también para juegos comerciales.'));
    }
    C.append(wrap);
  }

  remove(s) {
    if (!confirm(`¿Borrar «${s.name}»?`)) return;
    this.project.sounds = this.project.sounds.filter((x) => x !== s);
    delete this.project.assets[s.assetId];
    AssetStore.remove(s.assetId);
    this.app.commit('Borrar sonido');
    this.renderPanels();
  }

  // opciones de sonido para los desplegables con buscador (sonidos propios con nombre arriba)
  soundOptions(kind = null, none = '— Ninguno —') {
    const custom = (this.audio.custom || []).map((c) => [c.name, '🎭 ' + c.name + ' (propio)']);
    const all = this.all().filter((x) => !kind || x.kind === kind).map((x) => [x.id, (x.kind === 'music' ? '🎼 ' : '🔊 ') + x.name + (x.gen || x.song ? '' : ' ★')]);
    return [['', none], ...(kind === 'music' ? [] : custom), ...all];
  }

  renderRight() {
    const R = clear(this.app.right);
    const a = this.audio, all = this.all();
    const playRef = (ref) => { const eng = this.engine(); eng.setSfxVolume(a.sfxVolume); eng.play(ref, { throttle: 0 }); };
    R.append(section('Música', help("**Música**\nLa música del juego y la del menú. Pulsa el desplegable y escribe para buscar."),
      row('Durante el juego', searchSelect(this.soundOptions('music', '— Sin música —'), a.music || '', (v) => { a.music = v; this.app.commit('Música del juego'); this.renderCenter(); })),
      row('En el menú', searchSelect(this.soundOptions('music', '— Sin música —'), a.menuMusic || '', (v) => { a.menuMusic = v; this.app.commit('Música del menú'); this.renderCenter(); })),
      row('Volumen música', slider(a.musicVolume, (v, d) => { a.musicVolume = v; this._engine?.setMusicVolume(v); if (d) this.app.commit('Volumen'); }, { min: 0, max: 1, step: 0.05 })),
      row('Volumen efectos', slider(a.sfxVolume, (v, d) => { a.sfxVolume = v; this._engine?.setSfxVolume(v); if (d) this.app.commit('Volumen'); }, { min: 0, max: 1, step: 0.05 })),
      hint('Cada pantalla de la Interfaz puede tener su propia música (por ejemplo, el menú principal). ★ = tuyo (importado, descargado o generado).')));
    const ev = section('Sonidos automáticos del juego', help("**Sonidos automáticos del juego**\nEl sonido que suena en cada acción del jugador. Pulsa el desplegable y escribe para buscar entre todos tus sonidos."));
    for (const [k, label] of Object.entries(SOUND_EVENTS)) {
      ev.append(row(label, searchSelect(this.soundOptions(null), a.events[k] || '', (v) => { a.events[k] = v; this.app.commit('Sonido de evento'); }),
        button('▶', () => { const id = a.events[k]; if (id) playRef(id); }, 'small')));
    }
    R.append(ev);

    // ---- sonidos propios con nombre (como las animaciones extra) ----
    a.custom ??= [];
    const cs = section(`🎭 Sonidos propios (${a.custom.length})`, help("**Sonidos propios**\nCrea un sonido con nombre (por ejemplo «jadeo», «alarma», «risa_malvada») con una o varias variantes. Cada vez que suene se elige una (al azar o por turno).\n\n**Cómo se usan**\n- Desde un micro-código: `api.sound.play('jadeo')` o `self.playSound('jadeo')`.\n- Desde las reglas de «Sonidos por condiciones».\n- En cualquier desplegable de sonidos aparecen arriba con 🎭."));
    a.custom.forEach((c, i) => {
      const vars = el('div', { class: 'btn-row', style: { flexWrap: 'wrap' } },
        ...(c.sounds || []).map((ref, j) => el('span', { class: 'btn-row', style: { gap: '2px' } },
          searchSelect(this.soundOptions('sfx').filter(([v]) => v !== c.name), ref, (v) => { if (v) c.sounds[j] = v; else c.sounds.splice(j, 1); this.app.commit('Variante de sonido'); this.renderRight(); }),
          button('✕', () => { c.sounds.splice(j, 1); this.app.commit('Quitar variante'); this.renderRight(); }, 'small danger'))),
        button('+ variante', () => { c.sounds.push(''); this.renderRight(); }, 'small'));
      cs.append(el('div', { class: 'mat-row' },
        row('Nombre', text(c.name, (v) => { c.name = v.trim().replace(/\s+/g, '_') || 'sonido'; this.app.commit('Nombre del sonido'); this.renderRight(); }), button('▶', () => playRef(c.name), 'small', 'Escuchar (una variante)')),
        row('Variantes', vars),
        row('', check(c.random !== false, (v) => { c.random = v; this.app.commit('Variantes al azar'); }, '🔀 Al azar (si no, por turno)')),
        row('Volumen', slider(c.volume ?? 1, (v, d) => { c.volume = v; if (d) this.app.commit('Volumen'); }, { min: 0, max: 2, step: 0.05 })),
        el('code', { class: 'hint' }, `api.sound.play('${c.name}')`),
        button('🗑 Quitar', () => { a.custom.splice(i, 1); this.app.commit('Quitar sonido propio'); this.renderRight(); }, 'small danger')));
    });
    cs.append(button('+ Sonido propio', () => { const n = 'sonido_' + (a.custom.length + 1); a.custom.push(newCustomSound({ name: n, sounds: [''] })); this.app.commit('Sonido propio'); this.renderRight(); }, 'small primary'));
    R.append(cs);

    // ---- reglas: sonidos por condiciones (como las reglas de animación) ----
    a.rules ??= [];
    const rs = section(`⚡ Sonidos por condiciones (${a.rules.length})`, help("**Sonidos por condiciones**\nComo las reglas de animación, pero con sonidos. Ejemplos:\n- **Al hacer algo**: «Saltar · cuando vida < 30 → jadeo» (sustituye al sonido normal de saltar).\n- **Al empezar a cumplirse**: «En el agua → chapuzón» (suena una vez al entrar).\n- **Mientras se cumpla**: «Vida < 25 → latido» o «Corriendo → respiración»: suena en bucle y se apaga suave cuando deja de cumplirse.\n\n«Esperar» evita que se repita demasiado seguido. En las cinemáticas no suenan."));
    a.rules.forEach((r, i) => {
      const cond = (r.cond ??= { kind: 'health', op: '<', value: 30 });
      const numeric = cond.kind === 'health';
      rs.append(el('div', { class: 'mat-row' },
        row('Cuándo', select(SOUND_RULE_WHEN, r.when || 'event', (v) => { r.when = v; this.app.commit('Regla de sonido'); this.renderRight(); })),
        r.when === 'event' ? row('Al', select(Object.entries(SOUND_EVENTS), r.event || 'jump', (v) => { r.event = v; this.app.commit('Regla de sonido'); })) : null,
        row(r.when === 'event' ? 'Si' : 'Condición', select(SOUND_CONDS, cond.kind || 'always', (v) => { cond.kind = v; this.app.commit('Regla de sonido'); this.renderRight(); }),
          numeric ? select(COND_OPS, cond.op || '<', (v) => { cond.op = v; this.app.commit('Regla de sonido'); }) : null,
          numeric ? num(cond.value ?? 30, (v) => { cond.value = v; this.app.commit('Regla de sonido'); }, { step: 1, min: 0 }) : null),
        row('Sonido', searchSelect(this.soundOptions(null), r.sound || '', (v) => { r.sound = v; this.app.commit('Regla de sonido'); }), button('▶', () => r.sound && playRef(r.sound), 'small')),
        r.when === 'event' ? row('', check(r.replace !== false, (v) => { r.replace = v; this.app.commit('Regla de sonido'); }, 'Sustituye al sonido normal')) : null,
        row('Volumen', slider(r.volume ?? 1, (v, d) => { r.volume = v; if (d) this.app.commit('Volumen'); }, { min: 0, max: 2, step: 0.05 })),
        r.when !== 'while' ? row('Esperar (s)', num(r.cooldown || 0, (v) => { r.cooldown = Math.max(0, v); this.app.commit('Regla de sonido'); }, { step: 0.5, min: 0 })) : null,
        button('🗑 Quitar regla', () => { a.rules.splice(i, 1); this.app.commit('Quitar regla'); this.renderRight(); }, 'small danger')));
    });
    rs.append(el('div', { class: 'btn-row' },
      button('+ Al hacer algo', () => { a.rules.push(newSoundRule({ when: 'event' })); this.app.commit('Regla de sonido'); this.renderRight(); }, 'small primary'),
      button('+ Al empezar', () => { a.rules.push(newSoundRule({ when: 'start', cond: { kind: 'swimming' } })); this.app.commit('Regla de sonido'); this.renderRight(); }, 'small'),
      button('+ Mientras', () => { a.rules.push(newSoundRule({ when: 'while', cond: { kind: 'health', op: '<', value: 25 } })); this.app.commit('Regla de sonido'); this.renderRight(); }, 'small')));
    R.append(rs);
    const imp = (this.project.sounds || []);
    if (imp.length) {
      const sec = section('Sonidos importados', help("**Sonidos importados**\nSección de configuración: Sonidos importados.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-sonidos-importados.gif"));
      for (const s of imp) {
        sec.append(row('', text(s.name, (v) => { s.name = v; this.app.commit('Renombrar sonido'); this.renderCenter(); })),
          select({ music: 'Música', sfx: 'Efecto' }, s.kind, (v) => { s.kind = v; this.app.commit('Tipo de sonido'); this.renderPanels(); }));
        sec.append(row('Volumen', slider(s.volume ?? 1, (v, d) => { s.volume = v; if (d) this.app.commit('Volumen'); }, { min: 0, max: 2, step: 0.05 })));
      }
      R.append(sec);
    }
  }

  onKey() {}
}
