import { useCallback, useEffect, useRef, useState } from 'react';

const PREFIJO = 'serieverse_cache_';

function leerCache<T>(clave: string | null | undefined): T[] | null {
  if (!clave) return null;
  try {
    const v = localStorage.getItem(PREFIJO + clave);
    return v ? (JSON.parse(v) as T[]) : null;
  } catch {
    return null;
  }
}

function guardarCache(clave: string | null | undefined, filas: unknown[]) {
  if (!clave) return;
  try {
    localStorage.setItem(PREFIJO + clave, JSON.stringify(filas));
  } catch {
    // Sin sitio: la próxima vez se espera a la red
  }
}

// Lista por páginas: la primera al cambiar los filtros y las siguientes al llegar al final.
// Con «cache», la primera página de la última vez sale al momento y se cambia por la nueva al llegar.
export function usePagedList<T>(loader: (offset: number, limit: number) => Promise<T[]>, deps: unknown[], pageSize = 30, cache?: string | null) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const generation = useRef(0);
  const busy = useRef(false);

  const loadPage = useCallback(
    async (offset: number, gen: number) => {
      busy.current = true;
      setLoading(true);
      try {
        const page = await loader(offset, pageSize);
        if (gen !== generation.current) return;
        if (offset === 0) guardarCache(cache, page);
        setItems((prev) => (offset === 0 ? page : [...prev, ...page]));
        setHasMore(page.length >= pageSize);
        setError(null);
      } catch {
        if (gen === generation.current) setError('No se pudo cargar la información. Inténtalo de nuevo.');
      } finally {
        if (gen === generation.current) {
          setLoading(false);
          busy.current = false;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps,
  );

  useEffect(() => {
    generation.current += 1;
    setItems(leerCache<T>(cache) ?? []);
    setHasMore(true);
    void loadPage(0, generation.current);
  }, [loadPage]);

  const more = useCallback(() => {
    if (busy.current || !hasMore) return;
    void loadPage(items.length, generation.current);
  }, [hasMore, items.length, loadPage]);

  const reload = useCallback(() => {
    generation.current += 1;
    void loadPage(0, generation.current);
  }, [loadPage]);

  return { items, loading, error, hasMore, more, reload };
}
