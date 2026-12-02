// Editor de interfaz: pantallas (menú, pausa, victoria, derrota, HUD, personalizadas), icono y pantalla de carga
import { UI_ROLES, UI_TYPES, UI_ACTIONS, UI_BINDS, HUD_PARTS, UI_CSS, newElement, newScreen, defaultUI, defaultApp, buildScreen, styleElement, renderIcon } from '../engine/UISystem.js';
import { BUILTIN_SOUNDS } from '../engine/AudioSystem.js';
import { AssetStore } from '../engine/AssetStore.js';
import { uid } from '../engine/utils.js';
import { el, section, row, button, select, slider, text, textarea, color, check, num, clear, hint, listItem, help, searchSelect } from '../ui/ui.js';
import { inspectorTabs } from '../ui/InspectorTabs.js';
import { withBadge } from '../ui/Loading.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = (v) => Math.round(v * 10) / 10;

export class UIEditor {
  constructor(app) {
    this.app = app;
    this.screenId = null;
    this.selId = null;
    this.view = 'screen';      // 'screen' | 'app'
    this.rightTab = 'props';
    this.appTab = 'app';
    this.urls = new Map();     // assetId -> objectURL
  }

  get project() { return this.app.project; }
  get ui() { return (this.project.ui ??= defaultUI(this.project.name)); }
  get appCfg() { return (this.project.app ??= defaultApp(this.project.name)); }
  get screen() { return this.ui.screens.find((s) => s.id === this.screenId) || this.ui.screens[0]; }
  get sel() { return this.screen?.elements.find((e) => e.id === this.selId) || null; }

  activate() {
    this.active = true;
    this.app.center.classList.remove('hidden');
    clear(this.app.overlay);
    if (!document.getElementById('egd-ui-css')) document.head.append(el('style', { id: 'egd-ui-css' }, UI_CSS));
    if (!this.fileInput) {
      this.fileInput = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      this.fileInput.addEventListener('change', async () => {
        const f = this.fileInput.files[0]; this.fileInput.value = '';
        if (f && this.onImage) { const id = await this.importImage(f); this.onImage(id); }
      });
      document.body.append(this.fileInput);
    }
    this.loadImages().then(() => this.renderPanels());
    this.renderPanels();
  }

  deactivate() { this.active = false; this.app.center.classList.add('hidden'); }
  refresh() { if (this.active) this.renderPanels(); }

  // ---------- Imágenes ----------
  pickImage(cb) { this.onImage = cb; this.fileInput.click(); }

