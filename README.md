# Easy Game Developer

Motor de juegos 3D para PC con **terrenos modulares**, hecho con **Electron + JavaScript + three.js**.
Permite crear un juego de principio a fin: mapa, escena, personajes, animaciones, equipo, lógica (micro-códigos) y exportación.

## Instalación

```bash
npm install
npm start          # abre el editor
npm run dev        # abre el editor con las DevTools
```

## Editores

| Pestaña | Qué hace |
|---|---|
| 🗺️ **Mundo** | Terreno por casillas en estilo **suave** (bordes redondeados + fundido entre materiales, ajustables) o **bloques**. **Caminos**: tierra, grava, empedrado, carretera con líneas, rampas/terraplenes y puentes de madera, piedra o carretera con pilares y barandillas automáticos; "Adaptar terreno al camino" explana el suelo. **Uniones**: los puntos se pegan a otros caminos (Alt para no pegar) y se forman solos cruces en T y en X con pasos de cebra, desvíos ("Nuevo camino desde este punto") y puentes unidos a la carretera; dos caminos del mismo tipo unidos por el extremo se convierten en uno. Herramientas: pintar materiales, elevar/bajar, aplanar, rampas, agujeros, decorado modular (árboles, rocas, muros, casas…), generador (isla, colinas, montañas, cañón), cielo/sol/niebla. **Guardar/Cargar mapa en JSON.** |
| 🧊 **Escena** | **Construcción modular** con medidas estándar (celdas de 4 m, plantas de 3 m): suelo, muro, muro con puerta, muro con ventana, barandilla, pilar, escalera, escalera de ida y vuelta, tejado inclinado, tejado pirámide y hastial, en 7 materiales. Cada pieza puede ser **rompible o irrompible** (la vida depende del material). Prefabricados: casa, casa canaria de 2 plantas con balcón, torre de vigilancia y muralla. Editor 3D: añadir primitivas, personajes (NPC), recogibles, luces, zonas y punto de inicio. Mover/rotar/escalar con gizmo (W/E/R), ajuste (G), duplicar (Ctrl+D), inspector y asignación de micro-códigos con parámetros. |
| 🚗 **Vehículos** | En Escena → Vehículos: **coche, buggy todoterreno, lancha, helicóptero y avioneta**. En el juego se sube y se baja con **E**. Velocidad, aceleración, giro y color configurables; la cámara se coloca detrás sola. Plantilla *Vehículo: gasolina* con círculo en la mira. |
| 🎬 **Animaciones de modelos** | En 📦 Modelos o en Personajes → 🎬 Animaciones: **carga varias animaciones FBX/GLB a la vez** (o arrástralas), se asignan solas por el nombre y se cambian en los desplegables (reposo, andar, correr, saltar, atacar, usar, golpe, morir) + **animaciones extra con nombre** para los micro-códigos (`self.play('bailar')`, con opción de bucle). Se adaptan solas al esqueleto (nombres `mixamorig:`, `mixamorig9:`, `mixamorigHips`… y cadera en cm o m). Se pueden copiar las animaciones de otro modelo. |
| 🔁 **Cambiar el modelo de cualquier cosa** | Decorados (árboles, rocas…), piezas de construcción (muros, suelos, tejados, escaleras…), vehículos, primitivas, objetos compuestos y armas/objetos de equipo pueden usar un **modelo FBX/GLB propio**: para **todos los de un tipo** (📦 Modelos → «Usar este modelo en lugar de…», o el botón «Aplicar a todos» de la Escena) o **solo uno** (Escena → 🧊 Modelo 3D; Equipo → 🧊 Modelo 3D). Se ajusta solo al tamaño del original (estirado, misma altura, mismo largo o tamaño real) con giro, escala y desplazamiento; la forma original queda invisible como colisión. |
| 💧 **Agua** | Herramienta 💧 Agua (Mundo): pinta, rellena como un cubo, quita o copia el nivel. Cada agua tiene **nivel y profundidad**; si alrededor no hay terreno que la retenga se levantan **bordes** solos. Agua a distinta altura → **cascadas** con espuma y vapor en la base. Superficie con olas, **ondas físicas reales** (simulación) que reaccionan al ratón/dedo, al jugador, NPC, vehículos, objetos y disparos según su tamaño, **reflejos reales**, color según la profundidad, transparencia, espuma en las orillas; se **nada** en el agua profunda. Todo configurable (colores, opacidad, claridad, olas, velocidad, fuerza de las ondas, reflejos…) con ajustes rápidos: cristalina, mar, pantano. Micro-códigos: `api.water.ripple(x, z, radio, fuerza)`. |
| 🌊 **Agua realista** | Olas de viento con la física real del agua y oleaje que crece con la profundidad, **solo en agua abierta** (zonas de más de 4×4 casillas: mar y lagos). El agua estrecha (por ejemplo una línea de 2 casillas) es un **río**: sin olas, con espuma en los bordes y fluyendo solo hacia el mar o lago más cercano o hacia su cascada de salida (si está suelto, hacia su extremo más bajo). La corriente también se puede pintar a mano (💧 → 🌊 Corriente) y arrastra al jugador, peces y espuma. Orillas del mar con espuma que va y viene y olas que rompen. **↕ Profundidad** para cambiar el fondo de un agua existente. Texturas propias para agua y espuma. |
| 🐟 **Vida marina** | Lista de **especies** editable: algas (**alga cinta** como césped, larga, ondulada, con bordes oscuros y centro claro; kelp, hierba marina, coral, esponjosa, abanico; o tus SVG/PNG), piedras, caracoles, crustáceos y peces. Cada especie tiene **dónde vive** (ríos, mar o ambos), cantidad, tamaño, colores y su propio **modelo 3D** o imagen. Las algas **se apartan al tocarlas** (jugador, objetos o el ratón en el editor). Los peces comen según su especie (algas o caracoles/cangrejos) y huyen si te acercas. En los ríos hay **salmones que nadan río arriba y saltan fuera del agua** contra la corriente (cualquier pez puede saltar activando la opción). |
| 🤿 **Bajo el agua** | Bucear: **C** o **Ctrl** para bajar, **Espacio** para subir. Con la cámara dentro del agua: tinte y niebla del color del agua, ondulación, rayos de luz, burbujas al entrar y al respirar. Al salir, **gotas invisibles en la cámara** que resbalan y deforman la imagen como el agua real. Lo que entra en el agua queda **mojado**: brilla con reflejo de agua hasta la altura a la que se mojó y se va desvaneciendo; al salir caen gotas transparentes pequeñas durante unos segundos, cada vez menos, hasta parar. |
| 🌊 **Mareas, espuma y chapuzones** | **Mareas** desde micro-códigos: `api.water.setTide(metros, segundos)` sube o baja toda el agua poco a poco (la lava no) y `api.water.tide` da la altura actual. Al bajar la marea aparece la orilla y nadar/bañarse sigue el nivel nuevo. Plantilla de ejemplo **«Mundo: Mareas»** (marea alta y baja con aviso; se añade sola a los proyectos). **Espuma realista** simulada: nace en los choques, en las estelas de lo que se mueve y en las crestas fuertes, y se deshace poco a poco en encaje y burbujas; las orillas tienen espuma que va y viene con las olas. **Chapuzones**: cuando algo cae al agua, según su **peso y velocidad**, el agua sube como una corona con la forma (elipse) y el tamaño del objeto, rebota en una columna central, se rompe en gotas que caen y vuelven a hacer ondas pequeñas, y deja espuma. Peso: jugador 70 kg (parámetro `masa`), objetos por volumen o `self.mass`. A mano: `api.water.splash(x, z, tamaño, masa, velocidad)` y `api.water.foam(x, z, radio, cantidad)`. |
| 🌋 **Lava** | En la misma herramienta (💧 Agua / Lava → 🌋 Lava), con altura y profundidad (1 m y 1 m por defecto). **Se desborda**: si sobrepasa el borde de su hueco, cae y baja por la ladera siguiendo lo más bajo del terreno. Las coladas que van juntas **se unen y se hacen más gruesas** (una sola capa de lava con relieve, no líneas finas), los bordes se enfrían antes, y al final queda **roca solidificada**. **Enfriamiento** (s) = tiempo que tarda en solidificarse desde que sale; la colada mide enfriamiento × velocidad y en el juego avanza desde el punto de fuga. **Burbujas** que crecen y revientan con salpicaduras, y de vez en cuando la fuente **escupe gotas de lava** que vuelan, caen y se enfrían en el suelo (de naranja a roca negra). Rellenar (🪣) llena solo hasta el borde y lo que sobra se desborda por el punto más bajo. Quema al tocarla (también la colada caliente). Ajustes en 🌋 Lava. |
| ⛏️ **Cuevas y túneles** | Herramienta ⛏️ Cuevas: **Excavar** (clic o arrastrar sobre una ladera o pared: abre hueco hacia donde miras; se puede seguir excavando dentro para hacer galerías), **Rellenar** con roca, y **Túnel** (clic en la entrada, en la salida y en puntos intermedios; Enter para terminar; suelo plano, radio y altura con 🎯). Donde hay cuevas el terreno pasa a ser 3D (vóxeles) solo en esa zona: césped fuera, roca dentro (más oscura cuanto más hondo). En el juego se camina por dentro, el techo y las paredes chocan, y la cámara no atraviesa la roca. Se guarda en el mapa (`world.caves`). |
| 🚗 **Editor de vehículos** | Pestaña 🚗 Vehículos: ves un personaje sentado dentro de cada tipo de vehículo y colocas con el ratón los **asientos** (🔵), las **puertas** por donde se entra (🟢) y el **volante o mando** (🟠, con radio e inclinación). Varios asientos (conductor y pasajeros), modelo 3D propio del vehículo y botón ▶ Probar entrar. En el juego, al pulsar E el personaje va a la puerta, entra y se sienta al volante (se le ve a través de los cristales). Animaciones nuevas de los modelos: **Sentado (vehículo)** y **Entrar al vehículo** (se asignan solas con archivos como «Sitting» o «Entering Car»). Si no hay animación, todo se hace con **IK**: cadera en el asiento, pies al suelo del vehículo y manos en el volante; si la hay, el IK de manos, piernas y cadera se puede activar con su fuerza (0–1). |
| 💺 **Asientos, posturas y entrar** | Cada asiento tiene su propio IK: el conductor agarra el volante; los pasajeros ponen manos (🟪) y pies (🟦) en sus propios puntos, que se mueven con el ratón en 🚗 Vehículos para hacer cualquier postura (con fuerza de manos, piernas y cadera por asiento). En el juego, al acercarte a una puerta aparece un **rombo** con el texto «Entrar (Asiento)» (estilo GTA) y entras por ese asiento: si es de pasajero no conduces. Se baja por la puerta de su asiento. El indicador se cambia en 🖼️ Interfaz → Indicador de acción (forma, colores, texto, tecla o imagen propia). |
| 🚪 **Entrar y bajar del vehículo** | La postura que lleva el jugador (andando, quieto, saltando…) se funde con la de entrar. Nueva animación **Bajar del vehículo** (`exit`; se reconoce sola con nombres como *Exiting Car* / *Get Out*); sin ella se baja con IK (la entrada al revés). Al terminar se funde con lo que haga el jugador. En 🚗 Vehículos: ▶ Probar entrar / ▶ Probar bajar. |
| 🔭 **Distancias de visión** | En 🖥 Gráficos: **Distancia de objetos**, **Distancia de detalles** (césped, flores y decorado pequeño; el césped se dibuja por trozos de 16 m y se encoge suavemente en el borde) y **Distancia de vida marina** (algas, peces, piedras y bichos; los lejanos no se simulan). Cada calidad trae las suyas. En el editor se ven todos los objetos. |
| 🚇 **Túneles (como los caminos)** | En ⛏️ Cuevas → 🚇 Túneles: lista de túneles (seleccionar, renombrar, borrar), **+ Nuevo túnel** y clic en la entrada, los puntos intermedios y la salida. Los puntos se **arrastran con el ratón**, **R/F** los suben y bajan, **Supr** los borra. Se pegan a los puntos de otros túneles (cruces y galerías) y si dos extremos se tocan, **se unen en uno**. Radio por túnel (el suelo no se mueve al cambiarlo), curvas suaves, invertir, «A ras de suelo» y «Nuevo túnel desde este punto» para ramales. Los **vehículos** entran y circulan por dentro (usan el suelo del túnel, chocan con paredes y techo, el helicóptero no atraviesa la roca y al bajarte sales dentro del túnel). |
| 🎬 **Animaciones profesionales de personaje** | En 📦 Modelos → Animaciones, por grupos: **Movimiento** (reposo, girar en el sitio, andar, andar de lado, correr sin arma / con arma cuerpo a cuerpo / con arma de fuego, correr de lado, saltar, trepar, salto de cabeza), **Agua** (flotar quieto, girar flotando, nadar, nadar de lado), **Cuerpo a cuerpo** (combo de golpes ilimitado: al poner uno aparece el siguiente; ataque de cerca que empuja con fuerza configurable; ataque corriendo), **Arma de fuego** (disparo) y **Recibir golpe** (cuerpo a cuerpo / con arma de fuego). Las de lado (↔) se ponen de un lado y se marca Derecha/Izquierda: el otro lado se crea solo en **espejo** (como «Mirror» de Mixamo). Las que no se ponen no se usan. Se asignan solas por el nombre del archivo de Mixamo. |
| 🧗 **Trepar, orillas y salto de cabeza** | Espacio delante de un muro, roca o cualquier cosa sólida que se alcance con las manos: trepa (animación «Trepar» si la hay) y las manos se agarran al borde con IK. Nadando junto a la orilla la mano más cercana se agarra al borde; Espacio para salir del agua trepando. Al saltar hacia agua profunda se tira de cabeza: el cuerpo gira, entra en el agua, baja y sube nadando. Clic derecho (o arma de fuego en la mano) = apuntar: el personaje mira a la cámara y se mueve de lado. Sin nada en la mano, clic = puñetazos en combo. |
| 💧 **Agua y bajo el agua** | El agua llega hasta las paredes y orillas siguiendo la forma redondeada del terreno (ya no se ve cuadrada); las cascadas salen del mismo borde y el agua de abajo llega al pie (sin huecos); espuma más fina. Al meter la cámara en el agua ya no se congela la imagen: los efectos (lente, gotas, burbujas, salpicaduras) se preparan durante la pantalla de carga y la niebla del agua no recompila los materiales. |
| 🚀 **Carga de modelos** | Los modelos FBX/GLB se leen una vez y quedan en memoria: cada sección y cada copia en la escena reutiliza el mismo modelo (antes se copiaban las texturas en cada copia y un GLB grande tardaba minutos al cambiar de sección; ahora menos de un segundo). Las animaciones adaptadas también se guardan, y las colisiones exactas se reutilizan al volver a jugar. Pantalla de carga al subir modelos y animaciones, y aviso «Cargando modelos 3D…» mientras se preparan. |
| 🧱 **Sin choques con cosas invisibles** | Todo lo sólido choca por su forma (colisión exacta por defecto también en decorado, primitivas y objetos compuestos; los que se mueven y los vehículos, con una caja por pieza), no con una caja que lo abarca todo. Las colisiones solo cuentan lo que se ve: no las mallas ocultas de los modelos exportados, ni la forma original que tapa un modelo, ni los faros y haces de luz de los vehículos. El tamaño de los modelos también se mide solo con lo visible. |
| 🗂 **Galería de EGD** | Todo lo que creas se guarda en una galería compartida por **todos tus proyectos**: personajes (con modelo y animaciones), vehículos (configuración, asientos, IK y modelo 3D), objetos o grupos de la escena, modelos 3D, equipamiento, micro-códigos y sonidos. Se guarda sola al guardar el proyecto y 20 s después de cada cambio (se puede desactivar). Botón **🗂 Galería** arriba: filtra, busca y pulsa **➕ Añadir**; se trae también todo lo que necesita. En la Escena: **⭐ Guardar en la galería** para un objeto, un grupo seleccionado o un vehículo. En la app de escritorio vive en la carpeta de datos de EGD (botón 📁 Abrir carpeta). |
| 🌗 **Hora del día y ciclo día/noche** | En 🗺️ Mapa → «Hora del día»: hora (0-24), amanecer y anochecer, y **ciclo día/noche** con la duración de un día en minutos reales. El sol cruza el cielo, atardece en naranja, de noche hay luna y estrellas. Micro-códigos: `api.world.setTime(h)`, `api.world.time`, `api.world.setDayCycle(true, min)`, `api.world.isNight`. |
| 🌦️ **Clima combinable** | En 🗺️ Mapa → «🌦️ Clima»: **lluvia, charcos, nublado, sol, viento huracanado, rachas, rayos y niebla** con presets (tormenta, huracán…). Varias capas se aplican **a la vez** y cambian suavemente: el cielo se oscurece, el sol se atenúa, la lluvia cae con viento y salpica, los rayos dan un destello y trueno, el viento mueve hierba, pelo y ropa. La lluvia usa **las mismas gotas refractivas que dejan los modelos**, **moja a jugador y NPC** y va formando **charcos con contorno irregular y agua realista**; la tierra se oscurece donde más agua se acumula y, al parar la lluvia, los charcos se encogen y se desvanecen al ~10% de su profundidad mientras los modelos gotean hasta secarse. **Los charcos se configuran dentro de cada tipo de lluvia** (y de cada tipo de nieve al derretirse): reacción y velocidad de onda, tinte, facilidad de secado, facilidad de expansión y viscosidad; en Clima solo está la intensidad global «Charcos». Cada gota baja por la superficie más baja, sin subir a tiles más altos, y se para en suelos, tejados y objetos reales. La lluvia **moja desde arriba hacia abajo** (como los charcos mojan desde la parte sumergida hacia arriba). Botón **«▶ Preview clima»** para verlo todo en el editor sin iniciar la partida. Hay **tipos de lluvia** configurables: **cantidad de gotas sin límite** (es un valor libre, 0 = sin gotas), **tamaño real de la gota en metros** (0 = automático según la intensidad) y su factor, **billboard estirado** con control del estiramiento, color, textura, mapa de normales, brillo, dureza/metal, emisión e intensidad, opacidad. Los presets son Lluvia, Radioactiva, Lava y Plasma, y se pueden crear otros. Se eligen en Clima, con `api.weather.rainType(id)` o desde una acción de Historia `{ do: 'weather', rainType: 'radioactiva' }`. También hay **nieve combinable con la lluvia**: copos procedurales de seis brazos con **tamaño real en metros** (2–26 mm), **velocidad de caída**, **cantidad libre** y **tipos de nieve** propios. Los copos se acumulan donde aterrizan —suelo, tejado, coche o personaje— y el manto **se extiende de forma fluida, sin saltos ni círculos marcados**; al pisarlo queda una **huella hundida con normal map procedural** y **solo se derrite cuando deja de nevar**; al derretirse, **moja desde el contacto hacia abajo** con más rapidez cuanto más área se moja, y genera un charco con el tinte y la onda configurados en su tipo de nieve. Si hay un techo, la nieve se queda en el tejado y no afecta a lo de debajo. Ajusta **todo el copo** —cantidad, tamaño, velocidad, acumulación, expansión, deshielo, altura del manto, color, textura y charco— en cada tipo, en «❄️ Tipos de nieve» (igual que las gotas de lluvia); en Clima solo están «Nevada (cantidad)» y el tipo elegido. Presets `nevada` y `ventisca`, `api.weather.nieve(v)`, `api.weather.nevada()`, `api.weather.ventisca()`, `api.weather.snowType(id, { drops, flakeSize, fallSpeed, build, spread, melt, height, color, opacity, texture, puddle })` y `api.weather.clearSnow()`. Se activa desde **cualquier gatillo de Historia** (tiempo, llegar a una zona, hablar con un NPC, flag, evento propio…) con la acción «Cambiar el clima», o desde micro-códigos: `api.weather.set({ rain: 1, clouds: 1, wind: 1, lightning: 0.8, puddles: 1 }, 3)`, `api.weather.tormenta()`, `api.weather.huracan()`, `api.weather.lluvia(v, segs)`, `api.weather.nublado(v)`, `api.weather.soleado(v)`, `api.weather.viento(fuerza, segs, dir, rachas)`, `api.weather.rayos(v)`, `api.weather.niebla(v)`, `api.weather.rayo()`, `api.weather.despejar()`, `api.weather.rainTypes()`, `api.weather.rainType(id)`. Hooks `onWeather` y `onLightning`. |
| 🚘 **Vehículos: daño, claxon y luces** | **Poder destructor** por vehículo (inofensivo → destructor): el daño al chocar y al atropellar crece con la velocidad, y los atropellados salen despedidos. **Claxon** con F (sonido elegible) y hook `onHorn`. **Luces** automáticas al anochecer (faros, pilotos y haces de luz; los 2 vehículos encendidos más cercanos iluminan de verdad), o siempre/apagadas; L las cambia. Hook `onRunOver(self, víctima, daño)`. |
| 👁 **Modos de vista del editor** | En el editor de mapas y la escena (abajo a la derecha): ✨ Final (como en el juego), 🖼 Texturas (sin sombras ni posprocesado), ⬜ Plano (solo colores) y 🕸 Alambre (wireframe). |
| ⚡ **Rendimiento** | Calidad **Mínima** (la de por defecto): agua quieta, sin ningún movimiento, con la espuma de las orillas hecha con una textura (sin cálculos de ruido); resolución al 60 %, sin sombras, sin antialiasing ni efectos; hierba al 20 %, vida marina al 20 %, detalles hasta 15 m, objetos hasta 60 m y sin focos reales en los coches. Nuevos ajustes: **Densidad de hierba** y **Cantidad de vida marina**. Calidad **Baja**: agua sin simulación (plana, el movimiento lo hacen texturas de ondas que se desplazan con el viento o la corriente), sin reflejos y con menos partículas y vida marina; es varias veces más rápida. **Media** (por defecto): agua con ondas pero sin reflejo y sombras bajas. **Calidad automática** (activada): si el editor o el juego van por debajo de 30 FPS unos segundos, baja un nivel solo y avisa (se desactiva en 🖥 Gráficos). |
| 🧱 **Colisión exacta de los modelos** | Los modelos 3D chocan con su malla real (sus triángulos), no con una caja: se puede entrar en una torre o una casa por la puerta, andar por sus pisos, subir sus escaleras y rampas, chocar con sus paredes y techos; la cámara no atraviesa sus paredes y los disparos entran por puertas y ventanas. En el inspector de 🧊 Escena («Forma colisión») se puede elegir también «Por columnas» (más rápida, maciza por dentro) o «Caja». |
| 🎯 **Seleccionar altura** | Botón en todas las herramientas que usan una altura: agua/lava, **Aplanar a**, **Subir hasta / Bajar hasta** (no pasa de esa altura: rampas y mesetas exactas), **altura de los puntos nuevos** de caminos y **puentes**, y la altura de cada punto. Haz clic en el terreno, el agua, un camino o un objeto y toma su altura (Esc cancela). |
| 🔲 **Selección múltiple** | En Escena: **Ctrl+clic** quita/añade, **Shift+clic** añade (en la lista, Shift+clic selecciona un rango), **⬚ Caja** (tecla B) o **Shift+arrastrar** para seleccionar con un rectángulo, **Ctrl+A** todo. Con varios seleccionados el gizmo mueve, rota y escala el grupo; el inspector permite cambiar el centro, ponerlos en el suelo, duplicar o borrar todos. |
| 💥 **Daños en vehículos** | Los vehículos tienen **vida**; al chocar (contra muros, árboles, el suelo u otros vehículos) o recibir disparos pierden vida y **se abollan donde reciben el golpe**. Cada vehículo configura su vida, la **cantidad de deformación** y el daño al chocar. Con poca vida echan humo; sin vida quedan destrozados, quemados y no se pueden usar. Barra de vida al conducir. |
| 🌿 **Césped** | Briznas estilo Zelda con viento que se apartan al pasar el jugador. Se pinta con la herramienta Hierba (H) en 3 densidades; altura y colores configurables. |
| 🧍 **Personajes** | Personajes articulados (proporciones, colores, pelo/casco/sombrero, capa/mochila) y **editor de animaciones por keyframes** con línea de tiempo. Elige el personaje del jugador, vida, velocidad, salto y objetos iniciales. |
| ⚔️ **Equipo** | Armas (cuerpo a cuerpo / a distancia), consumibles y herramientas (pico, antorcha, llave). Modelo por piezas, estadísticas y micro-código al usar. Vista previa en la mano. |
| ⚡ **Micro-códigos** | Scripts JS pequeños con eventos (`onStart`, `onUpdate`, `onInteract`, `onEnter`, `onTouch`, `onDamage`, `onDeath`, `onUse`…). 20 plantillas: moneda, puerta con llave, enemigo, torreta, diálogo, cofre, meta, teletransporte, plataforma móvil, generador de enemigos… |
| 🖼️ **Interfaz** | Editor visual de **menús y HUD**: pantallas de menú principal, pausa, victoria, derrota, HUD y personalizadas. Textos, botones, imágenes, paneles y barras (vida, contadores, variables) que se arrastran y redimensionan en una vista 16:9; medidas en % para que se vea igual en PC y móvil. Acciones de botón: jugar, continuar, abrir pantalla, reiniciar, menú, salir, sonido, música, pantalla completa o enviar un mensaje a los micro-códigos. También **icono** del juego (imagen o generado) y **pantalla de carga** (splash), **activada por defecto** con interruptor «Mostrar pantalla de carga» para quitarla. Durante la carga se preparan gotas, copos, charcos, mantos de nieve, ondas, huellas, texturas de lluvia y materiales mojados, para que el primer contacto con el agua o la nieve no congele el juego. |
| 🎵 **Audio** | Música de fondo del juego y del menú, volúmenes y sonidos automáticos por evento (saltar, recoger, atacar, daño, romper, construir, victoria…). Incluye **6 músicas y 19 efectos originales libres (CC0)** generados por el motor, e importación de MP3/OGG/WAV/M4A. |
| ▶ **Jugar (F5)** | Prueba el juego en tercera persona: WASD, ratón, espacio, Shift, E, clic, 1-9. Esc libera el ratón. **Modo sandbox / Fortnite**: Z muro (repite para puerta/ventana), X suelo, C escalera, V tejado, R girar, T material, clic colocar, Q salir. El pico recoge Madera/Piedra/Metal de árboles, rocas y construcciones; las piezas rompibles saltan en pedazos. Se configura en Personajes → Construir en el juego. |

