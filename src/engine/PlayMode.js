// Modo de juego: ejecuta el proyecto (se usa en el editor y en el juego exportado)
import * as THREE from 'three';
import { Terrain, BASE_Y } from './TerrainSystem.js';
import { buildEntityObject } from './EntityFactory.js';
import { StaticBatcher } from './StaticBatcher.js';
import { LODManager } from './LODSystem.js';
import { cullScene } from './Culling.js';
import { locomotion, locomotionBlend, findLedge, handsOnLedge, startClimb, updateClimb, climbIK, landsInWater, startDive, applyPitch, angDiff } from './PlayerMoves.js';
import { rideBones } from './VehicleRide.js';
import { updateGrips, applyGripIK, releaseGrips } from './GripSystem.js';
import { buildRig, createAnimator } from './Rigs.js';
import { ModelCache } from './ModelSystem.js';
import { AssetStore, fromBase64 } from './AssetStore.js';
import { buildItem, itemMainColor } from './ItemBuilder.js';
import { ScriptInstance } from './ScriptSystem.js';
import { VehicleController } from './VehicleSystem.js';
import { Physics, physicsOf } from './Physics.js';
import { stepDynZones, windVector, rebindDynMaterials } from './DynZones.js';
import { WeatherSystem } from './WeatherSystem.js';
import { rideConfig } from './VehicleRide.js';
import { MeshCollider, solidMesh, visibleBox, boxLikeMesh } from './MeshCollider.js';
// colisiones exactas ya calculadas (se reutilizan al volver a jugar si el objeto no se ha movido)
const COLLIDER_CACHE = new Map();
const ModelCacheSig = (m) => (m.assetId || '') + (m.scale ?? '') + (m.height ?? '') + (m.kind || '');
// Un modelo pintado que nadie referencia no existe en la partida: si el jugador
// sigue siendo procedural, se usa ese modelo para él en esta copia del proyecto.
function autoAssignPaintedModel(project) {
  const painted = (project.models || []).filter((m) => m.dyn?.paint && Object.keys(m.dyn.paint).length);
  if (!painted.length) return null;
  let rest;
  try { rest = JSON.stringify({ ...project, models: undefined }); } catch { return null; }
  const free = painted.filter((m) => !rest.includes('"' + m.id + '"'));
  if (!free.length) return null;
  const P = project.player || {};
  const ch = (project.characters || []).find((c) => c.id === P.characterId) || (project.characters || [])[0];
  if (!ch || ch.modelId) return null;
  const m = free.find((x) => x.kind === 'character') || free[0];
  ch.modelId = m.id;
  return m;
}
import { setupEnvironment } from './Environment.js';
import { createEntity } from './ProjectData.js';
import { clone, clamp, DEG, lerpAngle, disposeObject } from './utils.js';
import { buildPieceObject, pieceSurface, fitFloorsToWalls, BUILD_MATERIALS, BUILD_PIECES, MODULE } from './BuildSystem.js';
import { createPartEmitters, ensureProjectParts, resolvePart , setPartBufferGetter } from './PartSystem.js';
import { GRASS_UNIFORMS } from './GrassSystem.js';
import { updateWet, updateSnow, drip, wettable, WET_SKY, WET_TIME } from './Wetness.js';
import { refractable } from './Refraction.js';
import { setWaterAssetLoader } from './WaterSystem.js';
import { setMarineProject } from './MarineLife.js';
import { AudioEngine, defaultAudio } from './AudioSystem.js';
import { UIRuntime, UI_CSS } from './UISystem.js';
import { StorySystem } from './StorySystem.js';
import { getGraphics, loadGraphics, onGraphicsChange, applyRenderer, applyScene, PostFX, FpsMeter, AutoQuality, openGraphicsPanel, setFullscreen } from './Graphics.js';

const HARVEST_PROPS = { tree: 'Madera', pine: 'Madera', palm: 'Madera', drago: 'Madera', bush: 'Madera', crate: 'Madera', barrel: 'Madera', fence: 'Madera', rock: 'Piedra', bigrock: 'Piedra', wall: 'Piedra', tower: 'Piedra', crystal: 'Metal' };
const BUILD_KEYS = { KeyZ: ['wall', 'wallDoor', 'wallWindow'], KeyX: ['floor'], KeyC: ['stairs'], KeyV: ['roof', 'pyramid'] };
const BUILD_MATS = ['wood', 'stone', 'metal'];

const GRAVITY = 22;
const STEP_UP = 0.6;
const V = THREE.Vector3;
const _wetPos = new V(), _wetCam = new V();
let _snowBox = null;
const DRIP_MAX_DIST2 = 45 * 45;   // las gotas no se ven a más de 45 m

const HUD_CSS = `
.egd-play{position:absolute;inset:0;overflow:hidden;background:#000;font-family:'Segoe UI',system-ui,sans-serif;user-select:none}
.egd-play canvas{display:block;width:100%;height:100%}
.egd-hud{position:absolute;inset:0;pointer-events:none;color:#fff}
.egd-hp{position:absolute;left:20px;bottom:24px;width:260px;height:22px;background:rgba(0,0,0,.55);border:2px solid rgba(255,255,255,.7);border-radius:12px;overflow:hidden}
.egd-hp-fill{height:100%;background:linear-gradient(90deg,#e0314b,#ff6b6b);transition:width .15s}
.egd-hp span{position:absolute;inset:0;text-align:center;font-size:13px;line-height:18px;font-weight:700;text-shadow:0 1px 2px #000}
.egd-counters{position:absolute;right:20px;top:18px;display:flex;flex-direction:column;gap:6px;align-items:flex-end}
.egd-counter{background:rgba(0,0,0,.55);padding:6px 14px;border-radius:10px;font-weight:700;font-size:16px}
.egd-hotbar{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);display:flex;gap:6px}
.egd-vehbar{position:absolute;left:50%;bottom:96px;transform:translateX(-50%);width:220px;height:14px;border-radius:7px;background:rgba(0,0,0,.45);overflow:hidden;display:none;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.egd-vehbar i{display:block;height:100%;width:100%;transition:width .2s}
.egd-vehbar span{position:absolute;inset:0;text-align:center;font:700 10px/14px system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000}
.egd-slot{width:64px;height:64px;background:rgba(0,0,0,.55);border:2px solid rgba(255,255,255,.35);border-radius:10px;position:relative;display:flex;align-items:center;justify-content:center;text-align:center;font-size:11px;padding:4px;box-sizing:border-box}
.egd-slot.active{border-color:#ffcf40;box-shadow:0 0 12px rgba(255,207,64,.6)}
.egd-slot .k{position:absolute;left:4px;top:2px;font-size:10px;opacity:.7}
.egd-slot .q{position:absolute;right:5px;bottom:2px;font-size:12px;font-weight:700}
.egd-action{position:absolute;display:none;transform:translate(-50%,-100%);pointer-events:none;text-align:center;z-index:6;filter:drop-shadow(0 1px 3px rgba(0,0,0,.7))}
.egd-action .lbl{font-weight:700;font-size:14px;margin-bottom:7px;white-space:nowrap;letter-spacing:.3px}
.egd-action .dia{width:20px;height:20px;margin:0 auto;border:2px solid currentColor;transform:rotate(45deg);display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);animation:egdPulse 1.4s ease-in-out infinite}
.egd-action .dia.circle{border-radius:50%}.egd-action .dia.square{transform:none}
.egd-action .dia span{transform:rotate(-45deg);font-size:10px;font-weight:800}.egd-action .dia.square span{transform:none}
.egd-action .dia.img{border:0;background:center/contain no-repeat;transform:none;width:30px;height:30px}
@keyframes egdPulse{0%,100%{opacity:1}50%{opacity:.6}}
.egd-play.touch .egd-action{pointer-events:auto;cursor:pointer}
.egd-hint{position:absolute;left:50%;top:62%;transform:translateX(-50%);background:rgba(0,0,0,.6);padding:6px 14px;border-radius:8px;font-size:14px;display:none}
.egd-toasts{position:absolute;left:50%;top:18px;transform:translateX(-50%);display:flex;flex-direction:column;gap:6px;align-items:center}
.egd-toast{background:rgba(10,12,20,.8);padding:8px 18px;border-radius:10px;font-size:15px;border:1px solid rgba(255,255,255,.15);animation:egdIn .2s ease-out}
@keyframes egdIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
.egd-cross{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 3px #000}
.egd-ring{position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px;border-radius:50%;pointer-events:none;display:none;-webkit-mask:radial-gradient(circle,transparent 58%,#000 60%);mask:radial-gradient(circle,transparent 58%,#000 60%);filter:drop-shadow(0 0 2px rgba(0,0,0,.8))}
.egd-ring-label{position:absolute;left:50%;top:50%;margin-top:28px;transform:translateX(-50%);font:700 11px system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none;display:none;white-space:nowrap}
.egd-hurt{position:absolute;inset:0;box-shadow:inset 0 0 120px 40px rgba(255,0,0,.8);opacity:0}
.egd-click{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(0,0,0,.45);pointer-events:none;text-align:center;gap:10px}
.egd-click h2{margin:0;font-size:28px}
.egd-click p{margin:0;opacity:.85;font-size:14px;line-height:1.7}
.egd-end{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;background:rgba(0,0,0,.7);pointer-events:auto;gap:14px}
.egd-end h1{margin:0;font-size:46px}
.egd-end button,.egd-stop{pointer-events:auto;background:#ffb020;color:#111;border:0;border-radius:8px;padding:10px 22px;font-weight:700;font-size:15px;cursor:pointer}
.egd-stop{position:absolute;right:20px;bottom:24px;background:#e0314b;color:#fff;padding:8px 16px}
.egd-build{position:absolute;left:50%;bottom:96px;transform:translateX(-50%);background:rgba(10,40,60,.82);border:1px solid #58d0ff;padding:7px 16px;border-radius:10px;font-size:13px;display:none;white-space:nowrap}
.egd-build b{color:#58d0ff}
.egd-ui{position:absolute;inset:0;pointer-events:none;z-index:5}
.egd-splash{position:absolute;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3vh;transition:opacity .4s}
.egd-splash img{max-width:44vw;max-height:44vh;object-fit:contain}
.egd-splash h1{margin:0;font-size:6vh;text-align:center;padding:0 4vw}
.egd-splash .bar{width:min(50vw,420px);height:6px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden}
.egd-splash .bar i{display:block;height:100%;width:0;background:currentColor;transition:width .3s}
.egd-splash{background-size:cover;background-position:center}
.egd-splash .st{font-size:2.2vh;opacity:.85;min-height:2.6vh;text-align:center;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.egd-splash .tip{position:absolute;bottom:6vh;left:8vw;right:8vw;text-align:center;font-size:2vh;opacity:.75;font-style:italic;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.egd-hidden{display:none!important}
.egd-play canvas{touch-action:none}
.egd-touch{position:absolute;inset:0;pointer-events:none;display:none}
.egd-play.touch .egd-touch{display:block}
.egd-play.touch .egd-build{display:none!important}
.egd-play.touch .egd-hint{pointer-events:auto;cursor:pointer;top:auto;bottom:118px;font-size:15px;padding:10px 18px}
.egd-play.touch .egd-hotbar{pointer-events:auto}
.egd-joy{position:absolute;width:130px;height:130px;margin:-65px 0 0 -65px;border-radius:50%;border:2px solid rgba(255,255,255,.4);background:rgba(0,0,0,.2);display:none}
.egd-joy i{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px;border-radius:50%;background:rgba(255,255,255,.6)}
.egd-joyhint{position:absolute;left:26px;bottom:30px;width:110px;height:110px;border-radius:50%;border:2px dashed rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;font-size:11px;color:rgba(255,255,255,.55);text-align:center}
.egd-tbtns{position:absolute;right:14px;bottom:14px;display:grid;grid-template-columns:repeat(2,auto);gap:10px;align-items:end;pointer-events:auto}
.egd-tb{width:62px;height:62px;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:rgba(0,0,0,.42);color:#fff;font-size:22px;font-weight:700;touch-action:none;user-select:none;-webkit-user-select:none;display:flex;align-items:center;justify-content:center;padding:0}
.egd-tb.big{width:78px;height:78px;font-size:28px}
.egd-tb:active,.egd-tb.on{background:rgba(255,176,32,.6)}
.egd-topbtns{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:6px;pointer-events:auto}
.egd-sb{background:rgba(0,0,0,.5);color:#fff;border:1px solid rgba(255,255,255,.35);border-radius:8px;padding:6px 10px;font-size:14px}
.egd-buildbar{position:absolute;left:50%;top:52px;transform:translateX(-50%);display:none;gap:5px;pointer-events:auto;flex-wrap:wrap;justify-content:center;width:min(96vw,640px)}
.egd-buildbar button{background:rgba(10,40,60,.85);color:#fff;border:1px solid #58d0ff;border-radius:8px;padding:8px 10px;font-size:13px;touch-action:none}
.egd-buildbar button.sel{background:#58d0ff;color:#04202c;font-weight:700}
.egd-play.touch.building .egd-buildbar{display:flex}
@media (max-width:820px),(max-height:520px){
.egd-hp{width:160px;height:16px;left:12px;top:12px;bottom:auto;border-width:1px}
.egd-hp span{font-size:10px;line-height:14px}
.egd-counters{top:10px;right:10px;gap:4px}
.egd-counter{font-size:12px;padding:4px 10px}
.egd-hotbar{bottom:10px;gap:4px}
.egd-slot{width:50px;height:50px;font-size:9px;padding:2px}
.egd-toasts{top:56px}
.egd-toast{font-size:13px;padding:6px 12px}
.egd-click h2{font-size:21px}
.egd-click p{font-size:12px;padding:0 16px}
.egd-end h1{font-size:30px;text-align:center}
.egd-stop{left:12px;top:36px;right:auto;bottom:auto;padding:5px 10px;font-size:12px}
.egd-tb{width:54px;height:54px;font-size:19px}
.egd-tb.big{width:68px;height:68px}
}
@media (max-width:520px){.egd-hotbar{left:auto;right:auto;left:50%;bottom:auto;top:44px}.egd-play.touch .egd-hint{bottom:150px}}
`;

// ---------- Entidad en tiempo de ejecución (lo que ve "self" en los micro-códigos) ----------
class EntityHandle {
  constructor(game, ent, object) {
    this.game = game;
    this.id = ent.id;
    this.name = ent.name;
    this.type = ent.type;
    this.data = ent;
    this.object = object;
    this.position = object.position;
    this.rotation = object.rotation;
    this.scale = object.scale;
    this.startPosition = object.position.clone();
    this.collidable = !!ent.collidable;
    this.health = ent.props?.health || 0;
    this.maxHealth = this.health;
    this.vars = {};
    this.params = {};
    this.scripts = [];
    this.destroyed = false;
    this.isPlayer = false;
    this.box = new THREE.Box3();
    this._touching = false;
    this._flash = 0;
    const ch = object.userData.character;
    this.rig = object.userData.rig || null;
    this.animator = this.rig ? createAnimator(this.rig, ch) : null;
    this.animator?.play(object.userData.modelAnim || 'idle');
  }

  hasHook(h) { return this.scripts.some((s) => s.has(h)); }
  _vec(t) { return t?.isVector3 ? t : t?.position?.isVector3 ? t.position : new V(t.x, t.y, t.z); }

  distanceTo(t) { return this.position.distanceTo(this._vec(t)); }
  // Giro suave hacia un objetivo: los bots que llaman a lookAt cada fotograma giran
  // con lerp (y reproducen idle_turn/run_turn) en lugar de dar un salto brusco.
  lookAt(t, opts = {}) {
    const v = this._vec(t);
    const yaw = Math.atan2(v.x - this.position.x, v.z - this.position.z);
    if (opts.instant) { this.object.rotation.y = yaw; this._wantYaw = null; return; }
    this._wantYaw = yaw;
  }

  moveTowards(target, speed, dt, onGround = false) {
    const t = this._vec(target);
    const to = new V().subVectors(t, this.position);
    if (onGround) to.y = 0;
    const d = to.length(), step = speed * dt;
    if (d <= step || d < 1e-4) {
      if (onGround) { this.position.x = t.x; this.position.z = t.z; } else this.position.copy(t);
      if (onGround) this.position.y = this.game.groundBelow(this.position.x, this.position.z, this.position.y + STEP_UP, this);
      return true;
    }
    to.multiplyScalar(step / d);
    const nx = this.position.x + to.x, nz = this.position.z + to.z;
    if (onGround) {
      const g = this.game.groundBelow(nx, nz, this.position.y + STEP_UP, this);
      if (g > this.position.y + STEP_UP || g === -Infinity) return false; // muro o vacío
      // los personajes no atraviesan muros, puertas ni barricadas (self.ghost = true para permitirlo)
      if (this.type === 'npc' && !this.ghost && this.game.npcBlocked(nx, g, nz, 0.32, this)) return false;
      this.position.set(nx, g, nz);
    } else this.position.add(to);
    return false;
  }

  play(name) { this.animator?.play(name); }
  playOnce(name) { this.animator?.playOnce(name); }
  setVisible(v) { this.object.visible = !!v; }
  setColor(hex) { this.object.traverse((o) => { if (o.isMesh && o.material?.color) o.material.color.set(hex); }); }

  // Sonido con volumen según la distancia al jugador
  playSound(name, o = {}) {
    const d = this.game.p ? this.position.distanceTo(this.game.p.pos) : 0;
    const v = Math.max(0, 1 - d / (o.distance || 25));
    if (v > 0.02) this.game.audio?.play(name, { ...o, volume: (o.volume ?? 1) * v });
  }

  damage(n, source) {
    if (this.type === 'vehicle') {
      const veh = this.game.vehicles;
      veh.initHandle(this);
      if (this.wrecked) return;
      const from = source?.position || source?.mesh?.position || this.game.p.pos;
      const pt = this.getBox().clampPoint(new V(from.x, this.position.y + 0.9, from.z), new V());
      veh.deform(this, pt, Math.min(0.6, n / 60));
      this.game.audio?.event('hit');
      veh.applyDamage(this, n);
      return;
    }
    if (this.destroyed || this.health <= 0) return;
    this.game.audio?.event('hit');
    this.health -= n;
    this._flash = 0.15;
    this.scripts.forEach((s) => s.call('onDamage', this, n, source));
    if (this.animator?.has('hit') && this.health > 0) this.animator.playOnce('hit');
    if (this.health <= 0) {
      this.health = 0;
      this.scripts.forEach((s) => s.call('onDeath', this));
      this.destroy();
    }
  }

  heal(n) { this.health = Math.min(this.maxHealth || Infinity, this.health + n); }
  // ---- física (objetos dinámicos) ----
  get dynamic() { return !!this.body; }
  // convierte en dinámico (cae, rueda, se empuja) o en estático: self.setDynamic(true, { mass: 20 })
  setDynamic(on = true, cfg = {}) { const P = this.game.physics; if (!P) return; if (on) { const b = P.add(this, { ...(this.data.physics || {}), ...cfg }); b?.setConfig({ ...(this.data.physics || {}), ...cfg }); } else P.remove(this); }
  // empujón en kg·m/s (como AddForce de impulso en Unity); point opcional (mundo) para que gire
  applyImpulse(x, y, z, point) { const b = this.body; if (!b) return; const J = x?.isVector3 ? x.clone() : new V(x || 0, y || 0, z || 0); b.impulse(J, point ? new V().subVectors(this._vec(point), b.x) : null); }
  // cambia la velocidad directamente (m/s)
  setVelocity(x, y, z) { const b = this.body; if (!b) return; if (x?.isVector3) b.v.copy(x); else b.v.set(x || 0, y || 0, z || 0); b.wake(); }
  get velocity() { return this.body ? this.body.v.clone() : new V(); }
  destroy() { if (!this.destroyed) this.game.removeEntity(this); }
  send(targetName, msg, data) { this.game.api.findAll(targetName).forEach((h) => h.scripts.forEach((s) => s.call('onMessage', h, msg, data, this))); }
  shoot(opts = {}) { this.game.shoot({ ...opts, from: 'entity', owner: this }); }

  getBox() {
    if (this.rig && this.type === 'npc') {
      const p = this.position, h = this.rig.height * this.scale.y;
      return this.box.set(new V(p.x - 0.35, p.y, p.z - 0.35), new V(p.x + 0.35, p.y + h, p.z + 0.35));
    }
    if (this.type === 'trigger') {
      const p = this.position, s = this.scale;
      return this.box.set(new V(p.x - s.x / 2, p.y - s.y / 2, p.z - s.z / 2), new V(p.x + s.x / 2, p.y + s.y / 2, p.z + s.z / 2));
    }
    if (this.type === 'pickup') {
      const p = this.position;
      return this.box.set(new V(p.x - 0.5, p.y, p.z - 0.5), new V(p.x + 0.5, p.y + 1.2, p.z + 0.5));
    }
    return visibleBox(this.object, this.box);
  }

  _setFlash(on) {
    // al cambiar de color ya no puede ir en un lote con los demás: vuelve a dibujarse por su cuenta
    if (on) this.game.batcher?.release(this.object);
    this.object.traverse((o) => {
      if (!o.isMesh || !o.material?.emissive) return;
      if (on) { o.userData._em ??= [o.material.emissive.getHex(), o.material.emissiveIntensity]; o.material.emissive.set('#ff2222'); o.material.emissiveIntensity = 1; }
      else if (o.userData._em) { o.material.emissive.setHex(o.userData._em[0]); o.material.emissiveIntensity = o.userData._em[1]; delete o.userData._em; }
    });
  }
}

