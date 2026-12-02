## Easy Game Developer

### Descargas
- **PC (Windows) — Instalador**: `EasyGameDeveloper-…-Windows-Instalador.exe` (asistente con accesos directos en el escritorio y el menú Inicio). Los proyectos se guardan en `Documentos/Easy Game Developer/proyectos`.
- **PC (Windows) — Portable**: `EasyGameDeveloper-…-Windows-Portable.exe` (se abre sin instalar).
- **Android**: `EasyGameDeveloper-…-Android.apk` (en el móvil, permite «instalar apps de origen desconocido»).

### Novedades
- 🔑 **ElevenLabs con claves restringidas**: si la clave no tiene permiso para leer las voces de la cuenta («No se pudieron leer las voces… 401»), ahora salen las 21 voces prediseñadas de ElevenLabs (hablan español) y un aviso de qué permiso activar para ver también las tuyas. Los errores explican el motivo real (permiso que falta, clave mal copiada…) y al pegar la clave se quitan los espacios.

### Anteriores (v0.1.60)
- ⏱ **La voz cabe siempre en el subtítulo**: ya no alarga el clip; la voz se ajusta a lo que dura el texto en pantalla. Se quita el silencio sobrante, se vuelve a generar más deprisa (Gemini: «deprisa y sin pausas»; ElevenLabs y la básica: más velocidad) y, si aún no cabe, se acelera sin cambiar el tono. Cada subtítulo muestra «⏱ la voz durará como máximo X s» y avisa si ha tenido que acelerarse mucho. Si cambias lo que dura el subtítulo, el botón avisa de que hay que rehacer la voz.

### Anteriores (v0.1.59)
- 🎙 **Voces realistas con emociones para los diálogos**: además de la voz básica (Piper, sin internet), ahora cada personaje puede hablar con **Gemini (Google)** —30 voces, tiene nivel gratuito— o con **ElevenLabs** —la más expresiva, con tus propias voces de la cuenta—.
- 😢 **Emoción en cada subtítulo**: normal, alegre, emocionado, triste, enfadado, asustado, nervioso, susurrando, gritando, cansado, sarcástico, serio, cariñoso, misterioso, riendo, llorando o dolorido.
- 🗣 **Forma de hablar de cada personaje** (Gemini): p. ej. «hombre mayor, voz ronca, acento andaluz», y acento por defecto (España, Canarias, andaluz, México, Argentina…).
- 🔑 **«Claves de voz»**: se pegan una vez y se guardan solo en este ordenador (la de Gemini es la misma que la de ⚙ IA). Lo generado queda en el proyecto como audio normal: el juego no necesita internet.
- «🔁 Rehacer voz (ha cambiado)» también avisa si cambias la emoción o la voz del personaje, y «🗣 Voces para todos» rehace solo lo que ha cambiado.

### Anteriores (v0.1.58)
- 🏃 **Movimiento a velocidad real aunque el juego vaya a pocos FPS**: antes, por debajo de 20 FPS todo iba a cámara lenta (el jugador parecía muy lento en mapas pesados como un edificio grande). Ahora va a su velocidad real hasta 10 FPS, moviéndose en pasos cortos para no atravesar paredes.
- ⚙️ **Velocidades del jugador** (🧍 Personajes → Jugador): andando (m/s), corriendo (× andar) y agachado (× andar).
- 🧎 **Agacharse con Ctrl** (mantener; en el móvil, botón 🧎): más bajo (pasa bajo mesas y conductos), más lento, no se levanta si no cabe de pie y Espacio lo levanta. Nuevas animaciones en 📦 Modelos → 🎬 Animaciones → 🧎 Agachado: quieto, girar, andar adelante, atrás y de lado (se asignan solas por nombre: crouch, sneak…). Condición «Agachado» en las reglas de animación y de sonido.
- 🧗 **Altura de enganche al saltar, por modelo y con gizmo**: en 📦 Modelos → 📝 Modelo (personajes), «Se engancha desde / hasta» y «Altura agachado». En la vista 3D salen como discos de colores con bolitas que se arrastran arriba y abajo.
- Ctrl en el juego ya no dispara atajos del editor (Ctrl+S, Ctrl+K…).

