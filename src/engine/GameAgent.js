// Agente IA que crea juegos completos usando las herramientas del motor.
// Trabaja por pasos: piensa → usa herramientas → mira los resultados → corrige → … hasta terminar.
// Funciona con cualquier proveedor (Claude, OpenAI, Gemini, local) porque las acciones van en JSON.
import { aiChat, extractJSON, cancelAI } from './AIService.js';
import { MAP_SYSTEM, ITEM_SYSTEM, CHAR_SYSTEM, SCRIPT_SYSTEM, applyMapPlan, itemFromJSON, characterFromJSON, cleanParts } from './AIGenerators.js';
import { createEntity, createEmptyProject, migrateProject, ENTITY_TYPES } from './ProjectData.js';
import { heightAtWorld, flattenArea, TILE_TYPES, worldToTile } from './TerrainSystem.js';
import { paintWater, normalizeWater } from './WaterSystem.js';
import { PROPS } from './PropLibrary.js';
import { PREFABS, BUILD_MATERIALS, BUILD_PIECES, MODULE } from './BuildSystem.js';
import { SHAPES } from './EntityFactory.js';
import { VEHICLE_KINDS } from './VehicleSystem.js';
import { checkScript, getScriptDefaults } from './ScriptSystem.js';
import { PRESET_SCRIPTS } from './presets.js';
import { BUILTIN_SOUNDS, SOUND_EVENTS } from './AudioSystem.js';
import { WEATHER_PRESETS, defaultWeather, migrateWeather, snowTypePatchFrom } from './WeatherSystem.js';
import { UI_ROLES, UI_TYPES, UI_ACTIONS, UI_BINDS, HUD_PARTS, newElement, newScreen } from './UISystem.js';
import { uid, clamp } from './utils.js';

const num = (v, d = 0, a = -Infinity, b = Infinity) => (Number.isFinite(+v) ? clamp(+v, a, b) : d);
const col = (c, d) => {
  let v = String(c ?? '').trim();
  if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + [...v.slice(1)].map((h) => h + h).join('');
  return /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? v : d;
};
const low = (s) => String(s ?? '').trim().toLowerCase();
const short = (s, n = 400) => { s = typeof s === 'string' ? s : JSON.stringify(s); return s.length > n ? s.slice(0, n) + '…' : s; };

export const GENRES = [
  { id: 'aventura', icon: '🗡️', name: 'Aventura / RPG', prompt: 'Un RPG de aventura en una isla: un pueblo con aldeanos que dan misiones con diálogos, una cueva con enemigos, cofres con armas y pociones, un jefe final y una tienda que vende objetos por monedas. Menú principal, HUD con monedas y música épica.' },
  { id: 'shooter', icon: '🔫', name: 'Shooter', prompt: 'Un shooter en tercera persona en una base militar: oleadas de enemigos que disparan, armas a distancia (pistola láser, rifle), botiquines, munición limitada, puntuación en el HUD y victoria al sobrevivir 5 oleadas.' },
  { id: 'fps', icon: '🎯', name: 'FPS', prompt: 'Un FPS en primera persona en un laberinto de muros de metal: torretas y enemigos, armas a distancia, llaves de colores para abrir puertas, cronómetro y salida final.' },
  { id: 'carreras', icon: '🏎️', name: 'Carreras', prompt: 'Un juego de carreras: circuito con carretera, coches y buggy, puntos de control en orden, vueltas y cronómetro en el HUD, y victoria al completar 3 vueltas.' },
  { id: 'plataformas', icon: '🧗', name: 'Plataformas / Obby', prompt: 'Un obby de plataformas: plataformas flotantes de colores, plataformas móviles, trampolines, lava que hace daño, puntos de control y meta en lo alto. Cronómetro en el HUD.' },
  { id: 'sandbox', icon: '🧱', name: 'Supervivencia / Construcción', prompt: 'Un juego de supervivencia sandbox estilo Fortnite: el jugador recoge madera, piedra y metal con el pico, construye muros y rampas, y debe defenderse de oleadas nocturnas de enemigos. Jetpack escondido en un cofre.' },
  { id: 'estrategia', icon: '🏰', name: 'Estrategia / Defensa', prompt: 'Un juego de defensa de torres con vista cenital: los enemigos avanzan por un camino hacia el castillo, el jugador coloca torretas comprándolas con monedas que ganan al eliminar enemigos, y pierde si el castillo cae.' },
  { id: 'vehiculos', icon: '🚁', name: 'Mundo abierto con vehículos', prompt: 'Un mundo abierto en una isla con ciudad, carreteras y aeródromo: coche, buggy, helicóptero y avioneta con gasolina, misiones de reparto (llevar paquetes a puntos marcados) y dinero en el HUD.' },
];

