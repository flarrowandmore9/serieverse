import { pickBestTrailer, youtubeSearchUrl } from '@/lib/trailerPick';

export { youtubeSearchUrl };

type TrailerSource = {
  title: string;
  trailer_url?: string | null;
  tmdb_id?: number | null;
  imdb_id?: string | null;
};

const cache = new Map<string, string | null>();

async function resolveTmdbId(show: TrailerSource, apiKey: string): Promise<number | null> {
  if (show.tmdb_id) return Number(show.tmdb_id);

  const ref = String(show.imdb_id ?? '').trim();
  if (/^\d+$/.test(ref)) return Number(ref); // ID de TMDB guardado en el campo antiguo
  if (/^tt\d+$/.test(ref)) {
    const res = await fetch(
      `https://api.themoviedb.org/3/find/${ref}?api_key=${apiKey}&external_source=imdb_id`,
    );
    if (!res.ok) return null;
    const data = await res.json();
    const id = data?.tv_results?.[0]?.id;
    return id ? Number(id) : null;
  }
  return null;
}

/**
 * Busca el tráiler oficial de una serie. Usa el guardado en la base de datos y,
 * si todavía no existe, lo pide a TMDB. Devuelve null si no hay ninguno.
 */
export async function findTrailerUrl(show: TrailerSource): Promise<string | null> {
  if (show.trailer_url) return show.trailer_url;

  const cacheKey = `${show.tmdb_id ?? ''}|${show.imdb_id ?? ''}|${show.title}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;

  const apiKey = import.meta.env.VITE_TMDB_API_KEY;
  if (!apiKey) return null;

  try {
    const tmdbId = await resolveTmdbId(show, apiKey);
    if (!tmdbId) {
      cache.set(cacheKey, null);
      return null;
    }
    const res = await fetch(
      `https://api.themoviedb.org/3/tv/${tmdbId}/videos?api_key=${apiKey}&language=es-ES&include_video_language=es,en,null`,
    );
    if (!res.ok) return null;
    const data = await res.json();
    const url = pickBestTrailer(data?.results);
    cache.set(cacheKey, url);
    return url;
  } catch {
    return null;
  }
}
