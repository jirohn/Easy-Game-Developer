// Micro-códigos extra de El Resplandor: luces reales, linterna y HUD de misión.
// Se añaden en generar.mjs junto a los de scripts.mjs.
export const EXTRAS = [
  {
    id: 'rs_luz', name: 'Luz parpadeante', description: 'PointLight real con parpadeo. Reacciona a hachazos, sustos y bajadas de cordura.',
    code: String.raw`const params = {
  _a: titulo('Luz parpadeante'),
  intensidad: rango(40, 0, 200, 1, { tip: 'Intensidad de la PointLight' }),
  parpadeo: rango(0.12, 0, 0.9, 0.01, { tip: '0 = fija · 0.9 = casi apagada' }),
  velocidad: rango(1.2, 0.1, 8, 0.1, { tip: 'Velocidad del titubeo' }),
};
let light = null, t = 0, blackout = 0;

function onStart(self) {
  light = self.object.userData.light || null;
  if (light) light.intensity = self.params.intensidad;
}

function onUpdate(self, dt) {
  if (!light) return;
  t += dt;
  if (blackout > 0) { blackout -= dt; light.intensity = 0; return; }
  const r = Math.sin(t * self.params.velocidad * 7.3) * 0.5
          + Math.sin(t * self.params.velocidad * 13.7) * 0.3
          + (Math.random() - 0.5) * 0.4;
  const k = 1 - self.params.parpadeo * Math.max(0, r);
  light.intensity = Math.max(0, self.params.intensidad * k);
}

function onMessage(self, msg, data) {
  if (msg === 'apagar') blackout = Math.max(blackout, (data && data.segs) || 1.2);
  if (msg === 'parpadear') blackout = Math.max(blackout, 0.3);
}

function onStory(self, ev) {
  if (ev === 'jackHachazo') blackout = Math.max(blackout, 0.8);
  if (ev === 'susto237' || ev === 'corduraBaja' || ev === 'descubierto') blackout = Math.max(blackout, 0.5);
}`,
  },
  {
    id: 'rs_linterna', name: 'Linterna de Wendy', description: 'PointLight que sigue al jugador. Se enciende y apaga con F.',
    code: String.raw`const params = {
  _a: titulo('Linterna de Wendy'),
  intensidad: rango(60, 0, 180, 1, { tip: 'Intensidad al encenderla' }),
  distancia: rango(14, 4, 30, 0.5, { tip: 'Alcance del haz' }),
  tecla: 'KeyF',
};
let light = null, encendida = false, antes = false;

function aplicar(self) {
  api.vars.linterna = encendida;
  if (!light) return;
  light.intensity = encendida ? self.params.intensidad : 0;
  light.distance = self.params.distancia;
}

function onStart(self) {
  light = self.object.userData.light || null;
  encendida = false;
  aplicar(self);
}

function onUpdate(self, dt) {
  const p = api.player.position;
  self.position.set(p.x, p.y, p.z);
  const k = api.key(self.params.tecla);
  if (k && !antes) {
    encendida = !encendida;
    aplicar(self);
    api.sound.play('Clic de menú', { volume: 0.35 });
    api.toast(encendida ? 'Linterna encendida' : 'Linterna apagada', 1.5);
  }
  antes = k;
}`,
  },
  {
    id: 'rs_noche', name: 'Noche oscura', description: 'Fuerza el clima nocturno y la niebla tras el arranque del Director.',
    code: String.raw`const params = { _a: titulo('Noche oscura') };

function onStart(self) {
  api.world.setDayCycle(false);
  api.world.setTime(23.4);
  api.weather.set({
    snow: 0.75, clouds: 1, sun: 0.05, wind: 0.55, windDir: 95,
    gusts: 0.9, lightning: 0.18, haze: 0.7, puddles: 0.15,
  }, 1.5);
  api.vars.linterna = false;
}`,
  },
  {
    id: 'rs_mision', name: 'Misión actual', description: 'Muestra en el HUD el objetivo vigente de la noche y la última pista encontrada.',
    code: String.raw`const params = { _a: titulo('Misión actual'), prefijo: 'MISIÓN' };
let t = 0;

function onUpdate(self, dt) {
  t -= dt;
  if (t > 0) return;
  t = 0.15;
  const n = api.vars.noche || 1;
  const q = api.story.quest('q_noche' + n);
  let txt = self.params.prefijo + ' ' + n + '/5 · sobrevive hasta el amanecer';
  if (q && Array.isArray(q.objectives) && q.objectives.length) {
    const obj = q.objectives.find((o) => !o.done);
    if (obj) txt = self.params.prefijo + ' ' + n + '/5 · ' + obj.text;
  }
  api.ui.setText('HUD Mision', 'Mision', txt);
  api.ui.setText('HUD Mision', 'Pista', api.vars.pistas ? 'PISTA: ' + api.vars.pistas : 'PISTA: explora, lee papeles y pulsa E');
}`,
  },
];