// ======================= Instrucciones del agente =======================
function systemPrompt() {
  const presets = PRESET_SCRIPTS.map((p) => `- "${p.name}": ${p.description} Parámetros: ${JSON.stringify(getScriptDefaults(p.code))}`).join('\n');
  const sounds = BUILTIN_SOUNDS.map((s) => s.name).join(', ');
  return `Eres el agente creador de juegos de "Easy Game Developer", un motor 3D (three.js) con terreno por casillas, construcción modular, personajes, equipo, vehículos, micro-códigos JavaScript, interfaz y audio.
Tu trabajo: crear un JUEGO COMPLETO Y JUGABLE de principio a fin con las herramientas del motor, por pasos, hasta que funcione.

# Cómo respondes
En CADA turno devuelve SOLO un objeto JSON (sin texto fuera):
{
  "thought": "qué vas a hacer y por qué (breve, en español)",
  "plan": [ { "text": "tarea", "done": false } ],   // opcional: tu lista de tareas (envíala al principio y cuando la actualices)
  "actions": [ { "tool": "nombre", "args": { … } } ],   // 1 a 6 acciones por turno
  "done": false,                                      // true solo cuando el juego esté terminado y probado
  "message": "resumen final para el usuario (solo cuando done = true)"
}
Después de cada turno recibirás los resultados de las acciones (✓ o ✗ con el error) y un resumen del proyecto. Si algo falla, corrígelo.

# Cómo trabajar (orden recomendado)
1. Plan: tipo de juego, objetivo, condiciones de victoria y derrota, mecánicas, controles.
2. new_project (solo si el usuario pide un juego nuevo) → build_map (terreno, agua, edificios, caminos, decorado; BORRA las entidades anteriores).
3. Personajes (create_character), objetos de equipo (create_item), micro-códigos propios (create_script) para las mecánicas que no cubran las plantillas.
4. add_entities: enemigos, NPCs, recogibles, zonas, vehículos, plataformas… con sus micro-códigos y parámetros.
5. set_player (personaje, vida, velocidad, cámara, objetos iniciales, construcción), set_ui (menú, HUD, pantallas), set_audio, set_app.
6. playtest para probarlo: lee los errores y corrígelos. Repite hasta que no haya errores.
7. done = true con un mensaje que explique cómo se juega.
Un juego completo SIEMPRE tiene: punto de inicio, objetivo claro, forma de ganar (api.win o la plantilla "Meta (victoria)") y de perder (vida del jugador u otra condición con api.lose), HUD con la información importante, menú principal con el nombre del juego, música y textos en español.
Usa las plantillas siempre que sirvan; escribe micro-códigos propios para lo demás (oleadas, vueltas, tiendas, misiones, puntos de control…). Un micro-código de "gestor del juego" puesto en una entidad invisible (type "trigger" lejos del jugador, o primitive visible:false) es ideal para reglas globales (oleadas, cronómetro, puntuación).

# Coordenadas
Metros. El mapa mide 2*size metros de lado (size = número de casillas; cada casilla mide 2 m) y el centro es (0,0); x y z van de -size a +size. y = altura; en add_entities, si no pones "y", se coloca sobre el suelo. +Z es el norte. rot = giro en grados alrededor de Y.

# Herramientas
- new_project { "name": "Nombre" } → proyecto vacío (mantiene las plantillas de micro-códigos y los objetos básicos).
- build_map { "plan": { …mapa… } } → genera el mapa. Esquema del plan:
${MAP_SYSTEM.slice(MAP_SYSTEM.indexOf('Coordenadas en metros')).replace(/\n\nReglas:/, '\nReglas:')}
- set_environment { "sky": "#rrggbb", "mist": 0-1, "sun": 0-6, "ambient": 0-3, "grass": true, "weather": "tormenta" | { "rain": 0-1, "clouds": 0-1, "sun": 0-2, "wind": 0-1, "windDir": 0-360, "gusts": 0-2, "lightning": 0-1, "haze": 0-1, "puddles": 0-1 (intensidad global; tinte/onda/secado/expansión/viscosidad se configuran en cada tipo con api.weather.rainType(id, {puddle:{...}})), "rainType": "agua|radioactiva|lava|plasma", "snow": 0-1 (cantidad de nevada), "snowType": "copo|fina|grande" } } (el resto de opciones de nieve se configuran en el tipo con api.weather.snowType(id, { drops, flakeSize, fallSpeed, build, spread, melt, height, color, opacity, texture, puddle }))
  Presets de clima: ${Object.keys(WEATHER_PRESETS).join(', ')}. El clima inicial puede mezclar varias capas (lluvia + nieve + viento + rayos); para cambiarlo durante la partida usa api.weather (nieve(v), nevada(), ventisca(), clearSnow()) o un gatillo de Historia con la acción "weather".
- paint_terrain { "areas": [ { "x": 0, "z": 0, "radius": 5, "material": "${Object.keys(TILE_TYPES).join('|')}", "height": metros opcional } ] }
- flatten { "x0": -5, "z0": -5, "x1": 5, "z1": 5 } (explana una zona para construir)
- add_water { "areas": [ { "x": 0, "z": 0, "radius": 6, "level": metros de la superficie, "depth": metros de fondo (1 por defecto), "kind": "water|lava" } ] } → lagos, piscinas, ríos, lava (quema) (varias áreas seguidas); se crean bordes solos. Agua a distinta altura en casillas vecinas = cascada con espuma. Vehículo "boat" solo en agua.
- create_character { "name": …, y los campos de este esquema: ${CHAR_SYSTEM.slice(CHAR_SYSTEM.indexOf('{'))} }
- create_item { esquema: ${ITEM_SYSTEM.slice(ITEM_SYSTEM.indexOf('{'))}
  , "script": "nombre de un micro-código para onUse/onEquip/onUpdate (opcional)", "scriptParams": { } }
  Si ya existe un objeto con ese nombre, se reemplaza. Objetos que ya existen: Espada, Varita de fuego, Pico, Antorcha, Poción de vida, Llave dorada (y los que crees).
- create_script { "name": "Nombre", "description": "…", "code": "código JavaScript" } → crea o reemplaza un micro-código (se comprueba al crearlo; si hay error, te lo digo).
  API de los micro-códigos:
${SCRIPT_SYSTEM.slice(SCRIPT_SYSTEM.indexOf('Reglas:'))}
- read_script { "name": … } → devuelve el código (útil para copiar y adaptar una plantilla).
- add_entities { "entities": [ {
    "type": "primitive|prop|prefab|piece|npc|pickup|trigger|vehicle|light|spawn",
    "name": "Nombre único y descriptivo", "x": 0, "z": 0, "y": opcional, "rot": 0, "scale": [1,1,1] o número,
    "shape": "${Object.keys(SHAPES).join('|')}" (primitive), "color": "#rrggbb",
    "prop": "${Object.keys(PROPS).join('|')}" (prop),
    "prefab": "${Object.keys(PREFABS).join('|')}", "wall": "${Object.keys(BUILD_MATERIALS).join('|')}", "roof": "tile|wood|metal|stone" (prefab: edificio completo de 8×8 m),
    "piece": "${Object.keys(BUILD_PIECES).join('|')}", "material": material, "breakable": true (piece: pieza modular de ${MODULE.cell} m),
    "character": "nombre del personaje" (npc), "item": "nombre del objeto", "qty": 1 (pickup),
    "vehicle": "${Object.keys(VEHICLE_KINDS).join('|')}" (vehicle; la lancha solo en agua),
    "collidable": true|false, "visible": true|false, "health": 0 (vida > 0 = se puede romper con armas),
    "scripts": [ { "script": "nombre del micro-código", "params": { … } } ]
  } ] }  (máx. 60 por llamada). "spawn" mueve el punto de inicio del jugador (solo hay uno).
- remove_entities { "names": ["nombre exacto"], "match": "texto que contenga el nombre", "type": "tipo" }
- update_entity { "name": "nombre exacto", "x":…, "z":…, "y":…, "rot":…, "color":…, "scripts": [ … ] (reemplaza), "visible":…, "collidable":…, "health":… }
- set_player { "character": "nombre", "maxHealth": 100, "speed": 5, "jump": 8, "camera": "third|first|top", "startItems": [ { "item": "nombre", "qty": 1 } ], "building": true|false, "buildCost": 10, "startMaterials": { "Madera": 40, "Piedra": 0, "Metal": 0 } }
  camera: third = tercera persona (aventura, shooter, plataformas), first = primera persona (FPS), top = vista cenital (estrategia, twin-stick: el jugador apunta con el ratón).
- set_ui { "hud": { ${Object.keys(HUD_PARTS).map((k) => `"${k}": true`).join(', ')} }, "replace": false,
    "screens": [ { "name": "Nombre", "role": "${Object.keys(UI_ROLES).join('|')}", "bg": "#rrggbb", "bgOpacity": 0-1, "music": "nombre de música", "pauseGame": true,
      "elements": [ { "type": "${Object.keys(UI_TYPES).join('|')}", "name": "…", "text": "…", "x": 50, "y": 50, "w": 26, "h": 9, "fontSize": 4, "color": "#ffffff", "bg": "#rrggbb", "bold": true,
        "action": "${Object.keys(UI_ACTIONS).join('|')}", "target": "pantalla / sonido / mensaje", "bind": "${Object.keys(UI_BINDS).filter(Boolean).join('|')}", "bindKey": "nombre del contador o variable", "max": 100 } ] } ] }
  x, y, w, h en % de la pantalla (x,y = centro del elemento); fontSize en % del alto. Textos con {vida} {vidaMax} {tiempo} {mensaje} {var.nombre} {NombreDelContador}.
  Una pantalla con el mismo nombre o el mismo papel (main, pause, win, lose) se reemplaza. role "hud" = siempre visible durante el juego.
- set_audio { "music": "nombre", "menuMusic": "nombre", "musicVolume": 0.5, "sfxVolume": 0.8, "events": { ${Object.keys(SOUND_EVENTS).map((k) => `"${k}": "sonido"`).join(', ')} } }
  Sonidos y músicas integrados: ${sounds}.
- set_app { "title": "Título", "iconText": "emoji o 2 letras", "iconBg": "#rrggbb", "splash": { "bg": "#rrggbb", "text": "…", "textColor": "#rrggbb" } }
- list { "what": "entities|scripts|items|characters|screens", "filter": "texto" }
- playtest { "seconds": 6 } → ejecuta el juego en segundo plano y devuelve errores de los micro-códigos, avisos y estado (vida, contadores, entidades). Úsalo antes de terminar.
- validate {} → comprueba referencias (micro-códigos, personajes, objetos) sin ejecutar.

# Plantillas de micro-códigos disponibles (úsalas por su nombre)
${presets}

# Consejos
- Pon nombres únicos a las entidades importantes (los micro-códigos las buscan con api.find('Nombre')).
- Los enemigos son "npc" con la plantilla "Enemigo perseguidor"; las torretas, con "Torreta". Los coleccionables: primitive cylinder con "Moneda / Recolectable".
- Para que algo dé victoria/derrota usa api.win('mensaje') / api.lose('mensaje') o la plantilla "Meta (victoria)".
- Para mostrar datos en el HUD: contadores (api.addCounter) salen solos; o set_ui con una pantalla role "hud" y textos {NombreDelContador}.
- No pongas cosas dentro del agua (salvo lanchas) ni dentro de edificios. Deja espacio libre alrededor del inicio.
- Sé ambicioso pero preciso: es mejor un juego pequeño que funciona que uno grande roto.`;
}