### Anteriores (v0.1.57)
- 🩹 **Arreglado: el editor no arrancaba** («Cannot set properties of null (setting 'onclick')») si la última vez el panel de abajo mostraba la Historia, la Galería u otra cosa en vez de la Consola.

### Anteriores (v0.1.56)
- 🗣 **Voces IA para los diálogos, gratis y en tu ordenador**: cada subtítulo de la historia tiene un botón **🗣** para convertirlo en voz. En la línea de tiempo de las cinemáticas sale dentro de cada clip de diálogo (🔊 cuando ya tiene voz), y en las fichas «Alguien habla», «Subtítulo», «Diálogo» y «Pregunta» de misiones, gatillos y capítulos. «🗣 Voces para todos» convierte de golpe los que faltan (Mayús+clic: rehacerlos todos).
- 🎭 **Una voz para cada personaje**: voces de España, México e inglés (Piper), con tono y velocidad propios. Cada personaje empieza con una voz distinta y se cambia en el inspector del diálogo («▶ Probar» para oírla). Si cambias el texto, el botón avisa de que hay que rehacer la voz.
- La voz se guarda como un sonido normal del proyecto: el clip se alarga solo si la voz dura más que el subtítulo, en el juego una frase corta la anterior, y el juego exportado no necesita nada más. La primera vez se descarga el motor (~30 MB) y cada voz (~30-75 MB); después funciona sin internet.

### Anteriores (v0.1.55)
- 🪟 **Paneles flexibles, como en Blender**: el panel izquierdo, el derecho y el de abajo tienen arriba a la izquierda un desplegable para elegir qué muestran: 🧰 Herramientas, 🔧 Inspector, 🌳 Jerarquía, 🖥 Consola, 🎬 Historia o 🗂 Galería. Si eliges algo que ya se ve en otro panel, los dos se intercambian. La elección se recuerda.
- 🎬 **La Historia, en el panel de abajo**: al abrir 🎬 Historia, la línea de tiempo de las cinemáticas (y las misiones, gatillos y capítulos) se abre abajo a todo el ancho, en vez de quedar apretada entre los dos paneles. Al salir, el panel de abajo vuelve a lo que tenía.
- 🗂 **Galería en un panel con arrastrar y soltar**: todos los modelos, personajes, Parts, equipo, sonidos, imágenes, micro-códigos y animaciones del proyecto (y lo guardado en la galería de otros proyectos, con 🌐), con búsqueda y categorías. Arrástralo a la escena 3D y se coloca donde lo sueltes: modelo → objeto, personaje → NPC, Part → pieza, equipo → recogible, sonido → 🔊 sonido ambiente, imagen → cartel. Los ⚡ micro-códigos y las 🎞 animaciones se sueltan encima de un objeto para ponérselos.
- 🔊 **Nuevo «Sonido ambiente»**: un sonido que suena en un sitio (un río, una radio, el viento…), más fuerte cuanto más cerca está el jugador. Volumen, distancia, en bucle o una vez al acercarse.
- 🖼 **Imagen en las primitivas** y nueva forma **Cartel (vertical)** para cuadros y pósteres.
- ↕ **Al subir la consola (o el panel de abajo), los paneles laterales y la vista 3D se acortan** en vez de quedar tapados: ya no se pierde contenido.
- ✨ **Entrada del logo NIR fluida**: un único giro continuo que frena poco a poco hasta su sitio, sin tirones, con el destello suave justo en el tono alto del sonido.

### Anteriores (v0.1.54)
- 🎼 **Nuevo sonido de la presentación**: un acorde suave que sube de tono en dos escalones con un soplo de aire, se asienta con un destello leve y se apaga despacio (sobrio y moderno, sin «aviso de megafonía»).
- ✨ **El logo NIR entra al ritmo del sonido**: gira y sube en los mismos dos tramos que el tono, llega con un destello justo cuando el acorde alcanza su nota y se queda quieto mientras el sonido se apaga.

### Anteriores (v0.1.53)
- 🧱 **Más paredes semitransparentes alrededor del jugador**: además de la que lo tapa, se aclaran (menos) las piezas a menos de 1 m de ella y las que están muy cerca de la línea entre la cámara y el jugador, a su misma altura. Antes solo se aclaraban las pegadas justo a la que tapaba.
- 🎼 **Nuevo sonido de la presentación (logo NIR)**: en vez del arpegio tipo «aviso de megafonía», un acorde amplio que florece en estéreo, un soplo de aire que crece hacia el logo y, al asentarse, un golpe grave suave con una única campana de cristal y una cola de reverb larga.

