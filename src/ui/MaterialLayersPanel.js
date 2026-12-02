// Panel de capas de material (para 🧩 Parts y 📦 Modelos).
// Cada capa es una tarjeta que se despliega (▾) o se pliega (▸); se reordenan arrastrándolas por ⠿:
// la de más arriba de la lista se ve por encima de las demás.
import { el, section, row, button, select, slider, text, color, help, hint, num } from './ui.js';
import { newLayer, cleanLayer, LAYER_MASKS, LAYER_MAPPING } from '../engine/MaterialLayers.js';
import { TEXTURE_PRESETS } from '../engine/PrefabSystem.js';
import { AssetStore } from '../engine/AssetStore.js';
import { uid } from '../engine/utils.js';

const QUICK = {
  rust: { name: 'Óxido', color: '#9a4b22', texture: 'metal', roughness: 0.9, metalness: 0.2, mask: 'spots', amount: 0.45, softness: 0.3, spotScale: 0.8 },
  moss: { name: 'Musgo', color: '#4f7a33', texture: 'grass', roughness: 1, mask: 'top', amount: 0.45, softness: 0.3 },
  dirt: { name: 'Suciedad', color: '#5b4632', texture: 'dirt', roughness: 1, mask: 'bottom', amount: 0.35, softness: 0.4, opacity: 0.85 },
  snow: { name: 'Nieve', color: '#f4f7fb', texture: '', roughness: 0.6, mask: 'top', amount: 0.55, softness: 0.15 },
  paint: { name: 'Pintura', color: '#d8d0c0', texture: '', roughness: 0.7, mask: 'all' },
  wood: { name: 'Madera', color: '#ffffff', texture: 'wood', roughness: 0.8, mask: 'all' },
};

