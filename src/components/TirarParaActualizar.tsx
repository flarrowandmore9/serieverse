import { useEffect, useRef, useState } from 'react';
import { Clapperboard } from 'lucide-react';
import { vibrar } from '@/lib/animaciones';

type Props = {
  /** Vuelve a pedir los datos de la pantalla. */
  onActualizar: () => void;
  /** Mientras sea true, la claqueta sigue botando. */
  ocupado: boolean;
  /** Margen negativo que anula el hueco entre bloques de la pantalla mientras está cerrado. */
  hueco?: string;
};

const UMBRAL = 120;

/** Arrastrar hacia abajo desde arriba del todo y soltar: la pantalla se actualiza y la claqueta bota. */
export default function TirarParaActualizar({ onActualizar, ocupado, hueco = '-mb-6' }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const icono = useRef<HTMLSpanElement>(null);
  const [cargando, setCargando] = useState(false);
  // Al terminar, la claqueta da un salto antes de recogerse.
  const [listo, setListo] = useState(false);
  const desde = useRef(0);
  const actualizar = useRef(onActualizar);
  actualizar.current = onActualizar;
  const cargandoRef = useRef(false);

  useEffect(() => {
    let tirar: { y: number; d: number; listo: boolean } | null = null;

    const pintar = (d: number) => {
      const c = caja.current;
      const i = icono.current;
      if (!c || !i) return;
      const h = Math.min(110, d * 0.5);
      c.style.transition = 'none';
      c.style.height = `${h}px`;
      i.style.transform = `translateY(${h * 0.35}px) rotate(${d * 1.4}deg) scale(${0.6 + Math.min(0.4, d / 300)})`;
    };

    const inicio = (e: TouchEvent) => {
      if (cargandoRef.current || window.scrollY > 0) return;
      const t = e.target as Element | null;
      // No dentro de una ventana abierta ni sobre campos de texto o desplegables.
      if (t?.closest('input, textarea, select, [role="dialog"], .fixed') || document.querySelector('.sv-velo')) return;
      tirar = { y: e.touches[0].clientY, d: 0, listo: false };
    };

    const mueve = (e: TouchEvent) => {
      if (!tirar) return;
      const d = e.touches[0].clientY - tirar.y;
      if (d <= 0 || window.scrollY > 0) {
        tirar.d = 0;
        pintar(0);
        return;
      }
      if (e.cancelable && d > 6) e.preventDefault();
      tirar.d = d;
      pintar(d);
      const listo = d > UMBRAL;
      if (listo !== tirar.listo) {
        tirar.listo = listo;
        if (listo) vibrar();
      }
    };

    const fin = () => {
      if (!tirar) return;
      const t = tirar;
      tirar = null;
      const c = caja.current;
      const i = icono.current;
      if (c) {
        c.style.transition = '';
        c.style.height = '';
      }
      if (i) i.style.transform = '';
      if (t.listo) {
        cargandoRef.current = true;
        desde.current = Date.now();
        setCargando(true);
        actualizar.current();
      }
    };

    document.addEventListener('touchstart', inicio, { passive: true });
    document.addEventListener('touchmove', mueve, { passive: false });
    document.addEventListener('touchend', fin);
    document.addEventListener('touchcancel', fin);
    return () => {
      document.removeEventListener('touchstart', inicio);
      document.removeEventListener('touchmove', mueve);
      document.removeEventListener('touchend', fin);
      document.removeEventListener('touchcancel', fin);
    };
  }, []);

  // Termina cuando la pantalla ha acabado de cargar (y como poco tras un momento, para que se vea).
  useEffect(() => {
    if (!cargando || ocupado) return;
    const t = window.setTimeout(
      () => {
        setCargando(false);
        setListo(true);
        vibrar();
      },
      Math.max(0, 700 - (Date.now() - desde.current)),
    );
    return () => window.clearTimeout(t);
  }, [cargando, ocupado]);

  useEffect(() => {
    if (!listo) return;
    const t = window.setTimeout(() => {
      setListo(false);
      cargandoRef.current = false;
    }, 480);
    return () => window.clearTimeout(t);
  }, [listo]);

  return (
    <div ref={caja} aria-hidden={!cargando} className={`sv-ptr ${hueco} ${cargando ? 'cargando' : ''} ${listo ? 'listo' : ''}`}>
      <span ref={icono}>
        <Clapperboard className="h-7 w-7" strokeWidth={2.2} />
      </span>
    </div>
  );
}