### Anteriores (v0.1.52)
- 🔎 **Buscador de sonidos arreglado**: no encontraba nada (p. ej. «car») porque el filtro «Efectos de sonido» dejaba fuera la mayoría de sonidos, que no indican su tipo. Ahora, si con los filtros no sale nada, se reintenta sin el filtro de tipo y, si hace falta, sin el de licencia (avisando de qué se quitó). Además busca también en **Wikimedia Commons** (todo libre, también para juegos comerciales), con autor y licencia de cada sonido.

### Anteriores (v0.1.51)
- 🤖 **Giro suave de los personajes controlados por micro-código**: al mirar hacia algo (`lookAt`) giran poco a poco en vez de dar un salto, y si el modelo tiene animaciones de giro (`idle_turn_L/R`, `run_turn_L/R`) se mezclan solas según lo rápido que giren. `lookAt(objetivo, { instant: true })` sigue girando de golpe.

### Anteriores (v0.1.50)
- 🧱 **Transparencia de la cámara más natural**: cuando una pared tapa al jugador se aclara mucho, y las piezas pegadas a ella (el resto de la fachada, esquinas, columnas a la misma altura) también se aclaran, pero menos. Los suelos, techos y otras plantas no se tocan.
- ⚡ **Sonidos por condiciones** (🎵 Audio), como las reglas de animación: «Al hacer algo» (p. ej. saltar con vida < 30 → jadeo, sustituyendo el sonido normal), «Al empezar a cumplirse» (entrar en el agua → chapuzón) y «Mientras se cumpla» en bucle (corriendo → respiración, vida baja → latido). Condiciones: vida, en movimiento, corriendo, en el suelo, en el agua, con arma, de noche, conduciendo o siempre. No suenan en las cinemáticas.
- 🎭 **Sonidos propios con nombre**: un nombre («jadeo», «alarma»…) con varias variantes (al azar o por turno). Se usan desde las reglas, en cualquier desplegable de sonidos o desde un micro-código: `api.sound.play('jadeo')`.
- 🔎 **Desplegables de sonido con buscador** (como los de modelos) en Audio, Interfaz, vehículos (claxon), historia y parámetros de micro-códigos.

### Anteriores (v0.1.49)
- 🎨 **Capas de material en 🧩 Parts y 📦 Modelos**: pon varios materiales uno encima de otro (madera con musgo arriba, metal con manchas de óxido, pared con suciedad abajo, nieve…). Cada capa tiene textura (de las incluidas o una imagen tuya), color, relieve, opacidad, rugosidad, metal y brillo, y cubre todo, solo arriba, solo abajo, a manchas o solo los lados.
  - Las capas se **pliegan y despliegan** (▾/▸), se encienden o apagan (👁) y se **ordenan arrastrándolas** por ⠿: la de más arriba de la lista se ve encima.
  - Capas rápidas: + Óxido, + Musgo, + Suciedad, + Nieve, + Pintura, + Madera.
- ↔️ **Texturas escalables a lo ancho y a lo alto por separado** (además de desplazar y girar), en las capas y en las texturas de las shapes de las Parts. Proyección «En metros» para que la textura mantenga su tamaño aunque escales la pieza.
- 🐞 Ya no aparece «null» suelto en ningún panel del editor.

### Anteriores (v0.1.48)
- 🔎 **Buscador de sonidos y música gratis** (🎵 Audio): busca entre cientos de miles de efectos y canciones con licencia libre (Freesound, Jamendo, Wikimedia… a través de Openverse, sin cuenta). Escucha con ▶ y pulsa «Añadir»: se guarda en el proyecto **y en la galería global**, con su autor y licencia. Opción «Solo los que se pueden usar en juegos comerciales».
- ✨ **Generador de sonidos y música**: botones de efectos (salto, moneda, láser, disparo, explosión, golpe, power-up, clic, daño, paso, magia, puerta), cada clic una variante nueva; y compositor de música en bucle por estilos (tranquila, aventura, tensión, batalla, misterio, chiptune, terror). **Con IA**: describe el sonido o la música y la IA que tengas configurada (vale una gratuita o local) diseña la receta; EGD la sintetiza en tu ordenador, gratis y sin conexión. Lo generado es tuyo y se guarda también en la galería global.

