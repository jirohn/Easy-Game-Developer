// Vecinos de La Comuna: aspecto, personalidad, rivalidades, misiones y comercio
export const VECINOS = [
  {
    nombre: 'Doña Remedios',
    aspecto: { skin: '#e8c4a0', hair: '#d8d8d8', hairStyle: 'short', shirt: '#6a3d5c', pants: '#3b3640', height: 1.58, accessory: 'none' },
    params: {
      caracter: 'cotilla', amigo: 'Lola', misiones: '',
      saludos: '¡Ay, hijo, qué delgado estás! ¿Has comido?|Ese Tano me tiene frita con sus trapicheos.|Cierra bien la puerta del portal, que entra el frío… y lo otro.|En mis tiempos los vecinos se saludaban. Ahora se vigilan.',
      amistoso: 'Eres un sol. Como mi Antonio, que en gloria esté.|Si necesitas algo, llama a mi puerta. Siempre hay un caldito.|Ya eres de la familia, que lo sepas.',
      enfadado: 'Hoy no estoy para nadie.|Mira, mejor vuelve otro día.',
    },
  },
  {
    nombre: 'Marcial',
    aspecto: { skin: '#c9946b', hair: '#4a4a4a', hairStyle: 'helmet', extra: '#4b5a3a', shirt: '#4b5a3a', pants: '#3a3f2e', shoes: '#1c1a16', height: 1.86, bodyWidth: 1.15 },
    azotea: [[7.5, -5.8], [7, 0.5], [8, 6]],
    params: {
      caracter: 'gruñón', rival: 'Tano', misiones: '',
      saludos: 'Novato. Ojos abiertos y boca cerrada.|El ruido mata. Grábatelo.|Desde aquí arriba se ve todo. Por eso no bajo.|Si corres ahí fuera, que sea hacia casa.',
      amistoso: 'Empiezas a valer para algo, chaval.|Buen trabajo ahí fuera. Lo digo poco, así que apúntalo.|Contigo en la azotea duermo un poco mejor.',
      enfadado: 'No me hagas perder el tiempo.|Fuera de mi puesto.',
      pullas: 'Tano, como vuelvas a cambiar munición por latas te tiro por la azotea.|¡Buitre! Haces negocio con el miedo de los demás.|Esas canicas no paran una horda, listo.',
    },
  },
  {
    nombre: 'Tano',
    aspecto: { skin: '#d6a57c', hair: '#1f1a14', hairStyle: 'hat', extra: '#6b2a2a', shirt: '#8a6a3a', pants: '#2d3a4a', height: 1.72, accessory: 'backpack' },
    azotea: [[0, -6.6], [2.2, -6.2]],
    params: {
      caracter: 'bromista', rival: 'Marcial', misiones: 'q_tano',
      tienda: 'Vendas:6;Lata de comida:4;Balas:10:5;Tela:3:2;Madera:4:5;Clavos:3:4',
      saludos: '¡Hombre! ¿Qué me traes hoy?|Todo tiene precio, amigo. Hasta la amistad, pero esa te la dejo barata.|Canicas, colega. Ni euros ni leches: canicas.|¿Sabes qué no se pudre nunca? Un buen trato.',
      amistoso: 'Para ti, precio de amigo.|Tú y yo vamos a hacer grandes negocios.|Si te digo que te he guardado algo especial… ¿me creerías?',
      enfadado: 'Sin canicas no hay conversación.|Vuelve cuando tengas algo que ofrecer.',
      pullas: 'Mírale, el sargento de juguete…|Marcial, relájate, que te va a dar algo y no tengo pastillas para eso.|Tú vigila, que yo hago que aquí se coma.',
    },
  },
  {
    nombre: 'Lola',
    aspecto: { skin: '#c48a62', hair: '#2b1b12', hairStyle: 'long', shirt: '#7fb5b0', pants: '#7fb5b0', shoes: '#e6e6e6', height: 1.68 },
    params: {
      caracter: 'frío', amigo: 'Doña Remedios', misiones: 'q_lola',
      saludos: 'Si vienes sangrando, siéntate. Si no, no me distraigas.|Lávate las manos. En serio.|Las vendas no crecen en los árboles.',
      amistoso: 'Gracias por cuidar de Remedios. Yo no llego a todo.|Ten cuidado ahí fuera. No quiero coserte otra vez.',
      enfadado: 'Ahora no.|Tengo cosas más importantes que hacer.',
    },
  },
  {
    nombre: 'Rosi',
    aspecto: { skin: '#f0c9a6', hair: '#c2402e', hairStyle: 'long', shirt: '#d65a9a', pants: '#2f2f3a', height: 1.64 },
    params: {
      caracter: 'cotilla', amigo: 'Mari',
      saludos: '¡Cariño! Con ese pelo pareces un Rarito, ven que te lo arreglo.|¿Te has enterado de lo de Tano y Marcial? Ay, que se matan.|Aquí dentro hay más dramas que en una telenovela.',
      amistoso: '¡Mi vecino favorito! No se lo digas a nadie.|Te he guardado un chisme buenísimo… luego te cuento.',
      enfadado: 'Hmpf. Ni me hables.',
    },
  },
  {
    nombre: 'Vera',
    aspecto: { skin: '#b98a66', hair: '#1a1a1a', hairStyle: 'short', shirt: '#2f3b2f', pants: '#2a2a2a', shoes: '#161616', height: 1.74, accessory: 'cape', extra: '#3a4636' },
    params: {
      caracter: 'frío', misiones: 'q_vera',
      saludos: '…|Fuera, la calle no perdona. Aquí dentro tampoco, aunque no lo parezca.|Muévete agachado, pisa donde no cruja.',
      amistoso: 'No estás mal para ser un novato.|Si algún día salgo a por el Puerto, te aviso.',
      enfadado: 'Lárgate.',
    },
  },
  {
    nombre: 'Mari',
    aspecto: { skin: '#e0b48e', hair: '#5a3a22', hairStyle: 'short', shirt: '#e0e0d6', pants: '#4a5a6a', height: 1.62, bodyWidth: 1.15 },
    params: {
      caracter: 'amable', amigo: 'Rosi', misiones: 'q_mari',
      saludos: '¡Pasa, pasa! Huele a gloria, ¿verdad? Pues es agua con sal.|Los domingos cenamos todos juntos. Bueno… los que quedamos.|El huerto de la azotea es lo único verde de toda la ciudad.',
      amistoso: 'Toma, te he guardado un poquito. No se lo digas a Tano.|Con gente como tú da gusto cocinar.',
      enfadado: 'La cocina está cerrada.',
    },
  },
  {
    nombre: 'Don Anselmo',
    aspecto: { skin: '#dcb08a', hair: '#9a9a9a', hairStyle: 'hat', extra: '#2a3a5a', shirt: '#2a3a5a', pants: '#2a2a2a', height: 1.7 },
    params: {
      caracter: 'gruñón', misiones: '',
      saludos: 'Cuarenta años de portero. Las llaves de este edificio son mías.|No pises lo fregado. Ah, que ya no friega nadie.|A las casas vacías no se entra sin permiso.',
      amistoso: 'Eres de fiar. Eso aquí vale más que las canicas.|Si arreglas lo que se rompe, este edificio aguantará otros cuarenta años.',
      enfadado: 'Tú no eres de aquí. Ya veremos.',
    },
  },
  {
    nombre: 'El Profe',
    aspecto: { skin: '#e3bc96', hair: '#bdbdbd', hairStyle: 'short', shirt: '#7a5a3a', pants: '#4a4036', height: 1.76 },
    params: {
      caracter: 'amable',
      saludos: 'Dicen que el mundo se acabó un martes. Yo creo que se fue apagando, como una tele vieja.|¿Sabías que los Pirados no ven bien de noche? Pero oyen… vaya si oyen.|La historia la escriben los que sobreviven. Escribe algo bonito, ¿eh?',
      amistoso: 'Me recuerdas a mis mejores alumnos: preguntones y temerarios.|Cuando todo esto acabe, alguien tendrá que contarlo. Que seas tú.',
      enfadado: 'Hoy prefiero leer, si no te importa.',
    },
  },
  {
    nombre: 'Nico',
    aspecto: { skin: '#e8c19c', hair: '#3a2a1a', hairStyle: 'long', shirt: '#3a5a8a', pants: '#2a2d3a', shoes: '#b23a2a', height: 1.77, accessory: 'backpack' },
    params: {
      caracter: 'nervioso', misiones: 'q_nico',
      saludos: '¿Has oído eso? No, nada, nada… creo.|Si arreglo la radio, a lo mejor no estamos solos.|Por las noches oigo la estática. A veces creo que habla.',
      amistoso: '¡Eres el mejor! O sea, de los que quedan. Ya me entiendes.|Contigo me siento un poco menos… raro. Rarito no, ¿eh?',
      enfadado: 'Déjame, estoy ocupado. Muy ocupado.',
    },
  },
];
