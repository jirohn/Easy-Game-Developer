// Agente IA que crea juegos completos usando las herramientas del motor.
// Trabaja por pasos: piensa → usa herramientas → mira los resultados → corrige → … hasta terminar.
// Funciona con cualquier proveedor (Claude, OpenAI, Gemini, local) porque las acciones van en JSON.
import { aiChat, extractJSON, cancelAI } from './AIService.js';
import { MAP_SYSTEM, ITEM_SYSTEM, CHAR_SYSTEM, SCRIPT_SYSTEM, applyMapPlan, itemFromJSON, characterFromJSON, cleanParts } from './AIGenerators.js';
import { createEntity, createEmptyProject, migrateProject, syncBuildHealth, ENTITY_TYPES } from './ProjectData.js';
import { heightAtWorld, flattenArea, TILE_TYPES, worldToTile } from './TerrainSystem.js';
import { paintWater, normalizeWater } from './WaterSystem.js';
import { PROPS } from './PropLibrary.js';
import { PREFABS, BUILD_MATERIALS, BUILD_PIECES, MODULE } from './BuildSystem.js';
import { SHAPES } from './EntityFactory.js';
import { VEHICLE_KINDS } from './VehicleSystem.js';
import { checkScript, getScriptDefaults } from './ScriptSystem.js';
import { migrateStory } from './StorySystem.js';
import { PRESET_SCRIPTS } from './presets.js';
import { BUILTIN_SOUNDS, SOUND_EVENTS } from './AudioSystem.js';
import { WEATHER_PRESETS, defaultWeather, migrateWeather, snowTypePatchFrom } from './WeatherSystem.js';
import { UI_ROLES, UI_TYPES, UI_ACTIONS, UI_BINDS, HUD_PARTS, newElement, newScreen } from './UISystem.js';
import { normalizePrefab, normalizePart, PREFAB_SHAPES, TEXTURE_PRESETS, findPrefab, prefabSize, prefabInstances } from './PrefabSystem.js';
import { uid, clamp, clone } from './utils.js';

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
5. set_player (personaje, vida, velocidad, cámara, objetos iniciales, construcción), set_ui (menú, HUD, pantallas), set_audio, set_story (capítulos, misiones, cinemáticas y gatillos), set_app.
6. playtest para probarlo: lee los errores y corrígelos. Repite hasta que no haya errores.
7. done = true con un mensaje que explique cómo se juega.
Un juego completo SIEMPRE tiene: punto de inicio, objetivo claro, forma de ganar (api.win o la plantilla "Meta (victoria)") y de perder (vida del jugador u otra condición con api.lose), HUD con la información importante, menú principal con el nombre del juego, música y textos en español.
Usa las plantillas siempre que sirvan; escribe micro-códigos propios para lo demás (oleadas, vueltas, tiendas, misiones, puntos de control…). Un micro-código de "gestor del juego" puesto en una entidad invisible (type "trigger" lejos del jugador, o primitive visible:false) es ideal para reglas globales (oleadas, cronómetro, puntuación).

# Coordenadas
Metros. El mapa mide 2*size metros de lado (size = número de casillas; cada casilla mide 2 m) y el centro es (0,0); x y z van de -size a +size. y = altura; en add_entities, si no pones "y", se coloca sobre el suelo. +Z es el norte. rot = giro en grados alrededor de Y.

# Conocimiento del proyecto abierto
En CADA turno recibes un resumen COMPLETO del proyecto que está abierto: TODAS las entidades (nombre, tipo, posición, rotación, escala, propiedades y micro-códigos con sus parámetros), los objetos con estadísticas/descripción/piezas/micro-código, los personajes con sus parámetros, el jugador, las pantallas y todos sus elementos de interfaz, la historia (capítulos, misiones, cinemáticas y gatillos), el audio, los modelos 3D, las animaciones y el mundo (terreno, clima y caminos).
Ese resumen es la verdad del proyecto: NO inventes nombres, IDs ni datos. Antes de crear algo comprueba si ya existe y reutilízalo; para modificar algo usa su NOMBRE EXACTO. Si necesitas el detalle completo de un elemento (o el código de un micro-código) usa inspect. Si el resumen agrupa muchas piezas o decorados, usa list para verlos todos. Cuando el usuario pida cambiar «el juego abierto», trabaja sobre lo que ya existe: no uses new_project ni borres cosas sin motivo.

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
  Si ya existe un personaje con ese nombre, se reemplaza (conserva sus animaciones): úsalo para modificarlo.
- create_item { esquema: ${ITEM_SYSTEM.slice(ITEM_SYSTEM.indexOf('{'))}
  , "script": "nombre de un micro-código para onUse/onEquip/onUpdate (opcional)", "scriptParams": { } }
  Si ya existe un objeto con ese nombre, se reemplaza. Objetos que ya existen: Espada, Varita de fuego, Pico, Antorcha, Poción de vida, Llave dorada (y los que crees).
- create_script { "name": "Nombre", "description": "…", "code": "código JavaScript" } → crea o reemplaza un micro-código (se comprueba al crearlo; si hay error, te lo digo).
  API de los micro-códigos:
${SCRIPT_SYSTEM.slice(SCRIPT_SYSTEM.indexOf('Reglas:'))}
- read_script { "name": … } → devuelve el código (útil para copiar y adaptar una plantilla).
- add_entities { "entities": [ {
    "type": "primitive|prop|prefab|piece|npc|pickup|trigger|vehicle|light|spawn|model|particles|composite",
    "name": "Nombre único y descriptivo", "x": 0, "z": 0, "y": opcional, "rot": 0, "scale": [1,1,1] o número,
    "shape": "${Object.keys(SHAPES).join('|')}" (primitive), "color": "#rrggbb",
    "prop": "${Object.keys(PROPS).join('|')}" (prop),
    "prefab": "${Object.keys(PREFABS).join('|')}", "wall": "${Object.keys(BUILD_MATERIALS).join('|')}", "roof": "tile|wood|metal|stone" (prefab: edificio completo de 8×8 m),
    "piece": "${Object.keys(BUILD_PIECES).join('|')}", "material": material, "breakable": true (piece: pieza modular de ${MODULE.cell} m),
    "character": "nombre del personaje" (npc), "item": "nombre del objeto", "qty": 1 (pickup),
    "vehicle": "${Object.keys(VEHICLE_KINDS).join('|')}" (vehicle; la lancha solo en agua),
    "model": "nombre del modelo 3D (model) o del modelo de piezas (composite)",
    "collidable": true|false, "visible": true|false, "health": 0 (vida > 0 = se puede romper con armas),
    "scripts": [ { "script": "nombre del micro-código", "params": { … } } ]
  } ] }  (máx. 60 por llamada). "spawn" mueve el punto de inicio del jugador (solo hay uno).
