// Textos de ayuda concretos para las secciones que tenían una explicación genérica.
// La clave es el título de la sección sin emojis ni acentos, en minúsculas.
// Formato: **negrita**, líneas con «- » son listas, una línea vacía separa párrafos.
export const HELP_TEXTS = {
  // ---------- Agente IA
  'agente creador de juegos': '**Agente creador de juegos**\nCuéntale con tus palabras el juego que quieres y la IA lo construye por pasos: terreno, objetos, personajes, misiones y micro-códigos.\n\n**Cómo usarlo**\n- Escribe la idea («una isla con piratas, tesoros y un barco»).\n- Revisa el plan y pulsa empezar.\n- Puedes pararlo cuando quieras; lo que ya hizo se queda.\n\n**Consejo**\nCuanto más concreto seas (género, ambientación, objetivo del jugador), mejor sale.',
  'empezar desde un tipo de juego': '**Empezar desde un tipo de juego**\nPlantillas de idea (plataformas, carreras, shooter, aventura…). Elige una y el agente parte de ella en vez de empezar de cero.\n\n**Consejo**\nLuego puedes pedirle cambios: «más enemigos», «que sea de noche»…',
  'opciones': '**Opciones**\nCómo trabaja el agente: cuántos pasos puede dar como máximo y qué partes del juego puede tocar.\n\n- Más pasos = juego más completo, pero tarda más y gasta más IA.\n- Si algo ya te gusta, desmarca esa parte para que no la cambie.',
  'progreso': '**Progreso**\nLo que está haciendo el agente ahora mismo y lo que ya ha terminado. Si un paso falla, lo intenta arreglar solo.',
  'plan del agente': '**Plan del agente**\nLa lista de tareas que el agente se ha propuesto para tu juego. Se va tachando a medida que las completa.',
  'consejos': '**Consejos**\nIdeas para sacar más partido al agente: pedir cosas concretas, ir por partes y revisar el resultado con ▶ Jugar.',
  // ---------- Huesos
  'generar huesos': '**Generar huesos**\nPara animar un modelo 3D necesita un esqueleto. Aquí lo creas colocando unos puntos sobre el cuerpo.\n\n**Cómo**\n- Pulsa «Colocar puntos»: aparecen solos sobre el cuerpo.\n- Arrastra los que no estén bien (codos, rodillas, muñecas…).\n- Los colores muestran qué parte mueve cada hueso.\n- «Generar esqueleto» y luego añade animaciones de Mixamo.\n\n**Consejo**\nEl modelo debe estar en pose de T o de A (brazos separados del cuerpo).',
  // ---------- Cinemáticas / historia
  'cinematica': '**Cinemática**\nUna escena de película dentro del juego: la cámara se mueve sola, los personajes hablan o se mueven y el jugador mira.\n\n- Añade pistas (cámara, personaje, diálogo, música…).\n- Coloca clips en la línea de tiempo y ajusta cuándo empiezan y cuánto duran.\n- Se lanza desde la Historia o desde un micro-código.',
  'historia': '**Historia**\nMisiones, diálogos, capítulos y cosas que pasan en el juego.\n\n- **Visual**: cajas unidas con flechas, sin escribir nada.\n- **Nodos**: lo mismo con más control.\n- **Código**: para quien quiera escribirlo.\n\nLos tres modos editan la misma historia.',
  'caja elegida': '**Caja elegida**\nLas propiedades de la caja que has seleccionado en la historia: qué hace, a quién afecta y qué pasa después.',
  'nodos': '**Nodos**\nCada nodo es un paso de la historia. Une la salida de uno con la entrada de otro para decir qué pasa después.',
  'como funciona': '**Cómo funciona**\nLa historia se lee de arriba abajo: un **gatillo** (entrar en una zona, hablar con alguien, recoger algo) lanza **acciones** (diálogo, misión, cinemática). Las **condiciones** deciden si algo puede pasar.',
  'ayuda': '**Ayuda**\nRecordatorio rápido de lo que puedes hacer en este editor. Para más, pulsa F1 (Centro de ayuda).',
  'acciones gatillos misiones capitulos opciones de dialogo': '**Acciones**\nLos bloques que puedes añadir a la historia:\n- **Gatillos**: cuándo empieza algo.\n- **Misiones**: objetivos para el jugador.\n- **Capítulos**: partes grandes de la historia.\n- **Opciones de diálogo**: el jugador elige qué responder.',
  'condiciones': '**Condiciones**\nReglas para que algo pase solo a veces: «si tiene la llave», «si la misión 1 está hecha», «si es de noche»…',
  'desde los micro codigos': '**Desde los micro-códigos**\nLo mismo que haces aquí con botones también se puede hacer desde un micro-código (para cosas más especiales). Aquí tienes los nombres a usar.',
  // ---------- Equipo
  'ia': '**IA**\nDescribe el objeto y la IA lo crea con piezas y estadísticas. Luego lo puedes retocar a mano.',
  'equipo': '**Equipo**\nTodos los objetos que se pueden coger y usar: armas, herramientas, comida, pociones…\n\nElige uno en la lista para editarlo o crea uno nuevo.',
  'estadisticas': '**Estadísticas**\nLos números del objeto: daño, alcance, velocidad de uso, curación… Prueba valores pequeños y ajusta jugando.',
  'micro codigo al usar': '**Micro-código al usar**\nQué pasa cuando el jugador usa el objeto. Elige una plantilla (curar, lanzar, abrir…) o crea la tuya.',
  // ---------- Micro-códigos
  'plantillas preconfiguradas': '**Plantillas**\nComportamientos ya hechos: moneda, puerta, trampa, plataforma que se mueve, enemigo que persigue… Elige una, cambia sus números y asígnala a un objeto.',
  'micro codigo': '**Micro-código**\nUn comportamiento pequeño para un objeto. Arriba tienes sus valores (se cambian sin programar). Si quieres, puedes abrir el código.\n\nSe asigna desde la Escena: selecciona el objeto → Inspector → Micro-códigos.',
  'referencia rapida': '**Referencia rápida**\nLas funciones que se pueden usar dentro de un micro-código, con un ejemplo de cada una. Solo hace falta si escribes código.',
  // ---------- Mundo
  'tuneles del mapa': '**Túneles del mapa**\nTúneles que atraviesan el terreno. Crea uno, coloca sus puntos y ajusta el ancho.',
  // ---------- Vehículos
  'vehiculos': '**Vehículos**\nCoches, barcos, helicópteros y aviones. Elige el tipo a la izquierda y ajusta su modelo, velocidad, asientos y controles.',
  'personaje de prueba': '**Personaje de prueba**\nUn muñeco para comprobar cómo se sube, se sienta y se baja del vehículo sin tener que jugar.',
  'asientos': '**Asientos**\nDónde se sientan el conductor y los pasajeros. Mueve cada asiento con las flechas hasta que el personaje quede bien.',
  'volante mando': '**Volante / mando**\nDónde está el volante o el mando: las manos del conductor se ponen ahí.',
  'luces': '**Luces**\nFaros y luces del vehículo: color, alcance y cuándo se encienden.',
  'entrar y bajar': '**Entrar y bajar**\nPor dónde sube y baja el personaje (lado de la puerta) y cuánto tarda.',
  // ---------- Audio
  'audio': '**Audio**\nLa música y los sonidos del juego.',
  'musica y sonidos libres en internet': '**Música y sonidos gratis**\nWebs con música y efectos que puedes usar gratis en tus juegos. Descarga el archivo e impórtalo aquí.',
  'musica': '**Música**\nLa música de fondo del juego. Puedes cambiarla luego desde la Historia (por ejemplo, música de combate).',
  'sonidos automaticos del juego': '**Sonidos automáticos**\nSonidos que el juego pone solo: pasos, saltos, golpes, coger cosas… Cambia cualquiera por uno tuyo.',
  'sonidos importados': '**Sonidos importados**\nTus archivos de sonido (MP3, OGG, WAV). Úsalos en micro-códigos, en la historia o como sonidos automáticos.',
  // ---------- Personajes
  'modelo': '**Modelo**\nEl aspecto 3D. Puedes usar el muñeco por piezas del editor o un modelo 3D importado (pestaña Modelos).',
  'identidad': '**Identidad**\nEl nombre del personaje y su papel: jugador, vecino, enemigo…',
  'animacion': '**Animación**\nQué animación usa en cada momento: quieto, andar, correr, saltar, atacar… Si falta alguna, añádela desde Mixamo en la pestaña Modelos.',
  // ---------- Zonas dinámicas
  'partes del modelo': '**Partes del modelo**\nLas piezas que forman el modelo. Puedes ocultar las que no quieras (un casco, un arma pegada…).',
  'zonas dinamicas': '**Zonas dinámicas**\nPinta las zonas que deben moverse solas: **tela** (capas, faldas), **pelo** o **cuerpo** (que rebota). Se mueven al andar y con el viento.\n\n**Consejo**\nPinta poco y prueba: si se mueve de más, baja la fuerza.',
  'colision de tipos dinamicos': '**Colisión**\nPara que la tela o el pelo no atraviesen el cuerpo. Sube el radio si se mete por dentro.',
  // ---------- Interfaz
  'pantallas': '**Pantallas**\nMenús y pantallas del juego: inicio, pausa, game over… Elige una para editarla.',
  'aplicacion': '**Aplicación**\nEl icono del juego y la pantalla de carga que se ve al abrirlo.',
  'hud integrado durante el juego': '**HUD**\nLo que se ve encima del juego mientras juegas: vida, monedas, munición, mapa… Activa lo que quieras mostrar.',
  'al pulsar': '**Al pulsar**\nQué hace este botón: empezar el juego, ir a otra pantalla, salir…',
  'mostrar un valor': '**Mostrar un valor**\nEnseña un número del juego en pantalla (puntos, vida, tiempo). Elige cuál y dónde.',
  'pantalla': '**Pantalla**\nLos elementos de esta pantalla. Arrástralos para colocarlos y cambia su texto, color y tamaño.',
  'juego': '**Juego**\nAjustes generales de esta pantalla dentro del juego.',
  'icono': '**Icono**\nLa imagen del juego en el escritorio y en el móvil. Mejor cuadrada y sencilla.',
  'pantalla de carga splash': '**Pantalla de carga**\nLo que se ve mientras el juego carga: imagen, título y color de fondo.',
  'indicador de accion': '**Indicador de acción**\nEl aviso que sale al acercarte a algo («E para abrir»). Cambia su aspecto aquí.',
  // ---------- Otros
  'particulas': '**Partículas**\nEfectos como fuego, humo, chispas o magia. Elige un efecto y ajusta color, cantidad y tamaño.',
  'z conquest': '**Z-Conquest**\nHerramientas especiales del juego Z-Conquest. Si no estás haciendo ese juego, puedes ignorar esta sección.',
};
