import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Dibuja una ventana directamente sobre la página, fuera de las secciones animadas.
 * Así su velo cubre siempre toda la pantalla, menú de arriba incluido.
 */
export default function Capa({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}
