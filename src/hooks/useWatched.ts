import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { addWatched, fetchWatchedIds, removeWatched } from '@/lib/watched';

export type WatchedController = {
  isWatched: (episodeId: number) => boolean;
  /** Marca o desmarca uno o varios episodios. Pide iniciar sesión si no hay cuenta. */
  setEpisodes: (episodeIds: number[], watched: boolean) => Promise<void>;
  busy: boolean;
  error: string | null;
};

export function useWatched(showId: number, onRequireLogin: () => void): WatchedController {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [watched, setWatched] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWatched(new Set());
    setError(null);
    if (!userId) return;
    let cancelled = false;
    fetchWatchedIds(showId)
      .then((ids) => {
        if (!cancelled) setWatched(new Set(ids));
      })
      .catch(() => {
        if (!cancelled) setError('No se pudo cargar tu progreso.');
      });
    return () => {
      cancelled = true;
    };
  }, [showId, userId]);

  const isWatched = useCallback((episodeId: number) => watched.has(episodeId), [watched]);

  const setEpisodes = useCallback(
    async (episodeIds: number[], value: boolean) => {
      if (!userId) {
        onRequireLogin();
        return;
      }
      if (episodeIds.length === 0) return;

      const previous = watched;
      const next = new Set(previous);
      for (const id of episodeIds) {
        if (value) next.add(id);
        else next.delete(id);
      }
      setWatched(next); // actualización inmediata; se revierte si falla
      setBusy(true);
      setError(null);
      try {
        if (value) await addWatched(userId, showId, episodeIds);
        else await removeWatched(showId, episodeIds);
      } catch {
        setWatched(previous);
        setError('No se pudo guardar el cambio. Inténtalo de nuevo.');
      } finally {
        setBusy(false);
      }
    },
    [userId, showId, watched, onRequireLogin],
  );

  return useMemo(() => ({ isWatched, setEpisodes, busy, error }), [isWatched, setEpisodes, busy, error]);
}
