// Historia: cinemáticas, misiones, capítulos (niveles), gatillos (eventos → condiciones → acciones),
// progreso guardable, relaciones entre personajes, diálogos con opciones, marcadores y ruido (sigilo).
// Todo se define en project.story (JSON) y también se controla desde los micro-códigos (api.story, api.cinematic, api.noise).
import * as THREE from 'three';
import { ScriptInstance } from './ScriptSystem.js';

import { TimelinePlayer, migrateTimeline } from './CinematicTimeline.js';
import { WEATHER_FIELDS } from './WeatherSystem.js';
const V = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k, t) => (k === 'linear' ? t : k === 'in' ? t * t : k === 'out' ? 1 - (1 - t) * (1 - t) : t * t * (3 - 2 * t));
const low = (s) => String(s ?? '').toLowerCase();
// "Pirado*" = empieza por "Pirado"; sin asterisco = igual (sin mayúsculas)
const match = (pattern, value) => {
  if (pattern === undefined || pattern === null || pattern === '' || pattern === '*') return true;
  if (Array.isArray(pattern)) return pattern.some((p) => match(p, value));
  const p = low(pattern), v = low(value);
  return p.endsWith('*') ? v.startsWith(p.slice(0, -1)) : p === v;
};

// ---------- Catálogo (lo usan el editor y la IA) ----------
export const STORY_EVENTS = {
  start: 'Empieza la partida',
  chapterStart: 'Empieza un capítulo {chapter}',
  storyEnd: 'No hay más capítulos',
  questStart: 'Empieza una misión {quest}',
  questComplete: 'Se completa una misión {quest}',
  questFail: 'Se falla una misión {quest}',
  objective: 'Se cumple un objetivo {quest, objective}',
  cinematicStart: 'Empieza una cinemática {id}',
  cinematicEnd: 'Termina una cinemática {id}',
  pickup: 'Recoges un objeto {item, qty}',
  interact: 'Pulsas E en algo {name}',
  enter: 'Entras en una zona/objeto {zone}',
  exit: 'Sales de una zona/objeto {zone}',
  death: 'Muere o se rompe algo {name, type}',
  counter: 'Cambia un contador {name, value, delta}',
  flag: 'Cambia una marca {flag, value}',
  relation: 'Cambia una relación {a, b, value, delta}',
  mark: 'Marcas algo con los prismáticos {name}',
  craft: 'Fabricas o cocinas algo {item}',
  repair: 'Reparas o reconstruyes algo {name}',
  hour: 'Cambia la hora {hour}',
  night: 'Anochece',
  day: 'Amanece',
  weather: 'Cambia el clima {type, value}',
  lightning: 'Cae un rayo',
  dialogChoice: 'Eliges una opción en un diálogo {speaker, index, text}',
  timer: 'Cada X segundos (gatillo con "every")',
  '*': 'Cualquier evento (también los tuyos: api.story.emit("miEvento", datos))',
};

export const STORY_ACTIONS = {
  cinematic: '{ do: "cinematic", id }',
  dialog: '{ do: "dialog", speaker, text | lines: [{ text, sound? }], options: [{ text, actions: [] }], sound? }  (cada línea puede llevar su voz "sound")',
  say: '{ do: "say", speaker, text, secs, sound? }  subtítulo con voz',
  title: '{ do: "title", text, sub, secs }',
  toast: '{ do: "toast", text, secs }',
  startQuest: '{ do: "startQuest", id }', completeQuest: '{ do: "completeQuest", id }', failQuest: '{ do: "failQuest", id }',
  progress: '{ do: "progress", quest, objective, amount }',
  setFlag: '{ do: "setFlag", flag, value }', addCounter: '{ do: "addCounter", name, value }', setCounter: '{ do: "setCounter", name, value }',
  giveItem: '{ do: "giveItem", item, qty }', removeItem: '{ do: "removeItem", item, qty }',
  heal: '{ do: "heal", amount }', damage: '{ do: "damage", amount }', teleport: '{ do: "teleport", to: [x,y,z] | "Nombre" }',
  anim: '{ do: "anim", target: "player" | "Nombre", name: "idle" | "saludar" …, once: true }  reproduce una animación',
  spawn: '{ do: "spawn", def: { type, ... } }', show: '{ do: "show", target }', hide: '{ do: "hide", target }', destroy: '{ do: "destroy", target }',
  message: '{ do: "message", target, msg, data }  (onMessage)', broadcast: '{ do: "broadcast", msg, data }', emit: '{ do: "emit", event, data }',
  enableTrigger: '{ do: "enableTrigger", id }', disableTrigger: '{ do: "disableTrigger", id }',
  chapter: '{ do: "chapter", id }', nextChapter: '{ do: "nextChapter" }  (alias: nextLevel)',
  relation: '{ do: "relation", a, b?, value }  suma', music: '{ do: "music", name }  (null para parar)', sound: '{ do: "sound", name }',
  time: '{ do: "time", hour }', dayCycle: '{ do: "dayCycle", on, minutes }',
  weather: '{ do: "weather", preset: "tormenta" | "lluvia" | "nublado" | "soleado" | "huracan" | "niebla", secs }  (o rain, puddles, clouds, wind, lightning, haze, sun, secs)',
  lightning: '{ do: "lightning" }  rayo inmediato (flash + trueno)',
  mark: '{ do: "mark", target, label }', unmark: '{ do: "unmark", target }',
  script: '{ do: "script", code }  JS con api, story, data', runScript: '{ do: "runScript", script, target?, hook: "onTrigger", params }',
  wait: '{ do: "wait", secs }', if: '{ do: "if", cond: [...], then: [...], else: [...] }', random: '{ do: "random", options: [[...], [...]] }',
  win: '{ do: "win", text }', lose: '{ do: "lose", text }', save: '{ do: "save" }',
};

export const STORY_STEPS = {
  camera: '{ type: "camera", from, to, lookFrom, look, duration, ease: smooth|linear|in|out }  (puntos: [x,y,z], "player", "Nombre" o { at: "Nombre", offset: [x,y,z] })',
  orbit: '{ type: "orbit", around, radius, height, from: grados, to: grados, duration }',
  say: '{ type: "say", speaker, text, duration?, sound? }  (Espacio/E/clic para pasar)',
  choice: '{ type: "choice", speaker, text, options: [{ text, actions }] }',
  title: '{ type: "title", text, sub, duration }',
  fade: '{ type: "fade", to: 0..1, duration, color }',
  wait: '{ type: "wait", duration }',
  actor: '{ type: "actor", target, moveTo, speed, anim, look, teleport, duration }',
  letterbox: '{ type: "letterbox", on }',
  shake: '{ type: "shake", strength, duration }',
  sound: '{ type: "sound", name }', music: '{ type: "music", name }',
  action: '{ type: "action", actions: [...] }',
  // cualquier paso con  wait: false  no espera: sigue con el siguiente a la vez (p. ej. cámara + subtítulos)
};

export function defaultStory() {
  return {
    enabled: true, startChapter: '', autosave: false, showTracker: true,
    stealth: { enabled: false, walk: 4, run: 14, shot: 35, melee: 6, meter: true },
    flags: {}, relations: {}, chapters: [], quests: [], cinematics: [], triggers: [],
  };
}

export function migrateStory(s) {
  const d = defaultStory();
  s = { ...d, ...(s || {}) };
  s.stealth = { ...d.stealth, ...(s.stealth || {}) };
  for (const k of ['chapters', 'quests', 'cinematics', 'triggers']) if (!Array.isArray(s[k])) s[k] = [];
  s.flags ??= {}; s.relations ??= {};
  s.quests.forEach((q) => { q.objectives ??= []; q.reward ??= {}; });
  s.cinematics.forEach((c) => { c.steps ??= []; if (c.timeline) c.timeline = migrateTimeline(c.timeline); });
  s.triggers.forEach((t) => { t.actions ??= []; t.conditions ??= []; });
  return s;
}

