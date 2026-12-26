import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';

type AsyncData<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
  /** Cambia lo que se ve al momento, sin volver a pedirlo. */
  mutate: Dispatch<SetStateAction<T | null>>;
};

// Lo último que se vio en cada pantalla: al volver sale al instante y se pone al día por detrás.
const memoria = new Map<string, unknown>();
/** Al cambiar de cuenta no puede quedar nada de la anterior. */
export function olvidarPantallas(): void {
  memoria.clear();
}

export function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[], recordar?: string): AsyncData<T> {
  const [data, setData] = useState<T | null>(() => (recordar ? ((memoria.get(recordar) as T | undefined) ?? null) : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loader()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setError('No se pudo cargar la información. Inténtalo de nuevo.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // The caller controls when to reload via deps; the loader is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);

  useEffect(() => {
    if (recordar && data !== null) memoria.set(recordar, data);
  }, [recordar, data]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);

  return { data, error, loading, reload, mutate: setData };
}
