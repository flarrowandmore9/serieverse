import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

type Opciones = {
  /** Mueve también arriba y abajo (pastillas que pueden saltar de línea). Sin esto, solo a los lados (subrayados). */
  vertical?: boolean;
  /** Al cambiar, desplaza la caja (si se desplaza a lo ancho) para que la elegida quede a la vista. */
  centrar?: boolean;
};

/**
 * Pone una marca detrás o debajo del elemento elegido de una caja y la lleva al nuevo cuando cambia:
 * primero se estira hacia él y después encoge desde el otro lado, como una gota.
 * La caja tiene que ser «relative» y la marca, un hijo suyo con la clase «sv-marca».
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
  const colocarRef = useRef<(animar: boolean) => void>(() => undefined);

  colocarRef.current = (animar: boolean) => {
    const c = caja.current;
    const g = marca.current;
    if (!c || !g) return;
    const b = c.querySelector<HTMLElement>(selector);
    if (!b) {
      g.style.opacity = '0';
      antes.current = null;
      return;
    }
    const L = b.offsetLeft;
    const R = c.clientWidth - (L + b.offsetWidth);
    const T = b.offsetTop;
    const B = c.clientHeight - (T + b.offsetHeight);
    if (!animar || antes.current === null) {
      g.style.transition = 'none';
    } else {
      const derecha = L > antes.current;
      const rapido = '.28s cubic-bezier(.3,1.4,.5,1)';
      const lento = '.42s cubic-bezier(.3,1.2,.5,1) .1s';
      const lados = derecha ? `right ${rapido}, left ${lento}` : `left ${rapido}, right ${lento}`;
      g.style.transition = `${lados}${vertical ? `, top ${rapido}, bottom ${rapido}` : ''}, opacity .2s`;
    }
    g.style.left = `${L}px`;
    g.style.right = `${R}px`;
    if (vertical) {
      g.style.top = `${T}px`;
      g.style.bottom = `${B}px`;
    }
    g.style.opacity = '';
    antes.current = L;
    if (animar && centrar && c.scrollWidth > c.clientWidth) {
      c.scrollTo({ left: Math.max(0, L - (c.clientWidth - b.offsetWidth) / 2), behavior: 'smooth' });
    }
  };

  // Cada cambio se anima (menos el primero, que solo coloca).
  useLayoutEffect(() => {
    colocarRef.current(!primera.current);
    primera.current = false;
  }, [clave]);

  // Si cambia el tamaño (giro de pantalla, letra que termina de cargar), se recoloca sin animar.
  // Nunca mientras la marca va de camino: cortaría el deslizamiento.
  useEffect(() => {
    const c = caja.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    let inicial = true;
    const obs = new ResizeObserver(() => {
      if (inicial) {
        inicial = false;
        return;
      }
      const g = marca.current;
      if (g && typeof g.getAnimations === 'function' && g.getAnimations().length > 0) return;
      colocarRef.current(false);
    });
    obs.observe(c);
    Array.from(c.children).forEach((h) => obs.observe(h));
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
