import { supabase } from '@/lib/supabase';
import type { Episode } from '@/lib/types';

const CHUNK = 200;

export async function fetchWatchedIds(showId: number): Promise<number[]> {
  const { data, error } = await supabase
    .from('user_watched_episodes')
    .select('episode_id')
    .eq('show_id', showId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => Number(row.episode_id));
}

export async function addWatched(userId: string, showId: number, episodeIds: number[]): Promise<void> {
  for (let i = 0; i < episodeIds.length; i += CHUNK) {
    const rows = episodeIds.slice(i, i + CHUNK).map((episode_id) => ({
      user_id: userId,
      show_id: showId,
      episode_id,
    }));
    const { error } = await supabase
      .from('user_watched_episodes')
      .upsert(rows, { onConflict: 'user_id,episode_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
}

export async function removeWatched(showId: number, episodeIds: number[]): Promise<void> {
  for (let i = 0; i < episodeIds.length; i += CHUNK) {
    const { error } = await supabase
      .from('user_watched_episodes')
      .delete()
      .eq('show_id', showId)
      .in('episode_id', episodeIds.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
  }
}

/** Un episodio solo se puede marcar como visto cuando ya se ha emitido. */
export function hasAired(episode: Pick<Episode, 'airdate'>, today: string): boolean {
  return Boolean(episode.airdate) && episode.airdate <= today;
}

export type WatchedStats = {
  /** Episodios ya emitidos (los que se pueden marcar). */
  aired: number;
  /** Cuántos de esos están vistos. */
  watched: number;
  /** Todos los emitidos están vistos (y hay al menos uno). */
  complete: boolean;
};

export function getWatchedStats(
  episodes: Pick<Episode, 'tvmaze_episode_id' | 'airdate'>[],
  isWatched: (episodeId: number) => boolean,
  today: string,
): WatchedStats {
  let aired = 0;
  let watched = 0;
  for (const episode of episodes) {
    if (!hasAired(episode, today)) continue;
    aired += 1;
    if (isWatched(episode.tvmaze_episode_id)) watched += 1;
  }
  return { aired, watched, complete: aired > 0 && watched === aired };
}