## Isla de San Borondón

Proyecto por defecto (y plantilla en *Nuevo*): isla volcánica con lago en el cráter, barranco con arroyo y puente de piedra, playas de arena negra, pueblo canario de casas modulares rompibles (encalado y teja, balcón de madera), ermita irrompible, torre de vigilancia de 15 m con escaleras de ida y vuelta, muelle, piratas, 8 conchas sagradas y meta en el corazón del volcán. Archivos de ejemplo: `proyectos/isla-san-borondon.egd.json` y `maps/Isla-de-San-Borondon.map.json`.

## Archivos (todo en JSON)

- **Proyecto**: `mi-juego.egd.json` → todo el juego (mapa, objetos, personajes, equipo, micro-códigos).
- **Mapas**: `maps/<nombre>.map.json` → terreno + objetos colocados. Se escriben automáticamente al guardar el proyecto y también se pueden guardar/cargar sueltos desde la pestaña Mundo.
- Autoguardado interno en cada cambio. Deshacer/Rehacer: Ctrl+Z / Ctrl+Y.

Formato del mapa:

```json
{
  "format": "egd-map", "version": 1, "name": "Mapa principal",
  "world": { "size": 32, "tileSize": 2, "sky": "#8ec9ff", "fog": true, "sun": 2.4, "ambient": 1,
             "style": "smooth", "round": 0.8, "fade": 1.2,
             "tiles": [ { "t": "grass", "h": 0, "m": "block", "d": 0, "r": 2 } ],
             "paths": [ { "id": "...", "name": "Puente", "type": "woodBridge", "width": 2.6, "mode": "free", "smooth": true, "points": [[11,1.5,-7],[11,1.5,7]] } ] },
  "entities": [ { "id": "...", "type": "prop", "prop": "tree", "position": [0,0,0], "rotation": [0,0,0], "scale": [1,1,1], "scripts": [] } ]
}
```

