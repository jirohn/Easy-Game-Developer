// Controles para cambiar el modelo 3D de cualquier elemento (decorado, pieza, vehículo, arma…)
import { FIT_MODES, overrideKeyOf } from '../engine/ModelSystem.js';
import { PROPS } from '../engine/PropLibrary.js';
import { BUILD_PIECES } from '../engine/BuildSystem.js';
import { VEHICLE_KINDS } from '../engine/VehicleSystem.js';
import { el, section, row, button, num, select, vec3, hint, help } from './ui.js';
import { commonValue, mixedSelect } from './mixed.js';

// Qué se puede reemplazar "en todos" (por tipo)
export function overrideTargets() {
  return {
    prop: { label: '🌲 Decorado', keys: Object.entries(PROPS).map(([k, v]) => [k, v.name || k]) },
    piece: { label: '🧱 Pieza de construcción', keys: Object.entries(BUILD_PIECES).map(([k, v]) => [k, v.name || k]) },
    vehicle: { label: '🚗 Vehículo', keys: Object.entries(VEHICLE_KINDS).map(([k, v]) => [k, v.name]) },
  };
}

export function targetLabel(key, project) {
  const [cat, k] = key.split(':');
  if (cat === 'item') return '⚔️ ' + (project.items.find((i) => i.id === k)?.name || k);
  const t = overrideTargets()[cat];
  return t ? `${t.label.split(' ')[0]} ${t.keys.find((x) => x[0] === k)?.[1] || k}` : key;
}

