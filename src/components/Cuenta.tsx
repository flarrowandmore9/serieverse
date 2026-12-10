import { useEffect, useRef } from 'react';
import { animacionesActivas } from '@/lib/animaciones';

const fmt = (n: number) => n.toLocaleString('es-ES');

/** Número que sube hasta su valor la primera vez y, después, desde el anterior. */
export default function Cuenta({ valor, sufijo = '' }: { valor: number; sufijo?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const previo = useRef(0);
  useEffect(() => {
    const span = el.current;
    if (!span) return;
    const desde = previo.current;
    previo.current = valor;
    if (!animacionesActivas() || desde === valor) {
      span.textContent = fmt(valor) + sufijo;
      return;
    }
    const t0 = performance.now();
    const dur = desde === 0 ? 900 : 500;
    let raf = 0;
    const paso = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      span.textContent = fmt(Math.round(desde + (valor - desde) * e)) + sufijo;
      if (k < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [valor, sufijo]);
  return <span ref={el} className="tabular-nums">{fmt(animacionesActivas() ? 0 : valor) + sufijo}</span>;
}
