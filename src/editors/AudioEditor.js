// Editor de audio: biblioteca de música y efectos (integrados libres + importados), música del juego y sonidos de eventos
import { AudioEngine, BUILTIN_SOUNDS, SOUND_EVENTS, defaultAudio } from '../engine/AudioSystem.js';
import { AssetStore } from '../engine/AssetStore.js';
import { uid } from '../engine/utils.js';
import { el, section, row, button, select, slider, text, clear, hint, help } from '../ui/ui.js';
import { withLoading } from '../ui/Loading.js';

const fmt = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');

export class AudioEditor {
  constructor(app) { this.app = app; this.scene = null; this.playing = null; }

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
    L.append(section('Música y sonidos libres en internet', help("**Música y sonidos libres en internet**\nSección de configuración: Música y sonidos libres en internet.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-musica-y-sonidos-libres-en-internet.gif"),
      el('ul', { class: 'hint', style: { paddingLeft: '18px', margin: '4px 0' } },
        el('li', {}, 'OpenGameArt.org (filtra por licencia CC0)'),
        el('li', {}, 'Kenney.nl → Audio (CC0)'),
        el('li', {}, 'Freesound.org (revisa la licencia de cada sonido)'),
        el('li', {}, 'Pixabay → Música / Efectos')),
      hint('Revisa siempre la licencia y, si lo pide, cita al autor en tu juego.')));
    L.append(section('Desde los micro-códigos', help("**Desde los micro-códigos**\nSección de configuración: Desde los micro-códigos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-desde-los-micro-codigos.gif"),
      el('pre', { class: 'api-doc', style: { whiteSpace: 'pre-wrap', margin: 0 } },
        "api.music.play('Batalla')\napi.music.stop(2)\napi.sound.play('Moneda')\nself.playSound('Golpe')")));
  }

  renderCenter() {
    const C = clear(this.app.center);
    this.statusEl = el('span', { class: 'hint', style: { margin: 0 } });
    C.append(el('div', { class: 'code-toolbar' }, el('strong', {}, '🎵 Biblioteca de audio'), el('div', { class: 'spacer' }), this.statusEl, button('■ Parar', () => this.stop(), 'small')));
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
            el('span', {}, imported ? `Importado · ${fmt(this.project.assets[s.assetId]?.size || 0)}${s.duration ? ' · ' + s.duration.toFixed(1) + ' s' : ''}` : 'Integrado · libre (CC0)'),
            isGame || isMenu ? el('span', { class: 'tag star' }, isGame ? '♪ Juego' : '♪ Menú') : null),
          kind === 'music' ? button('Usar en el juego', () => { this.audio.music = s.id; this.app.commit('Música del juego'); this.renderPanels(); }, 'small') : null,
          imported ? button('✕', () => this.remove(s), 'small danger', 'Borrar') : null));
      }
      wrap.append(grid);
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

  renderRight() {
    const R = clear(this.app.right);
    const a = this.audio, all = this.all();
    const music = [['', '— Sin música —'], ...all.filter((s) => s.kind === 'music').map((s) => [s.id, s.name])];
    const sfx = [['', '— Ninguno —'], ...all.filter((s) => s.kind === 'sfx').map((s) => [s.id, s.name])];
    R.append(section('Música', help("**Música**\nSección de configuración: Música.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-musica.gif"),
      row('Durante el juego', select(music, a.music, (v) => { a.music = v; this.app.commit('Música del juego'); this.renderCenter(); })),
      row('En el menú', select(music, a.menuMusic, (v) => { a.menuMusic = v; this.app.commit('Música del menú'); this.renderCenter(); })),
      row('Volumen música', slider(a.musicVolume, (v, d) => { a.musicVolume = v; this._engine?.setMusicVolume(v); if (d) this.app.commit('Volumen'); }, { min: 0, max: 1, step: 0.05 })),
      row('Volumen efectos', slider(a.sfxVolume, (v, d) => { a.sfxVolume = v; this._engine?.setSfxVolume(v); if (d) this.app.commit('Volumen'); }, { min: 0, max: 1, step: 0.05 })),
      hint('Cada pantalla de la Interfaz puede tener su propia música (por ejemplo, el menú principal).')));
    const ev = section('Sonidos automáticos del juego', help("**Sonidos automáticos del juego**\nSección de configuración: Sonidos automáticos del juego.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/audio-sonidos-automaticos-del-juego.gif"));
    for (const [k, label] of Object.entries(SOUND_EVENTS)) {
      ev.append(row(label, select(sfx, a.events[k] || '', (v) => { a.events[k] = v; this.app.commit('Sonido de evento'); }),
        button('▶', () => { const id = a.events[k]; const s = all.find((x) => x.id === id); if (s) this.preview(s); }, 'small')));
    }
    R.append(ev);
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
