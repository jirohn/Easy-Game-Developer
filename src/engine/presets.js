// Micro-códigos preconfigurados (plantillas listas para usar)
export const PRESET_SCRIPTS = [
  {
    id: 'preset_rotar', name: 'Rotar', description: 'Gira el objeto continuamente sobre un eje.',
    code: `// Gira el objeto sobre un eje ('x', 'y' o 'z')
const params = { velocidad: 90, eje: 'y' };

function onUpdate(self, dt) {
  self.object.rotation[self.params.eje] += api.rad(self.params.velocidad) * dt;
}`,
  },
  {
    id: 'preset_flotar', name: 'Flotar', description: 'Sube y baja suavemente.',
    code: `const params = { altura: 0.4, velocidad: 2 };
let t = 0;

function onUpdate(self, dt) {
  t += dt * self.params.velocidad;
  self.position.y = self.startPosition.y + Math.sin(t) * self.params.altura;
}`,
  },
  {
    id: 'preset_patrulla', name: 'Patrulla / Plataforma móvil', description: 'Va y vuelve entre su posición inicial y un desplazamiento. Si es colisionable, lleva al jugador encima.',
    code: `const params = { dx: 6, dy: 0, dz: 0, velocidad: 2, espera: 0.5 };
let haciaDestino = true;
let pausa = 0;

function onUpdate(self, dt) {
  if (pausa > 0) { pausa -= dt; return; }
  const p = self.params, s = self.startPosition;
  const destino = haciaDestino ? api.vec(s.x + p.dx, s.y + p.dy, s.z + p.dz) : s;
  if (self.moveTowards(destino, p.velocidad, dt)) {
    haciaDestino = !haciaDestino;
    pausa = p.espera;
  }
}`,
  },
  {
    id: 'preset_moneda', name: 'Moneda / Recolectable', description: 'Gira y suma a un contador al tocarla.',
    code: `const params = { contador: 'Monedas', valor: 1 };

function onStart(self) { self.collidable = false; }

function onUpdate(self, dt) { self.object.rotation.y += 3 * dt; }

function onEnter(self, other) {
  if (!other.isPlayer) return;
  api.addCounter(self.params.contador, self.params.valor);
  self.destroy();
}`,
  },
  {
    id: 'preset_puerta', name: 'Puerta', description: 'Se abre al interactuar (E). Puede requerir una llave.',
    code: `const params = { llave: '', mensajeCerrada: 'Necesitas una llave', abrirAltura: 3.2, velocidad: 3 };
let abierta = false;

function onInteract(self, player) {
  if (abierta) return;
  if (self.params.llave && !player.hasItem(self.params.llave)) {
    api.toast(self.params.mensajeCerrada);
    return;
  }
  abierta = true;
  api.toast('Puerta abierta');
}

function onUpdate(self, dt) {
  if (!abierta) return;
  const objetivo = self.startPosition.y + self.params.abrirAltura;
  if (self.position.y < objetivo) self.position.y = Math.min(objetivo, self.position.y + self.params.velocidad * dt);
  else self.collidable = false;
}`,
  },
  {
    id: 'preset_danio', name: 'Zona de daño', description: 'Hace daño continuo al jugador mientras la toca.',
    code: `const params = { danioPorSegundo: 25 };

function onTouch(self, other, dt) {
  if (other.isPlayer) other.damage(self.params.danioPorSegundo * dt);
}`,
  },
  {
    id: 'preset_curacion', name: 'Zona de curación', description: 'Cura al jugador mientras está dentro.',
    code: `const params = { curaPorSegundo: 20 };

function onTouch(self, other, dt) {
  if (other.isPlayer) other.heal(self.params.curaPorSegundo * dt);
}`,
  },
  {
    id: 'preset_teleport', name: 'Teletransporte', description: 'Lleva al jugador a otra posición.',
    code: `const params = { x: 0, y: 6, z: 0, mensaje: '¡Teletransportado!' };

function onEnter(self, other) {
  if (!other.isPlayer) return;
  other.teleport(self.params.x, self.params.y, self.params.z);
  if (self.params.mensaje) api.toast(self.params.mensaje);
}`,
  },
  {
    id: 'preset_trampolin', name: 'Trampolín', description: 'Lanza al jugador hacia arriba.',
    code: `const params = { fuerza: 16 };

function onEnter(self, other) {
  if (other.isPlayer) other.jump(self.params.fuerza);
}`,
  },
  {
    id: 'preset_enemigo', name: 'Enemigo perseguidor', description: 'Persigue y ataca al jugador. Úsalo en un Personaje (NPC).',
    code: `const params = { vida: 60, velocidad: 2.5, radioVision: 12, danio: 10, cadencia: 1, recompensa: 'Puntos', valor: 10 };
let espera = 0;

function onStart(self) {
  self.health = self.params.vida;
  self.maxHealth = self.params.vida;
}

function onUpdate(self, dt) {
  espera -= dt;
  const player = api.player;
  const d = self.distanceTo(player);
  if (d < self.params.radioVision && d > 1.4) {
    self.lookAt(player);
    self.moveTowards(player.position, self.params.velocidad, dt, true);
    self.play('walk');
  } else {
    self.play('idle');
    if (d <= 1.4) {
      self.lookAt(player);
      if (espera <= 0) {
        self.playOnce('attack');
        player.damage(self.params.danio);
        espera = self.params.cadencia;
      }
    }
  }
}

function onDeath(self) {
  if (self.params.recompensa) api.addCounter(self.params.recompensa, self.params.valor);
  api.toast('¡Enemigo derrotado!');
}`,
  },
  {
    id: 'preset_torreta', name: 'Torreta', description: 'Dispara proyectiles al jugador cuando está cerca.',
    code: `const params = { vida: 40, alcance: 15, cadencia: 1.5, danio: 8, velocidadBala: 14 };
let espera = 1;

function onStart(self) { self.health = self.params.vida; }

function onUpdate(self, dt) {
  espera -= dt;
  const d = self.distanceTo(api.player);
  if (d < self.params.alcance) {
    self.lookAt(api.player);
    if (espera <= 0) {
      self.shoot({ damage: self.params.danio, speed: self.params.velocidadBala, color: '#ff3355' });
      espera = self.params.cadencia;
    }
  }
}`,
  },
  {
    id: 'preset_cartel', name: 'Cartel / Mensaje', description: 'Muestra un mensaje al interactuar (E).',
    code: `const params = { texto: 'Bienvenido a mi juego' };

function onInteract(self, player) {
  api.toast(self.params.texto, 4);
}`,
  },
  {
    id: 'preset_dialogo', name: 'Diálogo NPC', description: 'Frases separadas por | que se muestran por turnos al pulsar E.',
    code: `const params = { lineas: 'Hola, viajero.|Busca la llave en el cofre.|¡Suerte!' };
let i = 0;

function onInteract(self, player) {
  const lineas = String(self.params.lineas).split('|');
  self.lookAt(player);
  api.toast(self.name + ': ' + lineas[i % lineas.length], 4);
  i++;
}`,
  },
  {
    id: 'preset_cofre', name: 'Cofre (dar objeto)', description: 'Da un objeto del equipo una sola vez al interactuar.',
    code: `const params = { objeto: 'Llave dorada', cantidad: 1 };
let usado = false;

function onInteract(self, player) {
  if (usado) { api.toast('Está vacío'); return; }
  if (player.giveItem(self.params.objeto, self.params.cantidad)) {
    api.toast('Has obtenido: ' + self.params.objeto);
    usado = true;
  }
}`,
  },
  {
    id: 'preset_rompible', name: 'Rompible', description: 'Se rompe con armas o pico y puede soltar un objeto.',
    code: `const params = { vida: 30, soltar: '', cantidad: 1 };

function onStart(self) { self.health = self.params.vida; }

function onDeath(self) {
  if (self.params.soltar) {
    api.spawn({ type: 'pickup', itemName: self.params.soltar, position: self.position, props: { qty: self.params.cantidad } });
  }
}`,
  },
  {
    id: 'preset_meta', name: 'Meta (victoria)', description: 'Termina el nivel con victoria. Puede exigir un mínimo en un contador.',
    code: `const params = { contador: 'Monedas', minimo: 0, mensaje: '¡Nivel completado!' };

function onEnter(self, other) {
  if (!other.isPlayer) return;
  const p = self.params;
  if (p.minimo > 0 && api.getCounter(p.contador) < p.minimo) {
    api.toast('Necesitas ' + p.minimo + ' ' + p.contador);
    return;
  }
  api.win(p.mensaje);
}`,
  },
  {
    id: 'preset_generador', name: 'Generador de enemigos', description: 'Crea enemigos cada cierto tiempo (hasta un máximo).',
    code: `const params = { personaje: 'Goblin', intervalo: 6, maximo: 3, vida: 30 };
let t = 0;
let vivos = [];

function onUpdate(self, dt) {
  t += dt;
  vivos = vivos.filter(e => !e.destroyed);
  if (t >= self.params.intervalo && vivos.length < self.params.maximo) {
    t = 0;
    const e = api.spawn({
      type: 'npc', characterName: self.params.personaje, name: self.params.personaje,
      position: [self.position.x + api.random(-2, 2), self.position.y, self.position.z + api.random(-2, 2)],
      scripts: [{ script: 'Enemigo perseguidor', params: { vida: self.params.vida } }]
    });
    vivos.push(e);
  }
}`,
  },
  {
    id: 'preset_mascota', name: 'Mascota (seguir al jugador)', description: 'Sigue al jugador a cierta distancia.',
    code: `const params = { distancia: 2.5, velocidad: 4.5 };

function onUpdate(self, dt) {
  const d = self.distanceTo(api.player);
  if (d > self.params.distancia) {
    self.lookAt(api.player);
    self.moveTowards(api.player.position, self.params.velocidad, dt, true);
    self.play('walk');
  } else self.play('idle');
}`,
  },
  {
    id: 'preset_item_fuego', name: 'Objeto: Bola de fuego', description: 'Para objetos de equipo: dispara una bola de fuego al usarlo.',
    code: `// Micro-código de objeto: se ejecuta al usar el objeto (clic)
const params = { danio: 35, velocidad: 20 };

// (en los objetos, player.params son los parámetros de este micro-código)
function onUse(player, item) {
  api.shoot({ damage: player.params.danio, speed: player.params.velocidad, color: '#ff6a00', size: 0.3 });
}`,
  },
  {
    id: 'preset_item_supersalto', name: 'Objeto: Supersalto', description: 'Para objetos de equipo: da un gran salto.',
    code: `const params = { fuerza: 15 };

function onUse(player, item) {
  player.jump(player.params.fuerza);
}`,
  },
  {
    id: 'preset_musica_zona', name: 'Música de zona', description: 'Cambia la música al entrar en la zona y la recupera al salir. Úsalo en un objeto invisible grande o un disparador.',
    code: `const params = { musica: 'Batalla', fundido: 1.5 };
let anterior = null;

function onEnter(self, other) {
  if (!other.isPlayer) return;
  anterior = api.music.current;
  api.music.play(self.params.musica, { fade: self.params.fundido });
}

function onExit(self, other) {
  if (!other.isPlayer || !anterior) return;
  api.music.play(anterior, { fade: self.params.fundido });
}`,
  },
  {
    id: 'preset_sonido_interactuar', name: 'Sonido al interactuar', description: 'Reproduce un sonido al pulsar E (campana, palanca, puerta…).',
    code: `const params = { sonido: 'Puerta', tono: 1 };

function onInteract(self, player) {
  self.playSound(self.params.sonido, { pitch: self.params.tono });
}`,
  },
  {
    id: 'preset_tienda', name: 'Menú de tienda', description: 'Crea una tienda con botones: compra objetos con un contador (por ejemplo Monedas). Pulsa E en el tendero.',
    code: `const params = { moneda: 'Monedas', objeto: 'Poción', precio: 5 };
let creada = false;

function crearTienda(self) {
  const p = self.params;
  api.ui.createScreen({ name: 'Tienda', bg: '#1a1208', bgOpacity: 0.8 });
  api.ui.create('Tienda', { type: 'panel', x: 50, y: 50, w: 50, h: 60, bg: '#3a2a14', radius: 3 });
  api.ui.create('Tienda', { type: 'text', name: 'Título', text: 'Tienda', x: 50, y: 28, w: 40, h: 10, fontSize: 7, bold: true, color: '#ffd34d' });
  api.ui.create('Tienda', { type: 'text', name: 'Saldo', text: '', x: 50, y: 40, w: 44, h: 6, fontSize: 3.5 });
  api.ui.create('Tienda', { type: 'button', text: 'Comprar ' + p.objeto + ' (' + p.precio + ')', x: 50, y: 55, w: 40, h: 9, fontSize: 3.5,
    onClick: () => {
      if (api.getCounter(p.moneda) < p.precio) { api.sound.play('Derrota'); api.toast('No tienes suficientes ' + p.moneda); return; }
      api.addCounter(p.moneda, -p.precio);
      api.player.giveItem(p.objeto, 1);
      api.sound.play('Moneda');
      actualizar(self);
    } });
  api.ui.create('Tienda', { type: 'button', text: 'Salir', x: 50, y: 70, w: 24, h: 8, fontSize: 3, bg: '#2f3440', color: '#ffffff',
    onClick: () => api.ui.hide('Tienda') });
  creada = true;
}

function actualizar(self) {
  api.ui.setText('Tienda', 'Saldo', self.params.moneda + ': ' + api.getCounter(self.params.moneda));
}

function onInteract(self, player) {
  if (!creada) crearTienda(self);
  api.ui.show('Tienda');
  actualizar(self);
}`,
  },
  {
    id: 'preset_hud_puntos', name: 'HUD: puntos y tiempo', description: 'Muestra en el HUD un marcador de un contador y un cronómetro (crea los textos si no existen).',
    code: `const params = { contador: 'Monedas', cronometro: true };
let hud = null, reloj = null;

function onStart(self) {
  api.ui.createScreen({ name: 'Marcador', role: 'hud', pauseGame: false, bgOpacity: 0 });
  api.ui.show('Marcador');
  hud = api.ui.create('Marcador', { type: 'text', name: 'Puntos', text: '', x: 88, y: 8, w: 22, h: 7, fontSize: 4, bold: true, color: '#ffd34d', align: 'right' });
  if (self.params.cronometro) reloj = api.ui.create('Marcador', { type: 'text', name: 'Reloj', text: '', x: 50, y: 6, w: 20, h: 7, fontSize: 4, bold: true });
}

function onUpdate(self, dt) {
  if (hud) hud.setText(self.params.contador + ': ' + api.getCounter(self.params.contador));
  if (reloj) { const t = Math.floor(api.time); reloj.setText(Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')); }
}`,
  },
  {
    id: 'preset_mareas', name: 'Mundo: Mareas', description: 'Ponlo en cualquier objeto de la escena (por ejemplo una Zona). Sube y baja toda el agua del mapa: marea alta y marea baja, con aviso. La lava no cambia.',
    code: `// Mareas: toda el agua del mapa sube (marea alta) y baja (marea baja) poco a poco.
// Ponlo en cualquier objeto (una Zona invisible va bien). La lava no se mueve.
const params = {
  alta: 0.8,        // metros que sube con la marea alta
  baja: -0.8,       // metros que baja con la marea baja (negativo)
  subida: 25,       // segundos que tarda en cambiar
  espera: 20,       // segundos que se queda en alta o en baja
  empezarEn: 'baja',
  avisar: true,
};
let fase = '', reloj = 0;

function cambiar(self, a) {
  const p = self.params;
  fase = a;
  api.water.setTide(a === 'alta' ? p.alta : p.baja, p.subida);
  if (p.avisar) api.toast(a === 'alta' ? '🌊 Sube la marea' : '🏖️ Baja la marea', 3);
  reloj = 0;
}

function onStart(self) {
  const p = self.params;
  // empieza ya en la contraria, así el primer cambio se ve
  api.water.setTide(p.empezarEn === 'alta' ? p.baja : p.alta, 0);
  cambiar(self, p.empezarEn);
}

function onUpdate(self, dt) {
  const p = self.params;
  reloj += dt;
  if (reloj >= p.subida + p.espera) cambiar(self, fase === 'alta' ? 'baja' : 'alta');
  // ejemplo: con la marea alta las olas rompen con más espuma en la orilla
  // api.water.tide te dice la altura actual (m)
}`,
  },
  {
    id: 'preset_item_jetpack', name: 'Objeto: Jetpack', description: 'Para objetos de equipo: equípalo y mantén Espacio para volar. El círculo de la mira muestra la gasolina y se recarga en el suelo.',
    code: `// Jetpack: equípalo (teclas 1-9) y mantén Espacio para volar.
// El círculo alrededor de la mira es la gasolina; se recarga al tocar el suelo.
const params = { empuje: 28, velocidadSubida: 7, gasolina: 3, recarga: 1, planear: true, sonido: '' };
let gas = -1;
let sonidoT = 0;

function onEquip(player, item) {
  if (gas < 0) gas = player.params.gasolina;
  api.hud.ring(gas / player.params.gasolina, { label: 'Jetpack' });
}

function onUnequip(player, item) {
  api.hud.ring(null);          // oculta el círculo
  player.gravityScale = 1;
}

function onUpdate(player, item, dt) {
  const p = player.params;
  const v = player.velocity;
  const volando = api.key('Space') && gas > 0;
  if (volando) {
    // el chorro empuja hacia abajo, así que el jugador sube
    v.y = Math.min(v.y + p.empuje * dt, p.velocidadSubida);
    gas = Math.max(0, gas - dt);
    sonidoT -= dt;
    if (p.sonido && sonidoT <= 0) { api.sound.play(p.sonido, { volume: 0.4 }); sonidoT = 0.25; }
  } else if (player.onGround) {
    gas = Math.min(p.gasolina, gas + p.recarga * dt);
  }
  // sin gasolina cae más despacio (planeo) si está activado
  player.gravityScale = !volando && !player.onGround && p.planear && v.y < 0 ? 0.35 : 1;
  api.hud.ring(gas / p.gasolina, { label: gas <= 0 ? 'Sin gasolina' : 'Jetpack' });
}`,
  },
  {
    id: 'preset_vehiculo_gasolina', name: 'Vehículo: gasolina', description: 'Ponlo en un Vehículo: gasta gasolina mientras lo conduces (círculo en la mira) y se para al agotarse. Rellena con E junto a un objeto llamado "Gasolinera".',
    code: `const params = { gasolina: 60, consumo: 1, gasolinera: 'Gasolinera' };
let gas = -1;

function onStart(self) { gas = self.params.gasolina; }

function onVehicleEnter(self, player) { api.hud.ring(gas / self.params.gasolina, { label: 'Gasolina' }); }
function onVehicleExit(self, player) { api.hud.ring(null); }

function onUpdate(self, dt) {
  const info = api.player.vehicle;
  if (!info || info.handle !== self) return;
  // gasta más cuanto más rápido vas
  gas = Math.max(0, gas - self.params.consumo * dt * (0.2 + info.speed / 20));
  const g = api.find(self.params.gasolinera);
  if (g && self.distanceTo(g) < 5) gas = Math.min(self.params.gasolina, gas + 15 * dt);
  self.vars.sinMotor = gas <= 0;      // sin gasolina, el motor no responde
  api.hud.ring(gas / self.params.gasolina, { label: gas <= 0 ? 'Sin gasolina' : 'Gasolina' });
}`,
  },
  {
    id: 'preset_tormenta', name: 'Mundo: Tormenta', description: 'Ponlo en una Zona invisible o en un NPC: al entrar, al hablar o al recibir un mensaje empieza una tormenta con lluvia, rayos, viento y cielo nublado.',
    code: `// Tormenta: lluvia + nublado + viento + rayos a la vez.
// Ponlo en una Zona (onEnter), en un NPC (onInteract) o lánzalo desde un gatillo con mensaje.
const params = { segundos: 3, avisar: true };

function tormenta(self) {
  api.weather.set({ rain: 1, clouds: 1, wind: 0.8, gusts: 1, lightning: 0.8, haze: 0.6 }, self.params.segundos);
  if (self.params.avisar) api.toast('⛈️ Se levanta una tormenta', 3);
}

function onStart(self) { tormenta(self); }
function onInteract(self) { tormenta(self); }
function onEnter(self, other) { if (other.isPlayer) tormenta(self); }
function onMessage(self, msg) {
  if (msg === 'tormenta' || msg === 'llover') tormenta(self);
  if (msg === 'despejar') api.weather.despejar(self.params.segundos);
}`,
  },
  {
    id: 'preset_clima_temporizador', name: 'Mundo: Clima cambia solo', description: 'Cambia el clima cada cierto tiempo: soleado, nublado, lluvia y tormenta. Útil para que el mundo viva sin gatillos.',
    code: `// Clima que cambia solo cada cierto tiempo (ponlo en una Zona invisible).
const params = { intervalo: 25, cambio: 4 };
let t = 0, fase = 0;
const fases = [
  () => api.weather.preset('soleado', params.cambio),
  () => api.weather.preset('nublado', params.cambio),
  () => api.weather.preset('lluvia', params.cambio),
  () => api.weather.preset('tormenta', params.cambio),
];
function onStart(self) { fases[fase](); }
function onUpdate(self, dt) {
  t += dt;
  if (t < self.params.intervalo) return;
  t = 0;
  fase = (fase + 1) % fases.length;
  fases[fase]();
}`,
  },
];
