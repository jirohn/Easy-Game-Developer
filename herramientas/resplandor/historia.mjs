// Historia de El Resplandor: 5 noches, misiones, 17 cinemáticas y gatillos (project.story)
//
// Flujo:  cinemática de la noche → juego (el Director cuenta el tiempo) → nocheCompletada →
//         cinemática del amanecer → siguiente capítulo.  Cada puzle tiene su propia cinemática.
//         Morir (cordura a cero) también tiene cinemática: atrapada por Jack o locura.
// Las misiones usan marcas (flags): si haces un puzle antes de tiempo, el objetivo ya sale cumplido.
const say = (speaker, text, o = {}) => ({ type: 'say', speaker, text, ...o });
const cam = (from, look, o = {}) => ({ type: 'camera', from, look, duration: 0, ...o });
const mover = (to, look, duration, o = {}) => ({ type: 'camera', to, look, duration, wait: false, ...o });
const negro = (d = 0) => ({ type: 'fade', to: 1, duration: d, color: '#000000' });
const abrirNegro = (d = 1.2) => ({ type: 'fade', to: 0, duration: d, wait: false, color: '#000000' });
const accion = (...actions) => ({ type: 'action', actions });
const cine = (id, name, steps, o = {}) => ({ id, name, skippable: true, once: true, letterbox: true, lockPlayer: true, steps, ...o });

const LOGROS = Object.fromEntries(['llegada', 'espejo', 'llave', 'frigo', 'banera', 'maquina', 'radio', 'hacha', 'respira', 'respiro', 'cordura', 'noche5'].map((k) => ['logro_' + k, false]));

const amanecer = (n, lineas) => cine('cin_amanecer' + n, 'Amanecer ' + n, [
  negro(1.2),
  { type: 'sound', name: 'Trueno', volume: 0.3 },
  { type: 'title', text: 'Amanece', sub: `La noche ${n} ha terminado`, duration: 3 },
  ...lineas.map(([who, txt]) => say(who, txt)),
  { type: 'wait', duration: 0.4 },
], { keepFade: true, letterbox: true });