// Opciones de ajuste del modelo (tamaño, giro, escala, desplazamiento)
export function fitRows(ov, changed, defFit = 'height') {
  return [
    row('Ajuste', select(FIT_MODES, ov.fit || defFit, (v) => { ov.fit = v; changed('Ajuste del modelo'); })),
    row('Giro', select([[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], ov.rot || 0, (v) => { ov.rot = +v; changed('Giro del modelo'); })),
    row('Escala', num(ov.scale ?? 1, (v) => { ov.scale = Math.max(0.01, v); changed('Escala del modelo'); }, { step: 0.05, min: 0.01 })),
    row('Desplaz.', vec3(ov.offset || [0, 0, 0], (v) => { ov.offset = v; changed('Desplazar modelo'); }, { step: 0.05 })),
  ];
}

// Sección "Modelo 3D" para un elemento concreto.
// own: el reemplazo propio del elemento (o null) · inherited: el reemplazo de todos los de su tipo (o null)
// set(ov|null): guarda el propio · setAll(ov|null): guarda el de todos los de su tipo (si tiene tipo)
export function modelSection(app, { own, inherited, inheritedLabel, set, setAll, defFit = 'height', title = '🧊 Modelo 3D' }) {
  const P = app.project;
  const models = P.models || [];
  const s = section(title, help("**Reemplazar modelo 3D**\nPermite sustituir la forma original del objeto por un modelo 3D importado.\n\n**Qué puedes hacer**\n- Elegir un modelo importado (FBX/GLB/GLTF) desde tus assets.\n- Ajustar encaje, escala, rotación u offset según las opciones disponibles.\n- Volver al modelo/forma original si lo necesitas.\n\n**Consejo**\nSi el modelo no encaja bien, revisa el modo de encaje y los ajustes de transformación para que coincida con el tamaño del objeto original.", "assets/hints/scene-inspector-model-replace.gif"));
  if (!models.length) {
    s.append(hint('Importa un modelo FBX, GLB o GLTF en la pestaña 📦 Modelos y podrás ponerlo aquí en lugar de la forma original.'),
      button('Ir a 📦 Modelos', () => app.switchTab('models'), 'small'));
    return s;
  }
  const cur = own?.modelId || '';
  const opts = [['', inherited ? `— el de todos los ${inheritedLabel} —` : '— forma original —'], ...models.map((m) => [m.id, (m.kind === 'character' ? '🧍 ' : '📦 ') + m.name])];
  s.append(row('Modelo', select(opts, cur, (v) => {
    if (!v) set(null);
    else set({ ...(own || { fit: defFit }), modelId: v });
    app.loadModels();
  })));
  if (own?.modelId) s.append(...fitRows(own, (l) => set(own, l), defFit));
  else if (inherited) s.append(hint(`Usa el modelo de todos los ${inheritedLabel}: «${models.find((m) => m.id === inherited.modelId)?.name || '?'}». Elige otro aquí para cambiar solo este.`));
  if (setAll) {
    const active = own?.modelId || inherited?.modelId;
    s.append(el('div', { class: 'btn-row' },
      own?.modelId ? button(`Aplicar a todos los ${inheritedLabel}`, () => { setAll({ ...own }); set(null); app.loadModels(); }, 'small') : null,
      inherited ? button(`Quitar a todos los ${inheritedLabel}`, () => setAll(null), 'small danger') : null));
    if (!active) s.append(hint(`Puedes cambiar el modelo solo de este elemento o de todos los ${inheritedLabel} a la vez.`));
  }
  s.append(hint('La forma original queda invisible y sigue sirviendo para las colisiones y la construcción. En las Parts, las shapes marcadas como «Adorno aparte» (marcos, pasamanos, modelos extra…) se siguen viendo y no estiran el modelo.'));
  return s;
}

// Igual que modelSection, pero aplicando a todas las entidades seleccionadas a la vez.
// changed(etiqueta, reconstruir) se encarga de app.commit() y de refrescar la escena.
export function multiModelSection(app, { ents, changed, defFit = 'height', title = '🧊 Modelo 3D (selección)' }) {
  const P = app.project;
  const models = P.models || [];
  const s = section(title, help("**Reemplazar modelo 3D (selección múltiple)**\nAplica un modelo 3D importado a varios objetos seleccionados a la vez.\n\n**Qué puedes hacer**\n- Asignar el mismo modelo a todos los objetos seleccionados.\n- Ajustar parámetros comunes de encaje/transformación.\n\n**Consejo**\nÚsalo cuando quieras estandarizar visualmente un grupo de objetos (por ejemplo, todos los árboles, rocas o props del mismo tipo).", "assets/hints/scene-inspector-model-replace-multi.gif"));
  if (!models.length) {
    s.append(hint('Importa un modelo FBX, GLB o GLTF en la pestaña 📦 Modelos para reemplazar varios objetos a la vez.'),
      button('Ir a 📦 Modelos', () => app.switchTab('models'), 'small'));
    return s;
  }
  const own = (e) => e.type === 'model' ? (e.modelId ? { modelId: e.modelId } : null) : (e.model?.modelId ? e.model : null);
  const get = (e) => own(e)?.modelId || '';
  const cur = commonValue(ents, get);
  const opts = [['', '— forma original —'], ...models.map((m) => [m.id, (m.kind === 'character' ? '🧍 ' : '📦 ') + m.name])];
  const setModel = (id) => {
    for (const e of ents) {
      if (e.type === 'model') e.modelId = id;
      else if (id) e.model = { ...(e.model || { fit: defFit }), modelId: id };
      else delete e.model;
    }
    changed('Modelo de la selección', true);
    app.loadModels();
  };
  s.append(row('Modelo', mixedSelect(opts, ents, get, setModel)));
  if (cur && cur !== '-') s.append(hint(`Modelo actual: «${models.find((m) => m.id === cur)?.name || '?'}». Cambia el valor para reemplazarlo en los ${ents.length} objetos seleccionados.`));
  else s.append(hint('Los objetos seleccionados no usan el mismo modelo. Elige uno para aplicarlo a todos.'));

  // «Aplicar a todos» del tipo: override global para todas las entidades de esa clase
  const keys = ents.map(overrideKeyOf);
  const key = keys[0] && keys.every((k) => k === keys[0]) ? keys[0] : null;
  if (key) {
    P.modelOverrides ??= {};
    s.append(el('div', { class: 'btn-row' },
      button('Aplicar a todos los de este tipo', () => {
        const id = cur && cur !== '-' ? cur : models[0]?.id;
        if (!id) return;
        P.modelOverrides[key] = { ...(own(ents[0]) || { fit: defFit }), modelId: id };
        for (const e of ents) if (e.type !== 'model') delete e.model;
        changed('Modelo de todos los de este tipo', true);
        app.loadModels();
      }, 'small'),
      P.modelOverrides[key]?.modelId ? button('Quitar a todos los de este tipo', () => {
        delete P.modelOverrides[key];
        for (const e of ents) delete e.model;
        changed('Quitar modelo de todos', true);
      }, 'small danger') : null));
  }
  return s;
}