Caminos: `type` (dirt, gravel, stone, road, woodBridge, stoneBridge, roadBridge), `mode` `ground` (pegado al terreno) o `free` (cada punto con su altura: rampas y puentes).

Cada casilla: `t` material, `h` altura (niveles de 0,5 m), `m` `block`/`ramp`, `d` dirección de la rampa (0 +Z, 1 +X, 2 −Z, 3 −X), `r` niveles que sube la rampa.

## 🤖 Agente IA (crea juegos completos)

Pestaña **🤖 Agente IA**: describe el juego (o elige un tipo: aventura/RPG, shooter, FPS, carreras, plataformas, supervivencia, estrategia, mundo abierto con vehículos) y el agente lo crea **completo** paso a paso con las herramientas del motor:
mapa, terreno, edificios, personajes, armas y objetos, vehículos, micro-códigos propios (oleadas, vueltas, tiendas, misiones…), jugador y cámara, menús, HUD, música, icono y título.
Después **lo prueba solo** (ejecuta el juego en segundo plano), lee los errores y los corrige. Muestra su plan, cada acción y el progreso; se puede parar, pedir cambios en el chat («añade un jefe final») y deshacer todo.
Funciona con Claude, OpenAI, Gemini o un modelo local (mejor con modelos grandes). Las respuestas llegan en streaming, así que los pasos largos no se cortan.