// ======================= Herramientas =======================
export class GameAgent {
  constructor(app, { onEvent = () => {}, maxSteps = 30 } = {}) {
    this.app = app;
    this.onEvent = onEvent;
    this.maxSteps = maxSteps;
    this.history = [];      // [{ step, thought, actions:[{tool, ok, result}] }]
    this.request = '';
    this.plan = [];
    this.stopped = false;
    this.running = false;
  }

  get project() { return this.app.project; }

  emit(type, data) { try { this.onEvent({ type, ...data }); } catch { /* interfaz */ } }

  // ---------- utilidades ----------
  groundY(x, z) { const h = heightAtWorld(this.project.world, x, z); return Number.isFinite(h) ? Math.max(h, -1) : 0; }
  half() { return this.project.world.size * this.project.world.tileSize / 2 - 1; }
  findScript(ref) { const r = low(ref); return this.project.scripts.find((s) => s.id === ref || low(s.name) === r) || this.project.scripts.find((s) => low(s.name).includes(r) && r.length > 3); }
  findItem(ref) { const r = low(ref); return this.project.items.find((i) => i.id === ref || low(i.name) === r); }
  findChar(ref) { const r = low(ref); return this.project.characters.find((c) => c.id === ref || low(c.name) === r); }
  findSound(ref) { const r = low(ref); const all = [...(this.project.sounds || []), ...BUILTIN_SOUNDS]; return all.find((s) => s.id === ref || low(s.name) === r) || all.find((s) => low(s.name).includes(r) && r.length > 2); }

  scriptRefs(list, warn) {
    return (Array.isArray(list) ? list : []).map((s) => {
      if (typeof s === 'string') s = { script: s };
      const def = this.findScript(s.script || s.scriptId || s.name);
      if (!def) { warn.push(`micro-código «${s.script || s.name}» no existe`); return null; }
      return { scriptId: def.id, params: s.params && typeof s.params === 'object' ? s.params : {} };
    }).filter(Boolean);
  }

