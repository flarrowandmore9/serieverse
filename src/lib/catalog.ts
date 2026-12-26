import { supabase } from '@/lib/supabase';
import type { CalendarEpisode, Episode, EpisodeRole, Show, ShowListItem, SpecialTag } from '@/lib/types';
import { normalizeList, normalizePlatformOrNetwork } from '@/lib/platforms';
import { monthBounds } from '@/lib/format';

// Solo series: fuera películas y programas de televisión (concursos, realities, entrevistas…).
export const SOLO_SERIES = 'tv_type.is.null,tv_type.in.(scripted,animation,documentary)';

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

export async function fetchCatalog(
  { search, genre, sort }: CatalogQuery,
  limit: number,
  offset = 0,
  /** Para la administración: incluye también los programas (no las películas). */
  conProgramas = false,
): Promise<ShowListItem[]> {
  let query = supabase
    .from('shows')
    .select(conProgramas ? `${LIST_COLUMNS}, tv_type` : LIST_COLUMNS)
    .or(conProgramas ? 'tv_type.is.null,tv_type.neq.movie' : SOLO_SERIES);
  const term = search.trim();
  if (term) query = query.ilike('titles_search', `%${escapeLike(foldText(term))}%`);
  if (genre) {
    const words = GENRE_SYNONYMS[genre] ?? [genre];
    query = query.or(words.map((w) => `genres.ilike.*${w.replace(/[,()*]/g, '')}*`).join(','));
  }

  if (sort === 'recent') query = query.order('created_at', { ascending: false });
  else if (sort === 'visited') query = query.order('views_count', { ascending: false });
  else if (sort === 'popular') query = query.order('rating', { ascending: false, nullsFirst: false });

  const { data, error } = await query.order('title').order('id').range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);

  const lista = (data ?? []) as unknown as ShowListItem[];
  return conProgramas ? lista : lista.filter((item) => isTvSeriesOnly(item));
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
    .or(SOLO_SERIES);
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
    .or(SOLO_SERIES)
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
  let fallo: Error | null = null;
  try {
    // De 1.000 en 1.000: las series diarias pasan de ese número y se quedaban cortadas.
    const pagina = (desde: number) =>
      supabase
        .from('episodes')
        .select('tvmaze_episode_id, season, number, name, airdate, runtime, episode_type, role_override, special_tag, overview, overview_lang, name_es')
        .eq('show_id', showId)
        .order('season')
        .order('number')
        .order('tvmaze_episode_id')
        .range(desde, desde + 999);
    const todos: Episode[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await pagina(desde);
      if (error) throw new Error(error.message);
      todos.push(...((data ?? []) as Episode[]));
      if ((data ?? []).length < 1000) break;
    }
    if (todos.length > 0) return dedupeEpisodes(todos);
  } catch (e) {
    fallo = e as Error;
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

  // Sin red no se dice «no hay episodios»: se avisa y se puede reintentar.
  if (fallo) throw fallo;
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
    .or(SOLO_SERIES)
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

/** Repite una consulta que falla una vez (cortes puntuales mientras la sincronización escribe). */
async function withRetry<T extends { error: unknown }>(run: () => PromiseLike<T>, tries = 3): Promise<T> {
  let result = await run();
  for (let attempt = 1; attempt < tries && result.error; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    result = await run();
  }
  return result;
}

type FilaCalendario = {
  tvmaze_episode_id: number;
  season: number;
  number: number;
  name: string | null;
  name_es: string | null;
  airdate: string;
  runtime: number | null;
  role_override: string | null;
  special_tag: string | null;
  show_id: number;
  title: string;
  poster_url: string | null;
  tv_status: string | null;
  genres: string | null;
  tv_type: string | null;
  network_name: string | null;
  episode_role: EpisodeRole | null;
};

// Meses ya pedidos en esta sesión (5 minutos): volver a un mes o pasar al siguiente es inmediato.
const CACHE_CALENDARIO = 5 * 60 * 1000;
const mesesPedidos = new Map<string, { hora: number; filas: Promise<FilaCalendario[]> }>();

async function pedirMes(start: string, end: string): Promise<FilaCalendario[]> {
  // Una sola llamada a la base de datos calcula el mes entero con el papel de cada episodio.
  const filas: FilaCalendario[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await withRetry(() =>
      supabase.rpc('calendario_mes', { p_desde: start, p_hasta: end }).range(from, from + 999),
    );
    if (error) throw new Error((error as { message?: string }).message ?? 'Error del calendario');
    const pagina = (data ?? []) as FilaCalendario[];
    filas.push(...pagina);
    if (pagina.length < 1000) break;
  }
  return filas;
}

function filasDelMes(start: string, end: string, fresco = false): Promise<FilaCalendario[]> {
  const clave = `${start}|${end}`;
  const guardado = mesesPedidos.get(clave);
  if (!fresco && guardado && Date.now() - guardado.hora < CACHE_CALENDARIO) return guardado.filas;
  const filas = pedirMes(start, end);
  mesesPedidos.set(clave, { hora: Date.now(), filas });
  filas.catch(() => mesesPedidos.delete(clave));
  return filas;
}

/** Tras añadir, cambiar o borrar un episodio, el calendario vuelve a pedir los meses. */
export function olvidarCalendario(): void {
  mesesPedidos.clear();
}

/** Pide un mes por adelantado, sin esperar (el anterior y el siguiente al que se está viendo). */
export function precargarCalendario(start: string, end: string): void {
  filasDelMes(start, end).catch(() => undefined);
}

export async function fetchCalendarEpisodes(start: string, end: string, fresco = false): Promise<CalendarEpisodeWithSpain[]> {
  const filas = await filasDelMes(start, end, fresco);
  const conSerie = filas.map((f) => ({
    tvmaze_episode_id: f.tvmaze_episode_id,
    season: f.season,
    number: f.number,
    name: f.name,
    name_es: f.name_es,
    airdate: f.airdate,
    runtime: f.runtime,
    role_override: f.role_override,
    special_tag: f.special_tag,
    episode_role: f.episode_role,
    show: {
      id: f.show_id,
      title: f.title,
      poster_url: f.poster_url,
      tv_status: f.tv_status,
      genres: f.genres,
      tv_type: f.tv_type,
      network_name: f.network_name,
    },
  }));
  const episodes = dedupeEpisodes(
    (conSerie as unknown as (Omit<CalendarEpisode, 'role'> & { show?: any; episode_role: EpisodeRole | null })[]).filter((ep) =>
      isTvSeriesOnly(ep.show),
    ),
    true,
  );
  return episodes.map(({ episode_role, ...episode }) => {
    const esPremiere = isEpisodeSpainPremiere(episode.tvmaze_episode_id, episode.role_override);
    const resolvedRole: ExtendedEpisodeRole = esPremiere ? 'spain_premiere' : (episode_role ?? 'regular');
    return {
      ...episode,
      role: resolvedRole,
      isSpainPremiere: esPremiere,
    };
  });
}

/** Meses que toca un tramo de días (una semana puede caer entre dos). */
function mesesDelTramo(start: string, end: string): { start: string; end: string }[] {
  const [y1, m1] = start.split('-').map(Number);
  const [y2, m2] = end.split('-').map(Number);
  const meses: { start: string; end: string }[] = [];
  let y = y1;
  let m = m1 - 1;
  while (y < y2 || (y === y2 && m <= m2 - 1)) {
    meses.push(monthBounds(y, m));
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return meses;
}

/** Episodios entre dos días cualesquiera, a partir de los meses ya pedidos (comparten la caché). */
export async function fetchCalendarRange(start: string, end: string, fresco = false): Promise<CalendarEpisodeWithSpain[]> {
  const partes = await Promise.all(mesesDelTramo(start, end).map((m) => fetchCalendarEpisodes(m.start, m.end, fresco)));
  return partes.flat().filter((e) => e.airdate && e.airdate >= start && e.airdate <= end);
}

/** Pide por adelantado los meses de un tramo. */
export function precargarTramo(start: string, end: string): void {
  mesesDelTramo(start, end).forEach((m) => precargarCalendario(m.start, m.end));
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
      .or(SOLO_SERIES)
      .in('tmdb_id', ids.slice(i, i + 150));
    if (error) throw error;
    for (const s of data ?? []) if (s.tmdb_id) out.set(s.tmdb_id, { id: s.id, title: s.title, poster_url: s.poster_url });
  }
  return out;
}