const CSS = `
.egd-story{position:absolute;inset:0;pointer-events:none;font-family:system-ui,Segoe UI,sans-serif;color:#fff;z-index:6}
.egd-lb{position:absolute;left:0;right:0;height:0;background:#000;transition:height .5s}
.egd-lb.t{top:0}.egd-lb.b{bottom:0}
.egd-story.cine .egd-lb{height:11vh}
.egd-hud:has(.egd-story.cine)>:not(.egd-story),.egd-play:has(.egd-story.cine) .egd-crosshair{visibility:hidden}
.egd-fade{position:absolute;inset:0;background:#000;opacity:0}
.egd-sub{position:absolute;left:50%;bottom:14vh;transform:translateX(-50%);max-width:min(860px,90vw);text-align:center;display:none;text-shadow:0 2px 6px #000;font-size:20px;line-height:1.35}
.egd-sub b{color:#ffd34d;display:block;font-size:15px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:2px}
.egd-story.cine .egd-sub{bottom:13vh}
.egd-dlg{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);width:min(760px,94vw);background:rgba(12,14,18,.88);border:1px solid rgba(255,211,77,.5);border-radius:12px;padding:14px 18px;display:none;pointer-events:auto}
.egd-dlg .who{color:#ffd34d;font-weight:700;margin-bottom:4px;font-size:15px}
.egd-dlg .txt{font-size:17px;line-height:1.4}
.egd-dlg .opts{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.egd-dlg .opts button{text-align:left;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:8px 12px;font-size:15px;cursor:pointer}
.egd-dlg .opts button:hover,.egd-dlg .opts button.sel{background:rgba(255,211,77,.25);border-color:#ffd34d}
.egd-dlg .more{position:absolute;right:14px;bottom:8px;font-size:12px;opacity:.6}
.egd-title{position:absolute;left:0;right:0;top:36%;text-align:center;opacity:0;transition:opacity .8s}
.egd-title h1{font-size:46px;margin:0;letter-spacing:.08em;text-shadow:0 3px 12px #000}
.egd-title p{font-size:18px;margin:6px 0 0;opacity:.85;text-shadow:0 2px 6px #000}
.egd-skip{position:absolute;right:18px;bottom:calc(11vh + 10px);font-size:12px;opacity:.7;display:none;pointer-events:auto;background:rgba(0,0,0,.4);border:1px solid rgba(255,255,255,.3);color:#fff;border-radius:6px;padding:4px 10px}
.egd-story.cine .egd-skip{display:block}
.egd-quests{position:absolute;left:18px;top:70px;width:270px;display:flex;flex-direction:column;gap:8px}
.egd-quest{background:rgba(0,0,0,.45);border-left:3px solid #ffd34d;border-radius:6px;padding:7px 10px;font-size:13px}
.egd-quest b{display:block;color:#ffd34d;font-size:14px;margin-bottom:3px}
.egd-quest .o{opacity:.9}.egd-quest .o.ok{opacity:.55;text-decoration:line-through}
.egd-story.cine .egd-quests,.egd-story.cine .egd-noise{display:none}
.egd-mk{position:absolute;transform:translate(-50%,-100%);text-align:center;font-size:12px;text-shadow:0 1px 3px #000;white-space:nowrap}
.egd-mk i{display:block;width:14px;height:14px;margin:0 auto 2px;transform:rotate(45deg);border:2px solid currentColor;background:rgba(0,0,0,.35)}
.egd-mk.edge{opacity:.85}.egd-mk.edge i{animation:egdMkPulse 1s ease-in-out infinite}
@keyframes egdMkPulse{0%,100%{transform:rotate(45deg) scale(1)}50%{transform:rotate(45deg) scale(1.35)}}
.egd-noise{position:absolute;left:50%;bottom:92px;transform:translateX(-50%);width:120px;height:6px;background:rgba(0,0,0,.45);border-radius:4px;overflow:hidden;display:none}
.egd-noise i{display:block;height:100%;width:0;background:#7ad37a;transition:width .15s,background .15s}
.egd-noise span{position:absolute;left:0;right:0;top:-16px;text-align:center;font-size:11px;opacity:.75}
@media (max-width:820px){.egd-quests{top:40px;left:10px;width:200px}.egd-quest{font-size:11px}.egd-title h1{font-size:30px}.egd-sub{font-size:16px}.egd-dlg .txt{font-size:15px}}
`;

export class StorySystem {
  constructor(game) {
    this.game = game;
    this.def = migrateStory(game.project.story);
    this.enabled = this.def.enabled !== false;
    this.flags = { ...this.def.flags };
    this.relations = { ...this.def.relations };
    this.quests = {};          // id -> { state, progress: {objId: n}, step }
    this.chapter = '';
    this.disabled = new Set(this.def.triggers.filter((t) => t.enabled === false).map((t) => t.id));
    this.fired = new Set();
    this.lastFire = {};
    this.listeners = [];
    this.markers = [];
    this.noises = [];
    this.cin = null;           // cinemática en curso
    this.dlg = null;           // diálogo en curso
    this.queue = [];           // cinemáticas pendientes
    this._timerAcc = {};
    this._hour = null;
    this._night = null;
    this.playerNoise = 0;
    this._buildDom();
  }

  get blocking() { return !!(this.cin?.lock || this.dlg); }