  // ---------- herramientas ----------
  tools = {
    new_project: ({ name }) => {
      const p = migrateProject(createEmptyProject());
      p.name = String(name || 'Nuevo juego').slice(0, 60);
      p.app.title = p.name;
      for (const k of Object.keys(this.project)) delete this.project[k];
      Object.assign(this.project, p);
      return `Proyecto vacío «${p.name}» creado.`;
    },

    build_map: ({ plan }) => {
      if (!plan || typeof plan !== 'object') throw new Error('Falta "plan"');
      const r = applyMapPlan(this.project, plan);
      return r;
    },

    set_environment: (a) => {
      const w = this.project.world;
      if (a.sky) w.sky = col(a.sky, w.sky);
      if (a.mist !== undefined) w.mist = num(a.mist, 0, 0, 1);
      if (a.sun !== undefined) w.sun = num(a.sun, 2.4, 0, 6);
      if (a.ambient !== undefined) w.ambient = num(a.ambient, 1, 0, 3);
      if (a.grass !== undefined) w.grassOn = !!a.grass;
      if (a.weather !== undefined) {
        const preset = typeof a.weather === 'string' ? WEATHER_PRESETS[a.weather.toLowerCase()] : null;
        const raw = preset || (typeof a.weather === 'object' ? a.weather : {});
        w.weather = migrateWeather({ ...defaultWeather(), ...raw });
        // Los ajustes de copos que vengan del agente van al tipo elegido, como
        // en el editor; el clima solo conserva intensidad y selección.
        const patch = snowTypePatchFrom(raw);
        if (Object.keys(patch).length) {
          const list = w.snowTypes || (w.snowTypes = []);
          const key = String(w.weather.snowType || 'copo').toLowerCase();
          const type = list.find((t) => String(t.id).toLowerCase() === key || String(t.name || '').toLowerCase() === key) || list[0];
          if (type) Object.assign(type, patch);
        }
      }
      return 'Ambiente actualizado.';
    },

    paint_terrain: ({ areas }) => {
      const w = this.project.world, S = w.size, ts = w.tileSize, o = -S * ts / 2;
      let n = 0;
      for (const ar of (areas || []).slice(0, 40)) {
        const x = num(ar.x), z = num(ar.z), r = num(ar.radius, 4, 1, 60);
        for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) {
          const cx = o + (ix + 0.5) * ts, cz = o + (iz + 0.5) * ts;
          if ((cx - x) ** 2 + (cz - z) ** 2 > r * r) continue;
          const t = w.tiles[iz * S + ix];
          if (ar.material && TILE_TYPES[ar.material]) t.t = ar.material;
          if (ar.height !== undefined) t.h = Math.round(num(ar.height, 0, -1, 20) / 0.5);
          n++;
        }
      }
      return `${n} casillas cambiadas.`;
    },

    add_water: ({ areas }) => {
      const w = this.project.world;
      normalizeWater(w);
      let n = 0;
      for (const ar of (areas || []).slice(0, 40)) {
        const r = num(ar.radius, 4, 1, 60), x = num(ar.x), z = num(ar.z), cells = [];
        for (let iz = 0; iz < w.size; iz++) for (let ix = 0; ix < w.size; ix++) {
          const cx = -w.size * w.tileSize / 2 + (ix + 0.5) * w.tileSize, cz = -w.size * w.tileSize / 2 + (iz + 0.5) * w.tileSize;
          if ((cx - x) ** 2 + (cz - z) ** 2 <= r * r) cells.push([ix, iz]);
        }
        const g = heightAtWorld(w, x, z);
        const lvl = Math.round((ar.level !== undefined ? num(ar.level) : (Number.isFinite(g) ? g : 0)) / 0.5);
        n += paintWater(w, cells, lvl, Math.max(1, Math.round(num(ar.depth, 1, 0.5, 10) / 0.5)), { autoWalls: true, kind: ar.kind === 'lava' ? 'lava' : 'water' });
      }
      return `${n} casillas de agua.`;
    },

    flatten: ({ x0, z0, x1, z1 }) => { flattenArea(this.project.world, num(Math.min(x0, x1)), num(Math.min(z0, z1)), num(Math.max(x0, x1)), num(Math.max(z0, z1)), { feather: 2 }); return 'Zona explanada.'; },

    create_character: (a) => { const c = characterFromJSON(this.project, a); return `Personaje «${c.name}» listo.`; },

    create_item: (a) => {
      const it = itemFromJSON(this.project, a);
      if (a.script) {
        const s = this.findScript(a.script);
        if (!s) throw new Error(`El objeto se creó, pero el micro-código «${a.script}» no existe (créalo y vuelve a crear el objeto)`);
        it.scriptId = s.id;
        it.scriptParams = a.scriptParams && typeof a.scriptParams === 'object' ? a.scriptParams : {};
      }
      return `Objeto «${it.name}» (${it.category}/${it.subtype}) listo.`;
    },

    create_script: ({ name, code, description }) => {
      if (!name || !code) throw new Error('Faltan "name" o "code"');
      const chk = checkScript(code);
      if (!chk.ok) throw new Error('Error de sintaxis en el código: ' + chk.error);
      const ex = this.project.scripts.find((s) => low(s.name) === low(name));
      if (ex) { ex.code = code; if (description) ex.description = description; return `Micro-código «${name}» actualizado. Eventos: ${chk.hooks.join(', ') || 'ninguno'}.`; }
      this.project.scripts.push({ id: uid('scr'), name: String(name).slice(0, 50), description: String(description || '').slice(0, 300), code });
      return `Micro-código «${name}» creado. Eventos: ${chk.hooks.join(', ') || 'ninguno (¡revisa los nombres de las funciones!)'}. Parámetros: ${JSON.stringify(chk.params)}.`;
    },

    read_script: ({ name }) => { const s = this.findScript(name); if (!s) throw new Error('No existe'); return s.code; },

