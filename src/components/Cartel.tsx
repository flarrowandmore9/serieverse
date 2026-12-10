import { useEffect, useRef } from 'react';
import { Tv } from 'lucide-react';
import { posterSrc, type PosterSize } from '@/lib/images';

type Props = {
  url: string | null | undefined;
  tam: PosterSize;
  /** Clases de la imagen (tamaño, esquinas, efecto al pasar el ratón). */
  className?: string;
  /** Los primeros de la pantalla se piden antes que el resto. */
  prioridad?: boolean;
  alt?: string;
  icono?: string;
};

// Un solo vigilante para todos los carteles: marca «vista» los que están en pantalla.
let vigia: IntersectionObserver | null = null;
function vigilar(el: Element) {
  if (typeof IntersectionObserver === 'undefined') return;
  vigia ??= new IntersectionObserver((vistos) => vistos.forEach((v) => v.target.classList.toggle('vista', v.isIntersecting)));
  vigia.observe(el);
}
function soltar(el: Element | null | undefined) {
  if (el) vigia?.unobserve(el);
}

/** Cartel con reflejo mientras llega y fundido al llegar. Sin cartel, el icono de la tele. */
export default function Cartel({ url, tam, className = 'h-full w-full object-cover', prioridad = false, alt = '', icono = 'h-6 w-6' }: Props) {
  const src = posterSrc(url, tam);
  const img = useRef<HTMLImageElement>(null);
  // Si la imagen ya estaba en la caché, puede haber llegado antes de que React escuche.
  useEffect(() => {
    const i = img.current;
    const caja = i?.parentElement;
    if (!i || !caja) return;
    if (i.complete) {
      caja.classList.add('lista');
      return;
    }
    vigilar(caja);
    return () => soltar(caja);
  }, [src]);
  if (!src) {
    return (
      <span className="flex h-full w-full items-center justify-center text-slate-400">
        <Tv className={icono} />
      </span>
    );
  }
  const listo = (e: { currentTarget: HTMLImageElement }) => {
    const caja = e.currentTarget.parentElement;
    caja?.classList.add('lista');
    caja?.classList.remove('vista');
    soltar(caja);
  };
  return (
    <span key={src} className="sv-cartel h-full w-full">
      <img
        ref={img}
        src={src}
        alt={alt}
        loading={prioridad ? 'eager' : 'lazy'}
        decoding="async"
        {...{ fetchpriority: prioridad ? 'high' : 'auto' }}
        onLoad={listo}
        onError={listo}
        className={className}
      />
    </span>
  );
}
