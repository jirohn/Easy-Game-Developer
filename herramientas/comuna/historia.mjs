// Historia de La Comuna: capítulos, misiones, cinemáticas y gatillos (project.story)
const say = (speaker, text, o = {}) => ({ type: 'say', speaker, text, ...o });
const dlg = (speaker, lines, o = {}) => ({ do: 'dialog', speaker, lines: Array.isArray(lines) ? lines : [lines], ...o });

export const STORY = {
  enabled: true,
  startChapter: 'cap1',
  autosave: true,
  showTracker: true,
  stealth: { enabled: true, walk: 4, run: 15, shot: 40, melee: 6, meter: true },
  flags: { hordas: false, generador: false },
  relations: { 'Marcial|Tano': -4, 'Doña Remedios|Lola': 30, 'Mari|Rosi': 25 },

  chapters: [
    { id: 'cap1', name: 'Capítulo 1 · El Ático', title: false, onStart: [{ do: 'cinematic', id: 'cin_intro' }] },
    { id: 'cap2', name: 'Capítulo 2 · Señales', title: 'Capítulo 2', subtitle: 'Señales', onStart: [
      { do: 'save', toast: false },
      { do: 'toast', text: 'Continuará… (el Puerto, el generador y el ascensor llegan en el capítulo 2)', secs: 6, delay: 4 },
    ] },
  ],

  quests: [
    {
      id: 'q_azotea', name: 'Vigía', giver: 'Marcial', sequential: true,
      description: 'Marcial quiere ver si sirves para algo. Desde la azotea se ve media ciudad.',
      objectives: [
        { id: 'hablar', type: 'talk', target: 'Marcial', text: 'Habla con Marcial en la azotea', mark: true,
          onComplete: [dlg('Marcial', ['Así que tú eres el del ático. Bien. Aquí arriba se trabaja.', 'Toma mis prismáticos. Equípalos, mira a la calle y haz clic sobre los alijos: cajas, cofres, cosas que valga la pena saquear.', 'Marca tres. Y no te asomes demasiado: el ruido sube.']), { do: 'giveItem', item: 'Prismáticos' }] },
        { id: 'marcar', type: 'mark', target: 'Alijo*', amount: 3, text: 'Marca 3 alijos con los prismáticos (equípalos y clic)' },
        { id: 'informar', type: 'talk', target: 'Marcial', text: 'Vuelve con Marcial', mark: true },
      ],
      reward: { counters: { Canicas: 10 }, relations: { Marcial: 5 } },
      onComplete: [dlg('Marcial', ['Buen ojo. Lo apunto.', 'Doña Remedios te anda buscando. Bajo A. Baja por la escalera del fondo del pasillo.']), { do: 'startQuest', id: 'q_remedios' }],
    },
    {
      id: 'q_remedios', name: 'Las pastillas de Remedios', giver: 'Doña Remedios', sequential: true,
      description: 'Remedios se ha quedado sin pastillas para el corazón.',
      objectives: [
        { id: 'hablar', type: 'talk', target: 'Doña Remedios', text: 'Habla con Doña Remedios (Bajo A)', mark: true,
          onComplete: [dlg('Doña Remedios', ['Ay, hijo, menos mal. Me he quedado sin mis pastillas del corazón.', 'En la farmacia de la calle de enfrente, saliendo por el portal y a la izquierda, seguro que queda algo.', 'Pero ve despacito, ¿eh? Esos bichos oyen hasta los pensamientos. Nada de correr.'])] },
        { id: 'farmacia', type: 'event', event: 'loot', filter: { name: 'Alijo: Farmacia' }, target: 'Alijo: Farmacia', mark: 'Alijo: Farmacia', text: 'Saquea la farmacia (calle oeste) sin hacer ruido' },
        { id: 'volver', type: 'talk', target: 'Doña Remedios', text: 'Lleva las medicinas a Remedios', mark: true },
      ],
      reward: { counters: { Canicas: 25 }, items: [{ item: 'Vendas', qty: 2 }], relations: { 'Doña Remedios': 15, Lola: 5 } },
    },
    {
      id: 'q_defensa', name: 'La primera horda', giver: 'Marcial',
      description: 'Una horda viene hacia la comuna. Aguanta.',
      objectives: [
        { id: 'matar', type: 'kill', target: 'Pirado*', amount: 6, text: 'Acaba con los pirados de la horda' },
        { id: 'aguantar', type: 'event', event: 'hordaFin', text: 'Sobrevive hasta que termine la horda' },
      ],
      reward: { counters: { Canicas: 30, Madera: 15 }, relations: { Marcial: 10 } },
    },
    {
      id: 'q_reparar', name: 'Tapar agujeros', giver: 'Don Anselmo',
      description: 'Hay muros caídos, tablones rotos y un pretil derrumbado. Anselmo quiere el edificio entero.',
      objectives: [{ id: 'reparar', type: 'repair', target: '*', amount: 3, text: 'Repara o reconstruye 3 zonas dañadas (Martillo o E en los escombros)' }],
      reward: { counters: { Canicas: 15, Metal: 5 }, items: [{ item: 'Llave maestra' }], relations: { 'Don Anselmo': 15 } },
      onComplete: [dlg('Don Anselmo', ['Así me gusta. Un edificio se cuida como se cuida a una persona.', 'Toma, la llave maestra de las casas vacías. Lo que encuentres, para la comuna… y algo para ti, no soy tonto.'])],
    },
    {
      id: 'q_tano', name: 'Negocios con Tano', giver: 'Tano', requires: ['q_azotea'], sequential: true,
      description: '¿Ves esos coches de la calle? Están llenos de metal. Tráeme 10 y te hago un arma que da gusto.',
      objectives: [
        { id: 'metal', type: 'counter', target: 'Metal', amount: 10, text: 'Consigue 10 de Metal (rebusca en coches y alijos)' },
        { id: 'entregar', type: 'talk', target: 'Tano', text: 'Lleva el metal a Tano (azotea)', mark: true, onComplete: [{ do: 'addCounter', name: 'Metal', value: -10 }] },
      ],
      reward: { counters: { Canicas: 20 }, items: [{ item: 'Bate con clavos' }], relations: { Tano: 10, Marcial: -3 } },
      onComplete: [dlg('Tano', ['¡Eso es metal del bueno! Toma, un bate con clavos. Silencioso como un ninja.']), { do: 'relation', a: 'Marcial', b: 'Tano', value: -4 }, { do: 'say', speaker: 'Marcial', text: '¿Haciendo tratos con ese buitre? Tú verás…', delay: 1 }],
    },
    {
      id: 'q_mari', name: 'La cena de los domingos', giver: 'Mari', requires: ['q_azotea'], sequential: true,
      description: 'Quiero hacer una cena para todos, como antes. ¿Me cocinas un guiso en la hoguera de la azotea? Lata y agua, nada más.',
      objectives: [
        { id: 'cocinar', type: 'craft', target: 'Guiso caliente', text: 'Cocina un Guiso caliente en la hoguera de la azotea' },
        { id: 'entregar', type: 'talk', target: 'Mari', text: 'Llévaselo a Mari (Bajo D)', mark: true, onComplete: [{ do: 'removeItem', item: 'Guiso caliente' }] },
      ],
      reward: { counters: { Canicas: 15, Saciedad: 30 }, relations: { Mari: 15, Rosi: 5 } },
      onComplete: [dlg('Mari', ['¡Huele a domingo! Gracias, de verdad.', 'Esta noche cenamos todos juntos… y tú el primero.'])],
    },
    {
      id: 'q_lola', name: 'Material médico', giver: 'Lola', requires: ['q_remedios'], sequential: true,
      description: 'Necesito vendas. Muchas. Con tela se hacen en el banco de trabajo de la azotea.',
      objectives: [
        { id: 'vendas', type: 'craft', target: 'Vendas', amount: 2, text: 'Fabrica 2 Vendas en el banco de trabajo' },
        { id: 'entregar', type: 'talk', target: 'Lola', text: 'Lleva las vendas a Lola (1ºA)', mark: true, onComplete: [{ do: 'removeItem', item: 'Vendas', qty: 2 }] },
      ],
      reward: { counters: { Canicas: 10 }, items: [{ item: 'Botiquín' }], relations: { Lola: 15 } },
    },
    {
      id: 'q_vera', name: 'Ojos en la calle', giver: 'Vera', requires: ['q_defensa'], sequential: false,
      description: 'Quiero saber cuántos hay en la gasolinera y en el parque. Ve, mira y vuelve. Si te ven, no vuelvas aquí corriendo con ellos detrás.',
      objectives: [
        { id: 'gasolinera', type: 'reach', target: 'Zona: Gasolinera', text: 'Explora la gasolinera (norte)', mark: 'Zona: Gasolinera' },
        { id: 'parque', type: 'reach', target: 'Zona: Parque', text: 'Explora el parque (sur)', mark: 'Zona: Parque' },
        { id: 'informar', type: 'talk', target: 'Vera', text: 'Informa a Vera (1ºE)' },
      ],
      reward: { counters: { Balas: 8 }, items: [{ item: 'Rifle de caza' }], relations: { Vera: 15 } },
      onComplete: [dlg('Vera', ['Bien. Toma mi viejo rifle. Solo desde la azotea, ¿entendido? Un disparo en la calle y te cae la ciudad encima.'])],
    },
    {
      id: 'q_nico', name: 'La radio del 2ºE', giver: 'Nico', requires: ['q_defensa'], sequential: true,
      description: 'Mi radio está casi lista. Me faltan dos piezas: una válvula del taller mecánico y algo de la iglesia. ¿Porfa?',
      objectives: [
        { id: 'piezas', type: 'collect', target: 'Pieza de radio', amount: 2, text: 'Encuentra 2 piezas de radio (taller mecánico e iglesia)' },
        { id: 'entregar', type: 'talk', target: 'Nico', text: 'Lleva las piezas a Nico (2ºE)', mark: true, onComplete: [{ do: 'removeItem', item: 'Pieza de radio', qty: 2 }] },
      ],
      reward: { counters: { Canicas: 20 }, relations: { Nico: 20 } },
    },
    {
      id: 'q_paz', name: 'Paz en la comuna', giver: 'Doña Remedios',
      description: 'Marcial y Tano van a acabar a golpes. Habla con los dos, hijo, que a ti te escuchan.',
      objectives: [
        { id: 'marcial', type: 'event', event: 'paz_marcial', text: 'Habla con Marcial' },
        { id: 'tano', type: 'event', event: 'paz_tano', text: 'Habla con Tano' },
      ],
      reward: { counters: { Canicas: 15 }, relations: { 'Doña Remedios': 10 } },
    },
  ],

  cinematics: [
    {
      id: 'cin_intro', name: 'Prólogo', skippable: true, letterbox: true, lockPlayer: true, once: true,
      steps: [
        { type: 'fade', to: 1, duration: 0 },
        { type: 'music', name: 'b_m_misterio' },
        { type: 'camera', from: [70, 34, -14], look: [0, 6, 0], duration: 0 },
        { type: 'fade', to: 0, duration: 2.5, wait: false },
        { type: 'title', text: 'LA COMUNA', sub: 'Capítulo 1 · El Ático', duration: 4.5, wait: false },
        { type: 'camera', to: [44, 24, -46], look: [0, 6, 0], duration: 10, wait: false },
        say('El Profe', 'Dicen que el mundo se acabó un martes. Yo creo que se fue apagando poco a poco, como una tele vieja.'),
        say('El Profe', 'Ahí fuera están los Pirados. Los Raritos, como los llama Rosi. Andan, gimen… y oyen. Sobre todo, oyen.'),
        { type: 'camera', from: [-4, 2.5, -30], look: [0, 1.2, -46], duration: 0 },
        { type: 'camera', to: [-2, 2.2, -33], look: [2, 1.2, -46], duration: 6, wait: false },
        say('El Profe', 'Un ruido de más y te encuentran. Por eso aquí dentro hablamos bajito.'),
        { type: 'camera', from: [34, 14, 22], look: [0, 6, 0], duration: 0 },
        { type: 'camera', to: [22, 13, 16], look: [0, 7, 0], duration: 7, wait: false },
        say('El Profe', 'Este edificio es todo lo que nos queda. Tres plantas, dieciocho casas, una azotea con huerto… y un ático.'),
        { type: 'camera', from: { at: 'player', offset: [3.2, 2.2, 2.6] }, look: { at: 'player', offset: [0, 1.5, 0] }, duration: 0 },
        { type: 'camera', to: { at: 'player', offset: [2.2, 1.9, 1.6] }, look: { at: 'player', offset: [0, 1.6, 0] }, duration: 5, wait: false },
        say('El Profe', 'Y en el ático, tú. El nuevo. A ver cuánto duras.'),
        { type: 'shake', strength: 0.05, duration: 0.4, wait: false },
        say('Marcial', '¡Eh, novato! ¡Sube a la azotea! Por la puerta del ático. Tenemos trabajo.', { sound: 'Golpe' }),
        { type: 'fade', to: 1, duration: 0.6 },
        { type: 'fade', to: 0, duration: 0.8, wait: false },
      ],
      onEnd: [{ do: 'startQuest', id: 'q_azotea' }, { do: 'toast', text: 'WASD moverse · Shift correr (¡hace ruido!) · E interactuar · 1-9 equipo · clic usar', secs: 6, delay: 1 }],
    },
    {
      id: 'cin_alarma', name: 'Alarma: la primera horda', skippable: true, once: true,
      steps: [
        { type: 'sound', name: 'Alarma' },
        { type: 'camera', from: [10, 12, -12], look: [40, 1, -30], duration: 0 },
        { type: 'shake', strength: 0.12, duration: 0.8, wait: false },
        say('Marcial', '¡A las armas! ¡Una horda por la avenida! ¡Todos dentro y cerrad el portal!'),
        { type: 'camera', from: [-26, 3, -8], look: [-40, 1, 0], duration: 0 },
        { type: 'camera', to: [-24, 4, -2], look: [-50, 1, 0], duration: 4, wait: false },
        say('Vera', 'Vienen de todas partes. Los tablones de las ventanas no aguantarán mucho.'),
        { type: 'title', text: '¡HORDA!', sub: 'Defiende la comuna · repara con el martillo · no dejes que entren', duration: 3 },
        { type: 'action', actions: [{ do: 'broadcast', msg: 'horda', data: { cantidad: 7 } }, { do: 'startQuest', id: 'q_defensa' }] },
      ],
    },
    {
      id: 'cin_horda_fin', name: 'Después de la horda', skippable: true, once: true,
      steps: [
        { type: 'camera', from: { at: 'Marcial', offset: [2.5, 1.8, 2.5] }, look: { at: 'Marcial', offset: [0, 1.6, 0] }, duration: 0 },
        say('Marcial', 'Bien hecho. Pero esto no ha terminado: ahora que nos han olido, volverán cada noche.'),
        say('Marcial', 'Habla con Anselmo. Hay que tapar cada agujero de este edificio antes de que anochezca.'),
      ],
      onEnd: [{ do: 'setFlag', flag: 'hordas', value: true }, { do: 'startQuest', id: 'q_reparar' }, { do: 'toast', text: 'Desde ahora, cada noche puede llegar una horda.', secs: 4 }],
    },
    {
      id: 'cin_foto', name: 'Un recuerdo', skippable: true, once: true,
      steps: [
        { type: 'fade', to: 0.85, duration: 0.8 },
        { type: 'title', text: 'Un recuerdo', sub: '', duration: 2.5 },
        say('Tú', 'Esta foto… es la del verano antes de todo. Mi hermana, en la playa del Puerto.'),
        say('Tú', 'Dijo que iría al Puerto si pasaba algo. Ojalá llegara.'),
        { type: 'fade', to: 0, duration: 1 },
      ],
      onEnd: [{ do: 'setFlag', flag: 'foto' }],
    },
    {
      id: 'cin_trastero', name: 'La llave del trastero', skippable: true, once: true, letterbox: false, lockPlayer: false,
      steps: [
        say('Tú', 'Una llave con una etiqueta: «TRASTERO – BAJO». Es de nuestro edificio…'),
        { type: 'action', actions: [{ do: 'mark', target: 'Trastero (Bajo)', label: 'Trastero' }] },
      ],
    },
    {
      id: 'cin_2c', name: '¿Qué hay en el 2ºC?', skippable: true, once: true,
      steps: [
        { type: 'camera', from: [4, 7.6, 1.2], look: [8, 7.2, -2], duration: 0 },
        { type: 'shake', strength: 0.08, duration: 0.5, wait: false },
        { type: 'sound', name: 'Golpe' },
        say('Tú', '¿Qué ha sido eso? Viene del 2ºC…'),
        { type: 'shake', strength: 0.1, duration: 0.5, wait: false },
        { type: 'sound', name: 'Golpe' },
        say('Nico', 'No… no abras esa puerta. Ahí vivía el señor Julián. Hace semanas que no sale… bueno, que no sale como él.'),
      ],
    },
    {
      id: 'cin_radio', name: 'Señales', skippable: true, once: true,
      steps: [
        { type: 'camera', from: { at: 'Radio de Nico', offset: [1.6, 0.9, 1.4] }, look: { at: 'Radio de Nico', offset: [0, 0.1, 0] }, duration: 0 },
        { type: 'music', name: 'b_m_misterio' },
        say('Nico', 'Vale, vale… si conecto esto aquí… ¡ya está! ¡Escucha!'),
        say('Radio', 'Ksssh… aquí la Zona Segura del Puerto… repetimos… barcos cada luna llena…'),
        say('Radio', '…cualquier superviviente… traed comida y medicinas… Ksssh…'),
        { type: 'camera', to: { at: 'Nico', offset: [1.4, 1.7, 1.6] }, look: { at: 'Nico', offset: [0, 1.6, 0] }, duration: 1.5, wait: false },
        say('Nico', '¡¿Lo has oído?! ¡Hay más gente ahí fuera! ¡Tenemos que contárselo a todos!'),
        { type: 'fade', to: 1, duration: 1.5 },
        { type: 'title', text: 'Fin del Capítulo 1', sub: 'El Ático', duration: 3.5 },
        { type: 'fade', to: 0, duration: 1 },
      ],
      onEnd: [{ do: 'setFlag', flag: 'radio' }, { do: 'nextChapter' }],
    },
  ],

  triggers: [
    { id: 't_remedios', name: 'Medicinas entregadas → alarma', on: 'questComplete', filter: { quest: 'q_remedios' }, actions: [dlg('Doña Remedios', ['¡Mis pastillas! Ven aquí que te dé un beso.', '…¿Oyes eso? Es la campana de la azotea.']), { do: 'cinematic', id: 'cin_alarma', delay: 0.5 }] },
    { id: 't_horda_fin', name: 'Primera horda superada', on: 'questComplete', filter: { quest: 'q_defensa' }, actions: [{ do: 'cinematic', id: 'cin_horda_fin', delay: 1.5 }] },
    { id: 't_noche', name: 'Cada noche, horda', on: 'night', once: false, cooldown: 120, conditions: [{ flag: 'hordas' }], actions: [{ do: 'toast', text: 'Cae la noche… se oyen gemidos en la avenida.', secs: 3.5 }, { do: 'broadcast', msg: 'horda', delay: 8 }] },
    { id: 't_dia', name: 'Amanece', on: 'day', once: false, actions: [{ do: 'toast', text: 'Amanece. Buen momento para salir a por suministros.', secs: 3.5 }, { do: 'save', toast: false }] },
    { id: 't_foto', name: 'Encuentras la foto → cinemática', on: 'pickup', filter: { item: 'Foto familiar' }, actions: [{ do: 'cinematic', id: 'cin_foto' }] },
    { id: 't_llave', name: 'Llave del trastero → cinemática', on: 'pickup', filter: { item: 'Llave del trastero' }, actions: [{ do: 'cinematic', id: 'cin_trastero' }] },
    { id: 't_llave_alijo', name: 'Llave dentro del alijo de la comisaría', on: 'loot', filter: { name: 'Alijo: Comisaría' }, actions: [{ do: 'cinematic', id: 'cin_trastero' }] },
    { id: 't_2c', name: 'Pasillo de la 2ª planta → el 2ºC', on: 'enter', filter: { zone: 'Zona: pasillo 2ª planta' }, actions: [{ do: 'cinematic', id: 'cin_2c' }] },
    { id: 't_detectado', name: 'Te han visto', on: 'detectado', once: false, cooldown: 25, conditions: [{ not: { code: 'return api.vars.horda' } }], actions: [{ do: 'say', speaker: '', text: '¡Te han visto! Pelea sin hacer ruido… o escóndete.', secs: 2.5 }] },
    { id: 't_salida', name: 'Sales de la comuna', on: 'exit', filter: { zone: 'Zona: Comuna' }, once: false, cooldown: 40, actions: [{ do: 'setFlag', flag: 'fuera' }, { do: 'say', speaker: '', text: 'Fuera de la comuna. Camina, no corras.', secs: 2.5 }] },
    { id: 't_vuelta', name: 'Vuelves a la comuna', on: 'enter', filter: { zone: 'Zona: Comuna' }, once: false, cooldown: 40, conditions: [{ flag: 'fuera' }], actions: [{ do: 'setFlag', flag: 'fuera', value: false }, { do: 'toast', text: 'De vuelta en la comuna.', secs: 2 }] },
    { id: 't_pelea', name: 'Marcial y Tano a punto de pegarse', on: 'relation', conditions: [{ relation: 'Marcial', with: 'Tano', lte: -10 }, { quest: 'q_azotea', state: 'done' }], actions: [{ do: 'say', speaker: 'Doña Remedios', text: '¡Esos dos van a acabar a golpes! Habla con ellos, hijo, que a ti te escuchan.', secs: 4 }, { do: 'startQuest', id: 'q_paz' }] },
    { id: 't_paz_marcial', name: 'Paz: hablar con Marcial', on: 'interact', filter: { name: 'Marcial' }, once: false, conditions: [{ quest: 'q_paz', state: 'active' }, { notFlag: 'paz_marcial' }], actions: [
      { do: 'dialog', speaker: 'Marcial', text: '¿Vienes de parte de la vieja? Ese Tano es un parásito. ¿Tú qué opinas?', options: [
        { text: 'Tano tiene razón: sin comercio no se come.', actions: [{ do: 'relation', a: 'Marcial', value: -10 }, { do: 'relation', a: 'Tano', value: 5 }, { do: 'setFlag', flag: 'paz_marcial' }, { do: 'emit', event: 'paz_marcial' }] },
        { text: 'Tienes razón, Marcial. La seguridad es lo primero.', actions: [{ do: 'relation', a: 'Marcial', value: 10 }, { do: 'relation', a: 'Tano', value: -5 }, { do: 'setFlag', flag: 'paz_marcial' }, { do: 'emit', event: 'paz_marcial' }] },
        { text: 'Os necesitamos a los dos. Sin vosotros, la comuna cae.', actions: [{ do: 'relation', a: 'Marcial', value: 3 }, { do: 'relation', a: 'Marcial', b: 'Tano', value: 8 }, { do: 'setFlag', flag: 'paz_marcial' }, { do: 'emit', event: 'paz_marcial' }] },
      ] }] },
    { id: 't_paz_tano', name: 'Paz: hablar con Tano', on: 'interact', filter: { name: 'Tano' }, once: false, conditions: [{ quest: 'q_paz', state: 'active' }, { notFlag: 'paz_tano' }], actions: [
      { do: 'dialog', speaker: 'Tano', text: 'El sargento quiere mandar en todo. ¿De qué lado estás, colega?', options: [
        { text: 'Del tuyo, Tano. Los negocios mantienen viva la comuna.', actions: [{ do: 'relation', a: 'Tano', value: 10 }, { do: 'relation', a: 'Marcial', value: -5 }, { do: 'setFlag', flag: 'paz_tano' }, { do: 'emit', event: 'paz_tano' }] },
        { text: 'Marcial nos protege. Respétalo un poco.', actions: [{ do: 'relation', a: 'Tano', value: -10 }, { do: 'relation', a: 'Marcial', value: 5 }, { do: 'setFlag', flag: 'paz_tano' }, { do: 'emit', event: 'paz_tano' }] },
        { text: 'De ninguno. Haced las paces o nos comen a todos.', actions: [{ do: 'relation', a: 'Tano', value: 3 }, { do: 'relation', a: 'Marcial', b: 'Tano', value: 8 }, { do: 'setFlag', flag: 'paz_tano' }, { do: 'emit', event: 'paz_tano' }] },
      ] }] },
    { id: 't_radio', name: 'Radio arreglada → fin del capítulo', on: 'questComplete', filter: { quest: 'q_nico' }, actions: [{ do: 'cinematic', id: 'cin_radio', delay: 0.5 }] },
    { id: 't_fin', name: 'Fin de la historia disponible', on: 'storyEnd', actions: [{ do: 'title', text: 'Continuará…', sub: 'La Comuna', secs: 5 }] },
    { id: 't_autosave', name: 'Autoguardado', on: 'timer', every: 180, once: false, actions: [{ do: 'save', toast: false }] },
  ],
};