    add_entities: ({ entities }) => {
      const P = this.project, warn = [], half = this.half();
      let added = 0;
      for (const d of (Array.isArray(entities) ? entities : []).slice(0, 60)) {
        const x = num(d.x, 0, -half, half), z = num(d.z, 0, -half, half), rot = num(d.rot, 0);
        const g = this.groundY(x, z);
        const sc = Array.isArray(d.scale) ? [0, 1, 2].map((i) => num(d.scale[i], 1, 0.05, 200)) : d.scale !== undefined ? [num(d.scale, 1, 0.05, 200), num(d.scale, 1, 0.05, 200), num(d.scale, 1, 0.05, 200)] : null;
        const scripts = this.scriptRefs(d.scripts, warn);
        const base = { name: String(d.name || ENTITY_TYPES[d.type]?.name || 'Objeto').slice(0, 50), rotation: [0, rot, 0], scripts };
        if (sc) base.scale = sc;
        if (d.color) base.color = col(d.color, '#c8c8c8');
        if (d.collidable !== undefined) base.collidable = !!d.collidable;
        if (d.visible !== undefined) base.visible = !!d.visible;
        if (d.health) base.props = { health: num(d.health, 0, 0, 100000) };
        const yAt = (lift = 0) => (d.y !== undefined ? num(d.y, g) : g + lift);
        if (d.type === 'prefab') {
          if (!PREFABS[d.prefab]) { warn.push(`prefab «${d.prefab}» no existe`); continue; }
          const C = MODULE.cell, px = Math.round(x / C) * C, pz = Math.round(z / C) * C, ext = d.prefab === 'wall' ? 9 : 5;
          const lvl = d.y !== undefined ? num(d.y) / 0.5 : flattenArea(P.world, px - ext, pz - ext, px + ext, pz + ext, { feather: 2 });
          const y = d.y !== undefined ? num(d.y) : Math.max(0, lvl) * 0.5;
          const opts = { rot: [0, 90, 180, 270].includes(rot) ? rot : 0, wall: BUILD_MATERIALS[d.wall] ? d.wall : 'plaster', material: BUILD_MATERIALS[d.wall] ? d.wall : 'stone', roof: d.roof || 'tile', breakable: d.breakable !== false, name: base.name + ' · ' };
          for (const spec of PREFABS[d.prefab].make(px, y, pz, opts)) P.entities.push(createEntity('build', spec));
          added++;
          continue;
        }
        if (d.type === 'piece') {
          if (!BUILD_PIECES[d.piece]) { warn.push(`pieza «${d.piece}» no existe`); continue; }
          P.entities.push(createEntity('build', { ...base, name: d.name ? base.name : undefined, piece: d.piece, material: BUILD_MATERIALS[d.material] ? d.material : 'wood', breakable: d.breakable !== false, position: [Math.round(x), yAt(), Math.round(z)], rotation: [0, Math.round(rot / 90) * 90, 0] }));
          added++;
          continue;
        }
        if (d.type === 'spawn') {
          const sp = P.entities.find((e) => e.type === 'spawn');
          if (sp) { sp.position = [x, yAt(), z]; sp.rotation = [0, rot, 0]; } else P.entities.push(createEntity('spawn', { name: 'Inicio', position: [x, yAt(), z], rotation: [0, rot, 0] }));
          added++;
          continue;
        }
        const o = { ...base };
        switch (d.type) {
          case 'primitive': {
            o.shape = SHAPES[d.shape] ? d.shape : 'box';
            const s = o.scale || [1, 1, 1];
            o.position = [x, yAt(s[1] / 2), z];
            break;
          }
          case 'prop':
            if (!PROPS[d.prop]) { warn.push(`decorado «${d.prop}» no existe`); continue; }
            o.prop = d.prop; o.position = [x, yAt(), z]; break;
          case 'npc': {
            const c = this.findChar(d.character) || P.characters.find((c) => c.id !== P.player.characterId) || P.characters[0];
            if (d.character && !this.findChar(d.character)) warn.push(`personaje «${d.character}» no existe; uso «${c.name}»`);
            o.characterId = c.id; o.position = [x, yAt(), z]; break;
          }
          case 'pickup': {
            const it = this.findItem(d.item);
            if (!it) { warn.push(`objeto «${d.item}» no existe`); continue; }
            o.itemId = it.id; o.props = { ...(o.props || {}), qty: num(d.qty, 1, 1, 999) }; o.position = [x, yAt(), z]; break;
          }
          case 'trigger': {
            const s = o.scale || [3, 2, 3];
            o.scale = s; o.color = o.color || '#33d17a'; o.position = [x, yAt(s[1] / 2), z]; break;
          }
          case 'vehicle':
            o.vehicle = { kind: VEHICLE_KINDS[d.vehicle] ? d.vehicle : 'car' }; if (d.color) o.vehicle.color = col(d.color, undefined);
            o.position = [x, d.vehicle === 'boat' ? heightAtWorld(P.world, x, z, { liquidSurface: true }) - 0.25 : yAt(), z]; break;
          case 'light': o.position = [x, yAt(2), z]; o.color = o.color || '#ffd9a0'; o.light = { intensity: num(d.intensity, 30, 0, 500), distance: num(d.distance, 14, 1, 100) }; break;
          default: warn.push(`tipo «${d.type}» desconocido`); continue;
        }
        P.entities.push(createEntity(d.type, o));
        added++;
      }
      return `${added} añadidos.` + (warn.length ? ' Avisos: ' + [...new Set(warn)].join('; ') : '');
    },

    remove_entities: ({ names, match, type }) => {
      const P = this.project, set = new Set((names || []).map(low)), m = low(match);
      const before = P.entities.length;
      P.entities = P.entities.filter((e) => {
        if (e.type === 'spawn') return true;
        const hit = set.has(low(e.name)) || (m && low(e.name).includes(m));
        if (type && e.type !== type) return true;
        return !(hit || (type && !names && !match));
      });
      return `${before - P.entities.length} eliminados.`;
    },

    update_entity: (a) => {
      const e = this.project.entities.find((x) => low(x.name) === low(a.name));
      if (!e) throw new Error(`No hay ninguna entidad llamada «${a.name}»`);
      const warn = [];
      if (a.x !== undefined || a.z !== undefined) { e.position[0] = num(a.x, e.position[0]); e.position[2] = num(a.z, e.position[2]); if (a.y === undefined) e.position[1] = this.groundY(e.position[0], e.position[2]) + (e.type === 'primitive' || e.type === 'trigger' ? e.scale[1] / 2 : 0); }
      if (a.y !== undefined) e.position[1] = num(a.y, e.position[1]);
      if (a.rot !== undefined) e.rotation[1] = num(a.rot);
      if (a.scale !== undefined) e.scale = Array.isArray(a.scale) ? a.scale.map((v) => num(v, 1, 0.05, 200)) : [num(a.scale, 1), num(a.scale, 1), num(a.scale, 1)];
      if (a.color) e.color = col(a.color, e.color);
      if (a.visible !== undefined) e.visible = !!a.visible;
      if (a.collidable !== undefined) e.collidable = !!a.collidable;
      if (a.health !== undefined) e.props.health = num(a.health, 0, 0);
      if (a.scripts) e.scripts = this.scriptRefs(a.scripts, warn);
      if (a.newName) e.name = String(a.newName).slice(0, 50);
      return `«${e.name}» actualizado.` + (warn.length ? ' Avisos: ' + warn.join('; ') : '');
    },

