// Paneles «Z-Conquest» del inspector: solo aparecen en proyectos de Z-Conquest (project.zq).
// Guardan los datos específicos del juego en .zq de cada elemento, objeto o personaje;
// el juego los lee desde assets/game/egd/egd_bridge.js.
import { section, row, num, text, check, select, hint, help } from './ui.js';

export const isZConquest = (project) => !!(project && project.zq);

export const ZQ_ROLES = [
  ['', '— Elemento normal —'],
  ['island', '🏝️ Zona de isla (nombre, bioma, volcán)'],
  ['safehouse', '🛡️ Casa segura (refugio del clima)'],
  ['oceanCrate', '📦 Caja marina (botín en el agua)'],
  ['starterRaft', '🛶 Balsa costera inicial'],
  ['survivor', '🧍 Superviviente varado (rescate)'],
];
const BIOMES = [['pine', 'Pinar (verde)'], ['dune', 'Dunas (arena)'], ['volcanic', 'Volcánico (malpaís)']];

// Sección del inspector de escena para una entidad
export function zqEntitySection(project, ent, commit, rerender) {
  if (!isZConquest(project)) return null;
  const q = ent.zq || {};
  const s = section('🧟 Z-Conquest', help("**Z-Conquest**\nSección de configuración: Z-Conquest.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.", "assets/hints/zconquestpanel-z-conquest.gif"),
    row('Rol en el juego', select(ZQ_ROLES, q.role || '', (v) => {
      if (v) ent.zq = { ...(ent.zq || {}), role: v };
      else delete ent.zq;
      commit('Rol Z-Conquest');
      rerender();
    })));
  const role = q.role || '';
  if (role === 'island') {
    s.append(
      row('Id interno', text(q.id || '', (v) => { ent.zq.id = v.trim(); commit('Isla'); }, { placeholder: 'tenerife, gran_canaria…' })),
      row('Bioma', select(BIOMES, q.biome || 'pine', (v) => { ent.zq.biome = v; commit('Isla'); })),
      row('', check(!!q.hasVolcano, (v) => { ent.zq.hasVolcano = v; commit('Isla'); }, 'Tiene volcán')),
      hint('La caja de la zona marca el contorno de la isla (escala X/Z = diámetros). El nombre del elemento es el que ven los jugadores. No borres las 8 islas originales: el juego las usa para la tormenta y los bots.'));
  } else if (role === 'safehouse') {
    s.append(hint('Refugio contra el clima volcánico. El nombre del elemento aparece en el mapa.'));
  } else if (role === 'oceanCrate') {
    s.append(hint('Caja de botín flotante. Colócala en el agua.'));
  } else if (role === 'starterRaft') {
    s.append(hint('Balsa con la que empieza la partida. Puedes poner varias. Los vehículos «Lancha» también cuentan como balsa.'));
  } else if (role === 'survivor') {
    s.append(hint('Superviviente que los jugadores pueden rescatar.'));
  } else {
    s.append(hint('Pinos, palmeras y rocas son recursos talables. Las piezas modulares son estructuras rompibles (irrompibles en partidas online). Decorados, luces, NPC y zonas usan sus micro-códigos dentro del juego.'));
  }
  return s;
}

// Sección del editor de equipo (armas de Z-Conquest)
export function zqItemSection(project, it, commit) {
  if (!isZConquest(project) || !it.zq || !it.zq.key) return null;
  const q = it.zq;
  const field = (label, k, step = 0.1) => row(label, num(q[k] ?? 0, (v) => { q[k] = v; commit('Arma Z-Conquest'); }, { step, min: 0 }));
  const s = section(`🧟 Z-Conquest · ${q.key}`, help(`**Z-Conquest · ${q.key}**\nSección de configuración: Z-Conquest · ${q.key}.\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/zconquestpanel-z-conquest-q-key.gif"),
    hint('Daño, alcance, recarga (segundos entre disparos) y velocidad de bala se editan arriba en Estadísticas. La bala usa unidades del juego (≈ 1–2).'),
    field('Perdigones', 'pellets', 1),
    field('Dispersión', 'spread', 0.01));
  if (q.explosionRadius !== undefined && q.explosionRadius !== null) s.append(field('Radio explosión', 'explosionRadius', 0.5));
  s.append(row('', check(!!q.requiresCraft, (v) => { q.requiresCraft = v; commit('Arma Z-Conquest'); }, 'Hay que fabricarla (crafteo)')));
  return s;
}

// Sección del editor de personajes (skins y monstruos)
export function zqCharacterSection(project, ch, commit) {
  if (!isZConquest(project) || !ch.zq) return null;
  const q = ch.zq;
  if (q.role === 'skin') {
    return section(`🧟 Z-Conquest · skin «${q.key}»`, help(`**Z-Conquest · skin «${q.key}»**\nSección de configuración: Z-Conquest · skin «${q.key}».\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/zconquestpanel-z-conquest-skin-q-key.gif"),
      hint('Skin jugable. Cambia el modelo 3D en «Tipo» (GLB/GLTF/FBX); el nombre del personaje es el que se ve en el juego.'));
  }
  if (q.role === 'monster') {
    q.stats ??= {};
    const f = (label, k, step) => row(label, num(q.stats[k] ?? 0, (v) => { q.stats[k] = v; commit('Monstruo'); }, { step, min: 0 }));
    return section(`🧟 Z-Conquest · monstruo «${q.key}»`, help(`**Z-Conquest · monstruo «${q.key}»**\nSección de configuración: Z-Conquest · monstruo «${q.key}».\n\n**Qué puedes hacer aquí**\n- Ajustar los parámetros y opciones disponibles en esta sección.\n- Los cambios se aplican al elemento o sistema seleccionado.\n\n**Consejo**\nSi no estás seguro de un ajuste, prueba con valores pequeños y observa el resultado en la vista 3D o en el juego.`, "assets/hints/zconquestpanel-z-conquest-monstruo-q-key.gif"),
      f('Vida', 'hp', 10), f('Velocidad', 'speed', 0.005), f('Daño', 'damage', 1), f('Escala', 'scale', 0.05),
      hint('Velocidad en unidades del juego (caminante ≈ 0,05; corredor ≈ 0,08).'));
  }
  return null;
}
