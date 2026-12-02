// Pestañas del inspector lateral, con el mismo comportamiento que la barra superior:
// en pantallas pequeñas solo se ve el icono; en las grandes, icono y texto.
// Se pueden desplazar con las flechas, con la rueda del ratón o deslizando.
import { el } from './ui.js';

let hooked = false;
function hookResize() {
  if (hooked || typeof window === 'undefined') return;
  hooked = true;
  // Un único listener para todas las barras: al reconstruir el inspector se crean nuevas.
  window.addEventListener('resize', () => {
    document.querySelectorAll('.insp-tabs-nav').forEach((n) => n.dispatchEvent(new Event('scroll')));
  });
}

// items: [{ id, icon, label, title? }] · active: id seleccionado · onSelect(id)
export function inspectorTabs(items, active, onSelect) {
  hookResize();
  const nav = el('nav', { class: 'insp-tabs-nav' });
  const left = el('button', { class: 'insp-tabs-arrow', type: 'button', title: 'Más pestañas' }, '‹');
  const right = el('button', { class: 'insp-tabs-arrow', type: 'button', title: 'Más pestañas' }, '›');
  const bar = el('div', { class: 'insp-tabs' }, left, nav, right);

  const update = () => {
    const l = nav.scrollLeft > 2, r = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2;
    bar.classList.toggle('can-left', l);
    bar.classList.toggle('can-right', r);
    left.classList.toggle('show', l);
    right.classList.toggle('show', r);
  };
  nav.addEventListener('scroll', update);
  nav.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { nav.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });
  left.onclick = () => { nav.scrollLeft -= 170; };
  right.onclick = () => { nav.scrollLeft += 170; };

  for (const it of items) {
    const hasBadge = it.badge !== undefined && it.badge !== null && it.badge !== '' && it.badge !== 0;
    const cls = [it.id === active ? 'active' : '', it.adv ? 'adv' : ''].filter(Boolean).join(' ');
    const b = el('button', {
      type: 'button',
      class: cls,
      title: it.title || it.label,
      onclick: () => onSelect(it.id),
    },
    el('span', { class: 'it-ico' }, it.icon || '•'),
    el('span', { class: 'it-label' }, it.label),
    hasBadge ? el('span', { class: 'it-badge' }, String(it.badge)) : null);
    nav.append(b);
  }
  const on = nav.querySelector('.active');
  if (on) setTimeout(() => on.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }), 0);
  setTimeout(update, 0);
  return bar;
}