    set_player: (a) => {
      const pl = this.project.player, warn = [];
      if (a.character) { const c = this.findChar(a.character); if (c) pl.characterId = c.id; else warn.push(`personaje «${a.character}» no existe`); }
      if (a.maxHealth !== undefined) pl.maxHealth = num(a.maxHealth, 100, 1, 100000);
      if (a.speed !== undefined) pl.speed = num(a.speed, 5, 0.5, 40);
      if (a.jump !== undefined) pl.jump = num(a.jump, 8, 0, 40);
      if (a.camera) pl.camera = ['third', 'first', 'top'].includes(a.camera) ? a.camera : 'third';
      if (Array.isArray(a.startItems)) {
        pl.startItems = a.startItems.map((s) => { const it = this.findItem(s.item || s.name); if (!it) warn.push(`objeto «${s.item}» no existe`); return it ? { itemId: it.id, qty: num(s.qty, 1, 1, 999) } : null; }).filter(Boolean);
      }
      if (a.building !== undefined) pl.building.enabled = !!a.building;
      if (a.buildCost !== undefined) pl.building.cost = num(a.buildCost, 10, 0, 999);
      if (a.startMaterials) pl.building.startMaterials = { ...pl.building.startMaterials, ...a.startMaterials };
      return 'Jugador configurado.' + (warn.length ? ' Avisos: ' + warn.join('; ') : '');
    },

    set_ui: (a) => {
      const ui = this.project.ui;
      if (a.hud) for (const k of Object.keys(HUD_PARTS)) if (a.hud[k] !== undefined) ui.hud[k] = !!a.hud[k];
      if (a.replace) ui.screens = [];
      const done = [];
      for (const sd of (a.screens || []).slice(0, 12)) {
        const role = UI_ROLES[sd.role] ? sd.role : 'custom';
        const scr = newScreen(role, {
          name: String(sd.name || UI_ROLES[role].split(' (')[0]).slice(0, 40), bg: col(sd.bg, '#000000'), bgOpacity: num(sd.bgOpacity, role === 'hud' ? 0 : 0.6, 0, 1),
          pauseGame: sd.pauseGame !== undefined ? !!sd.pauseGame : role !== 'hud', music: sd.music ? this.findSound(sd.music)?.id || '' : '',
        });
        scr.elements = (sd.elements || []).slice(0, 40).map((e) => {
          const type = UI_TYPES[e.type] ? e.type : 'text';
          const o = { name: String(e.name || e.text || UI_TYPES[type]).slice(0, 40) };
          for (const k of ['x', 'y', 'w', 'h']) if (e[k] !== undefined) o[k] = num(e[k], 50, 0, 100);
          for (const k of ['fontSize', 'radius', 'opacity', 'max']) if (e[k] !== undefined) o[k] = num(e[k], 1, 0, 10000);
          for (const k of ['color', 'bg', 'fill']) if (e[k] !== undefined) o[k] = e[k] === '' ? '' : col(e[k], undefined);
          for (const k of ['text', 'target', 'bindKey']) if (e[k] !== undefined) o[k] = String(e[k]).slice(0, 300);
          if (e.bold !== undefined) o.bold = !!e.bold;
          if (e.visible !== undefined) o.visible = !!e.visible;
          if (['left', 'center', 'right'].includes(e.align)) o.align = e.align;
          if (UI_ACTIONS[e.action]) o.action = e.action;
          if (e.bind in UI_BINDS) o.bind = e.bind;
          if (o.action === 'sound' || o.action === 'music') o.target = this.findSound(o.target)?.id || o.target;
          Object.keys(o).forEach((k) => o[k] === undefined && delete o[k]);
          return newElement(type, o);
        });
        const i = ui.screens.findIndex((x) => low(x.name) === low(scr.name) || (['main', 'pause', 'win', 'lose'].includes(role) && x.role === role));
        if (i >= 0) { scr.id = ui.screens[i].id; ui.screens[i] = scr; } else ui.screens.push(scr);
        done.push(scr.name);
      }
      return `Interfaz actualizada${done.length ? ': ' + done.join(', ') : ''}.`;
    },

    set_audio: (a) => {
      const au = this.project.audio, warn = [];
      const snd = (n) => { if (!n) return ''; const s = this.findSound(n); if (!s) warn.push(`sonido «${n}» no existe`); return s?.id || ''; };
      if (a.music !== undefined) au.music = snd(a.music);
      if (a.menuMusic !== undefined) au.menuMusic = snd(a.menuMusic);
      if (a.musicVolume !== undefined) au.musicVolume = num(a.musicVolume, 0.5, 0, 1);
      if (a.sfxVolume !== undefined) au.sfxVolume = num(a.sfxVolume, 0.8, 0, 1);
      if (a.events) for (const [k, v] of Object.entries(a.events)) if (k in SOUND_EVENTS) au.events[k] = snd(v);
      return 'Audio configurado.' + (warn.length ? ' Avisos: ' + warn.join('; ') : '');
    },

    set_app: (a) => {
      const ap = this.project.app;
      if (a.title) { ap.title = String(a.title).slice(0, 60); this.project.name = ap.title; }
      if (a.iconText !== undefined) ap.iconText = String(a.iconText).slice(0, 4);
      if (a.iconBg) ap.iconBg = col(a.iconBg, ap.iconBg);
      if (a.splash) {
        if (a.splash.bg) ap.splash.bg = col(a.splash.bg, ap.splash.bg);
        if (a.splash.text !== undefined) ap.splash.text = String(a.splash.text).slice(0, 80);
        if (a.splash.textColor) ap.splash.textColor = col(a.splash.textColor, ap.splash.textColor);
      }
      return 'Aplicación configurada.';
    },

    list: ({ what = 'entities', filter = '' }) => {
      const P = this.project, f = low(filter);
      const pick = (arr, fmt) => arr.filter((x) => !f || low(fmt(x)).includes(f)).slice(0, 120).map(fmt).join('\n') || '(nada)';
      if (what === 'scripts') return pick(P.scripts, (s) => `${s.name}${s.id.startsWith('preset_') ? ' (plantilla)' : ''}`);
      if (what === 'items') return pick(P.items, (i) => `${i.name} [${i.category}/${i.subtype}]${i.scriptId ? ' script:' + (this.findScript(i.scriptId)?.name || '?') : ''}`);
      if (what === 'characters') return pick(P.characters, (c) => c.name);
      if (what === 'screens') return pick(P.ui.screens, (s) => `${s.name} [${s.role}] ${s.elements.length} elementos: ${s.elements.map((e) => e.name).join(', ')}`);
      return pick(P.entities, (e) => `${e.name} [${e.type}] (${e.position.map((v) => Math.round(v)).join(', ')})${e.scripts?.length ? ' scripts: ' + e.scripts.map((s) => this.findScript(s.scriptId)?.name || '?').join(', ') : ''}`);
    },

    validate: () => this.validate().join('\n') || 'Sin problemas.',

