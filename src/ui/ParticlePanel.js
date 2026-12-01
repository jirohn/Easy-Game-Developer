// Inspector profesional de partículas, compartido por 🧩 Parts y 🧊 Escena.
// Todos los controles escriben en el mismo objeto de configuración que lee el
// emisor, así que los cambios se ven en directo mientras se arrastra un slider.
import { PARTICLE_PRESETS, PARTICLE_SHAPES, PARTICLE_TEXTURES, applyPreset, ensureEmitter } from '../engine/ParticleSystem.js';
import { el, section, row, button, hint, text, num, select, check, vec3, color, slider, help } from './ui.js';

const N = (v, d = 2) => Number(v || 0).toFixed(d);

// opts:
//   changed(label, rebuild)  → confirmar un cambio (commit / reconstruir objeto)
//   live(em)                 → sincronizar el emisor sin reconstruir nada
//   add(preset), remove(em)  → alta / baja de emisores
//   preview, setPreview(v)   → oculta las ayudas para ver el resultado final
//   helpers, setHelpers(v)   → mostrar la esfera wireframe amarilla
export function particlePanel(emitters, opts = {}) {
  const changed = opts.changed || (() => {});
  const live = opts.live || (() => {});
  const wrap = section('✦ Partículas', help("**✦ Partículas**\nSección de configuración: ✦ Partículas.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/particlepanel-particulas.gif"));

  const bar = el('div', { class: 'btn-row' },
    button(opts.preview ? '▶ Preview: ON' : '▶ Preview', () => opts.setPreview?.(!opts.preview), opts.preview ? 'active small' : 'small',
      'Oculta la ayuda (esfera amarilla) para ver cómo quedan las partículas. Puedes seguir cambiando los valores en tiempo real.'),
    button(opts.helpers ? '◉ Ayuda: ON' : '◉ Ayuda', () => opts.setHelpers?.(!opts.helpers), opts.helpers ? 'active small' : 'small',
      'Muestra u oculta la esfera alámbrica amarilla que marca el origen del emisor.'),
    ...Object.entries(PARTICLE_PRESETS).map(([k, v]) => button('+ ' + v.name.split(' ')[1] || v.name, () => opts.add?.(k), 'small', 'Añadir ' + v.name)));
  wrap.append(bar, hint('Elige una plantilla para empezar; debajo puedes ajustar todos los parámetros como en un sistema de partículas profesional.'));

  for (const em of emitters || []) {
    ensureEmitter(em);
    const card = el('div', { class: 'script-card particle-card' });
    const title = PARTICLE_PRESETS[em.preset]?.name || 'Partículas';
    const headLabel = el('span', { class: 'spacer' }, titleFor(em));
    card.append(el('div', { class: 'head' },
      headLabel,
      button('✕', () => opts.remove?.(em), 'small danger', 'Borrar emisor')));
    const refreshTitle = () => { headLabel.textContent = titleFor(em); };

    const set = (key, value, label, { rebuild = false } = {}) => {
      em[key] = value;
      live(em);
      changed(label, rebuild);
    };
    const slide = (key, label, { min = 0, max = 1, step = 0.01, unit = '' } = {}) => row(label,
      slider(em[key], (v, done) => {
        em[key] = v;
        live(em);
        if (done) changed(label, false);
      }, { min, max, step }));
    const numeric = (key, label, o = {}, opts2 = {}) => row(label, num(em[key], (v) => set(key, v, label, opts2), o));
    const triple = (key, label, o = {}, opts2 = {}) => row(label, vec3(em[key], (v) => set(key, v, label, opts2), o));
    const toggle = (key, label, o = {}) => row('', check(em[key], (v) => set(key, v, label, o), label));
    const pick = (key, options, label, opts2 = {}) => row(label, select(options, em[key], (v) => {
      if (key === 'preset') {
        // La plantilla se aplica en sitio para no perder la referencia que usa el emisor.
        applyPreset(em, v);
        refreshTitle();
        changed('Plantilla de partículas', true);
        return;
      }
      set(key, v, label, opts2);
    }));

    const details = (name, ...children) => el('details', { class: 'particle-group', open: name === 'General' ? '' : null },
      el('summary', {}, name), ...children.filter(Boolean));

    card.append(
      pick('preset', Object.entries(PARTICLE_PRESETS).map(([k, v]) => [k, v.name]), 'Plantilla', { rebuild: true }),
      row('', check(em.enabled, (v) => set('enabled', v, 'Activar emisor', { rebuild: true }), 'Activo')),
      details('General',
        toggle('looping', 'En bucle'),
        numeric('duration', 'Duración (s)', { step: 0.5, min: 0, max: 3600 }, { continuous: true }),
        numeric('delay', 'Retardo (s)', { step: 0.1, min: 0, max: 60 }, { continuous: true }),
        numeric('max', 'Máximo en pantalla', { step: 10, min: 1, max: 2000 }, { continuous: true }),
        hint('Duración 0 = infinita. Máximo limita cuántas partículas se ven a la vez.')),
      details('Emisión y forma',
        pick('shape', PARTICLE_SHAPES, 'Forma', { continuous: true }),
        slide('radius', 'Radio', { min: 0.01, max: 5, step: 0.01 }),
        slide('radiusThickness', 'Grosor', { min: 0, max: 1, step: 0.05 }),
        slide('arc', 'Arco (°)', { min: 1, max: 360, step: 5 }),
        slide('coneAngle', 'Ángulo cono (°)', { min: 0, max: 90, step: 1 }),
        triple('spread', 'Extensión', { step: 0.1 }),
        numeric('rate', 'Partículas/s', { step: 1, min: 0, max: 500 }, { continuous: true }),
        numeric('burst', 'Ráfaga inicial', { step: 1, min: 0, max: 2000 }, { continuous: true }),
        triple('pos', 'Desplazamiento', { step: 0.1 }),
        triple('rot', 'Rotación', { step: 15 })),
      details('Vida y tamaño',
        slide('life', 'Vida', { min: 0.05, max: 10, step: 0.05 }),
        slide('lifeVar', 'Variación vida', { min: 0, max: 5, step: 0.05 }),
        slide('size', 'Tamaño inicial', { min: 0.01, max: 5, step: 0.01 }),
        slide('sizeEnd', 'Tamaño final', { min: 0, max: 5, step: 0.01 }),
        slide('sizeVar', 'Variación tamaño', { min: 0, max: 2, step: 0.01 }),
        pick('sizeCurve', { shrink: 'Encoger', grow: 'Crecer', pulse: 'Pulso' }, 'Curva tamaño', { continuous: true })),
      details('Velocidad y fuerzas',
        slide('speed', 'Velocidad', { min: 0, max: 30, step: 0.1 }),
        slide('speedVar', 'Variación velocidad', { min: 0, max: 20, step: 0.1 }),
        slide('speedCurve', 'Aceleración', { min: -1, max: 1, step: 0.05 }),
        slide('radial', 'Velocidad radial', { min: -10, max: 10, step: 0.1 }),
        triple('gravity', 'Gravedad', { step: 0.1 }, { continuous: true }),
        slide('turbulence', 'Turbulencia', { min: 0, max: 10, step: 0.05 }),
        slide('noiseSpeed', 'Vel. ruido', { min: 0.1, max: 8, step: 0.1 }),
        row('Suelo (Y)', (() => {
          const i = el('input', { type: 'number', step: 0.25, value: em.groundY ?? '' });
          i.addEventListener('change', () => { const v = i.value.trim(); em.groundY = v === '' ? null : parseFloat(v) || 0; live(em); changed('Suelo de partículas'); });
          return i;
        })()),
        slide('bounce', 'Rebote', { min: 0, max: 1, step: 0.05 }),
        hint('Deja «Suelo (Y)» vacío para que no haya colisión con el suelo.')),
      details('Aspecto',
        pick('texture', PARTICLE_TEXTURES, 'Imagen', { continuous: true }),
        slide('spin', 'Giro', { min: -6, max: 6, step: 0.1 }),
        hint('Cada partícula usa una de 4 variantes de la imagen, girada al azar. Las llamas se quedan con la punta hacia arriba.')),
      details('Color y opacidad',
        row('Color inicial', color(em.color, (v, done) => { em.color = v; live(em); if (done) changed('Color de partículas'); })),
        row('', check(!!em.colorMid, (v) => { em.colorMid = v ? (em.colorMid || em.color) : ''; live(em); changed('Color intermedio', true); }, 'Color intermedio')),
        em.colorMid ? row('Color medio', color(em.colorMid, (v, done) => { em.colorMid = v; live(em); if (done) changed('Color intermedio'); })) : null,
        row('Color final', color(em.colorEnd, (v, done) => { em.colorEnd = v; live(em); if (done) changed('Color final'); })),
        slide('opacity', 'Opacidad inicial', { min: 0, max: 1, step: 0.05 }),
        slide('opacityEnd', 'Opacidad final', { min: 0, max: 1, step: 0.05 }),
        slide('softness', 'Suavidad', { min: 0, max: 1, step: 0.05 }),
        pick('blending', { additive: 'Aditivo (brillo)', normal: 'Normal' }, 'Mezcla', { continuous: true })),
      details('Luz y extras',
        toggle('light', 'Ilumina alrededor (parpadea)', { rebuild: true }),
        em.light ? row('Color de la luz', color(em.lightColor, (v, done) => { em.lightColor = v; live(em); if (done) changed('Color de la luz'); })) : null,
        em.light ? slide('lightIntensity', 'Intensidad', { min: 0, max: 8, step: 0.1 }) : null,
        toggle('smoke', 'Con humo encima', { rebuild: true }),
        toggle('embers', 'Con chispas (brasas)', { rebuild: true }),
        hint('La luz hace que el fuego ilumine el suelo y las paredes de alrededor. Úsala con moderación: muchas luces a la vez gastan.')));

    wrap.append(card);
  }
  if (!emitters?.length) wrap.append(hint('Todavía no hay emisores. Añade una plantilla para crear partículas.'));
  return wrap;
}

function titleFor(em) {
  const base = PARTICLE_PRESETS[em.preset]?.name || 'Partículas';
  return base + (em.enabled === false ? ' (desactivado)' : ` · ${N(em.rate, 0)}/s`);
}