### Anteriores (v0.1.47)
- ⏳ **Pantalla de carga de verdad**: se queda hasta que el juego está listo (personajes y modelos cargados, mundo construido y texturas y materiales preparados en la tarjeta gráfica), así ya no se ve el mundo 3D congelado o a medias. Muestra qué está cargando («Cargando personajes y modelos 3/7…», «Construyendo el mundo…», «Preparando los gráficos…») y sale también al reiniciar o volver al menú.
  - Configurable en 🖼️ Interfaz → App: imagen de fondo a pantalla completa, logo, título, color de la barra, texto de carga, mostrar o no qué se carga y **consejos** (uno por línea, sale uno al azar).

### Anteriores (v0.1.46)
- 🎬 **En las cinemáticas no se vuelve nada semitransparente**: las paredes que tapan al jugador solo se aclaran mientras juegas, no en cinemáticas (aunque la cámara siga al jugador), menús ni pausa.

### Anteriores (v0.1.45)
- 📋 **Lista de objetos más cómoda**: lo seleccionado (uno o varios, desde la vista 3D o la lista) sale **arriba**, en amarillo, bajo «Seleccionado»; debajo sigue el resto **en orden alfabético**. La lista se desplaza sola para que veas la selección. Mayús+clic selecciona un rango tal y como se ve en la lista.
- 🐞 Quitado un «null» que aparecía en el panel izquierdo de Escena cuando el proyecto no tiene Parts propias.

### Anteriores (v0.1.44)
- 🎬 **Las intros de los juegos ya se ven**: la historia (y su cinemática de intro) empieza al pulsar «Jugar» en el menú de inicio. Antes arrancaba con el menú abierto, que tiene el juego en pausa: la cinemática se quedaba congelada en su primer fotograma y además tapaba el menú. Si el juego no tiene menú de inicio, empieza al momento como siempre.

### Anteriores (v0.1.43)
- 🧩 **Adornos en las Parts**: al añadir una shape (+ Caja, + Cilindro, + Modelo 3D…) a una pieza que ya tiene cuerpo, es un **adorno aparte**: se ve como un objeto separado con su propio material, textura o modelo (marcos de puertas y ventanas, pasamanos, zócalos…), los cutters también lo recortan y **ya no estira el modelo 3D** de la pieza. Se puede cambiar con «Adorno aparte» en cada shape; las cajas que ya habías añadido con el nombre por defecto pasan a ser adornos.
- 🧱 **Las construcciones con modelo 3D vuelven a chocar**: antes el jugador atravesaba las paredes que usaban un modelo; ahora chocan con la forma real del modelo (con sus huecos de puerta y ventana).
- 🔥 **Partículas rehechas**: llamas de verdad (imagen de llama con 4 variantes, punta hacia arriba), humo en bocanadas que giran, chispas con destello; el tamaño ahora es en metros reales; color en 3 tonos (inicial, medio y final); aparecen suaves sin saltos; el fuego **ilumina** alrededor con una luz que parpadea. Nueva plantilla **🏕️ Hoguera** (fuego + humo + chispas). Nuevos controles: Imagen, Giro, Color intermedio, Luz, humo y chispas.

### Anteriores (v0.1.42)
- 🚪 **Colisiones de construcciones arregladas**: las paredes con hueco (puertas, ventanas, cutters) y tus propios modelos de pared chocan con su forma real, no con una caja que tapaba el hueco. Ya se puede entrar por las puertas; las cajas simples siguen chocando como caja (rápido). Las balas también pasan por los huecos.
- 🎥 **La cámara siempre ve al jugador**: ya no atraviesa paredes finas ni se mete dentro. Las paredes y objetos que se ponen entre la cámara y el jugador se vuelven semitransparentes y vuelven a verse normales al dejar de taparlo (solo el terreno y las cuevas acercan la cámara).