// ---------- Jugador visto desde los micro-códigos ----------
class PlayerHandle {
  constructor(game) { this.game = game; this.isPlayer = true; this.name = 'Jugador'; this.params = {}; this.vars = {}; }
  get position() { return this.game.p.pos; }
  get object() { return this.game.playerRig.root; }
  get health() { return this.game.p.health; }
  set health(v) { this.game.p.health = clamp(v, 0, this.game.p.maxHealth); }
  get maxHealth() { return this.game.p.maxHealth; }
  get inventory() { return this.game.inventory.map((s) => ({ name: this.game.findItem(s.itemId)?.name, qty: s.qty })); }
  damage(n) { this.game.damagePlayer(n); }
  heal(n) { const p = this.game.p; p.health = Math.min(p.maxHealth, p.health + n); }
  giveItem(ref, qty = 1) { return this.game.giveItem(ref, qty); }
  hasItem(ref, qty = 1) {
    const it = this.game.findItem(ref);
    const s = it && this.game.inventory.find((s) => s.itemId === it.id);
    return !!s && s.qty >= qty;
  }
  removeItem(ref, qty = 1) { return this.game.removeItem(ref, qty); }
  teleport(x, y, z) { const p = this.game.p; p.pos.set(x, y, z); p.vel.set(0, 0, 0); }
  jump(force = 10) { const p = this.game.p; p.vel.y = force; p.onGround = false; }
  // física (para jetpacks, empujes, plataformas de salto…)
  get velocity() { return this.game.p.vel; }
  get onGround() { return this.game.p.onGround; }
  get isGrounded() { return this.game.p.onGround; }
  get speed() { return this.game.p.speed; }
  set speed(v) { this.game.p.speed = Math.max(0, +v || 0); }
  get gravityScale() { return this.game.p.gravityScale ?? 1; }
  set gravityScale(v) { this.game.p.gravityScale = +v; }
  get canJump() { return this.game.p.canJump !== false; }
  set canJump(v) { this.game.p.canJump = !!v; }
  get forward() { const y = this.game.camYaw; return new V(Math.sin(y), 0, Math.cos(y)); }
  // gira la cámara/jugador para mirar hacia un punto u objeto
  face(t) { const v = t?.isVector3 ? t : t?.position || t; if (!v) return; const p = this.game.p.pos; const y = Math.atan2(v.x - p.x, v.z - p.z); this.game.camYaw = y; this.game.p.facing = y; }
  get yaw() { return this.game.camYaw / DEG; }
  set yaw(d) { this.game.camYaw = (+d || 0) * DEG; this.game.p.facing = this.game.camYaw; }
  push(x = 0, y = 0, z = 0) { const p = this.game.p; const v = x?.isVector3 ? x : new V(x, y, z); p.vel.add(v); if (v.y > 0) p.onGround = false; }
  setVelocity(x = 0, y = 0, z = 0) { const p = this.game.p; if (x?.isVector3) p.vel.copy(x); else p.vel.set(x, y, z); if (p.vel.y > 0) p.onGround = false; }
  // vehículos
  get inVehicle() { return this.game.vehicles.driving; }
  get vehicle() { return this.game.vehicles.info(); }
  enterVehicle(ref) { const h = typeof ref === 'string' ? this.game.api.find(ref) : ref; return h ? this.game.vehicles.enter(h) : false; }
  exitVehicle() { this.game.vehicles.exit(); }
  distanceTo(t) { return this.position.distanceTo(t?.isVector3 ? t : t.position); }
  play(n) { this.game.playerAnim.play(n, { force: true }); }
  playOnce(n) { this.game.playerAnim.playOnce(n); }
}

