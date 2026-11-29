// Historia de El Resplandor: 5 noches, misiones, cinemáticas y gatillos (project.story)
const say = (speaker, text, o = {}) => ({ type: 'say', speaker, text, ...o });
const dlg = (speaker, lines, o = {}) => ({ do: 'dialog', speaker, lines: Array.isArray(lines) ? lines : [lines], ...o });
const FINAL_COND = [{ flag: 'baneraAbierta' }, { flag: 'maquinaEscrita' }, { flag: 'radioSintonizada' }];
const salidaLista = () => ({ do: 'if', cond: FINAL_COND, then: [
  { do: 'setFlag', flag: 'finalListo' },
  { do: 'toast', text: 'La salida está lista. Ve al ascensor del extremo este del pasillo.', secs: 5 },
  { do: 'mark', target: 'Ascensor', label: 'Salida' },
], else: [{ do: 'toast', text: 'Falta algo en la suite: el agua, la máquina o la radio.', secs: 4 }] });

const LOGROS = {
  logro_llegada: false, logro_espejo: false, logro_llave: false,
  logro_frigo: false, logro_banera: false, logro_maquina: false,
  logro_radio: false, logro_hacha: false, logro_respira: false,
  logro_respiro: false, logro_cordura: false, logro_noche5: false,
};