// opts: { layers (array, se edita en sitio), project, changed(label, rebuild), title }
export function materialLayersPanel({ layers, project, changed, title = '🎨 Capas de material' }) {
  const sec = section(title, help("**Capas de material**\nPon varios materiales uno encima de otro: por ejemplo madera con musgo arriba, metal con manchas de óxido o una pared con suciedad abajo.\n\n**Cómo se usa**\n- «+ Material» añade una capa (o elige una rápida: óxido, musgo, suciedad, nieve…).\n- Pulsa ▾/▸ para ver u ocultar las opciones de cada capa; 👁 la enciende o la apaga.\n- **Arrastra** una capa por ⠿ hacia arriba para que se vea por encima, o hacia abajo para que quede debajo.\n\n**Opciones**\n- Textura y color, con escala **a lo ancho y a lo alto** por separado, desplazamiento y giro.\n- Dónde cubre: todo, solo arriba, solo abajo, a manchas o solo los lados.\n- Opacidad, rugosidad, metal y brillo propio."));
  const list = el('div', { class: 'mat-layers' });
  const ordered = () => [...layers].reverse();   // arriba en la lista = encima (última en dibujarse)
  const render = () => {
    list.replaceChildren();
    if (!layers.length) list.append(hint('Sin capas: la pieza usa solo su material. Añade una para mezclar otro material encima.'));
    for (const L of ordered()) list.append(card(L));
  };
  const commit = (label, rebuild = true) => { changed(label, rebuild); };
  let dragId = null;
  const card = (L) => {
    Object.assign(L, cleanLayer(L));
    const body = el('div', { class: 'mat-layer-body' });
    const head = el('div', { class: 'mat-layer-head', draggable: 'true', title: 'Arrastra para cambiar el orden: arriba se ve encima' },
      el('span', { class: 'mat-layer-grip' }, '⠿'),
      el('span', { class: 'mat-layer-sw', style: { background: L.color } }),
      button(L.enabled ? '👁' : '◌', (e) => { e.stopPropagation(); L.enabled = !L.enabled; commit(L.enabled ? 'Mostrar capa' : 'Ocultar capa'); render(); }, 'small', L.enabled ? 'Ocultar esta capa' : 'Mostrar esta capa'),
      el('span', { class: 'mat-layer-name' }, L.name || 'Material'),
      el('span', { class: 'mat-layer-info' }, LAYER_MASKS[L.mask].split(' (')[0]),
      button(L.open ? '▾' : '▸', (e) => { e.stopPropagation(); L.open = !L.open; commit('Plegar capa', false); render(); }, 'small', L.open ? 'Plegar' : 'Desplegar'),
      button('✕', (e) => { e.stopPropagation(); const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1); commit('Quitar capa'); render(); }, 'small danger', 'Quitar capa'));
    head.addEventListener('click', () => { L.open = !L.open; render(); });
    head.addEventListener('dragstart', (e) => { dragId = L.id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', L.id); } catch { /* nada */ } wrap.classList.add('dragging'); });
    head.addEventListener('dragend', () => { dragId = null; wrap.classList.remove('dragging'); list.querySelectorAll('.drop-above,.drop-below').forEach((x) => x.classList.remove('drop-above', 'drop-below')); });
    const wrap = el('div', { class: 'mat-layer' + (L.enabled ? '' : ' off') }, head, body);
    wrap.addEventListener('dragover', (e) => {
      if (!dragId || dragId === L.id) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;
      wrap.classList.toggle('drop-above', above); wrap.classList.toggle('drop-below', !above);
    });
    wrap.addEventListener('dragleave', () => wrap.classList.remove('drop-above', 'drop-below'));
    wrap.addEventListener('drop', (e) => {
      e.preventDefault();
      const above = wrap.classList.contains('drop-above');
      wrap.classList.remove('drop-above', 'drop-below');
      const from = layers.findIndex((x) => x.id === dragId);
      if (from < 0 || dragId === L.id) return;
      const [moved] = layers.splice(from, 1);
      // la lista se ve al revés: «encima» en pantalla = después en el array
      let to = layers.indexOf(L);
      if (above) to += 1;
      layers.splice(to, 0, moved);
      dragId = null;
      commit('Ordenar capas');
      render();
    });
    if (!L.open) { body.style.display = 'none'; return wrap; }
    const imgs = Object.entries(project.assets || {}).filter(([, a]) => /^(png|jpe?g|webp|gif)$/i.test(a?.ext || '')).map(([id, a]) => [id, '🖼 ' + (a.name || id)]);
    const texOpts = [['', '— sin textura (color) —'], ...Object.entries(TEXTURE_PRESETS).map(([k, v]) => [k, '🎨 ' + v]), ...imgs];
    const nOpts = [['', '— ninguno —'], ...imgs];
    const set = (k, v, label, rebuild = true) => { L[k] = v; commit(label, rebuild); };
    const live = (k, label) => (v, done) => { L[k] = v; if (done) commit(label); };
    const pickImage = (key) => {
      const inp = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      inp.addEventListener('change', async () => {
        const f = inp.files[0]; inp.remove();
        if (!f) return;
        const buf = await f.arrayBuffer(), ext = (f.name.split('.').pop() || 'png').toLowerCase(), id = uid('ast');
        await AssetStore.put(id, buf);
        project.assets[id] = { name: f.name, ext, size: buf.byteLength };
        L[key] = id; commit('Imagen de la capa'); render();
      });
      document.body.append(inp); inp.click();
    };
    const pair = (k, label, step, min) => el('div', { class: 'vec2' },
      num(L[k][0], (v) => { L[k] = [min !== undefined ? Math.max(min, v) : v, L[k][1]]; commit(label); }, { step }),
      num(L[k][1], (v) => { L[k] = [L[k][0], min !== undefined ? Math.max(min, v) : v]; commit(label); }, { step }));
    body.append(
      row('Nombre', text(L.name, (v) => { L.name = v; commit('Nombre de capa', false); render(); })),
      row('Textura', select(texOpts, L.texture, (v) => { set('texture', v, 'Textura de capa'); render(); }), button('📂', () => pickImage('texture'), 'small', 'Usar una imagen tuya')),
      row('Color', color(L.color, (v, done) => { L.color = v; if (done) { commit('Color de capa'); render(); } })),
      row('Escala ancho×alto', pair('repeat', 'Escala de textura', 0.25, 0.01)),
      row('Desplazar', pair('offset', 'Desplazar textura', 0.05)),
      row('Giro (°)', num(L.rotation, (v) => set('rotation', v, 'Girar textura'), { step: 15 })),
      row('Proyección', select(LAYER_MAPPING, L.mapping, (v) => { set('mapping', v, 'Proyección de capa'); render(); })),
      L.mapping === 'uv' ? row('Relieve (normal)', select(nOpts, L.normalMap, (v) => set('normalMap', v, 'Relieve de capa')), button('📂', () => pickImage('normalMap'), 'small', 'Usar un normal map tuyo')) : null,
      row('Dónde', select(LAYER_MASKS, L.mask, (v) => { set('mask', v, 'Zona de la capa'); render(); })),
      L.mask !== 'all' && L.mask !== 'sides' ? row('Cantidad', slider(L.amount, live('amount', 'Cantidad de capa'), { min: 0, max: 1, step: 0.01 })) : null,
      L.mask !== 'all' && L.mask !== 'sides' ? row('Borde suave', slider(L.softness, live('softness', 'Borde de capa'), { min: 0.01, max: 1, step: 0.01 })) : null,
      L.mask === 'spots' ? row('Tamaño manchas (m)', slider(L.spotScale, live('spotScale', 'Manchas'), { min: 0.1, max: 6, step: 0.1 })) : null,
      row('Opacidad', slider(L.opacity, live('opacity', 'Opacidad de capa'), { min: 0, max: 1, step: 0.01 })),
      row('Rugosidad', slider(L.roughness, live('roughness', 'Rugosidad de capa'), { min: 0, max: 1, step: 0.01 })),
      row('Metal', slider(L.metalness, live('metalness', 'Metal de capa'), { min: 0, max: 1, step: 0.01 })),
      row('Brillo propio', color(L.emissive, (v, done) => { L.emissive = v; if (done) commit('Brillo de capa'); }), slider(L.emissiveIntensity, live('emissiveIntensity', 'Intensidad de brillo'), { min: 0, max: 4, step: 0.05 })));
    return wrap;
  };
  const add = (q) => { const L = newLayer({ ...(QUICK[q] || {}), open: true }); for (const x of layers) x.open = false; layers.push(L); commit('Añadir capa de material'); render(); };
  sec.append(
    el('div', { class: 'btn-row' }, button('+ Material', () => add(null), 'small primary'),
      ...Object.entries(QUICK).map(([k, v]) => button('+ ' + v.name, () => add(k), 'small'))),
    list,
    hint('Arrastra las capas por ⠿: la de arriba se ve encima. «En metros» mantiene el tamaño de la textura aunque escales la pieza.'));
  render();
  return sec;
}