export class PlayMode {
  constructor(container, project, opts = {}) {
    this.container = container;
    this.source = project;
    this.project = clone(project);
    this.autoModel = autoAssignPaintedModel(this.project);
    this.opts = opts;
    this.log = opts.logger || { log: console.log, warn: console.warn, error: console.error };
    this.handles = [];
    this.projectiles = [];
    this.dying = [];
    this.timers = [];
    this.counters = {};
    this.vars = {};
    this.keys = new Set();
    this.time = 0;
    this.ended = false;
    this._listeners = [];
    this._itemScripts = new Map();
    this._colliders = [];
    this._pieceSurfaces = [];
    this.particles = [];
    this.partEmitters = [];
    this.touchMode = opts.touch ?? (typeof matchMedia !== 'undefined' && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches));
    this.touchMove = { x: 0, y: 0 };
    this.touchJump = false;
    this.bm = { on: false, piece: 'wall', mat: 'wood', rot: 0, ghost: null, key: '', target: null, valid: false };
  }

  _on(target, ev, fn, o) { target.addEventListener(ev, fn, o); this._listeners.push([target, ev, fn, o]); }

  start() {
    this._buildDom();
    const getBuffer = this.opts.assets
      ? (id) => Promise.resolve(fromBase64(this.opts.assets[id]))
      : (id) => AssetStore.get(id, this.project.assets?.[id]);
    this.getBuffer = getBuffer;
    setWaterAssetLoader(getBuffer);
    setMarineProject(this.project);
    this.project.audio ??= defaultAudio();
    this.audio = new AudioEngine(this.project, getBuffer);
    if (this.opts.muted && this.audio.master) this.audio.master.gain.value = 0;
    this.ui = new UIRuntime(this, this.root.querySelector('.egd-ui'));
    this._buildApi();
    // Historia: cinemáticas, misiones, gatillos, progreso y sigilo
    this.story = new StorySystem(this);
    this.story.extendApi(this.api);
    this._applyHudParts();
    const splash = this._showSplash();
    const t0 = performance.now();
    const splashCfg = this.project.app?.splash || {};
    const usingSplash = !this.opts.skipSplash && !this.opts.reloading && splashCfg.enabled !== false;   // al reiniciar: sin duración mínima
    const minTime = usingSplash ? (splashCfg.duration ?? 1.5) * 1000 : 0;
    // El editor deja preparados los modelos con sus propios objetos (a veces sin la
    // última pintura de zonas dinámicas). La partida trabaja sobre una copia del
    // proyecto: hay que prepararla de nuevo o la ropa/pelo se pierde al jugar.
    for (const m of this.project.models || []) ModelCache.invalidate(m.id);
    setPartBufferGetter(getBuffer);   // texturas de imagen de las shapes de 🧩 Parts
    // progreso: modelos (personajes, objetos…) 0–60 %, imágenes y sonidos 60–70 %, mundo 70–80 %, gráficos 80–100 %
    let mDone = 0, mTotal = 0, otherDone = 0;
    const otherTotal = 1 + [this.project.audio.music, this.project.audio.menuMusic].filter(Boolean).length;
    const report = () => {
      const fm = mTotal ? mDone / mTotal : 1;
      splash?.progress(0.6 * fm + 0.1 * (otherDone / otherTotal));
      if (mTotal && mDone < mTotal) splash?.status(`Cargando personajes y modelos ${mDone}/${mTotal}…`);
      else splash?.status('Cargando imágenes y sonidos…');
    };
    splash?.status('Cargando…');
    const tasks = [
      ModelCache.prepareAll(this.project, getBuffer, (d, n) => { mDone = d; mTotal = n; report(); }).catch((e) => this.log.warn('Modelos: ' + e.message)),
      this.ui.preloadImages(getBuffer),
      ...[this.project.audio.music, this.project.audio.menuMusic].filter(Boolean).map((r) => { const d = this.audio.find(r); return d && this.audio.ctx ? this.audio.buffer(d).catch(() => {}) : null; }),
    ];
    tasks.slice(1).forEach((t) => Promise.resolve(t).then(() => { otherDone++; report(); }));
    Promise.all(tasks).then(() => new Promise((r) => setTimeout(r, Math.max(0, minTime - (performance.now() - t0))))).then(async () => {
      if (this.disposed) return;
      splash?.status('Construyendo el mundo…');
      splash?.progress(0.72);
      await new Promise((r) => requestAnimationFrame(() => r()));   // que se vea el texto antes del trabajo pesado
      this._startWorld();
      try { await this._warmUp(); } catch (e) { console.warn('Precarga', e); }
      if (splash) { try { await this._gpuWarm(splash); } catch (e) { console.warn('Gráficos', e); } }
      if (this.disposed) return;
      splash?.hide();
      this._afterStart();
    });
    return this;
  }

  // Precarga durante la pantalla de carga: gotas, manchas, campo de charcos, ondas y
  // materiales mojados se compilan antes de mostrar el mundo, para que el primer
  // contacto con el agua (o con la lluvia) no congele la imagen.
  async _warmUp() {
    const W = this.terrain?.water, S = W?.splashes, r = this.renderer;
    // texturas de todos los tipos de lluvia, no solo del activo
    for (const t of this.project?.world?.rainTypes || []) {
      this.weather?._styleTex?.('map', t.texture);
      this.weather?._styleTex?.('normal', t.normalMap);
      this.weather?._styleTex?.('emissive', t.emissiveMap);
    }
    for (const t of this.project?.world?.snowTypes || []) this.weather?._styleTex?.('snow', t.texture);
    if (W?.meshes?.some((m) => m.userData.water)) {
      const wm = W.meshes.find((m) => m.userData.water);
      wm.geometry.computeBoundingBox();
      const c = wm.geometry.boundingBox.getCenter(new V());
      W.splash?.(c.x, c.z, { r: 0.3, mass: 1, silent: true });
      S?.bubbles(c.x, c.y - 1, c.z, 2, 0.2);
      this.post.warm(this.scene, this.camera);
    }
    if (S) {
      // datos reales (fuera de pantalla) para que three.js compile los tres shaders
      // de salpicaduras y suba sus atributos dinámicos al GPU antes del primer frame.
      S.drop(0, -500, 0, 0, -0.1, 0, 0.014, 0.02, 1, this.weather?._rainStyle?.());
      S._wetSplat(0, -500, 0, 0.02, 0.15);
      S.wetImpact(0, -500, 0, 0.01);
      S.puddleRipple(null, 0, 0, 0.2);
      S._updateWet(1 / 60);
      S.aPos.needsUpdate = S.aVel.needsUpdate = S.aParam.needsUpdate = true;
      S.aTint.needsUpdate = S.aUseMap.needsUpdate = true;
      S.aMatA.needsUpdate = S.aMatB.needsUpdate = S.aUseEmit.needsUpdate = true;
      S.wetAttr.w.needsUpdate = S.wetAttr.g.needsUpdate = S.wetAttr.a.needsUpdate = true;
      S.wetAttr.tint.needsUpdate = S.wetAttr.wave.needsUpdate = true;
      S.soilAttr.v.needsUpdate = S.soilAttr.f.needsUpdate = true;
      const vis = [S.points.visible, S.spotMesh.visible, S.puddleMesh.visible];
      S.points.visible = S.spotMesh.visible = S.puddleMesh.visible = true;
      S.points.count = Math.max(1, S.count);
      // Nieve: copo, manto y huella con normal procedural, sin esperar al
      // primer copo real (que podría congelar el primer fotograma).
      if (S.flake) {
        S.flake(0, -500, 0, 0, -0.4, 0, 0.02, this.weather?._snowStyle?.());
        S._snowSplat(0, -500, 0, 0.25, 0.6);
        S.snowDent(0, 0, 0.16, 1);
        S._updateSnow(1 / 60);
        S.snowAttr.w.needsUpdate = S.snowAttr.g.needsUpdate = S.snowAttr.a.needsUpdate = true;
        S.dentAttr.v.needsUpdate = S.dentAttr.f.needsUpdate = true;
      }
      S.snowMesh.visible = S.dentMesh.visible = true;
      try { r.compile(this.scene, this.camera); } catch { /* nada */ }
      S.points.visible = vis[0]; S.spotMesh.visible = vis[1]; S.puddleMesh.visible = vis[2];
      S.clearWet(); S.clearSnow(); S.count = 0; S.points.count = 0;
    }
    // clonar los materiales mojados ahora, no en el primer chapuzón
    wettable(this.playerRig.root);
    for (const h of this.handles || []) if (h.object) wettable(h.object);
    // lo mismo para la refracción por textura (cristales): clonar antes de compilar
    refractable(this.playerRig.root);
    for (const h of this.handles || []) if (h.object) refractable(h.object);
    // Mojar/refractar clonan materiales: vuelve a enganchar el desplazamiento de
    // vértices de las zonas dinámicas sobre los materiales que se usan en juego.
    rebindDynMaterials(this.playerRig);
    for (const h of this.handles || []) {
      const rig = h.object?.userData?.rig || h.rig;
      if (rig?.dyn) rebindDynMaterials(rig);
    }
    this._splash(0, -500, 0, 0.1);
    try { r.compile(this.scene, this.camera); } catch { /* nada */ }
  }

  // Pantalla de carga (splash) configurable en la pestaña Interfaz
  // Pantalla de carga: se queda hasta que el juego está listo de verdad (modelos, mundo y gráficos).
  // Se configura en 🖼️ Interfaz → App: fondo, imagen de fondo, logo, textos, barra y consejos.
  _showSplash() {
    if (this.opts.skipSplash && !this.opts.reloading) return null;
    const cfg = this.project.app?.splash || {};
    if (cfg.enabled === false) return null;
    const el = document.createElement('div');
    el.className = 'egd-splash';
    el.style.backgroundColor = cfg.bg || '#0b1d2a';
    el.style.color = cfg.textColor || '#ffffff';
    if (cfg.bgImage) this.getBuffer(cfg.bgImage).then((b) => { if (b) el.style.backgroundImage = `url(${URL.createObjectURL(new Blob([b]))})`; }).catch(() => {});
    if (cfg.image) {
      const img = document.createElement('img');
      this.getBuffer(cfg.image).then((b) => { img.src = URL.createObjectURL(new Blob([b])); }).catch(() => {});
      el.append(img);
    }
    if (cfg.text !== '') { const h = document.createElement('h1'); h.textContent = cfg.text ?? this.project.name; el.append(h); }
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.innerHTML = '<i></i>';
    if (cfg.showBar === false) bar.style.visibility = 'hidden';
    if (cfg.barColor) bar.firstChild.style.background = cfg.barColor;
    el.append(bar);
    const st = document.createElement('div');
    st.className = 'st';
    st.textContent = cfg.loadingText ?? 'Cargando…';
    el.append(st);
    const tips = String(cfg.tips || '').split('\n').map((t) => t.trim()).filter(Boolean);
    if (tips.length) {
      const tp = document.createElement('div');
      tp.className = 'tip';
      tp.textContent = '💡 ' + tips[Math.floor(Math.random() * tips.length)];
      el.append(tp);
    }
    this.root.append(el);
    let shown = 0;
    return {
      // la barra nunca retrocede
      progress: (f) => { shown = Math.max(shown, Math.min(1, f)); bar.firstChild.style.width = Math.round(shown * 100) + '%'; },
      status: (t) => { st.textContent = cfg.showStatus === false ? (cfg.loadingText ?? 'Cargando…') : t; },
      hide: () => { el.style.opacity = '0'; setTimeout(() => el.remove(), 450); },
    };
  }

  // Sube a la tarjeta gráfica las texturas y prepara los materiales de todo el mundo antes de enseñarlo,
  // para que al quitar la pantalla de carga no se vea el mundo congelado o a medias.
  async _gpuWarm(splash, from = 0.8) {
    const r = this.renderer;
    if (!r || this.disposed) return;
    const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res(performance.now())));
    splash?.status('Preparando los gráficos…');
    const texs = new Set();
    const addTex = (v) => { if (v?.isTexture && !v.isRenderTargetTexture && v.image) texs.add(v); };
    this.scene.traverse((o) => {
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        for (const k in m) addTex(m[k]);
        if (m.uniforms) for (const u of Object.values(m.uniforms)) addTex(u?.value);
      }
    });
    let i = 0;
    for (const t of texs) {
      try { r.initTexture(t); } catch { /* nada */ }
      if (++i % 6 === 0) { splash?.progress(from + (0.97 - from) * 0.6 * (i / texs.size)); await nextFrame(); if (this.disposed) return; }
    }
    try { if (r.compileAsync) await r.compileAsync(this.scene, this.camera); else r.compile(this.scene, this.camera); } catch { /* nada */ }
    splash?.progress(from + (0.97 - from) * 0.85);
    // unos fotogramas de verdad detrás de la pantalla de carga, hasta que vayan fluidos (máx. 4 s)
    let last = await nextFrame();
    const t0 = last;
    let smooth = 0;
    while (smooth < 3 && last - t0 < 4000 && !this.disposed) {
      const now = await nextFrame();
      smooth = now - last < 120 ? smooth + 1 : 0;
      last = now;
    }
    splash?.progress(1);
  }

  // Menú principal y HUD tras cargar
  _afterStart() {
    for (const s of this.ui.screens.filter((x) => x.role === 'hud')) this.ui.show(s);
    const main = this.ui.screens.find((x) => x.role === 'main');
    if (main && !this.opts.skipMenu) {
      this.hud.click.style.display = 'none';
      this.ui.show(main);
    } else {
      this.started = true;
      if (this.project.audio.music) this.audio.playMusic(this.project.audio.music);
    }
    if (this.opts.openScreen) { const sc = this.ui.find(this.opts.openScreen); if (sc && sc.role !== 'hud') this.ui.show(sc); }
  }

  _applyHudParts() {
    const h = this.project.ui?.hud || {};
    const q = (sel) => this.root.querySelector(sel);
    q('.egd-hp')?.classList.toggle('egd-hidden', h.health === false);
    q('.egd-hotbar')?.classList.toggle('egd-hidden', h.hotbar === false);
    q('.egd-counters')?.classList.toggle('egd-hidden', h.counters === false);
    q('.egd-cross')?.classList.toggle('egd-hidden', h.crosshair === false);
    q('.egd-touch')?.classList.toggle('egd-hidden', h.touch === false);
  }

  _safeCall(fn, ...args) {
    try { return fn(...args); } catch (e) { this.log.error('Error en un micro-código (interfaz): ' + e.message); }
  }

  pause() {
    if (this.ended || this.ui?.paused) return;
    const ps = this.ui?.screens.find((x) => x.role === 'pause');
    if (ps) { this.ui.show(ps); this.audio?.pauseMusic(); }
    else if (document.pointerLockElement) document.exitPointerLock();
  }

  toggleMusic() {
    this.musicMuted = !this.musicMuted;
    this.audio?.setMusicVolume(this.musicMuted ? 0 : this.project.audio?.musicVolume ?? 0.5);
  }

  quit() {
    if (this.opts.onExit) this.opts.onExit();
    else { this.toast('Cerrando…'); setTimeout(() => window.close(), 200); }
  }

  _startWorld() {
    if (this.touchMode) this.hud.click.querySelector('p').innerHTML = 'Toca para jugar<br>Dedo izquierdo: mover · Dedo derecho: cámara<br>⤒ saltar · ⚔ usar/atacar · E interactuar · 🔨 construir<br>Gira el móvil en horizontal para jugar mejor';
    else this.hud.click.querySelector('p').innerHTML = this._clickHelp;
    this._buildWorld();
    this._buildPlayer();
    this._bindInput();
    const B = this.project.player?.building;
    if (B?.enabled && B.requireMaterials) for (const [k, v] of Object.entries(B.startMaterials || {})) this.counters[k] = v || 0;
    for (const h of this.handles.slice()) h.scripts.forEach((s) => s.call('onStart', h));
    // la historia (y su intro) empieza al pulsar «Jugar» en el menú: con el menú abierto el juego está en pausa
    // y la cinemática se quedaba congelada en su primer fotograma, tapando además el menú
    this._storyBegun = false;
    this._updateHotbar();
    this._updateCounters();
    this.clock = new THREE.Clock();
    applyScene(this.scene, this.camera);
    this.renderer.setAnimationLoop(() => this._tick());
    return this;
  }

  // ---------- Construcción ----------
  _buildDom() {
    if (!document.getElementById('egd-play-css')) {
      const st = document.createElement('style');
      st.id = 'egd-play-css';
      st.textContent = HUD_CSS + UI_CSS;
      document.head.appendChild(st);
    }
    this.root = document.createElement('div');
    this.root.className = 'egd-play';
    this._clickHelp = `Haz clic para jugar<br>WASD mover · Ratón cámara · Rueda zoom · Espacio saltar · Shift correr<br>E interactuar · Clic usar objeto · 1-9 equipar · Esc pausa${this.project.player?.building?.enabled ? '<br>Construir: Z muro · X suelo · C escalera · V tejado · Q salir · Pico = recoger materiales' : ''}`;
    this.root.innerHTML = `
      <div class="egd-hud">
        <div class="egd-hurt"></div>
        <div class="egd-cross"></div><div class="egd-ring"></div><div class="egd-ring-label"></div>
        <div class="egd-hp"><div class="egd-hp-fill"></div><span></span></div>
        <div class="egd-counters"></div>
        <div class="egd-hotbar"></div><div class="egd-vehbar"><i></i><span></span></div>
        <div class="egd-hint"></div>
        <div class="egd-action"><div class="lbl"></div><div class="dia"><span></span></div></div>
        <div class="egd-build"></div>
        <div class="egd-toasts"></div>
        <div class="egd-ui"></div>
        <div class="egd-click"><h2>${this.project.name || 'Juego'}</h2><p>Haz clic para jugar<br>WASD mover · Ratón cámara · Rueda zoom · Espacio saltar · Shift correr<br>E interactuar · Clic usar objeto · 1-9 equipar · Esc pausa${this.project.player?.building?.enabled ? '<br>Construir: Z muro · X suelo · C escalera · V tejado · Q salir · Pico = recoger materiales' : ''}</p></div>
        <div class="egd-end"><h1></h1><div class="egd-end-btns"></div></div>
        <div class="egd-touch">
          <div class="egd-joyhint">Arrastra<br>para mover</div>
          <div class="egd-joy"><i></i></div>
          <div class="egd-topbtns"><button class="egd-sb" data-a="fs">⛶</button><button class="egd-sb" data-a="zin">＋</button><button class="egd-sb" data-a="zout">－</button><button class="egd-sb" data-a="pause">⏸</button></div>
          <div class="egd-buildbar"></div>
          <div class="egd-tbtns">
            <button class="egd-tb" data-a="build" title="Construir">🔨</button>
            <button class="egd-tb" data-a="interact" title="Interactuar">E</button>
            <button class="egd-tb" data-a="jump" title="Saltar">⤒</button>
            <button class="egd-tb" data-a="crouch" title="Agacharse">🧎</button>
            <button class="egd-tb big" data-a="use" title="Usar / atacar / colocar">⚔</button>
          </div>
        </div>
      </div>`;
    this.container.appendChild(this.root);
    const q = (s) => this.root.querySelector(s);
    this.hud = { action: q('.egd-action'), actionLbl: q('.egd-action .lbl'), actionDia: q('.egd-action .dia'), hpFill: q('.egd-hp-fill'), hpText: q('.egd-hp span'), counters: q('.egd-counters'), hotbar: q('.egd-hotbar'), vehbar: q('.egd-vehbar'), ring: q('.egd-ring'), ringLabel: q('.egd-ring-label'), hint: q('.egd-hint'), build: q('.egd-build'), toasts: q('.egd-toasts'), click: q('.egd-click'), end: q('.egd-end'), hurt: q('.egd-hurt'), joy: q('.egd-joy'), joyKnob: q('.egd-joy i'), joyHint: q('.egd-joyhint'), buildbar: q('.egd-buildbar'), useBtn: q('.egd-tb[data-a=use]'), buildBtn: q('.egd-tb[data-a=build]') };
    if (this.touchMode) {
      this.root.classList.add('touch');
      this.noLock = true;
      this.hud.click.querySelector('p').innerHTML = 'Toca para jugar<br>Dedo izquierdo: mover · Dedo derecho: cámara<br>⤒ saltar · ⚔ usar/atacar · E interactuar · 🔨 construir' + '<br>Gira el móvil en horizontal para jugar mejor';
      if (!this.project.player?.building?.enabled) q('.egd-tb[data-a=build]').style.visibility = 'hidden';
    }
    if (this.opts.onExit) {
      const b = document.createElement('button');
      b.className = 'egd-stop';
      b.textContent = '■ Detener';
      b.onclick = () => this.opts.onExit();
      q('.egd-hud').appendChild(b);
    }

    if (!this.opts.keepGraphics) loadGraphics(this.project.graphics);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    applyRenderer(this.renderer);
    this.post = new PostFX(this.renderer);
    this.fps = new FpsMeter(this.root);
    const QN = { high: 'Alta', medium: 'Media', low: 'Baja', minimal: 'Mínima', res: 'menos resolución' };
    this.autoQ = new AutoQuality((q) => this.toast?.(`Iba lento: calidad gráfica ${QN[q] || q} (se cambia en Opciones gráficas)`, 4));
    this.canvas = this.renderer.domElement;
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this._ctxLost = true; });
    this.canvas.addEventListener('webglcontextrestored', () => { this._ctxLost = false; this._resize(); });
    this.root.prepend(this.canvas);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 800);
    this._resize = () => {
      const w = this.root.clientWidth || 1, h = this.root.clientHeight || 1;
      applyRenderer(this.renderer, getGraphics(), w, h);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.post.setSize();
    };
    // cambiar la calidad en pleno juego
    this._offGfx = onGraphicsChange((g, prev) => {
      applyRenderer(this.renderer, g);
      if (this.renderer.userData?.tmChanged) { this.scene.userData.tmChanged = true; this.renderer.userData.tmChanged = false; }
      this._resize();
      applyScene(this.scene, this.camera, g);
      if (g.water !== prev.water || g.particles !== prev.particles || g.marineDensity !== prev.marineDensity) this.terrain?.rebuildWater();
      if (g.grassDensity !== prev.grassDensity) this.terrain?.rebuildGrass();
    });
    this._ro = new ResizeObserver(this._resize);
    this._ro.observe(this.root);
    this._resize();
  }

  _buildApi() {
    const game = this;
    this.api = {
      get time() { return game.time; },
      get player() { return game.playerHandle; },
      vars: this.vars,
      log: (...a) => game.log.log('[micro-código] ' + a.join(' ')),
      toast: (m, secs) => game.toast(String(m), secs),
      vec: (x = 0, y = 0, z = 0) => new V(x, y, z),
      rad: (d) => d * DEG,
      deg: (r) => r / DEG,
      random: (a = 0, b = 1) => a + Math.random() * (b - a),
      randomInt: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
      find: (name) => game.handles.find((h) => !h.destroyed && h.name === name) || null,
      findById: (id) => game.handles.find((h) => !h.destroyed && h.id === id) || null,
      getItem: (ref) => game.findItem(ref) || null,
      findAll: (name) => game.handles.filter((h) => !h.destroyed && h.name === name),
      spawn: (def) => game.spawn(def),
      shoot: (opts = {}) => game.shoot({ ...opts, from: 'player' }),
      groundAt: (x, z) => game.terrain.heightAt(x, z),
      addCounter: (n, v = 1) => { game.counters[n] = (game.counters[n] || 0) + v; game._updateCounters(); if (v > 0) game.audio?.event('coin'); game.story?.emit('counter', { name: n, value: game.counters[n], delta: v }); return game.counters[n]; },
      setCounter: (n, v) => { const d = v - (game.counters[n] || 0); game.counters[n] = v; game._updateCounters(); game.story?.emit('counter', { name: n, value: v, delta: d }); },
      getCounter: (n) => game.counters[n] || 0,
      win: (msg) => game.end(true, msg),
      lose: (msg) => game.end(false, msg),
      key: (code) => game.keys.has(code) || (code === 'Space' && !!game.touchJumpHeld),
      broadcast: (msg, data) => game.handles.forEach((h) => h.scripts.forEach((s) => s.call('onMessage', h, msg, data))),
      // música y sonidos
      music: {
        play: (name, o) => game.audio?.playMusic(name, o),
        stop: (fade = 1) => game.audio?.stopMusic(fade),
        pause: () => game.audio?.pauseMusic(),
        resume: () => game.audio?.resumeMusic(),
        volume: (v) => game.audio?.setMusicVolume(v),
        get current() { return game.audio?.music?.def?.name || null; },
      },
      sound: {
        play: (name, o) => game.audio?.play(name, o),
        volume: (v) => game.audio?.setSfxVolume(v),
      },
      // interfaz: pantallas, menús y HUD
      ui: game.ui.makeApi(),
      hud: {
        set: (part, visible) => { (game.project.ui ??= {}).hud ??= {}; game.project.ui.hud[part] = !!visible; game._applyHudParts(); },
        show: (part) => game.api.hud.set(part, true),
        hide: (part) => game.api.hud.set(part, false),
        ring: (value, o) => game.setAimRing(value, o),
      },
      water: {
        ripple: (x, z, radius = 1, strength = 1) => game.terrain.water?.disturb(x?.x ?? x, x?.z ?? z, radius, strength),
        surfaceAt: (x, z) => game.terrain.water?.surfaceAt(x?.x ?? x, x?.z ?? z) ?? null,
        isIn: (h) => { const p = h?.position || game.p.pos; const s = game.terrain.water?.surfaceAt(p.x, p.z); return s != null && p.y < s; },
        // marea: sube (+) o baja (-) toda el agua (no la lava) tantos metros, poco a poco en "segundos"
        setTide: (metros, segundos = 0) => game.terrain.water?.setTide(metros, segundos),
        get tide() { return game.terrain.water?.tide ?? 0; },
        // chapuzón a mano: tamaño (radio m), masa (kg), velocidad de caída (m/s)
        splash: (x, z, tamaño = 1, masa = 80, velocidad = 8) => game.terrain.water?.splash(x?.x ?? x, x?.z ?? z, { size: tamaño, mass: masa, speed: velocidad }),
        foam: (x, z, radio = 1, cantidad = 0.6) => game.terrain.water?.foam(x?.x ?? x, x?.z ?? z, radio, radio, cantidad),
      },
      // hora del día: setTime(14.5) = 14:30 · setDayCycle(true, minutosPorDía)
      world: {
        get time() { return game.env.time; },
        setTime: (h) => game.env.setTime(+h || 0),
        setDayCycle: (on = true, minutos) => { game.env.cycle = !!on; if (minutos) game.env.minutes = +minutos; },
        get isNight() { return game.env.nightK > 0.5; },
        get night() { return game.env.nightK; },
      },
      // Clima: varias capas a la vez (lluvia + viento + rayos + nublado…)
      // La API se crea antes del mundo, así que todo va por closures sobre game.weather.
      weather: (() => {
        const W = () => game.weather;
        const set = (o, s = 1) => W()?.set(o, s);
        const one = (k, v, s = 1) => set({ [k]: v }, s);
        const wind = (f, s = 1, dir, rachas) => {
          if (f && typeof f === 'object') return W()?.set(f, typeof s === 'number' ? s : (f.secs ?? 1));
          const o = { wind: f };
          if (dir !== undefined) o.windDir = dir;
          if (rachas !== undefined) o.gusts = rachas;
          return set(o, s);
        };
        return {
          set,
          get: () => W()?.snapshot() ?? null,
          get state() { return W()?.snapshot() ?? null; },
          get target() { return W() ? { ...W().target } : null; },
          level: (n) => W()?.level(n) ?? 0,
          rain: (v, s = 1) => one('rain', v, s), lluvia: (v, s = 1) => one('rain', v, s),
          snow: (v, s = 1) => one('snow', v, s), nieve: (v, s = 1) => one('snow', v, s),
          copos: (v, s = 1) => one('snow', v, s),
          // Con un segundo objeto se configura el tipo (opciones de copo); sin él solo se elige.
          snowType: (id, patch) => patch ? W()?.setType?.('snow', id, patch) : set({ snowType: id }, 0),
          tipoNieve: (id, patch) => patch ? W()?.setType?.('snow', id, patch) : set({ snowType: id }, 0),
          snowTypes: () => W()?.snowTypes() ?? [],
          get currentSnowType() { return W()?.snapshot()?.snowType ?? 'copo'; },
          clearSnow: () => game.terrain?.water?.splashes?.clearSnow?.(),
          clouds: (v, s = 1) => one('clouds', v, s), nublado: (v, s = 1) => one('clouds', v, s),
          sun: (v, s = 1) => one('sun', v, s), soleado: (v, s = 1) => one('sun', v, s),
          wind, viento: wind,
          lightning: (v, s = 1) => one('lightning', v, s), rayos: (v, s = 1) => one('lightning', v, s),
          haze: (v, s = 1) => one('haze', v, s), niebla: (v, s = 1) => one('haze', v, s),
          // Tipos de lluvia: cada tipo define gotas, tamaño, color, material y textura.
          rainType: (id, patch) => patch ? W()?.setType?.('rain', id, patch) : set({ rainType: id }, 0),
          tipoLluvia: (id, patch) => patch ? W()?.setType?.('rain', id, patch) : set({ rainType: id }, 0),
          rainTypes: () => W()?.rainTypes() ?? [],
          get currentRainType() { return W()?.snapshot()?.rainType ?? 'agua'; },
          preset: (n, s = 2) => W()?.preset(n, s),
          nevada: (s = 2) => W()?.preset('nevada', s), snowfall: (s = 2) => W()?.preset('nevada', s),
          ventisca: (s = 2) => W()?.preset('ventisca', s), blizzard: (s = 2) => W()?.preset('ventisca', s),
          tormenta: (s = 2) => W()?.preset('tormenta', s), storm: (s = 2) => W()?.preset('tormenta', s),
          huracan: (s = 2) => W()?.preset('huracan', s), hurricane: (s = 2) => W()?.preset('huracan', s),
          clear: (s = 2) => W()?.clear(s), despejar: (s = 2) => W()?.despejar(s),
          strike: () => W()?.strike(), rayo: () => W()?.strike(),
          get flash() { return W()?.flash ?? 0; },
        };
      })(),
      pause: () => game.pause(),
      // cámara del juego (THREE.PerspectiveCamera): posición, orientación, getWorldDirection…
      get camera() { return game.camera; },
      // ¿se ven a y b? (nada sólido entre medias: muros, puertas cerradas, muebles). a/b: Vector3 o handle (usa sus ojos)
      lineOfSight: (a, b, o = {}) => game.lineOfSight(a, b, o),
      // Botones táctiles extra (Android): api.touch.add('🔦', 'KeyF') o { hold: true } para mantener pulsado
      touch: {
        add: (label, code, o = {}) => game.addTouchButton(label, code, o),
        get enabled() { return !!game.touchMode; },
      },
    };
  }

  // ---------- Línea de visión (raycast contra lo sólido) ----------
  _eyeOf(t, h = 1.6) {
    if (t?.isVector3) return t.clone();
    if (t?.isPlayer) return new V(this.p.pos.x, this.p.pos.y + 1.5, this.p.pos.z);
    if (t?.position?.isVector3) return new V(t.position.x, t.position.y + (t.type === 'npc' ? h : 0), t.position.z);
    return new V(t?.x || 0, t?.y || 0, t?.z || 0);
  }

  lineOfSight(a, b, o = {}) {
    const from = this._eyeOf(a), to = this._eyeOf(b);
    const dir = new V().subVectors(to, from);
    const dist = dir.length();
    if (dist < 0.05) return true;
    dir.divideScalar(dist);
    const ray = (this._losRay ??= new THREE.Raycaster());
    ray.set(from, dir);
    ray.near = 0.05;
    ray.far = Math.max(0.05, dist - 0.1);
    const skip = new Set([a, b, ...(o.ignore || [])].filter((x) => x && !x.isVector3));
    const objs = [];
    for (const h of this.handles) {
      if (h.destroyed || !h.collidable || skip.has(h) || !h.object.visible) continue;
      if (h.type === 'npc' || h.type === 'trigger' || h.type === 'light' || h.type === 'pickup' || h.type === 'spawn' || h.type === 'particles') continue;
      // descarte rápido por caja
      const bx = h.getBox();
      if (bx.isEmpty() || !ray.ray.intersectsBox(bx)) continue;
      objs.push(h.object);
    }
    if (!objs.length) return true;
    const hits = ray.intersectObjects(objs, true);
    // las mallas en lote no se dibujan solas (visible = false) pero siguen tapando la vista
    return !hits.some((x) => x.object.isMesh && (x.object.visible || x.object.userData.egdBatched) && x.distance < ray.far);
  }

  // ---------- Botones táctiles añadidos por los micro-códigos ----------
  addTouchButton(label, code, o = {}) {
    if (!this.touchMode || !this.root) return null;
    const box = this.root.querySelector('.egd-tbtns');
    if (!box) return null;
    this._touchExtra ??= new Map();
    if (this._touchExtra.has(code)) return this._touchExtra.get(code);
    const b = document.createElement('button');
    b.className = 'egd-tb';
    b.textContent = label;
    b.title = o.title || code;
    if (o.small !== false) { b.style.width = b.style.height = '54px'; b.style.fontSize = '18px'; }
    box.prepend(b);
    const up = () => { if (o.hold) this.keys.delete(code); b.classList.remove('on'); };
    this._on(b, 'pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!this.touchStarted) { this.touchStarted = true; this.hud.click.style.display = 'none'; }
      b.classList.add('on');
      this.keys.add(code);
      // pulsación corta: se mantiene un instante para que los micro-códigos la lean
      if (!o.hold) this.timers.push({ t: 0.15, fn: () => { this.keys.delete(code); b.classList.remove('on'); } });
    });
    this._on(b, 'pointerup', up);
    this._on(b, 'pointercancel', up);
    this._on(b, 'pointerleave', up);
    this._touchExtra.set(code, b);
    return b;
  }

  _buildWorld() {
    this.scene = new THREE.Scene();
    ensureProjectParts(this.project);
    this.env = setupEnvironment(this.scene, this.project.world);
    this.terrain = new Terrain(this.project.world);
    this.scene.add(this.terrain.group);
    this.weather = new WeatherSystem(this);
    // Las gotas y los copos necesitan la superficie real desde el primer frame:
    // si se deja para el primer contacto, atraviesan tejados y suelos de modelos.
    this._bindWaterGround();
    this.spawnPoint = new V(0, 2, 0);
    this.spawnYaw = 0;
    for (const ent of this.project.entities) {
      // Un objeto desactivado no existe en la partida (no se ve, no colisiona
      // y no ejecuta sus micro-códigos), pero sigue guardado en el proyecto.
      if (ent.active === false) continue;
      if (ent.type === 'spawn') {
        this.spawnPoint.fromArray(ent.position);
        this.spawnYaw = ent.rotation[1] * DEG;
        continue;
      }
      this._addEntity(ent);
    }
    // las paredes recortan el borde de los suelos que pisan (si no, ocupan el mismo sitio y parpadean)
    try { fitFloorsToWalls(this.handles.filter((h) => h.type === 'build').map((h) => h.object)); } catch (e) { console.warn('Suelos:', e); }
  }

  findScript(ref) {
    if (!ref) return null;
    const r = String(ref).toLowerCase();
    return this.project.scripts.find((s) => s.id === ref || s.name.toLowerCase() === r) || null;
  }

  findItem(ref) {
    if (!ref) return null;
    const r = String(ref).toLowerCase();
    return this.project.items.find((i) => i.id === ref || i.name.toLowerCase() === r) || null;
  }

  _addEntity(ent) {
    const obj = buildEntityObject(ent, this.project, { editor: false, getBuffer: this.getBuffer });
    obj.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone(); });
    if (ent.visible === false) obj.visible = false;
    // distancia de visión (las luces no: quitarlas recompila todos los materiales)
    let light = false; obj.traverse((o) => { if (o.isLight) light = true; });
    if (!light) obj.userData.cullKind = ent.type === 'prop' ? 'prop' : 'object';
    this.scene.add(obj);
    for (const pe of obj.userData.particleEmitters || []) {
      pe.setHelperVisible(this.project.world?.showParticleHelpers !== false);
      this.partEmitters.push(pe);
    }
    if (ent.type === 'build') {
      const part = ent.partId ? (this.project.parts || []).find((p) => p.id === ent.partId) : null;
      if (part) this.partEmitters.push(...createPartEmitters(obj, resolvePart(part, ent.variant)));
    }
    const h = new EntityHandle(this, ent, obj);
    for (const s of ent.scripts || []) {
      const def = this.findScript(s.scriptId);
      if (def) h.scripts.push(new ScriptInstance(def, h, this.api, s.params || {}, this.log));
      else this.log.warn(`Micro-código no encontrado en "${ent.name}"`);
    }
    this.handles.push(h);
    if (this.physics && physicsOf(ent)) this.physics.add(h, physicsOf(ent));
    return h;
  }

  spawn(def = {}) {
    const d = { ...def };
    if (d.position?.isVector3) d.position = d.position.toArray();
    if (d.characterName) { const c = this.project.characters.find((c) => c.name === d.characterName); if (c) d.characterId = c.id; delete d.characterName; }
    if (d.type === 'npc' && !d.characterId) d.characterId = this.project.characters[0]?.id;
    if (d.itemName) { const it = this.findItem(d.itemName); if (it) d.itemId = it.id; delete d.itemName; }
    if (d.scripts) {
      d.scripts = d.scripts.map((s) => {
        if (typeof s === 'string') s = { script: s };
        const sd = this.findScript(s.scriptId || s.script);
        return sd ? { scriptId: sd.id, params: s.params || {} } : null;
      }).filter(Boolean);
    }
    const h = this._addEntity(createEntity(d.type || 'primitive', d));
    h.scripts.forEach((s) => s.call('onStart', h));
    return h;
  }

  removeEntity(h) {
    if (h.destroyed) return;
    h.destroyed = true;
    if (this._grips) for (const [key, st] of this._grips) if (st.h === h) this._grips.delete(key);
    this.partEmitters = this.partEmitters.filter((e) => {
      if (e.points.parent !== h.object) return true;
      e.dispose();
      return false;
    });
    this.story?.emit('death', { name: h.name, type: h.type, id: h.id, position: h.position.toArray() });
    if (h.type === 'build' || h.type === 'prop' || h.type === 'primitive' || h.type === 'composite') { this._debris(h); if (h.maxHealth > 0 || h.type === 'build') this.audio?.event('break'); }
    this.dying.push({ obj: h.object, t: 0.25, s: h.object.scale.clone() });
  }

  // Trozos que salen volando al romper algo
  _debris(h) {
    let color = null;
    h.object.traverse((o) => { if (!color && o.isMesh && o.material?.color) color = '#' + o.material.color.getHexString(); });
    const box = h.getBox(), c = new V(), size = new V();
    box.getCenter(c);
    box.getSize(size);
    const geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshStandardMaterial({ color: color || '#999999', roughness: 0.9 });
    const n = Math.min(14, 6 + Math.round(size.length() * 1.5));
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.scale.setScalar(0.15 + Math.random() * 0.35);
      m.position.set(c.x + (Math.random() - 0.5) * size.x, c.y + (Math.random() - 0.5) * size.y, c.z + (Math.random() - 0.5) * size.z);
      m.castShadow = true;
      this.scene.add(m);
      this.particles.push({ m, v: new V((Math.random() - 0.5) * 7, 3 + Math.random() * 5, (Math.random() - 0.5) * 7), r: new V(Math.random() * 8, Math.random() * 8, 0), life: 1.4 + Math.random() * 0.6 });
    }
  }

  _updateParticles(dt) {
    for (const pt of this.particles) {
      pt.life -= dt;
      pt.v.y -= GRAVITY * dt;
      pt.m.position.addScaledVector(pt.v, dt);
      pt.m.rotation.x += pt.r.x * dt;
      pt.m.rotation.y += pt.r.y * dt;
      const ws = this.terrain.water?.surfaceAt(pt.m.position.x, pt.m.position.z);
      if (ws != null && pt.m.position.y < ws - 0.05 && pt.v.y < 0) pt.life = Math.min(pt.life, 0.01);
      const g = this.terrain.heightAt(pt.m.position.x, pt.m.position.z);
      if (pt.m.position.y < g) { pt.m.position.y = g; pt.v.multiplyScalar(0.4); pt.v.y = Math.abs(pt.v.y) * 0.3; }
      if (pt.life < 0.4) pt.m.scale.multiplyScalar(0.9);
      if (pt.life <= 0) this.scene.remove(pt.m);
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
    // Emisores definidos en las piezas de 🧩 Parts (chispas, goteo, humo).
    for (const e of this.partEmitters) if (e.points.parent) e.update(dt);
  }

  // ---------- Modo construcción (estilo Fortnite) ----------
  _selectPiece(code) {
    const list = BUILD_KEYS[code], b = this.bm;
    if (b.on && list.includes(b.piece)) b.piece = list[(list.indexOf(b.piece) + 1) % list.length];
    else b.piece = list[0];
    b.on = true;
    b.key = '';
  }

  _exitBuild() {
    const b = this.bm;
    b.on = false;
    this.root.classList.remove('building');
    this.hud.buildBtn?.classList.remove('on');
    if (this.hud.useBtn) this.hud.useBtn.textContent = '⚔';
    if (b.ghost) { this.scene.remove(b.ghost); disposeObject(b.ghost); b.ghost = null; }
    b.key = '';
    this.hud.build.style.display = 'none';
  }

  _buildTarget() {
    const C = MODULE.cell, Hh = MODULE.height, p = this.p, b = this.bm;
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const axisX = Math.abs(fx) > Math.abs(fz);
    const sx = axisX ? Math.sign(fx) : 0, sz = axisX ? 0 : Math.sign(fz);
    const ci = Math.floor(p.pos.x / C), cj = Math.floor(p.pos.z / C);
    const lvl = Math.floor((p.pos.y + 1) / Hh) * Hh;
    const dirRot = axisX ? (sx > 0 ? 90 : 270) : (sz > 0 ? 0 : 180);
    const front = [(ci + 0.5 + sx) * C, (cj + 0.5 + sz) * C];
    let pos, rot = 0;
    if (b.piece.startsWith('wall')) {
      pos = axisX ? [(ci + (sx > 0 ? 1 : 0)) * C, lvl, (cj + 0.5) * C] : [(ci + 0.5) * C, lvl, (cj + (sz > 0 ? 1 : 0)) * C];
      rot = axisX ? 90 : 0;
    } else if (b.piece === 'floor') pos = [front[0], lvl, front[1]];
    else if (b.piece === 'stairs') { pos = [front[0], lvl, front[1]]; rot = dirRot; }
    else { pos = [front[0], lvl + Hh, front[1]]; rot = dirRot; }
    return { pos, rot: (rot + b.rot) % 360 };
  }

  _buildCost() {
    const B = this.project.player.building;
    return { name: BUILD_MATERIALS[this.bm.mat].harvest, cost: B.requireMaterials ? B.cost || 0 : 0 };
  }

  _pieceExists(piece, pos, rot) {
    const wallish = (pc) => pc.startsWith('wall') || pc === 'halfWall';
    const at = new V(...pos);
    return this.handles.some((h) => {
      if (h.destroyed || h.type !== 'build') return false;
      const pc = h.data.piece;
      if (!(pc === piece || (wallish(pc) && wallish(piece)))) return false;
      if (h.position.distanceTo(at) > 0.3) return false;
      if (!wallish(piece)) return true;
      const a = ((Math.round(h.rotation.y / DEG) % 180) + 180) % 180, b = ((rot % 180) + 180) % 180;
      return a === b;
    });
  }

  _updateBuild() {
    const b = this.bm;
    if (!b.on) return;
    const key = b.piece + b.mat;
    if (b.key !== key) {
      if (b.ghost) { this.scene.remove(b.ghost); disposeObject(b.ghost); }
      b.ghost = buildPieceObject({ piece: b.piece, material: b.mat, position: [0, 0, 0] }, { ghost: true });
      this.scene.add(b.ghost);
      b.key = key;
    }
    const t = this._buildTarget();
    b.target = t;
    b.ghost.position.set(...t.pos);
    b.ghost.rotation.y = t.rot * DEG;
    const { name, cost } = this._buildCost();
    b.valid = (this.counters[name] ?? 0) >= cost && !this._pieceExists(b.piece, t.pos, t.rot);
    b.ghost.traverse((o) => { if (o.isMesh) o.material.color.set(b.valid ? '#58d0ff' : '#ff4a4a'); });
    this.hud.build.style.display = 'block';
    this.hud.build.innerHTML = `🔨 <b>${BUILD_PIECES[b.piece].name}</b> · ${BUILD_MATERIALS[b.mat].name}${cost ? ` (${cost} ${name})` : ''} &nbsp;·&nbsp; Z muro/puerta/ventana · X suelo · C escalera · V tejado · R girar · T material · Clic colocar · Q salir`;
  }

  _placePiece() {
    const b = this.bm;
    if (!b.target) return;
    if (!b.valid) { this.toast(this._pieceExists(b.piece, b.target.pos, b.target.rot) ? 'Ya hay una pieza ahí' : 'No tienes materiales suficientes'); return; }
    const { name, cost } = this._buildCost();
    if (cost) { this.counters[name] -= cost; this._updateCounters(); }
    this.audio?.event('build');
    this.spawn({ type: 'build', piece: b.piece, material: b.mat, position: [...b.target.pos], rotation: [0, b.target.rot, 0], breakable: true });
    this.playerAnim.playOnce('use');
  }


  _buildPlayer() {
    const P = this.project.player || {};
    const ch = this.project.characters.find((c) => c.id === P.characterId) || this.project.characters[0];
    this.playerRig = buildRig(ch);
    this.scene.add(this.playerRig.root);
    this.playerAnim = createAnimator(this.playerRig, ch);
    this.playerAnim.play('idle');
    if (this.autoModel && this.playerRig.dyn) this.toast('Zonas dinámicas: «' + (this.autoModel.name || this.autoModel.id) + '» se usa para el jugador en esta partida');
    this.p = {
      pos: this.spawnPoint.clone(), vel: new V(), facing: this.spawnYaw, onGround: false,
      health: P.maxHealth || 100, maxHealth: P.maxHealth || 100, speed: P.speed || 5, jumpForce: P.jump || 8,
      radius: 0.35, height: this.playerRig.height || ch?.params?.height || 1.8, cooldown: 0, ground: null, groundPrev: new V(), hurt: 0,
      gravityScale: 1, canJump: true,
    };
    {
      // 🧗 altura a la que se engancha al saltar y 🧎 altura agachado: se configuran en el modelo (🧍 Modelos 3D)
      const P0 = this.p, pm = this.project.models?.find((m) => m.id === this.playerRig?.data?.model?.id);
      const H = P0.height;
      P0.standH = H;
      P0.crouchH = Math.min(H * 0.95, Math.max(0.4, +pm?.crouchHeight || H * 0.62));
      P0.viewH = H;
      this._ledgeCfg = { min: Math.max(0.2, +(pm?.ledge?.min ?? 0.9)), max: Math.max(0.5, +(pm?.ledge?.max ?? H * 1.3)) };
      if (this._ledgeCfg.max < this._ledgeCfg.min + 0.1) this._ledgeCfg.max = this._ledgeCfg.min + 0.1;
    }
    this.vehicles = new VehicleController(this);
    this.camYaw = this.spawnYaw;
    // modo de cámara: third (tercera persona), first (primera persona / FPS), top (vista cenital / estrategia)
    this.camMode = ['first', 'top'].includes(P.camera) ? P.camera : 'third';
    this.camPitch = this.camMode === 'top' ? 1.0 : this.camMode === 'first' ? 0 : 0.35;
    this.camDist = this.camMode === 'top' ? 16 : 6;
    this._pitchMin = this.camMode === 'first' ? -1.3 : this.camMode === 'top' ? 0.7 : -0.35;
    this._pitchMax = this.camMode === 'first' ? 1.3 : this.camMode === 'top' ? 1.35 : 1.25;
    this._mouseNDC = new THREE.Vector2(0, 0);
    this.inventory = (P.startItems || []).filter((s) => this.findItem(s.itemId)).map((s) => ({ itemId: s.itemId, qty: s.qty || 1 }));
    this.playerHandle = new PlayerHandle(this);
    this.equipped = 0;
    this._equip(0);
  }

  // ---------- Entrada ----------
  _bindInput() {
    this._on(window, 'keydown', (e) => {
      if (this.ended) return;
      // diálogos y cinemáticas se quedan con las teclas (1-4 opciones, E/Espacio pasar, Intro saltar)
      if (this.started && this.story?.onKey(e)) { e.preventDefault(); return; }
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
      // conduciendo: Control es «menos gas», que no dispare atajos del navegador (Ctrl+S, Ctrl+D…)
      if (e.ctrlKey || e.code.startsWith('Control')) e.preventDefault();
      if (e.code === 'KeyP' || (e.code === 'Escape' && this.noLock)) { if (this.ui?.paused) { const ps = this.ui.screens.find((x) => x.role === 'pause'); if (ps && this.ui.isOpen(ps)) { this.ui.hide(ps); this.ui.resumeGame(); } } else this.pause(); return; }
      if (!this._active() || this.ui?.paused) return;
      if (e.code === 'KeyE') this._interact();
      if (e.code === 'KeyF' && this.vehicles?.driving) this.vehicles.horn();
      if (e.code === 'KeyL' && this.vehicles?.driving) this.vehicles.toggleLights();
      if (this.project.player?.building?.enabled) {
        if (BUILD_KEYS[e.code]) this._selectPiece(e.code);
        else if (this.bm.on && e.code === 'KeyQ') this._exitBuild();
        else if (this.bm.on && e.code === 'KeyR') this.bm.rot = (this.bm.rot + 90) % 360;
        else if (this.bm.on && e.code === 'KeyT') { this.bm.mat = BUILD_MATS[(BUILD_MATS.indexOf(this.bm.mat) + 1) % BUILD_MATS.length]; this.bm.key = ''; }
      }
      if (/^Digit[1-9]$/.test(e.code)) { const i = +e.code.slice(5) - 1; if (i < this.inventory.length) this._equip(i); }
    });
    this._on(window, 'keyup', (e) => this.keys.delete(e.code));
    this._on(window, 'blur', () => this.keys.clear());
    this._on(this.canvas, 'mousedown', (e) => {
      if (this.ended || this.touchMode || this.ui?.paused || !this.started) return;
      this.audio?.unlock();
      if (!this._active() && this.camMode === 'top') { this._noLockMode(); return; }
      if (!this._active()) {
        try {
          const r = this.canvas.requestPointerLock?.();
          if (r?.catch) r.catch(() => this._noLockMode());
          else if (!this.canvas.requestPointerLock) this._noLockMode();
        } catch { this._noLockMode(); }
        return;
      }
      if (this.story?.blocking) { if (this.story.dlg && !this.story.dlg.options?.length) this.story._advanceDialog(); return; }
      if (e.button === 0 && !this.vehicles?.driving) { if (this.bm.on) this._placePiece(); else this._useItem(); }
      if (e.button === 2) this.aiming = true;   // apuntar: el personaje mira hacia la cámara (estrafe)
    });
    this._on(window, 'mouseup', (e) => { if (e.button === 2) this.aiming = false; });
    this._on(document, 'pointerlockerror', () => this._noLockMode());
    this._on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    this._on(document, 'mousemove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this._mouseNDC.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      if (!this._locked() && !(this.noLock && e.buttons & 2)) return;
      this.camYaw -= e.movementX * 0.0025;
      this.camPitch = clamp(this.camPitch + e.movementY * 0.0025, this._pitchMin, this._pitchMax);
      if (e.movementX || e.movementY) this._camInputAt = this.time;
    });
    this._on(this.canvas, 'wheel', (e) => { this.camDist = clamp(this.camDist + Math.sign(e.deltaY) * 0.6, 2.5, this.vehicles?.driving ? 24 : this.camMode === 'top' ? 30 : 14); e.preventDefault(); }, { passive: false });
    this._on(document, 'pointerlockchange', () => {
      if (!this._locked() && this.started && !this.ended && !this.ui?.paused && !this.noLock && this.ui?.screens.some((x) => x.role === 'pause')) { this.pause(); return; }
      this.hud.click.style.display = this._active() || this.ended || this.ui?.paused ? 'none' : 'flex';
    });
    if (this.touchMode) this._bindTouch();
  }

  // ---------- Controles táctiles (Android / móviles) ----------
  _bindTouch() {
    const joy = { id: null, x: 0, y: 0 }, cam = { id: null, x: 0, y: 0 }, pinch = new Map();
    const R = 58;
    this._on(this.canvas, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' || this.ended) return;
      e.preventDefault();
      if (!this.touchStarted) { this.touchStarted = true; this.hud.click.style.display = 'none'; }
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      if (joy.id === null && x < rect.width * 0.45) {
        Object.assign(joy, { id: e.pointerId, x, y });
        this.hud.joy.style.display = 'block';
        this.hud.joy.style.left = x + 'px';
        this.hud.joy.style.top = y + 'px';
        this.hud.joyKnob.style.transform = '';
        this.hud.joyHint.style.display = 'none';
      } else if (cam.id === null) Object.assign(cam, { id: e.pointerId, x: e.clientX, y: e.clientY });
      else pinch.set(e.pointerId, { x: e.clientX, y: e.clientY, d0: Math.hypot(e.clientX - cam.x, e.clientY - cam.y), dist: this.camDist });
    });
    this._on(this.canvas, 'pointermove', (e) => {
      if (e.pointerType === 'mouse') return;
      if (e.pointerId === joy.id) {
        const rect = this.canvas.getBoundingClientRect();
        let dx = e.clientX - rect.left - joy.x, dy = e.clientY - rect.top - joy.y;
        const l = Math.hypot(dx, dy);
        if (l > R) { dx *= R / l; dy *= R / l; }
        this.touchMove.x = dx / R;
        this.touchMove.y = -dy / R;
        this.hud.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      } else if (e.pointerId === cam.id) {
        this.camYaw -= (e.clientX - cam.x) * 0.006;
        this.camPitch = clamp(this.camPitch + (e.clientY - cam.y) * 0.005, this._pitchMin, this._pitchMax);
        cam.x = e.clientX;
        cam.y = e.clientY;
      } else if (pinch.has(e.pointerId)) {
        const pz = pinch.get(e.pointerId);
        const d = Math.hypot(e.clientX - cam.x, e.clientY - cam.y);
        if (pz.d0 > 20) this.camDist = clamp(pz.dist * (pz.d0 / Math.max(20, d)), 2.5, 14);
      }
    });
    const end = (e) => {
      if (e.pointerId === joy.id) {
        joy.id = null;
        this.touchMove.x = this.touchMove.y = 0;
        this.hud.joy.style.display = 'none';
      } else if (e.pointerId === cam.id) cam.id = null;
      pinch.delete(e.pointerId);
    };
    this._on(this.canvas, 'pointerup', end);
    this._on(this.canvas, 'pointercancel', end);

    // botones
    this.root.querySelectorAll('.egd-tb, .egd-sb').forEach((b) => {
      this._on(b, 'pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.touchStarted) { this.touchStarted = true; this.hud.click.style.display = 'none'; }
        if (this.ended) return;
        switch (b.dataset.a) {
          case 'jump': this.touchJump = true; this.touchJumpHeld = true; break;
          case 'use': if (this.vehicles?.driving) { this.touchDownHeld = true; break; } if (this.bm.on) this._placePiece(); else this._useItem(); break;
          case 'interact': this._interact(); break;
          case 'crouch': this.touchCrouch = !this.touchCrouch; b.classList.toggle('on', this.touchCrouch); break;   // en el móvil: pulsar para agacharse / levantarse
          case 'build': if (this.bm.on) this._exitBuild(); else this._selectPiece('KeyZ'); this._renderBuildBar(); break;
          case 'zin': this.camDist = clamp(this.camDist - 1.2, 2.5, 14); break;
          case 'zout': this.camDist = clamp(this.camDist + 1.2, 2.5, 14); break;
          case 'fs': this._toggleFullscreen(); break;
          case 'pause': this.pause(); break;
        }
      });
      const release = () => { if (b.dataset.a === 'jump') this.touchJumpHeld = false; if (b.dataset.a === 'use') this.touchDownHeld = false; };
      this._on(b, 'pointerup', release);
      this._on(b, 'pointercancel', release);
      this._on(b, 'pointerleave', release);
    });
    this._on(this.hud.hint, 'pointerdown', (e) => { e.preventDefault(); this._interact(); });
    this._on(this.hud.action, 'pointerdown', (e) => { e.preventDefault(); this._interact(); });
    this._on(this.hud.hotbar, 'pointerdown', (e) => {
      const slot = e.target.closest('.egd-slot');
      if (!slot) return;
      e.preventDefault();
      this._equip(+slot.dataset.i);
    });
  }

  _renderBuildBar() {
    const bar = this.hud.buildbar;
    if (!bar) return;
    this.root.classList.toggle('building', this.bm.on);
    this.hud.buildBtn?.classList.toggle('on', this.bm.on);
    if (this.hud.useBtn) this.hud.useBtn.textContent = this.bm.on ? '✔' : '⚔';
    if (!this.bm.on) return;
    const b = this.bm, cost = this._buildCost();
    const opts = [
      ['KeyZ', b.piece.startsWith('wall') ? BUILD_PIECES[b.piece].name : 'Muro', b.piece.startsWith('wall')],
      ['KeyX', 'Suelo', b.piece === 'floor'],
      ['KeyC', 'Escalera', b.piece === 'stairs'],
      ['KeyV', b.piece === 'pyramid' ? 'Pirámide' : 'Tejado', b.piece === 'roof' || b.piece === 'pyramid'],
      ['rot', '⟳ Girar', false],
      ['mat', '🧱 ' + BUILD_MATERIALS[b.mat].name + (cost.cost ? ` (${cost.cost})` : ''), false],
      ['exit', '✕ Salir', false],
    ];
    bar.innerHTML = '';
    for (const [k, label, sel] of opts) {
      const btn = document.createElement('button');
      btn.textContent = label;
      if (sel) btn.className = 'sel';
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (k === 'rot') this.bm.rot = (this.bm.rot + 90) % 360;
        else if (k === 'mat') { this.bm.mat = BUILD_MATS[(BUILD_MATS.indexOf(this.bm.mat) + 1) % BUILD_MATS.length]; this.bm.key = ''; }
        else if (k === 'exit') this._exitBuild();
        else this._selectPiece(k);
        this._renderBuildBar();
      });
      bar.appendChild(btn);
    }
  }

  _toggleFullscreen() {
    try {
      if (document.fullscreenElement) { document.exitFullscreen?.(); return; }
      const r = this.root.requestFullscreen?.({ navigationUI: 'hide' });
      r?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => this.toast('Pantalla completa no disponible aquí'));
    } catch { this.toast('Pantalla completa no disponible aquí'); }
  }

  _locked() { return document.pointerLockElement === this.canvas; }
  _active() { return this._locked() || (this.noLock && (!this.touchMode || this.touchStarted)); }

  // Si el navegador no permite capturar el ratón: cámara con clic derecho arrastrando
  _noLockMode() {
    if (this.noLock) return;
    this.noLock = true;
    this.hud.click.style.display = 'none';
    this.toast('Gira la cámara arrastrando con el clic derecho', 4);
  }

  // ---------- Bucle ----------
  _tick() {
    if (this._ctxLost) return;
    // hasta 10 fps el juego va a velocidad real (antes, por debajo de 20 fps todo iba a cámara lenta)
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.ui?.update(false, dt);
    if (this.started && !this._storyBegun && !this.ended) { this._storyBegun = true; this.story?.start(); }
    if (!this.ended && this._active() && !this.ui?.paused && this.started) {
      this.time += dt;
      if (this.timers.length) {
        let anyDue = false;
        for (let i = 0; i < this.timers.length; i++) {
          this.timers[i].t -= dt;
          if (this.timers[i].t <= 0) anyDue = true;
        }
        if (anyDue) {
          const due = [], keep = [];
          for (let i = 0; i < this.timers.length; i++) (this.timers[i].t <= 0 ? due : keep).push(this.timers[i]);
          this.timers = keep;
          for (let i = 0; i < due.length; i++) due[i].fn();
        }
      }
      this.story?.update(dt);
      this._refreshColliders();
      this.env.update(dt);
      this.weather?.update(dt);
    // Lluvia que llena el agua en túneles/cuevas: sube el nivel y rellena vacíos.
    const _rain = this.weather?.state?.rain ?? 0;
    if (_rain > 0.01) this.terrain?.rainFillWater?.(_rain, dt, { maxRise: 4, rate: 0.4, fillEmpty: true });
      // las gotas/charcos siguen vivos aunque el mapa no tenga agua (frame() se llama
      // también desde las mallas de agua, así que no se duplica dentro de un mismo render)
      if (this.renderer) this.terrain?.water?.frame?.(this.renderer, this.camera);
      this._updateEquipped(dt);
      if (this.vehicles.driving) { this.vehicles.update(dt); this.p.cooldown -= dt; }
      else if (this.vehicles.leaving) { this.vehicles.updateLeave(dt); this.p.cooldown -= dt; }
      else {
        // el jugador en pasos cortos: con pocos fps no atraviesa paredes ni se salta escalones
        const n = Math.min(4, Math.ceil(dt / 0.034));
        for (let i = 0; i < n; i++) this._updatePlayer(dt / n);
        this.vehicles.afterPlayer(dt);
      }
      // reglas de sonido (🎵 Audio → Sonidos por condiciones): no durante las cinemáticas
      if (this.audio) {
        const ss = (this._sndState ??= { health: this.p.health });
        ss.driving = !!this.vehicles.driving; ss.night = (this.env?.nightK ?? 0) > 0.5; ss.health = this.p.health;
        this.audio.stateFn ??= () => this._sndState;
        if (this.story?.cin) this.audio.stopRuleLoops(); else this.audio.updateRules(ss);
        this._updateSoundEmitters();
      }
      (this.physics ??= new Physics(this)).update(dt);
      this._waterContacts(dt);
      this.vehicles.tick(dt);
      this._updateEntities(dt);
      this._updateProjectiles(dt);
      this._updateTouches(dt);
      this._updateBuild();
    }
    GRASS_UNIFORMS.player.value.copy(this.p.pos);
    GRASS_UNIFORMS.time.value = performance.now() / 1000;
    WET_TIME.value += dt;
    // pelo, ropa y partes blandas: viento del mundo y agua
    const Wt = this.terrain?.water;
    stepDynZones(dt, {
      wind: this.weather ? this.weather.windVector(this.time) : windVector(this.project.world, this.time),
      waterAt: Wt?.surfaceAt ? (x, z) => Wt.surfaceAt(x, z) : null,
      // dentro de un túnel heightAt es la roca del techo: usar el suelo real de la
      // cueva y nunca empujar una prenda hacia arriba si lo que hay es techo/pared
      groundAt: (x, z, y) => {
        const T = this.terrain;
        if (!T?.groundAt) return null;
        const gy = T.groundAt(x, z, y);
        return Number.isFinite(gy) && gy <= y + 0.05 ? gy : null;
      },
      collideRoots: [this.scene],   // los shapes chocan con los triángulos de cualquier malla de la escena
      camera: this.camera,          // LOD: lejos/fuera de pantalla se bajan los subpasos
      playerRig: this.playerRig,   // rig del jugador para colisión de la tela (stepDynZones toma .root)
    });
    this._updateDying(dt);
    this._updateParticles(dt);
    this._updateCamera();
    this._updateUnderwater(dt);
    this._updateHud(dt);
    this.story?.render();
    cullScene(this.scene, this.camera);
    this._updateLod(dt);
    this._updateBatching(dt);
    this.post.render(this.scene, this.camera);
    this.fps.tick(getGraphics().showFps);
    this.autoQ.tick();
  }

  // Dibujo por lotes de lo que no se mueve (casas, muros, árboles…): muchas menos llamadas a la tarjeta gráfica.
  // Los modelos se cargan poco a poco: se busca lo nuevo cada poco al principio y luego de vez en cuando.
  _updateBatching(dt) {
    const want = getGraphics().batching !== false;
    if (!want) { if (this.batcher) { this.batcher.dispose(); this.batcher = null; } return; }
    if (!this.batcher) { this.batcher = new StaticBatcher(this.scene); this._batchT = 0.5; this._batchScans = 0; }
    this._batchT -= dt;
    if (this._batchT <= 0) {
      this._batchScans++;
      this._batchT = this._batchScans < 12 ? 1 : 5;
      try { this.batcher.scan(this.handles); } catch (e) { console.warn('Lotes:', e); this.batcher.dispose(); this.batcher = null; return; }
    }
    this.batcher.update();
  }

  // Versiones simplificadas para la distancia: los modelos con muchos triángulos se dibujan con menos detalle lejos
  _updateLod(dt) {
    const gs = getGraphics();
    const want = gs.lod !== false;
    if (!want) { if (this.lod) { this.lod.dispose(); this.lod = null; } return; }
    if (!this.lod) { this.lod = new LODManager(); this._lodT = 0.3; this._lodScans = 0; }
    this.lod.bias = +gs.lodBias || 1;   // cuanto más bajo, más detalle (se simplifica más tarde)
    this._lodT -= dt;
    if (this._lodT <= 0) {
      this._lodScans++;
      this._lodT = this._lodScans < 12 ? 1 : 5;
      try { this.lod.scan(this.handles); } catch (e) { console.warn('LOD:', e); }
    }
    try { this.lod.update(this.camera); } catch (e) { console.warn('LOD:', e); this.lod.dispose(); this.lod = null; }
  }

  _sameXf(o, snap, pe = 0.005, qe = 0.0005) {
    const p = o.position, q = o.quaternion, s = o.scale;
    return snap
      && Math.abs(snap[0] - p.x) < pe && Math.abs(snap[1] - p.y) < pe && Math.abs(snap[2] - p.z) < pe
      && Math.abs(snap[3] - q.x) < qe && Math.abs(snap[4] - q.y) < qe && Math.abs(snap[5] - q.z) < qe && Math.abs(snap[6] - q.w) < qe
      && snap[7] === s.x && snap[8] === s.y && snap[9] === s.z;
  }
  _saveXf(o, snap) {
    const p = o.position, q = o.quaternion, s = o.scale;
    if (!snap) snap = new Float64Array(10);
    snap[0] = p.x; snap[1] = p.y; snap[2] = p.z;
    snap[3] = q.x; snap[4] = q.y; snap[5] = q.z; snap[6] = q.w;
    snap[7] = s.x; snap[8] = s.y; snap[9] = s.z;
    return snap;
  }

  _refreshColliders() {
    (this._colliders ??= []).length = 0;
    (this._meshColliders ??= []).length = 0;
    (this._pieceSurfaces ??= []).length = 0;
    for (let hi = 0; hi < this.handles.length; hi++) {
      const h = this.handles[hi];
      if (h.destroyed || !h.collidable) continue;
      if (h.object.userData.surface) { this._pieceSurfaces.push(h); continue; }
      const o = h.object;
      if (h.type === 'build') {
        if (h._nT === undefined || this.time - h._nT > 1) { h._nT = this.time; let c = 0; o.traverse((m) => { if (m.isMesh) c++; }); h._nMesh = c; }
        const n = h._nMesh;
        if (!this._sameXf(o, h._snapBuild, 1e-4, 1e-4) || h._nMeshPrev !== n) {
          h._snapBuild = this._saveXf(o, h._snapBuild);
          h._nMeshPrev = n;
          h._boxes = [];
          h._buildMesh = null;
          o.updateMatrixWorld(true);
          let exact = false;
          o.traverse((m) => {
            if (!(m.isMesh && m.userData.solid !== false && !m.userData.particleHelper && solidMesh(m, o))) return;
            if (boxLikeMesh(m)) h._boxes.push(visibleBox(m));
            else exact = true;
          });
          if (exact) {
            const mc = new MeshCollider(o, (m) => m.userData.solid !== false && !m.userData.particleHelper && !boxLikeMesh(m));
            if (mc.count) h._buildMesh = mc;
          }
        }
        for (const box of h._boxes) this._colliders.push({ h, box });
        if (h._buildMesh) this._meshColliders.push({ h, mc: h._buildMesh });
      } else if (h.type === 'npc' || h.type === 'trigger' || h.type === 'pickup' || h.data?.collisionShape === 'box') {
        this._colliders.push({ h, box: h.getBox() });
      } else if (h.type === 'vehicle' || this._isMoving(h)) {
        if (!this._sameXf(o, h._snapPart)) { h._snapPart = this._saveXf(o, h._snapPart); h._partBoxes = partBoxes(o); }
        if (h._partBoxes.length) for (const box of h._partBoxes) this._colliders.push({ h, box });
      } else if ((h.data?.collisionShape || 'exact') === 'exact') {
        if (!this._sameXf(o, h._snapMesh)) {
          h._snapMesh = this._saveXf(o, h._snapMesh);
          const key = o.position.toArray().map((v) => v.toFixed(2)).join() + o.quaternion.toArray().map((v) => v.toFixed(3)).join() + o.scale.toArray().join();
          if (h._meshKey && h._meshKey !== key) h._moves = (h._moves || 0) + 1;
          if (h._meshKey !== key) {
            h._meshKey = key;
            const rig = o.userData.rig || o.userData.modelOverride;
            const ck = rig?.data?.model ? rig.data.model.id + '|' + ModelCacheSig(rig.data.model) + '|' + key + '|' + h.type : null;
            h._mesh = (ck && COLLIDER_CACHE.get(ck)) || new MeshCollider(o);
            if (ck) { COLLIDER_CACHE.set(ck, h._mesh); if (COLLIDER_CACHE.size > 300) COLLIDER_CACHE.delete(COLLIDER_CACHE.keys().next().value); }
          }
        }
        if (h._mesh?.count) this._meshColliders.push({ h, mc: h._mesh });
      } else if (h.data?.collisionShape === 'shape') {
        if (!this._sameXf(o, h._snapShape)) { h._snapShape = this._saveXf(o, h._snapShape); h._shapeBoxes = shapeBoxes(o); }
        if (h._shapeBoxes.length) for (const box of h._shapeBoxes) this._colliders.push({ h, box });
      } else this._colliders.push({ h, box: h.getBox() });
    }
  }

  // ¿Se está moviendo a menudo? (un micro-código lo mueve): entonces cajas por pieza, que se recalculan rápido
  _isMoving(h) {
    if (h.body && !h.body.sleep) return true;
    if (!this._sameXf(h.object, h._snapMv)) {
      if (h._snapMv) h._mvT = this.time;
      h._snapMv = this._saveXf(h.object, h._snapMv);
    }
    return h._mvT !== undefined && this.time - h._mvT < 1.5;
  }

  // Superficies transitables extra: rampas/puentes y escaleras/tejados modulares
  _surfaces(x, z) {
    const out = this.terrain.pathSurfaces(x, z);
    for (const h of this._pieceSurfaces) {
      const dx = x - h.position.x, dz = z - h.position.z, sc = Math.max(h.scale.x, h.scale.z);
      if (dx * dx + dz * dz > 9 * sc * sc) continue;
      const th = h.object.rotation.y, c = Math.cos(th), s = Math.sin(th);
      const r = pieceSurface(h.object.userData.surface, dx * c - dz * s, dx * s + dz * c, h.scale.x, h.scale.z, h.object.userData.cells);
      if (r) out.push({ y: h.position.y + r.h * h.scale.y, bottom: h.position.y + r.bottom * h.scale.y, handle: h });
    }
    return out;
  }

  // Suelo bajo (x,z) que no esté por encima de maxY (terreno o cima de objetos colisionables)
  // ¿choca un personaje (NPC) de radio r con algo sólido en (x, y, z)? Los NPC, zonas y objetos recogibles no cuentan.
  npcBlocked(x, y, z, r = 0.32, ignore = null) {
    for (const c of this._colliders) {
      const h = c.h;
      if (h === ignore || h.type === 'npc' || h.type === 'trigger' || h.type === 'pickup') continue;
      const b = c.box;
      if (x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && y + STEP_UP < b.max.y && y + 1.7 > b.min.y) return true;
    }
    for (const c of this._meshColliders || []) {
      if (c.h === ignore || c.h.type === 'npc') continue;
      if (c.mc.sphereHit(x, y + 1.0, z, r) || c.mc.sphereHit(x, y + 1.5, z, r)) return true;
    }
    return false;
  }

  groundBelow(x, z, maxY, ignore = null) {
    let y = this.terrain.caves.columnAt(x, z) ? this.terrain.groundAt(x, z, maxY - 0.45) : this.terrain.heightAt(x, z);
    for (const sf of this._surfaces(x, z)) if (sf.y <= maxY && sf.y > y) y = sf.y;
    for (const c of this._colliders) {
      if (c.h === ignore) continue;
      const b = c.box;
      if (x > b.min.x - 0.15 && x < b.max.x + 0.15 && z > b.min.z - 0.15 && z < b.max.z + 0.15 && b.max.y <= maxY && b.max.y > y) y = b.max.y;
    }
    for (const c of this._meshColliders || []) { if (c.h === ignore) continue; const g = c.mc.groundBelow(x, z, maxY, y); if (g > y) y = g; }
    return y;
  }

  _groundAt(x, z, feetY) {
    let y = this.terrain.groundAt(x, z, feetY), handle = null;
    for (const sf of this._surfaces(x, z)) if (sf.y <= feetY + STEP_UP && sf.y > y) { y = sf.y; handle = sf.handle || null; }
    for (const c of this._colliders) {
      const b = c.box;
      if (x > b.min.x - 0.15 && x < b.max.x + 0.15 && z > b.min.z - 0.15 && z < b.max.z + 0.15 && b.max.y <= feetY + STEP_UP && b.max.y > y) { y = b.max.y; handle = c.h; }
    }
    // suelos, escaleras y tejados de los modelos con colisión exacta
    for (const c of this._meshColliders || []) {
      const g = c.mc.groundBelow(x, z, feetY + STEP_UP, Math.max(y, feetY - 60));
      if (g > y) { y = g; handle = c.h; }
    }
    return { y, handle };
  }

  _overlapsBox(b, x, z, y) {
    const p = this.p, r = p.radius;
    return x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && y + STEP_UP < b.max.y && y + p.height > b.min.y;
  }

  _tryMove(dx, dz) {
    const p = this.p, r = p.radius, nx = p.pos.x + dx, nz = p.pos.z + dz;
    const half = (this.terrain.size * this.terrain.ts) / 2 - 0.2;
    if (Math.abs(nx) > half || Math.abs(nz) > half) return false;
    let maxH = -Infinity;
    for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      maxH = Math.max(maxH, this.terrain.groundAt(nx + ox, nz + oz, p.pos.y));
      // paredes y techo de las cuevas
      if (this.terrain.caves.bodyBlocked(nx + ox, nz + oz, p.pos.y, p.height)) return false;
    }
    if (maxH > p.pos.y + STEP_UP) {
      // sobre un puente o rampa más alto que el terreno, el terreno de debajo no bloquea
      const onPath = this._surfaces(nx, nz).some((sf) => sf.y >= maxH - STEP_UP && sf.y <= p.pos.y + STEP_UP);
      if (!onPath) return false;
    }
    for (const sf of this._surfaces(nx, nz)) {
      if (sf.y > p.pos.y + STEP_UP && sf.bottom < p.pos.y + p.height) return false;
    }
    for (const c of this._colliders) {
      if (this._overlapsBox(c.box, nx, nz, p.pos.y) && !this._overlapsBox(c.box, p.pos.x, p.pos.z, p.pos.y)) return false;
    }
    // paredes exactas de los modelos: el cuerpo (por encima del escalón) no puede tocar sus triángulos
    if (this._meshColliders?.length) {
      const rr = Math.min(r, 0.32);
      for (const c of this._meshColliders) {
        for (let hy = STEP_UP + rr; hy < p.height - 0.05; hy += rr * 1.4) {
          if (c.mc.sphereHit(nx, p.pos.y + hy, nz, rr) && !c.mc.sphereHit(p.pos.x, p.pos.y + hy, p.pos.z, rr * 0.98)) return false;
        }
      }
    }
    p.pos.x = nx;
    p.pos.z = nz;
    return true;
  }

  // ¿Cabe de pie? (al dejar de estar agachado bajo una mesa, un conducto…)
  _roomToStand() {
    const p = this.p;
    if (!p.standH || !p.crouch) return true;
    const y0 = p.pos.y + p.crouchH - 0.05, y1 = p.pos.y + p.standH, r = p.radius * 0.9;
    for (const c of this._colliders) {
      const b = c.box;
      if (p.pos.x + r > b.min.x && p.pos.x - r < b.max.x && p.pos.z + r > b.min.z && p.pos.z - r < b.max.z && b.min.y < y1 && b.max.y > y0 && b.min.y > p.pos.y + STEP_UP) return false;
    }
    for (const c of this._meshColliders || []) for (let y = y0 + 0.2; y <= y1 - 0.15; y += 0.25) if (c.mc.sphereHit(p.pos.x, y, p.pos.z, 0.22)) return false;
    if (this.terrain.caves?.columnAt?.(p.pos.x, p.pos.z) && this.terrain.caves.solidAt(p.pos.x, y1, p.pos.z)) return false;
    return true;
  }

  // arma en la mano: 'gun' (de fuego), 'melee' (cuerpo a cuerpo) o null
  _armed() {
    const slot = this.inventory[this.equipped];
    const item = slot && this.findItem(slot.itemId);
    if (item?.category !== 'weapon') return null;
    return item.subtype === 'ranged' ? 'gun' : 'melee';
  }

  _updatePlayer(dt) {
    const p = this.p, k = this.keys;
    updateGrips(this, dt);
    // trepando: el movimiento lo lleva la animación de trepar
    if (p.climb) {
      updateClimb(this, dt);
      this.playerRig.root.position.copy(p.pos);
      this.playerRig.root.rotation.y = p.facing;
      applyPitch(this, dt);
      this.playerAnim.update(dt);
      climbIK(this);
      p.cooldown -= dt;
      return;
    }
    // Plataformas móviles: el jugador se mueve con lo que pisa
    if (p.ground && !p.ground.destroyed) p.pos.add(new V().subVectors(p.ground.position, p.groundPrev));

    const fwd = new V(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const right = new V(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
    const mv = new V();
    if (k.has('KeyW') || k.has('ArrowUp')) mv.add(fwd);
    if (k.has('KeyS') || k.has('ArrowDown')) mv.sub(fwd);
    if (k.has('KeyD') || k.has('ArrowRight')) mv.add(right);
    if (k.has('KeyA') || k.has('ArrowLeft')) mv.sub(right);
    if (mv.lengthSq() > 0) mv.normalize();
    const tm = this.touchMove;
    if (tm.x || tm.y) mv.addScaledVector(fwd, tm.y).addScaledVector(right, tm.x);
    const amount = Math.min(1, mv.length());
    const moving = amount > 0.12;
    const liquid = this.terrain.liquidAt(p.pos.x, p.pos.z);
    const inLiquid = liquid && p.pos.y < this.terrain.heightAt(p.pos.x, p.pos.z, { liquidSurface: true }) + 0.1;
    // 🧎 agacharse: mantener Ctrl (en el agua profunda Ctrl sigue siendo bucear)
    const crouchKey = k.has('ControlLeft') || k.has('ControlRight') || !!this.touchCrouch;
    const canCrouch = p.onGround && !p.swimming && !p.diving && !p.dive && p.standH;
    if (crouchKey && canCrouch) p.crouch = true;
    else if (p.crouch && this._roomToStand()) p.crouch = false;   // se levanta solo si cabe de pie
    if (p.standH) p.height = p.crouch ? p.crouchH : p.standH;
    p.viewH = THREE.MathUtils.lerp(p.viewH ?? p.height, p.height, 1 - Math.exp(-12 * dt));
    const running = !p.crouch && (k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(tm.x, tm.y) > 0.93);
    // apuntando (clic derecho) o con arma de fuego: el personaje mira hacia la cámara y se mueve de lado (estrafe)
    const armed = this._armed();
    // estado para las reglas de animación (sustituciones por condición: salud, movimiento…)
    const st = { health: p.health, maxHealth: p.maxHealth, moving, running, crouching: !!p.crouch, onGround: p.onGround, swimming: p.swimming || p.diving, armed };
    this.playerAnim?.setState?.(st);
    // reglas de sonido (🎵 Audio → Sonidos por condiciones)
    this._sndState = { ...st, night: (this.env?.nightK ?? 0) > 0.5, driving: false };
    const PL = this.project.player || {};
    const speed = p.speed * (running ? (+PL.runMult || 1.7) : 1) * (p.crouch ? (+PL.crouchMult || 0.45) : 1) * (inLiquid ? liquid.speed || 0.6 : 1) * (this.playerAnim?.speedMultiplier?.() ?? 1);
    // autogiro (ajuste de la escena): el personaje gira siempre con la cámara
    const autoTurn = !!this.project.player?.autoTurn && !this.story?.cin;
    const lockFacing = this.camMode !== 'top' && (autoTurn || this.camMode === 'first' || this.aiming || armed === 'gun');
    const prevFacing = p.facing;
    let side = null, back = false;
    p.moveVel ??= new V();
    p.moveVel.set(0, 0, 0);
    // ataque corriendo: sigue / frena / se para según el modelo, y luego un rato sin poder moverse
    const ra = this._runAtk;
    let forced = false;
    if (ra && this.time < ra.lockUntil) {
      if (this.time < ra.until && ra.factor > 0) {
        const step = ra.dir.clone().multiplyScalar(ra.speed * ra.factor * dt);
        this._tryMove(step.x, 0); this._tryMove(0, step.z);
        p.moveVel.copy(ra.dir).multiplyScalar(ra.speed * ra.factor);
      }
      forced = true;
    } else this._runAtk = null;
    if (moving && !forced) {
      const dir = mv.clone().normalize();
      mv.normalize().multiplyScalar(speed * dt * Math.max(0.35, amount));
      this._tryMove(mv.x, 0);
      this._tryMove(0, mv.z);
      p.moveVel.copy(mv).multiplyScalar(1 / Math.max(dt, 1e-4));
      if (lockFacing) {
        p.facing = lerpAngle(p.facing, this.camYaw, 1 - Math.pow(0.0001, dt));
        const f = new V(Math.sin(p.facing), 0, Math.cos(p.facing)), r = new V(-Math.cos(p.facing), 0, Math.sin(p.facing));
        const lz = dir.dot(f), lx = dir.dot(r);
        if (Math.abs(lx) > Math.abs(lz) * 1.2) side = lx > 0 ? 'R' : 'L';
        else back = lz < -0.3;
        p.lx = lx; p.lz = lz;
      } else { p.facing = lerpAngle(p.facing, Math.atan2(mv.x, mv.z), 1 - Math.pow(0.0001, dt)); p.lx = 0; p.lz = 1; }
    } else if (lockFacing && this.camMode !== 'first' && !forced) p.facing = lerpAngle(p.facing, this.camYaw, 1 - Math.pow(0.001, dt));
    const turnRate = angDiff(p.facing, prevFacing) / Math.max(dt, 1e-4);
    p.turnRate = THREE.MathUtils.lerp(p.turnRate || 0, turnRate, 1 - Math.exp(-10 * dt));
    const wantJump = k.has('Space') || this.touchJump;
    this.touchJump = false;
    // agachado, Espacio no salta: se levanta (si cabe)
    if (wantJump && p.crouch) { if (!crouchKey && this._roomToStand()) { p.crouch = false; p.height = p.standH; } }
    else if (wantJump && p.onGround && !p.swimming && p.canJump !== false) {
      // delante hay un muro o roca que se alcanza con las manos: trepar (alturas del modelo: 🧗 Enganche)
      const LC = this._ledgeCfg || { min: 0.9, max: p.height * 1.3 };
      const ledge = findLedge(this, p.pos, p.facing, { fromY: p.pos.y, minUp: LC.min, maxUp: LC.max, reach: 0.95, radius: p.radius });
      if (ledge) { startClimb(this, ledge); return; }
      p.vel.y = p.jumpForce; p.onGround = false; this.audio?.event('jump');
      // ¿cae en agua profunda? salto de cabeza
      if (landsInWater(this, p.pos, new V(p.moveVel.x, p.vel.y, p.moveVel.z)) && !inLiquid) startDive(this);
      else this.playerAnim.play('jump', { restart: true });
    }

    // empujes de micro-códigos (jetpack, explosiones, viento…)
    if (p.vel.x || p.vel.z) {
      this._tryMove(p.vel.x * dt, 0) || (p.vel.x = 0);
      this._tryMove(0, p.vel.z * dt) || (p.vel.z = 0);
      const fr = Math.exp(-(p.onGround ? 8 : 0.6) * dt);
      p.vel.x *= fr; p.vel.z *= fr;
      if (Math.abs(p.vel.x) < 0.02) p.vel.x = 0;
      if (Math.abs(p.vel.z) < 0.02) p.vel.z = 0;
    }
    // nadar: en agua profunda el jugador flota con la cabeza fuera
    const surfY = inLiquid ? this.terrain.heightAt(p.pos.x, p.pos.z, { liquidSurface: true }) : null;
    const deepWater = inLiquid && !liquid.damage && surfY - this.terrain.heightAt(p.pos.x, p.pos.z) > p.height * 0.62;
    p.swimming = deepWater && p.pos.y < surfY - p.height * 0.45;
    // salto de cabeza: entra en el agua, baja un poco y vuelve a subir nadando
    let diveCtl = false;
    if (p.dive) {
      const d = p.dive;
      d.t += dt;
      if (d.phase === 'air' && deepWater && p.pos.y + p.height * 0.4 < surfY) {
        d.phase = 'under'; d.t = 0;
        d.depth = Math.max(this.terrain.heightAt(p.pos.x, p.pos.z) + 0.5, surfY - p.height * 1.4);
        d.fwd = new V(Math.sin(p.facing), 0, Math.cos(p.facing)).multiplyScalar(Math.max(2.5, p.moveVel.length() * 0.8));
      }
      if (d.phase === 'under') {
        diveCtl = true;
        p.vel.y += (0 - p.vel.y) * 2.2 * dt;
        this._tryMove(d.fwd.x * dt, 0); this._tryMove(0, d.fwd.z * dt); d.fwd.multiplyScalar(Math.exp(-1.2 * dt));
        if (p.pos.y <= d.depth || p.vel.y > -0.5) { d.phase = 'rise'; d.t = 0; p.vel.y = Math.max(p.vel.y, 0); }
      } else if (d.phase === 'rise') {
        diveCtl = true;
        p.vel.y += (2.2 - p.vel.y) * 2 * dt;
        this._tryMove(d.fwd.x * dt, 0); this._tryMove(0, d.fwd.z * dt); d.fwd.multiplyScalar(Math.exp(-1.5 * dt));
        if (!deepWater || p.pos.y >= surfY - p.height * 0.72) { p.dive = null; p.swimming = deepWater; p.vel.y = Math.min(p.vel.y, 0.5); }
      } else if (p.onGround && d.t > 0.2) p.dive = null;   // cayó en tierra
      if (d.phase !== 'air' && this._breath !== undefined) this._breath = Math.min(this._breath, 0.2);
    }
    // nadando junto a la orilla: la mano más cercana se agarra al borde; Espacio = salir del agua trepando
    this._grab = null;
    if (p.swimming && !p.dive && !p.diving) {
      this._ledgeT = (this._ledgeT || 0) - dt;
      if (this._ledgeT <= 0) {
        this._ledgeT = 0.12;
        let found = null;
        for (const da of [0, 0.6, -0.6, 1.2, -1.2]) {
          const l = findLedge(this, p.pos, p.facing + da, { fromY: surfY, minUp: -0.05, maxUp: 1.5, reach: 1.35, radius: 0.2 });
          if (l) { found = l; found.da = da; break; }
        }
        this._ledge = found;
      }
      const l = this._ledge;
      if (l) {
        this._grab = l;
        if (wantJump && Math.abs(l.da) < 1) { startClimb(this, l, { water: true }); return; }
      }
    }
    // bucear: C o Ctrl para bajar, Espacio para subir
    const diveKey = k.has('KeyC') || k.has('ControlLeft') || k.has('ControlRight');
    if (p.swimming || (p.diving && deepWater)) {
      if (diveKey) p.diving = true;
      if (p.diving) {
        const floorY = this.terrain.heightAt(p.pos.x, p.pos.z);
        if (diveKey) p.vel.y += (-2.2 - p.vel.y) * 3 * dt;
        else if (wantJump) p.vel.y += (2.8 - p.vel.y) * 3 * dt;
        else p.vel.y += (0.35 - p.vel.y) * 1.5 * dt;          // flota hacia arriba despacio
        if (p.pos.y < floorY + 0.05) { p.pos.y = floorY + 0.05; p.vel.y = Math.max(0, p.vel.y); }
        if (p.pos.y >= surfY - p.height * 0.72) p.diving = false;
        // burbujas al respirar
        this._breath = (this._breath || 0) - dt;
        if (this._breath <= 0 && this.terrain.water) { this._breath = 1.2 + Math.random(); this.terrain.water.splashes.bubbles(p.pos.x + Math.sin(p.facing) * 0.15, p.pos.y + p.height * 0.9, p.pos.z + Math.cos(p.facing) * 0.15, 6, 0.1); }
      }
    } else p.diving = false;
    // la corriente del río arrastra al jugador
    if (inLiquid && !liquid.damage && this.terrain.water) {
      const fl = this.terrain.water.flowAt(p.pos.x, p.pos.z);
      if (fl[0] || fl[1]) { this._tryMove(fl[0] * dt * 0.85, 0); this._tryMove(0, fl[1] * dt * 0.85); }
    }
    if (diveCtl) { /* salto de cabeza bajo el agua */ } else if (p.diving) { /* ya calculado */ } else if (p.swimming) {
      const target = surfY - p.height * 0.72 + Math.sin(this.time * 2.2) * 0.04;
      p.vel.y += ((target - p.pos.y) * 9 - p.vel.y * 3) * dt;
      if (wantJump && !this._grab && p.pos.y > target - 0.25) { p.vel.y = p.jumpForce * 0.85; this.audio?.event('splash'); }   // salir del agua de un salto
    } else p.vel.y -= GRAVITY * (p.gravityScale ?? 1) * dt;
    if (inLiquid && !p.dive) p.vel.y = Math.max(p.vel.y, -3);
    p.pos.y += p.vel.y * dt;
    // techo de una cueva
    if (p.vel.y > 0 && this.terrain.caves.columnAt(p.pos.x, p.pos.z) && this.terrain.caves.solidAt(p.pos.x, p.pos.y + p.height, p.pos.z)) { p.pos.y -= p.vel.y * dt; p.vel.y = 0; }
    // techo de un modelo con colisión exacta
    if (p.vel.y > 0) for (const c of this._meshColliders || []) if (c.mc.sphereHit(p.pos.x, p.pos.y + p.height - 0.2, p.pos.z, 0.25)) { p.pos.y -= p.vel.y * dt; p.vel.y = 0; break; }
    if (p.vel.y > 0) {
      for (const c of this._colliders) {
        const b = c.box;
        if (p.pos.x + p.radius > b.min.x && p.pos.x - p.radius < b.max.x && p.pos.z + p.radius > b.min.z && p.pos.z - p.radius < b.max.z && p.pos.y + p.height > b.min.y && p.pos.y < b.min.y) {
          p.pos.y = b.min.y - p.height;
          p.vel.y = 0;
        }
      }
    }
    const g = this._groundAt(p.pos.x, p.pos.z, p.pos.y);
    const snap = p.onGround && p.vel.y <= 0 ? 0.3 : 0;
    if (p.pos.y <= g.y + snap) { p.pos.y = g.y; p.vel.y = 0; p.onGround = true; p.ground = g.handle; }
    else { p.onGround = !!p.swimming; p.ground = null; }
    if (p.ground) p.groundPrev.copy(p.ground.position);

    if (inLiquid && liquid.damage) this.damagePlayer(liquid.damage * dt);
    if (p.pos.y < BASE_Y - 15) {
      this.damagePlayer(25);
      this.toast('¡Te has caído!');
      p.pos.copy(this.spawnPoint);
      p.vel.set(0, 0, 0);
    }

    if (this.camMode === 'first') p.facing = this.camYaw;
    else if (this.camMode === 'top' && !this.touchMode && this.noLock) {
      // vista cenital: el personaje mira hacia el ratón
      const ray = new THREE.Raycaster();
      ray.setFromCamera(this._mouseNDC, this.camera);
      const hit = new V();
      if (ray.ray.intersectPlane(new THREE.Plane(new V(0, 1, 0), -(p.pos.y + 1)), hit)) p.facing = Math.atan2(hit.x - p.pos.x, hit.z - p.pos.z);
    }
    // animación: variantes (estrafe, giros, con arma, nadar…) si el modelo las tiene; si no, las básicas
    if (!p.dive || p.dive.phase === 'rise') {
      const lst = { idleTurn: autoTurn || !!p.crouch, crouch: !!p.crouch, moving: moving && !forced, running, swimming: p.swimming || p.diving || p.dive?.phase === 'rise', onGround: p.onGround, armed, side, back, turn: p.turnRate };
      // mezcla suave de andar / atrás / estrafe / giro (los modelos 3D); si no se puede, la animación que toca
      p._lxs = THREE.MathUtils.lerp(p._lxs ?? 0, lst.moving ? (p.lx ?? 0) : 0, 1 - Math.exp(-10 * dt));
      p._lzs = THREE.MathUtils.lerp(p._lzs ?? 1, lst.moving ? (p.lz ?? 1) : 1, 1 - Math.exp(-10 * dt));
      const W = this._cineAnim ? null : locomotionBlend(this.playerAnim, { ...lst, lx: p._lxs, lz: p._lzs });
      // cinemática: la animación que diga la línea de tiempo
      if (this._cineAnim) this.playerAnim.play(this._cineAnim);
      else if (W && !this.playerAnim.busy) this.playerAnim.blendTo(W);
      else { const [an, sp] = locomotion(this.playerAnim, lst); this.playerAnim.play(an, { speed: sp }); }
    } else if (p.dive.phase === 'under' && this.playerAnim.has?.('swim')) this.playerAnim.play('swim');
    this.playerRig.root.position.copy(p.pos);
    this.playerRig.root.rotation.y = p.facing;
    applyPitch(this, dt);
    this.playerAnim.update(dt);
    // manos en la orilla
    const gw = this._grab ? 1 : 0;
    this._grabW = THREE.MathUtils.lerp(this._grabW || 0, gw, 1 - Math.exp(-8 * dt));
    if (this._grabW > 0.02 && (this._grab || this._lastGrab)) {
      if (this._grab) this._lastGrab = this._grab;
      const l = this._lastGrab;
      this._ikBones ??= rideBones(this.playerRig);
      // la mano del lado de la orilla; de frente, las dos
      const wl = l.da > 0.3 ? 1 : l.da < -0.3 ? 0 : 1, wr = l.da < -0.3 ? 1 : l.da > 0.3 ? 0 : 1;
      handsOnLedge(this.playerRig, this._ikBones, l, wl * this._grabW, wr * this._grabW);
    }
    applyGripIK(this, dt);
    this._comboTick();
    p.cooldown -= dt;
  }

  _updateEntities(dt) {
    for (const h of this.handles.slice()) {
      if (h.destroyed) continue;
      // en una cinemática, sus micro-códigos no lo mueven (lo lleva la línea de tiempo)
      if (!h._cine) for (const s of h.scripts) s.call('onUpdate', h, dt);
      this._smoothTurn(h, dt);
      h.animator?.update(dt);
      const model = h.object.userData.model;
      if (h.type === 'pickup' && model) { model.rotation.y += dt * 2; model.position.y = 0.6 + Math.sin(this.time * 3) * 0.12; }
      if (h._flash > 0) { h._flash -= dt; h._setFlash(h._flash > 0); }
    }
    this.handles = this.handles.filter((h) => !h.destroyed);
  }

  // Giro suave de personajes (bots): rota con lerp hacia where lookAt apuntó y
  // superpone la animación de giro (idle_turn quieto, run_turn corriendo) al peso justo.
  _smoothTurn(h, dt) {
    const A = h.animator;
    // velocidad horizontal (para saber si está quieto, andando o corriendo)
    const pos = h.object.position;
    const hs = Math.hypot(pos.x - (h._px ?? pos.x), pos.z - (h._pz ?? pos.z)) / Math.max(dt, 1e-4);
    h._speed = THREE.MathUtils.lerp(h._speed ?? 0, hs, 1 - Math.exp(-8 * dt));
    h._px = pos.x; h._pz = pos.z;

    let turnRate = 0;
    if (h._wantYaw !== undefined && h._wantYaw !== null) {
      const cur = h.object.rotation.y;
      const delta = angDiff(h._wantYaw, cur);
      const maxStep = (h.turnSpeed ?? 7) * dt;   // rad/s
      const step = Math.max(-maxStep, Math.min(maxStep, delta));
      h.object.rotation.y = cur + step;
      turnRate = step / Math.max(dt, 1e-4);
      if (Math.abs(delta) < 0.012) h._wantYaw = null;   // ya está mirando
    }
    h._turnRate = THREE.MathUtils.lerp(h._turnRate ?? 0, turnRate, 1 - Math.exp(-10 * dt));

    // animación de giro, según la velocidad: quieto → idle_turn, corriendo → run_turn
    if (!A || !A.setTurn) return;
    if (A.busy) { A.setTurn(null, 0); return; }
    const base = A.current || '';
    const moving = h._speed > 1.3;
    const running = moving && /run/.test(base);
    const idleish = !moving || /^idle\d*$/.test(base);
    let name = null, w = 0;
    if (Math.abs(h._turnRate) > 0.4) {
      const dir = h._turnRate > 0 ? 'L' : 'R';
      if (running) { name = `run_turn_${dir}`; w = Math.min(0.6, Math.max(0, (Math.abs(h._turnRate) - 0.6) / 3)); }
      else if (idleish) { name = `idle_turn_${dir}`; w = Math.min(1, Math.max(0, (Math.abs(h._turnRate) - 0.4) / 2.4)); }
    }
    A.setTurn(name && A.has(name) ? name : null, w);
  }

  _updateTouches(dt) {
    const p = this.p, r = p.radius;
    const pb = new THREE.Box3(new V(p.pos.x - r, p.pos.y, p.pos.z - r), new V(p.pos.x + r, p.pos.y + p.height, p.pos.z + r));
    for (const h of this.handles.slice()) {
      if (h.destroyed) continue;
      const wants = h.type === 'pickup' || h.hasHook('onTouch') || h.hasHook('onEnter') || h.hasHook('onExit') || (h.type === 'trigger' && this.story?.enabled);
      if (!wants) continue;
      const touching = h.getBox().intersectsBox(pb);
      if (touching && !h._touching) {
        h._touching = true;
        if (h.type === 'pickup') { this._pickup(h); continue; }
        h.scripts.forEach((s) => s.call('onEnter', h, this.playerHandle));
        this.story?.emit('enter', { zone: h.name, type: h.type });
      } else if (!touching && h._touching) {
        h._touching = false;
        h.scripts.forEach((s) => s.call('onExit', h, this.playerHandle));
        this.story?.emit('exit', { zone: h.name, type: h.type });
      }
      if (touching && !h.destroyed) h.scripts.forEach((s) => s.call('onTouch', h, this.playerHandle, dt));
    }
  }

  _updateDying(dt) {
    for (const d of this.dying) {
      d.t -= dt;
      d.obj.scale.copy(d.s).multiplyScalar(Math.max(0.001, d.t / 0.25));
      if (d.t <= 0) { this.scene.remove(d.obj); disposeObject(d.obj); }
    }
    this.dying = this.dying.filter((d) => d.t > 0);
  }

  _updateCamera() {
    const p = this.p;
    // cinemática: la cámara la lleva la historia
    this.story?.lateUpdate?.();
    if (this.story?.cameraOverride(this.camera)) { if (this.playerRig) this.playerRig.root.visible = true; this._updateOcclusion(null, null); return; }
    if (this.camMode === 'first' && !this.vehicles?.driving) {
      // primera persona: la cámara en los ojos; el cuerpo no se ve
      const eye = new V(p.pos.x, p.pos.y + (p.viewH ?? p.height) * 0.92, p.pos.z);
      this.camera.position.copy(eye);
      const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
      this.camera.lookAt(eye.clone().add(new V(Math.sin(this.camYaw) * cp, -sp, Math.cos(this.camYaw) * cp)));
      this.playerRig.root.visible = false;
      this._updateOcclusion(null, null);
      return;
    }
    if (this.camMode === 'first') this.playerRig.root.visible = false;
    const target = new V(p.pos.x, p.pos.y + (this.vehicles?.driving ? this.vehicles.active.def.camHeight : (p.viewH ?? p.height) * 0.85), p.pos.z);
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const desired = target.clone().add(new V(-Math.sin(this.camYaw) * cp, sp, -Math.cos(this.camYaw) * cp).multiplyScalar(this.camDist));
    // solo el terreno y las cuevas acercan la cámara; paredes y objetos no: se vuelven semitransparentes
    const steps = Math.max(12, Math.ceil(this.camDist / 0.2));
    for (let i = 1; i <= steps; i++) {
      const q = target.clone().lerp(desired, i / steps);
      const blocked = this.terrain.caves.columnAt(q.x, q.z) ? this.terrain.caves.solidAt(q.x, q.y - 0.25, q.z) || this.terrain.caves.solidAt(q.x, q.y + 0.25, q.z) : this.terrain.heightAt(q.x, q.z) > q.y - 0.3;
      if (blocked) { desired.copy(target.clone().lerp(desired, Math.max(0.12, (i - 1) / steps))); break; }
    }
    this._updateOcclusion(desired, target);
    this.camera.position.copy(desired);
    if (this._shake > 0) { const k = this._shake; this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k; this._shake = Math.max(0, k - 0.016 * 2.5); }
    this.camera.lookAt(target);
  }

  // ---------- Sonidos ambiente (🔊): suenan en su sitio, más fuerte cuanto más cerca ----------
  _updateSoundEmitters() {
    const A = this.audio;
    if (!A?.ctx) return;
    const pp = this.p.pos;
    for (const h of this.handles) {
      if (h.type !== 'sound') continue;
      const S = h.data.sound || {};
      if (!S.ref || S.autoplay === false && !h._sndOn) continue;
      const d = h.object.getWorldPosition(this._sndTmp ||= new V()).distanceTo(pp);
      const range = Math.max(1, S.distance || 18);
      const v = (S.volume ?? 1) * Math.pow(Math.max(0, 1 - d / range), 1.5) * (h.object.visible === false || h.data.active === false ? 0 : 1);
      if (S.loop !== false) {
        if (!h._snd && !h._sndPending && v > 0.001) {
          h._sndPending = true;
          A.play(S.ref, { loop: true, volume: 0.0001, throttle: 0 }).then((x) => { h._sndPending = false; h._snd = x; });
        }
        if (h._snd) h._snd.gain.gain.setTargetAtTime(Math.max(0.0001, v), A.ctx.currentTime, 0.15);
      } else if (!h._sndPlayed && v > 0.02) {
        h._sndPlayed = true;   // sin bucle: suena una vez al acercarse
        A.play(S.ref, { volume: v, throttle: 0 });
      }
    }
  }

  // ---------- Lo que tapa al jugador se vuelve semitransparente ----------
  // Rayos de la cámara a la cabeza, el pecho y los pies del jugador: lo que corten se desvanece
  // (y vuelve a verse normal en cuanto deja de tapar).
  _updateOcclusion(cam, target) {
    const now = performance.now();
    const dt = Math.min(0.1, ((now - (this._occT || now)) / 1000) || 0.016);
    this._occT = now;
    this._occ ??= new Map();       // objeto → { list: [[malla, materialOriginal, materialSemitransparente]], f, want }
    const p = this.p;
    const hit = new Set(), hitH = new Set(), near = new Set();
    // solo jugando: en cinemáticas (aunque la cámara siga al jugador), menús o pausa no se vuelve nada transparente
    const playing = this.started && !this.ended && !this.story?.cin && !this.ui?.paused;
    if (cam && playing && (this.camMode !== 'first' || this.vehicles?.driving)) {
      const pts = [target, new V(p.pos.x, p.pos.y + 0.3, p.pos.z), new V(p.pos.x, p.pos.y + p.height, p.pos.z)];
      const seg = new THREE.Box3().setFromPoints([cam, ...pts]).expandByScalar(0.3);
      const ray = this._occRay ||= new THREE.Raycaster();
      const driving = this.vehicles?.driving ? this.vehicles.active?.h : null;
      const cands = [];
      for (const h of this.handles) {
        if (h.destroyed || !h.object?.parent || h.object.visible === false) continue;
        if (h.type === 'npc' || h.type === 'trigger' || h.type === 'pickup' || h.type === 'spawn' || h.type === 'light' || h.type === 'particles') continue;
        if (h === driving) continue;
        const O = h.object, q = O.quaternion, ps = O.position, k = h._occK ||= new Float64Array(8);
        if (!h._occBox || k[0] !== ps.x || k[1] !== ps.y || k[2] !== ps.z || k[3] !== q.x || k[4] !== q.y || k[5] !== q.z || k[6] !== q.w || k[7] !== O.scale.x + O.scale.y * 3 + O.scale.z * 7) {
          k[0] = ps.x; k[1] = ps.y; k[2] = ps.z; k[3] = q.x; k[4] = q.y; k[5] = q.z; k[6] = q.w; k[7] = O.scale.x + O.scale.y * 3 + O.scale.z * 7;
          h._occBox = visibleBox(O, h._occBox || new THREE.Box3());
        }
        if (h._occBox.intersectsBox(seg)) cands.push(h);
      }
      // ¿se dibuja? (las mallas en lote están ocultas pero se ven a través del lote; los cutters y ayudas no)
      const seen = (m, root) => {
        for (let q = m; q && q !== root.parent; q = q.parent) if (q.visible === false && !q.userData.egdBatched) return false;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        return mats.some((x) => x && x.visible !== false && x.colorWrite !== false && !(x.transparent && x.opacity < 0.05));
      };
      if (cands.length) {
        for (const pt of pts) {
          const dir = pt.clone().sub(cam), len = dir.length();
          if (len < 0.3) continue;
          dir.divideScalar(len);
          ray.set(cam, dir); ray.far = len - 0.25; ray.near = 0;
          for (const h of cands) {
            if (!ray.ray.intersectsBox(h._occBox)) continue;
            const r = ray.intersectObject(h.object, true).find((x) => x.object.isMesh && !x.object.isSprite && !x.object.userData.particleHelper && seen(x.object, h.object));
            if (r) { hit.add(h.object); hitH.add(h); }
          }
        }
      }
      // las piezas pegadas a la que tapa (paredes de al lado, esquinas, el resto de la fachada) también se aclaran, menos
      if (hitH.size) {
        const camD = cam.distanceTo(target) + 0.5, tmpC = new V(), grow = new THREE.Box3(), segP = new V();
        for (const h of this.handles) {
          if (hitH.has(h) || !h._occBox || h.destroyed || !h.object?.parent || h.object.visible === false) continue;
          if (h.type === 'npc' || h.type === 'trigger' || h.type === 'pickup' || h.type === 'spawn' || h.type === 'light' || h.type === 'particles') continue;
          const b = h._occBox, sz = b.getSize(tmpC);
          if (sz.y < 0.6) continue;                                   // suelos y techos no: solo lo que se levanta (paredes, columnas…)
          if (b.getCenter(tmpC).distanceTo(cam) > camD) continue;    // lo que queda detrás del jugador, no
          // a la altura del jugador (no la planta de arriba o de abajo)
          if (Math.min(b.max.y, p.pos.y + p.height + 0.6) - Math.max(b.min.y, p.pos.y - 0.2) < 0.4) continue;
          let isNear = false;
          // pegada (o casi: hasta 1 m) a una pieza que tapa…
          for (const o of hitH) {
            const hb = o._occBox;
            if (grow.copy(hb).expandByScalar(1.0).intersectsBox(b) && Math.min(b.max.y, hb.max.y) - Math.max(b.min.y, hb.min.y) >= 0.4) { isNear = true; break; }
          }
          // …o muy cerca de la línea entre la cámara y el jugador (lo que casi tapa)
          if (!isNear) for (let k = 0; k <= 6 && !isNear; k++) { segP.lerpVectors(cam, target, k / 6); if (b.distanceToPoint(segP) < 1.3) isNear = true; }
          if (isNear) near.add(h.object);
        }
      }
    }
    for (const obj of [...hit, ...near]) {
      let st = this._occ.get(obj);
      if (!st) {
        this.batcher?.release(obj);   // fuera del dibujo por lotes para poder cambiar su material
        const list = [];
        obj.traverse((m) => {
          if (!m.isMesh || !m.material) return;
          // capas de material: se ocultan mientras la pieza está semitransparente
          if (m.userData.matLayer) { list.push([m, null, null, m.visible]); m.visible = false; return; }
          const orig = m.material;
          const fade = (x) => { const c = x.clone(); c.transparent = true; c.depthWrite = false; c.userData.egdOccBase = x.opacity ?? 1; return c; };
          const faded = Array.isArray(orig) ? orig.map(fade) : fade(orig);
          list.push([m, orig, faded]);
          m.material = faded;
        });
        st = { list, f: 1 };
        this._occ.set(obj, st);
      }
      st.want = hit.has(obj) ? 0.28 : 0.6;   // la que tapa, muy transparente; las de al lado, menos
    }
    for (const [obj, st] of this._occ) {
      if (!hit.has(obj) && !near.has(obj)) st.want = 1;
      st.f += Math.sign(st.want - st.f) * Math.min(Math.abs(st.want - st.f), dt * 5);
      if (st.want === 1 && st.f >= 0.999) {
        for (const [m, orig, faded, vis] of st.list) {
          if (!orig) { m.visible = vis; continue; }
          if (m.material === faded) m.material = orig;
          for (const x of Array.isArray(faded) ? faded : [faded]) x.dispose();
        }
        this._occ.delete(obj);
        continue;
      }
      for (const [, , faded] of st.list) if (faded) for (const x of Array.isArray(faded) ? faded : [faded]) x.opacity = x.userData.egdOccBase * st.f;
    }
  }

  // ---------- Jugador: vida, inventario, objetos ----------
  damagePlayer(n) {
    if (this.ended || n <= 0) return;
    this.audio?.event('hurt');
    this.p.health = Math.max(0, this.p.health - n);
    this.p.hurt = Math.min(1, this.p.hurt + (n >= 1 ? 0.6 : n * 0.3));
    if (n >= 5) { const A = this.playerAnim; A.playOnce(this._armed() === 'gun' && A.has?.('hit_gun') ? 'hit_gun' : 'hit'); }
    if (this.p.health <= 0) this.end(false, 'Has muerto');
  }

  giveItem(ref, qty = 1) {
    const item = this.findItem(ref);
    if (!item) { this.log.warn(`Objeto no encontrado: ${ref}`); return false; }
    const s = this.inventory.find((s) => s.itemId === item.id);
    if (s) s.qty += qty; else this.inventory.push({ itemId: item.id, qty });
    if (this.inventory.length === 1) this._equip(0);
    this._updateHotbar();
    return true;
  }

  removeItem(ref, qty = 1) {
    const item = this.findItem(ref);
    const i = item ? this.inventory.findIndex((s) => s.itemId === item.id) : -1;
    if (i < 0) return false;
    this.inventory[i].qty -= qty;
    if (this.inventory[i].qty <= 0) {
      this.inventory.splice(i, 1);
      this._equip(Math.min(this.equipped, this.inventory.length - 1));
    }
    this._updateHotbar();
    return true;
  }

  _pickup(h) {
    const item = this.findItem(h.data.itemId);
    if (item) {
      const qty = h.data.props?.qty || 1;
      this.giveItem(item.id, qty);
      this.audio?.event('pickup');
      this.toast('Has recogido: ' + item.name + (qty > 1 ? ' x' + qty : ''));
      this.story?.emit('pickup', { item: item.name, qty, name: h.name });
    }
    h.destroy();
  }

  _equip(i) {
    this.equipped = Math.max(0, i);
    const hand = this.playerRig.handR;
    if (this.handModel) { hand.remove(this.handModel); disposeObject(this.handModel); this.handModel = null; }
    const slot = this.inventory[this.equipped];
    const item = slot && this.findItem(slot.itemId);
    if (item) {
      this.handModel = buildItem(item);
      if (item.category === 'tool' && item.subtype === 'torch') {
        const l = new THREE.PointLight(item.stats?.lightColor || '#ffb347', item.stats?.lightIntensity || 25, 12, 2);
        l.position.y = 0.5;
        this.handModel.add(l);
      }
      hand.add(this.handModel);
    }
    this._updateHotbar();
  }

  _itemScript(item) {
    if (!this._itemScripts.has(item.id)) {
      const def = this.findScript(item.scriptId);
      this._itemScripts.set(item.id, def ? new ScriptInstance(def, this.playerHandle, this.api, item.scriptParams || {}, this.log) : null);
    }
    return this._itemScripts.get(item.id);
  }

  _useItem() {
    const p = this.p;
    if (p.cooldown > 0) return;
    const slot = this.inventory[this.equipped];
    const item = slot && this.findItem(slot.itemId);
    // sin nada en la mano: puñetazos (con combo) si el personaje tiene animación de ataque
    if (!item) { if (this.playerAnim.has?.('attack')) this._meleeAttack(1.6, 8, 0.45); return; }
    const st = item.stats || {};
    p.cooldown = st.cooldown ?? 0.4;
    if (this.camMode !== 'top') p.facing = this.camYaw;

    const inst = item.scriptId ? this._itemScript(item) : null;
    if (inst?.has('onUse')) {
      this.playerAnim.playOnce('use');
      inst.call('onUse', this.playerHandle, item);
      return;
    }
    if (item.category === 'weapon') {
      if (item.subtype === 'ranged') {
        const A = this.playerAnim;
        if (A.has?.('shoot')) A.playOnce('shoot'); else A.playOnce('attack', null, 1.6);
        this.audio?.event('shoot');
        this.shoot({ from: 'player', damage: st.damage ?? 20, speed: st.speed ?? 22, range: st.range ?? 30, color: itemMainColor(item) });
      } else {
        this._meleeAttack(st.range ?? 2.2, st.damage ?? 20, st.cooldown ?? 0.4);
      }
    } else if (item.category === 'consumable') {
      if ((st.heal || 0) > 0 && p.health >= p.maxHealth) { this.toast('Tu vida ya está al máximo'); p.cooldown = 0.2; return; }
      this.playerAnim.playOnce('use');
      if (st.heal) { this.playerHandle.heal(st.heal); this.toast('+' + st.heal + ' vida'); }
      this.removeItem(item.id, 1);
    } else if (item.category === 'tool') {
      if (item.subtype === 'key') { this.toast('Acércate a una puerta y pulsa E'); return; }
      if (item.subtype === 'torch') { const l = this.handModel?.children.find((c) => c.isLight); if (l) l.visible = !l.visible; return; }
      this.playerAnim.playOnce('attack');
      this.timers.push({ t: 0.18, fn: () => this._melee(st.range ?? 2, st.power ?? 10, item.subtype === 'pickaxe') });
    }
  }

  // ---------- Cuerpo a cuerpo: combos, ataque de cerca (empuja) y ataque corriendo ----------
  _meleeAttack(range, dmg, cooldown) {
    this.story?.playerMelee();
    const p = this.p, A = this.playerAnim, now = this.time;
    const dur = (n) => A.clips?.[n]?.duration || 0.6;
    const c = this._combo;
    // pulsado durante un golpe del combo: se encadena el siguiente (al pasar la mitad del golpe)
    if (c && now - c.t0 < c.dur && c.kind === 'combo') {
      if (now - c.t0 < c.dur * 0.45) { c.queued = { range, dmg, cooldown }; return; }
    }
    const fwd = new V(Math.sin(p.facing), 0, Math.cos(p.facing));
    // ¿hay alguien muy cerca delante? ataque de cerca que lo empuja
    let near = null;
    if (A.has?.('attack_near')) {
      // personajes, vehículos, construcciones y objetos (estáticos o dinámicos) pegados delante
      const NEAR_T = ['npc', 'vehicle', 'build', 'prop', 'primitive', 'model', 'composite'];
      const cp = new V(), feet = new V();
      for (const h of this.handles) {
        if (h.destroyed || !NEAR_T.includes(h.type) || h.object.visible === false) continue;
        if (h.type === 'npc' && !(h.health > 0)) continue;
        if (h.type !== 'npc' && !h.collidable && !h.body) continue;
        let d, to;
        if (h.type === 'npc') { to = new V(h.position.x - p.pos.x, 0, h.position.z - p.pos.z); d = to.length(); }
        else {
          feet.set(p.pos.x, p.pos.y + 1, p.pos.z);
          if (h.body) h.body.closest(feet, cp); else h.getBox().clampPoint(feet, cp);
          if (cp.y < p.pos.y - 0.2 || cp.y > p.pos.y + p.height) continue;
          to = new V(cp.x - p.pos.x, 0, cp.z - p.pos.z); d = to.length() + 0.45;   // al centro de un personaje
        }
        if (d < 1.5 && (d < 0.5 || to.normalize().dot(fwd) > 0.3) && (!near || d < near.d)) near = { h, d, pt: h.type === 'npc' ? null : cp.clone() };
      }
    }
    const runningNow = p.moveVel?.length() > p.speed * 1.3 && p.onGround;
    let name, kind = 'combo', idx = 0;
    if (near) { name = 'attack_near'; kind = 'near'; }
    else if (runningNow && A.has?.('attack_run')) {
      name = 'attack_run'; kind = 'run';
      const cfg = this.playerRig.data?.model?.runAttack || {};
      const D0 = dur('attack_run');
      const factor = cfg.mode === 'stop' ? 0 : cfg.mode === 'slow' ? (cfg.slow ?? 0.5) : 1;
      this._runAtk = { dir: fwd.clone(), speed: p.moveVel.length(), factor, until: now + D0, lockUntil: now + D0 + Math.max(0, cfg.lock ?? 0) };
    }
    else {
      const chain = ['attack'];
      for (let i = 2; A.has?.('combo_' + i); i++) chain.push('combo_' + i);
      idx = c && c.kind === 'combo' && now - c.t0 < c.dur + 0.4 ? (c.idx + 1) % chain.length : 0;
      name = chain[idx];
    }
    const D = dur(name);
    A.playOnce(name);
    this.audio?.event('attack');
    this._combo = { kind, idx, name, t0: now, dur: D, queued: null };
    p.cooldown = kind === 'combo' ? Math.min(cooldown, D * 0.45) : Math.max(cooldown, D * 0.6);
    // el golpe llega hacia el 40 % de la animación
    const pushF = this.playerRig.data?.model?.nearPush ?? 6;
    this.timers.push({ t: Math.max(0.12, D * 0.4), fn: () => {
      this._melee(range, dmg, false, near ? pushF : 3);
      if (near && !near.h.destroyed) this._nearHit(near, fwd, pushF, dmg);
    } });
  }

  // golpe de cerca: el personaje sale empujado; un objeto dinámico sale disparado según su peso;
  // un vehículo se abolla y se balancea; una construcción u objeto estático suena, salta polvo y se daña si tiene vida
  _nearHit(near, fwd, pushF, dmg) {
    const h = near.h, p = this.p;
    if (h.type === 'npc') {
      const v = new V(h.position.x - p.pos.x, 0, h.position.z - p.pos.z);
      if (v.lengthSq() < 1e-4) v.copy(fwd);
      v.normalize().multiplyScalar(pushF).setY(Math.min(4, pushF * 0.35));
      this.vehicles?.knocks.push({ h, v, t: 0, spin: 0 });
      return;
    }
    const pt = near.pt || h.position.clone();
    if (h.body) return;   // el empujón ya se lo ha dado _melee
    if (h.type === 'vehicle') {
      // un coche pesa mucho: se mueve poco (empuje de 80 kg contra su masa) y se balancea
      const m = h.mass || 1200;
      const v = fwd.clone().multiplyScalar(pushF * 80 / m);
      if (!this.vehicles?.active || this.vehicles.active.h !== h) this.vehicles?.knocks.push({ h, v, t: 0, spin: 0, rock: Math.min(0.12, pushF * 0.012) });
    }
    this.vehicles?._sparks(pt, h.type === 'vehicle' ? 10 : 5);
    this.shake?.(0.08);
    if (!(h.health > 0)) this.audio?.event('hit', { volume: 0.5 });
  }

  // encadena el golpe pedido durante el anterior
  _comboTick() {
    const c = this._combo;
    if (c?.queued && this.time - c.t0 >= c.dur * 0.45) {
      const q = c.queued; c.queued = null;
      this.p.cooldown = 0;
      this._meleeAttack(q.range, q.dmg, q.cooldown);
    }
  }

  _melee(range, dmg, harvest = false, push = 3) {
    const p = this.p;
    const fwd = new V(Math.sin(p.facing), 0, Math.cos(p.facing));
    const c = new V(), size = new V();
    const canHarvest = harvest && this.project.player?.building?.harvest;
    let harvested = false;
    for (const h of this.handles.slice()) {
      if (h.destroyed) continue;
      const res = canHarvest && !harvested ? (h.type === 'build' ? BUILD_MATERIALS[h.data.material]?.harvest : h.type === 'prop' ? HARVEST_PROPS[h.data.prop] : null) : null;
      if (h.health <= 0 && !res) continue;
      const b = h.getBox();
      b.getCenter(c);
      b.getSize(size);
      const to = new V(c.x - p.pos.x, 0, c.z - p.pos.z);
      const d = to.length() - Math.max(size.x, size.z) / 2;
      if (d <= range && (to.length() < 0.8 || to.normalize().dot(fwd) > 0.25)) {
        if (res) { this.api.addCounter(res, 5); harvested = true; h._flash = 0.1; }
        if (h.health > 0) h.damage(dmg, this.playerHandle);
        // objeto dinámico: el golpe lo empuja (más cuanto más ligero) hacia donde mira el jugador
        if (h.body && !h.destroyed) {
          const hit = h.body.closest(new V(p.pos.x, p.pos.y + 1.1, p.pos.z), new V());
          this.physics.impulse(h, fwd.clone().setY(0.25).normalize().multiplyScalar(Math.min(h.body.mass, 80) * push * 0.9), hit);
        }
      }
    }
  }

  shoot(o = {}) {
    let origin, dir;
    if (o.from === 'entity' && o.owner) {
      origin = o.owner.position.clone().add(new V(0, 1.2, 0));
      dir = new V(this.p.pos.x, this.p.pos.y + 1, this.p.pos.z).sub(origin).normalize();
    } else {
      const p = this.p;
      this.story?.playerShot();
      origin = new V(p.pos.x, p.pos.y + 1.3, p.pos.z).add(new V(Math.sin(p.facing), 0, Math.cos(p.facing)).multiplyScalar(0.6));
      const camDir = new V();
      this.camera.getWorldDirection(camDir);
      const aim = this.camera.position.clone().add(camDir.multiplyScalar(40));
      dir = this.camMode === 'top' ? new V(Math.sin(p.facing), 0, Math.cos(p.facing)) : aim.sub(origin).normalize();
      // Ayuda de puntería: si hay un objetivo dañable casi en la línea de tiro, apunta a su centro
      const flat = new V(dir.x, 0, dir.z).normalize(), c = new V();
      let best = null, bestDot = 0.97;
      for (const h of this.handles) {
        if (h.destroyed || !(h.health > 0)) continue;
        h.getBox().getCenter(c);
        const to = new V(c.x - origin.x, 0, c.z - origin.z);
        if (to.length() > (o.range || 30)) continue;
        const d = to.normalize().dot(flat);
        if (d > bestDot) { bestDot = d; best = c.clone(); }
      }
      if (best) dir = best.sub(origin).normalize();
    }
    const size = o.size || 0.18;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), new THREE.MeshBasicMaterial({ color: o.color || '#ffd34d' }));
    mesh.position.copy(origin);
    this.scene.add(mesh);
    const speed = o.speed || 20;
    this.projectiles.push({ mesh, vel: dir.multiplyScalar(speed), life: (o.range || 30) / speed, damage: o.damage ?? 10, fromPlayer: o.from !== 'entity', owner: o.owner, size });
  }

  _updateProjectiles(dt) {
    const p = this.p;
    for (const pr of this.projectiles) {
      pr.mesh.position.addScaledVector(pr.vel, dt);
      pr.life -= dt;
      const pos = pr.mesh.position;
      if (this.terrain.caves.columnAt(pos.x, pos.z) ? this.terrain.caves.solidAt(pos.x, pos.y, pos.z) : pos.y < this.terrain.heightAt(pos.x, pos.z)) { pr.life = 0; continue; }
      // modelos con colisión exacta: el proyectil choca con sus triángulos (entra por puertas y ventanas)
      let meshHit = null;
      for (const c of this._meshColliders || []) {
        if (c.h === pr.owner) continue;
        const a0 = pos.clone().addScaledVector(pr.vel, -dt);
        if (c.mc.segment(a0.x, a0.y, a0.z, pos.x, pos.y, pos.z) >= 0) { meshHit = c.h; break; }
      }
      if (meshHit) { if (pr.fromPlayer && meshHit.health > 0) meshHit.damage(pr.damage, this.playerHandle); if (meshHit.body) this.physics.impulse(meshHit, pr.vel.clone().normalize().multiplyScalar(2 + pr.damage * 0.25), pos); pr.life = 0; continue; }
      if (pr.fromPlayer) {
        for (const h of this.handles) {
          if (h.destroyed || h === pr.owner) continue;
          if (!(h.health > 0) && !h.collidable) continue;
          if (h._meshKey && (h.data?.collisionShape || 'exact') === 'exact' && h.collidable) continue;
          // piezas de construcción: solo sus partes macizas (por el hueco de una puerta pasa la bala)
          const boxes = h.type === 'build' && h._boxes ? h._boxes : [h.getBox()];
          if (boxes.some((b) => b.clone().expandByScalar(pr.size).containsPoint(pos))) {
            if (h.health > 0) h.damage(pr.damage, this.playerHandle);
            if (h.body && !h.destroyed) this.physics.impulse(h, pr.vel.clone().normalize().multiplyScalar(2 + pr.damage * 0.25), pos);
            pr.life = 0;
            break;
          }
        }
      } else if (Math.abs(pos.x - p.pos.x) < p.radius + pr.size && Math.abs(pos.z - p.pos.z) < p.radius + pr.size && pos.y > p.pos.y && pos.y < p.pos.y + p.height) {
        this.damagePlayer(pr.damage);
        pr.life = 0;
      }
    }
    for (const pr of this.projectiles) if (pr.life <= 0) { this.scene.remove(pr.mesh); disposeObject(pr.mesh); }
    this.projectiles = this.projectiles.filter((pr) => pr.life > 0);
  }

  _nearestInteractable() {
    if (this.vehicles?.driving) return null;
    const c = new V(this.p.pos.x, this.p.pos.y + 1, this.p.pos.z);
    let best = null, bd = 1.8;
    for (const h of this.handles) {
      if (h.destroyed) continue;
      const isVehicle = h.type === 'vehicle';
      if (!isVehicle && !h.hasHook('onInteract')) continue;
      const d = h.getBox().distanceToPoint(c) - (isVehicle ? 0.8 : 0);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  // Asiento más cercano: el jugador entra por la puerta que tiene al lado (conductor, copiloto…)
  _nearestSeat() {
    if (this.vehicles?.driving || this.ended) return null;
    let best = null, bd = 1.7;
    for (const h of this.handles) {
      if (h.destroyed || h.type !== 'vehicle' || h.wrecked || h.hasHook('onInteract')) continue;
      const o = h.object;
      if (o.position.distanceTo(this.p.pos) > 8) continue;
      const cfg = rideConfig(this.project, h.data.vehicle?.kind || 'car');
      o.updateMatrixWorld(true);
      cfg.seats.forEach((seat, i) => {
        const dp = o.localToWorld(new V().fromArray(seat.door || [1.4, 0, 0]));
        const d = Math.hypot(dp.x - this.p.pos.x, dp.z - this.p.pos.z);
        if (d < bd) { bd = d; best = { h, i, seat, pos: dp }; }
      });
    }
    return best;
  }

  // Indicador de acción (rombo con texto) en la puerta del asiento; se configura en 🖼️ Interfaz → Indicador de acción
  _updateActionPrompt() {
    const el = this.hud.action;
    if (!el) return;
    const ns = this.vehicles?.leaving ? null : this._nearestSeat();
    this._seatNear = ns;
    if (!ns) { el.style.display = 'none'; return; }
    const A = { shape: 'diamond', color: '#ffffff', textColor: '#ffffff', size: 14, key: 'E', showKey: true, text: 'Entrar', ...(this.project.app?.action || {}) };
    if (this._actionStyled !== JSON.stringify(A)) {
      this._actionStyled = JSON.stringify(A);
      el.style.color = A.color;
      this.hud.actionLbl.style.color = A.textColor; this.hud.actionLbl.style.fontSize = A.size + 'px';
      const d = this.hud.actionDia;
      d.className = 'dia' + (A.shape === 'circle' ? ' circle' : A.shape === 'square' ? ' square' : A.image ? ' img' : '');
      d.style.display = A.shape === 'none' ? 'none' : '';
      d.firstChild.textContent = A.showKey && !this.touchMode ? A.key : '';
      if (A.image) this.getBuffer(A.image).then((b) => { d.className = 'dia img'; d.style.backgroundImage = `url(${URL.createObjectURL(new Blob([b]))})`; d.firstChild.textContent = ''; }).catch(() => {});
    }
    this.hud.actionLbl.textContent = `${A.text} (${ns.seat.name || (ns.seat.driver ? 'Conductor' : 'Asiento')})`;
    const p = ns.pos.clone(); p.y = this.terrain.heightAt(p.x, p.z) + 1.25;
    p.project(this.camera);
    if (p.z > 1) { el.style.display = 'none'; return; }
    const r = this.root.getBoundingClientRect?.() || { width: innerWidth, height: innerHeight };
    el.style.display = 'block';
    el.style.left = ((p.x + 1) / 2) * r.width + 'px';
    el.style.top = ((1 - p.y) / 2) * r.height + 'px';
  }

  _interact() {
    if (this.vehicles?.driving) { this.vehicles.exit(); return; }
    if (this.vehicles?.leaving) return;
    const ns = this._seatNear || this._nearestSeat();
    if (ns) { this.vehicles.enter(ns.h, ns.i); return; }
    const h = this._nearestInteractable();
    if (!h) return;
    if (h.type === 'vehicle' && !h.hasHook('onInteract')) { this.vehicles.enter(h); return; }
    h.scripts.forEach((s) => s.call('onInteract', h, this.playerHandle));
    this.story?.emit('interact', { name: h.name, type: h.type });
  }

  // ¿Hay algo encima que proteja de la nieve? Un tejado, una rampa, el suelo
  // de un modelo o un collider entre el punto y el cielo. Lo que esté debajo
  // no se acumula ni se moja: la nieve se queda en la superficie que lo tapa.
  _sheltered(x, z, y) {
    for (const sf of this._surfaces(x, z)) {
      if (sf.y > y + 0.12 && sf.y < y + 3.5 && (sf.bottom === undefined || sf.bottom < y + 0.5)) return true;
    }
    for (const c of this._colliders || []) {
      const b = c.box;
      if (x > b.min.x - 0.1 && x < b.max.x + 0.1 && z > b.min.z - 0.1 && z < b.max.z + 0.1 && b.min.y > y + 0.12 && b.min.y < y + 3.5) return true;
    }
    return false;
  }

  // Superficie real que recibe gotas y copos. Se instala al construir el mundo
  // (no en el primer contacto) para que ninguna gota atraviese un tejado ni se
  // escriba agua en una celda más alta que la montaña donde cayó.
  _bindWaterGround() {
    const W = this.terrain?.water, SP = W?.splashes;
    if (!W || !SP || W.groundInfoFn) return;
    W.groundFn = (x, z, maxY) => this.groundBelow(x, z, maxY);
    W.groundInfoFn = (x, z, maxY) => {
      let best = W.groundFn(x, z, maxY), handle = null, kind = null;
      const p = this.p;
      if (p && !this.vehicles?.driving && Math.hypot(x - p.pos.x, z - p.pos.z) < 0.45) {
        const top = p.pos.y + p.height;
        if (top <= maxY + 0.02 && top > best) { best = top; handle = this.playerRig?.root; kind = 'player'; }
      }
      for (const h of this.handles) {
        if (h.destroyed || h.object.visible === false || !h.object.position) continue;
        const o = h.object.position;
        if (Math.abs(x - o.x) > 3 || Math.abs(z - o.z) > 3) continue;
        const box = _snowBox || (_snowBox = new THREE.Box3());
        visibleBox(h.object, box);
        if (box.isEmpty() || x < box.min.x - 0.1 || x > box.max.x + 0.1 || z < box.min.z - 0.1 || z > box.max.z + 0.1) continue;
        if (box.max.y <= maxY + 0.02 && box.max.y > best) { best = box.max.y; handle = h.object; kind = h.type; }
      }
      return { y: best, handle, kind };
    };
    SP.groundFn = W.groundFn;
    SP.groundInfoFn = W.groundInfoFn;
    // Si hay techo, el copo para ahí: el suelo/personaje de debajo no recibe nieve.
    SP.snowGroundFn = (x, z, y) => W.groundInfoFn(x, z, y + 0.02);
    SP.snowHit = (x, y, z, size, info) => {
      // La acumulación sobre el objeto la gestiona el bucle de contactos
      // (updateSnow por fotograma), no cada copo: así no se duplica el ritmo.
      const obj = info?.handle;
      if (obj) this._wetSet?.add?.(obj);
    };
  }

  // Todo lo que toca el agua la mueve: el jugador, los NPC, los vehículos, los objetos y los proyectiles (según su tamaño).
  // La lluvia también moja a todos; comparten el mismo estado de humedad para que se sequen al parar.
  _waterContacts(dt) {
    this._bindWaterGround();
    const W = this.terrain.water;
    const rain = this.weather?.state?.rain ?? 0;
    const snow = this.weather?.state?.snow ?? 0;
    const SP0 = W?.splashes;
    this._wprev ??= new Map();
    if (this._wprev.size > 600) this._wprev.clear();
    this._wetSet ??= new Set();
    const touched = new Set();
    const box = new THREE.Box3(), size = new V();
    const types = ['npc', 'vehicle', 'primitive', 'prop', 'composite', 'model', 'pickup'];

    // Lluvia y nieve: ambas mojan desde arriba y bajan por el modelo. Si hay un
    // techo encima, el copo se queda en el techo y no afecta a lo de debajo.
    // Al parar, los deja en _wetSet para que goteen y se sequen como los que salen del agua.
    if (rain > 0.01 || snow > 0.01) {
      const wet = (obj, top, x, z) => {
        const covered = snow > 0.01 && this._sheltered(x, z, top);
        const rate = rain + (covered ? 0 : snow * 0.85);
        if (rate > 0.01) { updateWet(obj, dt, true, top, 12, 'rain', rate); this._wetSet.add(obj); touched.add(obj); }
        if (!covered && snow > 0.01) { updateSnow(obj, dt, true, top, snow); touched.add(obj); }
      };
      const p = this.p;
      wet(this.playerRig.root, p.pos.y + p.height, p.pos.x, p.pos.z);
      for (const h of this.handles) {
        if (h.destroyed || h.object.visible === false || !types.includes(h.type)) continue;
        // la altura del modelo no cambia cada fotograma: la medimos de vez en cuando
        if (h._rainBoxT === undefined || this.time - h._rainBoxT > 0.25) {
          visibleBox(h.object, box);
          h._rainTop = box.isEmpty() ? h.object.position.y : box.max.y + 0.02;
          h._rainBoxT = this.time;
        }
        const o = h.object.position;
        wet(h.object, h._rainTop ?? h.object.position.y, o.x, o.z);
      }
      // Huellas: el pie o un objeto que toca el manto lo hunde y deja un normal
      // map procedural. Solo se marca de vez en cuando para no saturar el campo.
      if (SP0 && snow > 0.01) {
        const mark = (x, z, r, str) => {
          const last = this._lastSnowDent;
          if (last && this.time - last.t < 0.45 && Math.hypot(x - last.x, z - last.z) < 0.3) return;
          if (SP0.snowDent(x, z, r, str)) this._lastSnowDent = { x, z, t: this.time };
        };
        const p0 = this.p;
        if (!this.vehicles?.driving && !this._sheltered(p0.pos.x, p0.pos.z, p0.pos.y)) {
          const foot = SP0.snowAt(p0.pos.x, p0.pos.z);
          if (foot) mark(p0.pos.x, p0.pos.z, 0.2, Math.min(1, foot.depth * 1.5));
        }
        for (const h of this.handles) {
          if (h.destroyed || h.object.visible === false || !types.includes(h.type)) continue;
          const o = h.object.position;
          const foot = SP0.snowAt(o.x, o.z);
          if (!foot || this._sheltered(o.x, o.z, foot.y)) continue;
          const top = SP0.snowTop(foot);
          if (h._snowBoxT === undefined || this.time - h._snowBoxT > 0.3) {
            visibleBox(h.object, box);
            h._snowBottom = box.isEmpty() ? o.y : box.min.y;
            h._snowBoxT = this.time;
          }
          if (h._snowBottom <= top + 0.08) mark(o.x, o.z, 0.24, Math.min(1, foot.depth * 1.3));
        }
      }
    }

    const SP = W?.splashes;
    if (W?.meshes.length || SP?.puddles?.length) {
      const touch = (key, x, z, minY, maxY, radius, vy, mass = 70, sx = radius, sz = radius, obj = null) => {
        const surf = W?.surfaceAt?.(x, z) ?? null;
        // un charco también es agua: moja solo hasta su propia altura
        const puddle = surf === null ? SP?.puddleAt?.(x, z, 0.05) : null;
        const puddleTop = puddle ? SP.puddleTop(puddle) : null;
        const waterTop = surf ?? puddleTop;
        const prev = this._wprev.get(key);
        const now = { x, z, y: minY, t: this.time, in: waterTop !== null && minY < waterTop + 0.05 && maxY > waterTop - 0.3 };
        this._wprev.set(key, now);
        if (!now.in) return;
        // se moja hasta donde llega el agua (con un poco de salpicadura)
        const splashUp = puddle ? 0.01 : 0.08 + Math.min(0.3, Math.abs(vy ?? 0) * 0.03);
        // si además llueve, se conserva el mojado descendente de la lluvia
        if (obj) { updateWet(obj, dt, true, Math.min(maxY, waterTop + splashUp), 12, touched.has(obj) ? 'rain' : 'water'); this._wetSet.add(obj); touched.add(obj); }
        const sp = prev ? Math.hypot(x - prev.x, z - prev.z) / Math.max(dt, 1e-3) : 0;
        // al caer al agua: chapuzón
        const fall = vy ?? (minY - prev?.y) / Math.max(dt, 1e-3);
        if (prev && !prev.in && fall < -2.5) {
          // chapuzón: el agua sube con la forma del objeto según su peso y velocidad
          if (puddle) {
            SP.spawn?.(x, puddleTop, z, { sx, sz, mass, speed: -fall });
            SP.puddleRipple?.(puddle, x, z, 1);
          } else W.splash(x, z, { sx, sz, mass, speed: -fall });
          this.audio?.event('splash');
          return;
        }
        // estela: al moverse deja ondas y espuma
        if (puddle) SP.puddleRipple?.(puddle, x, z, Math.min(1, 0.15 + sp * 0.06));
        else if (sp > 0.3) W.disturb(x, z, radius, Math.min(1.6, 0.12 + sp * 0.08) * (0.6 + radius * 0.4), Math.min(0.5, sp * 0.03) * dt * 30);
        else if (Math.random() < dt * 0.8) W.disturb(x, z, radius * 0.7, 0.08);   // quieto: ondas suaves
      };
      const p = this.p;
      if (!this.vehicles?.driving) touch('player', p.pos.x, p.pos.z, p.pos.y, p.pos.y + p.height, 0.45, p.vel.y, +this.playerHandle?.params?.masa || 70, 0.35, 0.3, this.playerRig.root);
      for (const h of this.handles) {
        if (h.destroyed || h.object.visible === false || !types.includes(h.type)) continue;
        const o = h.object.position;
        const last = this._wprev.get(h.id);
        if (h.type !== 'npc' && h.type !== 'vehicle' && last && Math.abs(last.x - o.x) + Math.abs(last.z - o.z) + Math.abs(last.y - o.y) < 0.002 && !last.in) continue;
        visibleBox(h.object, box);
        box.getSize(size);
        // peso aproximado: el del micro-código (self.mass) o volumen × densidad
        const dens = h.type === 'vehicle' ? 160 : h.type === 'npc' ? 0 : 300;
        const mass = h.mass ?? h.vars?.masa ?? (h.type === 'npc' ? 70 * Math.max(0.5, size.y / 1.8) : Math.max(1, size.x * size.y * size.z * dens));
        touch(h.id, o.x, o.z, box.min.y, box.max.y, Math.min(3.5, Math.max(size.x, size.z) / 2), null, mass, Math.min(4, size.x / 2), Math.min(4, size.z / 2), h.object);
      }
      for (const pr of this.projectiles || []) {
        const q = pr.mesh?.position || pr.pos;
        if (q) touch(pr, q.x, q.z, q.y - 0.1, q.y + 0.1, 0.12, -14, 0.3);
      }
    }

    this._touchedObjs = [...touched].filter((o) => o !== this.playerRig.root);
    // lo que salió del agua o dejó de recibir lluvia: gotea y se seca poco a poco (lejos no se ven las gotas)
    this.camera.getWorldPosition(_wetCam);
    for (const obj of this._wetSet) {
      if (touched.has(obj)) continue;
      if (!obj.parent) { this._wetSet.delete(obj); continue; }
      const near = obj.getWorldPosition(_wetPos).distanceToSquared(_wetCam) <= DRIP_MAX_DIST2;
      // La nieve acumulada solo se deshace cuando deja de nevar: al derretirse
      // baja y moja el modelo desde el contacto (updateSnow ya llama a updateWet).
      const sn = obj.userData.wet?.snow;
      if (sn && sn.k > 0.001 && snow <= 0.01) {
        const s = updateSnow(obj, dt, false, 0);
        if (s.k > 0.001) {
          if (near) { visibleBox(obj, box); drip(obj, dt, W?.splashes, box); }
          continue;
        }
      }
      const w = updateWet(obj, dt, false, 0);
      if (near) { visibleBox(obj, box); drip(obj, dt, W?.splashes, box); }
      if (w.k <= 0) this._wetSet.delete(obj);
    }
  }

  shake(amount = 0.3) { this._shake = Math.max(this._shake || 0, amount); }

  // Cámara dentro del agua: tinte, niebla azul, burbujas al entrar y gotas en la lente al salir
  _updateUnderwater(dt) {
    const W = this.terrain?.water, cam = this.camera.position;
    if (!W) return;
    if (!W.animateLava) { W.animateLava = true; W._lavaT0 = performance.now(); for (const m of W.meshes) if (m.userData.lavaRock) m.visible = false; WET_SKY.value.set(this.project.world.sky || '#bcd8ee').lerp(new THREE.Color('#ffffff'), 0.3); }
    W.marine.avoid = [this.p.pos, cam];
    // las algas se apartan del jugador y de lo que está en el agua
    W.marine.touch = [{ x: this.p.pos.x, y: this.p.pos.y, z: this.p.pos.z, r: 0.75 }, ...(this._touchedObjs || []).slice(0, 5).map((o) => ({ x: o.position.x, y: o.position.y, z: o.position.z, r: 1 }))];
    const surf = W.surfaceAt(cam.x, cam.z);
    const under = surf !== null && cam.y < surf - 0.03;
    this._lensDrops = Math.max(0, (this._lensDrops || 0) - dt / 5);
    if (under !== !!this._under) {
      const fwd = new V(); this.camera.getWorldDirection(fwd);
      if (under) {
        // entra: nube de burbujas delante de la cámara
        W.splashes.bubbles(cam.x + fwd.x * 0.9, cam.y - 0.1, cam.z + fwd.z * 0.9, Math.round(70 * (getGraphics().particles || 1)), 1.1);
        W.disturb(cam.x, cam.z, 0.4, 0.4, 0.3);
        // la niebla se cambia, no se sustituye (sustituirla recompila todos los materiales: se congelaba)
        const F = this.scene.fog;
        this._savedFog = F ? { c: F.color.clone(), near: F.near, far: F.far } : null; this._savedBg = this.scene.background;
        const s = W.world.water || {};
        const deep = new THREE.Color(s.deep || '#0b3a66'), sh = new THREE.Color(s.shallow || '#3fc6d4');
        const col = deep.clone().lerp(sh, 0.35);
        if (this.env) this.env.fogLocked = true;
        if (F) { F.color.copy(col); F.near = 0.2; F.far = Math.max(4, Math.min(30, (s.clarity ?? 3) * 3)); }
        this.scene.background = col;
        this._underCol = sh.clone().lerp(deep, 0.3);
        this.audio?.event('splash');
      } else {
        // sale: gotas que resbalan por la cámara
        const F = this.scene.fog, sf = this._savedFog;
        if (F && sf) { F.color.copy(sf.c); F.near = sf.near; F.far = sf.far; }
        if (this.env) { this.env.fogLocked = false; this.env.setTime(this.env.time); }
        this.scene.background = this._savedBg ?? this.scene.background;
        this._lensDrops = 1;
        W.disturb(cam.x, cam.z, 0.4, 0.3, 0.2);
      }
      this._under = under;
    }
    // un chapuzón cerca de la cámara también la moja
    for (const it of W.splashes.items) if (!it._camWet && Math.hypot(it.x - cam.x, it.z - cam.z) < 1.2 + it.k && cam.y < it.y + it.H + 0.5) { it._camWet = true; this._lensDrops = Math.max(this._lensDrops, 0.45 + it.k * 0.2); }
    this.post.lens = { under: under ? 1 : 0, drops: under ? 0 : this._lensDrops, color: this._underCol };
  }

  _splash(x, y, z, r = 0.5) {
    const n = Math.round((8 + r * 8) * (getGraphics().particles || 1));
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06 + Math.random() * 0.06, 6, 4), new THREE.MeshBasicMaterial({ color: '#e8f8ff', transparent: true, opacity: 0.85 }));
      m.position.set(x + (Math.random() - 0.5) * r, y + 0.05, z + (Math.random() - 0.5) * r);
      this.scene.add(m);
      this.particles.push({ m, v: new V((Math.random() - 0.5) * 3 * (0.6 + r), 2.5 + Math.random() * 3.5, (Math.random() - 0.5) * 3 * (0.6 + r)), r: new V(), life: 0.7 + Math.random() * 0.4 });
    }
  }

  // Objeto equipado: onUpdate(player, item, dt) cada fotograma; onEquip / onUnequip al cambiar
  _updateEquipped(dt) {
    const slot = this.inventory[this.equipped];
    // dentro de un vehículo el objeto se guarda (onUnequip) y se vuelve a equipar al bajar
    const item = this.vehicles?.driving ? null : slot && this.findItem(slot.itemId);
    if (item !== this._heldItem) {
      if (this._heldItem) this._itemScript(this._heldItem)?.call('onUnequip', this.playerHandle, this._heldItem);
      this._heldItem = item || null;
      if (item) this._itemScript(item)?.call('onEquip', this.playerHandle, item);
    }
    if (item && item.scriptId) this._itemScript(item)?.call('onUpdate', this.playerHandle, item, dt);
  }

  // Círculo alrededor de la mira (gasolina, recarga, carga de disparo…). value: 0..1 o null para ocultarlo
  setAimRing(value, o = {}) {
    const r = this.hud?.ring, lb = this.hud?.ringLabel;
    if (!r) return;
    if (value === null || value === undefined || value === false) { r.style.display = 'none'; lb.style.display = 'none'; return; }
    const v = clamp(+value || 0, 0, 1), col = o.color || (v < 0.25 ? '#ff4d4d' : v < 0.5 ? '#ffb020' : '#4fd1ff');
    r.style.display = 'block';
    r.style.background = `conic-gradient(${col} ${v * 360}deg, rgba(255,255,255,.18) 0deg)`;
    if (o.size) { r.style.width = r.style.height = o.size + 'px'; r.style.margin = -o.size / 2 + 'px'; }
    lb.style.display = o.label ? 'block' : 'none';
    if (o.label) lb.textContent = o.label;
  }

  // ---------- HUD ----------
  toast(msg, secs = 2.5) {
    const t = document.createElement('div');
    t.className = 'egd-toast';
    t.textContent = msg;
    this.hud.toasts.appendChild(t);
    while (this.hud.toasts.children.length > 4) this.hud.toasts.firstChild.remove();
    setTimeout(() => t.remove(), secs * 1000);
  }

  _updateHotbar() {
    if (!this.hud) return;
    this.hud.hotbar.innerHTML = '';
    this.inventory.slice(0, 9).forEach((s, i) => {
      const item = this.findItem(s.itemId);
      const d = document.createElement('div');
      d.className = 'egd-slot' + (i === this.equipped ? ' active' : '');
      d.dataset.i = i;
      d.style.background = `linear-gradient(180deg, rgba(0,0,0,.55), ${itemMainColor(item)}55)`;
      d.innerHTML = `<span class="k">${i + 1}</span>${item?.name || '?'}${s.qty > 1 ? `<span class="q">x${s.qty}</span>` : ''}`;
      this.hud.hotbar.appendChild(d);
    });
  }

  _updateCounters() {
    if (!this.hud) return;
    this.hud.counters.innerHTML = '';
    for (const [k, v] of Object.entries(this.counters)) {
      const d = document.createElement('div');
      d.className = 'egd-counter';
      d.textContent = `${k}: ${Math.round(v * 100) / 100}`;
      this.hud.counters.appendChild(d);
    }
  }

  _updateHud(dt) {
    const p = this.p;
    const pct = (p.health / p.maxHealth) * 100;
    this.hud.hpFill.style.width = pct + '%';
    this.hud.hpText.textContent = `${Math.ceil(p.health)} / ${p.maxHealth}`;
    p.hurt = Math.max(0, p.hurt - dt * 1.5);
    this.hud.hurt.style.opacity = p.hurt;
    this._updateActionPrompt();
    let near = !this.ended && this._nearestInteractable();
    // los vehículos usan el rombo de la puerta
    if (near?.type === 'vehicle' && !near.hasHook('onInteract') && this._seatNear) near = null;
    this.hud.hint.style.display = near ? 'block' : 'none';
    if (near) this.hud.hint.textContent = near.type === 'vehicle' && !near.hasHook('onInteract') ? `[E] Subir: ${near.name}` : `[E] ${near.name}`;
    else if (this.vehicles?.driving && !this.ended) { this.hud.hint.style.display = 'block'; this.hud.hint.textContent = '[E] Bajar'; }
  }

  end(victory, msg) {
    if (this.ended) return;
    this.ended = true;
    document.exitPointerLock?.();
    this.hud.click.style.display = 'none';
    this.audio?.event(victory ? 'win' : 'lose');
    const custom = this.ui?.screens.find((x) => x.role === (victory ? 'win' : 'lose'));
    if (custom) {
      this.ui.hideAll();
      this.ui.show(custom, { mensaje: msg || (victory ? '¡Victoria!' : 'Fin del juego') });
      return;
    }
    const e = this.hud.end;
    e.style.display = 'flex';
    e.querySelector('h1').textContent = msg || (victory ? '¡Victoria!' : 'Fin del juego');
    e.querySelector('h1').style.color = victory ? '#5be37a' : '#ff5a6a';
    const btns = e.querySelector('.egd-end-btns');
    btns.innerHTML = '';
    const b = document.createElement('button');
    b.textContent = 'Reiniciar';
    b.onclick = () => this.restart();
    btns.appendChild(b);
    if (this.opts.onExit) {
      const x = document.createElement('button');
      x.textContent = 'Volver al editor';
      x.style.marginLeft = '10px';
      x.onclick = () => this.opts.onExit();
      btns.appendChild(x);
    }
  }

  restart({ skipMenu = true } = {}) {
    const { container, source, opts } = this;
    this.dispose();
    const pm = new PlayMode(container, source, { ...opts, skipMenu, skipSplash: true, reloading: !opts.skipSplash || !!opts.reloading }).start();   // pantalla de carga sí, pero sin esperar
    opts.onRestart?.(pm);
    return pm;
  }

  // Opciones gráficas dentro del juego (menú de pausa → Gráficos)
  openOptions() {
    if (this.ui) this.ui.extraPause = true;
    if (this._locked()) document.exitPointerLock();
    this._gfxPanel?.close();
    this._gfxPanel = openGraphicsPanel(this.root, { onClose: () => { this._gfxPanel = null; if (this.ui) this.ui.extraPause = false; } });
  }

  dispose() {
    for (const h of this.handles || []) { try { h._snd?.stop(); } catch { /* nada */ } h._snd = null; }
    try { this.lod?.dispose(); } catch { /* nada */ }
    this.lod = null;
    try { this.batcher?.dispose(); } catch { /* nada */ }
    this.batcher = null;
    this.disposed = true;
    releaseGrips(this);
    this.story?.dispose();
    this.weather?.dispose();
    this._offGfx?.();
    this._gfxPanel?.close();
    this.post?.dispose();
    this.fps?.dispose();
    this.audio?.dispose();
    this.ui?.dispose();
    this.renderer.setAnimationLoop(null);
    for (const [t, ev, fn, o] of this._listeners) t.removeEventListener(ev, fn, o);
    this._listeners = [];
    this._ro?.disconnect();
    if (this._locked()) document.exitPointerLock();
    if (document.fullscreenElement === this.root) document.exitFullscreen?.().catch?.(() => {});
    this.scene?.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) { o.geometry?.userData?.shared || o.geometry?.dispose(); } });
    this.terrain?.dispose();
    GRASS_UNIFORMS.player.value.set(1e5, 0, 1e5);
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.root.remove();
  }
}