  async importImage(f) {
    return withBadge(`Cargando imagen «${f.name}»…`, async () => {
      const buf = await f.arrayBuffer();
      const ext = (f.name.split('.').pop() || 'png').toLowerCase();
      const id = uid('ast');
      await AssetStore.put(id, buf);
      this.project.assets[id] = { name: f.name, ext, size: buf.byteLength };
      this.urls.set(id, URL.createObjectURL(new Blob([buf], { type: ext === 'svg' ? 'image/svg+xml' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext) })));
      return id;
    });
  }

  async loadImages() {
    const ids = new Set([this.appCfg.icon, this.appCfg.splash?.image, this.appCfg.splash?.bgImage]);
    for (const s of this.ui.screens) { ids.add(s.bgImage); for (const e of s.elements) ids.add(e.image); }
    await Promise.all([...ids].filter((id) => id && !this.urls.has(id)).map(async (id) => {
      try {
        const ext = this.project.assets?.[id]?.ext || 'png';
        const buf = await AssetStore.get(id, this.project.assets?.[id]);
        this.urls.set(id, URL.createObjectURL(new Blob([buf], { type: ext === 'svg' ? 'image/svg+xml' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext) })));
      } catch { /* falta la imagen */ }
    }));
  }

  image = (id) => this.urls.get(id) || null;

  // ---------- Paneles ----------
  renderPanels() { this.renderLeft(); this.renderCenter(); this.renderRight(); }

  renderLeft() {
    const L = clear(this.app.left);
    const list = section({ title: '🖼️ Pantallas', collapsible: true, open: true, key: 'ui:screens', badge: this.ui.screens.length }, help("**️ Pantallas**\nSección de configuración: ️ Pantallas.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-pantallas.gif"));
    for (const s of this.ui.screens) {
      list.append(listItem(s.name, {
        icon: { main: '🏠', pause: '⏸', win: '🏆', lose: '💀', hud: '❤', custom: '🗔' }[s.role] || '🗔',
        active: this.view === 'screen' && s === this.screen,
        onClick: () => { this.view = 'screen'; this.screenId = s.id; this.selId = null; this.renderPanels(); },
        extra: el('span', { class: 'hint', style: { margin: 0 } }, UI_ROLES[s.role].split(' (')[0]),
      }));
    }
    const roleSel = select(UI_ROLES, 'custom', () => {});
    list.append(row('Nueva', roleSel, button('+ Añadir', () => {
      const s = newScreen(roleSel.value);
      if (s.role === 'hud') s.bgOpacity = 0;
      this.ui.screens.push(s);
      this.view = 'screen'; this.screenId = s.id; this.selId = null;
      this.app.commit('Nueva pantalla'); this.renderPanels();
    }, 'small primary')));
    L.append(list);
    L.append(section('🎮 Aplicación', help("**Aplicación**\nSección de configuración: Aplicación.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-aplicacion.gif"),
      listItem('Icono y pantalla de carga', { icon: '🚀', active: this.view === 'app', onClick: () => { this.view = 'app'; this.renderPanels(); } })));
    const hud = section({ title: 'HUD integrado (durante el juego)', collapsible: true, open: true, key: 'ui:hud' }, help("**HUD integrado (durante el juego)**\nSección de configuración: HUD integrado (durante el juego).\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-hud-integrado-durante-el-juego.gif"));
    for (const [k, label] of Object.entries(HUD_PARTS)) hud.append(check(this.ui.hud[k] !== false, (v) => { this.ui.hud[k] = v; this.app.commit('HUD'); }, label));
    L.append(hud);
    L.append(section({ title: 'Desde los micro-códigos', collapsible: true, open: false, key: 'ui:api' }, help("**Desde los micro-códigos**\nSección de configuración: Desde los micro-códigos.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-desde-los-micro-codigos.gif"),
      el('pre', { class: 'api-doc', style: { whiteSpace: 'pre-wrap', margin: 0 } },
        "api.ui.show('Tienda')\napi.ui.hide('Tienda')\napi.ui.setText('HUD', 'Puntos', 'Puntos: ' + n)\napi.ui.onClick('Tienda', 'Comprar', () => { … })\napi.hud.hide('crosshair')\napi.pause()")));
  }

  renderCenter() {
    const C = clear(this.app.center);
    if (this.view === 'app') return this.renderAppPreview(C);
    const s = this.screen;
    if (!s) return;
    const add = (type) => button('+ ' + UI_TYPES[type], () => {
      const e = newElement(type, { y: 50 });
      s.elements.push(e); this.selId = e.id;
      this.app.commit('Añadir ' + UI_TYPES[type]); this.renderPanels();
    }, 'small');
    C.append(el('div', { class: 'code-toolbar' },
      el('strong', {}, s.name), el('div', { class: 'spacer' }),
      ...Object.keys(UI_TYPES).map(add),
      button('▶ Probar', () => this.app.play({ screen: s.id }), 'small primary', 'Juega y abre esta pantalla')));
    const wrap = el('div', { class: 'ui-stage-wrap' });
    const stage = el('div', { class: 'ui-stage' + (s.role === 'hud' ? ' hud-bg' : '') });
    const { root, els } = buildScreen(s, { editor: true, image: this.image });
    root.classList.remove('hud');
    stage.append(root);
    this.stage = stage;
    for (const e of s.elements) {
      const d = els.get(e.id);
      if (e.id === this.selId) d.classList.add('ui-sel');
      if (e.visible === false) d.style.opacity = 0.35;
      d.addEventListener('pointerdown', (ev) => this.startDrag(ev, e, d, 'move'));
      if (e.id === this.selId) {
        const h = el('div', { class: 'ui-handle' });
        h.addEventListener('pointerdown', (ev) => this.startDrag(ev, e, d, 'resize'));
        d.append(h);
      }
    }
    root.addEventListener('pointerdown', (ev) => { if (ev.target === root || ev.target.classList.contains('egd-screen-bg')) { this.selId = null; this.renderPanels(); } });
    wrap.append(stage);
    C.append(wrap);
    C.append(el('div', { class: 'hint', style: { padding: '0 12px 10px' } },
      'Arrastra para mover, la esquina para cambiar el tamaño. Las medidas son % de la pantalla, así se ve igual en PC y móvil. Textos: {vida} {vidaMax} {tiempo} {mensaje} {var.nombre} {NombreDelContador}'));
  }

  startDrag(ev, e, d, mode) {
    ev.preventDefault(); ev.stopPropagation();
    if (this.selId !== e.id) { this.selId = e.id; this.renderPanels(); return; }
    const r = this.stage.getBoundingClientRect();
    const sx = ev.clientX, sy = ev.clientY, o = { x: e.x, y: e.y, w: e.w, h: e.h };
    try { d.setPointerCapture(ev.pointerId); } catch { /* evento sintético */ }
    const move = (m) => {
      const dx = (m.clientX - sx) / r.width * 100, dy = (m.clientY - sy) / r.height * 100;
      const snap = m.shiftKey ? (v) => v : (v) => Math.round(v * 2) / 2;
      if (mode === 'move') { e.x = clamp(snap(o.x + dx), 0, 100); e.y = clamp(snap(o.y + dy), 0, 100); }
      else { e.w = clamp(snap(o.w + dx * 2), 1, 100); e.h = clamp(snap(o.h + dy * 2), 1, 100); }
      styleElement(d, e, { editor: true, image: this.image });
      if (!d.querySelector('.ui-handle')) { const h = el('div', { class: 'ui-handle' }); h.addEventListener('pointerdown', (ev2) => this.startDrag(ev2, e, d, 'resize')); d.append(h); }
      d.classList.add('ui-sel');
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (o.x !== e.x || o.y !== e.y || o.w !== e.w || o.h !== e.h) { this.app.commit(mode === 'move' ? 'Mover elemento' : 'Tamaño del elemento'); this.renderRight(); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  renderRight() {
    const R = clear(this.app.right);
    if (this.view === 'app') return this.renderAppSettings(R);
    const s = this.screen, e = this.sel;
    if (!s) return;
    const sounds = (kind) => [['', '— Ninguna —'], ...(kind === 'sfx' ? (this.project.audio?.custom || []).map((c) => [c.name, '🎭 ' + c.name]) : []), ...[...(this.project.sounds || []), ...BUILTIN_SOUNDS].filter((x) => x.kind === kind).map((x) => [x.id, x.name])];
    const screens = this.ui.screens.map((x) => [x.name, x.name]);
    const up = (label, full = false) => { this.app.commit(label); full ? this.renderPanels() : this.renderCenter(); };

    if (e) {
      const hasAction = e.type === 'button' || e.type === 'bar' || e.type === 'text';
      if (hasAction) {
        const tabs = [
          { id: 'props', icon: '⚙️', label: 'Propiedades' },
          { id: 'action', icon: '⚡', label: e.type === 'button' ? 'Al pulsar' : 'Valor', badge: e.type === 'button' ? (e.action && e.action !== 'none' ? 1 : 0) : (e.bind ? 1 : 0) },
        ];
        if (!tabs.some((t) => t.id === this.rightTab)) this.rightTab = 'props';
        R.append(inspectorTabs(tabs, this.rightTab, (id) => { this.rightTab = id; this.renderRight(); }));
      } else {
        this.rightTab = 'props';
      }

      if (this.rightTab === 'props' || !hasAction) {
        const sec = section(`${UI_TYPES[e.type]}: ${e.name}`, help(`**${UI_TYPES[e.type]}: ${e.name}**\nSección de configuración: ${UI_TYPES[e.type]}: ${e.name}.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/ui-ui-types-e-type-e-name.gif"));
        sec.append(row('Nombre', text(e.name, (v) => { e.name = v; up('Renombrar', true); })));
        sec.append(row('Tipo', select(UI_TYPES, e.type, (v) => { e.type = v; up('Tipo', true); })));
        if (e.type !== 'panel' && e.type !== 'image') sec.append(row('Texto', textarea(e.text, (v) => { e.text = v; up('Texto'); }, { rows: 2 })));
        sec.append(row('Posición X/Y %', num(e.x, (v) => { e.x = v; up('Mover'); }, { step: 0.5 }), num(e.y, (v) => { e.y = v; up('Mover'); }, { step: 0.5 })));
        sec.append(row('Ancho/Alto %', num(e.w, (v) => { e.w = v; up('Tamaño'); }, { step: 0.5, min: 1 }), num(e.h, (v) => { e.h = v; up('Tamaño'); }, { step: 0.5, min: 1 })));
        if (e.type !== 'panel' && e.type !== 'image') {
          sec.append(row('Letra', slider(e.fontSize, (v, d) => { e.fontSize = round1(v); if (d) up('Letra'); else this.renderCenter(); }, { min: 1, max: 15, step: 0.1 })));
          sec.append(check(e.bold, (v) => { e.bold = v; up('Negrita'); }, 'Negrita'));
          sec.append(row('Alinear', select({ left: 'Izquierda', center: 'Centro', right: 'Derecha' }, e.align, (v) => { e.align = v; up('Alinear'); })));
          sec.append(row('Color texto', color(e.color, (v) => { e.color = v; up('Color'); })));
        }
        sec.append(row('Fondo', color((e.bg || '#000000').slice(0, 7), (v) => { e.bg = v; up('Color'); }), button('Sin fondo', () => { e.bg = ''; up('Color'); }, 'small')));
        if (e.type === 'bar') sec.append(row('Relleno', color(e.fill, (v) => { e.fill = v; up('Color'); })));
        sec.append(row('Esquinas', slider(e.radius, (v, d) => { e.radius = round1(v); if (d) up('Esquinas'); else this.renderCenter(); }, { min: 0, max: 10, step: 0.1 })));
        sec.append(row('Opacidad', slider(e.opacity ?? 1, (v, d) => { e.opacity = v; if (d) up('Opacidad'); }, { min: 0, max: 1, step: 0.05 })));
        if (e.type === 'image') sec.append(row('Imagen', button(e.image ? 'Cambiar imagen' : 'Elegir imagen', () => this.pickImage((id) => { e.image = id; up('Imagen'); }), 'small')));
        sec.append(check(e.visible !== false, (v) => { e.visible = v; up('Visible'); }, 'Visible al abrir la pantalla'));
        R.append(sec);
      } else {
        if (e.type === 'button') {
          const act = section('Al pulsar', help("**Al pulsar**\nSección de configuración: Al pulsar.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-al-pulsar.gif"));
          act.append(row('Acción', select(UI_ACTIONS, e.action, (v) => { e.action = v; up('Acción', true); })));
          if (['open', 'popup'].includes(e.action)) act.append(row('Pantalla', select([['', '—'], ...screens], e.target, (v) => { e.target = v; up('Destino'); })));
          if (e.action === 'sound') act.append(row('Sonido', searchSelect(sounds('sfx'), e.target || '', (v) => { e.target = v; up('Destino'); })));
          if (e.action === 'music') act.append(row('Música', searchSelect(sounds('music'), e.target || '', (v) => { e.target = v; up('Destino'); })));
          if (e.action === 'message') act.append(row('Mensaje', text(e.target, (v) => { e.target = v; up('Destino'); }, { placeholder: 'comprar' })), hint("En un micro-código: function onMessage(self, msg) { if (msg === 'comprar') { … } }"));
          act.append(hint(`También desde un micro-código: api.ui.onClick('${s.name}', '${e.name}', () => { … })`));
          R.append(act);
        }
        if (e.type === 'bar' || e.type === 'text') {
          const b = section('Mostrar un valor', help("**Mostrar un valor**\nSección de configuración: Mostrar un valor.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-mostrar-un-valor.gif"));
          b.append(row('Valor', select(UI_BINDS, e.bind || '', (v) => { e.bind = v; up('Valor', true); })));
          if (e.bind === 'counter' || e.bind === 'var') b.append(row('Nombre', text(e.bindKey, (v) => { e.bindKey = v; up('Valor'); }, { placeholder: e.bind === 'counter' ? 'Monedas' : 'puntos' })));
          if (e.type === 'bar' && e.bind && e.bind !== 'health') b.append(row('Máximo', num(e.max ?? 100, (v) => { e.max = v; up('Máximo'); }, { step: 1, min: 1 })));
          R.append(b);
        }
      }
      R.append(el('div', { class: 'btn-row' },
        button('⧉ Duplicar', () => { const c = { ...structuredClone(e), id: uid('uie'), name: e.name + ' 2', y: clamp(e.y + 4, 0, 100) }; s.elements.push(c); this.selId = c.id; up('Duplicar', true); }, 'small'),
        button('⬆ Delante', () => { s.elements = s.elements.filter((x) => x !== e).concat(e); up('Orden'); }, 'small'),
        button('✕ Borrar', () => { s.elements = s.elements.filter((x) => x !== e); this.selId = null; up('Borrar elemento', true); }, 'small danger')));
      return;
    }

    const sec = section('Pantalla', help("**Pantalla**\nSección de configuración: Pantalla.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-pantalla.gif"));
    sec.append(row('Nombre', text(s.name, (v) => { s.name = v; up('Renombrar', true); })));
    sec.append(row('Tipo', select(UI_ROLES, s.role, (v) => { s.role = v; s.pauseGame = v !== 'hud'; up('Tipo', true); })));
    if (s.role !== 'hud') {
      sec.append(row('Fondo', color(s.bg, (v) => { s.bg = v; up('Fondo'); })));
      sec.append(row('Oscurecer', slider(s.bgOpacity, (v, d) => { s.bgOpacity = v; if (d) up('Fondo'); else this.renderCenter(); }, { min: 0, max: 1, step: 0.05 })));
      sec.append(row('Imagen', button(s.bgImage ? 'Cambiar' : 'Elegir', () => this.pickImage((id) => { s.bgImage = id; up('Imagen'); }), 'small'), s.bgImage ? button('Quitar', () => { s.bgImage = null; up('Imagen'); }, 'small') : null));
      sec.append(check(s.pauseGame, (v) => { s.pauseGame = v; up('Pausa'); }, 'Pausa el juego mientras está abierta'));
      sec.append(row('Música', searchSelect(sounds('music'), s.music || '', (v) => { s.music = v; up('Música'); })));
    } else sec.append(hint('El HUD se ve siempre por encima del juego. Pon aquí textos, barras o botones (por ejemplo, "Monedas: {Monedas}").'));
    R.append(sec);
    R.append(el('div', { class: 'btn-row' },
      button('⧉ Duplicar pantalla', () => { const c = structuredClone(s); c.id = uid('uis'); c.name += ' 2'; c.elements.forEach((x) => { x.id = uid('uie'); }); if (c.role !== 'hud' && c.role !== 'custom') c.role = 'custom'; this.ui.screens.push(c); this.screenId = c.id; up('Duplicar pantalla', true); }, 'small'),
      button('✕ Borrar pantalla', () => { if (!confirm(`¿Borrar la pantalla «${s.name}»?`)) return; this.ui.screens = this.ui.screens.filter((x) => x !== s); this.screenId = null; up('Borrar pantalla', true); }, 'small danger')));
    R.append(hint('Selecciona un elemento en la vista para editarlo.'));
  }

  // ---------- Icono y splash ----------
  renderAppPreview(C) {
    const a = this.appCfg, sp = a.splash;
    C.append(el('div', { class: 'code-toolbar' }, el('strong', {}, '🚀 Icono y pantalla de carga')));
    const wrap = el('div', { class: 'ui-stage-wrap' });
    const stage = el('div', { class: 'ui-stage' });
    const bgi = sp.bgImage && this.image(sp.bgImage);
    const splash = el('div', { class: 'egd-splash', style: { backgroundColor: sp.bg, backgroundImage: bgi ? `url(${bgi})` : '', backgroundSize: 'cover', backgroundPosition: 'center', color: sp.textColor, position: 'absolute', display: sp.enabled === false ? 'none' : '' } });
    const img = sp.image && this.image(sp.image);
    if (img) splash.append(el('img', { src: img, style: { maxWidth: '44%', maxHeight: '44%' } }));
    if (sp.text) splash.append(el('h1', { style: { fontSize: '7cqh' } }, sp.text));
    if (sp.showBar !== false) splash.append(el('div', { class: 'bar' }, el('i', { style: { width: '60%', background: sp.barColor || '' } })));
    splash.append(el('div', { style: { fontSize: '2.4cqh', opacity: 0.85 } }, sp.showStatus === false ? (sp.loadingText ?? 'Cargando…') : 'Cargando personajes y modelos 3/7…'));
    const tip = String(sp.tips || '').split('\n').map((t) => t.trim()).find(Boolean);
    if (tip) splash.append(el('div', { style: { position: 'absolute', bottom: '6%', left: '8%', right: '8%', textAlign: 'center', fontSize: '2.2cqh', opacity: 0.75, fontStyle: 'italic' } }, '💡 ' + tip));
    stage.style.containerType = 'size';
    stage.append(splash);
    wrap.append(stage);
    const icons = el('div', { class: 'icon-previews' });
    for (const size of [128, 64, 32]) {
      const c = el('canvas', { width: size, height: size, title: size + ' px' });
      renderIcon(a, this.image(a.icon), size).then((src) => { const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0); });
      icons.append(el('div', {}, c, el('span', {}, size + ' px')));
    }
    C.append(wrap, icons);
  }

  renderAppSettings(R) {
    const a = this.appCfg, sp = a.splash;
    const up = (label) => { this.app.commit(label); this.renderCenter(); };
    R.append(inspectorTabs([
      { id: 'app', icon: '📱', label: 'Juego e Icono' },
      { id: 'splash', icon: '🚀', label: 'Carga y Acción' },
    ], this.appTab, (id) => { this.appTab = id; this.renderRight(); }));

    if (this.appTab === 'app') {
      R.append(section('Juego', help("**Juego**\nSección de configuración: Juego.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-juego.gif"),
        row('Título', text(a.title, (v) => { a.title = v; up('Título'); })),
        hint('Nombre de la ventana y de la app en Android.')));
      R.append(section('Icono', help("**Icono**\nSección de configuración: Icono.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-icono.gif"),
        row('Imagen', button(a.icon ? 'Cambiar' : 'Subir imagen', () => this.pickImage((id) => { a.icon = id; up('Icono'); }), 'small'), a.icon ? button('Quitar', () => { a.icon = null; up('Icono'); }, 'small') : null),
        row('Fondo', color(a.iconBg, (v) => { a.iconBg = v; up('Icono'); })),
        row('Emoji/letras', text(a.iconText ?? '', (v) => { a.iconText = v; up('Icono'); }, { placeholder: '🏝️ o EGD' })),
        hint('Recomendado: imagen cuadrada de 512×512 o más para Windows y Android.')));
      return;
    }

    R.append(section({ title: 'Pantalla de carga (splash)', collapsible: true, open: true, key: 'ui:splash' }, help("**Pantalla de carga (splash)**\nSección de configuración: Pantalla de carga (splash).\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-pantalla-de-carga-splash.gif"),
      check(sp.enabled !== false, (v) => { sp.enabled = v; up('Splash'); }, 'Mostrar pantalla de carga'),
      row('Fondo', color(sp.bg, (v) => { sp.bg = v; up('Splash'); })),
      row('Imagen de fondo', button(sp.bgImage ? 'Cambiar' : 'Elegir', () => this.pickImage((id) => { sp.bgImage = id; up('Splash'); }), 'small'), sp.bgImage ? button('Quitar', () => { sp.bgImage = null; up('Splash'); }, 'small') : null),
      row('Imagen', button(sp.image ? 'Cambiar' : 'Elegir (logo)', () => this.pickImage((id) => { sp.image = id; up('Splash'); }), 'small'), sp.image ? button('Quitar', () => { sp.image = null; up('Splash'); }, 'small') : null),
      row('Texto', text(sp.text, (v) => { sp.text = v; up('Splash'); })),
      row('Color texto', color(sp.textColor, (v) => { sp.textColor = v; up('Splash'); })),
      row('Duración mín.', slider(sp.duration, (v, d) => { sp.duration = v; if (d) up('Splash'); }, { min: 0, max: 6, step: 0.5 })),
      check(sp.showBar !== false, (v) => { sp.showBar = v; up('Splash'); }, 'Barra de carga'),
      row('Color barra', color(sp.barColor || sp.textColor, (v) => { sp.barColor = v; up('Splash'); })),
      row('Texto de carga', text(sp.loadingText ?? 'Cargando…', (v) => { sp.loadingText = v; up('Splash'); })),
      check(sp.showStatus !== false, (v) => { sp.showStatus = v; up('Splash'); }, 'Mostrar qué se está cargando (personajes, mundo, gráficos…)'),
      row('Consejos', (() => {
        const t = el('textarea', { rows: 3, placeholder: 'Un consejo por línea; sale uno al azar', style: { width: '100%' } });
        t.value = sp.tips || '';
        t.addEventListener('change', () => { sp.tips = t.value; up('Splash'); });
        return t;
      })()),
      hint('Permanece activa hasta precalentar shaders, mundo y modelos para evitar tirones iniciales.')));

    a.action ??= { shape: 'diamond', color: '#ffffff', textColor: '#ffffff', size: 14, key: 'E', showKey: true, text: 'Entrar', image: null };
    const ac = a.action;
    const prev = el('div', { class: 'action-preview' },
      el('div', { style: { color: ac.textColor, fontSize: ac.size + 'px', fontWeight: 700, marginBottom: '7px' } }, `${ac.text} (Copiloto)`),
      ac.shape === 'none' ? null : el('div', { class: 'dia ' + (ac.image ? 'img' : ac.shape), style: { color: ac.color, ...(ac.image && this.urls.get(ac.image) ? { backgroundImage: `url(${this.urls.get(ac.image)})` } : {}) } }, el('span', {}, ac.showKey && !ac.image ? ac.key : '')));
    R.append(section({ title: '🔷 Indicador de acción', collapsible: true, open: true, key: 'ui:action' }, help("**Indicador de acción**\nSección de configuración: Indicador de acción.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/ui-indicador-de-accion.gif"),
      prev,
      row('Forma', select({ diamond: 'Rombo', circle: 'Círculo', square: 'Cuadrado', none: 'Solo texto' }, ac.shape, (v) => { ac.shape = v; up('Indicador'); this.renderRight(); })),
      row('Texto', text(ac.text, (v) => { ac.text = v; up('Indicador'); this.renderRight(); })),
      row('Color', color(ac.color, (v) => { ac.color = v; up('Indicador'); this.renderRight(); })),
      row('Color texto', color(ac.textColor, (v) => { ac.textColor = v; up('Indicador'); this.renderRight(); })),
      row('Tamaño texto', slider(ac.size, (v, d) => { ac.size = v; if (d) { up('Indicador'); this.renderRight(); } }, { min: 10, max: 28, step: 1 })),
      row('Tecla', text(ac.key, (v) => { ac.key = v.slice(0, 3); up('Indicador'); this.renderRight(); })),
      check(ac.showKey, (v) => { ac.showKey = v; up('Indicador'); this.renderRight(); }, 'Mostrar la tecla dentro del icono'),
      row('Imagen propia', button(ac.image ? 'Cambiar' : 'Subir imagen', () => this.pickImage((id) => { ac.image = id; up('Indicador'); this.renderRight(); }), 'small'), ac.image ? button('Quitar', () => { ac.image = null; up('Indicador'); this.renderRight(); }, 'small') : null),
      hint('Aparece junto a la puerta de cada asiento al acercarte en juego.')));
  }

  onKey(e) {
    if (this.view !== 'screen' || !this.sel || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const s = this.screen, x = this.sel, step = e.shiftKey ? 5 : 0.5;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.code]) { e.preventDefault(); x.x = clamp(x.x + moves[e.code][0], 0, 100); x.y = clamp(x.y + moves[e.code][1], 0, 100); this.app.commit('Mover elemento'); this.renderCenter(); this.renderRight(); }
    if (e.code === 'Delete') { s.elements = s.elements.filter((y) => y !== x); this.selId = null; this.app.commit('Borrar elemento'); this.renderPanels(); }
  }
}