### Anteriores (v0.1.41)
- 🧱 **Sin huecos junto a barandillas y muros de media altura**: en una esquina solo recorta la pieza que tapa toda la altura de la otra. Una barandilla ya no corta un muro alto (dejaba una franja abierta por encima); ahora es la barandilla la que termina contra la cara del muro.

### Anteriores (v0.1.40)
- 🌍 **El editor de Mundo muestra las construcciones igual que Escena**: aplica los mismos recortes entre piezas (las paredes cortan el suelo donde se tocan, el último muro manda en las esquinas y el techo tapa la punta del muro de abajo). Antes en Mundo se veían los suelos y muros solapados.
  - Los recortes solo se hacen donde una pared toca de verdad la pieza; si no hay nada, no se recorta.

### Anteriores (v0.1.39)
- 🎨 **Capas de pintura que se pueden volver a elegir**: lista de capas en el inspector; pulsa una para seguir pintando con ella. Cada pieza recuerda su capa activa (antes, al pintar otra pieza se creaban capas nuevas). ▲▼ para ordenar cuál se ve encima.
- 🧱 **La pintura respeta el relieve del objeto**: usa su normal map (o bump map) y su oclusión, así que en un muro de ladrillos la pintura y el musgo también se hunden en las juntas.
- 🐞 Quitado un «null» que aparecía en el inspector de piezas modulares sin variantes.

### Anteriores (v0.1.38)
- 🧱 **Editar varias piezas modulares a la vez**: selecciona varias del mismo tipo y en «🧱 Pieza modular» cambias a la vez variante, relleno al escalar, trozos 2×2 / mitades, rompible y ajustar a la rejilla.
- 🧩 **Decorar piezas con shapes propias**: en el editor de Parts cada shape (+ Caja, + Cilindro…) puede tener su propio material, color, textura (presets o una imagen tuya), repetición, rugosidad y metal. Ejemplo: el pasamanos de metal de una barandilla de madera.
  - Los cutters también recortan esas shapes; se puede desactivar con «Le afectan los cutters».

### Anteriores (v0.1.37)
- 🏷 **Logo sin «1.0 Alpha» pintado; la versión real se escribe debajo por código**:
  - En la barra de arriba, en la ventana de inicio y en Abrir proyecto.
  - En la ilustración de inicio, el texto pintado se cubre con la versión correcta.
  - Los iconos y las imágenes del instalador se rehicieron con el logo limpio.
  - Los juegos compilados muestran la versión de EGD bajo el logo de su presentación.
- Incluye el trabajo hecho en el PC:
  - 🧊 modelado 3D dentro de Modelos;
  - tipos de material (PBR, Toon, Sin luz, Emisión…);
  - reglas de animación;
  - modelos reutilizables hechos de piezas (prefabs);
  - mejoras del agente creador de juegos.

### Anteriores (v0.1.36)
- 📦 **Los modelos se guardan en GLB optimizado al importarlos**, el formato que mejor maneja el motor:
  - Los FBX, OBJ y ZIP se convierten, y los GLB se optimizan. En las pruebas: 59,7 MB → 14,6 MB y 1,6 MB → 150 KB.
  - Los materiales clásicos pasan a PBR.
  - Los modelos que ya tenías en FBX tienen el botón «⚡ Convertir a GLB optimizado».
- 🦴 **Huesos con nombres de Mixamo**:
  - Los esqueletos humanos (Unreal, Blender, Unity…) se renombran como los de Mixamo al importar.
  - Ahora también se reconocen el cuello y los dedos, así que las animaciones encajan entre personajes distintos.
- 🎞 **Biblioteca de animaciones** (🧍 Modelos → «🎞 Biblioteca de animaciones»):
  - Las animaciones se importan una vez y las pueden usar todos los personajes. Aparecen con 🎞 en sus listas y se adaptan solas a cada esqueleto.
  - Cada una tiene su vista previa en GIF, y también se guardan en la galería de la app.
  - **Se llenan de tres formas**:
    - Arrastrando archivos FBX, GLB o ZIP.
    - Con **🎁 Packs gratis**: las dos Universal Animation Library de Quaternius, con 84 animaciones CC0 en total (andar, correr, combate, espada, escudo, zombi, granja…).
    - Con **🧍 Abrir Mixamo** (versión de escritorio): entras con tu cuenta y lo que descargues entra solo en la biblioteca.
