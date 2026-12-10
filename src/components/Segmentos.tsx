import { useRef } from 'react';
import { vibrar } from '@/lib/animaciones';
import { useMarcaDeslizante } from '@/hooks/useMarcaDeslizante';

type Opcion<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  opciones: Opcion<T>[];
  valor: T;
  onCambio: (valor: T) => void;
  /** Caja que las envuelve (fondo, forma y reparto). */
  className: string;
  /** Color y esquinas de la pieza que marca la elegida. */
  gota: string;
  /** Texto de la elegida y de las demás. */
  activo: string;
  inactivo: string;
  boton?: string;
  etiqueta?: string;
};

/** Pestañas en las que la marca de la elegida se estira hacia la nueva y luego encoge. */
export default function Segmentos<T extends string>({ opciones, valor, onCambio, className, gota, activo, inactivo, boton = '', etiqueta }: Props<T>) {
  const caja = useRef<HTMLDivElement>(null);
  const marca = useRef<HTMLSpanElement>(null);
  useMarcaDeslizante(caja, marca, '[aria-selected="true"]', `${valor}|${opciones.length}`);

  return (
    <div ref={caja} role="tablist" aria-label={etiqueta} className={`relative ${className}`}>
      <span ref={marca} aria-hidden="true" className={`sv-gota ${gota}`} />
      {opciones.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === valor}
          onClick={() => {
            if (o.value !== valor) vibrar();
            onCambio(o.value);
          }}
          className={`relative z-[1] transition-colors duration-300 ${boton} ${o.value === valor ? activo : inactivo}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