export const STORY = {
  enabled: true,
  startChapter: 'noche1',
  autosave: true,
  showTracker: false,
  stealth: { enabled: true, walk: 4, run: 15, shot: 45, melee: 6, meter: false },
  flags: {
    ...LOGROS,
    registroLeido: false, diario237: false, espejoLeido: false, susto237: false, llaveCogida: false,
    manivelaCogida: false, frigoAbierto: false, valvulaCogida: false, suiteAbierta: false,
    baneraAbierta: false, maquinaEscrita: false, radioSintonizada: false, finalListo: false,
    ascensorLlego: false, escapada: false, muerto: false, gemelasVistas: false,
  },
  relations: {},

  // ---------------- Capítulos (una noche cada uno) ----------------
  chapters: [
    { id: 'noche1', name: 'Noche 1 · La llegada', title: false, onStart: [{ do: 'cinematic', id: 'cin_intro' }] },
    { id: 'noche2', name: 'Noche 2 · La 237', title: false, onStart: [
      { do: 'message', target: 'Puerta de la 237', msg: 'desbloquear' },
      { do: 'cinematic', id: 'cin_noche2' },
    ] },
    { id: 'noche3', name: 'Noche 3 · El frío', title: false, onStart: [
      { do: 'message', target: 'Puerta de la despensa', msg: 'desbloquear' },
      { do: 'cinematic', id: 'cin_noche3' },
    ] },
    { id: 'noche4', name: 'Noche 4 · La suite', title: false, onStart: [{ do: 'cinematic', id: 'cin_noche4' }] },
    { id: 'noche5', name: 'Noche 5 · Bajada', title: false, onStart: [{ do: 'cinematic', id: 'cin_noche5' }] },
  ],

  // ---------------- Misiones ----------------
  quests: [
    {
      id: 'q_noche1', name: 'Noche 1 · Orientarse', giver: 'Danny', chapter: 'noche1', autoStart: true, sequential: true,
      description: 'Wendy llega al Overlook. Hay que encontrar luz, hablar con Danny y aguantar hasta el amanecer.',
      objectives: [
        { id: 'linterna', type: 'condition', cond: { var: 'linterna', is: true }, text: '1/4 · Enciende la linterna (F)' },
        { id: 'walkie', type: 'condition', cond: { var: 'walkie', is: true }, text: '2/4 · Abre la walkie de Danny (R)' },
        { id: 'registro', type: 'flag', target: 'registroLeido', text: '3/4 · Lee el registro del mostrador de recepción' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 1 }, text: '4/4 · Sobrevive hasta el amanecer' },
      ],
      reward: {},
    },
    {
      id: 'q_noche2', name: 'Noche 2 · La 237', giver: 'Danny', chapter: 'noche2', autoStart: true, sequential: true,
      description: 'La habitación que no existe se ha abierto. El espejo del baño guarda la llave maestra.',
      objectives: [
        { id: 'entrar', type: 'condition', cond: { any: [{ flag: 'diario237' }, { flag: 'susto237' }] }, text: '1/4 · Entra en la 237 (pasillo, lado norte) y lee el diario' },
        { id: 'espejo', type: 'flag', target: 'susto237', text: '2/4 · Mira el espejo del baño de la 237' },
        { id: 'llave', type: 'flag', target: 'llaveCogida', text: '3/4 · Mira otra vez y coge la llave maestra' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 2 }, text: '4/4 · Sobrevive hasta el amanecer' },
      ],
      reward: {},
    },
    {
      id: 'q_noche3', name: 'Noche 3 · El frío', giver: 'Danny', chapter: 'noche3', autoStart: true, sequential: true,
      description: 'La despensa se ha desatrancado. La cámara frigorífica guarda la válvula de la bañera.',
      objectives: [
        { id: 'manivela', type: 'condition', cond: { any: [{ flag: 'manivelaCogida' }, { flag: 'frigoAbierto' }] }, text: '1/4 · Coge la manivela de la despensa (junto a la cocina)' },
        { id: 'frigo', type: 'flag', target: 'frigoAbierto', text: '2/4 · Rompe el candado de la cámara con la manivela' },
        { id: 'valvula', type: 'flag', target: 'valvulaCogida', text: '3/4 · Coge la válvula del fondo de la cámara' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 3 }, text: '4/4 · Sobrevive hasta el amanecer' },
      ],
      reward: {},
    },
    {
      id: 'q_noche4', name: 'Noche 4 · La suite', giver: 'Danny', chapter: 'noche4', autoStart: true, sequential: true,
      description: 'La llave maestra abre la suite. La bañera y la máquina de escribir de Jack esconden la cinta.',
      objectives: [
        { id: 'suite', type: 'flag', target: 'suiteAbierta', text: '1/4 · Abre la suite con la llave maestra (final del pasillo)' },
        { id: 'banera', type: 'flag', target: 'baneraAbierta', text: '2/4 · Pon la válvula en la bañera de la suite' },
        { id: 'maquina', type: 'flag', target: 'maquinaEscrita', text: '3/4 · Escribe la página en la máquina del despacho' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 4 }, text: '4/4 · Sobrevive hasta el amanecer' },
      ],
      reward: {},
    },
    {
      id: 'q_noche5', name: 'Noche 5 · La bajada', giver: 'Danny', chapter: 'noche5', autoStart: true, sequential: true,
      description: 'Pon la cinta de Danny en la radio, aguanta hasta que llegue el ascensor y baja.',
      objectives: [
        { id: 'radio', type: 'flag', target: 'radioSintonizada', text: '1/3 · Pon la cinta en la radio del Gran Salón' },
        { id: 'resiste', type: 'flag', target: 'ascensorLlego', text: '2/3 · Aguanta hasta que llegue el ascensor' },
        { id: 'escape', type: 'flag', target: 'escapada', text: '3/3 · ¡Entra en el ascensor del extremo este!' },
      ],
      reward: {},
    },
  ],

  // ---------------- Cinemáticas ----------------
  cinematics: [
    cine('cin_intro', 'Llegada al Overlook', [
      negro(0),
      { type: 'music', name: 'b_m_misterio' },
      { type: 'actor', target: 'player', teleport: [-11, 0.05, -4.6] },
      { type: 'actor', target: 'Jack', teleport: [14, 0, 2] },
      cam([2, 7, 34], [-8, 2, 12]),
      abrirNegro(2.5),
      { type: 'title', text: 'EL RESPLANDOR', sub: 'Overlook Hotel · cinco noches', duration: 4.5, wait: false },
      mover([-8, 2.4, 19], [-10, 1.8, 12], 10),
      { type: 'sound', name: 'Trueno', volume: 0.4 },
      say('Danny', 'Mamá, la nieve ha cortado la carretera. Ya no podemos irnos.'),
      say('Wendy', 'Lo sé, cariño. Aguantaremos. Solo hasta que pase la tormenta.'),
      negro(0.8),
      cam([-5.4, 2.2, -1.4], [-12, 1, -8]),
      abrirNegro(1),
      mover([-6.5, 1.8, -3.2], [-14, 0.8, -8], 7),
      say('Danny', 'En el salón hay luz y fuego. Ahí la cabeza piensa mejor.'),
      say('Wendy', 'Tu padre lleva tres días sin salir del despacho. Escribiendo.'),
      negro(0.6),
      cam([3, 1.6, 2.6], [14, 1.5, 2]),
      abrirNegro(0.8),
      { type: 'actor', target: 'Jack', moveTo: [9, 0, 2], speed: 1.1, wait: false },
      { type: 'sound', name: 'Paso', volume: 0.7 },
      say('Danny', 'Ya no es papá, mamá. El hotel le habla. Y ahora quiere hablar contigo.'),
      { type: 'shake', strength: 0.06, duration: 0.6, wait: false },
      say('Danny', 'No dejes que te vea a oscuras. Y si oyes el hacha… escóndete y no respires.'),
      negro(0.8),
      { type: 'actor', target: 'Jack', teleport: [12, 0, 2] },
      { type: 'title', text: 'Primera noche', sub: 'El Overlook te reconoce', duration: 2.8 },
      abrirNegro(1.2),
    ]),

    cine('cin_jack', 'Te ha visto', [
      cam({ at: 'player', offset: [0, 2.1, 0] }, { at: 'Jack', offset: [0, 1.6, 0] }),
      { type: 'shake', strength: 0.12, duration: 0.8, wait: false },
      { type: 'sound', name: 'Daño', volume: 0.6 },
      mover({ at: 'player', offset: [0, 1.9, 0] }, { at: 'Jack', offset: [0, 1.7, 0] }, 2.2),
      say('Jack', 'Wendy… ¿dónde te habías metido? Ven. Solo quiero hablar.'),
      say('Danny', '¡Corre, mamá! ¡Cierra puertas detrás de ti!'),
    ], { letterbox: true }),

    cine('cin_puerta', 'El hacha', [
      cam({ at: 'Jack', offset: [2.2, 1.9, 2.2] }, { at: 'Jack', offset: [0, 1.4, 0] }),
      { type: 'sound', name: 'Romper', volume: 0.9 },
      { type: 'shake', strength: 0.18, duration: 0.7, wait: false },
      say('Jack', 'Toc, toc. ¿Hay alguien en casa?'),
      say('Danny', 'Las puertas ya no le paran. Escóndete antes de que te vea.'),
    ]),

    amanecer(1, [['Danny', 'Una noche menos, mamá. Pero esta casa no duerme.'], ['Wendy', 'Mañana encontraremos una salida. Te lo prometo.']]),
    cine('cin_noche2', 'La 237', [
      negro(0),
      cam([1.5, 1.6, 3.2], [6, 1.3, 0.2]),
      abrirNegro(1.5),
      { type: 'title', text: 'Segunda noche', sub: 'La habitación que no existe', duration: 3, wait: false },
      { type: 'sound', name: 'Golpe', volume: 0.6 },
      { type: 'wait', duration: 0.7 },
      { type: 'sound', name: 'Golpe', volume: 0.7 },
      { type: 'wait', duration: 0.5 },
      { type: 'sound', name: 'Puerta', volume: 0.6 },
      mover([4, 1.5, 1.4], [6, 1.2, 0], 4),
      accion({ do: 'message', target: 'Puerta de la 237', msg: 'desbloquear' }),
      say('Wendy', 'La 237… estaba cerrada. Ahora el pomo gira solo.'),
      say('Danny', 'Hay algo en el baño de esa habitación, mamá. En el espejo. No te asustes.'),
    ]),

    cine('cin_237', 'REDRUM', [
      accion({ do: 'message', target: 'Fluorescente de la 237', msg: 'apagar', data: { segs: 1.2 } }),
      cam([5.4, 1.6, -9.3], [7.84, 1.5, -10.5]),
      mover([6.7, 1.55, -10.15], [7.84, 1.55, -10.5], 5),
      { type: 'sound', name: 'Alarma', volume: 0.45 },
      { type: 'shake', strength: 0.1, duration: 0.6, wait: false },
      say('Voz del espejo', '¿Quieres jugar con nosotros, Wendy? Para siempre…'),
      { type: 'title', text: 'REDRUM', sub: 'Las letras se leen al revés en el cristal', duration: 3.2 },
      say('Wendy', 'No es real. No es real. La 237 no existe.'),
      say('Wendy', 'Detrás del cristal… hay algo metálico.'),
    ], { onEnd: [{ do: 'toast', text: 'Mira el espejo otra vez (E) para coger lo que hay detrás.', secs: 4 }] }),

    cine('cin_gemelas', 'Las gemelas', [
      cam({ at: 'Gemela 1', offset: [0, 1.35, 2.8] }, { at: 'Gemela 1', offset: [0, 1.05, 0] }),
      { type: 'sound', name: 'Alarma', volume: 0.26 },
      { type: 'shake', strength: 0.05, duration: 0.8, wait: false },
      say('Gemelas', 'Ven a jugar con nosotras, Wendy… para siempre… y siempre… y siempre.', { duration: 3.6 }),
      { type: 'fade', to: 1, duration: 0.4, color: '#140000' },
      { type: 'title', text: 'LAS GEMELAS', sub: 'Se quedaron en el pasillo', duration: 2.4 },
      abrirNegro(0.5),
    ], { letterbox: true }),

    amanecer(2, [['Danny', 'Esa llave abre la habitación grande del final. La de papá.'], ['Wendy', 'Todavía no. Primero hay que encontrar cómo salir.']]),
    cine('cin_noche3', 'El frío', [
      negro(0),
      cam([0.5, 2.1, 5], [4.5, 1.2, 10]),
      abrirNegro(1.5),
      { type: 'title', text: 'Tercera noche', sub: 'El frío', duration: 3, wait: false },
      { type: 'sound', name: 'Trueno', volume: 0.35 },
      mover([1.8, 1.7, 7.5], [4.5, 1.1, 10], 5),
      accion({ do: 'message', target: 'Puerta de la despensa', msg: 'desbloquear' }),
      { type: 'sound', name: 'Puerta', volume: 0.5 },
      say('Wendy', 'La despensa se ha desatrancado sola. Y la cámara frigorífica tiene un candado nuevo.'),
      say('Danny', 'Ahí dentro guardaron algo para la bañera, mamá. Lleva la linterna: la despensa está a oscuras.'),
    ]),

    cine('cin_frigo', 'La cámara fría', [
      cam([9.3, 1.7, 6.2], [12, 1, 8]),
      mover([10.8, 1.75, 8.6], [15.2, 1.0, 10.4], 5),
      { type: 'sound', name: 'Puerta', volume: 0.7 },
      say('Wendy', 'Un frío que corta la respiración… Hay escarcha en todo.'),
      say('Wendy', 'En el estante del fondo brilla algo de latón.'),
    ]),

    amanecer(3, [['Danny', 'Papá no ha dormido. Le oigo hablar con alguien en el salón de baile.'], ['Wendy', 'Tengo la válvula. Esta noche, la suite.']]),
    cine('cin_noche4', 'La suite', [
      negro(0),
      cam([5.2, 1.6, 3.2], [10, 1.3, 0]),
      { type: 'actor', target: 'Jack', teleport: [14, 0, 2] },
      abrirNegro(1.5),
      { type: 'title', text: 'Cuarta noche', sub: 'La suite', duration: 3, wait: false },
      { type: 'actor', target: 'Jack', moveTo: [3, 0, 2], speed: 1.3, wait: false },
      mover([6, 1.6, 3.4], { at: 'Jack', offset: [0, 1.5, 0] }, 6),
      say('Jack', 'Esta noche no hay prisa, Wendy. Tenemos todo el invierno.'),
      say('Danny', 'La suite está al final. La llave del espejo la abre. La bañera y la máquina de escribir de papá… ahí está la respuesta.'),
      negro(0.6),
      { type: 'actor', target: 'Jack', teleport: [-14, 0, 2] },
      abrirNegro(0.8),
    ]),

    cine('cin_banera', 'El agua roja', [
      cam([12.4, 1.7, -9.2], [15.25, 0.55, -10]),
      { type: 'sound', name: 'Chapuzón', volume: 0.6 },
      mover([14.2, 1.45, -9.4], [15.25, 0.5, -10], 4),
      { type: 'shake', strength: 0.05, duration: 0.8, wait: false },
      say('Wendy', 'El agua sale roja… y sube, sube…'),
      say('Wendy', 'Una página flotando. Es mi letra. Lo que nunca me atreví a decirle.'),
      say('Danny', 'Escríbela en su máquina, mamá. Él solo escucha lo que está escrito.'),
    ]),

    cine('cin_maquina', 'Otra frase', [
      cam([-2.5, 1.55, -7.8], [-0.75, 0.9, -9]),
      mover([-1.7, 1.25, -8.5], [-0.75, 0.9, -9], 4),
      { type: 'sound', name: 'Golpe', volume: 0.4 },
      { type: 'wait', duration: 0.25 },
      { type: 'sound', name: 'Golpe', volume: 0.4 },
      { type: 'wait', duration: 0.2 },
      { type: 'sound', name: 'Golpe', volume: 0.4 },
      say('Máquina de escribir', 'NO TODO FUNCIONA. PERO NO TODO ESTÁ PERDIDO.'),
      { type: 'sound', name: 'Puerta', volume: 0.5 },
      say('Wendy', 'El cajón del escritorio se ha abierto solo… Una cinta. Pone «Danny».'),
    ]),

    amanecer(4, [['Danny', 'Mañana es la última noche. Pon mi cinta en la radio del salón.'], ['Wendy', 'Aguanta un poco más, cielo. Ya casi estamos.']]),
    cine('cin_noche5', 'La bajada', [
      negro(0),
      cam([7, 1.7, 2.6], [16, 1.3, 2]),
      abrirNegro(1.5),
      { type: 'title', text: 'Última noche', sub: 'El ascensor baja solo', duration: 3, wait: false },
      mover([11.5, 1.6, 2.4], [16, 1.2, 2], 6),
      { type: 'sound', name: 'Trueno', volume: 0.35 },
      say('Danny', 'Es el ascensor del final del pasillo. Solo baja. Nunca vuelve a subir.'),
      say('Wendy', 'Entonces hoy bajamos. Pase lo que pase.'),
    ], { onEnd: [{ do: 'music', name: 'b_m_misterio' }] }),

    cine('cin_radio', 'Ksssh… mamá', [
      cam([-9.6, 1.6, -2.8], [-7.5, 1.2, -0.95]),
      mover([-8.4, 1.45, -2.0], [-7.5, 1.25, -0.95], 4),
      { type: 'sound', name: 'Clic de menú', volume: 0.6 },
      say('Danny (cinta)', 'Ksssh… mamá, si oyes esto… el ascensor del final del pasillo baja cuando termina la última noche.'),
      say('Danny (cinta)', 'Aguanta hasta entonces. Luego corre y no mires atrás. Ksssh…'),
      negro(0.5),
      cam([9, 1.6, 2.6], [16, 1.3, 2]),
      abrirNegro(0.6),
      { type: 'sound', name: 'Alarma', volume: 0.25 },
      say('Wendy', 'Se oye la cabina moviéndose… Solo hay que llegar al final de la noche.'),
    ]),

    cine('cin_ascensor_llega', 'El ascensor', [
      cam([9.5, 1.6, 2.6], [16, 1.2, 2]),
      { type: 'sound', name: 'Alarma', volume: 0.45 },
      mover([12.5, 1.55, 2.2], [16.5, 1.2, 2], 4),
      say('Danny', '¡Mamá! ¡Está abierto! ¡Corre al final del pasillo!'),
      accion({ do: 'script', code: "const pl = api.player.position; const op = [[-14,2],[-10,-6],[-10,8],[0,8],[12,-4],[-2,-6]]; let best = op[0], bd = -1; for (const o of op) { const d = Math.hypot(o[0]-pl.x, o[1]-pl.z); if (d > bd) { bd = d; best = o; } } const j = api.find('Jack'); if (j) j.position.set(best[0], 0, best[1]);" }),
      negro(0.3),
      cam({ at: 'Jack', offset: [2.5, 1.9, 2.5] }, { at: 'Jack', offset: [0, 1.5, 0] }),
      abrirNegro(0.3),
      { type: 'shake', strength: 0.15, duration: 0.8, wait: false },
      { type: 'sound', name: 'Daño', volume: 0.8 },
      say('Jack', '¡WENDY! ¡Nadie se va de este hotel!'),
    ]),

    cine('cin_final', 'Bajada', [
      accion({ do: 'teleport', to: [17.3, 0.05, 2] }),
      cam([17.9, 1.6, 2], [12, 1.5, 2]),
      { type: 'actor', target: 'Jack', teleport: [6, 0, 2] },
      { type: 'actor', target: 'Jack', moveTo: [14.6, 0, 2], speed: 3.2, anim: 'run', wait: false },
      say('Danny', 'Ya estás dentro. Pulsa el botón, mamá. Abajo.'),
      accion({ do: 'message', target: 'Ascensor', msg: 'cerrar' }),
      { type: 'sound', name: 'Puerta', volume: 0.8 },
      { type: 'wait', duration: 1.4 },
      { type: 'sound', name: 'Golpe', volume: 1 },
      { type: 'shake', strength: 0.25, duration: 0.6, wait: false },
      say('Jack', '¡Wendy! ¡Abre! ¡Solo quería que nos quedáramos!'),
      negro(1.2),
      { type: 'shake', strength: 0.3, duration: 2.5, wait: false },
      { type: 'sound', name: 'Trueno', volume: 0.4 },
      say('Danny', 'Ya está, mamá. Abajo hay luz de día. Yo te espero allí.'),
      { type: 'title', text: 'EL RESPLANDOR', sub: 'Has sobrevivido a cinco noches en el Overlook', duration: 5 },
    ], { keepFade: true, onEnd: [{ do: 'win', text: 'Wendy y Danny bajan en el ascensor. El Overlook se queda con sus cinco noches… y con Jack.' }] }),

    cine('cin_atrapada', 'Te ha encontrado', [
      cam({ at: 'player', offset: [1.4, 1.8, 1.4] }, { at: 'Jack', offset: [0, 1.6, 0] }),
      { type: 'actor', target: 'Jack', anim: 'attack', once: true, look: 'player' },
      { type: 'shake', strength: 0.3, duration: 0.6, wait: false },
      { type: 'sound', name: 'Daño', volume: 1 },
      say('Jack', 'Ya está, Wendy. Ahora te quedas. Para siempre.', { duration: 2.6 }),
      { type: 'fade', to: 1, duration: 0.5, color: '#200000' },
      { type: 'title', text: 'Te ha encontrado', sub: 'El Overlook tiene una huésped más', duration: 3 },
    ], { skippable: false, once: false, keepFade: true, onEnd: [{ do: 'lose', text: 'Jack te ha alcanzado. Busca la luz, cierra puertas y escóndete sin respirar.' }] }),

    cine('cin_locura', 'La cordura se rompe', [
      { type: 'orbit', around: 'player', radius: 2.4, height: 1.3, from: 0, to: 220, duration: 6.5, wait: false },
      { type: 'sound', name: 'Alarma', volume: 0.3 },
      say('Voces', 'Quédate… quédate… todos se quedan…', { duration: 2.4 }),
      say('Voces', 'La 237 te espera, Wendy.', { duration: 2.2 }),
      { type: 'fade', to: 1, duration: 1.2, color: '#000000' },
      { type: 'title', text: 'Tu mente se ha roto', sub: 'El hotel te ha hecho suya', duration: 3 },
    ], { skippable: false, once: false, keepFade: true, onEnd: [{ do: 'lose', text: 'Tu cordura llegó a cero. Quédate cerca de la luz y vuelve al fuego del salón para recuperarte.' }] }),
  ],

  // ---------------- Gatillos ----------------
  triggers: [
    ...[1, 2, 3, 4].map((n) => ({
      id: 't_n' + n, name: `Termina la noche ${n}`, on: 'nocheCompletada', conditions: [{ data: { noche: n } }],
      actions: [
        { do: 'cinematic', id: 'cin_amanecer' + n },
        { do: 'message', target: 'Director del Overlook', msg: 'reiniciar', data: { noche: n + 1 } },
        { do: 'chapter', id: 'noche' + (n + 1) },
      ],
    })),
    { id: 't_ascensor_llega', name: 'Llega el ascensor', on: 'ascensorLlega', actions: [{ do: 'cinematic', id: 'cin_ascensor_llega' }] },
    { id: 't_falta', name: 'Falta algo para salir', on: 'faltaAlgo', once: false, cooldown: 20, actions: [{ do: 'toast', text: 'El ascensor no baja: aún falta algún puzle (mira la walkie, R).', secs: 4 }] },
    { id: 't_jack_primera', name: 'Primera vez que Jack te ve', on: 'jackVisto', actions: [{ do: 'cinematic', id: 'cin_jack' }] },
    { id: 't_puerta_rota', name: 'Primera puerta rota', on: 'puertaRota', actions: [{ do: 'cinematic', id: 'cin_puerta' }] },
    { id: 't_hacha', name: 'Hachazo', on: 'jackHachazo', once: false, cooldown: 8, actions: [{ do: 'toast', text: '¡Jack está rompiendo una puerta!', secs: 2.5 }] },
    { id: 't_descubierto', name: 'Jack te ha descubierto', on: 'descubierto', once: false, cooldown: 10, actions: [{ do: 'sound', name: 'Alarma', volume: 0.5 }, { do: 'broadcast', msg: 'apagar', data: { segs: 0.8 } }] },
    { id: 't_golpe', name: 'Jack te alcanza', on: 'jackGolpe', once: false, cooldown: 1, actions: [{ do: 'toast', text: '¡Huye! Cada golpe te quita mucha cordura.', secs: 2 }] },
    { id: 't_susto', name: 'Susto en el espejo', on: 'susto237', actions: [{ do: 'sound', name: 'Daño', volume: 0.6 }] },
    { id: 't_zona237', name: 'Entras en la 237', on: 'enter', filter: { zone: 'Zona: Habitacion 237' }, actions: [{ do: 'toast', text: 'Habitación 237 · huele a agua estancada', secs: 3.5 }] },
    { id: 't_zona_despensa', name: 'Entras en la despensa', on: 'enter', filter: { zone: 'Zona: Despensa' }, actions: [{ do: 'toast', text: 'Despensa · aquí no llega ninguna luz', secs: 3 }] },
    { id: 't_zona_suite', name: 'Entras en la suite', on: 'enter', filter: { zone: 'Zona: Suite' }, actions: [{ do: 'toast', text: 'La suite de Jack · no hagas ruido', secs: 3 }] },
    { id: 't_zona_despacho', name: 'Entras en el despacho', on: 'enter', filter: { zone: 'Zona: Despacho' }, actions: [{ do: 'toast', text: 'Despacho de Jack · folios por todas partes', secs: 3 }] },
    { id: 't_capitulo', name: 'Cada noche empieza', on: 'chapterStart', once: false, actions: [{ do: 'sound', name: 'Trueno', volume: 0.35 }] },
    { id: 't_autosave', name: 'Autoguardado', on: 'timer', every: 120, once: false, conditions: [{ notFlag: 'muerto' }, { notFlag: 'escapada' }], actions: [{ do: 'save', toast: false }] },
  ],
};
