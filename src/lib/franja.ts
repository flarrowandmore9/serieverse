// Franja de carga bajo la cabecera: se enciende mientras alguna pantalla espera datos.
import { useEffect, useState } from 'react';

let pendientes = 0;
const oyentes = new Set<(n: number) => void>();
const avisar = () => oyentes.forEach((f) => f(pendientes));

/** Mientras «activo» sea true, la franja se mueve. */
export function useFranja(activo: boolean) {
  useEffect(() => {
    if (!activo) return;
    pendientes += 1;
    avisar();
    return () => {
      pendientes = Math.max(0, pendientes - 1);
      avisar();
    };
  }, [activo]);
}

/** true cuando hay algo cargando desde hace un momento (las cargas rápidas no la encienden). */
export function useHayCarga(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let t = 0;
    const f = (n: number) => {
      window.clearTimeout(t);
      if (n > 0) t = window.setTimeout(() => setOn(true), 220);
      else setOn(false);
    };
    oyentes.add(f);
    f(pendientes);
    return () => {
      oyentes.delete(f);
      window.clearTimeout(t);
    };
  }, []);
  return on;
}
