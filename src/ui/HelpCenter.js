// Centro de ayuda (F1 o ❓) y guía de «Primeros pasos» para quien empieza sin saber programar.
import { el } from './ui.js';
import { aiConfigured } from '../engine/AIService.js';

const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------------------------------------------------------------------------
// Contenido
// ---------------------------------------------------------------------------
// Cada artículo: { id, group, icon, title, intro, steps?: [], tips?: [], tab?: editor que abre }
export const ARTICLES = [
  // --- Empezar
  { id: 'start', group: 'Empezar', icon: '🚀', title: 'Tu primer juego en 7 pasos',
    intro: 'Easy Game Developer está pensado para crear juegos sin saber programar. Este es el camino más corto para tener algo jugable:',
    steps: [
      '<b>Elige una plantilla</b> (📂 Abrir → «Isla de ejemplo»): ya trae suelo, monedas, un enemigo y una meta.',
      '<b>Mundo</b>: cambia el terreno con el pincel (subir, bajar, pintar hierba, agua…).',
      '<b>Escena</b>: pon cosas en el mundo (árboles, casas, cofres, enemigos). Arrástralas con las flechas de colores.',
      '<b>Pulsa ▶ Jugar</b> (o F5) para probarlo al momento. Escape para volver al editor.',
      '<b>Personajes</b>: elige cómo es tu protagonista y sus animaciones.',
      '<b>Micro-códigos</b>: dales comportamiento a las cosas («al tocarlo, gana 10 puntos») con plantillas ya hechas.',
      '<b>💾 Guarda</b> (Ctrl+S). Cuando esté listo, 📤 Exportar o 🐙 GitHub para tenerlo en PC y Android.',
    ],
    tips: ['¿Te atascas? Pulsa el botón <b>?</b> que hay en cada panel: explica ese panel con una animación.', 'El <b>🤖 Agente IA</b> puede crear un juego entero a partir de una frase.'] },
  { id: 'move', group: 'Empezar', icon: '🖱️', title: 'Moverte por la vista 3D',
    intro: 'Así te mueves en cualquier vista 3D del editor:',
    steps: ['<b>Arrastrar</b> con el botón izquierdo: girar alrededor.', '<b>Rueda</b> del ratón: acercar y alejar.', '<b>Botón derecho</b> (o Mayús + arrastrar): desplazar.', '<b>F</b>: enfocar lo que tienes seleccionado.', 'En móvil: un dedo gira, dos dedos acercan y desplazan.'] },
  { id: 'save', group: 'Empezar', icon: '💾', title: 'Guardar, abrir y copias de seguridad',
    intro: 'Tus juegos se guardan como archivos <b>.egdg</b>. Al lado se guarda una carpeta con sus modelos y mapas.',
    steps: ['<b>Ctrl+S</b> guarda; <b>Ctrl+Shift+S</b> guarda con otro nombre.', '<b>📂 Abrir</b> enseña tus proyectos recientes con su miniatura.', 'Cada vez que guardas se hace una <b>copia de seguridad</b> de la versión anterior (las 15 últimas). Ctrl+K → «Copias de seguridad» para volver atrás.', 'Si cierras sin guardar, la app te avisa.'] },

  // --- Editores
  { id: 'ed-agent', group: 'Editores', icon: '🤖', title: 'Agente IA', tab: 'agent',
    intro: 'Le cuentas el juego que quieres y la IA lo construye paso a paso: mundo, objetos, personajes, misiones y micro-códigos.',
    steps: ['Configura la IA una vez (⚙ Configurar IA): elige proveedor y pega tu clave.', 'Escribe una idea: «un juego de piratas en una isla con tesoros y un barco».', 'Mira el plan y pulsa empezar. Puedes pararlo cuando quieras.'],
    tips: ['Los modelos más potentes (Claude Opus/Sonnet, GPT-5, Gemini Pro) hacen juegos mucho más completos.'] },
  { id: 'ed-world', group: 'Editores', icon: '🗺️', title: 'Mundo', tab: 'world',
    intro: 'El terreno y el ambiente: montañas, ríos, mar, caminos, cuevas, césped, la hora del día y el tiempo.',
    steps: ['Elige una herramienta (Altura, Material, Agua…) y pinta sobre el terreno.', '«Fuerza» y «Tamaño» cambian cuánto y dónde afecta el pincel.', 'En Ambiente pones la hora, el ciclo día/noche, lluvia, nieve o viento.'] },
  { id: 'ed-scene', group: 'Editores', icon: '🧊', title: 'Escena', tab: 'scene',
    intro: 'Donde colocas todo lo que hay en el juego: objetos, construcciones, enemigos, monedas, vehículos, luces…',
    steps: ['A la izquierda eliges qué añadir; aparece delante de la cámara.', 'Selecciónalo con un clic y muévelo con las flechas (W mover, E rotar, R escalar).', 'A la derecha (Inspector) cambias sus propiedades: física, vida, micro-códigos…', 'Ctrl+D duplica, Supr borra, Ctrl+Z deshace.', 'Construcciones: suelos, muros, muros bajos y tejados se parten en 4 trozos desde el Inspector (pulsa un trozo para quitarlo). Así haces muros a media altura, cuartos de muro o huecos de escalera.', 'Cuando dos muros hacen esquina o se cruzan, el último que pusiste recorta a los demás para que no se monten.', 'Un techo sin nada construido encima tapa los muros de abajo; si por ese lado sigue subiendo un muro, es el muro el que recorta el techo.', 'Selecciona varias piezas modulares (Mayús+clic o arrastrando) y en «🧱 Pieza modular» cambias a la vez pieza, material, variante, relleno, trozos 2×2 y rompible.', 'Pintar piezas (🎨 o V): pulsa una capa de la lista para volver a pintar con ella. La pintura respeta el normal map del objeto (las juntas de un muro de ladrillo siguen viéndose hundidas).', 'En el juego, lo que se pone entre la cámara y el jugador (paredes, árboles…) se vuelve semitransparente para que siempre lo veas. Las paredes con puerta o ventana y tus modelos chocan con su forma real.', 'En «Objetos de la escena» lo seleccionado aparece arriba en amarillo y el resto debajo por orden alfabético.'] },
  { id: 'ed-parts', group: 'Editores', icon: '🧩', title: 'Piezas modulares', tab: 'parts',
    intro: 'Construye objetos combinando piezas (como un LEGO): muros, puertas, tejados, muebles…', steps: ['Añade formas, colócalas y guárdalas como pieza.', 'Las piezas pueden ser rompibles o no, y tener variantes.', 'Para decorar una pieza añade shapes (+ Caja, + Cilindro…): cada una puede tener su propio material, textura (o una imagen tuya) y color, por ejemplo el pasamanos de metal de una barandilla de madera. Los cutters también las recortan.'] },
  { id: 'ed-characters', group: 'Editores', icon: '🧍', title: 'Personajes', tab: 'characters',
    intro: 'Tu protagonista, los vecinos y los enemigos: su aspecto, su modelo 3D, sus animaciones y cómo se mueven.',
    steps: ['Crea un personaje y elige su modelo (o usa el muñeco por defecto).', 'Asigna las animaciones de andar, correr, saltar…', 'Marca cuál es el jugador.'] },
  { id: 'ed-equipment', group: 'Editores', icon: '⚔️', title: 'Equipo', tab: 'equipment',
    intro: 'Armas, herramientas, comida y cualquier objeto que se pueda coger y usar.', steps: ['Crea el objeto, ponle modelo y estadísticas (daño, curación…).', 'Con un micro-código decides qué pasa al usarlo.'] },
  { id: 'ed-vehicles', group: 'Editores', icon: '🚗', title: 'Vehículos', tab: 'vehicles',
    intro: 'Coches, barcos, helicópteros y aviones: velocidad, asientos, luces y cómo se conducen.', steps: ['Elige el tipo y el modelo.', 'Ajusta velocidad, giro y asientos; pruébalo con el personaje de prueba.'] },
  { id: 'ed-models', group: 'Editores', icon: '📦', title: 'Modelos 3D', tab: 'models',
    intro: 'Importa modelos 3D (GLB, FBX, OBJ, ZIP) o búscalos en bibliotecas gratuitas. Aquí también se les ponen huesos y animaciones.',
    steps: ['Importa el archivo o búscalo en la biblioteca.', 'Ajusta tamaño y orientación.', 'Para animarlo: pestaña «Huesos» → coloca los puntos → Generar esqueleto, y luego añade animaciones de Mixamo.', '«Zonas dinámicas» hace que la ropa y el pelo se muevan como tela.'],
    tips: ['Guarda un modelo con todos sus ajustes como <b>.egdo</b> para usarlo en otros proyectos.', 'Al importar, el modelo se guarda como GLB optimizado (el formato que mejor maneja el motor) y los huesos de los personajes toman los nombres de Mixamo, para que cualquier animación encaje.', '🎞 Biblioteca de animaciones: animaciones que pueden usar todos tus personajes. Arrastra FBX (por ejemplo de Mixamo), descarga packs gratis o abre Mixamo dentro de EGD: lo que descargues entra solo. Cada una se ve en GIF.', '🧍 Exportar para Mixamo: un ZIP con el modelo y sus texturas para subirlo a mixamo.com y que le ponga huesos y animaciones.'] },
  { id: 'ed-scripts', group: 'Editores', icon: '⚡', title: 'Micro-códigos', tab: 'scripts',
    intro: 'Pequeños comportamientos para los objetos: «al tocarlo», «cada segundo», «al pulsar E»… No hace falta saber programar: hay plantillas.',
    steps: ['Elige una plantilla (moneda, puerta, trampa, plataforma que se mueve…).', 'Cambia sus valores en los campos de la derecha.', 'Asígnalo a un objeto desde la Escena (Inspector → Micro-códigos).'],
    tips: ['Si un micro-código tiene un error, Ctrl+Shift+P te lo dice y te lleva a él.'] },
  { id: 'ed-story', group: 'Editores', icon: '🎬', title: 'Historia', tab: 'story',
    intro: 'Misiones, diálogos, cinemáticas y gatillos (cosas que pasan cuando entras en una zona o hablas con alguien).',
    steps: ['Modo visual: cajas que se unen con flechas, sin escribir nada.', 'Modo nodos para lo más avanzado, y modo código si quieres escribirlo.', 'Las cinemáticas se hacen con pistas en una línea de tiempo.'] },
  { id: 'ed-ui', group: 'Editores', icon: '🖼️', title: 'Interfaz', tab: 'ui',
    intro: 'Lo que se ve encima del juego: vida, puntos, menús, pantalla de carga y botones táctiles para móvil.', steps: ['Arrastra elementos a la pantalla.', 'Une cada elemento a un valor del juego (vida, monedas…).'] },
  { id: 'ed-audio', group: 'Editores', icon: '🎵', title: 'Audio', tab: 'audio',
    intro: 'Música y efectos de sonido: importa los tuyos o usa los automáticos del juego.', steps: ['Importa música o sonidos (MP3, OGG, WAV).', 'Elige la música de fondo y los sonidos de pasos, saltos, golpes…'] },

  // --- Conceptos
  { id: 'glossary', group: 'Conceptos', icon: '📖', title: 'Palabras que verás',
    intro: 'Un pequeño diccionario del editor:',
    steps: [
      '<b>Proyecto (.egdg)</b>: tu juego entero.',
      '<b>Escena</b>: todo lo colocado en el mundo.',
      '<b>Objeto / entidad</b>: cada cosa que hay en la escena.',
      '<b>Micro-código</b>: un comportamiento pequeño que le das a un objeto.',
      '<b>Física</b>: «Estático» no se mueve nunca; «Dinámico» cae, rueda y se puede empujar.',
      '<b>Colisión</b>: si algo se puede atravesar o no.',
      '<b>Huesos / esqueleto</b>: lo que permite animar un modelo 3D.',
      '<b>Animación</b>: un movimiento (andar, saltar…). Mixamo tiene miles gratis.',
      '<b>Gatillo</b>: una zona o momento que dispara algo de la historia.',
      '<b>Cinemática</b>: una escena de película dentro del juego.',
      '<b>.egdo</b>: un modelo con todos sus ajustes, para llevarlo a otro proyecto.',
    ] },
  { id: 'quality', group: 'Conceptos', icon: '🖥', title: 'Calidad gráfica y rendimiento',
    intro: 'Si el juego va lento o quieres que se vea mejor:',
    steps: ['Botón 🖥 Gráficos: elige Mínima…Ultra o ajusta cada opción.', '<b>F3</b> enseña los FPS y lo que cuesta dibujar la escena.', 'Muchos objetos iguales: usa piezas modulares o duplica (cuestan menos que muchos modelos distintos).', '«Luz y reflejos del cielo» hace que los materiales brillantes reflejen el cielo.', '«Dibujo por lotes» junta las piezas iguales para dibujarlas de una vez.', '«Versiones simplificadas lejos (LOD)»: los modelos con muchos detalles se dibujan más sencillos cuando están lejos y casi no se nota. «Equilibrado» va bien casi siempre.', '«Tamaño máximo de texturas»: las texturas más grandes se reducen al cargar los modelos. 2048 px va bien en PC; en móviles usa 1024. Se aplica al abrir el proyecto o el juego.', 'En 🧍 Modelos, «⚡ Optimizar modelo» hace los GLB mucho más pequeños (texturas WebP y geometría comprimida). Al compilar el juego se hace solo.'] },

  // --- Preguntas
  { id: 'faq', group: 'Preguntas frecuentes', icon: '💬', title: 'Preguntas frecuentes',
    intro: 'Lo que más se pregunta:',
    steps: [
      '<b>¿Necesito saber programar?</b> No. Plantillas, modo visual y el Agente IA. El código es opcional.',
      '<b>¿Mi modelo sale tumbado o enorme?</b> Modelos → Orientación y Tamaño.',
      '<b>¿Mi personaje no se anima?</b> Necesita huesos (pestaña Huesos) y animaciones asignadas.',
      '<b>¿Cómo lo paso al móvil?</b> 🐙 GitHub compila Android y PC por ti.',
      '<b>¿Se pierde algo si se cierra?</b> Hay autoguardado y copias de seguridad al guardar.',
      '<b>¿La IA cuesta dinero?</b> Depende del proveedor: Gemini tiene nivel gratuito, Local (Ollama) es gratis.',
    ] },
  { id: 'keys', group: 'Preguntas frecuentes', icon: '⌨', title: 'Atajos de teclado',
    intro: 'Los más útiles:',
    steps: ['<b>Ctrl+K</b>: buscar cualquier cosa', '<b>Ctrl+S</b>: guardar', '<b>Ctrl+Z / Ctrl+Y</b>: deshacer / rehacer', '<b>F5</b>: jugar', '<b>F1</b>: esta ayuda', '<b>F3</b>: rendimiento', '<b>Ctrl+Shift+P</b>: problemas del proyecto', '<b>W / E / R</b>: mover / rotar / escalar · <b>F</b>: enfocar · <b>Ctrl+D</b>: duplicar · <b>Supr</b>: borrar'] },
];

