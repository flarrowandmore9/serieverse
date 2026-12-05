import { supabase } from '@/lib/supabase';
import type { CalendarEpisode, Episode, EpisodeRole, Show, ShowListItem, SpecialTag } from '@/lib/types';
import { normalizeList, normalizePlatformOrNetwork } from '@/lib/platforms';

const LIST_COLUMNS =
  'id, tvmaze_id, title, poster_url, synopsis_es, genres, tv_status, premiered, rating, imdb_id, network_name, us_platforms, es_platforms';

export type CatalogSort = 'all' | 'popular' | 'recent' | 'visited';

export type CatalogQuery = {
  search: string;
  genre: string;
  sort: CatalogSort;
};

export type ExtendedEpisodeRole = EpisodeRole | 'spain_premiere';

export type CalendarEpisodeWithSpain = Omit<CalendarEpisode, 'role'> & {
  role: ExtendedEpisodeRole;
  isSpainPremiere?: boolean;
};

const BLOCKED_MOVIE_TITLES = new Set([
  'a traves de mi ventana',
  'a través de mi ventana',
  'culpa tuya',
  'culpa mia',
  'culpa mía',
  'culpa nuestra',
]);

export function isTvSeriesOnly(item: any): boolean {
  if (!item) return false;

  const normalizedTitle = String(item.title ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (BLOCKED_MOVIE_TITLES.has(normalizedTitle)) {
    return false;
  }

  const rawType = String(item.tv_type ?? 'scripted').trim().toLowerCase();
  if (rawType && rawType !== 'scripted' && rawType !== 'animation' && rawType !== 'documentary') {
    return false;
  }

  const genresLower = String(item.genres ?? '').toLowerCase();
  if (
    genresLower.includes('movie') ||
    genresLower.includes('film') ||
    genresLower.includes('película') ||
    genresLower.includes('pelicula')
  ) {
    return false;
  }

  return true;
}

export function isEpisodeSpainPremiere(tvmazeEpisodeId: number, roleOverride?: string | null): boolean {
  if (roleOverride === 'spain_premiere') return true;
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(`serieverse_es_premiere_${tvmazeEpisodeId}`) === '1';
  } catch {
    return false;
  }
}

export function setEpisodeSpainPremiere(tvmazeEpisodeId: number, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      localStorage.setItem(`serieverse_es_premiere_${tvmazeEpisodeId}`, '1');
    } else {
      localStorage.removeItem(`serieverse_es_premiere_${tvmazeEpisodeId}`);
    }
  } catch {
    // Ignorar errores de localStorage
  }
}

