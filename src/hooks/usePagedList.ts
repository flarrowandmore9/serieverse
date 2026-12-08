import { useCallback, useEffect, useRef, useState } from 'react';

// Lista por páginas: la primera al cambiar los filtros y las siguientes al llegar al final.
export function usePagedList<T>(loader: (offset: number, limit: number) => Promise<T[]>, deps: unknown[], pageSize = 30) {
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
    setItems([]);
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