    playtest: async ({ seconds = 6 }) => this.playtest(num(seconds, 6, 2, 20)),
  };

  validate() {
    const P = this.project, out = [];
    if (!P.entities.some((e) => e.type === 'spawn')) out.push('✗ Falta el punto de inicio (spawn).');
    if (!this.findChar(P.player.characterId)) out.push('✗ El jugador no tiene un personaje válido.');
    for (const s of P.player.startItems || []) if (!this.findItem(s.itemId)) out.push('✗ Un objeto inicial del jugador no existe.');
    for (const s of P.scripts) { const c = checkScript(s.code); if (!c.ok) out.push(`✗ Micro-código «${s.name}»: ${c.error}`); }
    for (const e of P.entities) {
      for (const s of e.scripts || []) if (!P.scripts.some((x) => x.id === s.scriptId)) out.push(`✗ «${e.name}» usa un micro-código que no existe.`);
      if (e.type === 'npc' && !this.findChar(e.characterId)) out.push(`✗ NPC «${e.name}» sin personaje válido.`);
      if (e.type === 'pickup' && !this.findItem(e.itemId)) out.push(`✗ Recogible «${e.name}» sin objeto válido.`);
    }
    for (const i of P.items) if (i.scriptId && !P.scripts.some((x) => x.id === i.scriptId)) out.push(`✗ El objeto «${i.name}» usa un micro-código que no existe.`);
    const hasWin = P.entities.some((e) => e.scripts?.some((s) => s.scriptId === 'preset_meta')) || P.scripts.some((s) => /api\.win\s*\(/.test(s.code) && P.entities.some((e) => e.scripts?.some((x) => x.scriptId === s.id)));
    if (!hasWin) out.push('⚠ No veo ninguna forma de ganar (api.win o la plantilla Meta) en un micro-código usado.');
    if (!P.ui.screens.some((s) => s.role === 'main')) out.push('⚠ No hay menú principal.');
    return out;
  }

  // Ejecuta el juego unos segundos fuera de la vista y recoge errores
  async playtest(seconds) {
    const { PlayMode } = await import('./PlayMode.js');
    const logs = [];
    const logger = { log: () => {}, warn: (m) => logs.push('⚠ ' + m), error: (m) => logs.push('✗ ' + m) };
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-4000px;top:0;width:480px;height:270px;overflow:hidden;pointer-events:none;';
    document.body.append(host);
    const proj = JSON.parse(JSON.stringify(this.project));
    let pm = null;
    const origErr = console.error;
    try {
      pm = new PlayMode(host, proj, { logger, skipMenu: true, skipSplash: true, muted: true, touch: false });
      pm.start();
      const t0 = performance.now();
      while (!pm.started && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 200));
      if (!pm.started) logs.push('⚠ El juego tardó demasiado en cargar.');
      pm.renderer?.setAnimationLoop(null);   // la prueba avanza a paso fijo, sin dibujar
      pm._noLockMode?.();
      // simulación a paso fijo: muévete y salta un poco para provocar eventos
      const keys = ['KeyW', 'KeyD', 'KeyW', 'KeyA', 'Space'];
      const steps = Math.round(seconds * 30);
      for (let i = 0; i < steps; i++) {
        pm.keys.clear();
        pm.keys.add(keys[Math.floor(i / 30) % keys.length]);
        try {
          pm.time += 1 / 30;
          pm._refreshColliders();
          pm._updateEquipped?.(1 / 30);
          if (pm.vehicles?.driving) pm.vehicles.update(1 / 30); else pm._updatePlayer(1 / 30);
          pm._updateEntities(1 / 30);
          pm._updateProjectiles(1 / 30);
          for (const t of pm.timers) t.t -= 1 / 30;
          const due = pm.timers.filter((t) => t.t <= 0); pm.timers = pm.timers.filter((t) => t.t > 0); due.forEach((t) => t.fn());
        } catch (e) { logs.push('✗ Error del motor durante la prueba: ' + e.message); break; }
        if (pm.ended) break;
        if (i % 30 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      const alive = pm.handles.filter((h) => !h.destroyed);
      const state = [
        `Prueba de ${seconds} s: vida del jugador ${Math.round(pm.p.health)}/${pm.p.maxHealth}, posición (${pm.p.pos.toArray().map((v) => Math.round(v)).join(', ')}).`,
        `Contadores: ${JSON.stringify(pm.counters || {})}. Variables: ${short(pm.api?.vars || {}, 200)}.`,
        `Entidades activas: ${alive.length} (${Object.entries(alive.reduce((a, h) => { a[h.type] = (a[h.type] || 0) + 1; return a; }, {})).map(([k, v]) => `${k}: ${v}`).join(', ')}).`,
        `Pantallas abiertas: ${[...(pm.ui?.open?.values() || [])].map((o) => o.screen.name).join(', ') || 'ninguna'}.`,
        pm.ended ? '⚠ La partida terminó durante la prueba (¿victoria o derrota demasiado pronto?).' : '',
      ].filter(Boolean);
      const uniq = [...new Set(logs)];
      return (uniq.length ? `Problemas (${uniq.length}):\n` + uniq.slice(0, 15).join('\n') : 'Sin errores en los micro-códigos.') + '\n' + state.join('\n');
    } finally {
      console.error = origErr;
      try { pm?.dispose(); } catch { /* nada */ }
      host.remove();
    }
  }

  // ---------- resumen del proyecto para la IA ----------
  summary() {
    const P = this.project, w = P.world;
    const byType = P.entities.reduce((a, e) => { a[e.type] = (a[e.type] || 0) + 1; return a; }, {});
    const important = P.entities.filter((e) => !['prop', 'build'].includes(e.type)).slice(0, 70)
      .map((e) => `${e.name} [${e.type}] (${Math.round(e.position[0])},${Math.round(e.position[2])})${e.scripts?.length ? ' ⚡' + e.scripts.map((s) => this.findScript(s.scriptId)?.name || '?').join('+') : ''}`);
    const custom = P.scripts.filter((s) => !s.id.startsWith('preset_')).map((s) => s.name);
    return [
      `Proyecto: «${P.name}». Mapa «${w.name}» ${w.size}×${w.size} casillas (x,z de ${-w.size} a ${w.size} m).`,
      `Entidades: ${P.entities.length} (${Object.entries(byType).map(([k, v]) => `${k}: ${v}`).join(', ')}).`,
      `Principales: ${important.join(' · ') || '—'}${P.entities.length > important.length ? ' …' : ''}`,
      `Personajes: ${P.characters.map((c) => c.name).join(', ')}. Jugador: ${this.findChar(P.player.characterId)?.name || '?'}, vida ${P.player.maxHealth}, velocidad ${P.player.speed}, cámara ${P.player.camera || 'third'}, construcción ${P.player.building?.enabled ? 'sí' : 'no'}, objetos: ${(P.player.startItems || []).map((s) => this.findItem(s.itemId)?.name).join(', ') || '—'}.`,
      `Objetos: ${P.items.map((i) => i.name).join(', ')}.`,
      `Micro-códigos propios: ${custom.join(', ') || '—'} (además de las plantillas).`,
      `Pantallas: ${P.ui.screens.map((s) => `${s.name} [${s.role}]`).join(', ') || '—'}. Música: ${this.findSound(P.audio.music)?.name || '—'}. Título: ${P.app.title}.`,
    ].join('\n');
  }

  // ---------- bucle principal ----------
  async run(request, { fresh = false } = {}) {
    if (this.running) return;
    this.running = true;
    this.stopped = false;
    if (fresh || !this.history.length) { this.history = []; this.plan = []; }
    this.request = this.history.length ? this.request + '\n\nNUEVA PETICIÓN DEL USUARIO: ' + request : request;
    const sys = systemPrompt();
    let lastValidation = '';
    let doneCount = 0;
    try {
      for (let step = 1; step <= this.maxSteps; step++) {
        if (this.stopped) { this.emit('stopped', {}); break; }
        const user = this.buildUser(step, lastValidation);
        this.emit('thinking', { step, max: this.maxSteps });
        let reply;
        try {
          reply = await aiChat(sys, user, { maxTokens: 12000, onProgress: (chars) => this.emit('writing', { step, chars }) });
        } catch (e) {
          this.emit('error', { message: e.message });
          break;
        }
        if (this.stopped) { this.emit('stopped', {}); break; }
        let j;
        try { j = extractJSON(reply); } catch {
          this.history.push({ step, thought: '(respuesta no válida)', actions: [{ tool: '—', ok: false, result: 'Tu respuesta no era un JSON válido. Responde SOLO con el objeto JSON.' }] });
          this.emit('step', { step, thought: 'La respuesta no era JSON válido; lo vuelvo a intentar.', actions: [] });
          continue;
        }
        if (Array.isArray(j.plan) && j.plan.length) { this.plan = j.plan.slice(0, 20).map((p) => (typeof p === 'string' ? { text: p, done: false } : { text: String(p.text || ''), done: !!p.done })); this.emit('plan', { plan: this.plan }); }
        const actions = Array.isArray(j.actions) ? j.actions.slice(0, 8) : [];
        const entry = { step, thought: String(j.thought || ''), actions: [] };
        this.emit('step', { step, thought: entry.thought, actions: [] });
        for (const a of actions) {
          if (this.stopped) break;
          const fn = this.tools[a?.tool];
          let ok = true, result;
          this.emit('action', { step, tool: a?.tool, args: a?.args, running: true });
          try {
            if (!fn) throw new Error(`La herramienta «${a?.tool}» no existe`);
            result = await fn(a.args || {});
          } catch (e) { ok = false; result = e.message || String(e); }
          entry.actions.push({ tool: a?.tool, ok, result: String(result) });
          this.emit('action', { step, tool: a?.tool, args: a?.args, ok, result: String(result) });
          if (a?.tool !== 'list' && a?.tool !== 'read_script' && a?.tool !== 'validate' && a?.tool !== 'playtest') {
            this.app.commit('Agente IA: ' + a.tool);
            this.app.updateTitle?.();
            // si estás mirando otra pestaña, se actualiza para ver el cambio
            if (this.app.currentName !== 'agent' && !this.app.playing && this.app.current) { if ('lastRev' in this.app.current) this.app.current.lastRev = -1; this.app.reloadCurrent(); }
          }
        }
        this.history.push(entry);
        if (j.done) {
          const v = this.validate().filter((x) => x.startsWith('✗'));
          if (v.length && doneCount < 2) {
            doneCount++;
            lastValidation = 'ANTES DE TERMINAR corrige estos problemas:\n' + v.join('\n');
            this.emit('step', { step, thought: 'La comprobación final encontró problemas; el agente los corrige.', actions: [] });
            continue;
          }
          this.emit('done', { message: String(j.message || '¡Juego terminado!') });
          this.history.push({ step: step + 0.5, thought: 'Terminado: ' + String(j.message || ''), actions: [] });
          return;
        }
        lastValidation = '';
      }
      if (!this.stopped) this.emit('limit', { max: this.maxSteps });
    } finally {
      this.running = false;
      this.app.commit('Agente IA');
    }
  }

  buildUser(step, extra) {
    const hist = this.history.slice(-14).map((h) => `## Paso ${h.step}: ${short(h.thought, 300)}\n` + h.actions.map((a) => `- ${a.tool}: ${a.ok ? '✓' : '✗'} ${short(a.result, a.tool === 'read_script' || a.tool === 'playtest' || a.tool === 'list' ? 2500 : 500)}`).join('\n')).join('\n');
    const older = this.history.length > 14 ? `(${this.history.length - 14} pasos anteriores resumidos: ${this.history.slice(0, -14).map((h) => h.actions.map((a) => a.tool + (a.ok ? '' : '✗')).join(',')).join(' | ')})\n` : '';
    const plan = this.plan.length ? 'TU PLAN:\n' + this.plan.map((p, i) => `${i + 1}. [${p.done ? 'x' : ' '}] ${p.text}`).join('\n') : '';
    return [
      `PETICIÓN DEL USUARIO:\n${this.request}`,
      plan,
      `ESTADO ACTUAL DEL PROYECTO:\n${this.summary()}`,
      this.history.length ? `LO QUE HAS HECHO:\n${older}${hist}` : 'Aún no has hecho nada. Empieza con tu plan y las primeras acciones.',
      extra,
      `Paso ${step} de ${this.maxSteps} como máximo${step >= this.maxSteps - 2 ? ' (¡casi sin pasos: termina lo esencial, prueba y marca done!)' : ''}. Responde SOLO con el JSON.`,
    ].filter(Boolean).join('\n\n');
  }

  // parar también corta la respuesta que esté escribiendo la IA (no hay que esperar a que termine)
  stop() { this.stopped = true; cancelAI(); }
}