  // ---------- DOM ----------
  _buildDom() {
    if (typeof document === 'undefined') return;
    if (!document.getElementById('egd-story-css')) {
      const st = document.createElement('style');
      st.id = 'egd-story-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const r = document.createElement('div');
    r.className = 'egd-story';
    r.innerHTML = `<div class="egd-mks"></div><div class="egd-quests"></div><div class="egd-noise"><span>ruido</span><i></i></div>
      <div class="egd-lb t"></div><div class="egd-lb b"></div><div class="egd-sub"></div>
      <div class="egd-title"><h1></h1><p></p></div><div class="egd-dlg"><div class="who"></div><div class="txt"></div><div class="opts"></div><div class="more"></div></div>
      <button class="egd-skip">Intro: saltar ⏭</button><div class="egd-fade"></div>`;
    const hud = this.game.root?.querySelector('.egd-hud') || this.game.root;
    const ui = hud?.querySelector('.egd-ui');
    if (ui) hud.insertBefore(r, ui); else hud?.appendChild(r);
    const q = (s) => r.querySelector(s);
    this.dom = { root: r, mks: q('.egd-mks'), quests: q('.egd-quests'), noise: q('.egd-noise'), noiseBar: q('.egd-noise i'), sub: q('.egd-sub'), title: q('.egd-title'), titleH: q('.egd-title h1'), titleP: q('.egd-title p'), dlg: q('.egd-dlg'), who: q('.egd-dlg .who'), txt: q('.egd-dlg .txt'), opts: q('.egd-dlg .opts'), more: q('.egd-dlg .more'), skip: q('.egd-skip'), fade: q('.egd-fade') };
    this.dom.skip.onclick = () => this.skipCinematic();
    this.dom.dlg.addEventListener('click', (e) => { if (e.target === this.dom.dlg || e.target.closest('.txt')) this._advanceDialog(); });
    if (this.def.showTracker === false) this.dom.quests.style.display = 'none';
  }

  // ---------- API para los micro-códigos ----------
  extendApi(api) {
    const S = this, game = this.game;
    api.story = {
      emit: (ev, data) => S.emit(ev, data),
      on: (ev, fn) => { S.listeners.push({ ev, fn }); return () => { S.listeners = S.listeners.filter((l) => l.fn !== fn); }; },
      flag: (n) => S.flags[n],
      setFlag: (n, v = true) => S.setFlag(n, v),
      get flags() { return S.flags; },
      quest: (id) => S.questInfo(id),
      startQuest: (id) => S.startQuest(id),
      completeQuest: (id) => S.completeQuest(id),
      failQuest: (id) => S.failQuest(id),
      progress: (q, o, n = 1) => S.progress(q, o, n),
      isActive: (id) => S.quests[id]?.state === 'active',
      isDone: (id) => S.quests[id]?.state === 'done',
      get activeQuests() { return Object.keys(S.quests).filter((k) => S.quests[k].state === 'active'); },
      cinematic: (id) => S.playCinematic(id),
      dialog: (o) => S.dialog(o),
      get dialogOpen() { return !!S.dlg; },
      get cinematicPlaying() { return !!S.cin; },
      say: (speaker, text, secs) => S.say(speaker, text, secs),
      title: (text, sub, secs) => S.title(text, sub, secs),
      get chapter() { return S.chapter; },
      setChapter: (id) => S.setChapter(id),
      nextChapter: () => S.nextChapter(),
      nextLevel: () => S.nextChapter(),
      relation: (a, b) => S.relation(a, b),
      addRelation: (a, b, d) => (typeof b === 'number' ? S.addRelation(a, null, b) : S.addRelation(a, b, d)),
      mark: (t, label, o) => S.mark(t, label, o),
      unmark: (t) => S.unmark(t),
      run: (actions, data) => S.run(actions, data),
      check: (cond, data) => S.check(cond, data),
      save: () => S.save(),
      load: () => S.load(),
      hasSave: () => S.hasSave(),
      clearSave: () => { try { localStorage.removeItem(S._saveKey()); } catch { /* nada */ } },
    };
    api.cinematic = {
      play: (id) => S.playCinematic(id),
      stop: () => S.skipCinematic(true),
      get playing() { return !!S.cin; },
    };
    api.noise = {
      emit: (pos, radius = 10, kind = 'ruido') => S.noise(pos, radius, kind),
      heard: (who, hearing = 1) => S.heard(who, hearing),
      get player() { return S.playerNoise; },
    };
    // objetos cercanos: api.near(pos, radio, { type: 'build', name: 'Pirado*', alive: true })
    api.near = (pos, radius = 5, f = {}) => {
      const p = pos?.isVector3 ? pos : pos?.position || game.p.pos;
      return game.handles
        .filter((h) => !h.destroyed && (!f.type || match(f.type, h.type)) && (!f.name || match(f.name, h.name)) && (!f.alive || h.health > 0) && h !== f.not)
        .map((h) => ({ h, d: h.type === 'build' || h.type === 'primitive' ? h.getBox().distanceToPoint(p) : h.position.distanceTo(p) }))
        .filter((x) => x.d <= radius).sort((a, b) => a.d - b.d).map((x) => x.h);
    };
    api.nearest = (pos, radius, f) => api.near(pos, radius, f)[0] || null;
    this.api = api;
  }

  // ---------- Arranque y bucle ----------
  start() {
    if (!this.enabled) return;
    this.def.quests.filter((q) => q.autoStart && !q.chapter).forEach((q) => this.startQuest(q.id, { silent: true }));
    const test = this.game.opts?.testCinematic;
    if (test) { this.playCinematic(test); return; }
    if (this.game.opts?.loadSave && this.load()) { this.emit('start', { loaded: true }); return; }
    const first = this.game.opts?.startChapter || this.def.startChapter || this.def.chapters[0]?.id;
    this.emit('start', {});
    if (first) this.setChapter(first);
  }

  update(dt) {
    if (!this.enabled) return;
    const game = this.game;
    if (this.blocking) {
      game.keys.clear();
      if (game.touchMove) { game.touchMove.x = 0; game.touchMove.y = 0; }
      game.touchJump = false;
      game.aiming = false;
    }
    if (!this.cin && this.queue.length) this._beginCinematic(this.queue.shift());
    this._updateCinematic(dt);
    // gatillos por tiempo
    for (const t of this.def.triggers) {
      if (t.on !== 'timer' || this.disabled.has(t.id) || (t.once && this.fired.has(t.id))) continue;
      this._timerAcc[t.id] = (this._timerAcc[t.id] || 0) + dt;
      if (this._timerAcc[t.id] >= (t.every || 10)) { this._timerAcc[t.id] = 0; this._fire(t, { every: t.every }); }
    }
    // hora / noche
    const env = game.env;
    if (env) {
      const h = Math.floor(env.time ?? 12);
      if (this._hour !== null && h !== this._hour) this.emit('hour', { hour: h });
      this._hour = h;
      const n = (env.nightK ?? 0) > 0.5;
      if (this._night !== null && n !== this._night) this.emit(n ? 'night' : 'day', {});
      this._night = n;
    }
    // objetivos que se comprueban solos (contadores, marcas, objetos)
    this._checkPassive();
    // ruido del jugador (sigilo)
    this._updateNoise(dt);
  }

  // dibuja marcadores, rastreador de misiones… (siempre, también en pausa)
  render() {
    if (!this.dom || !this.enabled) return;
    this._renderMarkers();
  }

  cameraOverride(camera) {
    const c = this.cin;
    if (!c || !c.cam) return false;
    camera.position.copy(c.cam.pos);
    // objetivo de la cámara (zoom) de la línea de tiempo
    if (c.cam.fov && camera.fov !== c.cam.fov) { c.fov0 ??= camera.fov; camera.fov = c.cam.fov; camera.updateProjectionMatrix(); }
    if (c.shake > 0) { camera.position.x += (Math.random() - 0.5) * c.shake; camera.position.y += (Math.random() - 0.5) * c.shake; }
    camera.lookAt(c.cam.look);
    return true;
  }

  // después de las animaciones: IK de manos, pies y mirada de la línea de tiempo
  lateUpdate() { this.cin?.timeline?.late(); }

  // teclas: devuelve true si la historia se queda con la tecla
  onKey(e) {
    if (e.code === 'Escape' || e.code === 'KeyP') return false;
    if (this.dlg) {
      const d = this.dlg;
      if (performance.now() - d.opened < 180) return true;
      if (d.options?.length) {
        const m = /^(Digit|Numpad)([1-9])$/.exec(e.code);
        if (m) { const i = +m[2] - 1; if (i < d.options.length) this._choose(i); return true; }
        if (e.code === 'ArrowDown' || e.code === 'KeyS') { d.sel = (d.sel + 1) % d.options.length; this._renderOpts(); return true; }
        if (e.code === 'ArrowUp' || e.code === 'KeyW') { d.sel = (d.sel - 1 + d.options.length) % d.options.length; this._renderOpts(); return true; }
        if (['Enter', 'KeyE', 'Space'].includes(e.code)) { this._choose(d.sel); return true; }
        return true;
      }
      if (['Enter', 'KeyE', 'Space', 'NumpadEnter'].includes(e.code)) { this._advanceDialog(); return true; }
      return true;
    }
    if (this.cin) {
      if (e.code === 'Enter' && this.cin.def.skippable !== false) { this.skipCinematic(); return true; }
      if (['Space', 'KeyE'].includes(e.code) && this.cin.waitingSay) { this.cin.waitingSay.done = true; return true; }
      return !!this.cin.lock;
    }
    return false;
  }

  // ---------- Eventos y gatillos ----------
  emit(ev, data = {}) {
    if (!this.enabled) return;
    if (this._depth > 20) return;   // evita bucles infinitos de gatillos
    this._depth = (this._depth || 0) + 1;
    try {
      this._questEvent(ev, data);
      for (const t of this.def.triggers) {
        if (t.on !== ev && t.on !== '*') continue;
        if (t.on === 'timer') continue;
        if (t.filter && !Object.entries(t.filter).every(([k, v]) => match(v, data?.[k]))) continue;
        this._fire(t, data, ev);
      }
      for (const l of this.listeners.slice()) if (l.ev === ev || l.ev === '*') { try { l.fn(data, ev); } catch (e) { this.game.log.error('[historia] ' + e.message); } }
      for (const h of this.game.handles) if (!h.destroyed && h.hasHook?.('onStory')) h.scripts.forEach((s) => s.call('onStory', h, ev, data));
    } finally { this._depth--; }
  }

  _fire(t, data, ev) {
    if (this.disabled.has(t.id)) return;
    if ((t.once ?? true) && this.fired.has(t.id)) return;
    const now = this.game.time || 0;
    if (t.cooldown && now - (this.lastFire[t.id] ?? -1e9) < t.cooldown) return;
    if (!this.check(t.conditions, data)) return;
    this.fired.add(t.id);
    this.lastFire[t.id] = now;
    this.run(t.actions, { ...data, event: ev, trigger: t.id });
  }

  enableTrigger(id, on = true) { if (on) { this.disabled.delete(id); this.fired.delete(id); } else this.disabled.add(id); }

  // ---------- Condiciones ----------
  check(cond, data = {}) {
    if (!cond) return true;
    if (Array.isArray(cond)) return cond.every((c) => this.check(c, data));
    const c = cond, g = this.game, num = (v) => {
      if (c.gte !== undefined && !(v >= c.gte)) return false;
      if (c.gt !== undefined && !(v > c.gt)) return false;
      if (c.lte !== undefined && !(v <= c.lte)) return false;
      if (c.lt !== undefined && !(v < c.lt)) return false;
      if (c.eq !== undefined && !(v === c.eq)) return false;
      return true;
    };
    if (c.all) return c.all.every((x) => this.check(x, data));
    if (c.any) return c.any.some((x) => this.check(x, data));
    if (c.not) return !this.check(c.not, data);
    if (c.flag !== undefined) return (c.is === undefined ? !!this.flags[c.flag] : this.flags[c.flag] === c.is);
    if (c.notFlag !== undefined) return !this.flags[c.notFlag];
    if (c.counter !== undefined) return num(g.counters[c.counter] || 0);
    if (c.var !== undefined) return c.is !== undefined ? g.vars[c.var] === c.is : num(+g.vars[c.var] || 0);
    if (c.quest !== undefined) return (this.quests[c.quest]?.state || 'inactive') === (c.state || 'done');
    if (c.chapter !== undefined) return this.chapter === c.chapter;
    if (c.relation !== undefined) return num(this.relation(c.relation, c.with));
    if (c.item !== undefined) return !!g.playerHandle?.hasItem(c.item, c.qty || 1);
    if (c.night !== undefined) return ((g.env?.nightK ?? 0) > 0.5) === !!c.night;
    if (c.weather !== undefined) {
      const v = g.weather?.level(c.weather) ?? 0;
      return ['gte', 'gt', 'lte', 'lt', 'eq'].some((k) => c[k] !== undefined) ? num(v) : v > 0;
    }
    if (c.hourBetween) { const h = g.env?.time ?? 12, [a, b] = c.hourBetween; return a <= b ? h >= a && h < b : h >= a || h < b; }
    if (c.health !== undefined || c.playerHealth) return num(g.p?.health ?? 0);
    if (c.random !== undefined) return Math.random() < c.random;
    if (c.data) return Object.entries(c.data).every(([k, v]) => match(v, data?.[k]));
    if (c.code) { try { return !!new Function('api', 'story', 'data', c.code)(this.api, this.api.story, data); } catch (e) { this.game.log.error('[historia] condición: ' + e.message); return false; } }
    return true;
  }

  // ---------- Acciones ----------
  async run(actions, data = {}) {
    if (!actions) return;
    const list = Array.isArray(actions) ? actions : [actions];
    for (const a of list) {
      if (this.game.disposed) return;
      if (!a) continue;
      try {
        if (a.delay) await this.sleep(a.delay);
        if (a.if && !this.check(a.if, data)) continue;
        const r = this._action(a, data);
        if (r && typeof r.then === 'function' && a.await !== false) await r;
      } catch (e) { this.game.log.error(`[historia] acción "${a.do}": ${e.message}`); }
    }
  }

  sleep(secs) { return new Promise((res) => this.game.timers.push({ t: +secs || 0, fn: res })); }

  _find(ref) {
    if (!ref) return null;
    if (ref === 'player') return this.game.playerHandle;
    if (typeof ref === 'object') return ref;
    return this.api.find(ref) || this.api.findById(ref);
  }

  _point(p, fallback) {
    if (p === undefined || p === null) return fallback ? fallback.clone() : new V();
    if (p.isVector3) return p.clone();
    if (Array.isArray(p)) return new V(+p[0] || 0, +p[1] || 0, +p[2] || 0);
    if (typeof p === 'string') p = { at: p };
    const h = this._find(p.at);
    const base = h ? h.position.clone() : new V();
    if (p.offset) {
      const o = new V().fromArray(p.offset);
      // offset relativo a hacia dónde mira el objeto si se pide
      if (p.local && h?.object) o.applyEuler(new THREE.Euler(0, h === this.game.playerHandle ? this.game.p.facing : h.object.rotation.y, 0));
      base.add(o);
    }
    if (p.y !== undefined) base.y += p.y;
    return base;
  }

  _action(a, data) {
    const g = this.game, api = this.api;
    switch (a.do) {
      case 'cinematic': return this.playCinematic(a.id);
      case 'dialog': return this.dialog(a);
      case 'say': if (a.sound) this.voice(a.sound); return this.say(a.speaker, a.text, a.secs);
      case 'title': return this.title(a.text, a.sub, a.secs);
      case 'toast': g.toast(String(a.text ?? ''), a.secs); return null;
      case 'startQuest': this.startQuest(a.id); return null;
      case 'completeQuest': this.completeQuest(a.id); return null;
      case 'failQuest': this.failQuest(a.id); return null;
      case 'progress': this.progress(a.quest, a.objective, a.amount ?? 1); return null;
      case 'setFlag': this.setFlag(a.flag, a.value ?? true); return null;
      case 'toggleFlag': this.setFlag(a.flag, !this.flags[a.flag]); return null;
      case 'addCounter': api.addCounter(a.name, a.value ?? 1); return null;
      case 'setCounter': api.setCounter(a.name, a.value ?? 0); return null;
      case 'giveItem': g.giveItem(a.item, a.qty || 1); if (a.toast !== false) g.toast('Has obtenido: ' + a.item + ((a.qty || 1) > 1 ? ' x' + a.qty : '')); return null;
      case 'removeItem': g.removeItem(a.item, a.qty || 1); return null;
      case 'heal': g.playerHandle.heal(a.amount ?? 25); return null;
      case 'damage': g.damagePlayer(a.amount ?? 10); return null;
      case 'teleport': { const p = this._point(a.to); g.playerHandle.teleport(p.x, p.y, p.z); return null; }
      case 'anim': {
        const h = this._find(a.target) || g.playerHandle;
        if (a.name) {
          if (a.once !== false) h.playOnce?.(a.name);
          else h.play?.(a.name);
        }
        return null;
      }
      case 'spawn': return g.spawn(a.def || {});
      case 'show': case 'hide': api.findAll(a.target).forEach((h) => { h.setVisible(a.do === 'show'); if (a.collide !== undefined) h.collidable = !!a.collide; }); return null;
      case 'destroy': api.findAll(a.target).forEach((h) => h.destroy()); return null;
      case 'message': api.findAll(a.target).forEach((h) => h.scripts.forEach((s) => s.call('onMessage', h, a.msg, a.data ?? data, null))); return null;
      case 'broadcast': api.broadcast(a.msg, a.data ?? data); return null;
      case 'emit': this.emit(a.event, a.data ?? {}); return null;
      case 'enableTrigger': this.enableTrigger(a.id, true); return null;
      case 'disableTrigger': this.enableTrigger(a.id, false); return null;
      case 'chapter': this.setChapter(a.id); return null;
      case 'nextChapter': case 'nextLevel': this.nextChapter(); return null;
      case 'relation': this.addRelation(a.a, a.b || null, a.value ?? 0, a.toast); return null;
      case 'music': if (a.name) api.music.play(a.name, { fade: a.fade ?? 1.5 }); else api.music.stop(a.fade ?? 1.5); return null;
      case 'sound': api.sound.play(a.name, a); return null;
      case 'time': api.world.setTime(a.hour ?? 12); return null;
      case 'dayCycle': api.world.setDayCycle(a.on !== false, a.minutes); return null;
      case 'weather': {
        const secs = a.secs ?? a.seconds ?? 2;
        if (a.preset) api.weather?.preset(a.preset, secs);
        else {
          const patch = {};
          for (const k of WEATHER_FIELDS) if (a[k] !== undefined) patch[k] = a[k];
          if (a.rainType !== undefined) patch.rainType = a.rainType;
          if (Object.keys(patch).length) api.weather?.set(patch, secs);
        }
        return null;
      }
      case 'lightning': api.weather?.strike(); return null;
      case 'mark': this.mark(a.target, a.label, a); return null;
      case 'unmark': this.unmark(a.target); return null;
      case 'script': return new Function('api', 'story', 'data', a.code || '')(api, api.story, data);
      case 'runScript': {
        const def = g.findScript(a.script);
        if (!def) { g.log.warn('[historia] micro-código no encontrado: ' + a.script); return null; }
        const target = this._find(a.target) || g.playerHandle;
        const inst = new ScriptInstance(def, target, api, a.params || {}, g.log);
        inst.call('onStart', target);
        return inst.call(a.hook || 'onTrigger', target, data);
      }
      case 'wait': return this.sleep(a.secs ?? a.duration ?? 1);
      case 'if': return this.run(this.check(a.cond, data) ? a.then : a.else, data);
      case 'random': { const o = a.options || []; return o.length ? this.run(o[Math.floor(Math.random() * o.length)], data) : null; }
      case 'win': api.win(a.text); return null;
      case 'lose': api.lose(a.text); return null;
      case 'save': this.save(); if (a.toast !== false) g.toast('Partida guardada'); return null;
      case 'log': g.log.log('[historia] ' + (a.text ?? JSON.stringify(data))); return null;
      default: g.log.warn('[historia] acción desconocida: ' + a.do); return null;
    }
  }

  // ---------- Marcas (flags) ----------
  setFlag(n, v = true) {
    if (this.flags[n] === v) return;
    this.flags[n] = v;
    this.emit('flag', { flag: n, value: v });
  }

  // ---------- Capítulos / niveles ----------
  setChapter(id) {
    const ch = this.def.chapters.find((c) => c.id === id || low(c.name) === low(id));
    if (!ch) { this.game.log.warn('[historia] capítulo no encontrado: ' + id); return; }
    this.chapter = ch.id;
    if (ch.spawn) { const p = this._point(ch.spawn); this.game.playerHandle?.teleport(p.x, p.y, p.z); }
    if (ch.title !== false && (ch.title || ch.name)) this.title(ch.title || ch.name, ch.subtitle || '', ch.titleSecs || 3.5);
    this.def.quests.filter((q) => q.autoStart && q.chapter === ch.id).forEach((q) => this.startQuest(q.id));
    this.emit('chapterStart', { chapter: ch.id, name: ch.name });
    this.run(ch.onStart, { chapter: ch.id });
    if (this.def.autosave) this.save();
  }

  _chIndex(id) { const i = this.def.chapters.findIndex((c) => c.id === id); return i < 0 ? -1 : i; }

  nextChapter() {
    const list = this.def.chapters, i = list.findIndex((c) => c.id === this.chapter);
    const next = list[i + 1];
    if (next) this.setChapter(next.id); else this.emit('storyEnd', {});
  }

  // ---------- Misiones ----------
  _qdef(id) { return this.def.quests.find((q) => q.id === id || low(q.name) === low(id)); }

  questInfo(id) {
    const d = this._qdef(id); if (!d) return null;
    const s = this.quests[d.id] || { state: 'inactive', progress: {} };
    const canStart = s.state === 'inactive' && !(d.requires || []).some((r) => this.quests[r]?.state !== 'done') && (!d.chapter || this._chIndex(d.chapter) <= this._chIndex(this.chapter));
    return { id: d.id, name: d.name, description: d.description || '', giver: d.giver || '', state: s.state, canStart, objectives: d.objectives.map((o) => ({ id: o.id, text: o.text, done: (s.progress[o.id] || 0) >= (o.amount || 1), count: s.progress[o.id] || 0, amount: o.amount || 1 })) };
  }

  startQuest(id, { silent = false } = {}) {
    const d = this._qdef(id);
    if (!d) { this.game.log.warn('[historia] misión no encontrada: ' + id); return false; }
    const cur = this.quests[d.id];
    if (cur && (cur.state === 'active' || (cur.state === 'done' && !d.repeatable))) return false;
    if (d.requires?.some((r) => this.quests[r]?.state !== 'done')) return false;
    this.quests[d.id] = { state: 'active', progress: {} };
    if (!silent) { this.game.toast('📜 Nueva misión: ' + d.name, 3.5); this.game.audio?.event?.('pickup'); }
    this._markObjectives(d);
    this.emit('questStart', { quest: d.id, name: d.name });
    this.run(d.onStart, { quest: d.id });
    this._checkPassive();
    this._renderQuests();
    return true;
  }

  _currentObjectives(d) {
    const s = this.quests[d.id];
    if (!s) return [];
    const open = d.objectives.filter((o) => (s.progress[o.id] || 0) < (o.amount || 1));
    return d.sequential ? open.slice(0, 1) : open;
  }

  _markObjectives(d) {
    for (const o of this._currentObjectives(d)) if (o.mark && o.target) this.mark(o.mark === true ? o.target : o.mark, o.text, { quest: d.id, color: '#ffd34d' });
  }

  progress(qid, oid, n = 1) {
    const d = this._qdef(qid), s = d && this.quests[d.id];
    if (!s || s.state !== 'active') return;
    const o = d.objectives.find((x) => x.id === oid) || this._currentObjectives(d)[0];
    if (!o) return;
    const before = s.progress[o.id] || 0, amount = o.amount || 1;
    if (before >= amount) return;
    s.progress[o.id] = Math.min(amount, before + n);
    if (s.progress[o.id] >= amount) {
      if (o.mark) this.unmark(o.mark === true ? o.target : o.mark);
      if (!o.silent) this.game.toast('✓ ' + (o.text || o.id), 2.5);
      this.emit('objective', { quest: d.id, objective: o.id });
      this.run(o.onComplete, { quest: d.id, objective: o.id });
      this._markObjectives(d);
    } else if (amount > 1 && !o.silent) this.game.toast(`${o.text || o.id}: ${s.progress[o.id]}/${amount}`, 1.8);
    this._renderQuests();
    if (d.objectives.every((x) => x.optional || (s.progress[x.id] || 0) >= (x.amount || 1))) this.completeQuest(d.id);
  }

  completeQuest(id) {
    const d = this._qdef(id), s = d && this.quests[d.id];
    if (!d || s?.state === 'done') return;
    this.quests[d.id] = { state: 'done', progress: s?.progress || {} };
    d.objectives.forEach((o) => o.mark && this.unmark(o.mark === true ? o.target : o.mark));
    const r = d.reward || {};
    const got = [];
    for (const [k, v] of Object.entries(r.counters || {})) { this.api.addCounter(k, v); got.push(`${v} ${k}`); }
    for (const it of r.items || []) { this.game.giveItem(it.item, it.qty || 1); got.push(it.item + ((it.qty || 1) > 1 ? ' x' + it.qty : '')); }
    for (const [k, v] of Object.entries(r.relations || {})) this.addRelation(k, null, v, false);
    for (const [k, v] of Object.entries(r.flags || {})) this.setFlag(k, v);
    this.game.toast('🏆 Misión completada: ' + d.name + (got.length ? ' · ' + got.join(', ') : ''), 4);
    this.game.audio?.event?.('win');
    this.emit('questComplete', { quest: d.id, name: d.name });
    this.run(d.onComplete, { quest: d.id });
    // misiones que se desbloquean solas
    this.def.quests.filter((q) => q.autoStart && q.requires?.includes(d.id) && (!q.chapter || q.chapter === this.chapter)).forEach((q) => this.startQuest(q.id));
    this._renderQuests();
    if (this.def.autosave) this.save();
  }

  failQuest(id) {
    const d = this._qdef(id); if (!d || this.quests[d.id]?.state !== 'active') return;
    this.quests[d.id].state = 'failed';
    d.objectives.forEach((o) => o.mark && this.unmark(o.mark === true ? o.target : o.mark));
    this.game.toast('✗ Misión fallida: ' + d.name, 3.5);
    this.emit('questFail', { quest: d.id });
    this.run(d.onFail, { quest: d.id });
    this._renderQuests();
  }

  // qué evento hace avanzar cada tipo de objetivo
  _questEvent(ev, data) {
    for (const d of this.def.quests) {
      if (this.quests[d.id]?.state !== 'active') continue;
      for (const o of this._currentObjectives(d)) {
        const t = o.type || 'event';
        let n = 0;
        if (t === 'talk' && (ev === 'interact' || ev === 'talk') && match(o.target, data.name)) n = 1;
        else if (t === 'collect' && ev === 'pickup' && match(o.target, data.item)) n = data.qty || 1;
        else if (t === 'reach' && ev === 'enter' && match(o.target, data.zone)) n = 1;
        else if (t === 'kill' && ev === 'death' && match(o.target, data.name)) n = 1;
        else if (t === 'mark' && ev === 'mark' && match(o.target, data.name)) n = 1;
        else if (t === 'craft' && ev === 'craft' && match(o.target, data.item)) n = data.qty || 1;
        else if (t === 'repair' && ev === 'repair' && match(o.target, data.name)) n = 1;
        else if (t === 'event' && ev === (o.event || o.target) && (!o.filter || Object.entries(o.filter).every(([k, v]) => match(v, data?.[k])))) n = data?.amount || 1;
        if (n) this.progress(d.id, o.id, n);
      }
    }
  }

  _checkPassive() {
    for (const d of this.def.quests) {
      if (this.quests[d.id]?.state !== 'active') continue;
      for (const o of this._currentObjectives(d)) {
        const s = this.quests[d.id];
        let v = null;
        if (o.type === 'counter') v = this.game.counters[o.target] || 0;
        else if (o.type === 'flag') v = this.flags[o.target] ? (o.amount || 1) : 0;
        else if (o.type === 'item') { const it = this.game.findItem?.(o.target); v = it ? (this.game.inventory?.find((x) => x.itemId === it.id)?.qty || 0) : 0; }
        else if (o.type === 'condition') v = this.check(o.cond) ? (o.amount || 1) : 0;
        if (v === null) continue;
        const cur = s.progress[o.id] || 0, target = Math.min(v, o.amount || 1);
        if (target > cur) this.progress(d.id, o.id, target - cur);
      }
    }
  }

  _renderQuests() {
    const box = this.dom?.quests; if (!box) return;
    box.innerHTML = '';
    const act = this.def.quests.filter((q) => this.quests[q.id]?.state === 'active' && !q.hidden).slice(0, 3);
    for (const d of act) {
      const s = this.quests[d.id];
      const div = document.createElement('div');
      div.className = 'egd-quest';
      const b = document.createElement('b'); b.textContent = d.name; div.append(b);
      const shown = d.sequential ? d.objectives.filter((o, i) => i <= d.objectives.findIndex((x) => (s.progress[x.id] || 0) < (x.amount || 1)) || (s.progress[o.id] || 0) >= (o.amount || 1)) : d.objectives;
      for (const o of shown) {
        const c = s.progress[o.id] || 0, a = o.amount || 1, ok = c >= a;
        const od = document.createElement('div');
        od.className = 'o' + (ok ? ' ok' : '');
        od.textContent = (ok ? '✓ ' : '• ') + (o.text || o.id) + (a > 1 ? ` (${c}/${a})` : '') + (o.optional ? ' (opcional)' : '');
        div.append(od);
      }
      box.append(div);
    }
  }

  // ---------- Relaciones ----------
  _rkey(a, b) { return b ? [a, b].sort().join('|') : a; }
  relation(a, b) { return this.relations[this._rkey(a, b)] ?? 0; }
  addRelation(a, b, d, toast = true) {
    if (!a || !d) return this.relation(a, b);
    const k = this._rkey(a, b), v = clamp((this.relations[k] ?? 0) + d, -100, 100);
    this.relations[k] = v;
    if (toast && !b) this.game.toast(`${a} ${d > 0 ? 'te aprecia más' : 'te aprecia menos'} (${d > 0 ? '+' : ''}${d})`, 2.2);
    this.emit('relation', { a, b: b || 'player', value: v, delta: d });
    return v;
  }

  // ---------- Marcadores en pantalla ----------
  mark(target, label, o = {}) {
    if (!target || !this.dom) return;
    const key = typeof target === 'string' ? target : target.id || target.name;
    this.unmark(key);
    const el = document.createElement('div');
    el.className = 'egd-mk';
    el.style.color = o.color || '#58d0ff';
    el.innerHTML = '<i></i><span></span>';
    el.lastChild.textContent = label || (typeof target === 'string' ? target : target.name) || '';
    this.dom.mks.append(el);
    this.markers.push({ key, target, el, label: el.lastChild.textContent, until: o.secs ? (this.game.time || 0) + o.secs : 0, height: o.height ?? 2.2 });
  }

  unmark(target) {
    const key = typeof target === 'string' ? target : target?.id || target?.name;
    this.markers = this.markers.filter((m) => { if (m.key === key) { m.el.remove(); return false; } return true; });
  }

  _renderMarkers() {
    const g = this.game, cam = g.camera;
    if (!cam || !g.root) return;
    const W = g.root.clientWidth || 1, H = g.root.clientHeight || 1;
    const hide = !!this.cin;
    for (const m of this.markers.slice()) {
      if (m.until && g.time > m.until) { this.unmark(m.key); continue; }
      let pos = null;
      if (Array.isArray(m.target)) pos = new V().fromArray(m.target);
      else {
        const h = typeof m.target === 'string' ? (this.api.find(m.target) || this.api.findById(m.target)) : m.target;
        if (!h || h.destroyed) { m.el.style.display = 'none'; continue; }
        pos = h.position.clone();
      }
      pos.y += m.height;
      const dist = g.p ? Math.round(pos.distanceTo(g.p.pos)) : 0;
      const p = pos.clone().project(cam);
      if (hide) { m.el.style.display = 'none'; continue; }
      // detrás de la cámara o fuera de la pantalla: el marcador se pega al borde
      // en la dirección del objetivo, para que siempre se sepa hacia dónde girar
      if (p.z > 1) { p.x = -p.x; p.y = -p.y; }
      const fuera = p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
      if (fuera) { const k = Math.max(Math.abs(p.x), Math.abs(p.y), 1e-3); p.x /= k; p.y /= k; }
      m.el.classList.toggle('edge', fuera);
      m.el.style.display = 'block';
      m.el.style.left = clamp(((p.x + 1) / 2) * W, 20, W - 20) + 'px';
      m.el.style.top = clamp(((1 - p.y) / 2) * H, 30, H - 10) + 'px';
      m.el.lastChild.textContent = `${m.label} · ${dist} m`;
    }
  }

  // ---------- Ruido (sigilo) ----------
  noise(pos, radius = 10, kind = 'ruido') {
    const p = pos?.isVector3 ? pos.clone() : pos?.position ? pos.position.clone() : Array.isArray(pos) ? new V().fromArray(pos) : this.game.p.pos.clone();
    this.noises.push({ pos: p, radius, kind, t: 0.6 });
  }

  // el ruido más fuerte que oye "who" (objeto o posición). hearing: 1 normal, 2 oído fino
  heard(who, hearing = 1) {
    const p = who?.isVector3 ? who : who?.position || this.game.p.pos;
    let best = null;
    for (const n of this.noises) {
      const d = n.pos.distanceTo(p);
      if (d <= n.radius * hearing && (!best || n.radius - d > best.radius - best.dist)) best = { pos: n.pos, radius: n.radius, kind: n.kind, dist: d };
    }
    return best;
  }

  _updateNoise(dt) {
    for (const n of this.noises) n.t -= dt;
    this.noises = this.noises.filter((n) => n.t > 0);
    const st = this.def.stealth, p = this.game.p;
    if (!st.enabled || !p) { if (this.dom) this.dom.noise.style.display = 'none'; return; }
    const sp = p.moveVel ? Math.hypot(p.moveVel.x, p.moveVel.z) : 0;
    let r = 0;
    if (this.game.vehicles?.driving) r = st.run * 1.6;
    else if (sp > 0.4 && p.onGround) r = sp > (p.speed || 5) * 1.25 ? st.run : st.walk;
    this.playerNoise = THREE.MathUtils.lerp(this.playerNoise, r, 1 - Math.exp(-8 * dt));
    this._stepT = (this._stepT || 0) - dt;
    if (r > 0 && this._stepT <= 0) { this.noise(p.pos, r, r >= st.run ? 'correr' : 'pasos'); this._stepT = 0.3; }
    if (this.dom && st.meter !== false) {
      this.dom.noise.style.display = 'block';
      const k = clamp(Math.max(this.playerNoise, this._lastLoud > this.game.time ? st.shot : 0) / st.shot, 0, 1);
      this.dom.noiseBar.style.width = Math.round(k * 100) + '%';
      this.dom.noiseBar.style.background = k > 0.6 ? '#ff5a5a' : k > 0.25 ? '#ffb020' : '#7ad37a';
    }
  }

  playerShot() { const st = this.def.stealth; if (!st.enabled) return; this.noise(this.game.p.pos, st.shot, 'disparo'); this._lastLoud = (this.game.time || 0) + 0.6; }
  playerMelee() { const st = this.def.stealth; if (!st.enabled) return; this.noise(this.game.p.pos, st.melee, 'golpe'); }

  // ---------- Subtítulos, títulos y diálogos ----------
  say(speaker, text, secs) {
    if (!this.dom) return null;
    const s = this.dom.sub;
    s.innerHTML = '';
    if (speaker) { const b = document.createElement('b'); b.textContent = speaker; s.append(b); }
    s.append(document.createTextNode(text || ''));
    s.style.display = 'block';
    const dur = secs ?? clamp(1.6 + String(text || '').length * 0.055, 2, 9);
    clearTimeout(this._subT);
    const id = (this._subId = (this._subId || 0) + 1);
    return this.sleep(dur).then(() => { if (this._subId === id) s.style.display = 'none'; });
  }

  title(text, sub = '', secs = 3) {
    if (!this.dom) return null;
    const t = this.dom.title;
    this.dom.titleH.textContent = text || '';
    this.dom.titleP.textContent = sub || '';
    t.style.opacity = '1';
    const id = (this._titleId = (this._titleId || 0) + 1);
    return this.sleep(secs).then(() => { if (this._titleId === id) t.style.opacity = '0'; });
  }

  // 🗣 voz de un subtítulo: corta la frase anterior para que no se pisen
  voice(id) {
    if (!id) return;
    const prev = this._voiceP;
    prev?.then((h) => { try { h?.stop(); } catch { /* ya parada */ } });
    this._voiceP = Promise.resolve(this.api.sound.play(id, { throttle: 0 })).catch(() => null);
  }

  // api.story.dialog({ speaker, text | lines, options: [{ text, actions }] }) → Promise con el índice elegido
  dialog(o = {}) {
    return new Promise((resolve) => {
      if (!this.dom) { resolve(-1); return; }
      const lines = o.lines ? o.lines.slice() : [o.text || ''];
      const prev = this.dlg;
      this.dlg = { speaker: o.speaker || '', lines, i: 0, options: o.options || null, sel: 0, resolve, opened: performance.now(), data: o, prev };
      if (document.pointerLockElement && o.options?.length && !this.game.touchMode) { /* las opciones se eligen con 1-4 */ }
      this._showDialog();
    });
  }

  _showDialog() {
    const d = this.dlg, D = this.dom;
    D.dlg.style.display = 'block';
    const line = d.lines[d.i];
    const text = line && typeof line === 'object' ? (line.text ?? '') : (line ?? '');
    // cada línea puede ser de un personaje distinto
    const who = line && typeof line === 'object' && line.speaker ? line.speaker : d.speaker;
    D.who.textContent = who;
    D.who.style.display = who ? 'block' : 'none';
    D.txt.textContent = text;
    // 🗣 voz del diálogo: la de cada línea si la tiene; si no, la del diálogo (solo al abrir la primera línea)
    if (line && typeof line === 'object' && line.sound) this.voice(line.sound);
    else if (d.i === 0 && d.data?.sound) this.voice(d.data.sound);
    const last = d.i >= d.lines.length - 1;
    D.opts.innerHTML = '';
    D.more.textContent = '';
    if (last && d.options?.length) this._renderOpts();
    else D.more.textContent = last ? 'E / Espacio ▸ cerrar' : 'E / Espacio ▸';
  }

  _renderOpts() {
    const d = this.dlg, D = this.dom;
    D.opts.innerHTML = '';
    d.options.forEach((op, i) => {
      const b = document.createElement('button');
      b.textContent = `${i + 1}. ${op.text}`;
      if (i === d.sel) b.className = 'sel';
      b.onclick = (e) => { e.stopPropagation(); this._choose(i); };
      D.opts.append(b);
    });
  }

  _advanceDialog() {
    const d = this.dlg; if (!d) return;
    if (d.i < d.lines.length - 1) { d.i++; d.opened = performance.now(); this._showDialog(); return; }
    if (d.options?.length) return;
    this._closeDialog(-1);
  }

  _choose(i) {
    const d = this.dlg; if (!d || !d.options?.[i]) return;
    const op = d.options[i];
    this._closeDialog(i);
    this.emit('dialogChoice', { speaker: d.speaker, index: i, text: op.text, value: op.value });
    if (op.relation) this.addRelation(d.speaker, null, op.relation);
    if (op.actions) this.run(op.actions, { choice: i, speaker: d.speaker });
  }

  _closeDialog(result) {
    const d = this.dlg;
    this.dlg = null;
    this.dom.dlg.style.display = 'none';
    d?.resolve(result);
  }

  // ---------- Cinemáticas ----------
  playCinematic(ref) {
    const def = typeof ref === 'object' ? ref : this.def.cinematics.find((c) => c.id === ref || low(c.name) === low(ref));
    if (!def) { this.game.log.warn('[historia] cinemática no encontrada: ' + ref); return Promise.resolve(); }
    if (def.once && this.fired.has('cin:' + def.id)) return Promise.resolve();
    this.fired.add('cin:' + def.id);
    return new Promise((resolve) => {
      const job = { def, resolve };
      if (this.cin) this.queue.push(job); else this._beginCinematic(job);
    });
  }

  _beginCinematic({ def, resolve }) {
    const g = this.game, cam = g.camera;
    const look = new V();
    if (cam) { cam.getWorldDirection(look); look.multiplyScalar(10).add(cam.position); }
    this.cin = {
      def, resolve, i: -1, task: null, parallel: [], shake: 0,
      lock: def.lockPlayer !== false,
      cam: null,
      startCam: cam ? { pos: cam.position.clone(), look } : { pos: new V(), look: new V() },
    };
    // línea de tiempo (editor visual): va a la vez que los pasos
    if (def.timeline?.tracks?.length) this.cin.timeline = new TimelinePlayer(this, def);
    if (def.letterbox !== false) this.dom?.root.classList.add('cine');
    if (document.pointerLockElement === g.canvas) { /* sigue capturado: el ratón no mueve la cámara */ }
    this.emit('cinematicStart', { id: def.id });
    this._nextStep();
  }

  _nextStep() {
    const c = this.cin;
    while (c && this.cin === c) {
      c.i++;
      const step = c.def.steps[c.i];
      if (!step) {
        // los pasos han terminado: si la línea de tiempo sigue, se espera a que acabe
        if (c.timeline && !c.timeline.done) { c.task = { update: () => c.timeline.done, finish() {} }; return; }
        this._endCinematic(); return;
      }
      const task = this._startStep(step);
      if (!task) continue;
      if (step.wait === false) { c.parallel.push(task); continue; }
      c.task = task;
      return;
    }
  }

  _camState() { const c = this.cin; return c.cam || { pos: c.startCam.pos.clone(), look: c.startCam.look.clone() }; }

  _startStep(s) {
    const c = this.cin, g = this.game, dur = Math.max(0, +(s.duration ?? 0));
    const timed = (update, d = dur) => { let t = 0; return { update(dt) { t += dt; const k = d > 0 ? clamp(t / d, 0, 1) : 1; update?.(k); return k >= 1; }, finish() { update?.(1); } }; };
    switch (s.type) {
      case 'camera': {
        const cur = this._camState();
        const p0 = s.from !== undefined ? this._point(s.from) : cur.pos.clone();
        const l0 = s.lookFrom !== undefined ? this._point(s.lookFrom) : s.from !== undefined && s.look !== undefined ? this._point(s.look) : cur.look.clone();
        const toP = s.to !== undefined ? s.to : s.from;
        const toL = s.look !== undefined ? s.look : null;
        c.cam = { pos: p0.clone(), look: l0.clone() };
        return timed((k) => {
          const e = ease(s.ease || 'smooth', k);
          const p1 = toP !== undefined ? this._point(toP) : p0, l1 = toL !== null ? this._point(toL) : l0;
          c.cam.pos.lerpVectors(p0, p1, e);
          c.cam.look.lerpVectors(l0, l1, e);
        });
      }
      case 'orbit': {
        c.cam ??= this._camState();
        const r = s.radius ?? 8, hgt = s.height ?? 3, a0 = (s.from ?? 0) * Math.PI / 180, a1 = (s.to ?? 90) * Math.PI / 180;
        return timed((k) => {
          const ctr = this._point(s.around || 'player'), a = a0 + (a1 - a0) * ease(s.ease || 'smooth', k);
          c.cam.pos.set(ctr.x + Math.sin(a) * r, ctr.y + hgt, ctr.z + Math.cos(a) * r);
          c.cam.look.copy(ctr).add(new V(0, s.lookHeight ?? 1.2, 0));
        });
      }
      case 'say': {
        if (s.sound) this.voice(s.sound);
        const d = s.duration ?? clamp(1.6 + String(s.text || '').length * 0.055, 2, 9);
        this.say(s.speaker, s.text, d + 0.05);
        const h = s.speaker && this._find(s.speaker);
        if (h?.playOnce && s.anim) h.playOnce(s.anim);
        const tk = { done: false, t: 0, update(dt) { this.t += dt; return this.done || this.t >= d; }, finish: () => { if (this.dom) this.dom.sub.style.display = 'none'; } };
        c.waitingSay = tk;
        return tk;
      }
      case 'choice': {
        const tk = { done: false, update() { return this.done; }, finish() {} };
        this.dialog({ speaker: s.speaker, text: s.text, lines: s.lines, options: s.options, sound: s.sound }).then(() => { tk.done = true; });
        return tk;
      }
      case 'title': this.title(s.text, s.sub, dur || 3); return timed(null, dur || 3);
      case 'fade': {
        const f = this.dom?.fade; if (!f) return null;
        if (s.color) f.style.background = s.color;
        const o0 = +f.style.opacity || 0, o1 = s.to ?? 1;
        return timed((k) => { f.style.opacity = String(o0 + (o1 - o0) * k); }, dur || 0.8);
      }
      case 'wait': return timed(null, dur || 1);
      case 'letterbox': this.dom?.root.classList.toggle('cine', s.on !== false); return null;
      case 'shake': return timed((k) => { c.shake = (s.strength ?? 0.25) * (1 - k); }, dur || 0.6);
      case 'sound': this.api.sound.play(s.name, s); return null;
      case 'music': if (s.name) this.api.music.play(s.name, { fade: s.fade ?? 1.5 }); else this.api.music.stop(s.fade ?? 1.5); return null;
      case 'action': { let done = false; this.run(s.actions, { cinematic: c.def.id }).then(() => { done = true; }); return s.wait === undefined && !s.await ? null : { update: () => done, finish() {} }; }
      case 'actor': {
        const h = this._find(s.target);
        if (!h) { g.log.warn('[cinemática] actor no encontrado: ' + s.target); return null; }
        if (s.teleport) { const p = this._point(s.teleport); h === g.playerHandle ? h.teleport(p.x, p.y, p.z) : h.position.copy(p); }
        if (s.look) h.lookAt?.(this._point(s.look));
        if (s.anim) (s.once ? h.playOnce : h.play)?.call(h, s.anim);
        if (!s.moveTo) return dur ? timed(null) : null;
        const dest = this._point(s.moveTo), speed = s.speed ?? 2.2;
        let t = 0;
        return {
          update(dt) {
            t += dt;
            if (h === g.playerHandle) {
              const p = g.p.pos, to = new V(dest.x - p.x, 0, dest.z - p.z), dd = to.length();
              if (dd < 0.1) return true;
              to.multiplyScalar(Math.min(1, (speed * dt) / dd));
              p.x += to.x; p.z += to.z;
              g.p.facing = Math.atan2(to.x, to.z);
              g.playerAnim?.play(s.walkAnim || 'walk');
              return false;
            }
            h.lookAt(dest);
            if (s.walkAnim !== false) h.play(s.walkAnim || 'walk');
            const arrived = h.moveTowards(dest, speed, dt, s.ground !== false);
            if (arrived || (dur && t >= dur) || t > 30) { h.play(s.endAnim || 'idle'); return true; }
            return false;
          },
          finish() { if (h !== g.playerHandle) h.play?.(s.endAnim || 'idle'); },
        };
      }
      default: g.log.warn('[cinemática] paso desconocido: ' + s.type); return null;
    }
  }

  _updateCinematic(dt) {
    const c = this.cin; if (!c) return;
    c.timeline?.update(dt);
    c.parallel = c.parallel.filter((t) => { const done = t.update(dt); if (done) t.finish?.(); return !done; });
    if (c.task && c.task.update(dt)) { c.task.finish?.(); if (c.task === c.waitingSay) c.waitingSay = null; c.task = null; this._nextStep(); }
  }

  skipCinematic(force = false) {
    const c = this.cin; if (!c) return;
    if (!force && c.def.skippable === false) return;
    if (this.dlg) this._closeDialog(-1);
    c.task?.finish?.(); c.parallel.forEach((t) => t.finish?.());
    c.timeline?.finish();
    // las acciones de la cinemática se ejecutan igual (para no perder el progreso)
    const rest = c.def.steps.slice(c.i + 1).filter((s) => s.type === 'action' || s.type === 'actor' && s.teleport || s.type === 'music');
    for (const s of rest) { if (s.type === 'action') this.run(s.actions); else if (s.type === 'music') this._startStep(s); else { const h = this._find(s.target); if (h && s.teleport) { const p = this._point(s.teleport); h === this.game.playerHandle ? h.teleport(p.x, p.y, p.z) : h.position.copy(p); } } }
    this._endCinematic();
  }

  _endCinematic() {
    const c = this.cin; if (!c) return;
    this.cin = null;
    c.timeline?.finish();
    if (c.fov0 && this.game.camera) { this.game.camera.fov = c.fov0; this.game.camera.updateProjectionMatrix(); }
    this.dom?.root.classList.remove('cine');
    if (this.dom) { this.dom.sub.style.display = 'none'; if (c.def.keepFade !== true) this.dom.fade.style.opacity = '0'; }
    // la cámara vuelve detrás del jugador mirando hacia donde miraba la cinemática
    const g = this.game;
    if (c.cam && g.p && c.def.resetCamera !== false) { const d = new V().subVectors(c.cam.look, c.cam.pos); g.camYaw = Math.atan2(d.x, d.z); }
    this.emit('cinematicEnd', { id: c.def.id });
    this.run(c.def.onEnd, { cinematic: c.def.id });
    c.resolve?.();
  }

  // ---------- Guardar / cargar progreso ----------
  _saveKey() { return 'egd-save:' + (this.game.project.name || 'juego'); }
  hasSave() { try { return !!localStorage.getItem(this._saveKey()); } catch { return false; } }
  save() {
    const g = this.game;
    const data = {
      v: 1, chapter: this.chapter, flags: this.flags, quests: this.quests, relations: this.relations, fired: [...this.fired], disabled: [...this.disabled],
      counters: g.counters, vars: g.vars, inventory: g.inventory, health: g.p?.health, pos: g.p?.pos?.toArray(), hour: g.env?.time, weather: g.weather?.snapshot(),
    };
    try { localStorage.setItem(this._saveKey(), JSON.stringify(data)); return true; } catch { return false; }
  }

  load() {
    let d;
    try { d = JSON.parse(localStorage.getItem(this._saveKey()) || 'null'); } catch { d = null; }
    if (!d) return false;
    const g = this.game;
    this.chapter = d.chapter || '';
    this.flags = d.flags || {}; this.quests = d.quests || {}; this.relations = d.relations || {};
    this.fired = new Set(d.fired || []); this.disabled = new Set(d.disabled || []);
    Object.assign(g.counters, d.counters || {});
    Object.assign(g.vars, d.vars || {});
    if (Array.isArray(d.inventory)) { g.inventory = d.inventory; g._updateHotbar?.(); }
    if (d.health) g.p.health = d.health;
    if (d.pos) g.playerHandle.teleport(...d.pos);
    if (d.hour != null) g.env?.setTime(d.hour);
    if (d.weather && g.weather) g.weather.set(d.weather, 0);
    g._updateCounters?.();
    for (const q of this.def.quests) if (this.quests[q.id]?.state === 'active') this._markObjectives(q);
    this._renderQuests();
    g.toast('Partida cargada');
    return true;
  }

  dispose() { this.dom?.root.remove(); this.listeners = []; this.markers = []; }
}