// ---------------------------------------------------------------------------
// Centro de ayuda
// ---------------------------------------------------------------------------
let helpOpen = null;
export function openHelp(app, articleId = 'start') {
  if (helpOpen) { helpOpen.show(articleId); return; }
  const search = el('input', { type: 'search', class: 'hc-search', placeholder: 'Buscar en la ayuda… (p. ej. «animar», «agua», «móvil»)' });
  const nav = el('div', { class: 'hc-nav' });
  const body = el('div', { class: 'hc-body' });
  const box = el('div', { class: 'hc-box', role: 'dialog', 'aria-label': 'Centro de ayuda' },
    el('div', { class: 'hc-head' }, el('b', {}, '❓ Centro de ayuda'), search, el('button', { class: 'pw-x', title: 'Cerrar (Esc)', onclick: () => close() }, '✕')),
    el('div', { class: 'hc-main' }, nav, body));
  const wrap = el('div', { class: 'cp-wrap hc-wrap' }, box);
  let current = articleId;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); helpOpen = null; };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };

  const paintNav = () => {
    const q = norm(search.value.trim());
    nav.innerHTML = '';
    let group = '';
    const list = ARTICLES.filter((a) => !q || norm([a.title, a.intro, ...(a.steps || []), ...(a.tips || [])].join(' ').replace(/<[^>]+>/g, '')).includes(q));
    for (const a of list) {
      if (a.group !== group) { group = a.group; nav.append(el('div', { class: 'hc-group' }, group)); }
      nav.append(el('button', { class: 'hc-link' + (a.id === current ? ' on' : ''), onclick: () => show(a.id) }, `${a.icon} ${a.title}`));
    }
    if (!list.length) nav.append(el('div', { class: 'hc-none' }, 'No hay nada con esas palabras.'));
    if (q && list.length && !list.some((a) => a.id === current)) show(list[0].id, false);
  };
  const show = (id, repaint = true) => {
    const a = ARTICLES.find((x) => x.id === id) || ARTICLES[0];
    current = a.id;
    body.innerHTML = '';
    body.append(el('h2', {}, `${a.icon} ${a.title}`));
    const p = el('p', { class: 'hc-intro' }); p.innerHTML = a.intro; body.append(p);
    if (a.steps?.length) {
      const ol = el(a.id === 'start' ? 'ol' : 'ul', { class: 'hc-steps' });
      for (const s of a.steps) { const li = el('li'); li.innerHTML = s; ol.append(li); }
      body.append(ol);
    }
    for (const t of a.tips || []) { const d = el('div', { class: 'hc-tip' }); d.innerHTML = '💡 ' + t; body.append(d); }
    const actions = el('div', { class: 'btn-row', style: { marginTop: '14px' } });
    if (a.tab) actions.append(el('button', { class: 'btn primary', onclick: () => { close(); app.switchTab(a.tab); } }, `Abrir ${a.title}`));
    if (a.id === 'start') actions.append(el('button', { class: 'btn primary', onclick: () => { close(); startOnboarding(app, true); } }, '✅ Hacer la guía paso a paso'));
    body.append(actions);
    body.scrollTop = 0;
    if (repaint) paintNav();
  };
  search.addEventListener('input', () => paintNav());
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  helpOpen = { show };
  show(current);
  setTimeout(() => search.focus(), 30);
}

