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
  const blockedTypes = new Set([
    'movie',
    'reality',
    'talk show',
    'talk',
    'news',
    'game show',
    'variety',
    'sports',
  ]);
  if (
    blockedTypes.has(rawType) ||
    (rawType && rawType !== 'scripted' && rawType !== 'animation' && rawType !== 'documentary')
  ) {
    return false;
  }

  const genresLower = foldText(String(item.genres ?? ''));
  const blockedWords = [
    'movie',
    'film',
    'pelicula',
    'reality',
    'talk show',
    'entrevista',
    'noticias',
    'news',
    'game show',
    'concurso',
    'cocina',
    'viajes',
    'deporte',
  ];
  if (blockedWords.some((word) => genresLower.includes(word) || normalizedTitle.includes(word))) {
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

// Los géneros llegan en inglés (TVMaze) o en español (TMDB): se buscan los dos.
const GENRE_SYNONYMS: Record<string, string[]> = {
  Drama: ['Drama'],
  Comedy: ['Comedy', 'Comedia'],
  Crime: ['Crime', 'Crimen'],
  Thriller: ['Thriller', 'Suspense'],
  Mystery: ['Mystery', 'Misterio'],
  'Science-Fiction': ['Science-Fiction', 'Ciencia ficción', 'Sci-Fi'],
  Fantasy: ['Fantasy', 'Fantasía'],
  Horror: ['Horror', 'Terror'],
  Action: ['Action', 'Acción'],
  Adventure: ['Adventure', 'Aventura'],
  Romance: ['Romance'],
  Anime: ['Anime', 'Animación'],
  Family: ['Family', 'Familia'],
  Medical: ['Medical', 'Médic'],
  Legal: ['Legal'],
  Supernatural: ['Supernatural', 'Sobrenatural'],
  Espionage: ['Espionage', 'Espionaje'],
  War: ['War', 'Bélica', 'Guerra'],
  History: ['History', 'Historia'],
  Children: ['Children', 'Kids', 'Infantil'],
  Sports: ['Sports', 'Deporte'],
  Music: ['Music', 'Música'],
  Nature: ['Nature', 'Naturaleza', 'Documental'],
};

/** Igual que sv_fold en la base de datos: sin tildes y en minúsculas. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd').toLowerCase();
}

export async function fetchCatalog({ search, genre, sort }: CatalogQuery, limit: number, offset = 0): Promise<ShowListItem[]> {
  let query = supabase.from('shows').select(LIST_COLUMNS).or('tv_type.is.null,tv_type.neq.movie');
  const term = search.trim();
  if (term) query = query.ilike('title_search', `%${escapeLike(foldText(term))}%`);
  if (genre) {
    const words = GENRE_SYNONYMS[genre] ?? [genre];
    query = query.or(words.map((w) => `genres.ilike.*${w.replace(/[,()*]/g, '')}*`).join(','));
  }

  if (sort === 'recent') query = query.order('created_at', { ascending: false });
  else if (sort === 'visited') query = query.order('views_count', { ascending: false });
  else if (sort === 'popular') query = query.order('rating', { ascending: false, nullsFirst: false });

  const { data, error } = await query.order('title').order('id').range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);

  return ((data ?? []) as ShowListItem[]).filter((item) => isTvSeriesOnly(item));
}

/** Un solo episodio por serie, temporada y número (los repetidos de TVMaze o añadidos a mano). */
export function dedupeEpisodes<T extends { tvmaze_episode_id: number; season: number; number: number; show?: { id: number } }>(list: T[], showKey = false): T[] {
  const best = new Map<string, T>();
  for (const ep of list) {
    const key = `${showKey ? ep.show?.id : ''}-${ep.season}-${ep.number}`;
    const prev = best.get(key);
    if (!prev) { best.set(key, ep); continue; }
    // TVMaze primero, después TMDB y por último la copia manual. A igualdad, la que tenga sinopsis.
    const rank = (e: T) =>
      (e.tvmaze_episode_id > 0 ? 4 : e.tvmaze_episode_id <= -1000000000 ? 2 : 0) +
      ((e as { overview?: string | null }).overview ? 1 : 0);
    if (rank(ep) > rank(prev)) best.set(key, ep);
  }
  return list.filter((ep) => best.get(`${showKey ? ep.show?.id : ''}-${ep.season}-${ep.number}`) === ep);
}

export async function countShowsByNames(names: string[]): Promise<number> {
  const quoted = names.map((n) => `"${n.replace(/"/g, '')}"`).join(',');
  const { count, error } = await supabase
    .from('shows')
    .select('id', { count: 'exact', head: true })
    .or(`network_name.in.(${quoted}),us_platforms.ov.{${quoted}},es_platforms.ov.{${quoted}}`)
    .or('tv_type.is.null,tv_type.neq.movie');
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Series de una cadena o plataforma, filtradas en la base de datos (antes solo miraba las 2.000 primeras). */
export async function fetchShowsByNames(names: string[], offset: number, limit: number): Promise<ShowListItem[]> {
  const quoted = names.map((n) => `"${n.replace(/"/g, '')}"`).join(',');
  const { data, error } = await supabase
    .from('shows')
    .select(LIST_COLUMNS)
    .or(`network_name.in.(${quoted}),us_platforms.ov.{${quoted}},es_platforms.ov.{${quoted}}`)
    .or('tv_type.is.null,tv_type.neq.movie')
    .order('premiered', { ascending: false, nullsFirst: false })
    .order('id')
    .range(offset, offset + limit - 1);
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

export async function fetchEpisodes(showId: number): Promise<Episode[]> {
  try {
    const { data, error } = await supabase
      .from('episodes')
      .select('tvmaze_episode_id, season, number, name, airdate, runtime, episode_type, role_override, special_tag, overview, overview_lang, name_es')
      .eq('show_id', showId)
      .order('season')
      .order('number');
    if (error) throw new Error(error.message);
    if (data && data.length > 0) return dedupeEpisodes(data as Episode[]);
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
  const { data, error } = await supabase.from('shows').select('us_platforms, es_platforms, title, genres, tv_type');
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

/** Repite una consulta que falla una vez (cortes puntuales mientras la sincronización escribe). */
async function withRetry<T extends { error: unknown }>(run: () => PromiseLike<T>, tries = 3): Promise<T> {
  let result = await run();
  for (let attempt = 1; attempt < tries && result.error; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    result = await run();
  }
  return result;
}

export async function fetchCalendarEpisodes(start: string, end: string): Promise<CalendarEpisodeWithSpain[]> {
  // La base de datos entrega como mucho 1.000 filas por consulta: se piden por páginas.
  const data: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error } = await withRetry(() =>
      supabase
        .from('episodes')
        .select(
          'tvmaze_episode_id, season, number, name, name_es, airdate, runtime, role_override, special_tag, show:shows!inner(id, title, poster_url, tv_status, genres, tv_type, network_name)',
        )
        .gte('airdate', start)
        .lte('airdate', end)
        .order('airdate')
        .order('tvmaze_episode_id')
        .range(from, from + 999),
    );
    if (error) throw new Error(error.message);
    data.push(...(page ?? []));
    if (!page || page.length < 1000) break;
  }
  const episodes = dedupeEpisodes(
    ((data ?? []) as unknown as (Omit<CalendarEpisode, 'role'> & { show?: any })[]).filter((ep) => isTvSeriesOnly(ep.show)),
    true,
  );
  if (episodes.length === 0) return [];

  // Por bloques: una lista enorme de identificadores no cabe en una sola dirección web.
  const ids = episodes.map((episode) => episode.tvmaze_episode_id);
  const roleRows: { tvmaze_episode_id: number; episode_role: EpisodeRole }[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data: roles, error: roleError } = await withRetry(() =>
      supabase.from('episode_roles').select('tvmaze_episode_id, episode_role').in('tvmaze_episode_id', ids.slice(i, i + 300)),
    );
    if (roleError) throw new Error(roleError.message);
    roleRows.push(...((roles ?? []) as typeof roleRows));
  }
  const roleById = new Map(roleRows.map((row) => [row.tvmaze_episode_id, row.episode_role]));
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
// Qué series de una lista de TMDB están en el catálogo (para la ficha de un actor).
export async function fetchShowsByTmdbIds(ids: number[]): Promise<Map<number, { id: number; title: string; poster_url: string | null }>> {
  const out = new Map<number, { id: number; title: string; poster_url: string | null }>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from('shows')
      .select('id, title, poster_url, tmdb_id')
      .in('tmdb_id', ids.slice(i, i + 150));
    if (error) throw error;
    for (const s of data ?? []) if (s.tmdb_id) out.set(s.tmdb_id, { id: s.id, title: s.title, poster_url: s.poster_url });
  }
  return out;
}
