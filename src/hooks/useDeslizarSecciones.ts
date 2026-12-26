import { useEffect, useRef, type RefObject } from 'react';
import { vibrar } from '@/lib/animaciones';
import type { ViewId } from '@/lib/types';

/** Las secciones en el orden del menú. */
export const SECCIONES: ViewId[] = ['catalog', 'calendar', 'news', 'platforms', 'library', 'suggestions'];

const EN_LA_APP = typeof navigator !== 'undefined' && /SerieVerseApp/.test(navigator.userAgent);

/** Dentro de una tira que se mueve de lado, un campo, una ventana o una fila deslizable, el gesto es suyo. */
function esDeOtro(origen: Element | null, tope: Element): boolean {
  if (!origen || origen.closest('input, textarea, select, [contenteditable="true"], iframe, .sv-desliza, [role="dialog"], .fixed')) return true;
  if (document.querySelector('.sv-velo, .sv-lista-velo')) return true;
  for (let el: Element | null = origen; el && el !== tope; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const x = getComputedStyle(el).overflowX;
      if (x === 'auto' || x === 'scroll') return true;
    }
  }
  return false;
}

/** Solo en la app de Android: pasar el dedo de lado cambia de sección, en el orden del menú. */
export function useDeslizarSecciones(caja: RefObject<HTMLElement>, vista: ViewId, ir: (v: ViewId) => void) {
  const actual = useRef({ vista, ir });
  actual.current = { vista, ir };

  useEffect(() => {
    const c = caja.current;
    if (!c || !EN_LA_APP) return;
    c.classList.add('sv-secciones');
    let g: { x: number; y: number; t: number; dx: number; activo: boolean } | null = null;
    const hoja = () => c.lastElementChild as HTMLElement | null;
    const pos = () => SECCIONES.indexOf(actual.current.vista);

    const soltar = () => {
      const h = hoja();
      if (!h) return;
      h.style.transition = 'transform .28s cubic-bezier(.2,1,.3,1), opacity .28s';
      h.style.transform = '';
      h.style.opacity = '';
      window.setTimeout(() => (h.style.transition = ''), 300);
    };
    const inicio = (e: TouchEvent) => {
      g = null;
      if (e.touches.length !== 1 || pos() < 0 || esDeOtro(e.target as Element | null, c)) return;
      g = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now(), dx: 0, activo: false };
    };
    const mueve = (e: TouchEvent) => {
      if (!g) return;
      if (e.touches.length !== 1) {
        if (g.activo) soltar();
        g = null;
        return;
      }
      const dx = e.touches[0].clientX - g.x;
      const dy = e.touches[0].clientY - g.y;
      if (!g.activo) {
        // Si va más hacia arriba o abajo que de lado, es desplazamiento normal y ya no se mira más.
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx) * 0.7) {
          g = null;
          return;
        }
        if (Math.abs(dx) < 18 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        g.activo = true;
      }
      g.dx = dx;
      const h = hoja();
      if (!h) return;
      // En la primera y en la última, hacia fuera solo cede un poco.
      const hay = SECCIONES[pos() + (dx < 0 ? 1 : -1)] !== undefined;
      const d = hay ? dx * 0.55 : dx * 0.12;
      h.style.transition = 'none';
      h.style.transform = `translate3d(${d}px,0,0)`;
      h.style.opacity = hay ? String(1 - Math.min(0.45, Math.abs(d) / 420)) : '';
    };
    const fin = () => {
      const t = g;
      g = null;
      if (!t?.activo) return;
      const siguiente = SECCIONES[pos() + (t.dx < 0 ? 1 : -1)];
      const rapido = Math.abs(t.dx) / (performance.now() - t.t) > 0.45 && Math.abs(t.dx) > 45;
      if (siguiente && (rapido || Math.abs(t.dx) > Math.min(140, window.innerWidth * 0.28))) {
        vibrar();
        actual.current.ir(siguiente);
      } else soltar();
    };
    const cancela = () => {
      if (g?.activo) soltar();
      g = null;
    };
    c.addEventListener('touchstart', inicio, { passive: true });
    c.addEventListener('touchmove', mueve, { passive: true });
    c.addEventListener('touchend', fin);
    c.addEventListener('touchcancel', cancela);
    return () => {
      c.removeEventListener('touchstart', inicio);
      c.removeEventListener('touchmove', mueve);
      c.removeEventListener('touchend', fin);
      c.removeEventListener('touchcancel', cancela);
    };
  }, [caja]);
}
