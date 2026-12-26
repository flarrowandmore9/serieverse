import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

type Opciones = {
  /** Mueve también arriba y abajo (pastillas que pueden saltar de línea). Sin esto, solo a los lados (subrayados). */
  vertical?: boolean;
  /** Al cambiar, desplaza la caja (si se desplaza a lo ancho) para que la elegida quede a la vista. */
  centrar?: boolean;
};

/** Lo que dura el viaje más largo de la marca (.42 s + .1 s de espera) con margen. */
const VIAJE_MS = 620;

/**
 * Pone una marca detrás o debajo del elemento elegido de una caja y la lleva al nuevo cuando cambia:
 * primero se estira hacia él y después encoge desde el otro lado, como una gota.
 * La caja tiene que ser «relative» y la marca, un hijo suyo con la clase «sv-marca».
 *
 * Nunca se queda a medias: si algo cambia de tamaño mientras viaja (la letra que termina de cargar,
 * la sección nueva que aparece), la marca cambia de destino sin cortar el movimiento, y al acabar
 * se comprueba otra vez que está justo detrás del elegido.
 */
export function useMarcaDeslizante(
  caja: RefObject<HTMLElement>,
  marca: RefObject<HTMLElement>,
  selector: string,
  clave: unknown,
  { vertical = false, centrar = false }: Opciones = {},
) {
  const primera = useRef(true);
  const antes = useRef<number | null>(null);
  const viajaHasta = useRef(0);
  const repaso = useRef<number | null>(null);
  const colocarRef = useRef<(modo: 'viaje' | 'ajuste') => void>(() => undefined);

  colocarRef.current = (modo) => {
    const c = caja.current;
    const g = marca.current;
    if (!c || !g) return;
    const b = c.querySelector<HTMLElement>(selector);
    if (!b || b.offsetWidth === 0) {
      g.style.opacity = '0';
      antes.current = null;
      return;
    }
    const L = b.offsetLeft;
    const R = c.clientWidth - (L + b.offsetWidth);
    const T = b.offsetTop;
    const B = c.clientHeight - (T + b.offsetHeight);
    const ahora = performance.now();

    if (modo === 'viaje' && antes.current !== null) {
      const derecha = L > antes.current;
      const rapido = '.28s cubic-bezier(.3,1.4,.5,1)';
      const lento = '.42s cubic-bezier(.3,1.2,.5,1) .1s';
      const lados = derecha ? `right ${rapido}, left ${lento}` : `left ${rapido}, right ${lento}`;
      g.style.transition = `${lados}${vertical ? `, top ${rapido}, bottom ${rapido}` : ''}, opacity .2s`;
      viajaHasta.current = ahora + VIAJE_MS;
    } else if (ahora >= viajaHasta.current) {
      // Quieta: se recoloca al instante. De viaje: se deja la transición y solo cambia el destino.
      g.style.transition = 'none';
    }

    const s = g.style;
    const nuevo = { left: `${L}px`, right: `${R}px`, top: `${T}px`, bottom: `${B}px` };
    if (s.left !== nuevo.left) s.left = nuevo.left;
    if (s.right !== nuevo.right) s.right = nuevo.right;
    if (vertical) {
      if (s.top !== nuevo.top) s.top = nuevo.top;
      if (s.bottom !== nuevo.bottom) s.bottom = nuevo.bottom;
    }
    s.opacity = '';
    antes.current = L;

    if (modo === 'viaje') {
      // Versión «Efectos»: la píldora se aplasta un poco al salir y rebota al llegar.
      if (document.documentElement.classList.contains('efectos') && document.documentElement.classList.contains('anim') && typeof g.animate === 'function') {
        g.animate(
          [
            { transform: 'scale(1, 1)' },
            { transform: 'scale(1, 0.8)', offset: 0.35 },
            { transform: 'scale(1, 1.08)', offset: 0.7 },
            { transform: 'scale(1, 1)' },
          ],
          { duration: 560, easing: 'ease-out' },
        );
      }
      if (centrar && c.scrollWidth > c.clientWidth) {
        c.scrollTo({ left: Math.max(0, L - (c.clientWidth - b.offsetWidth) / 2), behavior: 'smooth' });
      }
      // Al llegar, una última comprobación por si algo se movió durante el viaje.
      if (repaso.current !== null) window.clearTimeout(repaso.current);
      repaso.current = window.setTimeout(() => {
        repaso.current = null;
        colocarRef.current('ajuste');
      }, VIAJE_MS + 30);
    }
  };

  // Cada cambio viaja (menos el primero, que solo coloca).
  useLayoutEffect(() => {
    colocarRef.current(primera.current ? 'ajuste' : 'viaje');
    primera.current = false;
  }, [clave]);

  // Cualquier cambio de tamaño o de contenido recoloca, sin descartar ningún aviso.
  // La caja puede aparecer más tarde (cuando termina de cargar lo que la rodea): se vigila en cuanto existe.
  const vigilada = useRef<HTMLElement | null>(null);
  const soltar = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const c = caja.current;
    if (c === vigilada.current) return;
    soltar.current?.();
    soltar.current = null;
    vigilada.current = c;
    if (!c) return;
    colocarRef.current('ajuste');
    let cuadro = 0;
    const ajustar = () => {
      if (cuadro) return;
      cuadro = requestAnimationFrame(() => {
        cuadro = 0;
        colocarRef.current('ajuste');
      });
    };
    const limpiezas: (() => void)[] = [];
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(ajustar);
      obs.observe(c);
      Array.from(c.children).forEach((h) => obs.observe(h));
      limpiezas.push(() => obs.disconnect());
    }
    if (typeof MutationObserver !== 'undefined') {
      // Botones que llegan tarde (carpetas que cargan) o que cambian de texto.
      const mut = new MutationObserver(ajustar);
      mut.observe(c, { childList: true, subtree: true, characterData: true });
      limpiezas.push(() => mut.disconnect());
    }
    document.fonts?.ready.then(ajustar).catch(() => undefined);
    window.addEventListener('resize', ajustar);
    window.addEventListener('load', ajustar);
    limpiezas.push(() => {
      window.removeEventListener('resize', ajustar);
      window.removeEventListener('load', ajustar);
      if (cuadro) cancelAnimationFrame(cuadro);
    });
    soltar.current = () => limpiezas.forEach((f) => f());
  });

  useEffect(
    () => () => {
      soltar.current?.();
      if (repaso.current !== null) window.clearTimeout(repaso.current);
    },
    [],
  );
}
