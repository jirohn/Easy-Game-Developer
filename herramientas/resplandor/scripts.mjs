// Micro-códigos de El Resplandor (se guardan dentro del proyecto y se editan en ⚡ Micro-códigos)
//
// Reglas comunes:
//  · Todo el estado que debe sobrevivir a Guardar/Cargar vive en api.vars o en las marcas de la historia.
//  · Cada micro-código se vuelve a sincronizar con onStory('start') (la partida cargada llega después de onStart).
//  · Durante una cinemática nadie mueve a Jack, el reloj no corre y la cordura no baja.
export const SCRIPTS = [
  {
    id: 'rs_director', name: 'Director del Overlook', description: 'Reloj de las cinco noches. Lleva el tiempo en api.vars.nocheRestante, emite nocheCompletada y, en la última noche, hace llegar el ascensor.',
    code: String.raw`const params = {
  _a: titulo('Director del Overlook'),
  duraciones: textoLargo('150;180;200;210;240', { tip: 'Segundos de cada una de las 5 noches' }),
  extra: entero(60, { tip: 'Segundos extra de la última noche si aún falta algún puzle' }),
  musica: 'b_m_misterio',
  ambiente: entero(22, { tip: 'Cada cuántos segundos cruje el hotel (trueno lejano y luces que titubean)' }),
};
let amb = 0;
const dur = (self) => String(self.params.duraciones || '').split(';').map((x) => Math.max(20, Number(x) || 120));

function base(self) {
  api.vars.noche ??= 1;
  api.vars.cordura ??= 100;
  api.vars.bateria ??= 100;
  api.vars.aire ??= 100;
  api.vars.logros ??= 0;
  api.vars.walkie ??= false;
  api.vars.escondido = false;
  api.vars.respiracion = 0;
  if (api.vars.nocheRestante == null) api.vars.nocheRestante = dur(self)[Math.min(4, api.vars.noche - 1)];
}

function onStart(self) {
  base(self);
  amb = self.params.ambiente;
  api.world.setDayCycle(false);
  api.world.setTime(23.4);
  api.music.play(self.params.musica, { fade: 2 });
}

function onStory(self, ev) { if (ev === 'start') base(self); }

function onMessage(self, msg, data) {
  if (msg === 'reiniciar') {
    const n = Math.max(1, Math.min(5, (data && data.noche) || 1));
    api.vars.noche = n;
    api.vars.nocheRestante = dur(self)[n - 1];
  }
  if (msg === 'alargar') api.vars.nocheRestante = Math.max(0, api.vars.nocheRestante || 0) + ((data && data.segs) || 30);
  if (msg === 'guardar') { api.story.save(); api.toast('Partida guardada', 2); }
}

function onUpdate(self, dt) {
  if (api.cinematic.playing || api.story.flag('muerto') || api.story.flag('escapada')) return;
  amb -= dt;
  if (amb <= 0) {
    amb = self.params.ambiente * api.random(0.6, 1.5);
    if (api.random() < 0.45) { api.sound.play('Trueno', { volume: 0.22 }); api.broadcast('parpadear'); }
    else api.sound.play('Golpe', { volume: 0.1 });
    api.story.emit('susurro', { noche: api.vars.noche });
  }
  if (api.vars.ascensorLlego) return;          // última noche resuelta: ya no hay reloj
  if (!(api.vars.nocheRestante < 1e6)) return; // entre noches (esperando la cinemática)
  api.vars.nocheRestante -= dt;
  if (api.vars.nocheRestante > 0) return;
  const n = api.vars.noche || 1;
  if (n < 5) {
    api.vars.nocheRestante = 1e9;
    api.story.emit('nocheCompletada', { noche: n });
    return;
  }
  if (api.story.flag('finalListo')) {
    api.vars.nocheRestante = 0;
    api.vars.ascensorLlego = true;
    api.story.setFlag('ascensorLlego');
    api.story.emit('ascensorLlega', {});
  } else {
    api.vars.nocheRestante = self.params.extra;
    api.story.emit('faltaAlgo', {});
  }
}`,
  },
  {
    id: 'rs_jack', name: 'Jack Torrance', description: 'IA de Jack: patrulla por el grafo de habitaciones, abre puertas, oye ruidos, te ve solo si hay línea de visión (y mejor si hay luz), persigue y rompe puertas a hachazos.',
    code: String.raw`const params = {
  _a: titulo('Jack Torrance'),
  lento: rango(1.2, 0.4, 3, 0.05, { tip: 'Velocidad patrullando (m/s)' }),
  rapido: rango(3.0, 1, 6, 0.05, { tip: 'Velocidad persiguiendo (m/s)' }),
  vista: rango(13, 4, 30, 0.5, { tip: 'Hasta dónde te ve si estás iluminada' }),
  oido: rango(1.1, 0.3, 2.5, 0.05),
  golpe: entero(30, { tip: 'Cordura que quita cada vez que te alcanza' }),
  cadencia: rango(2.2, 0.5, 5, 0.1),
  _b: titulo('Navegación (la genera el plano del hotel)'),
  nodos: textoLargo(''), aristas: textoLargo(''), puertas: textoLargo(''),
};
let N = [], ADJ = [], PU = {};
let estado = 'patrulla', ruta = [], meta = null, recalc = 0, pausa = 2, golpeT = 0, atasco = 0;
let visT = 0, veo = false, aviso = 0, pasos = 0, enCine = false, ultimaVista = null, perdido = 0, furia = false, descT = 0;
let vLento = 1.2, vRapido = 3, calma = 0;

function leer(self) {
  N = String(self.params.nodos || '').split(';').filter(Boolean).map((s) => { const a = s.split(',').map(Number); return api.vec(a[0], 0, a[1]); });
  ADJ = N.map(() => []);
  String(self.params.aristas || '').split(';').filter(Boolean).forEach((s) => { const a = s.split('-').map(Number); if (ADJ[a[0]] && ADJ[a[1]]) { ADJ[a[0]].push(a[1]); ADJ[a[1]].push(a[0]); } });
  PU = {};
  String(self.params.puertas || '').split(';').filter(Boolean).forEach((s) => { const i = s.indexOf(':'); PU[Number(s.slice(0, i))] = s.slice(i + 1); });
}
const plano = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const puerta = (id) => (PU[id] ? api.find(PU[id]) : null);
const cerradaConLlave = (id) => { const h = puerta(id); return !!(h && h.vars.cerrada); };
function cercano(p) {
  let best = -1, bd = 1e9;
  for (let i = 0; i < N.length; i++) { if (PU[i] !== undefined) continue; const d = (N[i].x - p.x) ** 2 + (N[i].z - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
function camino(a, b) {
  if (a < 0 || b < 0) return [];
  const dist = N.map(() => 1e9), prev = N.map(() => -1), hecho = N.map(() => false);
  dist[a] = 0;
  for (;;) {
    let u = -1, bd = 1e9;
    for (let i = 0; i < N.length; i++) if (!hecho[i] && dist[i] < bd) { bd = dist[i]; u = i; }
    if (u < 0 || u === b) break;
    hecho[u] = true;
    for (const v of ADJ[u]) {
      if (PU[v] !== undefined && cerradaConLlave(v)) continue;
      const w = dist[u] + N[u].distanceTo(N[v]);
      if (w < dist[v]) { dist[v] = w; prev[v] = u; }
    }
  }
  if (dist[b] >= 1e9) return [];
  const out = [];
  for (let v = b; v !== -1; v = prev[v]) out.unshift(v);
  return out;
}
function fijarMeta(self, p, umbral = 1.5) {
  if (meta && plano(meta, p) < umbral && recalc > 0) return;
  meta = p.clone();
  ruta = camino(cercano(self.position), cercano(p));
  if (ruta.length > 1 && plano(self.position, N[ruta[1]]) < plano(N[ruta[0]], N[ruta[1]])) ruta.shift();
  recalc = estado === 'perseguir' ? 1 : 6;
}

function aplicarNoche(self) {
  const n = api.vars.noche || 1;
  vLento = self.params.lento * (1 + 0.07 * (n - 1));
  vRapido = self.params.rapido * (1 + 0.05 * (n - 1)) * (furia ? 1.1 : 1);
}
function reiniciar() { ruta = []; meta = null; recalc = 0; estado = 'patrulla'; pausa = 1.5; perdido = 0; }

function onStart(self) {
  leer(self);
  self.vars.jack = true;
  self.health = 99999; self.maxHealth = 99999;
  aplicarNoche(self);
}

function onStory(self, ev, data) {
  if (ev === 'start' || ev === 'chapterStart') { furia = !!api.story.flag('ascensorLlego'); aplicarNoche(self); reiniciar(); }
  // al empezar cada noche Jack tarda en aparecer (en la primera, bastante: es para aprender)
  if (ev === 'chapterStart') calma = (api.vars.noche || 1) <= 1 ? 45 : 12;
  if (ev === 'start' && data && data.loaded) calma = 6;
  if (ev === 'ascensorLlega') { furia = true; aplicarNoche(self); }
}

// ¿hay luz donde está Wendy? (lámparas encendidas cerca o su propia linterna)
function iluminada() {
  if (api.vars.linterna) return true;
  const L = api.vars.luces || {}, p = api.player.position;
  for (const id in L) { const l = L[id]; if (l[3] && Math.hypot(p.x - l[0], p.z - l[1]) < l[2]) return true; }
  return false;
}

function ve(self, d) {
  const pl = api.player;
  if (Math.abs(pl.position.y - self.position.y) > 2.5) return false;
  if (api.vars.escondido) return d < 4.5 && ((api.vars.respiracion || 0) > 2.3 || (api.vars.jadeo || 0) > 0);
  if (d < 1.8) return true;
  const alcance = self.params.vista * (iluminada() ? 1 : 0.45) * (estado === 'perseguir' ? 1.4 : 1);
  if (d > alcance) return false;
  if (estado !== 'perseguir') {
    const f = api.vec(Math.sin(self.rotation.y), 0, Math.cos(self.rotation.y));
    const to = api.vec(pl.position.x - self.position.x, 0, pl.position.z - self.position.z).normalize();
    if (f.dot(to) < 0.3) return false;
  }
  return api.lineOfSight(self, pl);
}

// el haz de la linterna le da en la cara aunque no te esté mirando
function haz(self, d) {
  if (!api.vars.linterna || api.vars.escondido || d > 18 || estado === 'perseguir') return false;
  const pl = api.player, fw = pl.forward;
  const to = api.vec(self.position.x - pl.position.x, 0, self.position.z - pl.position.z).normalize();
  return fw.dot(to) > 0.92 && api.lineOfSight(pl, self);
}

function paso(self, obj, vel, dt) {
  const ax = self.position.x, az = self.position.z;
  self.lookAt(obj);
  self.moveTowards(obj, vel, dt, true);
  if (Math.hypot(self.position.x - ax, self.position.z - az) < vel * dt * 0.3) {
    const dx = obj.x - ax, dz = obj.z - az, L = Math.hypot(dx, dz) || 1;
    for (const s of [1, -1]) {
      const lado = api.vec(ax + (-dz / L) * s * 0.7 + (dx / L) * 0.25, self.position.y, az + (dx / L) * s * 0.7 + (dz / L) * 0.25);
      self.moveTowards(lado, vel * 0.8, dt, true);
      if (Math.hypot(self.position.x - ax, self.position.z - az) > vel * dt * 0.3) break;
    }
    atasco += dt;
    if (atasco > 1.4) { atasco = 0; recalc = 0; if (ruta.length) ruta.shift(); }
    self.play('idle');
  } else {
    atasco = Math.max(0, atasco - dt);
    self.play(vel > 2 ? 'run' : 'walk');
  }
}

function hachazo(self, h) {
  self.lookAt(h.position);
  self.playOnce('attack');
  h.damage(40, self);
  api.noise.emit(self.position, 12, 'hachazo');
  api.sound.play('Golpe', { volume: 0.9 });
  api.story.emit('jackHachazo', { name: h.name });
  golpeT = self.params.cadencia;
  pausa = 0.45;
}

function porLaPuerta(self, h) {
  self.lookAt(h.position);
  self.play('idle');
  if (golpeT > 0) return;
  if (estado === 'perseguir' && (h.maxHealth || 0) > 0) hachazo(self, h);
  else { self.send(h.name, 'abrir', { por: 'jack' }); golpeT = 0.9; }
}

// sigue la ruta; devuelve true al llegar a la meta
function seguir(self, vel, dt) {
  while (ruta.length && plano(self.position, N[ruta[0]]) < 0.45) ruta.shift();
  if (ruta.length && PU[ruta[0]] !== undefined && plano(self.position, N[ruta[0]]) < 1.6) {
    const h = puerta(ruta[0]);
    if (h && !h.vars.abierta) { porLaPuerta(self, h); return false; }
  }
  const obj = ruta.length ? N[ruta[0]] : meta;
  if (!obj) return true;
  if (!ruta.length && plano(self.position, meta) < 0.6) return true;
  paso(self, obj, vel, dt);
  return false;
}

function destinoPatrulla(self) {
  const n = api.vars.noche || 1, pl = api.player.position;
  for (let k = 0; k < 8; k++) {
    let id;
    if (api.random() < 0.2 + 0.1 * n) {
      // la casa le susurra dónde estás: va a una celda cercana a ti
      id = cercano(api.vec(pl.x + api.random(-5, 5), 0, pl.z + api.random(-5, 5)));
    } else {
      const celdas = []; for (let i = 0; i < N.length; i++) if (PU[i] === undefined) celdas.push(i);
      id = celdas[Math.floor(api.random(0, celdas.length))];
    }
    if (id === undefined || id < 0) continue;
    if (camino(cercano(self.position), id).length) return N[id].clone();
  }
  return N[cercano(self.position)].clone();
}

function atrapar(self) {
  if (golpeT > 0) return;
  golpeT = self.params.cadencia;
  const pl = api.player;
  self.lookAt(pl.position);
  self.playOnce('attack');
  api.sound.play('Daño', { volume: 0.85 });
  api.vars.causa = 'jack';
  api.vars.cordura = Math.max(0, (api.vars.cordura || 0) - self.params.golpe);
  pl.damage(1); pl.health = pl.maxHealth;   // destello rojo; la "vida" del juego es la cordura
  const dx = pl.position.x - self.position.x, dz = pl.position.z - self.position.z, L = Math.hypot(dx, dz) || 1;
  pl.push((dx / L) * 7, 2.5, (dz / L) * 7);
  api.story.emit('jackGolpe', {});
  pausa = 1.4;   // se recompone: es tu oportunidad de huir
}

function onUpdate(self, dt) {
  if (api.cinematic.playing) { enCine = true; return; }
  if (enCine) { enCine = false; reiniciar(); }
  if (api.story.flag('muerto') || api.story.flag('escapada')) { self.play('idle'); return; }
  golpeT -= dt; aviso -= dt; pasos -= dt; visT -= dt; recalc -= dt; descT -= dt;
  const pl = api.player, d = self.distanceTo(pl);
  api.vars.jackDist = d;
  if (pasos <= 0) { pasos = estado === 'perseguir' ? 0.45 : 0.8; if (d < 16) self.playSound('Paso', { volume: estado === 'perseguir' ? 0.8 : 0.5, distance: 16 }); }
  if (calma > 0) { calma -= dt; self.play('idle'); return; }
  if (pausa > 0) { pausa -= dt; self.play('idle'); return; }

  if (visT <= 0) {
    visT = 0.2;
    veo = ve(self, d);
    if (!veo && haz(self, d)) { estado = 'buscar'; fijarMeta(self, pl.position.clone(), 0.5); api.story.emit('jackAlertado', {}); }
  }
  if (veo) {
    if (api.vars.escondido && descT <= 0) { descT = 4; api.story.emit('descubierto', { name: self.name }); }
    if (estado !== 'perseguir' && aviso <= 0) { aviso = 15; api.story.emit('jackVisto', { noche: api.vars.noche }); }
    estado = 'perseguir';
    ultimaVista = pl.position.clone();
    perdido = 0;
  } else if (estado === 'perseguir') {
    perdido += dt;
    if (perdido > 3.5) { estado = 'buscar'; fijarMeta(self, ultimaVista || pl.position.clone(), 0.5); }
  }
  if (estado === 'patrulla' && (furia || (api.vars.cordura || 100) < 25) && api.random() < dt * 0.3) { estado = 'buscar'; fijarMeta(self, pl.position.clone(), 0.5); }
  // revisa armarios si estás escondida cerca
  if (estado === 'patrulla' && api.vars.escondido && d < 7 && api.random() < dt * 0.15) {
    const a = api.findById(api.vars.esconditeId);
    if (a) { estado = 'buscar'; fijarMeta(self, a.position.clone(), 0.5); }
  }
  const ruido = api.noise.heard(self, self.params.oido);
  if (ruido && estado !== 'perseguir' && ruido.kind !== 'hachazo') { estado = 'buscar'; fijarMeta(self, ruido.pos.clone()); }
  self.vars.estado = estado;

  if (estado === 'perseguir') {
    if (d < 1.5) { self.lookAt(pl.position); self.play('idle'); if (veo && !api.vars.escondido) atrapar(self); return; }
    if (veo && d < 7) { paso(self, pl.position, vRapido, dt); ruta = []; meta = null; }
    else { fijarMeta(self, pl.position.clone(), 0.8); seguir(self, vRapido, dt); }
    return;
  }
  if (estado === 'buscar') {
    if (!meta || seguir(self, vLento * 1.7, dt)) { estado = 'patrulla'; pausa = api.random(1.5, 3); meta = null; ruta = []; }
    return;
  }
  if (!meta) fijarMeta(self, destinoPatrulla(self), 0.1);
  if (seguir(self, vLento, dt)) { meta = null; ruta = []; pausa = api.random(1, 3.5); }
}`,
  },
  {
    id: 'rs_puerta', name: 'Puerta del hotel', description: 'Hoja de puerta con bisagra. Se abre con E, puede ir cerrada con llave o desbloquearse con la historia. Jack la abre o la rompe a hachazos.',
    code: String.raw`const params = {
  _a: titulo('Puerta'),
  vida: entero(110, { tip: 'Resistencia a los hachazos (0 = irrompible)' }),
  angulo: rango(95, 30, 160), velocidad: 4.5, ruido: rango(3, 0, 8),
  cerrada: false, llave: '', mensaje: 'Cerrada.',
  flag: '', evento: '',
};
let abierta = false, ang = 0, base = 0, bisagra = null;

function colocar(self) {
  self.rotation.y = base + ang;
  self.position.set(bisagra.x + Math.cos(base + ang) * 0.62, self.startPosition.y, bisagra.z - Math.sin(base + ang) * 0.62);
  self.collidable = ang < 0.25;
}
function poner(self, v) { abierta = v; self.vars.abierta = v; api.vars.puertas[self.id] = v; }

function sync(self) {
  api.vars.puertas ??= {}; api.vars.puertasCerradas ??= {}; api.vars.puertasRotas ??= {};
  if (api.vars.puertasRotas[self.id]) { self.destroy(); return; }
  self.vars.puerta = true;
  self.vars.cerrada = self.id in api.vars.puertasCerradas ? !!api.vars.puertasCerradas[self.id] : !!self.params.cerrada;
  abierta = !!api.vars.puertas[self.id];
  self.vars.abierta = abierta;
  ang = abierta ? api.rad(self.params.angulo) : 0;
  colocar(self);
}

function onStart(self) {
  base = self.rotation.y;
  const r = api.vec(Math.cos(base), 0, -Math.sin(base));
  bisagra = self.startPosition.clone().addScaledVector(r, -0.62);
  if (self.params.vida > 0) { self.health = self.params.vida; self.maxHealth = self.params.vida; }
  else { self.health = 0; self.maxHealth = 0; }
  sync(self);
}

function onStory(self, ev) { if (ev === 'start') sync(self); }

function desbloquear(self) {
  self.vars.cerrada = false;
  api.vars.puertasCerradas[self.id] = false;
  if (self.params.flag) api.story.setFlag(self.params.flag);
  if (self.params.evento) api.story.emit(self.params.evento, { name: self.name });
}

function onInteract(self) {
  if (self.vars.cerrada) {
    if (self.params.llave && api.player.hasItem(self.params.llave)) {
      desbloquear(self);
      api.toast('Abres con: ' + self.params.llave, 2.5);
      api.sound.play('Clic de menú', { volume: 0.6 });
    } else {
      api.toast(self.params.mensaje, 3);
      api.sound.play('Golpe', { volume: 0.3 });
      api.story.emit('puertaCerrada', { name: self.name });
      return;
    }
  }
  poner(self, !abierta);
  api.sound.play('Puerta', { volume: 0.55 });
  api.noise.emit(self.position, self.params.ruido, 'puerta');
}

function onMessage(self, msg) {
  if (msg === 'abrir' && !self.vars.cerrada && !abierta) {
    poner(self, true);
    self.playSound('Puerta', { volume: 0.7, distance: 16 });
    api.noise.emit(self.position, self.params.ruido, 'puerta');
  }
  if (msg === 'cerrar') poner(self, false);
  if (msg === 'desbloquear') desbloquear(self);
  if (msg === 'bloquear') { self.vars.cerrada = true; api.vars.puertasCerradas[self.id] = true; poner(self, false); }
  if (msg === 'destrozar' && self.maxHealth > 0) self.damage(99999);
}

function onUpdate(self, dt) {
  const objetivo = abierta ? api.rad(self.params.angulo) : 0;
  if (Math.abs(objetivo - ang) < 0.002) return;
  ang += Math.sign(objetivo - ang) * Math.min(Math.abs(objetivo - ang), self.params.velocidad * dt);
  colocar(self);
}

function onDeath(self) {
  api.vars.puertasRotas[self.id] = true;
  api.story.emit('puertaRota', { name: self.name });
  api.noise.emit(self.position, 14, 'hachazo');
  api.sound.play('Romper', { volume: 0.9 });
  api.spawn({ type: 'primitive', name: 'Astillas de ' + self.name, shape: 'box', color: '#5a3a20', position: [self.startPosition.x, 0.06, self.startPosition.z], scale: [1.2, 0.08, 0.5], collidable: false });
}`,
  },
  {
    id: 'rs_escondite', name: 'Escondite (armario)', description: 'Armario donde esconderse: E para entrar y salir. Mantén Ctrl (o C) para contener la respiración; el aire se acaba y si jadeas, Jack te oye.',
    code: String.raw`const params = {
  _a: titulo('Escondite'),
  mensaje: textoLargo('Te metes en el armario. Contén la respiración (Ctrl o C).'),
  salida: vec3(0, 0, 2),
  consumo: rango(20, 5, 60, 1, { tip: 'Aire que gastas por segundo conteniendo la respiración' }),
};
let dentro = false, gracia = 0, respiro = 0;
const conteniendo = () => api.key('ControlLeft') || api.key('ControlRight') || api.key('KeyC');

function entrar(self) {
  if (api.vars.escondido) return;
  api.vars.velocidadBase ??= api.player.speed || 4.2;
  dentro = true; gracia = 0.4; respiro = 0;
  api.vars.escondido = true; api.vars.esconditeId = self.id;
  api.vars.respiracion = 0; api.vars.aire = 100; api.vars.jadeo = 0;
  self.collidable = false;
  api.player.teleport(self.position.x, self.position.y - self.scale.y / 2 + 0.05, self.position.z);
  api.player.face(self.params.salida);
  api.player.speed = 0;
  api.player.canJump = false;
  api.sound.play('Puerta', { volume: 0.35 });
  api.noise.emit(self.position, 1.5, 'armario');
  api.toast(self.params.mensaje, 3);
  api.story.emit('escondido', { name: self.name });
}

function salir(self) {
  if (!dentro) return;
  dentro = false;
  api.vars.escondido = false; api.vars.esconditeId = null;
  api.vars.respiracion = 0; api.vars.jadeo = 0; api.vars.aire = 100;
  const s = self.params.salida;
  api.player.teleport(s.x, 0.05, s.z);
  self.collidable = true;
  api.player.speed = api.vars.velocidadBase || 4.2;
  api.player.canJump = true;
  api.sound.play('Puerta', { volume: 0.4 });
  api.noise.emit(self.position, 4, 'armario');
  api.story.emit('salido', { name: self.name });
}

function onInteract(self) {
  if (dentro) { if (gracia <= 0) salir(self); return; }
  entrar(self);
}

function onStory(self, ev) {
  if (ev === 'descubierto' && dentro) { salir(self); api.toast('¡Jack ha abierto el armario!', 2.5); }
  if (ev === 'start' && !dentro && api.vars.escondido && api.vars.esconditeId === self.id) {
    // partida guardada con Wendy escondida: sale al cargar
    dentro = true; salir(self);
  }
  if ((ev === 'muerto' || ev === 'cinematicStart') && dentro && api.story.flag('muerto')) salir(self);
}

function onUpdate(self, dt) {
  if (!dentro) return;
  gracia -= dt;
  if (api.cinematic.playing) return;
  api.vars.jadeo = Math.max(0, (api.vars.jadeo || 0) - dt);
  // tras quedarte sin aire no puedes volver a contenerla hasta recuperar el aliento
  if (conteniendo() && api.vars.aire > 0 && api.vars.jadeo <= 0) {
    api.vars.aire = Math.max(0, api.vars.aire - self.params.consumo * dt);
    api.vars.respiracion = 0;
    if (api.vars.aire <= 0) {
      // sin aire: bocanada que se oye
      api.vars.jadeo = 2.5;
      api.vars.respiracion = 3;
      api.sound.play('Daño', { volume: 0.35 });
      api.noise.emit(self.position, 6, 'jadeo');
      api.story.emit('respiracion', { name: self.name, jadeo: true });
    }
  } else {
    api.vars.aire = Math.min(100, api.vars.aire + 14 * dt);
    api.vars.respiracion = (api.vars.respiracion || 0) + dt;
    respiro += dt;
    if (respiro > 3) { respiro = 0; api.noise.emit(self.position, 2.5, 'respiracion'); }
  }
}`,
  },
  {
    id: 'rs_cordura', name: 'Cordura', description: 'La "vida" de Wendy: baja a oscuras, con Jack cerca y con los sustos; sube junto a la luz cálida del Gran Salón. A cero, cinemática de muerte y fin.',
    code: String.raw`const params = {
  _a: titulo('Cordura'),
  maxima: entero(100), baja: entero(35), cerca: rango(10, 4, 18),
  avisos: textoLargo('El hotel respira. Cuenta hasta diez.|No mires a los espejos.|Jack está cerca. Busca luz.|La 237 no existe. No existe.|Las paredes tienen oídos.'),
};
let t = 0, avisoT = 0, susto = 0, indice = 0, avisado = false;

const dentroZona = (z, p) => Math.abs(p.x - z.position.x) < z.scale.x / 2 && Math.abs(p.z - z.position.z) < z.scale.z / 2;
function cercaDeLuz(p, k) {
  const L = api.vars.luces || {};
  for (const id in L) { const l = L[id]; if (l[3] && Math.hypot(p.x - l[0], p.z - l[1]) < l[2] * k) return true; }
  return false;
}

function onStart(self) {
  api.vars.cordura ??= self.params.maxima;
  avisado = !!api.vars.corduraBaja;
}

function aviso(self) {
  const lineas = String(self.params.avisos).split('|');
  api.ui.setText('HUD Cordura', 'Aviso', lineas[indice % lineas.length] || '');
  indice++;
  avisoT = 5;
}

function morir() {
  if (api.story.flag('muerto')) return;
  if ((api.vars.jackDist || 99) < 3) api.vars.causa = 'jack';
  api.story.setFlag('muerto');
  api.story.emit('muerto', { causa: api.vars.causa || 'locura' });
  api.cinematic.play(api.vars.causa === 'jack' ? 'cin_atrapada' : 'cin_locura');
}

function cambiar(self, delta) {
  api.vars.cordura = Math.max(0, Math.min(self.params.maxima, (api.vars.cordura || 0) + delta));
  if (api.vars.cordura < self.params.baja && !avisado) { avisado = true; api.vars.corduraBaja = true; api.story.emit('corduraBaja', { cordura: api.vars.cordura }); }
  if (api.vars.cordura > self.params.baja + 12 && avisado) { avisado = false; api.vars.corduraBaja = false; }
  if (api.vars.cordura <= 0) morir();
}

function onUpdate(self, dt) {
  if (avisoT > 0) { avisoT -= dt; if (avisoT <= 0) api.ui.setText('HUD Cordura', 'Aviso', ''); }
  if (api.cinematic.playing || api.story.flag('muerto') || api.story.flag('escapada')) return;
  if (susto > 0) susto -= dt;
  t -= dt;
  if (t > 0) return;
  t = 0.5;
  const p = api.player.position;
  let c = -0.1;                                         // desgaste de la noche
  const jd = api.vars.jackDist ?? 99;
  if (jd < self.params.cerca) c -= (1 - jd / self.params.cerca) * 1.8;
  const luz = api.vars.linterna || cercaDeLuz(p, 1);
  if (!luz) c -= 0.25;                                  // la oscuridad pesa
  if (api.vars.escondido) c -= 0.08;
  if (susto > 0) c -= 0.4;
  const salon = api.find('Zona: Gran Salon');
  if (salon && dentroZona(salon, p) && cercaDeLuz(p, 1) && jd > 8) c += 0.9;   // el refugio
  if (c < 0 && jd > 6) api.vars.causa = 'locura';
  cambiar(self, c * 0.5);
}

function onStory(self, ev) {
  const golpes = { susto237: 18, gemelas: 10, jackVisto: 4, descubierto: 8, puertaRota: 5, jackAlertado: 3 };
  if (golpes[ev]) { cambiar(self, -golpes[ev]); aviso(self); }
  if (ev === 'jackGolpe') { aviso(self); cambiar(self, 0); }
  if (ev === 'susto237') susto = 15;
  if (ev === 'nocheCompletada') cambiar(self, 25);
  if (ev === 'start') avisado = !!api.vars.corduraBaja;
}`,
  },
  {
    id: 'rs_hud', name: 'HUD diegético', description: 'Paneles de noche y reloj, cordura, linterna, walkie, objetos y rendija del armario. Lee R (walkie) e I (objetos) y crea los botones táctiles en Android.',
    code: String.raw`const params = { _a: titulo('HUD diegético'), teclaWalkie: 'KeyR', teclaObjetos: 'KeyI' };
let t = 0, rA = false, iA = false;
const cache = {};

function texto(scr, el, txt) { const k = scr + '/' + el; if (cache[k] === txt) return; cache[k] = txt; api.ui.setText(scr, el, txt); }
function ver(scr, el, v) { const k = 'v:' + scr + '/' + el; if (cache[k] === v) return; cache[k] = v; const h = api.ui.get(scr, el); if (h) h.setVisible(v); }
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function onStart() {
  // botones táctiles (solo aparecen en móvil/tablet)
  api.touch.add('🔦', 'KeyF', { title: 'Linterna' });
  api.touch.add('📻', 'KeyR', { title: 'Walkie' });
  api.touch.add('🎒', 'KeyI', { title: 'Objetos' });
  api.touch.add('🤫', 'ControlLeft', { hold: true, title: 'Contener la respiración' });
}

function onUpdate(self, dt) {
  const r = api.key(self.params.teclaWalkie), i = api.key(self.params.teclaObjetos);
  if (r && !rA && !api.cinematic.playing) { api.vars.walkie = !api.vars.walkie; api.sound.play('Clic de menú', { volume: 0.5 }); api.story.emit('walkie', { abierto: api.vars.walkie }); }
  if (i && !iA && !api.cinematic.playing) { api.vars.inventario = !api.vars.inventario; api.sound.play('Clic de menú', { volume: 0.5 }); }
  rA = r; iA = i;

  t -= dt;
  if (t > 0) return;
  t = 0.15;
  const n = api.vars.noche || 1, rest = api.vars.nocheRestante;
  let linea = 'NOCHE ' + n + ' / 5';
  if (api.vars.ascensorLlego) linea += ' · EL ASCENSOR TE ESPERA';
  else if (rest != null && rest < 1e6) linea += (n < 5 ? ' · AMANECE EN ' : ' · ASCENSOR EN ') + mmss(rest);
  texto('HUD Cordura', 'Noche', linea);

  texto('HUD Walkie', 'Danny', api.vars.walkie ? (api.vars.dannyLinea || 'Danny: …') : '');
  texto('HUD Walkie', 'Estado', api.vars.walkie ? 'WALKIE · R para cerrar' : 'WALKIE · R');

  const inv = !!api.vars.inventario;
  ver('HUD Inventario', 'Cristal', inv);
  if (inv) {
    const lista = api.player.inventory.map((x) => x.name + (x.qty > 1 ? ' x' + x.qty : '')).join('  ·  ') || 'Nada';
    texto('HUD Inventario', 'Objetos', 'OBJETOS: ' + lista);
    texto('HUD Inventario', 'Pistas', api.vars.pistas ? 'ÚLTIMA PISTA: ' + api.vars.pistas : 'Sin pistas todavía');
  } else { texto('HUD Inventario', 'Objetos', ''); texto('HUD Inventario', 'Pistas', ''); }

  const esc = !!api.vars.escondido;
  ver('HUD Escondite', 'Rendija arriba', esc);
  ver('HUD Escondite', 'Rendija abajo', esc);
  ver('HUD Escondite', 'Aire', esc);
  let s = '';
  if (esc) {
    if ((api.vars.jadeo || 0) > 0) s = '¡TE HAS QUEDADO SIN AIRE!';
    else if ((api.vars.respiracion || 0) > 1.2) s = 'RESPIRAS DEMASIADO FUERTE · mantén Ctrl / C';
    else s = 'CONTÉN LA RESPIRACIÓN · E para salir';
  }
  texto('HUD Escondite', 'Respiracion', s);
}`,
  },
  {
    id: 'rs_danny', name: 'Walkie de Danny', description: 'Danny habla por la walkie: avisos, consignas y pistas según lo que va pasando.',
    code: String.raw`const params = {
  _a: titulo('Danny por la walkie'),
  lineas: textoLargo('Danny: Si las luces titubean, es que él está cerca.|Danny: La luz del salón te calma. Allí puedes pensar.|Danny: Si oyes el hacha, escóndete y no respires.|Danny: No corras si no te ve. Correr hace ruido.|Danny: La linterna se cansa. Apágala y descansa en la luz.'),
};
let i = 0, t = 40;

function linea(txt, abrir = false) {
  api.vars.dannyLinea = txt;
  if (abrir) api.vars.walkie = true;
  if (abrir || api.vars.walkie) api.sound.play('Clic de menú', { volume: 0.35 });
}

function faltan() {
  const f = [];
  if (!api.story.flag('baneraAbierta')) f.push('la bañera de la suite');
  if (!api.story.flag('maquinaEscrita')) f.push('la máquina de escribir del despacho');
  if (!api.story.flag('radioSintonizada')) f.push('la radio del salón');
  return f.length ? f.join(', ') : 'nada';
}

function onUpdate(self, dt) {
  if (api.cinematic.playing) return;
  t -= dt;
  if (t > 0) return;
  t = api.random(45, 80);
  const l = String(self.params.lineas).split('|');
  linea(l[i % l.length] || 'Danny: …');
  i++;
}

function onStory(self, ev, data) {
  if (ev === 'start' && !(data && data.loaded)) linea('Danny: ¿Mamá? ¿Me oyes? Quédate donde haya luz. El hotel te está escuchando.', true);
  if (ev === 'jackVisto') linea('Danny: ¡Te ha visto! Cierra puertas detrás de ti y escóndete.', true);
  if (ev === 'gemelas') linea('Danny: ¿Las niñas del pasillo? No las mires, mamá. No son de verdad.', true);
  if (ev === 'jackAlertado') linea('Danny: ¡Apaga la linterna! Le has dado en la cara.', true);
  if (ev === 'corduraBaja') linea('Danny: Respira, mamá. Vuelve al salón, junto al fuego.', true);
  if (ev === 'escondido') linea('Danny: Bien. Ahora calla. Si respiras fuerte, sabrá dónde estás.');
  if (ev === 'descubierto') linea('Danny: ¡Sal de ahí y corre!', true);
  if (ev === 'puertaRota') linea('Danny: Ha roto la puerta. Esa ya no te protege.');
  if (ev === 'linternaAgotada') linea('Danny: La linterna está muerta. Déjala descansar un rato.', true);
  if (ev === 'puertaCerrada' && data && data.name === 'Puerta de la suite') linea('Danny: La suite necesita la llave del espejo de la 237.');
  if (ev === 'puzle237') linea('Danny: La llave maestra. Abre la suite del final del pasillo, pero aún no la necesitas.');
  if (ev === 'puzleFrigo') linea('Danny: Hace mucho frío ahí dentro. Busca la válvula en el estante del fondo.', true);
  if (ev === 'valvula') linea('Danny: La válvula es para el grifo de la bañera de la suite.');
  if (ev === 'suiteAbierta') linea('Danny: Es su habitación. No hagas ruido.');
  if (ev === 'puzleBanera') linea('Danny: Esa página es tuya, mamá. Llévala a la máquina de escribir de papá.', true);
  if (ev === 'puzleMaquina') linea('Danny: ¡La cinta! Ponla en la radio del salón.', true);
  if (ev === 'puzleRadio') linea('Danny: Ya está. Cuando acabe la última noche, el ascensor bajará a por ti.', true);
  if (ev === 'faltaAlgo') linea('Danny: El ascensor no baja todavía. Falta: ' + faltan() + '.', true);
  if (ev === 'ascensorLlega') linea('Danny: ¡El ascensor está abierto! ¡Al final del pasillo, corre!', true);
  if (ev === 'nocheCompletada' || ev === 'cinematicStart') api.vars.walkie = false;
  if (ev === 'logro' && data && data.nombre) linea('Danny: Eso es, mamá. (' + data.nombre + ')');
}`,
  },
  {
    id: 'rs_recoger', name: 'Recoger objeto', description: 'Objeto de escena que se coge con E: da el objeto, marca la historia y desaparece (también al cargar partida).',
    code: String.raw`const params = {
  _a: titulo('Objeto'),
  item: 'Manivela', cantidad: entero(1, { min: 1, max: 9 }),
  mensaje: 'Lo has cogido.', evento: '', flag: '', pista: '',
};
let cogido = false;

function sync(self) {
  api.vars.cogidos ??= {};
  cogido = !!api.vars.cogidos[self.id];
  self.setVisible(!cogido);
}
function onStart(self) { self.vars.objeto = true; sync(self); }
function onStory(self, ev) { if (ev === 'start') sync(self); }

function onInteract(self, player) {
  if (cogido) return;
  cogido = true;
  api.vars.cogidos[self.id] = true;
  player.giveItem(self.params.item, self.params.cantidad);
  if (self.params.flag) api.story.setFlag(self.params.flag);
  if (self.params.evento) api.story.emit(self.params.evento, { name: self.name, item: self.params.item });
  if (self.params.pista) api.vars.pistas = self.params.pista;
  api.toast(self.params.mensaje, 3);
  api.sound.play('Recoger objeto');
  self.setVisible(false);
}

function onUpdate(self) { if (cogido && self.object.visible) self.setVisible(false); }`,
  },
  {
    id: 'rs_nota', name: 'Nota / pista', description: 'Papel, diario o registro. Muestra el texto, guarda la pista y avanza la historia.',
    code: String.raw`const params = {
  _a: titulo('Nota'),
  texto: textoLargo('Todo funciona y nada funciona.'),
  evento: '', flag: '', pista: '',
};

function onInteract(self) {
  api.vars.notas ??= {};
  const veces = (api.vars.notas[self.id] || 0) + 1;
  api.vars.notas[self.id] = veces;
  api.story.say('Wendy', self.params.texto, Math.min(9, 3 + String(self.params.texto).length * 0.04));
  api.sound.play('Clic de menú', { volume: 0.4 });
  if (self.params.pista) api.vars.pistas = self.params.pista;
  if (self.params.flag) api.story.setFlag(self.params.flag);
  if (self.params.evento) api.story.emit(self.params.evento, { name: self.name, vez: veces });
}`,
  },
  {
    id: 'rs_espejo237', name: 'Espejo de la 237', description: 'Puzle de la noche 2: la primera vez lanza la cinemática REDRUM; la segunda, la llave maestra aparece detrás del cristal.',
    code: String.raw`const params = { _a: titulo('Espejo 237') };
let paso = 0;

function sync() { paso = api.story.flag('llaveCogida') ? 2 : (api.story.flag('susto237') ? 1 : 0); }
function onStart() { sync(); }
function onStory(self, ev) { if (ev === 'start') sync(); }

function onInteract(self, player) {
  if (paso === 0) {
    paso = 1;
    api.story.setFlag('espejoLeido');
    api.story.setFlag('susto237');
    api.vars.pistas = 'Mira el espejo otra vez.';
    api.story.emit('susto237', { name: self.name });
    api.cinematic.play('cin_237');
    return;
  }
  if (paso === 1) {
    paso = 2;
    player.giveItem('Llave maestra');
    api.story.setFlag('llaveCogida');
    api.toast('Detrás del espejo: la llave maestra (237)', 3.5);
    api.sound.play('Recoger objeto');
    api.vars.pistas = 'La llave maestra abre la suite del final del pasillo.';
    api.story.emit('puzle237', { name: self.name });
    return;
  }
  api.story.say('Wendy', 'Solo veo mi cara. Y detrás, el hotel.', 3);
}`,
  },
  {
    id: 'rs_candado', name: 'Cámara frigorífica', description: 'Puzle de la noche 3: con la manivela rompes el candado, se abre la puerta de la cámara y empieza su cinemática.',
    code: String.raw`const params = { _a: titulo('Candado de la cámara'), puerta: 'Puerta de la cámara', mensaje: 'Un candado congelado. Haría falta palanca.' };

function sync(self) { if (api.story.flag('frigoAbierto')) self.setColor('#3c4046'); }
function onStart(self) { sync(self); }
function onStory(self, ev) { if (ev === 'start') sync(self); }

function onInteract(self, player) {
  if (api.story.flag('frigoAbierto')) { api.story.say('Wendy', 'El candado está roto. El frío sale en nubes.', 3); return; }
  if (!player.hasItem('Manivela')) {
    api.toast(self.params.mensaje, 3);
    api.story.say('Wendy', 'La receta decía que la manivela está en la despensa, en el estante del fondo.', 3.5);
    return;
  }
  player.removeItem('Manivela');
  api.story.setFlag('frigoAbierto');
  self.send(self.params.puerta, 'desbloquear');
  self.send(self.params.puerta, 'abrir');
  self.setColor('#3c4046');
  api.sound.play('Romper', { volume: 0.7 });
  api.noise.emit(self.position, 8, 'candado');
  api.vars.pistas = 'La válvula está en el estante del fondo de la cámara.';
  api.story.emit('puzleFrigo', { name: self.name });
  api.cinematic.play('cin_frigo');
}`,
  },
  {
    id: 'rs_banera', name: 'Bañera de la suite', description: 'Puzle de la noche 4: con la válvula se llena de agua roja y aparece la página de Wendy.',
    code: String.raw`const params = { _a: titulo('Bañera'), agua: 'Agua de la bañera' };

function sync(self) { const a = api.find(self.params.agua); if (a) a.setVisible(!!api.story.flag('baneraAbierta')); }
function onStart(self) { sync(self); }
function onStory(self, ev) { if (ev === 'start') sync(self); }

function onInteract(self, player) {
  if (api.story.flag('baneraAbierta')) { api.story.say('Wendy', 'El agua está roja. No quiero mirar más.', 3); return; }
  if (!player.hasItem('Válvula')) {
    api.toast('Al grifo le falta la válvula.', 3);
    api.story.say('Wendy', 'Tiene que haber una válvula en algún sitio frío… la cocina.', 3);
    return;
  }
  player.removeItem('Válvula');
  api.story.setFlag('baneraAbierta');
  const a = api.find(self.params.agua); if (a) a.setVisible(true);
  player.giveItem('Página arrugada');
  api.sound.play('Chapuzón', { volume: 0.7 });
  api.noise.emit(self.position, 7, 'agua');
  api.vars.pistas = 'La página arrugada: escríbela en la máquina del despacho de Jack.';
  api.story.emit('puzleBanera', { name: self.name });
  api.cinematic.play('cin_banera');
}`,
  },
  {
    id: 'rs_maquina', name: 'Máquina de escribir', description: 'Puzle de la noche 4: escribes la página de Wendy, el cajón del escritorio se abre y aparece la cinta.',
    code: String.raw`const params = { _a: titulo('Máquina de escribir') };

function onInteract(self, player) {
  if (api.story.flag('maquinaEscrita')) { api.story.say('Wendy', 'La hoja ya está escrita. Por fin dice otra cosa.', 3); return; }
  if (!player.hasItem('Página arrugada')) {
    api.story.say('Wendy', 'Cientos de hojas con la misma frase. Necesito algo que escribir… algo mío.', 3.5);
    return;
  }
  player.removeItem('Página arrugada');
  api.story.setFlag('maquinaEscrita');
  player.giveItem('Cinta de radio');
  api.sound.play('Golpe', { volume: 0.45 });
  api.noise.emit(self.position, 5, 'maquina');
  api.vars.pistas = 'La cinta de Danny: ponla en la radio del Gran Salón.';
  api.story.emit('puzleMaquina', { name: self.name });
  api.cinematic.play('cin_maquina');
}`,
  },
  {
    id: 'rs_radio', name: 'Radio del salón', description: 'Puzle final: con la cinta, Danny explica cómo bajar y la salida queda lista para la última noche.',
    code: String.raw`const params = { _a: titulo('Radio del salón') };

function onInteract(self, player) {
  if (api.story.flag('radioSintonizada')) { api.story.say('Radio', 'Ksssh… el ascensor… al final del pasillo… ksssh…', 3); return; }
  if (!player.hasItem('Cinta de radio')) {
    api.toast('La radio solo emite estática. Le falta una cinta.', 3);
    return;
  }
  player.removeItem('Cinta de radio');
  api.story.setFlag('radioSintonizada');
  if (api.story.flag('baneraAbierta') && api.story.flag('maquinaEscrita')) api.story.setFlag('finalListo');
  api.vars.pistas = 'El ascensor del extremo este bajará al terminar la quinta noche.';
  api.story.emit('puzleRadio', { name: self.name });
  api.cinematic.play('cin_radio');
}`,
  },
  {
    id: 'rs_ascensor', name: 'Ascensor del Overlook', description: 'Llega al terminar la quinta noche si la salida está lista: abre sus puertas, enciende la cabina y, al entrar, empieza el final.',
    code: String.raw`const params = {
  _a: titulo('Ascensor'),
  puertaA: 'Puerta del ascensor (izquierda)', puertaB: 'Puerta del ascensor (derecha)',
  luz: 'Luz de la cabina', cabina: 'Zona: Cabina',
};
let abierto = false, k = 0;

function mover(self) {
  const a = api.find(self.params.puertaA), b = api.find(self.params.puertaB);
  if (a) { a.position.z = a.startPosition.z - 0.62 * k; a.collidable = k < 0.6; }
  if (b) { b.position.z = b.startPosition.z + 0.62 * k; b.collidable = k < 0.6; }
}
function llegar(self) {
  if (abierto) return;
  abierto = true;
  self.send(self.params.luz, 'encender');
  api.sound.play('Alarma', { volume: 0.35 });
  api.story.mark(self.name, 'Salida');
}
function sync(self) {
  abierto = false; k = 0;
  if (api.story.flag('ascensorLlego')) { llegar(self); k = 1; }
  mover(self);
}
function onStart(self) { sync(self); }

function escapar() {
  if (api.story.flag('escapada') || api.story.flag('muerto')) return;
  api.story.setFlag('escapada');
  api.story.emit('escape', {});
  api.cinematic.play('cin_final');
}

function onStory(self, ev, data) {
  if (ev === 'start') sync(self);
  if (ev === 'ascensorLlega') llegar(self);
  if (ev === 'enter' && data && data.zone === self.params.cabina && api.story.flag('ascensorLlego')) escapar();
}
function onMessage(self, msg) {
  if (msg === 'llegar') llegar(self);
  if (msg === 'cerrar') abierto = false;   // el final cierra las puertas con Wendy dentro
}

function onInteract() {
  if (api.story.flag('ascensorLlego')) { escapar(); return; }
  if (api.story.flag('finalListo')) api.story.say('Wendy', 'Se oye la cabina bajando… llegará cuando acabe la noche.', 3.5);
  else api.story.say('Wendy', 'El botón no responde. Las puertas están heladas.', 3);
}

function onUpdate(self, dt) {
  const obj = abierto ? 1 : 0;
  if (Math.abs(obj - k) < 0.001) return;
  k += Math.sign(obj - k) * Math.min(Math.abs(obj - k), dt * 0.6);
  mover(self);
}`,
  },
  {
    id: 'rs_logros', name: 'Logros del Overlook', description: 'Los 12 logros del hotel: se desbloquean con eventos de la historia.',
    code: String.raw`const params = { _a: titulo('Logros'), total: entero(12) };
const LOGROS = [
  ['logro_llegada', 'Llegada al Overlook', 'start'],
  ['logro_espejo', 'La 237 no existe', 'susto237'],
  ['logro_llave', 'Llave del espejo', 'puzle237'],
  ['logro_frigo', 'La cámara fría', 'puzleFrigo'],
  ['logro_banera', 'El agua roja', 'puzleBanera'],
  ['logro_maquina', 'Otra frase', 'puzleMaquina'],
  ['logro_radio', 'Ksssh… mamá', 'puzleRadio'],
  ['logro_hacha', 'El hacha', 'jackHachazo'],
  ['logro_respira', 'Ni un suspiro', 'escondido'],
  ['logro_respiro', 'Sin aire', 'respiracion'],
  ['logro_cordura', 'Al borde', 'corduraBaja'],
  ['logro_noche5', 'Cinco noches', 'escape'],
];

function dar(id, nombre, total) {
  if (api.story.flag(id)) return;
  api.story.setFlag(id);
  api.vars.logros = (api.vars.logros || 0) + 1;
  api.toast('★ Logro: ' + nombre + ' (' + api.vars.logros + '/' + total + ')', 4);
  api.sound.play('Clic de menú', { volume: 0.6 });
  api.story.emit('logro', { id, nombre });
}

function onStory(self, ev, data) {
  if (ev === 'start' && data && data.loaded) return;
  if (ev === 'respiracion' && !(data && data.jadeo)) return;
  for (const l of LOGROS) if (l[2] === ev) dar(l[0], l[1], self.params.total);
}`,
  },
  {
    id: 'rs_gemelas', name: 'Gemelas', description: 'Las gemelas del pasillo: quietas y sin colisión. A partir de la noche indicada, si Wendy las ve de cerca, una lanza el susto (cinemática y golpe de cordura) y luego ambas desaparecen.',
    code: String.raw`const params = {
  _a: titulo('Gemelas'),
  jefa: false,
  noche: entero(2, { min: 1, max: 5, tip: 'Noche mínima en la que se activa el susto' }),
  rango: rango(8, 2, 20, 0.5, { tip: 'Distancia a la que se activa si hay línea de visión' }),
};
let oculta = false;

function onStart(self) {
  self.collidable = false;
  self.play('idle');
  oculta = api.story.flag('gemelasVistas');
}
function onStory(self, ev) { if (ev === 'start') oculta = api.story.flag('gemelasVistas'); }

function onUpdate(self) {
  if (api.cinematic.playing) return;              // que se las vea durante el susto
  if (oculta || api.story.flag('gemelasVistas')) { self.setVisible(false); return; }
  if (api.story.flag('muerto') || api.story.flag('escapada')) return;
  if (!self.params.jefa) return;
  if ((api.vars.noche || 1) < self.params.noche) return;
  if (self.distanceTo(api.player) < self.params.rango && api.lineOfSight(self, api.player)) {
    api.story.setFlag('gemelasVistas');
    api.story.emit('gemelas', {});
    api.cinematic.play('cin_gemelas');
  }
}`,
  },
  {
    id: 'rs_tension', name: 'Tensión', description: 'Tensión de persecución: cuando Jack está cerca o persiguiendo, tiñe la pantalla de rojo y late un pulso sordo. Sin mecánica nueva, solo atmósfera.',
    code: String.raw`const params = {
  _a: titulo('Tensión'),
  cerca: rango(14, 4, 30, 0.5, { tip: 'Distancia a la que empieza la viñeta roja' }),
  muyCerca: rango(6, 2, 15, 0.5, { tip: 'Distancia a la que late fuerte' }),
};
let t = 0, suaveOn = false, fuerteOn = false;

function poner(cerca, muy) {
  const s = cerca && !muy, f = muy;
  if (s !== suaveOn) { suaveOn = s; const h = api.ui.get('HUD Pulso', 'Pulso'); if (h) h.setVisible(s); }
  if (f !== fuerteOn) { fuerteOn = f; const h = api.ui.get('HUD Pulso', 'Pulso fuerte'); if (h) h.setVisible(f); }
}

function onUpdate(self, dt) {
  if (api.cinematic.playing || api.story.flag('muerto') || api.story.flag('escapada')) { poner(false, false); return; }
  const d = api.vars.jackDist ?? 99;
  const j = api.find('Jack');
  const persigue = !!(j && j.vars.estado === 'perseguir');
  const cerca = persigue || d < self.params.cerca;
  const muy = persigue || d < self.params.muyCerca;
  poner(cerca, muy);
  if (muy) {
    t -= dt;
    if (t <= 0) { t = persigue ? 0.68 : 1.1; api.sound.play('Golpe', { volume: 0.15 }); }
  }
}`,
  },
];