**Cámara del jugador** (Personajes → Jugador): tercera persona, primera persona (FPS) o vista cenital (estrategia / top-down, se apunta con el ratón).

## ✨ IA generativa

Botones ✨ en cada editor: **mapas completos** (Mundo), **objetos 3D** por piezas (Escena), **armas/consumibles/herramientas** (Equipo), **personajes** (Personajes) y **micro-códigos** (Micro-códigos). La IA devuelve un plan en JSON que el motor valida y aplica con sus propias herramientas (terreno, ríos, lagos, volcanes, prefabricados modulares, caminos, puentes, vegetación, NPCs con comportamiento, cofres, coleccionables y meta).

Configuración en **⚙ IA**: elige proveedor, pega la clave y el **desplegable de modelos** se descarga en directo del proveedor (botón ↻ para actualizarlo):
- **Claude (Anthropic)**: clave de console.anthropic.com (Opus, Sonnet, Haiku…).
- **OpenAI**: clave de platform.openai.com (GPT-5, GPT-4.1…).
- **Gemini (Google)**: clave de aistudio.google.com (tiene nivel gratuito).
- **Local**: Ollama gratis en tu PC (`http://localhost:11434/v1`), LM Studio u otro servidor compatible con OpenAI.
Cada proveedor guarda su propia clave y modelo; también se puede escribir el nombre de un modelo a mano.
En Electron las llamadas salen desde el proceso principal; la clave se guarda solo en ese ordenador.