// ---------------------------------------------------------------------------
// Primeros pasos: lista que se va marcando sola mientras haces cada cosa
// ---------------------------------------------------------------------------
const OB_KEY = 'egd-onboarding';
const loadOB = () => { try { return JSON.parse(localStorage.getItem(OB_KEY) || 'null'); } catch { return null; } };
const saveOB = (o) => { try { localStorage.setItem(OB_KEY, JSON.stringify(o)); } catch { /* nada */ } };

const STEPS = [
  { id: 'world', icon: '🗺️', text: 'Cambia el terreno en el editor Mundo', tab: 'world', hint: 'Elige «Altura» y pinta sobre el suelo para subirlo.' },
  { id: 'scene', icon: '🧊', text: 'Añade un objeto en la Escena', tab: 'scene', hint: 'A la izquierda, elige una primitiva o un objeto: aparece delante.' },
  { id: 'play', icon: '▶', text: 'Prueba tu juego con ▶ Jugar (F5)', hint: 'Muévete con WASD; Escape para volver.' },
  { id: 'character', icon: '🧍', text: 'Mira tu personaje en Personajes', tab: 'characters', hint: 'Ahí cambias su aspecto y sus animaciones.' },
  { id: 'script', icon: '⚡', text: 'Dale un micro-código a un objeto', tab: 'scripts', hint: 'Elige una plantilla y asígnala desde el Inspector de la Escena.' },
  { id: 'ai', icon: '🤖', text: 'Configura la IA (opcional)', hint: 'Botón ⚙ Configurar IA: elige proveedor y pega tu clave.', action: () => document.getElementById('btn-ai')?.click() },
  { id: 'save', icon: '💾', text: 'Guarda tu proyecto (Ctrl+S)', hint: 'Se guarda como .egdg y aparece en Abrir con su miniatura.' },
];

