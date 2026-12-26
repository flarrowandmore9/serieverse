import { FUNCTIONS_URL, SUPABASE_ANON_KEY, supabase } from '@/lib/supabase';
import { fetchTrailer, findTmdbId } from '@/lib/tmdb';
import type { Show } from '@/lib/types';

export type SerieTrailer = Pick<Show, 'title' | 'premiered' | 'imdb_id' | 'tmdb_id' | 'trailer_key' | 'trailer_lang'> & { id: number };

export type ResultadoTrailer =
  | { tipo: 'ver'; key: string; lang: string }
  /** El tráiler existe, pero YouTube no deja verlo fuera de su web. */
  | { tipo: 'bloqueado'; key: string }
  | { tipo: 'sin_oficial' }
  | { tipo: 'sin_conexion' };

/**
 * Busca el tráiler oficial y lo deja guardado en la serie (lo hace el servidor: TMDB y, si no,
 * el canal de YouTube de la cadena o plataforma). «fallida» es un vídeo que no se ha podido ver.
 */
export async function buscarTrailer(show: SerieTrailer, fallida?: string): Promise<ResultadoTrailer> {
  let red = true;
  try {
    const r = await fetch(`${FUNCTIONS_URL}/trailer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify({ showId: show.id, fallida }),
      signal: AbortSignal.timeout?.(15000),
    });
    if (r.ok) {
      const d = (await r.json()) as { key: string | null; lang?: string; externo?: string | null };
      if (d.key) return { tipo: 'ver', key: d.key, lang: d.lang ?? '' };
      return d.externo ? { tipo: 'bloqueado', key: d.externo } : { tipo: 'sin_oficial' };
    }
  } catch {
    red = navigator.onLine;
  }
  // El servidor no contesta: se mira en TMDB directamente.
  try {
    const id = await findTmdbId(show);
    const t = id ? await fetchTrailer(id) : null;
    if (t && t.key !== fallida) {
      // Solo la administradora puede guardar desde la app; para el resto no hace nada.
      if (!show.trailer_key) void supabase.from('shows').update({ trailer_key: t.key, trailer_lang: t.lang }).eq('id', show.id).then(() => undefined);
      return { tipo: 'ver', key: t.key, lang: t.lang ?? '' };
    }
  } catch {
    red = false;
  }
  if (fallida) return { tipo: 'bloqueado', key: fallida };
  return red ? { tipo: 'sin_oficial' } : { tipo: 'sin_conexion' };
}