## 📦 Modelos 3D (FBX / GLB) y Mixamo

**Materiales y texturas**: en 📦 Modelos aparece cada material del modelo (con su miniatura) y se puede cambiar: color, textura de color, textura de emisión, mapa de relieve (normal) y su fuerza, brillo (lisura), metal, reflejos, emisión (luz propia) e intensidad, opacidad, recorte alpha, transparente, doble cara y sombreado plano. Los materiales antiguos (sin luz, Phong, Lambert) se pueden convertir a PBR para tener brillo y metal reales. Cada cambio se puede deshacer (↺ / Restablecer) y se ve al momento en todo lo que usa el modelo.

Pestaña **Modelos**: importa personajes FBX (Mixamo, "With Skin") o GLB, añade animaciones FBX sueltas ("Without Skin", "In Place") y asígnalas a Reposo, Andar, Correr, Saltar, Atacar, Usar, Recibir golpe y Morir (se asignan solas por el nombre del archivo). Altura automática, animaciones en el sitio, ajuste del arma en la mano derecha y vista previa. "Crear personaje" lo convierte en un personaje usable como jugador o NPC; los modelos sin esqueleto se colocan como decorado (`type: "model"`).
Los archivos se guardan en `assets/` junto al proyecto y se incluyen en el juego exportado.

## Móvil / Android

- El editor es responsive: en pantallas pequeñas los paneles se abren como cajones (☰ Herramientas / ⚙ Propiedades), el menú de archivo está en ⋯ y hay botones de deshacer/rehacer.
- Gestos en el editor de mundo: un dedo pinta, dos dedos giran y hacen zoom; el botón ✋ Cámara cambia a mover la cámara con un dedo. En Escena: toca para seleccionar, un dedo orbita.
- En el juego, con pantalla táctil aparecen controles automáticamente: joystick (mitad izquierda), cámara (arrastrar a la derecha, pellizcar para zoom), botones ⤒ saltar, ⚔ usar/atacar, E interactuar, 🔨 construir con barra de piezas, zoom y pantalla completa.
- **APK**: el juego exportado incluye `capacitor.config.json` y scripts `npm run android:add / android:sync / android:open` (ver LEEME.txt de la exportación).

## Música, sonidos e interfaz en los micro-códigos

