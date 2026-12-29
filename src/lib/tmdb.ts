// Consultas directas a TMDB desde la app, solo como respaldo cuando la base de datos
// todavía no tiene un dato (tráiler o sinopsis de episodios). Se guardan en memoria.
// La clave pública de TMDB va también aquí por si el .env no la trae (Bolt puede rehacer el .env).
export const TMDB_KEY = (import.meta.env.VITE_TMDB_API_KEY as string | undefined) || '3eeadab955508c81ba72683b0eaeb3bf';
const KEY = TMDB_KEY;
const cache = new Map<string, Promise<any>>();

function get(path: string, params: Record<string, string> = {}): Promise<any> {
  if (!KEY) return Promise.resolve(null);
  const qs = new URLSearchParams({ api_key: KEY, language: 'es-ES', ...params });
  const url = `https://api.themoviedb.org/3${path}?${qs}`;
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return cache.get(url)!;
}

export async function findTmdbId(show: { tmdb_id?: number | null; imdb_id?: string | null; title: string; premiered?: string | null }): Promise<number | null> {
  if (show.tmdb_id) return show.tmdb_id;
  if (show.imdb_id) {
    const r = await get(`/find/${show.imdb_id}`, { external_source: 'imdb_id' });
    if (r?.tv_results?.[0]?.id) return r.tv_results[0].id;
  }
  const year = (show.premiered ?? '').slice(0, 4);
  const r = await get('/search/tv', { query: show.title, ...(year ? { first_air_date_year: year } : {}) });
  return r?.results?.[0]?.id ?? null;
}

export type Trailer = { key: string; name: string; lang: string };

export async function fetchTrailer(tmdbId: number): Promise<Trailer | null> {
  const r = await get(`/tv/${tmdbId}/videos`, { include_video_language: 'es,en,null' });
  const list = ((r?.results ?? []) as any[]).filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'));
  if (!list.length) return null;
  const score = (v: any) => (v.iso_639_1 === 'es' ? 100 : v.iso_639_1 === 'en' ? 50 : 0) + (v.type === 'Trailer' ? 20 : 0) + (v.official ? 10 : 0);
  list.sort((a, b) => score(b) - score(a));
  return { key: list[0].key, name: list[0].name, lang: list[0].iso_639_1 };
}

export type Synopsis = { text: string; lang: 'es' | 'en' };

/** Sinopsis de una temporada: en español y, si falta, en inglés. Número de episodio → texto. */
export async function fetchSeasonOverviews(tmdbId: number, season: number): Promise<Map<number, Synopsis>> {
  const map = new Map<number, Synopsis>();
  const es = await get(`/tv/${tmdbId}/season/${season}`);
  for (const ep of es?.episodes ?? []) if (ep.overview?.trim()) map.set(ep.episode_number, { text: ep.overview.trim(), lang: 'es' });
  const total = (es?.episodes ?? []).length;
  if (total === 0 || map.size < total) {
    const en = await get(`/tv/${tmdbId}/season/${season}`, { language: 'en-US' });
    for (const ep of en?.episodes ?? []) {
      if (!map.has(ep.episode_number) && ep.overview?.trim()) map.set(ep.episode_number, { text: ep.overview.trim(), lang: 'en' });
    }
  }
  return map;
}

const tvmazeCache = new Map<number, Promise<Map<string, Synopsis>>>();

/** Resúmenes de TVMaze (en inglés) de todos los episodios: «temporada-episodio» → texto. */
export function fetchTvmazeSummaries(tvmazeId: number): Promise<Map<string, Synopsis>> {
  if (!tvmazeCache.has(tvmazeId)) {
    tvmazeCache.set(
      tvmazeId,
      fetch(`https://api.tvmaze.com/shows/${tvmazeId}/episodes?specials=1`)
        .then((r) => (r.ok ? r.json() : []))
        .then((list: any[]) => {
          const map = new Map<string, Synopsis>();
          for (const ep of list ?? []) {
            const text = String(ep.summary ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
            if (text && ep.season != null && ep.number != null) map.set(`${ep.season}-${ep.number}`, { text, lang: 'en' });
          }
          return map;
        })
        .catch(() => new Map()),
    );
  }
  return tvmazeCache.get(tvmazeId)!;
}

// ---- Actores: series en las que trabaja o ha trabajado ----
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// Tertulias, informativos y realities no cuentan como «series en las que trabaja».
const NO_SERIE = new Set([10763, 10764, 10767]);

const latino = (s: string | null | undefined): s is string => !!s && /[a-z]/i.test(s);

export type PersonaSerie = {
  tmdbId: number;
  title: string;
  poster: string | null;
  character: string;
  year: string;
  episodes: number;
};
export type Persona = { id: number; name: string; photo: string | null; series: PersonaSerie[] };

async function personId(actor: string, showTmdbId: number | null): Promise<number | null> {
  const name = fold(actor);
  if (showTmdbId) {
    const credits = await get(`/tv/${showTmdbId}/aggregate_credits`);
    const hit = (credits?.cast ?? []).find((c: any) => fold(c.name ?? '') === name || fold(c.original_name ?? '') === name);
    if (hit?.id) return hit.id;
  }
  const r = await get('/search/person', { query: actor });
  const list: any[] = r?.results ?? [];
  return (list.find((p) => fold(p.name ?? '') === name && p.known_for_department === 'Acting') ?? list.find((p) => fold(p.name ?? '') === name) ?? list[0])?.id ?? null;
}

export async function fetchPersona(actor: string, showTmdbId: number | null): Promise<Persona | null> {
  const id = await personId(actor, showTmdbId);
  if (!id) return null;
  const [p, en] = await Promise.all([
    get(`/person/${id}`, { append_to_response: 'tv_credits' }),
    get(`/person/${id}/tv_credits`, { language: 'en-US' }),
  ]);
  if (!p) return null;
  // Títulos sin traducir en otro alfabeto (japonés, coreano…): mejor el título en inglés.
  const tituloEn = new Map<number, string>((en?.cast ?? []).map((c: any) => [c.id, c.name]));
  const byShow = new Map<number, PersonaSerie>();
  for (const c of p.tv_credits?.cast ?? []) {
    if (!c?.id || (c.genre_ids ?? []).some((g: number) => NO_SERIE.has(g))) continue;
    const prev = byShow.get(c.id);
    const character = (c.character ?? '').trim();
    if (prev) {
      if (character && !prev.character.includes(character)) prev.character = prev.character ? `${prev.character} / ${character}` : character;
      prev.episodes += c.episode_count ?? 0;
      continue;
    }
    byShow.set(c.id, {
      tmdbId: c.id,
      title: latino(c.name) ? c.name : latino(tituloEn.get(c.id)) ? tituloEn.get(c.id)! : c.name || c.original_name || '',
      poster: c.poster_path ? `https://image.tmdb.org/t/p/w185${c.poster_path}` : null,
      character,
      year: (c.first_air_date ?? '').slice(0, 4),
      episodes: c.episode_count ?? 0,
    });
  }
  const series = [...byShow.values()].sort((a, b) => (b.year || '0000').localeCompare(a.year || '0000'));
  const nombre = latino(p.name) ? p.name : latino(actor) ? actor : (p.also_known_as ?? []).find(latino) ?? p.name ?? actor;
  return { id, name: nombre, photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : null, series };
}

export async function fetchSeasonTotals(tmdbId: number): Promise<Map<number, number>> {
  const r = await get(`/tv/${tmdbId}`);
  return new Map(((r?.seasons ?? []) as any[]).map((s) => [s.season_number as number, s.episode_count as number]));
}