- 🧍 **Exportar para Mixamo**: un ZIP con el modelo (OBJ + texturas) listo para subirlo a mixamo.com y que le ponga huesos y animaciones.

### Anteriores (v0.1.35)
- 🧱 **Arreglo: los muros ya no asoman entre las baldosas del suelo o del techo**:
  - En edificios con pintura (calcomanías) en los muros, el recorte de suelos y muros fallaba entero y no se aplicaba nada. Ahora la pintura no lo impide.
  - Los muros interiores bajo un techo sin nada encima se cortan por debajo de la cara del suelo.
  - Las baldosas vecinas se solapan 3 mm para que no se vean rendijas.
  - Las puntas de muro que asomaban en algunas esquinas ya no parpadean.
- 🗂 Arreglo: los proyectos guardados con doble extensión (p. ej. `la-comuna.egdg.gdeg`, de versiones anteriores) vuelven a guardarse como `la-comuna.egdg`.

### Anteriores (v0.1.34)
- 🏠 **Techos sin nada encima tapan los muros**:
  - Si sobre el borde de un techo no se construye nada, el techo llega hasta la cara de fuera del muro de abajo y el muro se corta por debajo del techo.
  - Si por ese lado sigue subiendo un muro, el muro recorta el techo como antes.
  - Dos techos pegados se encuentran en el centro del muro que comparten.

### Anteriores (v0.1.33)
- 🧱 **Esquinas de muros limpias**: cuando dos muros hacen esquina o se cruzan, el último colocado recorta a los demás como un cutter.
  - En una esquina en L, además se alarga lo justo para cerrar el hueco de fuera.
  - Si choca en medio de otro muro (forma de T), termina contra su cara.
  - Ya no hay trozos montados ni parpadeos.
- ✂ **Piezas partidas en 4, como en Fortnite**: en el Inspector, los suelos, muros (también con puerta o ventana), muros bajos y tejados tienen una cuadrícula de 2×2. Pulsa un trozo para quitarlo o volver a ponerlo.
  - Hay atajos para quedarte con una mitad.
  - Sirve para hacer muros a media altura, cuartos de muro o huecos de escalera en suelos y tejados. Lo que queda sigue encajando en la rejilla.
  - En los tejados, la parte quitada ya no se pisa.

### Anteriores (v0.1.32)
- 📦 **Modelos comprimidos**: ahora se abren los GLB comprimidos con Draco, meshopt y KTX2 (muy comunes en Sketchfab y Blender). Antes no cargaban.
- 🖼 **Tamaño máximo de texturas** (🖥 Gráficos, según la calidad: 512 · 1024 · 2048 · 4096 px). En la prueba, un personaje con texturas de 4096 px pasó de **1037 MB a 434 MB** de memoria gráfica con 2048 px. En móvil es la diferencia entre ir o cerrarse.
- ⚡ **Optimizar modelo** (🧍 Modelos → Modelo, solo GLB): texturas a WebP (y más pequeñas si quieres), geometría comprimida sin pérdida y animaciones sin claves repetidas.
  - En las pruebas, un personaje de 62,6 MB pasó a 13,1 MB y otro de 1,7 MB a 154 KB, con las mismas mallas, huesos y animaciones. Las capturas comparadas salen prácticamente iguales.
  - Se puede deshacer con Ctrl+Z.
- 🎮 **Al compilar un juego, los modelos GLB se optimizan solos**: el juego ocupa menos y carga antes.

### Anteriores (v0.1.31)
- 🧱 **Suelos y paredes ya no se montan**: en los pisos de arriba el borde del suelo y la parte alta de la pared de abajo ocupaban el mismo sitio y parpadeaban. Ahora cada pared recorta el borde del suelo que pisa, como un cutter. Y donde el suelo descansa sobre pilares, el suelo corta la punta del pilar. Se recalcula solo al mover, añadir o borrar piezas, y vale también para las piezas de 🧩 Parts.
- 🗂 **Nueva extensión .egdg y se abre con EGD**: los juegos se guardan ahora como **.egdg** (los .gdeg y .json anteriores se siguen abriendo y al guardar pasan a .egdg). Con doble clic se abre el proyecto directamente. Si EGD ya está abierto, se abre en esa ventana. Tienen su propio icono (el de EGD dentro de un recuadro). Necesita la versión con instalador.
- 🎬 **Presentación en todos los juegos compilados**: «Hecho con Easy Game Developer» y el logo de Nerds in Room al arrancar (unos 3 s; un toque o una tecla la salta). Después sale la pantalla de carga del propio juego.
- 🔧 **Arreglo**: los juegos exportados en una carpeta no arrancaban porque faltaban archivos de three.js (cargadores OBJ/TGA, calcomanías…). Ahora se copian todos los que usa el motor.