```js
api.music.play('Batalla', { fade: 2 });   api.music.stop(1);
api.sound.play('Moneda');                 self.playSound('Golpe');
api.ui.show('Tienda');                    api.ui.setText('HUD', 'Puntos', 'Puntos: 10');
api.ui.onClick('Tienda', 'Comprar', () => { /* … */ });
api.ui.create('Tienda', { type: 'button', text: 'Salir', x: 50, y: 70, onClick: () => api.ui.hide('Tienda') });
api.hud.hide('crosshair');                api.pause();
```
**Objetos equipados**: `onEquip(player, item)`, `onUnequip(player, item)` y `onUpdate(player, item, dt)` cada fotograma mientras se lleva. **Física del jugador**: `player.velocity`, `player.onGround`, `player.push(x, y, z)`, `player.gravityScale`, `player.canJump`. **Círculo en la mira**: `api.hud.ring(0.7, { label: 'Gasolina' })`. Plantilla *Objeto: Jetpack* (Espacio para volar, gasolina en la mira).

Plantillas nuevas: *Música de zona*, *Sonido al interactuar*, *Menú de tienda* y *HUD: puntos y tiempo*.

## Exportar

**Exportar juego** crea una carpeta con el juego jugable (sin editor): `npm install && npm start` dentro de ella. Se puede empaquetar en `.exe` con electron-builder. El icono y la pantalla de carga se incluyen para Windows y Android (con `@capacitor/assets`).

## Estructura

```
main.js / preload.js        Electron (archivos, diálogos, exportación)
src/app.js                  Aplicación del editor (pestañas, historial, guardado)
src/engine/                 Motor (se copia tal cual al juego exportado)
  TerrainSystem.js          Terreno modular por casillas (suave o bloques)
  PathSystem.js             Caminos, carreteras, rampas y puentes
  BuildSystem.js            Piezas modulares, materiales y prefabricados
  GrassSystem.js            Césped con viento (pintable)
  SanBorondon.js            Generación del proyecto de la isla
  ModelSystem.js            Carga de FBX/GLB, animaciones por esqueleto (Mixamo)
  AssetStore.js             Archivos binarios (IndexedDB + carpeta assets/)
  AIService.js              Conexión con Claude u OpenAI/Ollama
  AIGenerators.js           Generadores con IA (mapas, objetos, personajes, micro-códigos)
  PropLibrary.js            Piezas de decorado
  CharacterBuilder.js       Personajes articulados + animaciones por defecto
  Animator.js               Reproductor de keyframes
  ItemBuilder.js            Modelos de equipo
  EntityFactory.js          Objetos de la escena
  ScriptSystem.js           Micro-códigos
  presets.js                Plantillas de micro-códigos
  PlayMode.js               Runtime del juego (física, combate, inventario, HUD)
  ProjectData.js            Modelo de datos y formato JSON
src/editors/                Editores (Mundo, Escena, Personajes, Equipo, Micro-códigos)
src/ui/ui.js                Componentes de interfaz
```

Para ampliar: añade piezas en `PropLibrary.js`, materiales en `TILE_TYPES`, plantillas en `presets.js` o nuevas funciones en la `api` de `PlayMode.js`.

### Variables públicas de los micro-códigos (como en Unity)
Declara en `params` variables con tipo y aparecen en el inspector de la Escena al seleccionar el objeto:
```js
const params = {
  _t1: titulo('Movimiento'),
  velocidad: rango(5, 0, 20, { tip: 'm/s' }),   // deslizador
  vidas: entero(3), activo: true, nombre: 'Guardia',
  color: color('#ff8800'), destino: vec3(0, 2, 0),
  modo: opciones('patrulla', ['patrulla', 'perseguir']),
  objetivo: objeto(), premio: equipo(), golpe: sonido(),
  enemigo: personaje(), mensaje: textoLargo('Hola'),
};
// self.params.objetivo → el objeto de la escena; self.params.destino → Vector3
```

### Física de objetos
- Escena → «⚙️ Al añadir objetos»: elige si lo que añades (primitivas, decorado, modelos 3D) nace estático o dinámico.
- Inspector → Juego → **Física**: *Estático* (no se mueve) o *Dinámico (con física)* con masa (0 = automática), rebote y rozamiento. En «Añadir primitiva» está la casilla «Añadir con física».
- Los dinámicos caen, vuelcan, se apilan, flotan si pesan poco para su tamaño, y se empujan al andar contra ellos, con golpes, disparos y vehículos.
- Micro-códigos: `self.applyImpulse(x, y, z[, punto])`, `self.setVelocity(x, y, z)`, `self.velocity`, `self.setDynamic(true|false, { mass })`, `self.dynamic`.
- El ataque de cerca afecta a personajes, vehículos (se abollan y se balancean), construcciones y objetos.

### Vehículos
- Coches: inercia, agarre (derrapes con el freno de mano), pendientes, saltos en los cambios de rasante y suspensión. Ajustes: Agarre y Masa.
- Avión: vuelo libre con loopings, toneles y vuelo invertido (boca abajo cae si no tiras del morro).
- Avión y helicóptero: **Shift** más gas, **Ctrl** menos gas (se queda donde lo dejas), **W/S** morro abajo/arriba, **A/D** girar. Si mueves el ratón, van hacia donde apuntas (vuelve el teclado al pulsar W A S D). Opción «Invertir W/S».
- Helicóptero: 50 % de gas = flotar; inclinar el morro = avanzar o retroceder; si lo inclinas demasiado pierde altura y se estrella.
- Entrar/bajar: cada asiento tiene **lado de la puerta**; las animaciones «Entrar» y «Bajar» tienen lado (la otra se hace en espejo). Tiempos separados, «Ajustar la animación al tiempo» y cuándo pasa el cuerpo al asiento (IK).

### Animaciones
- Los giros (turn) ni giran ni mueven al personaje: lo gira el motor.
- Andar / atrás / estrafe / giro se mezclan entre sí según la dirección (como un *blend tree*), con los pasos sincronizados.

### Modo mojado (por modelo)
📦 Modelos → Materiales y texturas → **💧 Modo mojado**: se moja o no, oscurecer, brillo (rugosidad), reflejo del cielo, tinte, tiempo de secado y goteo. Cada material puede no mojarse o mojarse más o menos («Fuerza mojado»). Gotas transparentes sobre la forma del modelo (perlas y regueros que resbalan, ajuste «Gotas en el cuerpo») y goteo desde sus puntos más bajos que deja manchas mojadas en el suelo. Vista previa con «💧 Ver mojado» (con gotas y goteo), la altura del agua y «▶ Ver cómo se seca».

### Zonas dinámicas (pelo, ropa, partes blandas)
📦 Modelos → **🌀 Zonas dinámicas** → «🖌 + Añadir zonas dinámicas»: pinta sobre el modelo con pinceles. Básicos: **Pelo** (ligero, poca rigidez, mucho viento, flota en el agua), **Ropa** (más resistencia), **Cuerpo** (rebote). «+ Nuevo pincel» crea otros con sus parámetros: rigidez, amortiguación, peso, inercia, viento, flotar en el agua y movimiento máximo. Pinta más fuerte donde se debe mover más. Probar: viento, dirección, dentro del agua, ir y venir, sacudir. En el juego usan el viento del mundo (🌍 Mundo → 🌬 Viento), el agua y el movimiento del personaje.

