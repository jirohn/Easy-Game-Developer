// Micro-códigos de El Resplandor (se guardan dentro del proyecto y se editan en ⚡ Micro-códigos)
export const SCRIPTS = [
  {
    id: 'rs_director', name: 'Director del Overlook', description: 'Reloj de las cinco noches. Cuenta el tiempo de cada noche, controla el clima y avisa cuando termina con el evento nocheCompletada.',
    code: String.raw`const params = {
  _a: titulo('Director del Overlook'),
  duraciones: textoLargo('150;180;200;210;240', { tip: 'Segundos de cada una de las 5 noches' }),
  noche: entero(1, { tip: 'Noche inicial' }),
  musica: 'b_m_misterio',
  aviso: entero(30, { tip: 'Cada cuántos segundos susurra la casa' }),
};
let t = 0, contador = 0, ultimoAviso = 0, arranque = 0;
const dur = (self) => String(self.params.duraciones || '').split(';').map((x) => Math.max(20, Number(x) || 120));
function ponerT(self, v) { t = v; api.vars.nocheRestante = v; }

function onStart(self) {
  api.vars.noche ??= self.params.noche;
  api.vars.cordura ??= 100;
  api.vars.logros ??= 0;
  api.vars.walkie ??= false;
  api.vars.dannyLinea ??= 'Danny: ¿Wendy? ¿Me recibes? Quédate donde hay luz.';
  api.vars.escondido ??= false;
  api.vars.respiracion ??= 0;
  api.vars.jackCerca ??= false;
  api.vars.finalListo ??= false;
  api.world.setDayCycle(false);
  api.world.setTime(23.2);
  api.weather.set({ snow: 0.75, clouds: 1, sun: 0.12, wind: 0.35, haze: 0.55, lightning: 0.1 }, 2);
  api.music.play(self.params.musica, { fade: 2 });
  const restaurado = api.vars.nocheRestante != null;
  ponerT(self, restaurado ? api.vars.nocheRestante : dur(self)[Math.max(0, Math.min(4, api.vars.noche - 1))]);
  arranque = restaurado ? 0 : 12;
  ultimoAviso = self.params.aviso;
}

function onMessage(self, msg, data) {
  if (msg === 'reiniciar') {
    api.vars.noche = Math.max(1, Math.min(5, (data && data.noche) || 1));
    ponerT(self, dur(self)[api.vars.noche - 1]);
    contador = 0;
    api.toast('Noche ' + api.vars.noche + ' del Overlook', 3);
  }
  if (msg === 'pausar') ponerT(self, t + 1e6);
  if (msg === 'reanudar') ponerT(self, dur(self)[api.vars.noche - 1]);
  if (msg === 'alargar') ponerT(self, t + ((data && data.segs) || 30));
  if (msg === 'guardar') api.story.save();
}

function onUpdate(self, dt) {
  if (arranque > 0) { arranque -= dt; return; }
  ponerT(self, t - dt);
  ultimoAviso -= dt;
  contador += dt;
  if (ultimoAviso <= 0) {
    ultimoAviso = self.params.aviso;
    api.sound.play('Golpe', { volume: 0.18 });
    api.story.emit('susurro', { noche: api.vars.noche, t: contador });
  }
  if (t <= 0) {
    ponerT(self, 1e6);
    api.story.emit('nocheCompletada', { noche: api.vars.noche });
  }
}`,
  },
  {
    id: 'rs_jack', name: 'Jack Torrance', description: 'IA de Jack: patrulla, investiga ruidos, persigue al jugador y golpea puertas con el hacha. Tiene en cuenta el escondite y la respiración.',
    code: String.raw`const params = {
  _a: titulo('Jack Torrance'),
  vida: 240, lento: 1.15, rapido: 3.1, vista: 12, oido: rango(1.1, 0.4, 2.2),
  danio: 22, cadencia: 1.9, funesto: rango(6, 0, 12),
  _b: titulo('Rutina'),
  ruta: textoLargo('10,2;10,-6;12,-8;4,2;-8,2;-8,-6;0,8;10,8', { tip: 'x,z;x,z;…' }),
};
let ruta = [], i = 0, estado = 'patrulla', destino = null, espera = 1, golpe = 0, aviso = 0, atasco = 0, jadeo = 0, descubierto = false;

function onStart(self) {
  self.health = self.params.vida;
  self.maxHealth = self.params.vida;
  self.vars.jack = true;
  const y = self.position.y;
  ruta = String(self.params.ruta).split(';').map((s) => s.split(',').map(Number)).filter((p) => p.length >= 2 && !isNaN(p[0]) && !isNaN(p[1])).map((p) => api.vec(p[0], y, p[1]));
  if (!ruta.length) ruta = [self.startPosition.clone()];
  destino = ruta[0].clone();
}

function ve(self) {
  const pl = api.player;
  if (Math.abs(pl.position.y - self.position.y) > 2.5) return false;
  const d = self.distanceTo(pl);
  if (api.vars.escondido) {
    // dentro del armario solo te ve si has estado mucho tiempo sin contener la respiración
    return api.vars.respiracion > 2.3 && d < 5.5;
  }
  if (d < 2.4) return true;
  if (d > self.params.vista) return false;
  const f = api.vec(Math.sin(self.rotation.y), 0, Math.cos(self.rotation.y));
  const to = api.vec(pl.position.x - self.position.x, 0, pl.position.z - self.position.z).normalize();
  return f.dot(to) > 0.25;
}

function hachazo(self, obs) {
  self.lookAt(obs);
  self.playOnce('attack');
  obs.damage(48, self);
  api.noise.emit(self.position, 12, 'hachazo');
  api.sound.play('Golpe', { volume: 0.8 });
  api.story.emit('jackHachazo', { name: obs.name });
  golpe = self.params.cadencia;
}

function golpear(self) {
  if (golpe > 0) return;
  const obs = api.near(self.position, 2.5, { name: 'Puerta*' })[0];
  if (obs) { hachazo(self, obs); return; }
  const pl = api.player;
  if (self.distanceTo(pl) < 1.7 && (!api.vars.escondido || descubierto)) {
    self.lookAt(pl);
    self.playOnce('attack');
    pl.damage(self.params.danio);
    api.sound.play('Daño', { volume: 0.7 });
    api.story.emit('jackGolpe', {});
    golpe = self.params.cadencia;
  }
}

function ir(self, obj, vel, dt) {
  self.lookAt(obj);
  const antes = self.position.clone();
  self.moveTowards(obj, vel, dt, true);
  if (antes.distanceTo(self.position) < vel * dt * 0.25) {
    atasco += dt;
    if (atasco > 0.7) {
      const obs = api.near(self.position, 2.3, { name: 'Puerta*' })[0];
      if (obs && golpe <= 0) hachazo(self, obs);
      else if (atasco > 2) {
        destino = ruta[(i + 1) % ruta.length].clone();
        atasco = 0;
      }
    }
    self.play('idle');
  } else {
    atasco = Math.max(0, atasco - dt);
    self.play(vel > 2 ? 'run' : 'walk');
  }
}

function onUpdate(self, dt) {
  const pl = api.player;
  golpe -= dt; aviso -= dt; jadeo -= dt;
  if (!api.vars.escondido) descubierto = false;
  const d = self.distanceTo(pl);
  api.vars.jackCerca = d < 12;
  if (jadeo <= 0) {
    jadeo = api.random(3, 8);
    if (d < 16) self.playSound('Daño', { volume: 0.22, distance: 16 });
  }

  // La casa lo atrae cuando la cordura se rompe
  if (api.vars.cordura < 28 && estado === 'patrulla' && api.random() < dt * 0.35) {
    estado = 'investigar';
    destino = pl.position.clone();
  }
  if (ve(self)) {
    if (estado !== 'perseguir' && aviso <= 0) {
      api.story.emit('jackVisto', { noche: api.vars.noche });
      if (api.vars.escondido) { api.story.emit('descubierto', { name: self.name }); descubierto = true; }
      aviso = 12;
    }
    estado = 'perseguir';
  } else if (estado === 'perseguir') {
    if (d > self.params.vista * 1.6) { estado = 'investigar'; destino = pl.position.clone(); descubierto = false; }
  }
  const ruido = api.noise.heard(self, self.params.oido);
  if (ruido && estado === 'patrulla' && ruido.kind !== 'hachazo') {
    estado = 'investigar';
    destino = ruido.pos.clone();
  }

  self.vars.estado = estado;
  if (estado === 'perseguir' || (estado === 'investigar' && api.vars.escondido && api.vars.respiracion > 2.3)) {
    if (estado === 'investigar') destino = pl.position.clone();
    if (d > 1.5 && (!api.vars.escondido || descubierto)) ir(self, pl.position, self.params.rapido, dt);
    else { self.lookAt(pl); self.play('idle'); }
    golpear(self);
    return;
  }
  if (estado === 'investigar') {
    if (!destino || self.distanceTo(destino) < 1.4) {
      estado = 'patrulla';
      espera = api.random(1, 3);
      destino = ruta[(i + 1) % ruta.length].clone();
      return;
    }
    ir(self, destino, self.params.lento * 1.7, dt);
    return;
  }
  if (espera > 0) { espera -= dt; self.play('idle'); return; }
  if (!destino || self.distanceTo(destino) < 1.2) {
    i = (i + 1) % ruta.length;
    destino = ruta[i].clone();
    espera = api.random(0.5, 2.5);
    return;
  }
  ir(self, destino, self.params.lento, dt);
}`,
  },
  {
    id: 'rs_puerta', name: 'Puerta del hotel', description: 'Hoja de puerta con bisagra. Se abre con E y Jack la puede destrozar a hachazos.',
    code: String.raw`const params = {
  _a: titulo('Puerta'),
  vida: entero(100, { tip: 'Resistencia a los hachazos de Jack' }),
  angulo: rango(95, 30, 160), velocidad: 4.5, ruido: rango(3, 0, 8),
  cerrada: false, llave: '', mensaje: 'Cerrada.',
};
let abierta = false, ang = 0, base = 0, bisagra = null;

function onStart(self) {
  base = self.rotation.y;
  const r = api.vec(Math.cos(base), 0, -Math.sin(base));
  bisagra = self.startPosition.clone().addScaledVector(r, -0.62);
  if (self.params.vida > 0) { self.health = self.params.vida; self.maxHealth = self.params.vida; }
  api.vars.puertas ??= {};
  api.vars.puertasCerradas ??= {};
  abierta = !!api.vars.puertas[self.id];
  self.vars.cerrada = self.id in api.vars.puertasCerradas ? !!api.vars.puertasCerradas[self.id] : !!self.params.cerrada;
  self.vars.puerta = true;
  if (abierta) {
    ang = api.rad(self.params.angulo);
    self.rotation.y = base + ang;
    self.position.set(bisagra.x + Math.cos(base + ang) * 0.62, self.startPosition.y, bisagra.z - Math.sin(base + ang) * 0.62);
    self.collidable = false;
  }
}

function abrir(self) {
  if (self.vars.cerrada) {
    if (self.params.llave && api.player.hasItem(self.params.llave)) {
      self.vars.cerrada = false;
      api.vars.puertasCerradas[self.id] = false;
      api.toast('Abres con: ' + self.params.llave);
    } else { api.toast(self.params.mensaje); api.sound.play('Golpe', { volume: 0.35 }); return; }
  }
  abierta = !abierta;
  api.vars.puertas[self.id] = abierta;
  api.sound.play('Puerta', { volume: 0.6 });
  api.noise.emit(self.position, self.params.ruido, 'puerta');
}

function onInteract(self) { abrir(self); }

function onMessage(self, msg) {
  if (msg === 'abrir') { abierta = true; api.vars.puertas[self.id] = true; }
  if (msg === 'cerrar') { abierta = false; api.vars.puertas[self.id] = false; }
  if (msg === 'desbloquear') { self.vars.cerrada = false; api.vars.puertasCerradas[self.id] = false; }
  if (msg === 'destrozar') self.damage(999);
}

function onUpdate(self, dt) {
  const objetivo = abierta ? api.rad(self.params.angulo) : 0;
  if (Math.abs(objetivo - ang) < 0.002) return;
  ang += Math.sign(objetivo - ang) * Math.min(Math.abs(objetivo - ang), self.params.velocidad * dt);
  self.rotation.y = base + ang;
  self.position.set(bisagra.x + Math.cos(base + ang) * 0.62, self.startPosition.y, bisagra.z - Math.sin(base + ang) * 0.62);
  self.collidable = ang < 0.25;
}

function onDeath(self) {
  api.story.emit('puertaRota', { name: self.name });
  api.noise.emit(self.position, 14, 'hachazo');
  api.spawn({ type: 'primitive', name: 'Astillas de ' + self.name, shape: 'box', color: '#6b4426', position: [self.position.x, self.startPosition.y + 0.1, self.position.z], scale: [1.3, 0.18, 0.45], collidable: false });
}`,
  },
  {
    id: 'rs_escondite', name: 'Escondite (armario)', description: 'Armario o bañera donde esconderse. Mantén Ctrl para contener la respiración; si Jack oye respirar, te encuentra.',
    code: String.raw`const params = {
  _a: titulo('Escondite'),
  mensaje: textoLargo('Te metes en el armario. No respires.'),
  salida: vec3(0, 0, 2),
};
let dentro = false, guardada = null, suelta = 0;

function onStart(self) {
  self.vars.escondite = true;
  const s = api.vars.esconderSalida;
  if (Array.isArray(s)) guardada = api.vec(s[0], s[1], s[2]);
  dentro = !!api.vars.escondido && api.vars.esconditeId === self.id;
  if (dentro) api.player.speed = 0;
}

function onInteract(self, player) {
  if (!api.vars.escondido) {
    guardada = player.position.clone();
    const sal = self.params.salida;
    api.vars.esconderSalida = sal && sal.isVector3 ? [sal.x, sal.y, sal.z] : [guardada.x, guardada.y, guardada.z];
    api.vars.escondido = true;
    api.vars.esconditeId = self.id;
    api.vars.respiracion = 0;
    dentro = true;
    player.teleport(self.position.x, self.position.y, self.position.z);
    player.speed = 0;
    api.sound.play('Puerta', { volume: 0.35 });
    api.noise.emit(self.position, 1, 'armario');
    api.toast(self.params.mensaje, 3);
    api.story.emit('escondido', { name: self.name });
  } else {
    dentro = false;
    api.vars.escondido = false;
    api.vars.esconditeId = null;
    api.vars.respiracion = 0;
    const s = api.vars.esconderSalida;
    if (Array.isArray(s)) player.teleport(s[0], s[1], s[2]);
    else if (guardada) player.teleport(guardada.x, guardada.y, guardada.z);
    api.vars.esconderSalida = null;
    player.speed = 4.2;
    api.sound.play('Puerta', { volume: 0.4 });
    api.noise.emit(self.position, 4, 'armario');
    api.story.emit('salido', { name: self.name });
  }
}

function onUpdate(self, dt) {
  if (!dentro) return;
  if (api.key('ControlLeft') || api.key('ControlRight')) {
    api.vars.respiracion = 0;
    suelta = Math.max(0, suelta - dt * 2);
  } else {
    api.vars.respiracion = (api.vars.respiracion || 0) + dt;
    suelta += dt;
  }
  if (suelta > 2.5) {
    suelta = 0;
    api.story.emit('respiracion', { name: self.name, segs: 2.5 });
    api.noise.emit(self.position, 5, 'respiracion');
  }
  api.vars.cordura = Math.max(0, (api.vars.cordura || 0) - dt * 0.45);
}`,
  },
  {
    id: 'rs_cordura', name: 'Cordura', description: 'Salud mental invisible: baja con el miedo, la oscuridad y la cercanía de Jack. Al llegar a cero, la partida termina.',
    code: String.raw`const params = {
  _a: titulo('Cordura'),
  maxima: entero(100), baja: entero(35), cerca: rango(10, 4, 18),
  avisos: textoLargo('El hotel respira. (Cuenta hasta diez.|No mires al espejo. Nunca mires al espejo.|Jack está aquí. Mantén la luz encendida.|La habitación 237 no existe. No existe.)'),
};
let t = 0, avisado = false, indice = 0, mensaje = '', avisoT = 0, susto = 0;

function onStart(self) {
  api.vars.cordura = self.params.maxima;
  api.vars.corduraMax = self.params.maxima;
  api.vars.corduraBaja ??= false;
  avisado = !!api.vars.corduraBaja;
  mensaje = '';
  avisoT = 0;
  susto = 0;
}

function onUpdate(self, dt) {
  if (avisoT > 0) {
    avisoT -= dt;
    if (avisoT <= 0) { mensaje = ''; api.ui.setText('HUD Cordura', 'Aviso', ''); }
  }
  if (susto > 0) susto -= dt;
  t -= dt;
  if (t > 0) return;
  t = 0.5;
  const c = api.vars.cordura;
  const jack = api.find('Jack');
  let d = 1e6;
  if (jack) d = jack.distanceTo(api.player);
  let cambio = -0.16; // desgaste natural de la noche
  if (d < self.params.cerca) cambio -= (1 - d / self.params.cerca) * 2.6;
  if (api.vars.escondido) cambio -= 0.45;
  if (susto > 0) cambio -= 0.5;
  const zona = api.find('Zona: Gran Salon');
  if (zona && zona.distanceTo(api.player) < 9) cambio += 0.55; // la luz del salón reconforta
  api.vars.cordura = Math.max(0, Math.min(self.params.maxima, c + cambio * 0.5));

  if (api.vars.cordura < self.params.baja && !avisado) {
    avisado = true;
    api.vars.corduraBaja = true;
    api.story.emit('corduraBaja', { cordura: api.vars.cordura });
  }
  if (api.vars.cordura > self.params.baja + 12) { avisado = false; api.vars.corduraBaja = false; }
  if (api.vars.cordura <= 0) api.lose('Tu mente se ha roto. El Overlook se queda contigo.');
}

function onStory(self, ev, data) {
  if (ev === 'susto237' || ev === 'jackVisto' || ev === 'descubierto') {
    api.vars.cordura = Math.max(0, (api.vars.cordura || 0) - (ev === 'susto237' ? 18 : 9));
    const lineas = String(self.params.avisos).split('|');
    mensaje = lineas[indice % lineas.length] || '';
    indice++;
    avisoT = 5;
    api.ui.setText('HUD Cordura', 'Aviso', mensaje);
  }
  if (ev === 'susto237') susto = 18;
  if (ev === 'nocheCompletada') api.vars.cordura = Math.min(self.params.maxima, (api.vars.cordura || 0) + 22);
}`,
  },
  {
    id: 'rs_hud', name: 'HUD diegético', description: 'Mantiene los paneles de cordura, walkie e inventario y lee las teclas R (walkie) e I (inventario).',
    code: String.raw`const params = {
  _a: titulo('HUD diegético'),
  teclaWalkie: 'KeyR', teclaInventario: 'KeyI',
};
let t = 0, rAntes = false, iAntes = false;

const barra = (v) => {
  const n = Math.max(0, Math.min(20, Math.round(v / 5)));
  return '█'.repeat(n) + '·'.repeat(20 - n);
};

function onUpdate(self, dt) {
  const r = api.key(self.params.teclaWalkie);
  const i = api.key(self.params.teclaInventario);
  if (r && !rAntes) {
    api.vars.walkie = !api.vars.walkie;
    api.sound.play('Clic de menú', { volume: 0.5 });
    api.story.emit('walkie', { abierto: api.vars.walkie });
  }
  if (i && !iAntes) {
    api.vars.inventario = !api.vars.inventario;
    api.sound.play('Clic de menú', { volume: 0.5 });
  }
  rAntes = r; iAntes = i;

  t -= dt;
  if (t > 0) return;
  t = 0.12;
  const c = api.vars.cordura || 0;
  let color = '#d8c9a3';
  if (c < 60) color = '#d9a441';
  if (c < 35) color = '#d1564f';
  if (c < 15) color = '#ff2a2a';
  const aviso = api.ui.get('HUD Cordura', 'Aviso');
  if (aviso) aviso.setColor(color);
  const txt = api.ui.get('HUD Cordura', 'Cordura');
  if (txt) { txt.setText('CORDURA  ' + barra(c)); txt.setColor(color); }
  api.ui.setText('HUD Cordura', 'Noche', 'NOCHE ' + (api.vars.noche || 1) + ' / 5');

  if (api.vars.walkie) {
    api.ui.setText('HUD Walkie', 'Danny', api.vars.dannyLinea || 'Danny: ...');
    api.ui.setText('HUD Walkie', 'Estado', 'WALKIE · R para cerrar');
  } else {
    api.ui.setText('HUD Walkie', 'Danny', '');
    api.ui.setText('HUD Walkie', 'Estado', 'WALKIE · pulsa R');
  }

  if (api.vars.inventario) {
    const inv = api.player.inventory.map((x) => x.name + ' x' + x.qty).join('  ·  ') || 'Nada';
    api.ui.setText('HUD Inventario', 'Objetos', 'OBJETOS: ' + inv);
    api.ui.setText('HUD Inventario', 'Pistas', api.vars.pistas || 'Pulsa I para cerrar');
  } else {
    api.ui.setText('HUD Inventario', 'Objetos', '');
    api.ui.setText('HUD Inventario', 'Pistas', 'I · inventario');
  }

  if (api.vars.escondido) {
    const r2 = api.vars.respiracion || 0;
    let s = 'ARMARIO · mantén CTRL para contener la respiración';
    if (r2 > 1.2) s = 'ESTÁS RESPIRANDO DEMASIADO · ' + r2.toFixed(1) + ' s';
    api.ui.setText('HUD Escondite', 'Respiracion', s);
  } else api.ui.setText('HUD Escondite', 'Respiracion', '');
}`,
  },
  {
    id: 'rs_danny', name: 'Walkie de Danny', description: 'Danny habla por la radio: pistas, avisos y consignas según lo que va pasando.',
    code: String.raw`const params = {
  _a: titulo('Danny por la walkie'),
  lineas: textoLargo('Danny: Wendy, escucha. Hay una niña en la 237. No es la niña.|Danny: Mantén la luz del salón encendida. Allí aún puedes pensar.|Danny: Si oyes el hacha, corre. O esconde la respiración.|Danny: El ascensor baja solo. No subas. Baja.|Danny: Casi está. Escribe lo que recuerdes, y sintoniza la cinta.'),
};
let i = 0;

function linea(txt, autoAbrir = false) {
  api.vars.dannyLinea = txt;
  if (autoAbrir) api.vars.walkie = true;
  if (autoAbrir || api.vars.walkie) api.sound.play('Clic de menú', { volume: 0.35 });
}

function onUpdate(self, dt) {
  if (api.random() < dt * 0.012) {
    const l = String(self.params.lineas).split('|');
    linea(l[i % l.length] || 'Danny: ...');
    i++;
  }
}

function onStory(self, ev, data) {
  if (ev === 'start') linea('Danny: ¿Wendy? ¿Me recibes? Quédate donde hay luz. El hotel te está escuchando.', true);
  if (ev === 'jackVisto') linea('Danny: ¡Jack! No corras por el pasillo: te oye hasta en la nieve.');
  if (ev === 'corduraBaja') linea('Danny: Respira. Cuenta los tablones de la alfombra. No mires al espejo.');
  if (ev === 'escondido') linea('Danny: Perfecto. Calla. Si respiras, sabrá dónde estás.');
  if (ev === 'descubierto') linea('Danny: ¡Ha entrado! Sal y corre hacia el salón.', true);
  if (ev === 'puzle237') linea('Danny: Espejo, llave, habitación. La casa siempre deja una salida.');
  if (ev === 'puzleFrigo') linea('Danny: Frío. Muy frío. Pero ya tienes la válvula para la bañera.');
  if (ev === 'puzleBanera') linea('Danny: Agua. Siempre agua. Ahora escribe lo que viste.');
  if (ev === 'puzleMaquina') linea('Danny: Toma la cinta. Baja al salón y sintoniza la radio.');
  if (ev === 'puzleRadio') linea('Danny: ¿Lo has oído? El ascensor está bajando. Termina lo que empezaste.');
  if (ev === 'nocheCompletada') { api.vars.walkie = false; api.sound.play('Alarma', { volume: 0.35 }); }
  if (ev === 'logro') linea('Danny: Eso es, Wendy. ' + (data && data.nombre ? data.nombre : 'Sigue así.'));
}`,
  },
  {
    id: 'rs_recoger', name: 'Recoger objeto', description: 'Objeto de escena que se coge con E: da el objeto, avanza la misión y desaparece.',
    code: String.raw`const params = {
  _a: titulo('Objeto'),
  item: 'Llave de la 237', cantidad: entero(1, { min: 1, max: 9 }),
  mensaje: 'Lo has cogido.', evento: '', flag: '', pista: '',
};
let cogido = false;

function onStart(self) {
  self.vars.objeto = true;
  api.vars.cogidos ??= {};
  cogido = !!api.vars.cogidos[self.id];
  if (cogido) { self.setVisible(false); self.collidable = false; }
}

function onInteract(self, player) {
  if (cogido) return;
  cogido = true;
  api.vars.cogidos[self.id] = true;
  player.giveItem(self.params.item, self.params.cantidad);
  if (self.params.flag) api.story.setFlag(self.params.flag);
  if (self.params.evento) api.story.emit(self.params.evento, { name: self.name, item: self.params.item });
  api.story.emit('pickup', { item: self.params.item, qty: self.params.cantidad });
  if (self.params.pista) api.vars.pistas = self.params.pista;
  api.toast(self.params.mensaje, 3);
  api.sound.play('Recoger objeto');
  self.setVisible(false);
  self.collidable = false;
}

function onMessage(self, msg) { if (msg === 'reset') { cogido = false; delete api.vars.cogidos[self.id]; self.setVisible(true); self.collidable = true; } }`,
  },
  {
    id: 'rs_nota', name: 'Nota / pista', description: 'Papel, diario o grafiti. Muestra un texto, guarda la pista y avanza la historia.',
    code: String.raw`const params = {
  _a: titulo('Nota'),
  texto: textoLargo('Todo funciona y nada funciona.'),
  evento: '', flag: '', pista: '',
};
let leido = 0;

function onStart(self) { api.vars.notas ??= {}; leido = api.vars.notas[self.id] || 0; }

function onInteract(self) {
  leido++;
  api.vars.notas[self.id] = leido;
  api.story.say('Wendy', self.params.texto, 4);
  api.sound.play('Clic de menú', { volume: 0.4 });
  if (self.params.pista) api.vars.pistas = self.params.pista;
  if (self.params.flag) api.story.setFlag(self.params.flag);
  if (self.params.evento) api.story.emit(self.params.evento, { name: self.name, vez: leido });
}`,
  },
  {
    id: 'rs_espejo237', name: 'Espejo de la 237', description: 'Puzle de la habitación 237: el espejo revela REDRUM y entrega la llave de la habitación.',
    code: String.raw`const params = { _a: titulo('Espejo 237'), pista: 'REDRUM · la llave está detrás del espejo.' };
let paso = 0;

function onStart(self) {
  paso = api.story.flag('llave237Cogida') ? 2 : (api.story.flag('susto237') ? 1 : 0);
}

function onInteract(self, player) {
  paso++;
  if (paso === 1) {
    api.story.emit('susto237', { name: self.name });
    api.sound.play('Alarma', { volume: 0.5 });
    api.cinematic.play('cin_237');
    api.story.setFlag('espejoLeido');
    api.story.setFlag('susto237');
    api.toast('REDRUM', 3);
    api.vars.pistas = self.params.pista;
  } else if (paso === 2 && !player.hasItem('Llave de la 237')) {
    player.giveItem('Llave de la 237');
    api.story.setFlag('llave237Cogida');
    api.toast('Has encontrado la llave de la 237', 3);
    api.sound.play('Recoger objeto');
    api.story.emit('puzle237', { paso: 2, name: self.name });
  } else {
    api.story.say('Wendy', 'El cristal sigue frío. Detrás, solo el hotel.', 3);
  }
}`,
  },
  {
    id: 'rs_candado', name: 'Cámara frigorífica', description: 'Puzle de la cocina: abre la cámara con la manivela y la válvula.',
    code: String.raw`const params = { _a: titulo('Cámara frigorífica'), mensaje: 'Cerrada con una manivela y una válvula.' };
let abierta = false;

function onStart(self) {
  abierta = !!api.story.flag('frigoAbierto');
  if (abierta) { self.setColor('#b9c6cc'); self.collidable = false; }
}

function onInteract(self, player) {
  if (abierta) { api.story.say('Wendy', 'La puerta de la cámara está abierta. El frío sale en nubes.', 3); return; }
  if (player.hasItem('Manivela')) {
    abierta = true;
    player.removeItem('Manivela');
    player.giveItem('Válvula');
    self.setColor('#b9c6cc');
    self.collidable = false;
    api.sound.play('Puerta', { volume: 0.8 });
    api.noise.emit(self.position, 9, 'frigorifico');
    api.toast('La cámara se abre. Dentro hay hielo y una pista.', 3);
    player.giveItem('Pista de la cocina');
    api.vars.pistas = 'Frigorífico abierto · busca la válvula para la bañera.';
    api.story.setFlag('frigoAbierto');
    api.story.emit('puzleFrigo', { name: self.name });
  } else {
    api.toast(self.params.mensaje, 3);
    api.story.say('Wendy', 'Necesito la manivela oxidada de la despensa.', 3);
  }
}`,
  },
  {
    id: 'rs_banera', name: 'Bañera de la suite', description: 'Puzle final: abre el grifo con la válvula y descubre lo que hay en el agua.',
    code: String.raw`const params = { _a: titulo('Bañera'), pista: 'El agua de la bañera guarda la última pista.' };
let llena = false;

function onStart(self) {
  llena = !!api.story.flag('baneraAbierta');
  if (llena) self.setColor('#5a2530');
}

function onInteract(self, player) {
  if (llena) { api.story.say('Wendy', 'El agua está roja. No puedo mirar más.', 3); return; }
  if (!player.hasItem('Válvula')) {
    api.toast('El grifo no tiene válvula.', 3);
    api.story.say('Wendy', 'En la cocina debe quedar una válvula.', 3);
    return;
  }
  player.removeItem('Válvula');
  llena = true;
  self.setColor('#5a2530');
  api.sound.play('Chapuzón', { volume: 0.7 });
  api.noise.emit(self.position, 7, 'agua');
  api.toast('El agua sube. Algo flota.', 3);
  player.giveItem('Pista final');
  api.vars.pistas = self.params.pista;
  api.story.setFlag('baneraAbierta');
  api.story.emit('puzleBanera', { name: self.name });
}`,
  },
  {
    id: 'rs_maquina', name: 'Máquina de escribir', description: 'Puzle de la suite: escribe el mensaje y consigue la cinta de radio.',
    code: String.raw`const params = { _a: titulo('Máquina de escribir'), pista: 'Cinta de radio · sintoniza el salón.' };
let escrito = 0;

function onStart(self) { escrito = api.story.flag('maquinaEscrita') ? 1 : 0; }

function onInteract(self, player) {
  if (escrito >= 1) { api.story.say('Wendy', 'La hoja ya está escrita: Todo funciona y nada funciona.', 3); return; }
  escrito++;
  api.sound.play('Golpe', { volume: 0.45 });
  api.story.say('Máquina de escribir', 'TODO FUNCIONA Y NADA FUNCIONA', 4);
  player.giveItem('Cinta de radio');
  api.vars.pistas = self.params.pista;
  api.story.setFlag('maquinaEscrita');
  api.story.emit('puzleMaquina', { name: self.name });
}`,
  },
  {
    id: 'rs_radio', name: 'Radio del salón', description: 'Puzle final: sintoniza la cinta y despierta el ascensor.',
    code: String.raw`const params = { _a: titulo('Radio del salón') };
let lista = false;

function onStart(self) {
  lista = !!api.story.flag('radioSintonizada');
  if (lista) api.music.stop(0);
}

function onInteract(self, player) {
  if (lista) { api.story.say('Radio', 'Ksssh… el ascensor ya está abajo. Ksssh…', 3); return; }
  if (!player.hasItem('Cinta de radio')) {
    api.toast('La radio está muda. Falta una cinta.', 3);
    api.story.say('Wendy', 'La cinta debe estar en la suite, junto a la máquina de escribir.', 3);
    return;
  }
  player.removeItem('Cinta de radio');
  lista = true;
  api.music.stop(0.5);
  api.sound.play('Alarma', { volume: 0.45 });
  api.story.say('Radio', 'Ksssh… Wendy… baja… el ascensor te espera… Ksssh…', 4);
  api.story.setFlag('radioSintonizada');
  api.story.emit('puzleRadio', { name: self.name });
}`,
  },
  {
    id: 'rs_ascensor', name: 'Ascensor del Overlook', description: 'El ascensor solo baja cuando la radio, la bañera y la máquina de escribir han revelado la salida.',
    code: String.raw`const params = { _a: titulo('Ascensor'), mensaje: 'El ascensor no responde. Las puertas están cerradas.' };

function onInteract(self) {
  if (!api.story.flag('finalListo') || (api.vars.noche || 1) < 5) {
    api.toast(self.params.mensaje, 3);
    api.story.say('Wendy', (api.vars.noche || 1) < 5
      ? 'Danny dijo que bajara… pero antes debo sobrevivir las cinco noches.'
      : 'Danny dijo que bajara… pero algo falta.', 3);
    return;
  }
  api.story.emit('escape', { name: self.name });
  api.sound.play('Puerta', { volume: 0.8 });
  api.cinematic.play('cin_final');
}`,
  },
  {
    id: 'rs_logros', name: 'Logros del Overlook', description: 'Los 12 logros del hotel: se desbloquean con eventos, objetos y decisiones.',
    code: String.raw`const params = { _a: titulo('Logros'), total: entero(12) };
const logros = [
  ['logro_llegada', 'Llegada al Overlook', 'start'],
  ['logro_espejo', 'La 237 no existe', 'susto237'],
  ['logro_llave', 'Llave del espejo', 'puzle237'],
  ['logro_frigo', 'La cámara fría', 'puzleFrigo'],
  ['logro_banera', 'El agua roja', 'puzleBanera'],
  ['logro_maquina', 'Todo funciona', 'puzleMaquina'],
  ['logro_radio', 'Ksssh… Wendy', 'puzleRadio'],
  ['logro_hacha', 'El hacha', 'jackHachazo'],
  ['logro_respira', 'Contén la respiración', 'escondido'],
  ['logro_respiro', 'Demasiado ruido', 'respiracion'],
  ['logro_cordura', 'Al borde', 'corduraBaja'],
];
let t = 0;

function dar(id, nombre, total) {
  if (api.story.flag(id)) return;
  api.story.setFlag(id);
  api.vars.logros = (api.vars.logros || 0) + 1;
  api.toast('★ Logro: ' + nombre + ' (' + api.vars.logros + '/' + total + ')', 4);
  api.sound.play('Clic de menú', { volume: 0.6 });
  api.story.emit('logro', { id: id, nombre: nombre });
}

function onStory(self, ev, data) {
  for (const p of logros) if (p[2] === ev) dar(p[0], p[1], self.params.total);
  if (ev === 'nocheCompletada' && data && data.noche === 5) dar('logro_noche5', 'La última noche', self.params.total);
}

function onUpdate(self, dt) {
  t -= dt;
  if (t > 0) return;
  t = 1;
  if ((api.vars.noche || 1) >= 5 && api.story.flag('finalListo')) dar('logro_noche5', 'La última noche', self.params.total);
}`,
  },
];