const fingerprint = (app) => {
  const P = app.project || {};
  return {
    worldLen: JSON.stringify(P.world || {}).length,
    entities: (P.entities || []).length,
    scripts: (P.scripts || []).length,
    attached: (P.entities || []).reduce((n, e) => n + (e.scripts?.length || 0), 0),
  };
};

let ob = null;
export function startOnboarding(app, force = false) {
  let st = loadOB();
  if (!force && st?.closed) return;
  if (!st || force) st = { done: {}, base: fingerprint(app), visited: {}, closed: false, min: false };
  st.closed = false;
  saveOB(st);
  ob?.remove();
  const card = el('div', { class: 'ob-card' });
  ob = card;
  document.body.append(card);

  const mark = (id) => { if (!st.done[id]) { st.done[id] = true; saveOB(st); paint(true); } };
  // detecta lo que vas haciendo
  const tick = () => {
    if (!document.body.contains(card)) return;
    // mientras se juega no estorba
    card.style.display = app.playing ? 'none' : '';
    const f = fingerprint(app);
    if (st.visited.world && f.worldLen !== st.base.worldLen) mark('world');
    if (f.entities > st.base.entities) mark('scene');
    if (st.visited.characters) mark('character');
    if (f.attached > st.base.attached || f.scripts > st.base.scripts) mark('script');
    if (aiConfigured()) mark('ai');
    if (app.playing) mark('play');
    if (app.filePath && !app.dirty && st.visited.saved) mark('save');
    if (app.currentName && !st.visited[app.currentName]) { st.visited[app.currentName] = true; saveOB(st); }
  };
  const iv = setInterval(tick, 1200);
  // se apunta cuando guardas (una sola vez aunque se vuelva a abrir la guía)
  if (!app._saveOrig) {
    app._saveOrig = app.save.bind(app);
    app.save = async (...a) => { const r = await app._saveOrig(...a); app._obSaved?.(); return r; };
  }
  app._obSaved = () => { st.visited.saved = true; saveOB(st); tick(); };

  const paint = (celebrate = false) => {
    const n = STEPS.filter((s) => st.done[s.id]).length;
    card.innerHTML = '';
    card.classList.toggle('min', !!st.min);
    const head = el('div', { class: 'ob-head', onclick: () => { st.min = !st.min; saveOB(st); paint(); } },
      el('b', {}, n === STEPS.length ? '🎉 ¡Primeros pasos completados!' : `✅ Primeros pasos · ${n}/${STEPS.length}`),
      el('div', { class: 'ob-bar' }, el('div', { style: { width: (n / STEPS.length * 100) + '%' } })),
      el('span', { class: 'ob-min', title: st.min ? 'Desplegar' : 'Recoger' }, st.min ? '▴' : '▾'));
    card.append(head);
    if (st.min) return;
    for (const s of STEPS) {
      const done = !!st.done[s.id];
      card.append(el('div', { class: 'ob-step' + (done ? ' done' : '') },
        el('span', { class: 'ob-check' }, done ? '✓' : s.icon),
        el('div', { class: 'ob-tx' }, el('span', {}, s.text), done ? null : el('small', {}, s.hint)),
        done ? null : el('button', { class: 'btn small', onclick: () => { if (s.action) s.action(); else if (s.tab) app.switchTab(s.tab); else if (s.id === 'play') app.play(); else if (s.id === 'save') app.save(false); } }, s.tab ? 'Ir' : 'Hacer')));
    }
    card.append(el('div', { class: 'ob-foot' },
      el('button', { class: 'btn small', onclick: () => openHelp(app, 'start') }, '❓ Ayuda'),
      el('button', { class: 'btn small', onclick: () => { st.closed = true; saveOB(st); clearInterval(iv); card.remove(); app._obSaved = null; } }, n === STEPS.length ? 'Cerrar' : 'Ya sé usarlo')));
    if (celebrate) { card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop'); }
  };
  paint();
  tick();
}

// la primera vez que se abre el editor sale la guía (se puede cerrar y volver a abrir desde la ayuda)
export function maybeStartOnboarding(app) {
  const st = loadOB();
  if (!st) setTimeout(() => startOnboarding(app), 1500);
  else if (!st.closed) setTimeout(() => startOnboarding(app), 1500);
}