### Generar huesos (auto-rig, como Mixamo)
📦 Modelos → **🦴 Generar huesos** → «Colocar puntos del cuerpo»: cabeza, cuello, torso, cintura, hombros, codos, muñecas, manos, rodillas, tobillos y pies. Se colocan solos (por la forma del modelo) y se ajustan con el gizmo; con simetría, al mover uno se mueve el del otro lado. «Centrar en el cuerpo» los pone en el medio del grosor. Detecta hacia dónde mira el modelo. «✅ Generar esqueleto» crea un modelo nuevo «(con huesos)» con el esqueleto de Mixamo y los pesos de la piel, listo para importarle animaciones de Mixamo.

### 🎞 Editor visual de cinemáticas
🎬 Historia → una cinemática → «🎞 Editor visual»: línea de tiempo con pistas y clips (doble clic en el carril crea un clip; se arrastran y se alargan por los bordes) y la escena en 3D para poner los caminos (no se ven en el juego) como las carreteras: «＋ Añadir puntos» y clic en el suelo/pared/objeto, gizmo para moverlos, R/F subir/bajar, Supr borrar.
- 🎥 **Cámara**: camino, movimiento (suave, constante…), zoom (FOV) y enfoque: un personaje u objeto (le sigue), un camino propio, un punto fijo o hacia donde va. «🎥 Ver por la cámara» para previsualizar.
- 🚶 **Camino de personaje**: el jugador o un NPC anda por el camino en lo que dura el clip (animación al andar y al llegar).
- ✋ **IK**: mano, pie o mirada de un personaje que sigue un camino (tocar una pared al pasar), se queda en un punto o se **agarra a otro personaje** (cabeza, cuello, pecho, manos…) con desplazamiento; «se queda así al terminar» para que siga agarrado.
- 💃 Animación, 💬 Diálogo, 🌓 Fundido y ⚡ Acciones. Los pasos JSON de siempre siguen funcionando a la vez.

### 🎬 Historia fácil: 🧩 Visual · 🔗 Nodos · { } Código
Todo lo de la Historia (capítulos, misiones, cinemáticas y gatillos) se edita de tres maneras, y las tres cambian lo mismo:
- **🧩 Visual**: fichas con desplegables, como bloques apilados (gatillos: CUANDO → SI → ENTONCES; misiones: objetivos, premio, al empezar/completar; capítulos; en las cinemáticas, la línea de tiempo). «+ Añadir acción» muestra las acciones por temas con iconos.
- **🔗 Nodos**: cajas de colores unidas con flechas; clic para editarlas a la derecha, ＋ añade detrás, 🗑 borra, se pueden arrastrar. Las ramas (si/si no, respuestas, al azar, al cumplir un objetivo) salen hacia abajo.
- **{ } Código**: el JSON de siempre.
Las cámaras de las cinemáticas se crean como las carreteras: «🎥 Nueva cámara» y clic en el terreno para cada punto, R/F para subir/bajar (Shift: 1 m), gizmo para moverlos, clic en un camino para elegirlo.

### Modelos en ZIP (modelo + texturas)
«⬆ Importar modelo» acepta FBX, GLB, GLTF, OBJ y **ZIP**. Dentro del zip busca el modelo (mejor el de la carpeta «Source») y le encuentra sus texturas aunque estén en otra carpeta («Textures»), con otras mayúsculas, con rutas del ordenador de quien lo hizo o con otra extensión (pide .tga y viene .png). GLTF con su .bin y OBJ con su .mtl también. Las animaciones también se pueden importar desde un zip.

### Cinemáticas hechas con pasos → línea de tiempo
Las cinemáticas escritas como lista de pasos (JSON, o hechas antes del editor visual) se pasan solas a la línea de tiempo al abrirlas: cámaras (también «pegadas» a un personaje), diálogos, fundidos, títulos, temblores, sonidos, música, preguntas y acciones. La lista de antes se guarda y se puede recuperar con «↩ Volver a la lista de pasos de antes». Nueva pista 🎬 «Títulos, sonidos y más».

### Nuevo proyecto y proyectos guardados
«Nuevo» abre una ventana con las plantillas (vacío, isla de ejemplo, San Borondón) y debajo los proyectos de la carpeta `proyectos/` con la miniatura de su escena (se hace al guardar). «📂 Importar de otra carpeta» copia el proyecto (con sus modelos, mapas y miniatura) a `proyectos/`. Guardar un proyecto nuevo propone esa carpeta.

### Modelos compartidos
La lista de 📦 Modelos enseña todos los modelos (los de este proyecto y, con 🌐, los de los demás), agrupados por categoría. Clic en uno 🌐 lo trae a este proyecto con su configuración. Arriba del inspector: nombre y categoría (se guardan también en la galería). «Orientación» gira el modelo de 90 en 90 (los que vienen tumbados se ponen de pie solos al importarlos o al generar huesos).

### 👁 Partes del modelo
En 📦 Modelos, si el modelo tiene varias mallas (cuerpo, ropa, pelo…), cada una tiene su casilla para ocultarla y un botón «Solo esta». Sirve para pintar las zonas dinámicas de la ropa sin tocar el cuerpo (lo oculto no se pinta) o al revés. Solo se oculta en el visor; en el juego se ve todo.

### Ropa en el agua y 🪣 Rellenar parte
- En el agua la ropa se llena: se hincha hacia fuera, el bajo sube un poco y se arruga en pliegues que se mueven; al salir se deshincha despacio. Lo de arriba (cuello, raíz del pelo) queda sujeto y lo de abajo libre. Cada pincel tiene «Se infla en el agua (m)» y «Arrugas».
- En Zonas dinámicas → Pintar: «🪣 Rellenar parte» pinta entera la parte en la que haces clic (camisa, pantalón, pelo…) con el pincel y la fuerza elegidos (con 🧽 Borrar activo, la borra entera).
- «Volumen (inflado al moverse)»: lo blando (pechos, barriga, ropa) no se hunde hacia dentro al moverse y se abomba un poco, como si estuviera lleno. Cuerpo 0,9 · Ropa 0,35 · Pelo 0.

## Objeto EGD (.egdo)

Un modelo con **todo lo suyo** en un solo archivo: tipo, altura, escala, orientación, animaciones asignadas (y sus archivos), huesos, telas/zonas dinámicas pintadas (con su colisión), materiales y categoría. Es un ZIP con `egdo.json`, `assets/` y `thumb.png`.

- 📦 Modelos → **📦 Exportar .egdo** (panel derecho) · **⬆ Importar modelo** también acepta `.egdo`.
- Si ya tienes un modelo con el mismo id, se importa como «(copia)»: nunca se pisa lo que tenías.
- Al abrirlo se revisa y arregla el modelo (números rotos, pintura incompleta…) sin tocar sus ajustes.
- Los cambios de un modelo pasan a la galería compartida 1,5 s después de tocarlos (antes, 20 s).