- remove_entities { "names": ["nombre exacto"], "match": "texto que contenga el nombre", "type": "tipo" }
- update_entity { "name": "nombre exacto", "x":…, "z":…, "y":…, "rot":…, "rotX":…, "rotZ":…, "scale":…, "color":…, "shape":…, "prop":…, "character":…, "item":…, "qty":…, "vehicle":…, "model": "nombre del modelo 3D", "modelFit": "size|height|length|none", "light": { "intensity":…, "distance":… }, "active":…, "visible":…, "collidable":…, "health":…, "props": {…}, "scripts": [ … ] (reemplaza), "addScripts": [ … ] (añade), "removeScripts": ["nombre"], "newName": "…", "all": true (todas las que tengan ese nombre), "match": "texto", "type": "tipo" }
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
- set_story { "chapters": [ … ], "quests": [ … ], "cinematics": [ … ], "triggers": [ … ], "flags": {…}, "relations": {…}, "startChapter": "id", "enabled": true, "showTracker": true, "stealth": {…}, "replace": false }
  Crea o modifica la historia. Sin "replace" se actualiza cada capítulo/misión/cinemática/gatillo por id o nombre (y se añade si no existe); con "replace": true se reemplazan esas listas. Consulta la estructura exacta con inspect { "what": "story" } antes de cambiarla.
- create_model { "name": "nombre", "description": "…", "tags": ["…"], "replace": false, "parts": [ { "shape": "${Object.keys(PREFAB_SHAPES).join('|')}", "size": [x,y,z], "pos": [x,y,z], "rot": [x,y,z], "color": "#rrggbb", "texture": "${Object.keys(TEXTURE_PRESETS).slice(0, 6).join('|')}|URL|id de imagen", "repeat": 1, "metal": false, "glow": false, "opacity": 1, "roughness": 0.7, "metalness": 0.05, "emissive": "#rrggbb", "emissiveIntensity": 0, "light": { "kind": "point|spot", "color": "#ffd9a0", "intensity": 30, "distance": 14 } } ], "place": true, "x": 0, "z": 0 }
  Crea un MODELO REUTILIZABLE uniendo piezas (cada pieza es una malla con su tamaño, posición y textura). Un modelo puede contener luces reales ("light" dentro de una pieza). Colócalo/clónalo con place_model; todas las copias comparten la definición, así que editarlo actualiza todas. Usa "place": true (o x/z) para colocar una copia ya. Formas: ${Object.keys(PREFAB_SHAPES).join(', ')}.
- place_model { "model": "nombre", "positions": [ { "x": 0, "z": 0, "y": opcional, "rot": 0, "scale": 1 } ], "count": 6, "x": 0, "z": 0, "dx": 0, "dz": 0, "rotStep": 0, "line": { "from": [x,z], "to": [x,z], "count": 6 }, "instanceName": "…", "collidable": false }
  Clona el modelo en las posiciones indicadas (positions / line / count+dx/dz). Ideal para iluminar pasillos: crea un modelo de lámpara y clónalo con "line" a lo largo del pasillo. Usa collidable false para objetos decorativos.
- update_model { "model": "nombre", "parts": [ … ] (reemplaza), "addParts": [ … ], "removeParts": ["0","nombre de pieza"], "paint": { "color": "…", "texture": "…", "metal": true, "glow": true, "opacity": 1 }, "newName": "…", "description": "…", "tags": ["…"] }
  Edita el modelo; todas las copias se actualizan automáticamente.
