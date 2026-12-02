// Pantalla de carga para las operaciones que bloquean el editor y aviso para las que siguen en segundo plano.
// La pantalla se reutiliza si varias operaciones se solapan, para no apilar capas ni tapar el progreso.
import { el } from './ui.js';

// Deja que el navegador pinte antes del trabajo pesado. Si la ventana está oculta
// (o el sistema no entrega frames) no esperamos para siempre: un temporizador lo resuelve.
const paint = () => new Promise((r) => {
  let done = false;
  const finish = () => { if (done) return; done = true; r(); };
  requestAnimationFrame(() => setTimeout(finish, 0));
  setTimeout(finish, 120);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let screen = null;

function openScreen(title, minMs) {
  if (screen) {
    screen.depth++;
    screen.titles.push(title);
    screen.label.textContent = title;
    return screen;
  }
  const label = el('b', {}, title);
  const text = el('div', { class: 'ld-text' }, 'Preparando…');
  const bar = el('div', { class: 'ld-bar indet' }, el('div'));
  const time = el('div', { class: 'ld-time' }, '');
  const box = el('div', { class: 'loading-screen' }, el('div', { class: 'ld-box' }, el('div', { class: 'ld-spin' }), label, text, bar, time));
  document.body.append(box);
  const t0 = performance.now();
  const s = { box, label, text, bar, time, t0, minMs, depth: 1, titles: [title], timer: null };
  s.timer = setInterval(() => { s.time.textContent = Math.round((performance.now() - t0) / 1000) + ' s'; }, 500);
  screen = s;
  return s;
}

function closeScreen(s) {
  if (screen !== s) return;
  screen.titles.pop();
  screen.depth--;
  if (screen.depth > 0) { screen.label.textContent = screen.titles[screen.titles.length - 1]; return; }
  screen = null;
  clearInterval(s.timer);
  s.box.remove();
}

// withLoading(título, async (L) => { await L.step('Paso…', 0.5); ... })
// Muestra la pantalla al menos minMs (por defecto 350 ms) para que las cargas rápidas no parpadeen.
// onCancel: añade un botón «Cancelar» (para tareas largas como las de la IA).
export async function withLoading(title, fn, { minMs = 350, onCancel = null } = {}) {
  const s = openScreen(title, minMs);
  let cancelBtn = null;
  if (onCancel) {
    cancelBtn = el('button', { class: 'ld-cancel', onclick: () => { cancelBtn.disabled = true; cancelBtn.textContent = 'Cancelando…'; onCancel(); } }, 'Cancelar');
    s.box.firstChild.append(cancelBtn);
  }
  const api = {
    title: (t) => { if (screen === s) s.label.textContent = t; },
    step: async (text, pct = null) => {
      if (screen !== s) return;
      s.text.textContent = text || '';
      s.bar.firstChild.style.width = pct === null ? '' : Math.round(pct * 100) + '%';
      s.bar.classList.toggle('indet', pct === null);
      await paint();   // deja que se vea el paso antes del trabajo pesado
    },
  };
  try {
    await api.step('Preparando…');
    return await fn(api);
  } finally {
    const restante = s.minMs - (performance.now() - s.t0);
    if (restante > 0 && screen === s && s.depth === 1) await wait(restante);
    cancelBtn?.remove();
    closeScreen(s);
  }
}

export const loadingVisible = () => !!screen;

// ---------- Aviso para tareas en segundo plano (se puede seguir usando el editor) ----------
const badgeTasks = new Map();
let badge = null;

function paintBadge() {
  const labels = [...new Set(badgeTasks.values())].filter(Boolean);
  if (!labels.length) { badge?.remove(); badge = null; return; }
  if (!badge) {
    badge = el('div', { class: 'ld-badge' }, el('span', { class: 'ld-spin small' }), el('span'));
    document.body.append(badge);
  }
  badge.lastChild.textContent = labels.length === 1 ? labels[0] : `${labels[0]} · +${labels.length - 1} más`;
  badge.lastChild.title = labels.join('\n');
}

// Cambia el texto de una tarea; con label vacío se quita. Varias tareas comparten el mismo aviso.
export function taskBadge(key, label) {
  if (label) badgeTasks.set(key, label); else badgeTasks.delete(key);
  paintBadge();
}

// Envuelve una tarea en segundo plano: solo muestra el aviso si tarda más de delay ms
// y nunca si ya hay una pantalla de carga completa visible.
export async function withBadge(label, fn, { delay = 200, key = label } = {}) {
  let shown = false;
  const t = setTimeout(() => {
    if (screen) return;
    shown = true;
    taskBadge(key, label);
  }, delay);
  try { return await fn(); }
  finally { clearTimeout(t); if (shown) taskBadge(key, null); }
}

// Compatibilidad: aviso de «Cargando N modelos 3D…» mientras ModelCache prepara modelos.
export function modelLoadingBadge(pending) {
  taskBadge('models', pending ? `Cargando ${pending} modelo${pending > 1 ? 's' : ''} 3D…` : null);
}