export const STORY = {
  enabled: true,
  startChapter: 'noche1',
  autosave: true,
  showTracker: true,
  stealth: { enabled: true, walk: 4, run: 15, shot: 45, melee: 6, meter: false },
  flags: {
    ...LOGROS,
    espejoLeido: false, susto237: false, frigoAbierto: false, baneraAbierta: false,
    maquinaEscrita: false, radioSintonizada: false, finalListo: false,
  },
  relations: {},

  chapters: [
    { id: 'noche1', name: 'Noche 1 · La llegada', title: 'Primera noche', subtitle: 'El Overlook te reconoce', onStart: [
      { do: 'cinematic', id: 'cin_intro' },
      { do: 'toast', text: 'Objetivo: sobrevive 150 s. Usa F para la linterna; la luz del salón te calma. R = walkie, I = pistas, Ctrl = respirar.', secs: 8, delay: 1 },
    ] },
    { id: 'noche2', name: 'Noche 2 · La 237', title: 'Segunda noche', subtitle: 'No existe habitación 237', onStart: [
      { do: 'setFlag', flag: 'noche2' },
      { do: 'toast', text: 'Algo golpea tras la puerta de la 237. No mires el espejo.', secs: 5 },
      { do: 'sound', name: 'Golpe' },
    ] },
    { id: 'noche3', name: 'Noche 3 · El frío', title: 'Tercera noche', subtitle: 'La cocina está helada', onStart: [
      { do: 'setFlag', flag: 'noche3' },
      { do: 'weather', preset: 'ventisca', secs: 6 },
      { do: 'toast', text: 'La cámara frigorífica se ha cerrado sola. Busca la manivela.', secs: 5 },
    ] },
    { id: 'noche4', name: 'Noche 4 · La suite', title: 'Cuarta noche', subtitle: 'El agua vuelve a subir', onStart: [
      { do: 'setFlag', flag: 'noche4' },
      { do: 'toast', text: 'La suite del final está al este. Jack ya sabe dónde estás.', secs: 5 },
      { do: 'sound', name: 'Alarma' },
    ] },
    { id: 'noche5', name: 'Noche 5 · Bajada', title: 'Última noche', subtitle: 'El ascensor baja solo', onStart: [
      { do: 'setFlag', flag: 'noche5' },
      { do: 'toast', text: 'Termina los tres puzles y baja en el ascensor.', secs: 6 },
      { do: 'music', name: 'b_m_misterio' },
    ] },
  ],

  quests: [
    {
      id: 'q_noche1', name: 'Noche 1 · Orientarse', giver: 'Danny', chapter: 'noche1', autoStart: true, sequential: true,
      description: 'Wendy debe sobrevivir su primera noche en el Overlook y abrir la walkie de Danny.',
      objectives: [
        { id: 'salon', type: 'event', event: 'enter', filter: { zone: 'Zona: Gran Salon' }, text: '1/3 · Llega al Gran Salón (luz cálida al oeste)' },
        { id: 'walkie', type: 'event', event: 'walkie', filter: { abierto: true }, text: '2/3 · Pulsa R para abrir la walkie de Danny' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 1 }, text: '3/3 · Sobrevive 150 s hasta el amanecer' },
      ],
      reward: { counters: { Cordura: 10 } },
      onComplete: [dlg('Danny', ['Bien. Una noche menos. Pero esta casa no duerme.']), { do: 'setFlag', flag: 'superviviente1' }],
    },
    {
      id: 'q_noche2', name: 'Noche 2 · La 237', giver: 'Danny', chapter: 'noche2', autoStart: true, sequential: true,
      description: 'La habitación 237 no está en el plano. El espejo guarda la llave.',
      objectives: [
        { id: 'entrar', type: 'reach', target: 'Zona: Habitacion 237', text: '1/3 · Entra en la 237 (puerta al norte del pasillo)' },
        { id: 'espejo', type: 'event', event: 'puzle237', text: '2/3 · Mira el espejo dos veces y coge la llave' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 2 }, text: '3/3 · Sobrevive 180 s hasta el amanecer' },
      ],
      reward: {},
      onComplete: [dlg('Danny', ['La llave no abre una puerta. Abre un recuerdo.'])],
    },
    {
      id: 'q_noche3', name: 'Noche 3 · Frío', giver: 'Danny', chapter: 'noche3', autoStart: true, sequential: true,
      description: 'La cámara frigorífica se ha cerrado con la manivela puesta.',
      objectives: [
        { id: 'cocina', type: 'reach', target: 'Zona: Cocina', text: '1/4 · Baja a la cocina (sur del pasillo)' },
        { id: 'manivela', type: 'collect', target: 'Manivela', text: '2/4 · Coge la manivela de la despensa (E)' },
        { id: 'frigo', type: 'event', event: 'puzleFrigo', text: '3/4 · Abre la cámara con la manivela y recoge la válvula' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 3 }, text: '4/4 · Sobrevive 200 s hasta el amanecer' },
      ],
      reward: {},
      onComplete: [dlg('Danny', ['Dentro del frío siempre dejan algo. Llévatelo.'])],
    },
    {
      id: 'q_noche4', name: 'Noche 4 · La suite', giver: 'Danny', chapter: 'noche4', autoStart: true, sequential: true,
      description: 'En la suite del final hay una bañera y una máquina de escribir.',
      objectives: [
        { id: 'suite', type: 'reach', target: 'Zona: Suite', text: '1/4 · Entra en la suite (este del pasillo)' },
        { id: 'banera', type: 'event', event: 'puzleBanera', filter: { name: 'Bañera' }, text: '2/4 · Abre la bañera con la válvula de la cámara' },
        { id: 'maquina', type: 'event', event: 'puzleMaquina', text: '3/4 · Usa la máquina de escribir y toma la cinta' },
        { id: 'terminar', type: 'event', event: 'nocheCompletada', filter: { noche: 4 }, text: '4/4 · Sobrevive 210 s hasta el amanecer' },
      ],
      reward: {},
      onComplete: [dlg('Danny', ['La cinta. Ahora sabes lo que yo sabía.'])],
    },
    {
      id: 'q_noche5', name: 'Noche 5 · Bajada', giver: 'Danny', chapter: 'noche5', autoStart: true, sequential: true,
      description: 'Sintoniza la radio, baja al vestíbulo y toma el ascensor.',
      objectives: [
        { id: 'radio', type: 'event', event: 'puzleRadio', text: '1/3 · Sintoniza la cinta en la radio del Gran Salón' },
        { id: 'listo', type: 'flag', target: 'finalListo', text: '2/3 · Salida lista: bañera + máquina + radio' },
        { id: 'escape', type: 'event', event: 'escape', text: '3/3 · Tras 240 s, baja en el ascensor del este' },
      ],
      reward: {},
      onComplete: [dlg('Danny', ['Buen viaje, Wendy. Yo me quedo con la nieve.'])],
    },
  ],

  cinematics: [
    {
      id: 'cin_intro', name: 'Llegada al Overlook', skippable: true, once: true, letterbox: true, lockPlayer: true,
      steps: [
        { type: 'fade', to: 1, duration: 0 },
        { type: 'music', name: 'b_m_misterio' },
        { type: 'camera', from: [26, 11, 20], look: [0, 2, 0], duration: 0 },
        { type: 'fade', to: 0, duration: 2.2, wait: false },
        { type: 'title', text: 'EL RESPLANDOR', sub: 'Overlook Hotel · cinco noches', duration: 4.2, wait: false },
        { type: 'camera', to: [16, 6, 10], look: [0, 2, 2], duration: 9, wait: false },
        { type: 'sound', name: 'Trueno' },
        say('Danny', 'Mamá, ¿sigues ahí? La nieve corta la carretera. No podemos volver.'),
        say('Wendy', 'Aquí estoy. Busca el salón. Hay una luz encendida.'),
        { type: 'camera', from: { at: 'Zona: Gran Salon', offset: [5, 1.2, 4] }, look: { at: 'Zona: Gran Salon', offset: [0, 0.6, 0] }, duration: 0 },
        { type: 'camera', to: { at: 'Zona: Gran Salon', offset: [2, 1.1, 2] }, look: { at: 'Zona: Gran Salon', offset: [0, 0.7, 0] }, duration: 6, wait: false },
        say('Danny', 'Ese hotel me conoce, mamá. Y Jack también.'),
        { type: 'camera', from: { at: 'Jack', offset: [3, 1.8, 3] }, look: { at: 'Jack', offset: [0, 1.6, 0] }, duration: 0 },
        { type: 'shake', strength: 0.07, duration: 0.5, wait: false },
        say('Danny', 'No dejes que te vea. Y si oyes el hacha… esconde la respiración.'),
        { type: 'fade', to: 1, duration: 0.8 },
        { type: 'fade', to: 0, duration: 1, wait: false },
      ],
      onEnd: [{ do: 'toast', text: 'WASD mover · E interactuar · R walkie · Ctrl contener la respiración', secs: 6 }],
    },
    {
      id: 'cin_237', name: 'REDRUM', skippable: true, once: true, letterbox: true, lockPlayer: true,
      steps: [
        { type: 'fade', to: 0.78, duration: 0.7 },
        { type: 'music', name: 'b_m_misterio' },
        { type: 'camera', from: { at: 'Espejo de la 237', offset: [1.2, 0.5, 1.4] }, look: { at: 'Espejo de la 237', offset: [0, 0.2, 0] }, duration: 0 },
        { type: 'camera', to: { at: 'Espejo de la 237', offset: [0.8, 0.4, 1.0] }, look: { at: 'Espejo de la 237', offset: [0, 0.2, 0] }, duration: 5, wait: false },
        { type: 'shake', strength: 0.12, duration: 0.6, wait: false },
        { type: 'sound', name: 'Alarma' },
        say('Niña', '¿Quieres jugar, Wendy?'),
        { type: 'title', text: 'REDRUM', sub: 'MURDER · al revés', duration: 3.5 },
        say('Wendy', 'No. Esto no es real. La 237 no existe.'),
        { type: 'fade', to: 0, duration: 1.2 },
      ],
      onEnd: [{ do: 'damage', amount: 8 }, { do: 'toast', text: 'Detrás del espejo hay algo. Mira otra vez (E).', secs: 4 }],
    },
    {
      id: 'cin_final', name: 'Bajada', skippable: true, once: true, letterbox: true, lockPlayer: true,
      steps: [
        { type: 'fade', to: 1, duration: 1 },
        { type: 'music', name: 'b_m_misterio' },
        { type: 'camera', from: { at: 'Ascensor', offset: [2.5, 0.6, 2.5] }, look: { at: 'Ascensor', offset: [0, 0.3, 0] }, duration: 0 },
        { type: 'fade', to: 0, duration: 1.2, wait: false },
        { type: 'sound', name: 'Puerta' },
        say('Danny', 'Las puertas se abren solas, mamá. Baja. No mires atrás.'),
        { type: 'shake', strength: 0.2, duration: 1.2, wait: false },
        { type: 'sound', name: 'Trueno' },
        say('Jack', 'Wendy… solo quería que os quedarais.'),
        { type: 'title', text: 'EL RESPLANDOR', sub: 'Has salido del Overlook', duration: 4 },
        { type: 'fade', to: 1, duration: 1.5 },
      ],
      onEnd: [{ do: 'win', text: 'Wendy y Danny bajan en el ascensor. El Overlook se queda con sus cinco noches.' }],
    },
  ],

  triggers: [
    { id: 't_n1', name: 'Termina la noche 1', on: 'nocheCompletada', conditions: [{ data: { noche: 1 } }], actions: [{ do: 'chapter', id: 'noche2' }, { do: 'message', target: 'Director del Overlook', msg: 'reiniciar', data: { noche: 2 } }] },
    { id: 't_n2', name: 'Termina la noche 2', on: 'nocheCompletada', conditions: [{ data: { noche: 2 } }], actions: [{ do: 'chapter', id: 'noche3' }, { do: 'message', target: 'Director del Overlook', msg: 'reiniciar', data: { noche: 3 } }] },
    { id: 't_n3', name: 'Termina la noche 3', on: 'nocheCompletada', conditions: [{ data: { noche: 3 } }], actions: [{ do: 'chapter', id: 'noche4' }, { do: 'message', target: 'Director del Overlook', msg: 'reiniciar', data: { noche: 4 } }] },
    { id: 't_n4', name: 'Termina la noche 4', on: 'nocheCompletada', conditions: [{ data: { noche: 4 } }], actions: [{ do: 'chapter', id: 'noche5' }, { do: 'message', target: 'Director del Overlook', msg: 'reiniciar', data: { noche: 5 } }] },
    { id: 't_n5', name: 'Termina la noche 5', on: 'nocheCompletada', conditions: [{ data: { noche: 5 } }], once: false, actions: [
      { do: 'if', cond: [{ flag: 'finalListo' }], then: [{ do: 'emit', event: 'escape', data: {} }, { do: 'cinematic', id: 'cin_final' }], else: [
        { do: 'say', speaker: 'Danny', text: 'Aún faltan cosas, mamá. La bañera, la máquina y la radio.', secs: 4 },
        { do: 'message', target: 'Director del Overlook', msg: 'reanudar' },
      ] },
    ] },
    { id: 't_puzle_radio', name: 'Radio sintonizada → salida', on: 'puzleRadio', actions: [salidaLista()] },
    { id: 't_banera', name: 'Bañera abierta → pista', on: 'puzleBanera', actions: [
      { do: 'sound', name: 'Trueno' },
      { do: 'toast', text: 'Dentro del agua hay una página arrugada.', secs: 3 },
      salidaLista(),
    ] },
    { id: 't_maquina', name: 'Máquina de escribir', on: 'puzleMaquina', actions: [
      { do: 'sound', name: 'Golpe' },
      { do: 'say', speaker: 'Wendy', text: 'Todo funciona y nada funciona. Toma la cinta.', secs: 3.5 },
      salidaLista(),
    ] },
    { id: 't_susto', name: 'Susto en el espejo', on: 'susto237', actions: [{ do: 'sound', name: 'Daño' }, { do: 'damage', amount: 6 }, { do: 'broadcast', msg: 'parpadear' }] },
    { id: 't_jack', name: 'Jack te ha visto', on: 'jackVisto', once: false, cooldown: 20, actions: [{ do: 'sound', name: 'Trueno' }, { do: 'say', speaker: 'Danny', text: '¡Corre, mamá! No te quedes en el pasillo.', secs: 3 }] },
    { id: 't_hacha', name: 'Hachazo', on: 'jackHachazo', once: false, cooldown: 8, actions: [{ do: 'toast', text: '¡Jack está rompiendo las puertas!', secs: 3 }, { do: 'broadcast', msg: 'parpadear' }] },
    { id: 't_respira', name: 'Respiras dentro del armario', on: 'respiracion', once: false, cooldown: 6, actions: [{ do: 'sound', name: 'Golpe', volume: 0.4 }, { do: 'say', speaker: 'Danny', text: 'Calla. Contén la respiración.', secs: 2.5 }] },
    { id: 't_descubierto', name: 'Jack te ha descubierto', on: 'descubierto', once: false, cooldown: 20, actions: [{ do: 'sound', name: 'Alarma' }, { do: 'damage', amount: 10 }, { do: 'broadcast', msg: 'apagar', data: { segs: 1.5 } }, { do: 'say', speaker: 'Danny', text: '¡Ha entrado! Sal de ahí ahora.', secs: 3 }] },
    { id: 't_cordura', name: 'Cordura baja', on: 'corduraBaja', actions: [{ do: 'say', speaker: 'Danny', text: 'Mamá, respira. Las cosas que ves no son reales.', secs: 4 }] },
    { id: 't_zona237', name: 'Entras en la 237', on: 'enter', filter: { zone: 'Zona: Habitacion 237' }, actions: [{ do: 'toast', text: 'Habitación 237 · el espejo está cubierto de polvo', secs: 4 }] },
    { id: 't_zona_cocina', name: 'Entras en la cocina', on: 'enter', filter: { zone: 'Zona: Cocina' }, actions: [{ do: 'toast', text: 'Cocina · huele a hielo y a café frío', secs: 3 }] },
    { id: 't_zona_suite', name: 'Entras en la suite', on: 'enter', filter: { zone: 'Zona: Suite' }, actions: [{ do: 'toast', text: 'Suite final · no cierres la puerta', secs: 3.5 }] },
    { id: 't_ascensor', name: 'Ascensor', on: 'enter', filter: { zone: 'Zona: Ascensor' }, actions: [{ do: 'sound', name: 'Clic de menú', volume: 0.5 }, { do: 'say', speaker: 'Wendy', text: 'Las puertas están cerradas. Todavía.', secs: 2.5 }] },
    { id: 't_capitulo', name: 'Cada noche empieza', on: 'chapterStart', once: false, actions: [{ do: 'sound', name: 'Trueno' }, { do: 'weather', preset: 'ventisca', secs: 4 }] },
    { id: 't_autosave', name: 'Autoguardado', on: 'timer', every: 180, once: false, actions: [{ do: 'save', toast: false }] },
    { id: 't_fin', name: 'Fin de la historia', on: 'storyEnd', actions: [{ do: 'title', text: 'Cinco noches', sub: 'El Overlook recuerda', secs: 5 }] },
  ],
};