// ---------- Colisión ajustada a la forma de un modelo ----------
// Se proyectan los triángulos sobre una rejilla (columnas) y en cada columna se guarda la altura mínima y máxima;
// luego las columnas parecidas se juntan en cajas. Así el coche, la casa o la roca chocan por donde tienen forma.
export function shapeBoxes(obj) {
  obj.updateMatrixWorld(true);
  const meshes = [];
  obj.traverse((m) => {
    if (solidMesh(m, obj)) meshes.push(m);
  });
  if (!meshes.length) return [];
  const all = new THREE.Box3();
  for (const m of meshes) all.expandByObject(m);
  if (all.isEmpty()) return [];
  const size = all.getSize(new V());
  const cell = Math.max(0.2, Math.max(size.x, size.z) / 28);
  const NX = Math.max(1, Math.ceil(size.x / cell)), NZ = Math.max(1, Math.ceil(size.z / cell));
  const lo = new Float32Array(NX * NZ).fill(Infinity), hi = new Float32Array(NX * NZ).fill(-Infinity);
  const put = (x, y, z) => {
    const i = Math.min(NX - 1, Math.max(0, Math.floor((x - all.min.x) / cell))), j = Math.min(NZ - 1, Math.max(0, Math.floor((z - all.min.z) / cell)));
    const k = j * NX + i;
    if (y < lo[k]) lo[k] = y; if (y > hi[k]) hi[k] = y;
  };
  const a = new V(), b = new V(), c = new V();
  for (const m of meshes) {
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    const n = idx ? idx.count : pos.count;
    const stride = n > 600000 ? 3 * Math.ceil(n / 600000) : 3;
    for (let t = 0; t + 2 < n; t += stride) {
      const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
      // vértices y puntos a lo largo de los lados
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const L = Math.hypot(q.x - p.x, q.z - p.z), steps = Math.min(64, Math.ceil(L / (cell * 0.5)));
        for (let s2 = 0; s2 <= steps; s2++) { const u = steps ? s2 / steps : 0; put(p.x + (q.x - p.x) * u, p.y + (q.y - p.y) * u, p.z + (q.z - p.z) * u); }
      }
      // interior del triángulo (centros de las celdas que caen dentro)
      const minx = Math.min(a.x, b.x, c.x), maxx = Math.max(a.x, b.x, c.x), minz = Math.min(a.z, b.z, c.z), maxz = Math.max(a.z, b.z, c.z);
      if ((maxx - minx) < cell && (maxz - minz) < cell) continue;
      const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(den) < 1e-9) continue;
      const i0c = Math.max(0, Math.floor((minx - all.min.x) / cell)), i1c = Math.min(NX - 1, Math.floor((maxx - all.min.x) / cell));
      const j0c = Math.max(0, Math.floor((minz - all.min.z) / cell)), j1c = Math.min(NZ - 1, Math.floor((maxz - all.min.z) / cell));
      for (let j = j0c; j <= j1c; j++) for (let i = i0c; i <= i1c; i++) {
        const x = all.min.x + (i + 0.5) * cell, z = all.min.z + (j + 0.5) * cell;
        const w1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / den, w2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / den, w3 = 1 - w1 - w2;
        if (w1 < 0 || w2 < 0 || w3 < 0) continue;
        put(x, a.y * w1 + b.y * w2 + c.y * w3, z);
      }
    }
  }
  // columnas → cajas (se juntan las vecinas con alturas parecidas, primero en X y luego en Z)
  const tol = Math.max(0.15, size.y * 0.06);
  const rows = [];
  for (let j = 0; j < NZ; j++) {
    const row = [];
    let cur = null;
    for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      if (!(hi[k] > -Infinity)) { cur = null; continue; }
      if (cur && Math.abs(lo[k] - cur.lo) < tol && Math.abs(hi[k] - cur.hi) < tol) { cur.i1 = i; cur.lo = Math.min(cur.lo, lo[k]); cur.hi = Math.max(cur.hi, hi[k]); }
      else { cur = { i0: i, i1: i, lo: lo[k], hi: hi[k], j0: j, j1: j }; row.push(cur); }
    }
    rows.push(row);
  }
  const out = [];
  let open = [];
  for (let j = 0; j < rows.length; j++) {
    const next = [];
    for (const r of rows[j]) {
      const m = open.find((o) => o.i0 === r.i0 && o.i1 === r.i1 && Math.abs(o.lo - r.lo) < tol && Math.abs(o.hi - r.hi) < tol);
      if (m) { m.j1 = j; m.lo = Math.min(m.lo, r.lo); m.hi = Math.max(m.hi, r.hi); next.push(m); open.splice(open.indexOf(m), 1); }
      else next.push(r);
    }
    out.push(...open);
    open = next;
  }
  out.push(...open);
  return out.map((r) => new THREE.Box3(new V(all.min.x + r.i0 * cell, Math.min(r.lo, r.hi - 0.05), all.min.z + r.j0 * cell), new V(all.min.x + (r.i1 + 1) * cell, Math.max(r.hi, r.lo + 0.05), all.min.z + (r.j1 + 1) * cell)));
}

// Una caja por cada pieza visible del objeto (para lo que se mueve)
export function partBoxes(obj) {
  const out = [];
  obj.updateMatrixWorld(true);
  obj.traverse((m) => { if (solidMesh(m, obj)) out.push(visibleBox(m)); });
  return out;
}
