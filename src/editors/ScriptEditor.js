// Editor de micro-códigos: plantillas, edición de código, comprobación y referencia de la API
import { PRESET_SCRIPTS } from '../engine/presets.js';
import { checkScript } from '../engine/ScriptSystem.js';
import { uid } from '../engine/utils.js';
import { aiGenerateScript } from '../engine/AIGenerators.js';
import { openAIDialog } from '../ui/AIDialog.js';
import { el, section, row, button, text, textarea, listItem, clear, hint, help, emptyState } from '../ui/ui.js';

const NEW_SCRIPT = `// Nuevo micro-código
// Los parámetros aparecen en el inspector de cada objeto que lo use
const params = { velocidad: 1 };

// Variables declaradas aquí son propias de cada objeto
let contador = 0;

function onStart(self) {
  // Se ejecuta una vez al empezar el juego
}

function onUpdate(self, dt) {
  // Se ejecuta en cada fotograma (dt = segundos desde el anterior)
}

function onInteract(self, player) {
  // El jugador pulsa E cerca del objeto
  api.toast('Hola desde ' + self.name);
}
`;

const API_DOC = `
<h4>Eventos (funciones que puedes definir)</h4>
<code>onStart(self)</code> al empezar · <code>onUpdate(self, dt)</code> cada fotograma<br>
<code>onInteract(self, player)</code> tecla E cerca<br>
<code>onEnter(self, other)</code> / <code>onExit(self, other)</code> al entrar/salir del objeto<br>
<code>onTouch(self, other, dt)</code> mientras lo toca<br>
<code>onDamage(self, cantidad)</code> · <code>onDeath(self)</code><br>
<code>onMessage(self, msg, datos)</code> · <code>onWeather(self, tipo, valor, estado)</code> · <code>onLightning(self, datos)</code><br>
<b>Objetos de equipo:</b> <code>onUse(player, item)</code> al hacer clic · <code>onEquip(player, item)</code> / <code>onUnequip(player, item)</code> · <code>onUpdate(player, item, dt)</code> cada fotograma mientras está equipado<br>
<b>Vehículos:</b> <code>onVehicleEnter(self, player)</code> / <code>onVehicleExit(self, player)</code> · <code>self.vars.sinMotor = true</code> lo deja sin motor
<h4>self (el objeto)</h4>
<code>self.name</code> <code>self.position</code> <code>self.rotation</code> <code>self.scale</code> <code>self.object</code> (three.js)<br>
<code>self.startPosition</code> <code>self.params</code> <code>self.vars</code> <code>self.health</code> <code>self.maxHealth</code> <code>self.collidable</code><br>
<code>self.moveTowards(destino, vel, dt, enSuelo)</code> → true al llegar<br>
<code>self.lookAt(objetivo)</code> <code>self.distanceTo(objetivo)</code><br>
<code>self.play('walk')</code> <code>self.playOnce('attack')</code> (personajes; con modelos 3D también las animaciones extra por su nombre: <code>self.play('bailar')</code>)<br>
<code>self.damage(n)</code> <code>self.heal(n)</code> <code>self.destroy()</code><br>
<code>self.setColor('#ff0000')</code> <code>self.setVisible(false)</code> <code>self.shoot({damage, speed, color})</code><br>
<code>self.send('Nombre', 'mensaje', datos)</code>
<h4>player (el jugador)</h4>
<code>player.position</code> <code>player.health</code> <code>player.isPlayer</code><br>
<code>player.damage(n)</code> <code>player.heal(n)</code> <code>player.jump(fuerza)</code> <code>player.teleport(x,y,z)</code><br>
<code>player.giveItem('Nombre', 1)</code> <code>player.hasItem('Nombre')</code> <code>player.removeItem('Nombre')</code><br>
<code>player.velocity</code> (.y sube/baja) <code>player.onGround</code> <code>player.push(x, y, z)</code> <code>player.setVelocity(x, y, z)</code><br>
<code>player.gravityScale = 0.3</code> <code>player.canJump = false</code> <code>player.speed = 8</code> <code>player.forward</code> (dirección de la cámara)<br>
<code>player.inVehicle</code> <code>player.vehicle</code> ({name, kind, speed, altitude}) <code>player.enterVehicle('Coche')</code> <code>player.exitVehicle()</code>
<h4>api (global)</h4>
<code>api.player</code> <code>api.time</code> <code>api.vars</code> (variables globales del juego)<br>
<code>api.toast('texto', segundos)</code> <code>api.log(...)</code> (consola del editor)<br>
<code>api.addCounter('Monedas', 1)</code> <code>api.getCounter(n)</code> <code>api.setCounter(n, v)</code><br>
<code>api.win('mensaje')</code> <code>api.lose('mensaje')</code><br>
<code>api.find('Nombre')</code> <code>api.findAll('Nombre')</code> <code>api.broadcast(msg, datos)</code><br>
<code>api.spawn({ type, shape, prop, characterName, itemName, position, scripts })</code><br>
<code>api.shoot({damage, speed, color, size})</code> <code>api.groundAt(x, z)</code> <code>api.key('KeyF')</code><br>
<code>api.vec(x,y,z)</code> <code>api.random(a,b)</code> <code>api.randomInt(a,b)</code> <code>api.rad(g)</code> <code>api.deg(r)</code>
<h4>Música y sonidos</h4>
<code>api.music.play('Batalla', { fade: 2 })</code> <code>api.music.stop(1)</code> <code>api.music.pause()</code> <code>api.music.resume()</code><br>
<code>api.music.volume(0.5)</code> <code>api.music.current</code> · <code>api.sound.play('Moneda', { volume: 1, pitch: 1.2 })</code><br>
<code>self.playSound('Golpe')</code> (los nombres son los de la pestaña Audio)
<h4>Interfaz y HUD</h4>
<code>api.ui.show('Tienda', { mensaje: 'Hola' })</code> <code>api.ui.hide('Tienda')</code> <code>api.ui.toggle(n)</code> <code>api.ui.isOpen(n)</code><br>
<code>api.ui.setText('HUD', 'Puntos', 'Puntos: 10')</code> <code>api.ui.onClick('Tienda', 'Comprar', () => { … })</code><br>
<code>api.ui.get('HUD', 'Vida').setVisible(false)</code> (.setText .setColor .setBackground .setPosition .setValue)<br>
<code>api.ui.createScreen({ name: 'Tienda', bg: '#000000' })</code> <code>api.ui.create('Tienda', { type: 'button', text: 'Comprar', x: 50, y: 60, onClick: () => {} })</code><br>
<code>api.water.ripple(x, z, radio, fuerza)</code> ondas en el agua · <code>api.water.surfaceAt(x, z)</code> · <code>api.water.isIn(self)</code> · <code>api.water.setTide(metros, segundos)</code> marea (sube/baja toda el agua) · <code>api.water.tide</code> · <code>api.water.splash(x, z, tamaño, masa, velocidad)</code> chapuzón · <code>api.water.foam(x, z, radio, cantidad)</code> espuma<br>
<b>Física</b> (objetos dinámicos): <code>self.applyImpulse(0, 300, 0)</code>, <code>self.setVelocity(x, y, z)</code>, <code>self.velocity</code>, <code>self.setDynamic(true, { mass: 20 })</code>.<br>
<b>Variables públicas</b> (salen en el inspector de la Escena al seleccionar el objeto, como en Unity): <code>const params = { _t1: titulo('Movimiento'), velocidad: rango(5, 0, 20), vidas: entero(3), activo: true, nombre: 'Guardia', color: color('#ff8800'), destino: vec3(0, 2, 0), modo: opciones('patrulla', ['patrulla', 'perseguir']), objetivo: objeto(), premio: equipo(), golpe: sonido(), enemigo: personaje(), mensaje: textoLargo('Hola') }</code> — En el código: <code>self.params.objetivo</code> (el objeto de la escena), <code>self.params.destino.x</code>… También en inglés: range, int, choice, entity, item, sound, character, model, image, script, textArea, header. Opción final <code>{ tip: 'ayuda' }</code> para un texto de ayuda.<br>
<code>api.world.setTime(hora)</code> hora del día (14.5 = 14:30) · <code>api.world.time</code> · <code>api.world.setDayCycle(true, minutosPorDía)</code> ciclo día/noche · <code>api.world.isNight</code> · Vehículos: <code>onHorn(self, player)</code> claxon (F) · <code>onRunOver(self, víctima, daño)</code> atropello<br>
<b>Clima (varias capas a la vez)</b> <code>api.weather.set({ rain: 1, clouds: 1, wind: 1, lightning: 0.8, haze: 0.6 }, 3)</code><br>
<code>api.weather.lluvia(v, segs)</code> <code>api.weather.nublado(v, segs)</code> <code>api.weather.soleado(v, segs)</code> <code>api.weather.viento(fuerza, segs, dirección, rachas)</code> <code>api.weather.rayos(v, segs)</code> <code>api.weather.niebla(v, segs)</code><br>
<code>api.weather.tormenta(segs)</code> <code>api.weather.huracan(segs)</code> <code>api.weather.preset('nublado', segs)</code> <code>api.weather.despejar(segs)</code> <code>api.weather.rayo()</code> <code>api.weather.get()</code> <code>api.weather.level('rain')</code><br>
Cualquier gatillo de Historia (tiempo, zona, diálogo, flag…) puede cambiar el clima con la acción «Cambiar el clima». Eventos <code>weather</code> y <code>lightning</code> para <code>api.story.on('weather', fn)</code>.<br>
<code>api.ui.set('mensaje', 'texto')</code> (rellena {mensaje} en los textos) · <code>api.hud.hide('crosshair')</code> <code>api.hud.show('health')</code> · <code>api.hud.ring(0.7, { label: 'Gasolina', color: '#4fd1ff' })</code> círculo en la mira (<code>null</code> lo oculta) · <code>api.pause()</code><br>
Botones con la acción «Enviar mensaje» llegan a <code>onMessage(self, msg)</code>
<h4>🎬 Historia (pestaña Historia)</h4>
<code>api.story.emit('evento', datos)</code> dispara gatillos · <code>api.story.cinematic('id')</code> · <code>await api.story.dialog({ speaker, text, options: [{ text }] })</code> → índice elegido · <code>api.story.startQuest(id)</code> <code>api.story.completeQuest(id)</code> <code>api.story.progress(misión, objetivo, n)</code> <code>api.story.isActive(id)</code> <code>api.story.isDone(id)</code><br>
<code>api.story.flag('x')</code> <code>api.story.setFlag('x', true)</code> · <code>api.story.relation('Lola')</code> <code>api.story.addRelation('Lola', 5)</code> · <code>api.story.nextChapter()</code> · <code>api.story.mark(obj, 'texto')</code> · <code>api.story.save()</code> / <code>load()</code><br>
<code>api.noise.emit(pos, radio)</code> <code>api.noise.heard(self)</code> → { pos, kind, dist } · <code>api.near(pos, radio, { type: 'build', name: 'Pirado*' })</code> <code>api.nearest(…)</code><br>
Eventos nuevos: <code>onStory(self, evento, datos)</code> recibe todos los eventos de la historia · <code>onTrigger(self, datos)</code> lo llama la acción runScript de un gatillo
`;

