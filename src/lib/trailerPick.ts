/**
 * Elección del mejor tráiler entre los vídeos que devuelve TMDB.
 * Archivo puro (sin fetch ni import.meta) para poder usarlo tanto en la app
 * como en la función de sincronización de Supabase.
 */

export type TmdbVideo = {
  key?: string | null;
  site?: string | null;
  type?: string | null;
  official?: boolean | null;
  iso_639_1?: string | null;
  published_at?: string | null;
};

export function youtubeWatchUrl(key: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
}

export function youtubeSearchUrl(title: string): string {
  const query = `${title} serie tráiler oficial`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

function score(video: TmdbVideo): number {
  if (video.site !== 'YouTube' || !video.key) return -1;
  let points: number;
  if (video.type === 'Trailer') points = 100;
  else if (video.type === 'Teaser') points = 40;
  else return -1; // Clips, Featurettes, Behind the Scenes... no son tráileres
  if (video.official) points += 20;
  if (video.iso_639_1 === 'es') points += 10; // tráiler en español si existe
  return points;
}

/**
 * Devuelve el enlace de YouTube del mejor tráiler: oficial antes que no oficial,
 * "Trailer" antes que "Teaser", español antes que otros idiomas y, a igualdad, el más reciente.
 */
export function pickBestTrailer(videos: TmdbVideo[] | null | undefined): string | null {
  if (!Array.isArray(videos)) return null;
  let best: { video: TmdbVideo; points: number } | null = null;
  for (const video of videos) {
    const points = score(video);
    if (points < 0) continue;
    if (
      !best ||
      points > best.points ||
      (points === best.points && String(video.published_at ?? '') > String(best.video.published_at ?? ''))
    ) {
      best = { video, points };
    }
  }
  return best ? youtubeWatchUrl(best.video.key as string) : null;
}