### Anteriores (v0.1.30)
- 🔭 **Versiones simplificadas para la distancia (LOD)**: al jugar, los modelos con muchos triángulos reciben dos versiones más ligeras (≈40 % y ≈12 %) y se cambia según lo grande que se ven. En la prueba, 6 modelos de 100 000 triángulos bajaron de 663 000 a 450 000 triángulos dibujados por fotograma, sin diferencia visible.
  - Comparten los vértices del original: casi no gastan memoria y funcionan también con personajes animados.
  - La física sigue usando el modelo completo: se choca exactamente igual.
  - 🖥 Gráficos → «Versiones simplificadas lejos (LOD)»: desde «Máximo detalle» hasta «Lo más rápido», o desactivadas. F3 muestra cuántos triángulos se ahorran.
- 📋 **Copiar la consola**: botones «Copiar todo» y «Copiar errores» para pegarla donde haga falta.

### Anteriores (v0.1.29)
- 💡 **Luces de verdad**: bombilla (en todas direcciones) o foco (lámpara de techo, linterna), con apertura, borde suave, sombras opcionales y bombilla visible.
- 🎯 Los **marcadores de misión** se pegan al borde de la pantalla cuando el objetivo está detrás o fuera de vista.
- 👁 Micro-códigos: `api.lineOfSight(a, b)` (¿se ven?), `api.camera`, `self.face(objetivo)` y botones táctiles extra en Android (`api.touch.add`).
- ⚡ Dibujo por lotes (v0.1.28) compatible con todo lo anterior: los muros en lote siguen tapando la línea de visión.

### Anteriores (v0.1.28)
- ⚡ **Dibujo por lotes**: las casas, muros, árboles y objetos que se ven igual se dibujan juntos. En la Isla de San Borondón el juego pasa de 713 a 224 llamadas a la tarjeta gráfica por fotograma (−69 %), con la misma imagen. Rinde mucho mejor en ordenadores modestos y en Android.
  - Los objetos siguen siendo sólidos, se pueden romper, mover con micro-códigos y ocultar: el lote los sigue.
  - Se puede desactivar en 🖥 Gráficos → «Dibujo por lotes».
- La guía de Primeros pasos ya no aparece encima del juego.

### Anteriores (v0.1.27)
- 🌱 **Modo Básico / 🛠 Avanzado** (arriba, junto al editor): en Básico se esconden las opciones técnicas y quedan solo las esenciales (en Mundo, por ejemplo, de 81 opciones a 32). Las personas nuevas empiezan en Básico; si ya usabas la app sigues en Avanzado. Se cambia cuando quieras.
- 💡 **Palabras explicadas**: las opciones con subrayado punteado (Física, Posición, Rugosidad…) explican qué son al pasar el ratón.
- ❓ **Las ayudas «?» vuelven a funcionar**: un error impedía que se abrieran. Además, 57 secciones que solo tenían un texto genérico tienen ahora una explicación de verdad.
- 📭 **Pantallas vacías con sentido**: si no hay modelos, micro-códigos u objetos de equipo, se explica qué son y cómo crear el primero.

### Anteriores (v0.1.26)
- ☀️ **Luz y reflejos del cielo (IBL)**: el cielo ilumina y se refleja en los materiales según la hora y el clima. Metales, plásticos y superficies brillantes ya no salen planos u oscuros. Se puede desactivar en 🖥 Gráficos.
- ❓ **Centro de ayuda** (F1 o ❓ arriba): guía «Tu primer juego en 7 pasos», qué hace cada editor, palabras que verás, preguntas frecuentes y atajos, con buscador.
- ✅ **Primeros pasos**: la primera vez aparece una lista que se marca sola mientras aprendes (terreno, objetos, jugar, personaje, micro-código, IA, guardar), con botones para ir a cada sitio.

