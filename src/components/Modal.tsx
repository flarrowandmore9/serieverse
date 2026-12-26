import Capa from '@/components/Capa';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { animacionesActivas, vibrar } from '@/lib/animaciones';

type ModalProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
  /** El buscador baja desde arriba; el resto sube desde abajo. */
  desde?: 'abajo' | 'arriba';
};

const CIERRE_MS = 230;
const UMBRAL = 110;

export default function Modal({ title, onClose, children, maxWidth = 'max-w-2xl', desde = 'abajo' }: ModalProps) {
  const velo = useRef<HTMLDivElement>(null);
  const hoja = useRef<HTMLDivElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  const cerrando = useRef(false);
  const alCerrar = useRef(onClose);
  alCerrar.current = onClose;

  // Se va bajando (o encogiendo en pantalla grande) y luego se quita.
  const cerrar = useCallback(() => {
    if (cerrando.current) return;
    cerrando.current = true;
    if (!animacionesActivas() || !velo.current) {
      alCerrar.current();
      return;
    }
    velo.current.classList.add('cierra');
    window.setTimeout(() => alCerrar.current(), CIERRE_MS);
  }, []);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cerrar();
    };
    const previousOverflow = document.body.style.overflow;
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [cerrar]);

  // En el móvil la hoja se arrastra hacia abajo: desde el asa o desde el contenido si está arriba del todo.
  useEffect(() => {
    const h = hoja.current;
    if (!h || desde === 'arriba') return;
    let tiro: { y: number; d: number; desdeAsa: boolean; activo: boolean } | null = null;
    const movil = () => window.innerWidth < 640;

    const inicio = (e: TouchEvent) => {
      if (!movil() || cerrando.current) return;
      const t = e.target as Element | null;
      if (t?.closest('input, textarea, select')) return;
      const desdeAsa = Boolean(t?.closest('.sv-asa'));
      const enCuerpo = cuerpo.current?.contains(t as Node);
      if (!desdeAsa && !(enCuerpo && (cuerpo.current?.scrollTop ?? 1) <= 0)) return;
      tiro = { y: e.touches[0].clientY, d: 0, desdeAsa, activo: false };
    };
    const mueve = (e: TouchEvent) => {
      if (!tiro) return;
      const d = e.touches[0].clientY - tiro.y;
      if (!tiro.activo) {
        if (d < 8) {
          if (d < -4) tiro = null;
          return;
        }
        tiro.activo = true;
        h.classList.add('arrastrando');
      }
      if (e.cancelable) e.preventDefault();
      tiro.d = Math.max(0, d);
      h.style.transform = `translateY(${tiro.d}px)`;
    };
    const fin = () => {
      if (!tiro) return;
      const t = tiro;
      tiro = null;
      if (!t.activo) return;
      h.classList.remove('arrastrando');
      if (t.d > UMBRAL) {
        vibrar();
        h.classList.add('suelta');
        h.style.transform = 'translateY(100%)';
        velo.current?.classList.add('cierra');
        cerrando.current = true;
        window.setTimeout(() => alCerrar.current(), CIERRE_MS);
        return;
      }
      h.classList.add('suelta');
      h.style.transform = '';
      window.setTimeout(() => h.classList.remove('suelta'), 320);
    };
    h.addEventListener('touchstart', inicio, { passive: true });
    h.addEventListener('touchmove', mueve, { passive: false });
    h.addEventListener('touchend', fin);
    h.addEventListener('touchcancel', fin);
    return () => {
      h.removeEventListener('touchstart', inicio);
      h.removeEventListener('touchmove', mueve);
      h.removeEventListener('touchend', fin);
      h.removeEventListener('touchcancel', fin);
    };
  }, [desde]);

  const arriba = desde === 'arriba';

  return (
    <Capa>
    <div
      ref={velo}
      className={`sv-velo fixed inset-0 z-50 flex justify-center bg-slate-950/60 sm:items-center sm:p-4 sm:backdrop-blur-sm ${arriba ? 'items-start p-3 pt-[max(12px,env(safe-area-inset-top))]' : 'items-end'}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cerrar();
      }}
    >
      <div
        ref={hoja}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sv-hoja flex max-h-[92vh] w-full ${maxWidth} flex-col overflow-hidden bg-white shadow-2xl dark:bg-slate-900 sm:rounded-3xl ${arriba ? 'desde-arriba rounded-3xl' : 'rounded-t-3xl'}`}
      >
        {!arriba && (
          <div className="sv-asa flex justify-center pb-0 pt-2 sm:hidden" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
          </div>
        )}
        <div className={`sv-asa flex items-center justify-between border-b border-slate-100 px-5 dark:border-slate-800 sm:px-6 sm:py-4 ${arriba ? 'py-4' : 'pb-4 pt-2'}`}>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={cerrar}
            aria-label="Cerrar"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-pastel-rose hover:text-pastel-accentHover dark:text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div ref={cuerpo} className="overflow-y-auto overscroll-contain p-5 sm:p-6">{children}</div>
      </div>
    </div>
    </Capa>
  );
}