- delete_model { "model": "nombre", "removeInstances": false } → borra el modelo (por defecto conserva las copias con sus piezas).
- search_textures { "query": "madera" } → texturas del motor (presets) y enlaces a texturas online gratuitas (Poly Haven, ambientCG, Kenney).
  Texturas online: usa una URL directa de imagen (https://… o data:) en "texture" de una pieza; revisa la licencia.
- set_app { "title": "Título", "iconText": "emoji o 2 letras", "iconBg": "#rrggbb", "splash": { "bg": "#rrggbb", "text": "…", "textColor": "#rrggbb" } }
- list { "what": "entities|props|builds|npcs|pickups|triggers|vehicles|lights|particles|models|scripts|items|characters|screens|sounds|animations|world|story|audio", "filter": "texto" } → lista compacta de lo que pidas (útil para ver todas las piezas o decorados cuando el resumen los agrupa).
- inspect { "what": "entity|script|scripts|item|character|screen|world|story|audio|models|player|ui|animations|project", "name": "nombre exacto (entity/script/item/character/screen)", "all": true, "match": "texto", "tiles": true } → datos COMPLETOS del elemento: la entidad entera con sus scripts y parámetros (con "all" o "match" devuelve todas las que coincidan), el código completo de un micro-código, el objeto con sus estadísticas y piezas, la pantalla con todos sus elementos, el mundo entero (con "tiles": mapa de casillas y alturas), etc. Úsalo antes de modificar algo que no veas claro en el resumen.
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
      // los chats del Agente IA pertenecen al editor: no se borran al crear un juego nuevo
      p.agentChats = Array.isArray(this.project.agentChats) ? this.project.agentChats : [];
      p.agentChatActive = this.project.agentChatActive || '';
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
        if (d.active !== undefined) base.active = !!d.active;
        if (d.health) base.props = { health: num(d.health, 0, 0, 100000) };
        if (d.props && typeof d.props === 'object') base.props = { ...(base.props || {}), ...d.props };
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
          case 'model': {
            const m = (P.models || []).find((x) => low(x.name) === low(d.model) || x.id === d.model);
            if (!m) { warn.push(`modelo «${d.model}» no existe`); continue; }
            o.modelId = m.id; o.position = [x, yAt(), z]; break;
          }
          case 'particles': o.position = [x, yAt(1), z]; break;
          case 'composite': {
            const pf = d.model ? findPrefab(P, d.model) : null;
            if (d.model && !pf) { warn.push(`modelo de piezas «${d.model}» no existe`); continue; }
            if (pf) o.prefabId = pf.id;
            else if (Array.isArray(d.parts)) o.parts = d.parts.map((p) => normalizePart(p));
            else { warn.push(`«${d.name || 'objeto compuesto'}» necesita "model" o "parts"`); continue; }
            o.position = [x, yAt(), z]; break;
          }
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
      const P = this.project;
      // Se puede actualizar una entidad por nombre exacto, o varias con "all" / "match" (+ "type")
      let targets;
      if (a.match) targets = P.entities.filter((e) => low(e.name).includes(low(a.match)) && (!a.type || e.type === a.type));
      else if (a.all) targets = P.entities.filter((e) => low(e.name) === low(a.name) && (!a.type || e.type === a.type));
      else { const e = P.entities.find((x) => low(x.name) === low(a.name)); targets = e ? [e] : []; }
      if (!targets.length) throw new Error(`No hay ninguna entidad que coincida con «${a.name || a.match}»`);
      const warn = [];
      const apply = (e) => {
        if (!Array.isArray(e.position)) e.position = [0, 0, 0];
        if (!Array.isArray(e.rotation)) e.rotation = [0, 0, 0];
        if (!Array.isArray(e.scale)) e.scale = [1, 1, 1];
        if (!e.props || typeof e.props !== 'object') e.props = {};
        if (a.position) e.position = [0, 1, 2].map((i) => num(a.position[i], e.position[i]));
        if (a.x !== undefined || a.z !== undefined) { e.position[0] = num(a.x, e.position[0]); e.position[2] = num(a.z, e.position[2]); if (a.y === undefined) e.position[1] = this.groundY(e.position[0], e.position[2]) + (e.type === 'primitive' || e.type === 'trigger' ? e.scale[1] / 2 : 0); }
        if (a.y !== undefined) e.position[1] = num(a.y, e.position[1]);
        if (a.rotation) e.rotation = [0, 1, 2].map((i) => num(a.rotation[i], e.rotation?.[i] || 0));
        if (a.rot !== undefined) e.rotation[1] = num(a.rot);
        if (a.rotX !== undefined) e.rotation[0] = num(a.rotX, e.rotation[0] || 0);
        if (a.rotZ !== undefined) e.rotation[2] = num(a.rotZ, e.rotation[2] || 0);
        if (a.scale !== undefined) e.scale = Array.isArray(a.scale) ? a.scale.map((v) => num(v, 1, 0.05, 200)) : [num(a.scale, 1), num(a.scale, 1), num(a.scale, 1)];
        if (a.color) e.color = col(a.color, e.color);
        if (a.active !== undefined) e.active = !!a.active;
        if (a.visible !== undefined) e.visible = !!a.visible;
        if (a.collidable !== undefined) e.collidable = !!a.collidable;
        if (a.health !== undefined) e.props.health = num(a.health, 0, 0);
        if (a.props && typeof a.props === 'object') e.props = { ...(e.props || {}), ...a.props };
        if (a.shape && e.type === 'primitive') { if (SHAPES[a.shape]) e.shape = a.shape; else warn.push(`forma «${a.shape}» no existe`); }
        if (a.prop && e.type === 'prop') { if (PROPS[a.prop]) e.prop = a.prop; else warn.push(`decorado «${a.prop}» no existe`); }
        if (a.character && e.type === 'npc') { const c = this.findChar(a.character); if (c) e.characterId = c.id; else warn.push(`personaje «${a.character}» no existe`); }
        if (a.item && e.type === 'pickup') { const it = this.findItem(a.item); if (it) e.itemId = it.id; else warn.push(`objeto «${a.item}» no existe`); }
        if (a.qty !== undefined && e.type === 'pickup') e.props.qty = num(a.qty, 1, 1, 999);
        if (a.vehicle && e.type === 'vehicle') { if (VEHICLE_KINDS[a.vehicle]) e.vehicle = { ...(e.vehicle || {}), kind: a.vehicle }; else warn.push(`vehículo «${a.vehicle}» no existe`); }
        if (a.model !== undefined && e.type === 'composite') {
          const pf = a.model ? findPrefab(P, a.model) : null;
          if (a.model && !pf) warn.push(`modelo de piezas «${a.model}» no existe`);
          else if (pf) { e.prefabId = pf.id; e.prefabName = pf.name; delete e.parts; }
          else { delete e.prefabId; delete e.prefabName; }
        } else if (a.model !== undefined) {
          const m = a.model ? (this.project.models || []).find((x) => low(x.name) === low(a.model) || x.id === a.model) : null;
          if (a.model && !m) warn.push(`modelo «${a.model}» no existe`);
          else if (e.type === 'model') { if (m) e.modelId = m.id; else delete e.modelId; }
          else if (m) e.model = { ...(e.model || {}), modelId: m.id };
          else delete e.model;
        }
        if (Array.isArray(a.parts) && e.type === 'composite') { e.parts = a.parts.map((p) => normalizePart(p)); delete e.prefabId; delete e.prefabName; }
        if (a.modelFit && e.model) e.model.fit = a.modelFit;
        if (a.light && e.type === 'light') {
          e.light = { ...(e.light || {}) };
          if (a.light.intensity !== undefined) e.light.intensity = num(a.light.intensity, 30, 0, 500);
          if (a.light.distance !== undefined) e.light.distance = num(a.light.distance, 14, 1, 100);
        }
        if (e.type === 'build') {
          if (a.piece !== undefined) { if (BUILD_PIECES[a.piece]) e.piece = a.piece; else warn.push(`pieza «${a.piece}» no existe`); }
          if (a.material !== undefined) { if (BUILD_MATERIALS[a.material]) e.material = a.material; else warn.push(`material «${a.material}» no existe`); }
          if (a.breakable !== undefined) e.breakable = !!a.breakable;
          if (a.piece !== undefined || a.material !== undefined || a.breakable !== undefined) syncBuildHealth(e);
        }
        if (a.scripts) e.scripts = this.scriptRefs(a.scripts, warn);
        if (a.addScripts) e.scripts = [...(e.scripts || []), ...this.scriptRefs(a.addScripts, warn)];
        if (a.removeScripts) {
          const rm = new Set((Array.isArray(a.removeScripts) ? a.removeScripts : [a.removeScripts]).map(low));
          e.scripts = (e.scripts || []).filter((s) => !rm.has(low(this.findScript(s.scriptId)?.name || s.scriptId)));
        }
      };
      for (const e of targets) apply(e);
      if (a.newName) {
        if (targets.length === 1) targets[0].name = String(a.newName).slice(0, 50);
        else warn.push('«newName» ignorado: hay varias entidades; usa un nombre único');
      }
      const label = targets.length === 1 ? `«${targets[0].name}» actualizado` : `${targets.length} entidades actualizadas`;
      return label + '.' + (warn.length ? ' Avisos: ' + [...new Set(warn)].join('; ') : '');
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

    set_story: (a = {}) => {
      const s = this.project.story = migrateStory(this.project.story);
      const changed = [];
      const prefixes = { chapters: 'cap', quests: 'mis', cinematics: 'cin', triggers: 'gat' };
      for (const k of ['chapters', 'quests', 'cinematics', 'triggers']) {
        if (!Array.isArray(a[k])) continue;
        if (a.replace) { s[k] = a[k]; changed.push(`${k}:${a[k].length}`); continue; }
        for (const item of a[k]) {
          if (!item || typeof item !== 'object') continue;
          if (!item.id) item.id = uid(prefixes[k]);
          const i = s[k].findIndex((x) => (item.id && x.id === item.id) || (item.name && low(x.name) === low(item.name)));
          if (i >= 0) s[k][i] = { ...s[k][i], ...item };
          else s[k].push(item);
        }
        changed.push(`${k}:${s[k].length}`);
      }
      for (const k of ['startChapter', 'enabled', 'showTracker', 'autosave']) if (a[k] !== undefined) s[k] = a[k];
      if (a.stealth && typeof a.stealth === 'object') s.stealth = { ...s.stealth, ...a.stealth };
      if (a.flags && typeof a.flags === 'object') s.flags = { ...s.flags, ...a.flags };
      if (a.relations && typeof a.relations === 'object') s.relations = { ...s.relations, ...a.relations };
      migrateStory(s);
      return 'Historia actualizada' + (changed.length ? ': ' + changed.join(', ') : '') + '.';
    },

    // ---------- Modelos reutilizables hechos de piezas ----------
    // Se define un modelo UNA vez y se clona en las posiciones que hagan falta.
    create_model: (a = {}) => {
      const P = this.project;
      P.prefabs ??= [];
      const name = String(a.name || '').trim().slice(0, 60);
      if (!name) throw new Error('Falta "name" para el modelo');
      const parts = (Array.isArray(a.parts) ? a.parts : []).map((p) =>
        a.texture && (!p || !p.texture) ? { ...p, texture: a.texture } : p).slice(0, 160);
      if (!parts.length) throw new Error('Un modelo necesita al menos una pieza en "parts"');
      const prefab = normalizePrefab({ name, description: a.description, tags: a.tags, parts });
      const i = P.prefabs.findIndex((p) => low(p.name) === low(name));
      let verb = 'creado';
      if (i >= 0) {
        if (!a.replace) throw new Error(`Ya existe un modelo «${P.prefabs[i].name}». Usa update_model o "replace": true.`);
        prefab.id = P.prefabs[i].id;
        P.prefabs[i] = prefab;
        verb = 'actualizado';
      } else P.prefabs.push(prefab);
      const size = prefabSize(prefab.parts).map((v) => Math.round(v * 100) / 100);
      const lights = prefab.parts.filter((p) => p.light).length;
      let msg = `Modelo «${prefab.name}» ${verb}: ${prefab.parts.length} piezas, tamaño ${size.join('×')} m${lights ? `, ${lights} luz/luces` : ''}`;
      const wantsPlace = a.place === true || a.x !== undefined || a.z !== undefined || Array.isArray(a.positions);
      if (wantsPlace) {
        msg += '. ' + this.tools.place_model({ ...a, model: prefab.name, name: undefined, instanceName: a.instanceName });
      }
      return msg + '.';
    },

    update_model: (a = {}) => {
      const P = this.project;
      const pf = findPrefab(P, a.model || a.name);
      if (!pf) throw new Error(`No existe el modelo «${a.model || a.name}»`);
      const changed = [];
      if (a.newName) { pf.name = String(a.newName).slice(0, 60); changed.push('nombre'); }
      if (a.description !== undefined) { pf.description = String(a.description).slice(0, 300); changed.push('descripción'); }
      if (a.tags) { pf.tags = (Array.isArray(a.tags) ? a.tags : [a.tags]).slice(0, 12).map((t) => String(t).slice(0, 24)); changed.push('etiquetas'); }
      if (Array.isArray(a.parts)) { pf.parts = a.parts.map((p) => normalizePart(p)); changed.push('piezas'); }
      if (Array.isArray(a.addParts)) { pf.parts.push(...a.addParts.map((p) => normalizePart(p))); changed.push('piezas añadidas'); }
      if (Array.isArray(a.removeParts)) {
        const rm = new Set(a.removeParts.map((x) => String(x).toLowerCase()));
        const before = pf.parts.length;
        pf.parts = pf.parts.filter((p, i) => !rm.has(String(i)) && !rm.has(String(p.name || '').toLowerCase()));
        changed.push(`${before - pf.parts.length} piezas quitadas`);
      }
      if (a.paint) {
        // cambia un acabado común a todas las piezas: color, textura, metal…
        for (const p of pf.parts) {
          if (a.paint.color) p.color = a.paint.color;
          if (a.paint.texture !== undefined) p.texture = a.paint.texture;
          if (a.paint.repeat !== undefined) p.repeat = a.paint.repeat;
          if (a.paint.metal !== undefined) p.metal = !!a.paint.metal;
          if (a.paint.glow !== undefined) p.glow = !!a.paint.glow;
          if (a.paint.opacity !== undefined) p.opacity = a.paint.opacity;
        }
        changed.push('acabado');
      }
      if (!changed.length) throw new Error('Nada que cambiar: usa parts, addParts, removeParts, paint, newName, description o tags.');
      return `Modelo «${pf.name}» actualizado (${changed.join(', ')}).`;
    },

    place_model: (a = {}) => {
      const P = this.project;
      const pf = findPrefab(P, a.model || a.name);
      if (!pf) throw new Error(`No existe el modelo «${a.model || a.name}». Créalo con create_model.`);
      const baseRot = num(a.rot, 0);
      const baseScale = Array.isArray(a.scale) ? a.scale.map((v) => num(v, 1, 0.05, 200))
        : a.scale !== undefined ? [num(a.scale, 1, 0.05, 200), num(a.scale, 1, 0.05, 200), num(a.scale, 1, 0.05, 200)] : null;
      const spots = [];
      const addSpot = (x, z, y, rot, scale) => spots.push({
        x: num(x, 0), z: num(z, 0),
        y: y === undefined || y === null ? undefined : num(y),
        rot: rot === undefined ? baseRot : num(rot),
        scale: scale ?? baseScale,
      });
      if (Array.isArray(a.positions) && a.positions.length) {
        for (const pt of a.positions.slice(0, 300)) {
          if (Array.isArray(pt)) addSpot(pt[0], pt.length > 2 ? pt[2] : pt[1], pt.length > 2 ? pt[1] : undefined, pt[3], pt[4]);
          else if (pt && typeof pt === 'object') addSpot(pt.x, pt.z, pt.y, pt.rot, pt.scale);
        }
      } else if (a.line) {
        const ln = Array.isArray(a.line) ? { from: a.line[0], to: a.line[1], count: a.count || 2 } : (a.line || {});
        const from = Array.isArray(ln.from) ? ln.from : [ln.from?.x ?? 0, ln.from?.z ?? 0];
        const to = Array.isArray(ln.to) ? ln.to : [ln.to?.x ?? 0, ln.to?.z ?? 0];
        const n = clamp(Math.round(num(ln.count ?? a.count, 2)), 2, 300);
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1);
          addSpot(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, a.y, baseRot, baseScale);
        }
      } else if (+a.count > 1) {
        const n = clamp(Math.round(+a.count), 1, 300);
        const dx = num(a.dx, 0), dz = num(a.dz, 0), dy = num(a.dy, 0), dr = num(a.rotStep, 0);
        for (let i = 0; i < n; i++) addSpot(num(a.x, 0) + dx * i, num(a.z, 0) + dz * i, a.y !== undefined ? num(a.y) + dy * i : undefined, baseRot + dr * i, baseScale);
      } else {
        addSpot(a.x, a.z, a.y, baseRot, baseScale);
      }
      if (!spots.length) throw new Error('No hay posiciones para colocar el modelo (usa "positions", "line" o "count" con x/z/dx/dz).');
      const half = this.half();
      const baseName = String(a.instanceName || a.instance || pf.name).slice(0, 44);
      let n = 0;
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        const x = clamp(sp.x, -half, half), z = clamp(sp.z, -half, half);
        const y = sp.y !== undefined ? sp.y : this.groundY(x, z);
        P.entities.push(createEntity('composite', {
          name: spots.length > 1 ? `${baseName} ${i + 1}` : baseName,
          prefabId: pf.id,
          prefabName: pf.name,
          position: [x, y, z],
          rotation: [0, sp.rot, 0],
          scale: sp.scale || [1, 1, 1],
          collidable: a.collidable !== undefined ? !!a.collidable : false,
        }));
        n++;
      }
      const total = prefabInstances(P, pf.id).length;
      return `${n} copia${n === 1 ? '' : 's'} de «${pf.name}» colocada${n === 1 ? '' : 's'} (${total} en total).`;
    },

    delete_model: (a = {}) => {
      const P = this.project;
      const pf = findPrefab(P, a.model || a.name);
      if (!pf) throw new Error(`No existe el modelo «${a.model || a.name}»`);
      const inst = prefabInstances(P, pf.id);
      P.prefabs = (P.prefabs || []).filter((p) => p !== pf);
      if (a.removeInstances) {
        const before = P.entities.length;
        P.entities = P.entities.filter((e) => !(e.type === 'composite' && e.prefabId === pf.id));
        return `Modelo «${pf.name}» eliminado y ${before - P.entities.length} copias borradas.`;
      }
      for (const e of inst) { e.parts = clone(pf.parts); delete e.prefabId; delete e.prefabName; }
      return `Modelo «${pf.name}» eliminado (${inst.length} copias conservadas con sus piezas).`;
    },

    search_textures: ({ query = '' } = {}) => {
      const q = low(query);
      const presets = Object.entries(TEXTURE_PRESETS).filter(([k, v]) => !q || low(k).includes(q) || low(v).includes(q));
      const list = presets.map(([k, v]) => `${k} (${v})`).join(', ') || '(ninguna coincide)';
      return `Texturas del motor (úsalas en "texture" de una pieza): ${list}.\nTambién acepta una URL directa de imagen (https://… o data:) o el id de una imagen importada al proyecto. Para texturas online gratuitas: Poly Haven https://polyhaven.com/textures (CC0), ambientCG https://ambientcg.com (CC0), Kenney https://kenney.nl/assets (CC0). Copia la URL directa de la imagen y revisa la licencia. Para un modelo de piezas casi siempre basta un preset: wood, brick, stone, metal, tiles, concrete, grass, marble, fabric…`;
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

    list: ({ what = 'entities', filter = '' } = {}) => {
      const P = this.project, f = low(filter), w = low(what);
      const pick = (arr, fmt, max = 600) => arr.filter((x) => !f || low(fmt(x)).includes(f)).slice(0, max).map(fmt).join('\n') || '(nada)';
      if (w === 'scripts') return pick(P.scripts, (s) => `${s.name}${s.id.startsWith('preset_') ? ' (plantilla)' : ''}${s.description ? ' — ' + s.description : ''}`);
      if (w === 'items') return pick(P.items, (i) => this._itemLine(i));
      if (w === 'characters') return pick(P.characters, (c) => this._charLine(c));
      if (w === 'screens') return pick(P.ui?.screens || [], (s) => this._screenLine(s));
      if (w === 'sounds') return pick([...(P.sounds || []), ...BUILTIN_SOUNDS], (s) => `${s.name}${s.id ? ' (' + s.id + ')' : ''}${s.kind ? ' [' + s.kind + ']' : ''}`);
      if (w === 'animations') return pick(P.animations || [], (a) => a.name || a.id || '?');
      if (w === 'models') return pick(P.models || [], (m) => `${m.name} (${m.id})${m.kind ? ' [' + m.kind + ']' : ''}${m.animFiles?.length ? ' anims:' + m.animFiles.length : ''}`);
      if (w === 'prefabs' || w === 'modelospiezas' || w === 'modelos_piezas' || w === 'modelos-reutilizables' || w === 'reutilizables') {
        return pick(P.prefabs || [], (p) => `${p.name} (${(p.parts || []).length} piezas${(p.parts || []).some((x) => x.light) ? ', con luces' : ''}, ${prefabInstances(P, p.id).length} copias)${p.description ? ' — ' + p.description : ''}`);
      }
      if (w === 'textures' || w === 'texturas') return pick(Object.entries(TEXTURE_PRESETS).map(([k, v]) => ({ k, v })), (t) => `${t.k} (${t.v})`);
      if (w === 'world' || w === 'mundo') return this._worldSummary();
      if (w === 'story' || w === 'historia') return this._storySummary();
      if (w === 'audio') return this._audioSummary();
      const typeMap = { props: 'prop', builds: 'build', npcs: 'npc', pickups: 'pickup', triggers: 'trigger', vehicles: 'vehicle', lights: 'light', particles: 'particles', spawns: 'spawn', primitives: 'primitive', composites: 'composite', models3d: 'model' };
      const type = typeMap[w];
      const arr = type ? P.entities.filter((e) => e.type === type) : P.entities;
      return pick(arr, (e) => this._entityLine(e));
    },

    inspect: ({ what = 'entity', name = '', all = false, match = '', tiles = false } = {}) => {
      const P = this.project, w = low(what), nm = String(name || '');
      const byName = (arr, n) => arr.find((x) => low(x.name) === low(n)) || arr.find((x) => low(x.name).includes(low(n)) && low(n).length > 2);
      const fail = (label) => { throw new Error(`No existe ${label} «${nm}»`); };
      if (w === 'entity' || w === 'entidad') {
        if (all || match) {
          const list = P.entities.filter((e) => (match ? low(e.name).includes(low(match)) : low(e.name) === low(nm)));
          if (!list.length) fail('la entidad');
          return list.map((e) => this.entityDetail(e)).join('\n---\n');
        }
        const e = byName(P.entities, nm); if (!e) fail('la entidad'); return this.entityDetail(e);
      }
      if (w === 'script' || w === 'codigo' || w === 'código') {
        const s = this.findScript(nm); if (!s) fail('el micro-código');
        return `# ${s.name} (${s.id})${s.description ? '\n' + s.description : ''}\n\n${s.code}`;
      }
      if (w === 'scripts' || w === 'codigos' || w === 'códigos') {
        const custom = P.scripts.filter((s) => !s.id.startsWith('preset_') && (!nm || low(s.name).includes(low(nm))));
        return custom.length ? custom.map((s) => `// ===== ${s.name} (${s.id}) =====\n// ${s.description || ''}\n${s.code}`).join('\n\n') : '(no hay micro-códigos propios)';
      }
      if (w === 'item' || w === 'objeto') { const i = byName(P.items, nm); if (!i) fail('el objeto'); return JSON.stringify({ ...i, script: i.scriptId ? this.findScript(i.scriptId)?.name || i.scriptId : '' }, null, 2); }
      if (w === 'character' || w === 'personaje') { const c = byName(P.characters, nm); if (!c) fail('el personaje'); return JSON.stringify(c, null, 2); }
      if (w === 'screen' || w === 'pantalla') { const s = byName(P.ui?.screens || [], nm); if (!s) fail('la pantalla'); return JSON.stringify(s, null, 2); }
      if (w === 'world' || w === 'mundo') {
        const wd = JSON.parse(JSON.stringify(P.world || {}));
        const arr = wd.tiles || [];
        if (tiles) {
          // mapa compacto: una letra por casilla (g hierba, d tierra, s arena, o piedra, b ladrillo, w madera,
          // n nieve, v volcánica, p picón, k arena negra, ~ agua, ! lava) y las alturas aparte.
          const ch = { grass: 'g', dirt: 'd', sand: 's', stone: 'o', brick: 'b', wood: 'w', snow: 'n', volcanic: 'v', picon: 'p', blacksand: 'k', water: '~', lava: '!' };
          const S = wd.size || Math.round(Math.sqrt(arr.length));
          const rows = [], heights = [];
          for (let iz = 0; iz < S; iz++) {
            let row = '', hrow = [];
            for (let ix = 0; ix < S; ix++) { const t = arr[iz * S + ix]; row += ch[t?.t] || '?'; hrow.push(Math.round((+t?.h || 0) * 10) / 10); }
            rows.push(row); heights.push(hrow);
          }
          wd._mapa = rows;
          wd._alturas = heights;
          wd._tilesTotales = arr.length;
          delete wd.tiles;
          return JSON.stringify(wd, null, 2);
        }
        delete wd.tiles;
        wd._tilesResumen = arr.reduce((a, t) => { a[t.t] = (a[t.t] || 0) + 1; return a; }, {});
        wd._tilesTotales = arr.length;
        return JSON.stringify(wd, null, 2);
      }
      if (w === 'story' || w === 'historia') return JSON.stringify(P.story || {}, null, 2);
      if (w === 'audio') return JSON.stringify(P.audio || {}, null, 2);
      if (w === 'models' || w === 'modelos') return JSON.stringify((P.models || []).map((m) => ({ ...m, files: (m.files || []).map((x) => x.rel || x.name || x.assetId), animFiles: (m.animFiles || []).map((x) => x.rel || x.name || x.assetId) })), null, 2);
      if (w === 'model' || w === 'modelo') {
        const pf = findPrefab(P, nm);
        if (pf) return JSON.stringify({ ...pf, instances: prefabInstances(P, pf.id).length }, null, 2);
        const m = (P.models || []).find((x) => low(x.name) === low(nm) || x.id === nm);
        if (m) return JSON.stringify({ ...m, files: (m.files || []).map((x) => x.rel || x.name || x.assetId), animFiles: (m.animFiles || []).map((x) => x.rel || x.name || x.assetId) }, null, 2);
        fail('el modelo');
      }
      if (w === 'prefabs' || w === 'prefabricados' || w === 'modelos_reutilizables') return JSON.stringify((P.prefabs || []).map((p) => ({ ...p, instances: prefabInstances(P, p.id).length })), null, 2);
      if (w === 'textures' || w === 'texturas') return JSON.stringify({ presets: TEXTURE_PRESETS, formats: 'preset, URL https://… o data:, id de imagen importada' }, null, 2);
      if (w === 'player' || w === 'jugador') return JSON.stringify(P.player || {}, null, 2);
      if (w === 'ui' || w === 'interfaz') return JSON.stringify(P.ui || {}, null, 2);
      if (w === 'animations' || w === 'animaciones') return JSON.stringify(P.animations || [], null, 2);
      if (w === 'project' || w === 'proyecto') return JSON.stringify(this._sanitizeProject(), null, 2);
      throw new Error(`inspect: "what" desconocido «${what}». Usa entity, script, scripts, item, character, screen, world, story, audio, models, player, ui, animations o project.`);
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

  // ---------- formato compacto del proyecto para la IA ----------
  _n3(arr) { return (Array.isArray(arr) ? arr : [0, 0, 0]).map((v) => Math.round((+v || 0) * 100) / 100).join(','); }
  _prm(o) {
    if (!o || typeof o !== 'object') return '';
    let s; try { s = JSON.stringify(o); } catch { return ''; }
    if (!s || s === '{}') return '';
    return '(' + (s.length > 160 ? s.slice(0, 160) + '…' : s) + ')';
  }
  _scriptTag(list) {
    return (Array.isArray(list) ? list : []).map((s) => (this.findScript(s.scriptId)?.name || '¿' + s.scriptId) + this._prm(s.params)).join(' + ');
  }
  _entityLine(e) {
    const b = [`${e.name} [${e.type}] @${this._n3(e.position)}`];
    const r = Array.isArray(e.rotation) ? e.rotation : [0, 0, 0];
    if (+r[1]) b.push(`rotY ${Math.round(+r[1])}`);
    const sc = Array.isArray(e.scale) ? e.scale : [1, 1, 1];
    if (sc.some((v) => Math.abs((+v || 0) - 1) > 0.001)) b.push(`esc ${this._n3(sc)}`);
    if (e.type === 'primitive' && e.shape) b.push(e.shape);
    if (e.type === 'prop' && e.prop) b.push(`prop:${e.prop}`);
    if (e.type === 'build') b.push(`${e.piece || '?'}/${e.material || '?'}${e.breakable === false ? ' irrompible' : ''}`);
    if (e.type === 'model') b.push(`modelo:${(this.project.models || []).find((m) => m.id === e.modelId)?.name || e.modelId || '?'}`);
    if (e.model?.modelId) b.push(`modelo-propio:${(this.project.models || []).find((m) => m.id === e.model.modelId)?.name || e.model.modelId}`);
    if (e.type === 'composite') {
      const pf = e.prefabId ? (this.project.prefabs || []).find((p) => p.id === e.prefabId) : null;
      b.push(pf ? `modelo:${pf.name}` : `piezas:${(e.parts || []).length}`);
    }
    if (e.type === 'npc') b.push(`personaje:${this.findChar(e.characterId)?.name || '?'}`);
    if (e.type === 'pickup') b.push(`objeto:${this.findItem(e.itemId)?.name || '?'}×${e.props?.qty || 1}`);
    if (e.type === 'vehicle') b.push(`vehículo:${e.vehicle?.kind || '?'}`);
    if (e.type === 'light') b.push(`luz ${e.light?.intensity ?? 30}/${e.light?.distance ?? 14}`);
    if (e.type === 'particles') b.push(`emisores:${(e.emitters || []).length}`);
    if (e.color && !['npc', 'pickup', 'vehicle'].includes(e.type)) b.push(e.color);
    if (e.visible === false) b.push('OCULTA');
    if (e.active === false) b.push('INACTIVA');
    if (e.collidable === false) b.push('sin-colisión');
    if (e.props?.health > 0) b.push(`vida:${e.props.health}`);
    const extra = Object.entries(e.props || {}).filter(([k]) => k !== 'health' && k !== 'qty');
    if (extra.length) b.push('props:' + (JSON.stringify(Object.fromEntries(extra)).slice(0, 140)));
    if (e.scripts?.length) b.push('⚡' + this._scriptTag(e.scripts));
    if (e.grips?.length) b.push(`agarres:${e.grips.length}`);
    return b.join(' · ');
  }
  _itemLine(i) {
    const b = [`${i.name} [${i.category}/${i.subtype}]`];
    if (i.description) b.push(i.description);
    if (i.stats && Object.keys(i.stats).length) b.push('stats:' + JSON.stringify(i.stats));
    if (i.scriptId) b.push('⚡' + (this.findScript(i.scriptId)?.name || '?') + this._prm(i.scriptParams));
    b.push(`piezas:${(i.parts || []).length}`);
    return b.join(' · ');
  }
  _charLine(c) {
    const p = c.params || {};
    const keys = ['height', 'bodyWidth', 'headSize', 'headShape', 'hairStyle', 'accessory', 'skin', 'hair', 'shirt', 'pants', 'shoes', 'eyes', 'extra'];
    const vals = keys.filter((k) => p[k] !== undefined && p[k] !== '').map((k) => `${k}=${p[k]}`).join(' ');
    return `${c.name}${c.modelId ? ' [modelo 3D]' : ''} {${vals}}${c.animations?.length ? ` anims:${c.animations.length}` : ''}`;
  }
  _screenLine(s) {
    const els = (s.elements || []).map((e) => {
      let t = `${e.name}(${e.type}`;
      if (e.action && e.action !== 'none') t += `→${e.action}${e.target ? ':' + (this.findSound(e.target)?.name || e.target) : ''}`;
      if (e.bind) t += `↔${e.bind}${e.bindKey ? ':' + e.bindKey : ''}`;
      t += ` @${Math.round(e.x)},${Math.round(e.y)} ${Math.round(e.w)}×${Math.round(e.h)}%`;
      if (e.text) t += ` "${e.text}"`;
      if (e.visible === false) t += ' OCULTO';
      return t + ')';
    }).join(' · ');
    return `${s.name} [${s.role}]${s.pauseGame ? ' pausa' : ''}${s.music ? ' ♪' + (this.findSound(s.music)?.name || s.music) : ''} bg ${s.bg}${s.bgOpacity !== undefined ? '/' + s.bgOpacity : ''} → ${els || 'sin elementos'}`;
  }
  _worldSummary() {
    const w = this.project.world || {};
    const we = w.weather || {};
    const hist = (w.tiles || []).reduce((a, t) => { a[t.t] = (a[t.t] || 0) + 1; return a; }, {});
    const active = [];
    if (+we.rain) active.push(`lluvia:${we.rain} (${we.rainType || 'agua'})`);
    if (+we.snow) active.push(`nieve:${we.snow} (${we.snowType || 'copo'})`);
    if (+we.clouds) active.push(`nubes:${we.clouds}`);
    if (+we.wind) active.push(`viento:${we.wind} dir ${we.windDir ?? 0}° rachas ${we.gusts ?? 0}`);
    if (+we.lightning) active.push(`rayos:${we.lightning}`);
    if (+we.haze) active.push(`bruma:${we.haze}`);
    if (+we.sun && +we.sun !== 1) active.push(`sol:${we.sun}`);
    return `Mundo «${w.name || '?'}» ${w.size}×${w.size} casillas (${(w.size || 0) * (w.tileSize || 2)}×${(w.size || 0) * (w.tileSize || 2)} m), estilo ${w.style || 'smooth'}, cielo ${w.sky}, sol ${w.sun}, ambiente ${w.ambient}, bruma ${w.mist}, hierba ${w.grassOn ? 'sí' : 'no'}.\nClima: ${active.join(', ') || 'despejado'}.\nTerreno: ${Object.entries(hist).map(([k, v]) => `${k}:${v}`).join(', ') || '—'}.\nCaminos: ${(w.paths || []).map((p) => `${p.name}(${p.type || p.mode || '?'})`).join(', ') || '—'}.`;
  }
  _storySummary() {
    const s = this.project.story || {};
    const names = (arr) => (arr || []).map((x) => x.name || x.id || '?').join(', ') || '—';
    return `Historia: ${s.enabled === false ? 'desactivada' : 'activada'}${s.startChapter ? ' · capítulo inicial: ' + s.startChapter : ''} · tracker ${s.showTracker === false ? 'no' : 'sí'} · sigilo ${s.stealth?.enabled ? 'sí' : 'no'}.
Capítulos (${(s.chapters || []).length}): ${names(s.chapters)}.
Misiones (${(s.quests || []).length}): ${names(s.quests)}.
Cinemáticas (${(s.cinematics || []).length}): ${names(s.cinematics)}.
Gatillos de historia (${(s.triggers || []).length}): ${names(s.triggers)}.
Banderas: ${Object.keys(s.flags || {}).join(', ') || '—'}. Relaciones: ${Object.keys(s.relations || {}).join(', ') || '—'}.`;
  }
  _audioSummary() {
    const a = this.project.audio || {};
    const nm = (id) => this.findSound(id)?.name || id || '—';
    const ev = Object.entries(a.events || {}).map(([k, v]) => `${k}=${nm(v)}`).join(', ');
    const imported = (this.project.sounds || []).map((s) => s.name).join(', ');
    return `Audio: música ${nm(a.music)} (vol ${a.musicVolume}), menú ${nm(a.menuMusic)}, efectos vol ${a.sfxVolume}. Eventos: ${ev || '—'}.
Sonidos importados: ${imported || '—'}. Integrados: ${BUILTIN_SOUNDS.map((s) => s.name).join(', ')}.`;
  }
  _modelsSummary() {
    const ms = this.project.models || [];
    const nameOf = (id) => ms.find((m) => m.id === id)?.name || id || '?';
    const ov = Object.entries(this.project.modelOverrides || {}).map(([k, v]) => `${k}=${nameOf(v?.modelId)}`);
    const list = ms.length ? ms.map((m) => `${m.name}${m.kind ? ` [${m.kind}]` : ''}${m.animFiles?.length ? ` (${m.animFiles.length} anims)` : ''}${m.files?.length ? ` (${m.files.length} archivos)` : ''}`).join(', ') : 'ninguno';
    return `Modelos 3D importados: ${list}.${ov.length ? '\nModelos asignados: ' + ov.join(', ') + '.' : ''}`;
  }
  _prefabSummary() {
    const ps = this.project.prefabs || [];
    if (!ps.length) return 'Modelos de piezas (reutilizables): ninguno.';
    const items = ps.map((p) => {
      const n = prefabInstances(this.project, p.id).length;
      const lights = (p.parts || []).filter((x) => x.light).length;
      return `${p.name} (${(p.parts || []).length} piezas${lights ? `, ${lights} luces` : ''}${n ? `, ${n} copias` : ''})`;
    });
    return `Modelos de piezas (reutilizables): ${items.join(' · ')}.`;
  }
  _animSummary() {
    const a = this.project.animations || [];
    return `Animaciones de la biblioteca: ${a.map((x) => x.name || x.id).join(', ') || '—'}.`;
  }

  // ---------- resumen del proyecto para la IA ----------
  summary() {
    const P = this.project, w = P.world || {};
    const byType = P.entities.reduce((a, e) => { a[e.type] = (a[e.type] || 0) + 1; return a; }, {});
    const groups = {};
    for (const e of P.entities) (groups[e.type] ||= []).push(e);
    const order = ['spawn', 'npc', 'pickup', 'trigger', 'vehicle', 'light', 'primitive', 'model', 'composite', 'particles', 'prop', 'build'];
    for (const k of Object.keys(groups)) if (!order.includes(k)) order.push(k);
    const L = [];
    L.push(`Proyecto «${P.name}» · título «${P.app?.title || P.name}» · icono ${P.app?.iconText || '—'} ${P.app?.iconBg || ''}.`);
    L.push(`Aplicación: ${P.app?.splash?.enabled === false ? 'splash desactivado' : `splash "${P.app?.splash?.text || ''}" (${P.app?.splash?.bg || '?'})`}.`);
    L.push(`Entidades: ${P.entities.length} (${Object.entries(byType).map(([k, v]) => `${k}:${v}`).join(', ')}).`);
    let shown = 0;
    const MAXLINES = 420;
    for (const t of order) {
      const arr = groups[t];
      if (!arr?.length) continue;
      L.push(`— ${t} (${arr.length}):`);
      // props y piezas modulares: si hay muchísimos, agrupa por tipo para no reventar el contexto
      const big = arr.length > (t === 'build' || t === 'prop' ? 120 : 9999);
      if (big) {
        const key = (e) => (t === 'build' ? `${e.piece || '?'}/${e.material || '?'}` : (e.prop || '?'));
        const hist = arr.reduce((a, e) => { const k = key(e); a[k] = (a[k] || 0) + 1; return a; }, {});
        L.push(`  resumen: ${Object.entries(hist).map(([k, v]) => `${k}×${v}`).join(', ')} (usa list "${t}" para la lista completa).`);
        const special = arr.filter((e) => e.scripts?.length || e.grips?.length || e.visible === false || e.active === false || e.props?.health > 0);
        for (const e of special.slice(0, 80)) { L.push('  ★ ' + this._entityLine(e)); shown++; }
        if (special.length > 80) L.push(`  … y ${special.length - 80} especiales más (usa list).`);
      } else {
        for (const e of arr) {
          if (shown >= MAXLINES) break;
          L.push('  ' + this._entityLine(e)); shown++;
        }
      }
      if (shown >= MAXLINES) { L.push('… (resumen recortado; usa list o inspect para el resto).'); break; }
    }
    L.push(`Personajes (${P.characters.length}):`);
    for (const c of P.characters) L.push('  ' + this._charLine(c));
    const pl = P.player || {};
    L.push(`Jugador: ${this.findChar(pl.characterId)?.name || '?'} · vida ${pl.maxHealth} · velocidad ${pl.speed} · salto ${pl.jump} · cámara ${pl.camera || 'third'} · construcción ${pl.building?.enabled ? 'sí (coste ' + pl.building.cost + ')' : 'no'} · materiales ${JSON.stringify(pl.building?.startMaterials || {})} · objetos iniciales: ${(pl.startItems || []).map((s) => `${this.findItem(s.itemId)?.name || '?'}×${s.qty || 1}`).join(', ') || '—'}.`);
    L.push(`Objetos (${P.items.length}):`);
    for (const i of P.items) L.push('  ' + this._itemLine(i));
    const custom = P.scripts.filter((s) => !s.id.startsWith('preset_'));
    L.push(`Micro-códigos propios (${custom.length}): ${custom.map((s) => `${s.name}${s.description ? ' — ' + s.description : ''}`).join(' · ') || '—'}.`);
    L.push(`Para ver el código completo de un micro-código usa inspect { "what": "script", "name": "…" } o inspect { "what": "scripts" } para todos.`);
    L.push(`Plantillas de micro-códigos: ${P.scripts.filter((s) => s.id.startsWith('preset_')).map((s) => s.name).join(', ') || '—'}.`);
    L.push(`Interfaz · HUD: ${Object.entries(P.ui?.hud || {}).map(([k, v]) => `${k}:${v ? 'sí' : 'no'}`).join(', ')}.`);
    L.push(`Pantallas (${(P.ui?.screens || []).length}):`);
    for (const s of P.ui?.screens || []) L.push('  ' + this._screenLine(s));
    L.push(this._storySummary());
    L.push(this._audioSummary());
    L.push(this._modelsSummary());
    L.push(this._prefabSummary());
    L.push(this._animSummary());
    L.push(this._worldSummary());
    return L.join('\n');
  }

  // Datos completos de una entidad (con los micro-códigos resueltos a su nombre)
  entityDetail(e) {
    const o = { ...e, scripts: (e.scripts || []).map((s) => ({ script: this.findScript(s.scriptId)?.name || s.scriptId, scriptId: s.scriptId, params: s.params || {} })) };
    if (e.prefabId) {
      const pf = findPrefab(this.project, e.prefabId);
      if (pf) o.modelo = { id: pf.id, name: pf.name, piezas: (pf.parts || []).length, parts: pf.parts };
    }
    return JSON.stringify(o, null, 2);
  }

  // Proyecto entero sin chats del agente ni datos gigantes (tiles, blobs)
  _sanitizeProject() {
    const P = JSON.parse(JSON.stringify(this.project, (k, v) => (k === 'agentChats' || k === 'agentChatActive' ? undefined : v)));
    delete P.agentChats; delete P.agentChatActive;
    if (P.world) {
      const tiles = P.world.tiles || [];
      P.world._tilesResumen = tiles.reduce((a, t) => { a[t.t] = (a[t.t] || 0) + 1; return a; }, {});
      P.world._tilesTotales = tiles.length;
      delete P.world.tiles;
    }
    if (P.assets) { const keys = Object.keys(P.assets); P.assets = { _count: keys.length, _ids: keys.slice(0, 300) }; }
    for (const m of P.models || []) {
      if (Array.isArray(m.files)) m.files = m.files.map((f) => (typeof f === 'string' ? f : f.rel || f.name || f.assetId || '?'));
      if (Array.isArray(m.animFiles)) m.animFiles = m.animFiles.map((f) => (typeof f === 'string' ? f : f.rel || f.name || f.assetId || '?'));
    }
    return P;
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
          // el historial se guarda dentro del proyecto: recorta los resultados enormes
          const rs = String(result);
          const capStore = a?.tool === 'inspect' || a?.tool === 'list' || a?.tool === 'read_script' ? 12000 : a?.tool === 'playtest' ? 6000 : 3000;
          entry.actions.push({ tool: a?.tool, ok, result: rs.length > capStore ? rs.slice(0, capStore) + '…' : rs });
          this.emit('action', { step, tool: a?.tool, args: a?.args, ok, result: String(result) });
          if (a?.tool !== 'list' && a?.tool !== 'inspect' && a?.tool !== 'read_script' && a?.tool !== 'validate' && a?.tool !== 'playtest') {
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
    const cap = (tool) => (tool === 'read_script' || tool === 'inspect' ? 9000 : tool === 'list' ? 9000 : tool === 'playtest' ? 4000 : 500);
    const hist = this.history.slice(-14).map((h) => `## Paso ${h.step}: ${short(h.thought, 300)}\n` + h.actions.map((a) => `- ${a.tool}: ${a.ok ? '✓' : '✗'} ${short(a.result, cap(a.tool))}`).join('\n')).join('\n');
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