export class ScriptEditor {
  constructor(app) {
    this.app = app;
    this.selectedId = null;
    this.scene = null;
  }

  get project() { return this.app.project; }
  get script() { return this.project.scripts.find((s) => s.id === this.selectedId); }

  activate() {
    this.active = true;
    if (!this.script) this.selectedId = this.project.scripts[0]?.id || null;
    this.app.center.classList.remove('hidden');
    clear(this.app.overlay);
    this.renderPanels();
  }

  deactivate() {
    this.active = false;
    this.flush();
    this.app.center.classList.add('hidden');
  }

  refresh() { if (this.active) this.renderPanels(); }

  open(id) { this.flush(); this.selectedId = id; this.renderPanels(); }

  // Guarda el código pendiente de escribir
  flush() {
    clearTimeout(this._timer);
    if (this._pending) { this._pending = false; this.app.commit('Editar micro-código'); }
  }

  usage(id) {
    const P = this.project;
    return P.entities.filter((e) => e.scripts.some((s) => s.scriptId === id)).length + P.items.filter((i) => i.scriptId === id).length;
  }

  renderPanels() { this.renderLeft(); this.renderCenter(); this.renderRight(); }

  renderLeft() {
    const L = clear(this.app.left);
    const P = this.project;
    const list = el('div', { class: 'list', style: { maxHeight: '420px' } });
    for (const s of P.scripts) {
      const n = this.usage(s.id);
      list.append(listItem(s.name, { icon: '⚡', active: s.id === this.selectedId, onClick: () => this.open(s.id), extra: n ? el('span', { class: 'tag' }, n + ' uso' + (n > 1 ? 's' : '')) : null }));
    }
    if (!P.scripts.length) list.append(emptyState('⚡', 'Aún no hay micro-códigos', 'Un micro-código le da comportamiento a un objeto («al tocarlo, gana puntos»). Elige una plantilla de abajo: no hace falta saber programar.'));
    L.append(section(`Micro-códigos del proyecto (${P.scripts.length})`, help(`**Micro-códigos del proyecto (${P.scripts.length})**\nSección de configuración: Micro-códigos del proyecto (${P.scripts.length}).\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/script-micro-codigos-del-proyecto-p-scripts-len.gif"), list, el('div', { class: 'btn-row' },
      button('+ Nuevo', () => {
        const s = { id: uid('scr'), name: 'Nuevo micro-código', description: '', code: NEW_SCRIPT };
        P.scripts.push(s);
        this.app.commit('Nuevo micro-código');
        this.open(s.id);
      }, 'primary'),
      button('✨ Generar con IA', () => openAIDialog({
        title: 'Generar micro-código',
        intro: 'Describe el comportamiento. La IA escribe el código usando la API del motor y lo comprueba.',
        placeholder: 'Ej.: un enemigo que patrulla entre dos puntos y persigue al jugador si lo ve a menos de 8 metros',
        examples: ['Un cofre que se abre con la llave dorada y da 50 monedas', 'Plataforma que cae 1 segundo después de pisarla y vuelve a los 3 segundos', 'NPC vendedor: si tienes 10 monedas te da una poción', 'Un portal que solo funciona de noche (api.time)', 'Jefe final con 300 de vida que dispara cada 2 segundos y al morir gana la partida'],
        run: async (prompt) => { const s = await aiGenerateScript(this.project, prompt); this.app.commit('Micro-código IA'); this.open(s.id); return `«${s.name}» creado y comprobado`; },
      })))));

    const presets = el('div', { class: 'list' });
    for (const p of PRESET_SCRIPTS) {
      presets.append(listItem(p.name, {
        icon: '＋',
        onClick: () => {
          const exists = P.scripts.some((s) => s.id === p.id);
          const s = { id: exists ? uid('scr') : p.id, name: exists ? p.name + ' (copia)' : p.name, description: p.description, code: p.code };
          P.scripts.push(s);
          this.app.commit('Añadir plantilla');
          this.open(s.id);
        },
      }));
    }
    L.append(section('Plantillas preconfiguradas', help("**Plantillas preconfiguradas**\nSección de configuración: Plantillas preconfiguradas.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/script-plantillas-preconfiguradas.gif"), hint('Clic para añadir una copia al proyecto y personalizarla.'), presets));
  }

  renderCenter() {
    const C = clear(this.app.center);
    const s = this.script;
    if (!s) { C.append(el('div', { class: 'hint', style: { padding: '20px' } }, 'Crea un micro-código o añade una plantilla.')); return; }
    const gutter = el('div', { class: 'code-gutter' });
    const area = el('textarea', { class: 'code-area', spellcheck: 'false', value: s.code });
    const status = el('div', { class: 'code-status' });
    const lines = () => { gutter.textContent = Array.from({ length: area.value.split('\n').length }, (_, i) => i + 1).join('\n'); };
    const check = () => {
      const r = checkScript(area.value);
      status.className = 'code-status ' + (r.ok ? 'ok' : 'err');
      status.textContent = r.ok
        ? `✓ Correcto · eventos: ${r.hooks.join(', ') || 'ninguno'} · parámetros: ${Object.keys(r.params).join(', ') || 'ninguno'}`
        : '✗ Error: ' + r.error;
      return r;
    };
    area.addEventListener('input', () => {
      s.code = area.value;
      lines();
      this._pending = true;
      clearTimeout(this._timer);
      this._timer = setTimeout(() => { this.flush(); check(); this.renderRightInfo(); }, 700);
    });
    area.addEventListener('scroll', () => { gutter.scrollTop = area.scrollTop; });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const a = area.selectionStart, b = area.selectionEnd;
        area.setRangeText('  ', a, b, 'end');
        area.dispatchEvent(new Event('input'));
      }
    });
    C.append(
      el('div', { class: 'code-toolbar' },
        el('strong', {}, '⚡ ' + s.name), el('div', { class: 'spacer' }),
        button('Comprobar', () => { this.flush(); check(); }),
        button('Formato: 2 espacios', () => { area.value = area.value.replace(/\t/g, '  '); area.dispatchEvent(new Event('input')); }, 'small')),
      el('div', { class: 'code-wrap' }, gutter, area),
      status);
    lines();
    check();
    this.area = area;
  }

  renderRight() {
    const R = clear(this.app.right);
    const s = this.script;
    if (s) {
      R.append(section('Micro-código', help("**Micro-código**\nSección de configuración: Micro-código.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/script-micro-codigo.gif"),
        row('Nombre', text(s.name, (v) => { s.name = v; this.app.commit('Renombrar micro-código'); this.renderLeft(); this.renderCenter(); })),
        row('Descripción', textarea(s.description, (v) => { s.description = v; this.app.commit('Descripción'); })),
        (this.info = el('div', { class: 'hint' })),
        el('div', { class: 'btn-row' },
          button('Duplicar', () => { this.flush(); const c = { ...s, id: uid('scr'), name: s.name + ' (copia)' }; this.project.scripts.push(c); this.app.commit('Duplicar micro-código'); this.open(c.id); }, 'small'),
          button('Borrar', () => {
            const n = this.usage(s.id);
            if (!confirm(n ? `Se usa en ${n} sitio(s). Se quitará de todos. ¿Borrar?` : '¿Borrar ' + s.name + '?')) return;
            const P = this.project;
            P.scripts = P.scripts.filter((x) => x !== s);
            P.entities.forEach((e) => { e.scripts = e.scripts.filter((l) => l.scriptId !== s.id); });
            P.items.forEach((i) => { if (i.scriptId === s.id) i.scriptId = ''; });
            this._pending = false;
            this.selectedId = P.scripts[0]?.id;
            this.app.commit('Borrar micro-código');
            this.renderPanels();
          }, 'small danger'))));
      this.renderRightInfo();
    }
    R.append(section('Referencia rápida', help("**Referencia rápida**\nSección de configuración: Referencia rápida.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/script-referencia-rapida.gif"), el('div', { class: 'api-doc', html: API_DOC })));
  }

  renderRightInfo() {
    if (!this.info || !this.script) return;
    const n = this.usage(this.script.id);
    this.info.textContent = n ? `Usado por ${n} objeto(s). Asígnalo desde el inspector de la pestaña Escena.` : 'Aún no se usa. Asígnalo a un objeto desde la pestaña Escena (inspector → Micro-códigos).';
  }

  onKey() {}
}
