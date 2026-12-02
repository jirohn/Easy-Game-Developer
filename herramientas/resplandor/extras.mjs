// Micro-códigos de luz y ambiente de El Resplandor: luces reales (PointLight / SpotLight de three.js),
// linterna con batería y sombras, noche cerrada sin rayos y HUD de misión.
// Se añaden en generar.mjs junto a los de scripts.mjs.
export const EXTRAS = [
  {
    id: 'rs_luz', name: 'Luz parpadeante', description: 'Controla una luz real: titubeo, averías, apagones con los hachazos y los sustos. Atenúa también su bombilla y avisa a Jack y a la cordura de dónde hay luz.',
    code: String.raw`const params = {
  _a: titulo('Luz parpadeante'),
  intensidad: rango(10, 0, 80, 0.5, { tip: 'Intensidad (candelas) de la luz real' }),
  parpadeo: rango(0.1, 0, 0.95, 0.01, { tip: '0 = fija · 0.9 = casi apagada' }),
  velocidad: rango(1.2, 0.1, 8, 0.1, { tip: 'Velocidad del titubeo' }),
  averiada: false,
  apagada: false,
  alcance: rango(4, 0, 12, 0.5, { tip: 'Radio en el que se considera que hay luz (Jack te ve mejor, la cordura baja menos)' }),
};
let light = null, bulb = null, t = 0, blackout = 0, on = true, reg = 0, corte = 0;

function registrar(self) {
  api.vars.luces ??= {};
  const p = self.position;
  api.vars.luces[self.id] = [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, self.params.alcance, on && blackout <= 0 ? 1 : 0];
}
function sync(self) {
  api.vars.lucesOn ??= {};
  on = self.id in api.vars.lucesOn ? !!api.vars.lucesOn[self.id] : !self.params.apagada;
  registrar(self);
}
function onStart(self) {
  light = self.object.userData.light || null;
  bulb = self.object.userData.bulb || null;
  t = Math.random() * 10;
  sync(self);
}
function onStory(self, ev) {
  if (ev === 'start') sync(self);
  if (ev === 'jackHachazo') blackout = Math.max(blackout, 0.6);
  if (ev === 'susto237' || ev === 'descubierto' || ev === 'corduraBaja') blackout = Math.max(blackout, 0.5);
  if (ev === 'jackGolpe') blackout = Math.max(blackout, 0.35);
}
function onMessage(self, msg, data) {
  if (msg === 'apagar') blackout = Math.max(blackout, (data && data.segs) || 1.2);
  if (msg === 'parpadear') blackout = Math.max(blackout, api.random(0.08, 0.3));
  if (msg === 'encender') { on = true; api.vars.lucesOn ??= {}; api.vars.lucesOn[self.id] = true; registrar(self); }
  if (msg === 'fundir') { on = false; api.vars.lucesOn ??= {}; api.vars.lucesOn[self.id] = false; registrar(self); }
}
function onUpdate(self, dt) {
  if (!light) return;
  t += dt;
  reg -= dt;
  if (reg <= 0) { reg = 0.4; registrar(self); }
  if (blackout > 0) blackout -= dt;
  let k = 0;
  if (on && blackout <= 0) {
    // con la cordura baja las luces se ponen nerviosas
    const nervio = 1 + Math.max(0, (40 - (api.vars.cordura ?? 100)) / 40);
    const r = Math.sin(t * self.params.velocidad * 7.3) * 0.5 + Math.sin(t * self.params.velocidad * 13.7) * 0.3 + (Math.random() - 0.5) * 0.4;
    k = 1 - Math.min(0.95, self.params.parpadeo * nervio) * Math.max(0, r);
    if (self.params.averiada) {
      corte -= dt;
      if (corte <= 0 && Math.random() < dt * 0.6) corte = api.random(0.08, 0.7);
      if (corte > 0 && Math.random() < 0.75) k = 0.03;
    }
  }
  light.intensity = Math.max(0, self.params.intensidad * k);
  if (bulb) bulb.material.emissiveIntensity = (bulb.userData.baseGlow ?? 0.9) * k;
}`,
  },
  {
    id: 'rs_linterna', name: 'Linterna de Wendy', description: 'SpotLight real que sale de la cámara (con sombras si están activadas). F para encender. Gasta batería y, si le das a Jack en la cara, te delata.',
    code: String.raw`const params = {
  _a: titulo('Linterna de Wendy'),
  intensidad: rango(10, 0, 60, 0.5, { tip: 'Intensidad del haz (candelas)' }),
  consumo: rango(0.55, 0, 5, 0.05, { tip: '% de batería por segundo encendida' }),
  recarga: rango(0.35, 0, 5, 0.05, { tip: '% que recupera por segundo apagada' }),
  tecla: 'KeyF',
};
let light = null, on = false, antes = false;
const OFF = api.vec(0.18, -0.2, -0.2);   // a la derecha y algo por debajo de los ojos

function onStart(self) {
  light = self.object.userData.light || null;
  api.vars.bateria ??= 100;
  on = false;
  api.vars.linterna = false;
  if (light) light.intensity = 0;
}

function onStory(self, ev) { if (ev === 'start') { on = false; api.vars.linterna = false; } }

function onUpdate(self, dt) {
  // en las cinemáticas la cámara la manda la historia: linterna apagada
  if (api.cinematic.playing || api.story.flag('muerto')) { if (light) light.intensity = 0; api.vars.linterna = false; return; }
  const cam = api.camera;
  if (cam) {
    self.position.copy(cam.position).add(OFF.clone().applyQuaternion(cam.quaternion));
    self.object.quaternion.copy(cam.quaternion);
  }
  const k = api.key(self.params.tecla);
  if (k && !antes) {
    if (!on && api.vars.bateria < 3) api.toast('La linterna no tiene batería. Espera un poco.', 2);
    else { on = !on; api.sound.play('Clic de menú', { volume: 0.35 }); api.story.emit('linterna', { on }); }
  }
  antes = k;
  if (on) {
    api.vars.bateria = Math.max(0, api.vars.bateria - self.params.consumo * dt);
    if (api.vars.bateria <= 0) { on = false; api.story.emit('linternaAgotada', {}); api.toast('Se ha agotado la linterna. Apágala un rato para que se recupere.', 3); }
  } else api.vars.bateria = Math.min(100, api.vars.bateria + self.params.recarga * dt);
  api.vars.linterna = on;
  let f = 1;
  if (on && api.vars.bateria < 15) f = Math.random() < 0.12 ? 0.15 : 0.7 + 0.3 * Math.random();
  if (light) light.intensity = on ? self.params.intensidad * f : 0;
}`,
  },
  {
    id: 'rs_noche', name: 'Noche oscura', description: 'Noche cerrada. Sin partículas de nieve, lluvia ni rayos (dentro del hotel se verían como estelas y destellos blancos): la tormenta solo se oye.',
    code: String.raw`const params = { _a: titulo('Noche oscura') };

function onStart() {
  api.world.setDayCycle(false);
  api.world.setTime(23.4);
  api.weather.set({ rain: 0, snow: 0, clouds: 1, sun: 0.04, wind: 0.5, windDir: 95, gusts: 0.85, lightning: 0, haze: 0.55, puddles: 0 }, 0);
}
function onStory(self, ev) { if (ev === 'chapterStart' || ev === 'start') api.weather.set({ rain: 0, snow: 0, lightning: 0 }, 0); }`,
  },
  {
    id: 'rs_mision', name: 'Misión actual', description: 'Muestra el objetivo vigente abajo a la izquierda y pone un rombo en pantalla sobre el sitio al que hay que ir (se pega al borde si está detrás).',
    code: String.raw`const params = { _a: titulo('Misión actual'), prefijo: 'MISIÓN' };
// objetivo → [objeto de la escena que se marca, texto corto del rombo]
const MARCAS = {
  'q_noche1/registro': ['Registro del hotel', 'Registro'],
  'q_noche1/terminar': ['Zona: Gran Salon', 'Refugio: luz y fuego'],
  'q_noche2/entrar': ['Diario de la 237', 'Habitación 237'],
  'q_noche2/espejo': ['Espejo de la 237', 'Espejo'],
  'q_noche2/llave': ['Espejo de la 237', 'Espejo'],
  'q_noche2/terminar': ['Zona: Gran Salon', 'Refugio: luz y fuego'],
  'q_noche3/manivela': ['Manivela', 'Manivela'],
  'q_noche3/frigo': ['Candado de la cámara', 'Candado'],
  'q_noche3/valvula': ['Válvula', 'Válvula'],
  'q_noche3/terminar': ['Zona: Gran Salon', 'Refugio: luz y fuego'],
  'q_noche4/suite': ['Puerta de la suite', 'Suite'],
  'q_noche4/banera': ['Bañera', 'Bañera'],
  'q_noche4/maquina': ['Máquina de escribir', 'Máquina de escribir'],
  'q_noche4/terminar': ['Zona: Gran Salon', 'Refugio: luz y fuego'],
  'q_noche5/radio': ['Radio del salón', 'Radio'],
  'q_noche5/resiste': ['Zona: Gran Salon', 'Refugio: luz y fuego'],
  'q_noche5/escape': ['Ascensor', '¡ASCENSOR!'],
};
let t = 0, antes = '', antesP = '', marcado = null;

function marcar(destino) {
  if (marcado && (!destino || marcado[0] !== destino[0])) { api.story.unmark(marcado[0]); marcado = null; }
  if (destino && !marcado) { api.story.mark(destino[0], destino[1], { color: '#ffd34d' }); marcado = destino; }
}

function onStory(self, ev) { if (ev === 'start' || ev === 'chapterStart') { marcar(null); antes = ''; } }

function onUpdate(self, dt) {
  t -= dt;
  if (t > 0) return;
  t = 0.2;
  if (api.story.flag('muerto') || api.story.flag('escapada')) { marcar(null); return; }
  const n = api.vars.noche || 1;
  const qid = 'q_noche' + n;
  const q = api.story.quest(qid);
  let txt = self.params.prefijo + ' · sobrevive hasta el amanecer', destino = null;
  if (q && Array.isArray(q.objectives) && q.objectives.length) {
    const obj = q.objectives.find((o) => !o.done);
    txt = obj ? self.params.prefijo + ' · ' + obj.text : self.params.prefijo + ' · noche superada';
    if (obj) destino = MARCAS[qid + '/' + obj.id] || null;
  }
  // el refugio solo se marca si hace falta recuperar cordura
  if (destino && destino[0] === 'Zona: Gran Salon' && (api.vars.cordura ?? 100) > 60) destino = null;
  marcar(destino);
  const pista = api.vars.pistas ? 'PISTA: ' + api.vars.pistas : 'Sigue el rombo amarillo ◆ de la pantalla';
  if (txt !== antes) { antes = txt; api.ui.setText('HUD Mision', 'Mision', txt); }
  if (pista !== antesP) { antesP = pista; api.ui.setText('HUD Mision', 'Pista', pista); }
}`,
  },
  {
    id: 'rs_tutorial', name: 'Consejos', description: 'Enseña a jugar sin explicaciones previas: cada consejo aparece una sola vez, justo cuando hace falta (oscuridad, Jack cerca, un armario al lado, poca batería…).',
    code: String.raw`const params = { _a: titulo('Consejos') };
let t = 0, actual = null, quedan = 0, cola = [], nocheT = 0, oscuro = 0;
const eventos = {};

// tecla o botón táctil, según el dispositivo
const K = (k) => {
  const tactil = { F: '🔦', R: '📻', I: '🎒', E: 'E', Ctrl: '🤫' };
  return api.touch.enabled ? '[ ' + (tactil[k] || k) + ' ]' : '[ ' + (k === 'Ctrl' ? 'Ctrl / C' : k) + ' ]';
};
const visto = (id) => (api.vars.consejos ??= {})[id];
const iluminada = () => {
  if (api.vars.linterna) return true;
  const L = api.vars.luces || {}, p = api.player.position;
  for (const id in L) { const l = L[id]; if (l[3] && Math.hypot(p.x - l[0], p.z - l[1]) < l[2]) return true; }
  return false;
};
const armarioCerca = () => {
  const p = api.player.position;
  return api.near(p, 2.2, { name: 'Armario*' }).length > 0;
};

// [id, ¿cuándo?, texto, segundos, ¿se cumple? (lo quita antes)]
const CONSEJOS = [
  ['linterna', () => nocheT > 1.5 && !api.vars.linterna && !iluminada(), () => 'Está muy oscuro. Pulsa ' + K('F') + ' para encender la linterna.', 12, () => api.vars.linterna],
  ['rombo', () => visto('linterna') || nocheT > 14, () => 'Sigue el rombo amarillo ◆: marca adónde ir. Tu misión está abajo a la izquierda.', 7],
  ['walkie', () => visto('rombo') && nocheT > 22 && !api.vars.walkie, () => 'Pulsa ' + K('R') + ' para oír a Danny por la walkie. Te dirá qué hacer.', 10, () => api.vars.walkie],
  ['reloj', () => visto('walkie') && nocheT > 30, () => 'Aguanta hasta que el reloj de arriba llegue a 0:00. Entonces amanece y pasas a la siguiente noche.', 8],
  ['oscuridad', () => oscuro > 5, () => 'A oscuras pierdes CORDURA (la barra de arriba). Busca luz o enciende la linterna ' + K('F') + '.', 7],
  ['cordura', () => (api.vars.cordura ?? 100) < 65, () => 'Si la CORDURA llega a cero, pierdes. Junto al fuego del Gran Salón se recupera.', 8],
  ['jack', () => (api.vars.jackDist ?? 99) < 13, () => '¡Jack está cerca! Que no te vea: aléjate, escóndete o métete en otra habitación.', 7],
  ['armario', () => armarioCerca() && !api.vars.escondido, () => 'Esto es un armario. Pulsa ' + K('E') + ' para esconderte dentro.', 6, () => api.vars.escondido],
  ['respirar', () => api.vars.escondido, () => 'Escondida. Si Jack se acerca, mantén ' + K('Ctrl') + ' para no respirar. El aire se acaba: suelta antes de jadear. ' + K('E') + ' para salir.', 9],
  ['puertas', () => eventos.jackVisto, () => '¡Te ha visto! Corre, cruza una puerta y ciérrala con ' + K('E') + ' detrás de ti.', 7],
  ['golpe', () => eventos.jackGolpe, () => 'Cada golpe de Jack te quita mucha cordura. ¡Huye ahora que se recompone!', 6],
  ['haz', () => eventos.jackAlertado, () => 'Le has dado con la linterna en la cara. Apágala ' + K('F') + ' cuando Jack esté cerca.', 7],
  ['bateria', () => api.vars.linterna && (api.vars.bateria ?? 100) < 35, () => 'La linterna se gasta. Apágala ' + K('F') + ' donde haya luz y se irá recargando.', 7],
  ['objetos', () => api.player.inventory.some((x) => x.qty > 0), () => 'Has cogido algo. Pulsa ' + K('I') + ' para ver tus objetos y la última pista.', 7],
  ['cerrada', () => eventos.puertaCerrada, () => 'Hay puertas cerradas: algunas se abren con una llave o en otra noche. Sigue el rombo ◆.', 6],
  ['correr', () => (api.noise.player || 0) >= 12 && (api.vars.jackDist ?? 99) < 25, () => 'Correr hace ruido y Jack lo oye. Camina cuando no te persiga.', 6],
];

function mostrar(c) {
  actual = c;
  quedan = c[3];
  api.vars.consejos[c[0]] = true;
  api.ui.setText('HUD Consejo', 'Texto', c[2]());
  const h = api.ui.get('HUD Consejo', 'Cristal'); if (h) h.setVisible(true);
  api.sound.play('Clic de menú', { volume: 0.3 });
}
function ocultar() {
  actual = null;
  api.ui.setText('HUD Consejo', 'Texto', '');
  const h = api.ui.get('HUD Consejo', 'Cristal'); if (h) h.setVisible(false);
}

function onStart() { api.vars.consejos ??= {}; ocultar(); }
function onStory(self, ev) {
  if (['jackVisto', 'jackGolpe', 'jackAlertado', 'puertaCerrada'].includes(ev)) eventos[ev] = true;
  if (ev === 'chapterStart' || ev === 'start') nocheT = 0;
}

function onUpdate(self, dt) {
  if (api.cinematic.playing || api.story.flag('muerto') || api.story.flag('escapada')) { if (actual) ocultar(); return; }
  nocheT += dt;
  oscuro = iluminada() ? 0 : oscuro + dt;
  if (actual) {
    quedan -= dt;
    if (quedan <= 0 || (actual[4] && actual[4]())) ocultar();
    return;
  }
  t -= dt;
  if (t > 0) return;
  t = 0.3;
  for (const c of CONSEJOS) {
    if (visto(c[0])) continue;
    if (c[4] && c[4]()) { api.vars.consejos[c[0]] = true; continue; }   // ya lo sabe hacer
    if (c[1]()) { mostrar(c); return; }
  }
}`,
  },
];