export function matchesNetworkOrPlatform(show: ShowListItem, selectedFilter: string): boolean {
  if (!isTvSeriesOnly(show)) return false;
  if (!selectedFilter || selectedFilter === 'all') return true;

  const target = normalizePlatformOrNetwork(selectedFilter) ?? selectedFilter.trim();
  const showNetwork = normalizePlatformOrNetwork(show.network_name);
  const usList = normalizeList(show.us_platforms);
  const esList = normalizeList(show.es_platforms);

  return (
    showNetwork === target ||
    usList.includes(target) ||
    esList.includes(target)
  );
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export async function fetchCatalog({ search, genre, sort }: CatalogQuery, limit: number): Promise<ShowListItem[]> {
  let query = supabase.from('shows').select(LIST_COLUMNS);
  const term = search.trim();
  if (term) query = query.ilike('title', `%${escapeLike(term)}%`);
  if (genre) query = query.ilike('genres', `%${escapeLike(genre)}%`);

  if (sort === 'recent') query = query.order('created_at', { ascending: false });
  else if (sort === 'visited') query = query.order('views_count', { ascending: false });
  else if (sort === 'popular') query = query.order('rating', { ascending: false, nullsFirst: false });

  const { data, error } = await query.order('title').limit(limit);
  if (error) throw new Error(error.message);

  return ((data ?? []) as ShowListItem[]).filter((item) => isTvSeriesOnly(item));
}

export async function registerShowView(showId: number): Promise<void> {
  const { error } = await supabase.rpc('register_show_view', { p_show_id: showId });
  if (error) throw new Error(error.message);
}

export async function fetchShow(showId: number): Promise<Show | null> {
  const { data, error } = await supabase.from('shows').select('*').eq('id', showId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Show | null;
}

const EPISODE_COLUMNS = 'tvmaze_episode_id, season, number, name, airdate, runtime, episode_type, role_override, special_tag';

async function queryEpisodes(showId: number, columns: string) {
  return supabase.from('episodes').select(columns).eq('show_id', showId).order('season').order('number');
}

export async function fetchEpisodes(showId: number): Promise<Episode[]> {
  try {
    // Con sinopsis; si la columna aún no existe en la base de datos, se piden sin ella.
    let { data, error } = await queryEpisodes(showId, `${EPISODE_COLUMNS}, overview_es`);
    if (error) ({ data, error } = await queryEpisodes(showId, EPISODE_COLUMNS));
    if (error) throw new Error(error.message);
    if (data && data.length > 0) return data as unknown as Episode[];
  } catch {
    // Continúa al respaldo local si existe
  }

  try {
    const raw = localStorage.getItem(`serieverse_synced_episodes_${showId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as Episode[];
    }
  } catch {
    // Ignorar errores de parseo
  }

  return [];
}

export async function fetchShowsForPlatform(platforms: string[], scope: 'us' | 'es'): Promise<ShowListItem[]> {
  if (!platforms || platforms.length === 0) return [];

  const loweredTargets = platforms
    .flatMap((n) => n.split(','))
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);

  if (loweredTargets.length === 0) return [];

  const { data, error } = await supabase
    .from('shows')
    .select(LIST_COLUMNS)
    .order('title')
    .limit(2000);
  if (error) throw new Error(error.message);

  const allShows = ((data ?? []) as ShowListItem[]).filter((show) => isTvSeriesOnly(show));

  return allShows.filter((show) => {
    const net = (show.network_name ?? '').toLowerCase();
    const regionPlatforms =
      scope === 'es'
        ? (Array.isArray(show.es_platforms) ? show.es_platforms : [])
        : (Array.isArray(show.us_platforms) ? show.us_platforms : []);
    const fallbackPlatforms =
      scope === 'es'
        ? (Array.isArray(show.us_platforms) ? show.us_platforms : [])
        : (Array.isArray(show.es_platforms) ? show.es_platforms : []);

    const matchesNetwork = loweredTargets.some(
      (target) => net === target || net.includes(target),
    );
    const matchesRegionPlatform = regionPlatforms.some((plat) => {
      const p = String(plat ?? '').toLowerCase();
      return loweredTargets.some((target) => p === target || p.includes(target));
    });
    const matchesFallbackPlatform = fallbackPlatforms.some((plat) => {
      const p = String(plat ?? '').toLowerCase();
      return loweredTargets.some((target) => p === target || p.includes(target));
    });

    return matchesNetwork || matchesRegionPlatform || matchesFallbackPlatform;
  });
}

export async function fetchPlatformOptions(): Promise<{ us: string[]; es: string[] }> {
  const { data, error } = await supabase.from('shows').select('us_platforms, es_platforms, title, genres');
  if (error) throw new Error(error.message);

  const us = new Set<string>();
  const es = new Set<string>();
  for (const row of (data ?? []) as any[]) {
    if (!isTvSeriesOnly(row)) continue;
    (row.us_platforms ?? []).forEach((name: string) => us.add(name));
    (row.es_platforms ?? []).forEach((name: string) => es.add(name));
  }
  return {
    us: [...us].sort((a, b) => a.localeCompare(b, 'es')),
    es: [...es].sort((a, b) => a.localeCompare(b, 'es')),
  };
}

export async function fetchCalendarEpisodes(start: string, end: string): Promise<CalendarEpisodeWithSpain[]> {
  const { data, error } = await supabase
    .from('episodes')
    .select(
      'tvmaze_episode_id, season, number, name, airdate, runtime, role_override, special_tag, show:shows!inner(id, title, poster_url, tv_status, genres)',
    )
    .gte('airdate', start)
    .lte('airdate', end)
    .order('airdate')
    .order('season')
    .order('number');
  if (error) throw new Error(error.message);
  const episodes = ((data ?? []) as unknown as (Omit<CalendarEpisode, 'role'> & { show?: any })[]).filter((ep) =>
    isTvSeriesOnly(ep.show),
  );
  if (episodes.length === 0) return [];

  const { data: roles, error: roleError } = await supabase
    .from('episode_roles')
    .select('tvmaze_episode_id, episode_role')
    .in(
      'tvmaze_episode_id',
      episodes.map((episode) => episode.tvmaze_episode_id),
    );
  if (roleError) throw new Error(roleError.message);

  const roleById = new Map(
    ((roles ?? []) as { tvmaze_episode_id: number; episode_role: EpisodeRole }[]).map((row) => [row.tvmaze_episode_id, row.episode_role]),
  );
  return episodes.map((episode) => {
    const esPremiere = isEpisodeSpainPremiere(episode.tvmaze_episode_id, episode.role_override);
    const resolvedRole: ExtendedEpisodeRole = esPremiere
      ? 'spain_premiere'
      : (roleById.get(episode.tvmaze_episode_id) ?? 'regular');
    return {
      ...episode,
      role: resolvedRole,
      isSpainPremiere: esPremiere,
    };
  });
}

export const SPECIAL_TAG_LABELS: Record<NonNullable<SpecialTag>, string> = {
  crossover: 'Crossover',
  halloween: 'Halloween',
  christmas: 'Navidad',
  special: 'Especial',
};

export const SPECIAL_TAG_STYLES: Record<NonNullable<SpecialTag>, string> = {
  crossover: 'mt-1 ml-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-indigo-100 text-neutral-800 dark:bg-indigo-900/60 dark:text-indigo-100',
  halloween: 'mt-1 ml-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-zinc-100 text-neutral-800 dark:bg-zinc-900/60 dark:text-black-100',
  christmas: 'mt-1 ml-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-100',
  special: 'mt-1 ml-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-sky-100 text-teal-800 dark:bg-sky-900/60 dark:text-teal-100',
};