## Revisión general (v0.1.20)

**Telas (zonas dinámicas)**
- La firma de la pintura miraba 1 de cada 7 caracteres: un retoque pequeño no se detectaba y la tela usaba grupos viejos. Ahora se calcula completa (una vez por pintura).
- La tela por vértice y los grupos de pelo/cuerpo se recolocan si hay un valor roto (NaN) o un teletransporte, en vez de salir disparados o desaparecer.
- Se dejó de decodificar toda la pintura varias veces por segundo al sincronizar colisiones; las normales suavizadas se calculan solo de lo pintado (antes, de toda la malla).
- Los materiales parcheados se liberan al reconstruir o quitar la simulación.

**Errores corregidos**
- La pestaña **Historia** no se abría (`help is not a function`: una variable local tapaba la función de ayuda).
- 13 textos de ayuda mostraban `${…}` sin sustituir.
- ~250 acentos y «ñ» rotos en textos de la interfaz (`selecci?n`, `tama?o`, `Qu? puedes hacer`…).

**Rendimiento y estabilidad**
- El historial de deshacer tiene tope de memoria (~80 MB): con modelos pintados cada copia pesa mucho.
- Las partículas con tasa enorme ya no pueden atascar un fotograma.
- Una cinemática con una pregunta/acción que no termina se libera a los 3 minutos.
- El temporizador del agente se detiene también si falla.

## Proyectos .egdg y compilación automática (v0.1.21)

- Los juegos se guardan como **`.egdg`** (EGD Game, texto JSON por dentro, con la carpeta `assets/` y `maps/` al lado). Los proyectos `.json` / `.egd.json` antiguos se siguen abriendo; al guardarlos se escriben como `.egdg` junto al original.
- **Abrir** y **Nuevo** muestran la ventana del inicio: splash, plantillas, proyectos recientes (también los de otras carpetas) y «Cargar desde carpeta».
- Al **salir**, abrir o crear otro proyecto con cambios sin guardar aparece el aviso: Guardar / No guardar / Cancelar.
- En la versión instalada (.exe) los proyectos van a `Documentos/Easy Game Developer/proyectos`.
- **Huesos**: zonas de cada hueso en vivo, manos/pies con menos alcance, colocación por la forma del cuerpo y edición posterior («Actualizar huesos de este modelo»).
- **Release automática**: `.github/workflows/release.yml` compila para **Windows (.exe portable)** y **Android (.apk)** y publica la release `v<versión de package.json>` cada vez que llega a `main` una versión nueva. Las novedades salen de `.github/release-notes.md`.
- `npm run build:web` genera en `www/` la versión web del editor (la que usa la app de Android).

## Instalador de Windows (v0.1.22)

- La release trae **instalador** (`…-Windows-Instalador.exe`, asistente en español con la portada de EGD y Nerds in Room, elección de carpeta y accesos directos) y **portable** (`…-Windows-Portable.exe`).
- Las imágenes del instalador están en `build/` (`installerSidebar.bmp` 164×314, `installerHeader.bmp` 150×57, `icon.ico`) y la página de bienvenida en `build/installer.nsh`.

## IA y herramientas profesionales (v0.1.24)

- **IA**: secciones para Claude, OpenAI, **Gemini**, **OpenCode Zen** y **Más proveedores** (catálogo models.dev, el mismo que usa OpenCode: OpenRouter, Groq, Mistral, xAI…) y Local. El protocolo de todos está en `src/engine/AIProtocol.js` y lo comparten la app de escritorio (`ai.js`) y la web/Android (`AIService.js`). OpenCode Zen elige el formato según el modelo: Claude → Messages, GPT/Grok → Responses, Gemini → Google, el resto → Chat Completions. El catálogo se guarda 24 h en `userData/ia/`.
- **Ctrl+K** paleta de comandos · **Ctrl+Shift+P** problemas del proyecto · **F3** monitor de rendimiento · **F1** atajos.
- **Copias de seguridad**: al guardar, la versión anterior va a `.copias/<proyecto>/` junto al proyecto (se guardan las 15 últimas).

## Actualizaciones automáticas (v0.1.25)

- `updater.js` (proceso principal): consulta `releases/latest` de GitHub al abrir y cada 4 h. Instalador → `electron-updater` (usa `latest.yml` y el `.blockmap` que sube el workflow; instala en silencio y reinicia). Portable → descarga el `-Portable.exe` nuevo junto al actual y lo abre. Desde el código (INICIAR.bat) → abre la página de la versión.
- `src/ui/UpdateUI.js`: aviso de versión nueva, botón ⬇ azul arriba a la derecha y ventana con notas, progreso y «Reiniciar y actualizar». En Android/web consulta GitHub directamente.

## Luz del cielo y ayuda para principiantes (v0.1.26)

- **IBL**: `Environment.js` genera un cielo (degradado + sol) que sigue la hora y el clima y lo convierte en `scene.environment` con `PMREMGenerator` (128 px, solo cuando cambia, máx. 4 veces/s). Opción `ibl` en Gráficos.
- **Ayuda**: `src/ui/HelpCenter.js` (artículos en `ARTICLES`, fácil de ampliar) y la guía de Primeros pasos, que detecta el progreso comparando el proyecto con cómo estaba al empezar.

## Interfaz para principiantes (v0.1.27)

- **Modo Básico / Avanzado** (`uiMode` / `setUiMode` en `src/ui/ui.js`): `section()` y `row()` marcan con la clase `adv` lo técnico (listas `ADV_SECTION_LIST` y `ADV_ROWS`) y `body.ui-basic .adv` lo oculta. Para marcar algo a mano como avanzado basta con añadirle la clase `adv`.
- **Palabras explicadas**: `TERMS` en `ui.js` (tooltip en la etiqueta de la fila).
- **Ayudas**: `src/ui/helpTexts.js` sustituye los textos genéricos por explicaciones concretas por sección.
- Arreglado `mdHelp`: la expresión `/**(.+?)**/` se leía como un comentario y rompía todas las ventanas de ayuda.

## Dibujo por lotes (v0.1.28)

- `src/engine/StaticBatcher.js`: en el modo juego junta en `THREE.BatchedMesh` las mallas de construcciones, decorado y primitivas que comparten material (tipo, color, texturas, sombras) y formato de geometría. Las originales siguen en la escena (`visible = false` + `userData.egdBatched`) para física, disparos y micro-códigos; cada fotograma se copian al lote su matriz y su visibilidad. Un objeto que cambia de aspecto (golpe) sale del lote (`release`).
- `MeshCollider.solidMesh` y `Wetness` tratan las mallas en lote como visibles. Opción `batching` en Gráficos.
