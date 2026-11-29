// Micro-códigos de La Comuna (se guardan dentro del proyecto y se editan en ⚡ Micro-códigos)
export const SCRIPTS = [
  {
    id: 'lc_puerta', name: 'Puerta (bisagra)', description: 'Puerta que gira sobre su bisagra al pulsar E. Puede estar cerrada con llave o atrancada. Hace un poco de ruido.',
    code: String.raw`const params = {
  _t: titulo('Puerta'),
  cerrada: false, llave: '', mensaje: 'Está cerrada con llave.',
  ancho: 1.25, angulo: rango(100, 30, 170), velocidad: 4, ruido: 3,
  vida: entero(0, { tip: '0 = no se puede romper' }), material: 'Madera', coste: 6,
};
let abierta = false, a = 0, base = 0, bisagra = null;

function onStart(self) {
  base = self.rotation.y;
  // la bisagra está en el borde izquierdo (eje X local)
  const r = api.vec(Math.cos(base), 0, -Math.sin(base));
  bisagra = self.startPosition.clone().addScaledVector(r, -self.params.ancho / 2);
  self.vars.cerrada = !!self.params.cerrada;
  if (self.params.vida > 0) { self.health = self.params.vida; self.maxHealth = self.params.vida; self.vars.reparable = true; }
}

function onInteract(self, player) {
  const p = self.params;
  if (self.vars.cerrada) {
    if (p.llave && player.hasItem(p.llave)) { self.vars.cerrada = false; api.toast('Abres con: ' + p.llave); }
    else { api.toast(p.mensaje); api.sound.play('Golpe', { volume: 0.4 }); return; }
  }
  abierta = !abierta;
  api.sound.play('Puerta', { volume: 0.6 });
  api.noise.emit(self.position, p.ruido, 'puerta');
}

function onMessage(self, msg) {
  if (msg === 'abrir') abierta = true;
  if (msg === 'cerrar') abierta = false;
  if (msg === 'desbloquear') self.vars.cerrada = false;
  if (msg === 'bloquear') { self.vars.cerrada = true; abierta = false; }
}

function onUpdate(self, dt) {
  const objetivo = abierta ? api.rad(self.params.angulo) : 0;
  if (Math.abs(objetivo - a) < 0.001) return;
  a += Math.sign(objetivo - a) * Math.min(Math.abs(objetivo - a), self.params.velocidad * dt);
  const ang = base + a, w = self.params.ancho / 2;
  self.rotation.y = ang;
  self.position.set(bisagra.x + Math.cos(ang) * w, self.startPosition.y, bisagra.z - Math.sin(ang) * w);
  self.collidable = a < 0.25;
}

function onDeath(self) {
  // queda el hueco: se reconstruye con E (Madera)
  const d = self.data;
  const def = { type: d.type, name: d.name, shape: d.shape, color: d.color, position: self.startPosition.toArray(), rotation: d.rotation, scale: d.scale, collidable: true,
    scripts: d.scripts.map((s) => ({ scriptId: s.scriptId, params: s.params })) };
  api.spawn({ type: 'primitive', name: 'Escombros: ' + d.name + ' (reconstruir)', shape: 'box', color: '#5b4a3a', position: [def.position[0], def.position[1] - 1.05, def.position[2]], rotation: d.rotation, scale: [1.4, 0.25, 0.8], collidable: false,
    scripts: [{ script: 'Reconstruir', params: { def: JSON.stringify(def), material: self.params.material, coste: self.params.coste } }] });
}`,
  },
  {
    id: 'lc_reparable', name: 'Reparable', description: 'Pieza o barricada que los pirados pueden romper. Se repara con el Martillo; si se rompe deja escombros para reconstruirla (E).',
    code: String.raw`const params = { vida: entero(0, { tip: '0 = la vida del material' }), material: 'Madera', coste: 8 };

function onStart(self) {
  if (self.params.vida > 0) { self.health = self.params.vida; self.maxHealth = self.params.vida; }
  self.vars.reparable = true;
}

function onDeath(self) {
  const d = self.data;
  const def = { type: d.type, name: d.name, shape: d.shape, color: d.color, piece: d.piece, material: d.material, breakable: d.breakable,
    position: self.startPosition.toArray(), rotation: d.rotation, scale: d.scale, collidable: true,
    scripts: d.scripts.map((s) => ({ scriptId: s.scriptId, params: s.params })) };
  const y = d.type === 'build' ? def.position[1] + 0.12 : def.position[1] - 1.4;
  api.spawn({ type: 'primitive', name: 'Escombros: ' + d.name + ' (reconstruir)', shape: 'box', color: '#5b4a3a', position: [def.position[0], y, def.position[2]], rotation: d.rotation, scale: [2.2, 0.25, 0.9], collidable: false,
    scripts: [{ script: 'Reconstruir', params: { def: JSON.stringify(def), material: self.params.material, coste: self.params.coste } }] });
  api.toast('¡Han roto: ' + d.name + '!', 2);
}`,
  },
  {
    id: 'lc_reconstruir', name: 'Reconstruir', description: 'Escombros de algo roto. Pulsa E con suficientes materiales y vuelve a levantarse.',
    code: String.raw`const params = { def: textoLargo(''), material: 'Madera', coste: 8 };

function onStart(self) { self.collidable = false; }

function onInteract(self, player) {
  const p = self.params;
  if (api.getCounter(p.material) < p.coste) { api.toast('Necesitas ' + p.coste + ' de ' + p.material + ' (tienes ' + api.getCounter(p.material) + ')'); return; }
  let def = null;
  try { def = JSON.parse(p.def); } catch (e) { api.toast('Escombros sin plano'); return; }
  api.addCounter(p.material, -p.coste);
  api.spawn(def);
  api.sound.play('Construir');
  api.noise.emit(self.position, 8, 'obras');
  api.toast('Reconstruido: ' + def.name);
  api.story.emit('repair', { name: def.name });
  self.destroy();
}`,
  },
  {
    id: 'lc_pirado', name: 'Pirado', description: 'Zombi ("Rarito"). Deambula, oye el ruido (api.noise), te persigue si te ve y rompe barricadas y muros para entrar. Modos: deambular, asalto (va hacia "objetivo") y quieto.',
    code: String.raw`const params = {
  _t: titulo('Pirado'),
  vida: 70, lento: 1.1, rapido: 3.3, vista: 11, oido: rango(1, 0.3, 2), danio: 12, cadencia: 1.3,
  modo: opciones('deambular', ['deambular', 'asalto', 'quieto']),
  objetivo: vec3(0, 0, 0), radio: 10,
  botin: 'Canicas', valor: 1, probBotin: rango(0.4, 0, 1),
};
let estado = 'deambular', destino = null, espera = 0, golpe = 0, gemido = 3, atasco = 0, aviso = 0, antes = null, rodeo = null, fantasma = 0;

function onStart(self) {
  self.health = self.params.vida; self.maxHealth = self.params.vida;
  self.vars.pirado = true;
  estado = self.params.modo === 'asalto' ? 'asalto' : 'deambular';
  gemido = api.random(2, 9);
  antes = self.position.clone();
}

function veJugador(self) {
  const pl = api.player, d = self.distanceTo(pl);
  if (Math.abs(pl.position.y - self.position.y) > 2.4) return false;
  if (d < 2.2) return true;
  const alcance = api.world.isNight ? self.params.vista * 0.6 : self.params.vista;
  if (d > alcance || pl.inVehicle) return false;
  const f = api.vec(Math.sin(self.rotation.y), 0, Math.cos(self.rotation.y));
  const to = api.vec(pl.position.x - self.position.x, 0, pl.position.z - self.position.z).normalize();
  return f.dot(to) > 0.35;
}

// anda hacia "obj"; si algo le corta el paso, lo golpea (barricadas, muros, puertas)
function ir(self, obj, vel, dt) {
  self.lookAt(obj);
  const p0 = self.position.clone();
  self.moveTowards(obj, vel, dt, true);
  const movido = p0.distanceTo(self.position);
  if (movido < vel * dt * 0.3) atasco += dt; else atasco = Math.max(0, atasco - dt);
  self.play(vel > 2 ? 'run' : 'walk');
  if (atasco > 0.6) {
    const o = api.near(self.position, 2.4).find((h) => h !== self && h.health > 0 && !h.vars.pirado && h.type !== 'npc');
    if (o) {
      if (golpe <= 0) {
        self.lookAt(o); self.playOnce('attack');
        // a los muros les cuesta más (los tablones y las puertas caen antes)
        o.damage(self.params.danio * (o.type === 'build' ? 0.6 : 1.5), self);
        api.noise.emit(self.position, 9, 'golpes');
        golpe = self.params.cadencia;
      }
    } else if (atasco > 1.2) {
      // rodea el obstáculo: un paso de lado (izquierda o derecha) y un poco hacia delante
      const to = api.vec(obj.x - self.position.x, 0, obj.z - self.position.z).normalize();
      const lado = api.random() < 0.5 ? 1 : -1;
      rodeo = { pos: api.vec(self.position.x - to.z * 3 * lado + to.x, self.position.y, self.position.z + to.x * 3 * lado + to.z), t: 2.5, antes: estado };
      estado = 'rodeo';
      atasco = 0;
    }
  }
}

function onUpdate(self, dt) {
  const p = self.params, pl = api.player;
  espera -= dt; golpe -= dt; gemido -= dt; aviso -= dt;
  if (gemido <= 0) { gemido = api.random(5, 12); if (self.distanceTo(pl) < 16) self.playSound('Daño', { volume: 0.25, distance: 16 }); }

  if (p.modo !== 'quieto' || self.distanceTo(pl) < 6) {
    if (veJugador(self) && estado !== 'perseguir') {
      estado = 'perseguir';
      if (aviso <= 0) { api.story.emit('detectado', { name: self.name }); aviso = 10; }
    }
    const r = api.noise.heard(self, p.oido);
    if (r && estado !== 'perseguir' && r.kind !== 'golpes') { estado = 'investigar'; destino = r.pos.clone(); }
  }

  if (fantasma > 0) { fantasma -= dt; if (fantasma <= 0) self.ghost = false; }
  if (p.modo === 'asalto' && !self.vars.llego && estado === 'deambular') estado = 'asalto';
  self.vars.estado = estado;
  if (estado === 'rodeo') {
    rodeo.t -= dt;
    const p0 = self.position.clone();
    self.lookAt(rodeo.pos);
    const ok = self.moveTowards(rodeo.pos, p.lento * 1.5, dt, true);
    self.play('walk');
    // encajado dentro de algo: se suelta atravesándolo un momento
    if (p0.distanceTo(self.position) < 0.001 && !self.ghost) { self.ghost = true; fantasma = 0.8; }
    if (ok || rodeo.t <= 0) { estado = rodeo.antes === 'rodeo' ? 'deambular' : rodeo.antes; rodeo = null; }
    return;
  }
  if (estado === 'perseguir') {
    const d = self.distanceTo(pl);
    if (d > p.vista * 1.8 || Math.abs(pl.position.y - self.position.y) > 3) { estado = 'investigar'; destino = pl.position.clone(); return; }
    if (d > 1.35) ir(self, pl.position, p.rapido, dt);
    else {
      self.lookAt(pl); self.play('idle');
      if (golpe <= 0) { self.playOnce('attack'); pl.damage(p.danio); golpe = p.cadencia; }
    }
    return;
  }
  if (estado === 'asalto') {
    if (self.distanceTo(p.objetivo) < 2.5) { estado = 'deambular'; self.vars.llego = true; self.vars.casa = self.position.clone(); return; }
    ir(self, p.objetivo, p.lento * 1.4, dt);
    return;
  }
  if (estado === 'investigar') {
    if (!destino || self.distanceTo(destino) < 1.5) { estado = p.modo === 'asalto' ? 'asalto' : 'deambular'; espera = api.random(2, 5); destino = null; return; }
    ir(self, destino, p.lento * 1.6, dt);
    return;
  }
  // deambular
  if (espera > 0) { self.play('idle'); return; }
  if (!destino || self.distanceTo(destino) < 1) {
    const s = self.vars.casa || self.startPosition, r = p.modo === 'quieto' ? 2 : self.vars.casa ? 4 : p.radio;
    destino = api.vec(s.x + api.random(-r, r), s.y, s.z + api.random(-r, r));
    espera = api.random(1.5, 5);
    return;
  }
  ir(self, destino, p.lento, dt);
}

function onDeath(self) {
  if (self.params.botin && api.random() < self.params.probBotin) { api.addCounter(self.params.botin, self.params.valor); }
}`,
  },
  {
    id: 'lc_director', name: 'Director de hordas', description: 'Ponlo en una Zona invisible. Con el mensaje "horda" (o la acción broadcast de un gatillo) manda oleadas de pirados desde las Zonas llamadas "Entrada de hordas" hacia el edificio.',
    code: String.raw`const params = { base: 5, crece: 2, cada: 1.4, prefijo: 'Entrada de hordas', objetivo: vec3(0, 0, 0), vida: 60, musica: 'b_m_batalla', musicaCalma: 'b_m_misterio' };
let oleada = 0, quedan = 0, t = 0, activa = false;
const tipos = ['Pirado', 'Pirada', 'Pirado grande'];

function empezar(self, n) {
  if (activa) return;
  oleada++;
  quedan = n || (self.params.base + (oleada - 1) * self.params.crece);
  activa = true; t = 0;
  api.vars.horda = true;
  api.toast('⚠ ¡HORDA ' + oleada + '! ' + quedan + ' pirados se acercan', 4);
  api.sound.play('Alarma');
  api.music.play(self.params.musica, { fade: 1 });
  api.story.emit('hordaInicio', { oleada: oleada, cantidad: quedan });
}

function onMessage(self, msg, data) { if (msg === 'horda') empezar(self, data && data.cantidad); }

function onUpdate(self, dt) {
  if (!activa) return;
  t -= dt;
  const entradas = api.findAll(self.params.prefijo);
  if (quedan > 0 && t <= 0 && entradas.length) {
    const e = entradas[api.randomInt(0, entradas.length - 1)];
    const x = e.position.x + api.random(-3, 3), z = e.position.z + api.random(-3, 3);
    const tipo = tipos[api.randomInt(0, tipos.length - 1)];
    api.spawn({ type: 'npc', name: 'Pirado (horda)', characterName: tipo, position: [x, api.groundAt(x, z), z],
      scripts: [{ script: 'Pirado', params: { modo: 'asalto', objetivo: self.params.objetivo.toArray(), vida: tipo === 'Pirado grande' ? self.params.vida * 1.8 : self.params.vida, lento: 1.3, oido: 1.4 } }] });
    quedan--;
    t = self.params.cada;
  }
  if (quedan <= 0 && api.findAll('Pirado (horda)').length === 0) {
    activa = false;
    api.vars.horda = false;
    api.music.play(self.params.musicaCalma, { fade: 2 });
    api.toast('La horda ha terminado. Repara los daños.', 3.5);
    api.story.emit('hordaFin', { oleada: oleada });
  }
}`,
  },
  {
    id: 'lc_vecino', name: 'Vecino', description: 'NPC vivo de la comuna: sigue su rutina por su casa (de noche duerme), saluda según cómo te lleve (relación), da misiones, comercia y discute con su rival.',
    code: String.raw`const params = {
  _a: titulo('Personalidad'),
  caracter: opciones('amable', ['amable', 'gruñón', 'nervioso', 'cotilla', 'frío', 'bromista']),
  saludos: textoLargo('¡Hola!'), amistoso: textoLargo('¡Me alegra verte!'), enfadado: textoLargo('Déjame en paz.'),
  rival: '', pullas: textoLargo(''), amigo: '',
  _b: titulo('Rutina'),
  ruta: textoLargo('', { tip: 'x,z;x,z;… (el primero es la cama)' }), velocidad: 1.2,
  _c: titulo('Misiones y comercio'),
  misiones: '', tienda: textoLargo('', { tip: 'Cosa:precio[:cantidad];…  (precio en Canicas)' }),
};
let ruta = [], i = 0, dir = 1, espera = 0, atasco = 0, charla = 0, discusion = api.random(15, 30), saludo = 0, tiendaCreada = false;

const lista = (s) => String(s || '').split('|').map((x) => x.trim()).filter(Boolean);
const azar = (a) => a[api.randomInt(0, a.length - 1)];

function onStart(self) {
  const y = self.startPosition.y;
  ruta = String(self.params.ruta || '').split(';').map((s) => s.split(',').map(Number)).filter((p) => p.length >= 2 && !isNaN(p[0])).map((p) => api.vec(p[0], y, p[1]));
  i = Math.min(1, ruta.length - 1);
  espera = api.random(0, 4);
  self.vars.vecino = true;
}

function frase(self) {
  const rel = api.story.relation(self.name);
  const p = self.params;
  if (rel <= -10 && lista(p.enfadado).length) return azar(lista(p.enfadado));
  if (rel >= 20 && lista(p.amistoso).length) return azar(lista(p.amistoso));
  return azar(lista(p.saludos)) || '...';
}

function misionDisponible(self) {
  return String(self.params.misiones || '').split(',').map((s) => s.trim()).filter(Boolean).map((id) => api.story.quest(id)).filter(Boolean).find((q) => q.canStart) || null;
}
function misionActiva(self) {
  return String(self.params.misiones || '').split(',').map((s) => s.trim()).filter(Boolean).map((id) => api.story.quest(id)).filter(Boolean).find((q) => q.state === 'active') || null;
}

async function onInteract(self, player) {
  // si un gatillo o una misión ya abrió un diálogo con este vecino, no se pisa
  await Promise.resolve();
  if (api.story.dialogOpen || api.cinematic.playing) return;
  self.vars.hablando = true;
  self.lookAt(player);
  try {
    const m = misionDisponible(self), act = misionActiva(self);
    const ops = [{ text: '¿Qué tal todo?', v: 'charla' }];
    if (m) ops.push({ text: '¿Necesitas ayuda? (misión)', v: 'mision' });
    if (act) ops.push({ text: 'Sobre lo que me pediste…', v: 'activa' });
    if (self.params.tienda) ops.push({ text: 'Comerciar', v: 'tienda' });
    ops.push({ text: 'Nada, hasta luego.', v: 'adios' });
    const r = await api.story.dialog({ speaker: self.name, text: frase(self), options: ops });
    const op = ops[r];
    if (!op || op.v === 'adios') return;
    if (op.v === 'charla') {
      const amigo = self.params.amigo && api.random() < 0.4 ? ' Por cierto, ¿has visto a ' + self.params.amigo + '? Es de lo poco bueno que queda.' : '';
      await api.story.dialog({ speaker: self.name, text: frase(self) + amigo });
      if (api.time - charla > 120) { charla = api.time; api.story.addRelation(self.name, 1); }
    }
    if (op.v === 'mision') {
      const r2 = await api.story.dialog({ speaker: self.name, text: m.description || m.name, options: [{ text: 'Cuenta conmigo.' }, { text: 'Ahora no puedo.' }] });
      if (r2 === 0) { api.story.startQuest(m.id); api.story.addRelation(self.name, 2); }
      else api.story.addRelation(self.name, -1);
    }
    if (op.v === 'activa') {
      const pend = act.objectives.filter((o) => !o.done).map((o) => '• ' + o.text + (o.amount > 1 ? ' (' + o.count + '/' + o.amount + ')' : '')).join('  ');
      await api.story.dialog({ speaker: self.name, text: 'Aún te falta: ' + (pend || 'nada… ¡casi lo tienes!') });
    }
    if (op.v === 'tienda') abrirTienda(self);
  } finally { self.vars.hablando = false; }
}

function abrirTienda(self) {
  const S = 'Trueque de ' + self.name;
  const filas = String(self.params.tienda).split(';').map((s) => s.trim()).filter(Boolean).map((s) => { const [n, pr, c] = s.split(':'); return { n: n.trim(), pr: +pr || 1, c: +c || 1 }; });
  if (!tiendaCreada) {
    const H = 26 + filas.length * 10, top = 50 - H / 2;
    api.ui.createScreen({ name: S, bg: '#000000', bgOpacity: 0.55 });
    api.ui.create(S, { type: 'panel', x: 50, y: 50, w: 54, h: H, bg: '#2b2216', radius: 2, opacity: 0.95 });
    api.ui.create(S, { type: 'text', name: 'Título', text: S, x: 50, y: top + 5, w: 50, h: 7, fontSize: 4.5, bold: true, color: '#ffd34d' });
    api.ui.create(S, { type: 'text', name: 'Saldo', text: '', x: 50, y: top + 12, w: 50, h: 5, fontSize: 3 });
    filas.forEach((f, k) => {
      api.ui.create(S, { type: 'button', text: f.n + (f.c > 1 ? ' x' + f.c : '') + '  ·  ' + f.pr + ' canicas', x: 50, y: top + 20 + k * 10, w: 46, h: 8, fontSize: 3,
        onClick: () => {
          if (api.getCounter('Canicas') < f.pr) { api.toast('No te llegan las canicas'); api.sound.play('Derrota', { volume: 0.4 }); return; }
          api.addCounter('Canicas', -f.pr);
          if (api.getItem(f.n)) api.player.giveItem(f.n, f.c); else api.addCounter(f.n, f.c);
          api.sound.play('Moneda');
          api.story.addRelation(self.name, 1);
          api.ui.setText(S, 'Saldo', 'Canicas: ' + api.getCounter('Canicas'));
        } });
    });
    api.ui.create(S, { type: 'button', text: 'Salir', x: 50, y: top + H - 6, w: 20, h: 7, fontSize: 3, bg: '#2f3440', color: '#ffffff', onClick: () => api.ui.hide(S) });
    tiendaCreada = true;
  }
  api.ui.show(S);
  api.ui.setText(S, 'Saldo', 'Canicas: ' + api.getCounter('Canicas'));
}

function onMessage(self, msg, data) {
  if (msg === 'replica' && lista(self.params.pullas).length) {
    self.lookAt(data && data.de ? data.de : api.player);
    api.story.say(self.name, azar(lista(self.params.pullas)), 3.5);
  }
}

function onUpdate(self, dt) {
  const pl = api.player, d = self.distanceTo(pl);
  saludo -= dt; discusion -= dt;
  if (self.vars.hablando || api.cinematic.playing) { self.play('idle'); return; }
  // saluda al pasar
  if (d < 3.2 && saludo <= 0 && !api.story.dialogOpen && Math.abs(pl.position.y - self.position.y) < 2) { saludo = 45; self.lookAt(pl); api.story.say(self.name, frase(self), 3); }
  // discusión con su rival (empieza el de nombre "menor" para que no se dupliquen)
  if (discusion <= 0) {
    discusion = api.random(25, 40);
    const rv = self.params.rival && api.find(self.params.rival);
    if (rv && self.name < rv.name && self.distanceTo(rv) < 7 && lista(self.params.pullas).length && d < 20) {
      self.lookAt(rv); rv.lookAt(self);
      api.story.say(self.name, azar(lista(self.params.pullas)), 3.5);
      api.story.addRelation(self.name, rv.name, -2);
      api.story.emit('discusion', { a: self.name, b: rv.name });
      setTimeoutJuego(3.6, () => rv.send(rv.name, 'replica', { de: self }));
    }
  }
  // rutina: de noche vuelve a la cama (primer punto) y se queda
  if (!ruta.length) { if (d < 3) self.lookAt(pl); self.play('idle'); return; }
  const noche = api.world.isNight;
  if (espera > 0) {
    espera -= dt;
    if (d < 2.6) self.lookAt(pl);
    self.play('idle');
    return;
  }
  if (noche && i === 0 && self.distanceTo(ruta[0]) < 0.4) { self.play('idle'); return; }
  const obj = ruta[i];
  const p0 = self.position.clone();
  self.lookAt(obj);
  const llego = self.moveTowards(obj, self.params.velocidad, dt, true);
  self.play('walk');
  if (p0.distanceTo(self.position) < self.params.velocidad * dt * 0.3) atasco += dt; else atasco = 0;
  if (llego || atasco > 2) {
    atasco = 0;
    if (noche) { i = Math.max(0, i - 1); espera = 0.3; return; }
    if (api.random() < 0.35) self.playOnce('use');
    espera = api.random(3, 10);
    if (i + dir >= ruta.length || i + dir < 0) dir = -dir;
    i += dir;
  }
}

// temporizador del juego (se para con la pausa)
let pend = [];
function setTimeoutJuego(s, fn) { pend.push({ t: api.time + s, fn }); }
const _u = onUpdate;
onUpdate = function (self, dt) { if (pend.length) { const ya = pend.filter((p) => api.time >= p.t); pend = pend.filter((p) => api.time < p.t); ya.forEach((p) => p.fn()); } _u(self, dt); };`,
  },
  {
    id: 'lc_alijo', name: 'Alijo / Rebuscar', description: 'Contenedor que se registra manteniéndose cerca unos segundos (E). Da contadores (Madera, Metal…) u objetos. Los llamados "Alijo…" se pueden marcar con los prismáticos.',
    code: String.raw`const params = { contenido: textoLargo('Madera:3', { tip: 'Cosa:cantidad;…  (objeto del equipo o contador)' }), tiempo: 2.5, ruido: 4, mensajeVacio: 'Aquí ya no queda nada.' };
let buscando = -1, vacio = false, ruidoT = 0;

function onInteract(self, player) {
  if (vacio) { api.toast(self.params.mensajeVacio, 1.8); return; }
  if (buscando >= 0) return;
  buscando = 0;
  api.toast('Rebuscando… no te alejes', 1.5);
}

function onUpdate(self, dt) {
  if (buscando < 0) return;
  const pl = api.player;
  if (self.distanceTo(pl) > 3) { buscando = -1; api.hud.ring(null); api.toast('Has dejado de rebuscar', 1.2); return; }
  buscando += dt; ruidoT -= dt;
  if (ruidoT <= 0) { api.noise.emit(self.position, self.params.ruido, 'rebuscar'); ruidoT = 0.6; }
  api.hud.ring(buscando / self.params.tiempo, { label: 'Rebuscando', color: '#ffd34d' });
  if (buscando < self.params.tiempo) return;
  buscando = -1; vacio = true;
  api.hud.ring(null);
  const got = [];
  for (const s of String(self.params.contenido).split(';')) {
    const [n, q] = s.split(':'); const name = (n || '').trim(), qty = +q || 1;
    if (!name) continue;
    if (api.getItem(name)) api.player.giveItem(name, qty); else api.addCounter(name, qty);
    got.push(name + ' x' + qty);
  }
  api.sound.play('Recoger objeto');
  api.toast('Encuentras: ' + (got.join(', ') || 'nada'), 3);
  api.story.unmark(self);
  api.story.emit('loot', { name: self.name });
  self.setColor('#3a332c');
}`,
  },
  {
    id: 'lc_prismaticos', name: 'Prismáticos', description: 'Objeto de equipo: apunta con la cámara y haz clic para marcar alijos (nombre "Alijo…") y avisa de los pirados cercanos.',
    code: String.raw`const params = { alcance: 170, angulo: 6, prefijo: 'Alijo' };

function onUse(player, item) {
  const P = player.params, f = player.forward;
  let best = null, bd = Math.cos(api.rad(P.angulo));
  for (const h of api.near(player.position, P.alcance, { name: P.prefijo + '*' })) {
    const to = api.vec(h.position.x - player.position.x, 0, h.position.z - player.position.z).normalize();
    const dot = to.dot(f);
    if (dot > bd) { bd = dot; best = h; }
  }
  if (!best) { api.toast('🔭 Nada interesante en esa dirección…', 1.5); return; }
  const dist = Math.round(player.distanceTo(best));
  const pirados = api.near(best.position, 18, { name: 'Pirad*' }).length;
  if (best.vars.marcado) { api.toast('🔭 ' + best.name + ' ya está marcado (' + dist + ' m)', 1.8); return; }
  best.vars.marcado = true;
  api.story.mark(best, best.name.replace('Alijo: ', '📦 '), { color: '#ffd34d' });
  api.story.emit('mark', { name: best.name });
  api.sound.play('Clic de menú');
  api.toast('🔭 Marcado: ' + best.name + ' · ' + dist + ' m' + (pirados ? ' · ⚠ ' + pirados + ' pirado(s) cerca' : ' · despejado'), 3.5);
}`,
  },
  {
    id: 'lc_rifle', name: 'Arma con munición', description: 'Objeto de equipo (a distancia): gasta del contador Balas. Mucho ruido: atrae a los pirados.',
    code: String.raw`const params = { municion: 'Balas', danio: 60, velocidad: 70, alcance: 80, sonido: 'Explosión' };

function onUse(player, item) {
  const P = player.params;
  if (api.getCounter(P.municion) <= 0) { api.toast('Sin ' + P.municion.toLowerCase() + '. Click.', 1.2); api.sound.play('Clic de menú'); return; }
  api.addCounter(P.municion, -1);
  api.shoot({ damage: P.danio, speed: P.velocidad, range: P.alcance, color: '#ffe9a0', size: 0.07 });
  api.sound.play(P.sonido, { volume: 0.45, pitch: 1.6 });
}`,
  },
  {
    id: 'lc_martillo', name: 'Martillo (reparar)', description: 'Objeto de equipo: clic cerca de una pieza, puerta o barricada dañada para repararla con Madera.',
    code: String.raw`const params = { material: 'Madera', coste: 2, cura: 60, alcance: 3 };

function onUse(player, item) {
  const P = player.params;
  const t = api.near(player.position, P.alcance).find((h) => h.maxHealth > 0 && h.health > 0 && h.health < h.maxHealth && !h.vars.pirado && h.type !== 'npc');
  if (!t) { api.toast('Nada dañado cerca. (Los escombros se reconstruyen con E)', 1.6); return; }
  if (api.getCounter(P.material) < P.coste) { api.toast('Necesitas ' + P.coste + ' de ' + P.material); return; }
  api.addCounter(P.material, -P.coste);
  t.heal(P.cura);
  api.sound.play('Golpe', { volume: 0.7 });
  api.noise.emit(player.position, 7, 'martillazos');
  api.toast('🔨 ' + t.name + ': ' + Math.round(t.health) + '/' + t.maxHealth, 1.4);
  if (t.health >= t.maxHealth) api.story.emit('repair', { name: t.name });
}`,
  },
  {
    id: 'lc_comida', name: 'Comida', description: 'Objeto de equipo (consumible): cura y quita hambre (contador Saciedad).',
    code: String.raw`const params = { cura: 10, saciar: 30 };

function onUse(player, item) {
  const P = player.params;
  player.heal(P.cura);
  api.setCounter('Saciedad', Math.min(100, api.getCounter('Saciedad') + P.saciar));
  player.removeItem(item.name, 1);
  api.sound.play('Potenciador', { volume: 0.5 });
  api.toast('Comes: ' + item.name + ' (+' + P.saciar + ' saciedad)', 2);
}`,
  },
  {
    id: 'lc_taller', name: 'Taller / Cocina', description: 'Mesa de fabricar o cocinar: menú con recetas. Formato: Resultado [xN]=Ingrediente:n,Ingrediente:n;…  (objetos o contadores).',
    code: String.raw`const params = { titulo: 'Banco de trabajo', recetas: textoLargo('Vendas=Tela:2'), color: color('#22303d') };
let creada = false, recetas = [];

function leer(s) {
  return String(s).split(';').map((x) => x.trim()).filter(Boolean).map((r) => {
    const [res, ing] = r.split('=');
    const m = /^(.*?)(?:\s+x(\d+))?$/.exec(res.trim());
    return { nombre: m[1].trim(), cant: +(m[2] || 1), ing: String(ing || '').split(',').map((t) => t.trim()).filter(Boolean).map((t) => { const [n, q] = t.split(':'); return { n: n.trim(), q: +(q || 1) }; }) };
  });
}
const tiene = (i) => (api.getItem(i.n) ? api.player.hasItem(i.n, i.q) : api.getCounter(i.n) >= i.q);
const quitar = (i) => { if (api.getItem(i.n)) api.player.removeItem(i.n, i.q); else api.addCounter(i.n, -i.q); };
const cuanto = (n) => { if (!api.getItem(n)) return api.getCounter(n); const s = api.player.inventory.find((x) => x.name === n); return s ? s.qty : 0; };

function actualizar(self) {
  const nombres = [...new Set(recetas.flatMap((r) => r.ing.map((i) => i.n)))];
  api.ui.setText(self.params.titulo, 'Saldo', 'Tienes: ' + nombres.map((n) => n + ' ' + cuanto(n)).join(' · '));
}

function crear(self) {
  const S = self.params.titulo;
  recetas = leer(self.params.recetas);
  const H = 28 + recetas.length * 10, top = 50 - H / 2;
  api.ui.createScreen({ name: S, bg: '#000000', bgOpacity: 0.55 });
  api.ui.create(S, { type: 'panel', x: 50, y: 50, w: 62, h: H, bg: self.params.color, radius: 2, opacity: 0.95 });
  api.ui.create(S, { type: 'text', name: 'Título', text: S, x: 50, y: top + 5, w: 56, h: 7, fontSize: 4.5, bold: true, color: '#ffd34d' });
  api.ui.create(S, { type: 'text', name: 'Saldo', text: '', x: 50, y: top + 12, w: 58, h: 6, fontSize: 2.6 });
  recetas.forEach((r, k) => {
    api.ui.create(S, { type: 'button', text: r.nombre + (r.cant > 1 ? ' x' + r.cant : '') + '  ←  ' + r.ing.map((i) => i.q + ' ' + i.n).join(' + '), x: 50, y: top + 21 + k * 10, w: 56, h: 8, fontSize: 2.8,
      onClick: () => {
        const falta = r.ing.filter((i) => !tiene(i));
        if (falta.length) { api.toast('Te falta: ' + falta.map((i) => i.q + ' ' + i.n).join(', ')); return; }
        r.ing.forEach(quitar);
        if (api.getItem(r.nombre)) api.player.giveItem(r.nombre, r.cant); else api.addCounter(r.nombre, r.cant);
        api.sound.play('Construir');
        api.noise.emit(api.player.position, 5, 'taller');
        api.toast('Has hecho: ' + r.nombre + (r.cant > 1 ? ' x' + r.cant : ''), 2);
        api.story.emit('craft', { item: r.nombre, qty: r.cant });
        actualizar(self);
      } });
  });
  api.ui.create(S, { type: 'button', text: 'Cerrar', x: 50, y: top + H - 6, w: 20, h: 7, fontSize: 3, bg: '#2f3440', color: '#ffffff', onClick: () => api.ui.hide(S) });
  creada = true;
}

function onInteract(self, player) {
  if (!creada) crear(self);
  api.ui.show(self.params.titulo);
  actualizar(self);
}`,
  },
  {
    id: 'lc_produce', name: 'Produce con el tiempo', description: 'Huerto, depósito de lluvia…: genera un contador cada X segundos (hasta un máximo). E para recoger.',
    code: String.raw`const params = { producto: 'Verduras', cada: 90, maximo: 4, verbo: 'Recoges' };
let t = 0, listo = 1;

function onUpdate(self, dt) {
  if (listo >= self.params.maximo) return;
  t += dt;
  if (t >= self.params.cada) { t = 0; listo++; }
}

function onInteract(self, player) {
  if (listo <= 0) { api.toast('Aún no hay nada. Vuelve más tarde.', 1.8); return; }
  api.addCounter(self.params.producto, listo);
  api.toast(self.params.verbo + ' ' + listo + ' de ' + self.params.producto, 2);
  listo = 0;
}`,
  },
  {
    id: 'lc_supervivencia', name: 'Supervivencia', description: 'Ponlo en una Zona invisible: hambre (Saciedad), contadores iniciales y mensajes "guardar"/"cargar" de los botones del menú.',
    code: String.raw`const params = { cada: 14, inicial: 100, canicas: 5, danio: 2 };
let t = 0, d = 0, aviso = false;

function onStart(self) {
  api.setCounter('Saciedad', self.params.inicial);
  api.setCounter('Canicas', self.params.canicas);
}

function onUpdate(self, dt) {
  if (api.cinematic.playing) return;
  t += dt;
  if (t >= self.params.cada) {
    t = 0;
    const s = Math.max(0, api.getCounter('Saciedad') - 1);
    api.setCounter('Saciedad', s);
    if (s <= 20 && !aviso) { aviso = true; api.toast('Tienes hambre. Come algo (latas, guisos…).', 3); }
    if (s > 30) aviso = false;
  }
  if (api.getCounter('Saciedad') <= 0) {
    d += dt;
    if (d >= 3) { d = 0; api.player.damage(self.params.danio); api.toast('Te mueres de hambre…', 1.2); }
  }
}

function onMessage(self, msg) {
  if (msg === 'guardar') { api.story.save(); api.toast('Partida guardada'); }
  if (msg === 'cargar') { if (!api.story.load()) api.toast('No hay ninguna partida guardada'); }
}`,
  },
  {
    id: 'lc_ascensor', name: 'Ascensor', description: 'Puertas del ascensor. Sin generador (marca "generador") no funciona; con corriente lleva a cualquier planta.',
    code: String.raw`const params = { planta: 0, x: 12, z: -4, alturaPlanta: 3, plantas: textoLargo('Bajo|1ª planta|2ª planta|Azotea') };

async function onInteract(self, player) {
  await Promise.resolve();
  if (api.story.dialogOpen) return;
  if (!api.story.flag('generador')) {
    await api.story.dialog({ speaker: '', lines: ['Las puertas del ascensor están cerradas. Por la rendija solo se ve el hueco, a oscuras.', 'Sin corriente esto no se mueve. Hará falta un generador…'] });
    return;
  }
  const nombres = String(self.params.plantas).split('|');
  const r = await api.story.dialog({ speaker: 'Ascensor', text: '¿A qué planta?', options: nombres.map((n) => ({ text: n })) });
  if (r < 0 || r === self.params.planta) return;
  api.sound.play('Puerta');
  player.teleport(self.params.x, r * self.params.alturaPlanta + 0.05, self.params.z);
  api.noise.emit(self.position, 10, 'ascensor');
}`,
  },
  {
    id: 'lc_radio', name: 'Radio / Lore', description: 'Objeto con frases al pulsar E (una por vez, |). Si se indica "marca", solo habla cuando esa marca está activa.',
    code: String.raw`const params = { quien: 'Radio', lineas: textoLargo('Ksssh…'), marca: '' };
let k = 0;

async function onInteract(self, player) {
  await Promise.resolve();
  if (api.story.dialogOpen) return;
  if (self.params.marca && !api.story.flag(self.params.marca)) { api.toast('Solo se oye estática…', 1.5); return; }
  const l = String(self.params.lineas).split('|');
  await api.story.dialog({ speaker: self.params.quien, text: l[k % l.length] });
  k++;
}`,
  },
];