### Anteriores (v0.1.25)
- ⬇ **Actualizaciones automáticas**: la app comprueba al abrirse (y cada 4 horas) si hay una versión nueva en GitHub y te avisa. El botón **⬇ azul** de arriba a la derecha te pregunta si quieres actualizar: se descarga, se comprueba y se instala sola, y la app se vuelve a abrir actualizada. Antes de reiniciar te pregunta por los cambios sin guardar.
  - **Instalador**: se instala en silencio. Si eliges «Más tarde», se instala al cerrar la app.
  - **Portable**: se descarga el .exe nuevo junto al actual y se abre en su lugar.
  - **Android**: te ofrece descargar el .apk nuevo.
- Paleta de comandos (Ctrl+K) → «Buscar actualizaciones».
- ⚠ Esta es la primera versión con actualizador: hay que instalarla a mano una vez; las siguientes ya llegarán solas.

### Anteriores (v0.1.24)
- 🤖 **IA con todos los modelos de OpenCode**: nueva sección **OpenCode Zen** (una sola clave para Claude, GPT, Gemini, Grok, Qwen, Kimi, GLM, DeepSeek, MiniMax…; la lista se descarga aunque aún no tengas clave) y **Más proveedores**: todos los del catálogo que usa OpenCode (OpenRouter, Groq, Mistral, xAI, DeepSeek, Together, Fireworks, Cerebras…).
- 🔷 **Sección propia de Gemini** y de cada proveedor: clave, buscador de modelos con contexto y precio, **Probar conexión** y «Usar este proveedor». Ves de un vistazo cuáles tienes configurados.
- ⏱️ La IA enseña **lo que lleva escrito** y se puede **cancelar** (también el Agente al pulsar Parar).
- 🔎 **Paleta de comandos** (Ctrl+K o 🔎): busca y ejecuta cualquier acción, editor, modelo, personaje, micro-código u objeto de la escena.
- 🩺 **Problemas del proyecto** (Ctrl+Shift+P): modelos sin archivo, referencias rotas, micro-códigos con errores… con un clic vas a cada uno. Al abrir un proyecto con errores te avisa.
- 📊 **Monitor de rendimiento** (F3): FPS, peor fotograma, llamadas de dibujo, triángulos y memoria, con gráfica.
- 🕘 **Copias de seguridad automáticas**: cada vez que guardas, la versión anterior se guarda (las 15 últimas) y puedes volver a ella desde la paleta («Copias de seguridad»).
- ⌨ **Atajos de teclado** (F1).

### Versiones anteriores
- 🛠️ **Arreglado**: la app instalada se quedaba en el splash y la ventana salía vacía (faltaban los cargadores 3D de three.js en el paquete). Si algo impide arrancar, ahora se ve el motivo en vez de quedarse colgada.
- 💿 **Instalador para Windows** con los logos de EGD y Nerds in Room, en español, eligiendo carpeta y con accesos directos. Icono de EGD en la app.
- 🦴 **Huesos**: colocación automática mucho mejor (cadera por la entrepierna, codos, muñecas, rodillas y tobillos centrados en el brazo/pierna; ya no se salen del cuerpo por armas o mochilas).
- 🦴 Se ve **en vivo** lo que mueve cada hueso (colores) mientras colocas los puntos o cambias el alcance.
- 🦴 Manos, muñecas, pies y tobillos **cogen menos** piel: se acabaron las deformaciones del antebrazo y la espinilla.
- 🦴 Al volver a «Huesos» salen **como los dejaste**, y puedes **actualizar los huesos del mismo modelo** sin perder sus animaciones.
- 💾 Los juegos se guardan ahora como **`.gdeg`** (los `.json` antiguos se siguen abriendo).
- 💾 Aviso de **cambios sin guardar** al salir, abrir o crear otro proyecto (Guardar / No guardar / Cancelar).
- 📂 Nueva ventana de **Abrir / Nuevo** como la del inicio: plantillas, proyectos recientes y «Cargar desde carpeta».
- 📦 Formato **Objeto EGD (.egdo)** para llevar modelos con telas, animaciones y ajustes a otro proyecto.
