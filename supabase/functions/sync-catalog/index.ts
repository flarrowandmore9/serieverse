import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { normalizeList, normalizePlatformOrNetwork, TMDB_PROVIDER_NAMES } from "../../../src/lib/platforms.ts";
import { pickBestTrailer } from "../../../src/lib/trailerPick.ts";

export async function fetchTmdbWatchProviders(tmdbId: number, apiKey: string) {
  const url = `https://api.themoviedb.org/3/tv/${tmdbId}/watch/providers?api_key=${apiKey}`;
  const res = await fetch(url);
  if (!res.ok) return { us: [] as string[], es: [] as string[] };
  const json = await res.json();
  const results = json?.results ?? {};

  const extractRegion = (regionCode: string) => {
    const region = results[regionCode];
    if (!region) return [];
    const bucket = [
      ...(region.flatrate ?? []),
      ...(region.ads ?? []),
      ...(region.free ?? []),
    ];
    const names: string[] = [];
    for (const provider of bucket) {
      const mapped = TMDB_PROVIDER_NAMES[provider.provider_id] ?? provider.provider_name;
      const norm = normalizePlatformOrNetwork(mapped);
      if (norm) names.push(norm);
    }
    return names;
  };

  return {
    us: normalizeList(extractRegion("US")),
    es: normalizeList(extractRegion("ES")),
  };
}

export async function discoverTmdbShowsByRegion(
  apiKey: string,
  region: "ES" | "US",
  pages = 2,
) {
  const collected: any[] = [];
  for (let page = 1; page <= pages; page++) {
    const url = `https://api.themoviedb.org/3/discover/tv?api_key=${apiKey}&language=es-ES&watch_region=${region}&with_watch_monetization_types=flatrate|free|ads&sort_by=popularity.desc&page=${page}`;
    const res = await fetch(url);
    if (!res.ok) break;
    const data = await res.json();
    if (Array.isArray(data.results)) {
      collected.push(...data.results);
    }
  }
  return collected;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const TVMAZE = "https://api.tvmaze.com";
const TMDB_API = "https://api.themoviedb.org/3";
const STALE_AFTER_MS = 20 * 60 * 60 * 1000;
const TIME_BUDGET_MS = 90_000;
const REQUEST_SPACING_MS = 550;
const MAX_PAGES_PER_DISCOVER = 80;
const BATCH_SIZE = 500;

const ALLOWED_TV_SHOW_TYPES = new Set(["scripted", "animation", "documentary"]);

const US_NETWORKS_AND_PLATFORMS = [
  "The CW",
  "CW",
  "ABC",
  "NBC",
  "CBS",
  "FOX",
  "AMC",
  "AMC+",
  "AMC Plus",
  "FX",
  "FX Networks",
  "FXX",
  "Starz",
  "Starz Encore",
  "Freeform",
  "Showtime",
  "Netflix",
  "Prime Video",
  "Amazon Prime Video",
  "Amazon",
  "HBO",
  "HBO Max",
  "Max",
  "Warner Bros.",
  "Disney+",
  "Disney",
  "Marvel",
  "Star Wars",
  "Hulu",
  "Apple TV",
  "Apple TV+",
  "Paramount",
  "Paramount+",
  "Paramount Plus",
  "Paramount Network",
  "Peacock",
  "Universal",
  "Epix",
  "MGM+",
];

const ES_NETWORKS_AND_PLATFORMS = [
  "RTVE",
  "TVE",
  "La 1",
  "La 2",
  "Antena 3",
  "A3Series",
  "Cuatro",
  "Telecinco",
  "La Sexta",
  "AXN",
  "AXN España",
  "AXN Spain",
  "FOX España",
  "FOX (España)",
  "FOX Spain",
  "RTVE Play",
  "Atresmedia",
  "Atresplayer",
  "Atresplayer Premium",
  "Atresplayer Originals",
  "Atresmedia Televisión",
  "Mediaset",
  "Movistar+",
  "Movistar Plus+",
  "Movistar Plus",
  "Movistar",
  "SkyShowtime",
  "Filmin",
  "Filmin España",
  "HBO España",
  "HBO Max España",
  "Disney+ España",
  "Amazon Prime Video España",
];

type CastMember = {
  person: { name: string; image: { medium?: string } | null } | null;
  character: { name: string; image: { medium?: string } | null } | null;
};

type TvmazeEpisode = {
  id: number;
  season: number | null;
  number: number | null;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
  type: string | null;
  summary?: string | null;
};

type TvmazeShow = {
  id: number;
  name: string;
  status: string | null;
  premiered: string | null;
  ended: string | null;
  rating: { average: number | null } | null;
  averageRuntime: number | null;
  runtime: number | null;
  network: { name: string; country: { code: string } | null } | null;
  webChannel: { name: string; country: { code: string } | null } | null;
  genres: string[] | null;
  image: { medium?: string; original?: string } | null;
  summary: string | null;
  type: string | null;
  _embedded?: { episodes?: TvmazeEpisode[]; cast?: CastMember[] };
};

type ShowRow = {
  id: number;
  tvmaze_id: number | null;
  tmdb_id: number | null;
  title: string;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchTvmaze(path: string): Promise<Response> {
  let res = await fetch(`${TVMAZE}${path}`);
  for (let attempt = 1; attempt <= 3 && res.status === 429; attempt++) {
    await sleep(3000 * attempt);
    res = await fetch(`${TVMAZE}${path}`);
  }
  return res;
}

async function fetchTmdb(path: string, apiKey: string): Promise<any | null> {
  try {
    const separator = path.includes("?") ? "&" : "?";
    const url = `${TMDB_API}${path}${separator}api_key=${apiKey}&language=es-ES`;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function stripHtml(html: string | null): string | null {
  if (!html) return null;
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
}

function medianRuntime(episodes: TvmazeEpisode[]): number | null {
  const runtimes = episodes
    .map((e) => e.runtime)
    .filter((r): r is number => typeof r === "number" && r > 0)
    .sort((a, b) => a - b);
  if (runtimes.length === 0) return null;
  return runtimes[Math.floor(runtimes.length / 2)];
}

function toCharacters(cast: CastMember[] | undefined) {
  return (cast ?? [])
    .filter((c) => c.character?.image?.medium && c.person?.name)
    .slice(0, 12)
    .map((c) => ({
      actor: c.person!.name,
      character: c.character!.name,
      image: c.character!.image!.medium,
    }));
}

function matchesAnyTarget(value: string | null | undefined, targets: string[]): boolean {
  if (!value) return false;
  const low = value.trim().toLowerCase();
  if (!low) return false;
  const norm = (normalizePlatformOrNetwork(value) ?? value).trim().toLowerCase();
  return targets.some((t) => {
    const targetLow = t.toLowerCase();
    return low === targetLow || norm === targetLow || low.includes(targetLow) || norm.includes(targetLow);
  });
}

const FOX_RE = /\bfox\b/i;
const SPAIN_RE = /espa(ñ|n)a|spain/i;

/**
 * Decide en qué región cuenta una cadena o plataforma. "FOX" a secas es la cadena de
 * EE. UU.; FOX España se detecta por el país (ES) o porque el nombre lo dice.
 */
function classifyChannel(name: string | null | undefined, country?: string | null) {
  const result: { us: string | null; es: string | null } = { us: null, es: null };
  if (!name || !name.trim()) return result;

  const countryCode = (country ?? "").trim().toUpperCase();
  const normalized = (normalizePlatformOrNetwork(name) ?? name).trim();

  if (FOX_RE.test(name)) {
    if (countryCode === "ES" || SPAIN_RE.test(name)) result.es = "FOX (España)";
    else if (matchesAnyTarget(name, US_NETWORKS_AND_PLATFORMS)) result.us = normalized;
    return result;
  }

  if (matchesAnyTarget(name, US_NETWORKS_AND_PLATFORMS)) result.us = normalized;
  if (matchesAnyTarget(name, ES_NETWORKS_AND_PLATFORMS)) result.es = normalized;
  return result;
}

function buildPlatformFields(
  networkName: string | null,
  extraUs: string[] = [],
  extraEs: string[] = [],
  country: string | null = null,
) {
  const usSet = new Set<string>(normalizeList(extraUs));
  const esSet = new Set<string>(normalizeList(extraEs));

  const channel = classifyChannel(networkName, country);
  if (channel.us) usSet.add(channel.us);
  if (channel.es) esSet.add(channel.es);

  return {
    us_platforms: Array.from(usSet),
    es_platforms: Array.from(esSet),
  };
}

function isLikelyMovieOrNonSeries(tvmazeShow: TvmazeShow | null, tmdbData: any | null): boolean {
  if (tmdbData) {
    if (tmdbData.title && !tmdbData.name) return true;
    if (typeof tmdbData.number_of_seasons === "number" && tmdbData.number_of_seasons < 1) return true;
    const tmdbType = String(tmdbData.type ?? "").toLowerCase();
    if (tmdbType === "movie" || tmdbType === "film") return true;
  }

  if (tvmazeShow) {
    const rawType = (tvmazeShow.type ?? "").trim().toLowerCase();
    if (rawType && !ALLOWED_TV_SHOW_TYPES.has(rawType)) return true;
    const genresLower = (tvmazeShow.genres ?? []).map((g) => g.toLowerCase());
    if (genresLower.includes("movie") || genresLower.includes("film")) return true;
  }

  return false;
}

function channelOf(show: TvmazeShow) {
  const channel = show.network ?? show.webChannel ?? null;
  return { name: channel?.name ?? null, country: channel?.country?.code ?? null };
}

function isTargetNetworkOrChannel(show: TvmazeShow): boolean {
  const { name, country } = channelOf(show);
  const channel = classifyChannel(name, country);
  return Boolean(channel.us || channel.es);
}

const MAX_NEW_SHOWS_PER_RUN = 60;

/** Inserta series nuevas de TMDB sin duplicar por tmdb_id ni por título. */
async function insertNewTmdbShows(supabase: ReturnType<typeof createClient>, items: any[]): Promise<number> {
  const byTmdbId = new Map<number, any>();
  for (const item of items) {
    if (item?.id && item?.name && item?.first_air_date) {
      byTmdbId.set(Number(item.id), item);
    }
  }
  if (byTmdbId.size === 0) return 0;

  const { data: existingById } = await supabase
    .from("shows")
    .select("tmdb_id")
    .in("tmdb_id", Array.from(byTmdbId.keys()));
  const knownIds = new Set<number>(
    (existingById ?? []).map((r: any) => Number(r.tmdb_id)).filter((id: number) => Number.isFinite(id)),
  );

  // Series ya cargadas desde TVMaze que todavía no tienen tmdb_id: se reconocen por el título
  const titles = Array.from(new Set(Array.from(byTmdbId.values()).map((item) => String(item.name))));
  const knownTitles = new Set<string>();
  for (let i = 0; i < titles.length; i += 100) {
    const { data: existingByTitle } = await supabase
      .from("shows")
      .select("title")
      .in("title", titles.slice(i, i + 100));
    for (const row of existingByTitle ?? []) knownTitles.add(String((row as any).title).toLowerCase());
  }

  const newRows: any[] = [];
  for (const [id, item] of byTmdbId.entries()) {
    if (knownIds.has(id) || knownTitles.has(String(item.name).toLowerCase())) continue;
    newRows.push({
      tmdb_id: id,
      title: item.name,
      tv_type: "scripted",
      premiered: item.first_air_date || null,
      poster_url: item.poster_path ? `https://image.tmdb.org/t/p/original${item.poster_path}` : null,
      synopsis_es: item.overview || null,
      rating: typeof item.vote_average === "number" ? Number(item.vote_average.toFixed(1)) : null,
    });
  }

  const toInsert = newRows.slice(0, MAX_NEW_SHOWS_PER_RUN);
  if (toInsert.length > 0) await supabase.from("shows").insert(toInsert);
  return toInsert.length;
}

async function seedNewTmdbDiscoverShows(supabase: ReturnType<typeof createClient>, tmdbApiKey: string) {
  if (!tmdbApiKey) return;

  const [esResults, usResults] = await Promise.all([
    discoverTmdbShowsByRegion(tmdbApiKey, "ES", 80.000),
    discoverTmdbShowsByRegion(tmdbApiKey, "US", 80.000),
  ]);

  await insertNewTmdbShows(supabase, [...esResults, ...usResults]);
}

// Plataformas de streaming que hay que mantener al día. Los IDs de proveedor de TMDB
// se buscan por nombre en cada región, así no dependen de números fijos.
const PROVIDER_TARGETS: { region: "US" | "ES"; names: string[] }[] = [
  { region: "US", names: ["amc+", "amc plus"] },
  { region: "US", names: ["starz"] },
  { region: "US", names: ["showtime"] },
  { region: "US", names: ["paramount+", "paramount plus"] },
  { region: "US", names: ["peacock", "peacock premium"] },
  { region: "ES", names: ["movistar plus+", "movistar plus", "movistar+"] },
  { region: "ES", names: ["skyshowtime"] },
  { region: "ES", names: ["filmin"] },
];

const providerIdCache = new Map<string, number | null>();

async function resolveProviderId(region: "US" | "ES", names: string[], tmdbApiKey: string): Promise<number | null> {
  const cacheKey = `${region}:${names.join("|")}`;
  if (providerIdCache.has(cacheKey)) return providerIdCache.get(cacheKey) ?? null;

  const data = await fetchTmdb(`/watch/providers/tv?watch_region=${region}`, tmdbApiKey);
  const providers: any[] = data?.results ?? [];
  const wanted = names.map((n) => n.toLowerCase());
  const match = providers.find((p) => wanted.includes(String(p.provider_name ?? "").trim().toLowerCase()));
  const id = match?.provider_id ? Number(match.provider_id) : null;
  if (id) providerIdCache.set(cacheKey, id);
  return id;
}

async function seedProviderShows(
  supabase: ReturnType<typeof createClient>,
  tmdbApiKey: string,
  slot: number,
) {
  if (!tmdbApiKey) return;
  const target = PROVIDER_TARGETS[slot % PROVIDER_TARGETS.length];
  const providerId = await resolveProviderId(target.region, target.names, tmdbApiKey);
  if (!providerId) return;

  const collected: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const data = await fetchTmdb(
      `/discover/tv?watch_region=${target.region}&with_watch_providers=${providerId}` +
        `&with_watch_monetization_types=${encodeURIComponent("flatrate|free|ads")}` +
        `&with_type=${encodeURIComponent("0|2|4")}&sort_by=popularity.desc&page=${page}`,
      tmdbApiKey,
    );
    if (!Array.isArray(data?.results) || data.results.length === 0) break;
    collected.push(...data.results);
  }
  await insertNewTmdbShows(supabase, collected);
}

function isoDateOffset(daysFromToday: number): string {
  const date = new Date(Date.now() + daysFromToday * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

/**
 * Descubre series que se emiten en las cadenas objetivo (AMC, FX, Starz, Freeform, Showtime,
 * FOX España, Movistar+...) leyendo la parrilla de TVMaze. Cada ejecución mira un día distinto,
 * así que en unos 56 minutos se recorre la parrilla de las próximas semanas.
 */
async function seedScheduleShows(supabase: ReturnType<typeof createClient>, slot: number) {
  const date = isoDateOffset((slot % 28) - 2);
  const feeds = [`/schedule?country=US&date=${date}`, `/schedule?country=ES&date=${date}`, `/schedule/web?date=${date}`];

  const rows = new Map<number, any>();
  for (const feed of feeds) {
    const res = await fetchTvmaze(feed);
    if (!res.ok) continue;
    const items = (await res.json()) as any[];
    for (const item of Array.isArray(items) ? items : []) {
      const show = (item?._embedded?.show ?? item?.show) as TvmazeShow | undefined;
      if (!show?.id || !show.name) continue;
      const showType = (show.type ?? "").trim().toLowerCase();
      if (!ALLOWED_TV_SHOW_TYPES.has(showType) || !isTargetNetworkOrChannel(show)) continue;
      const { name: channelName, country } = channelOf(show);
      rows.set(show.id, {
        tvmaze_id: show.id,
        title: show.name,
        tv_type: showType,
        network_name: channelName,
        ...buildPlatformFields(channelName, [], [], country),
      });
    }
    await sleep(REQUEST_SPACING_MS);
  }
  if (rows.size === 0) return;

  // No duplicar series que ya entraron desde TMDB (mismo título y aún sin tvmaze_id):
  // su sincronización se enlaza sola con TVMaze.
  const titles = Array.from(new Set(Array.from(rows.values()).map((row) => row.title as string)));
  const pendingLink = new Set<string>();
  for (let i = 0; i < titles.length; i += 100) {
    const { data } = await supabase
      .from("shows")
      .select("title")
      .is("tvmaze_id", null)
      .in("title", titles.slice(i, i + 100));
    for (const row of data ?? []) pendingLink.add(String((row as any).title).toLowerCase());
  }

  const fresh = Array.from(rows.values()).filter((row) => !pendingLink.has(String(row.title).toLowerCase()));
  for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
    // ignoreDuplicates: las series ya conocidas no se tocan aquí, las actualiza syncShow
    await supabase
      .from("shows")
      .upsert(fresh.slice(i, i + BATCH_SIZE), { onConflict: "tvmaze_id", ignoreDuplicates: true });
  }
}

type TmdbEpisodeInfo = {
  id: number;
  season: number;
  number: number;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
  overview: string | null;
};

/** Episodios de TMDB en español (todas las temporadas, de 5 en 5 para no saturar). */
async function fetchTmdbEpisodes(tmdbId: number, tmdbData: any, apiKey: string): Promise<TmdbEpisodeInfo[]> {
  const seasonNumbers: number[] = (Array.isArray(tmdbData?.seasons) ? tmdbData.seasons : [])
    .map((s: any) => s?.season_number)
    .filter((n: unknown): n is number => Number.isInteger(n) && (n as number) > 0);

  const episodes: TmdbEpisodeInfo[] = [];
  for (let i = 0; i < seasonNumbers.length; i += 5) {
    const chunk = seasonNumbers.slice(i, i + 5);
    const seasons = await Promise.all(chunk.map((n) => fetchTmdb(`/tv/${tmdbId}/season/${n}`, apiKey)));
    seasons.forEach((seasonData, index) => {
      for (const ep of seasonData?.episodes ?? []) {
        if (ep?.episode_number == null) continue;
        episodes.push({
          id: Number(ep.id),
          season: chunk[index],
          number: Number(ep.episode_number),
          name: ep.name ? String(ep.name) : null,
          airdate: ep.air_date ? String(ep.air_date) : null,
          runtime: ep.runtime ? Number(ep.runtime) : null,
          overview: ep.overview ? String(ep.overview).trim() || null : null,
        });
      }
    });
  }
  return episodes;
}

// Los episodios que solo existen en TMDB usan IDs <= -1.000.000.000 para no chocar con
// los de TVMaze (positivos) ni con los creados a mano por la administradora (-1, -2, ...).
const TMDB_ONLY_EPISODE_OFFSET = 1_000_000_000;

async function upsertEpisodes(supabase: ReturnType<typeof createClient>, rows: Record<string, any>[]) {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    let { error } = await supabase.from("episodes").upsert(batch, { onConflict: "tvmaze_episode_id" });
    if (error && /overview_es/.test(error.message)) {
      // La migración de sinopsis aún no se ha aplicado: guardamos el resto de datos
      ({ error } = await supabase
        .from("episodes")
        .upsert(batch.map(({ overview_es: _omit, ...rest }) => rest), { onConflict: "tvmaze_episode_id" }));
    }
    if (error) throw new Error(`episodios: ${error.message}`);
  }
}

async function updateShowRow(supabase: ReturnType<typeof createClient>, showId: number, payload: Record<string, any>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await supabase.from("shows").update(payload).eq("id", showId);
    if (!error) return;
    if (/trailer_url/.test(error.message) && "trailer_url" in payload) {
      delete payload.trailer_url; // migración de tráileres aún sin aplicar
    } else if (/tvmaze_id/.test(error.message) && "tvmaze_id" in payload) {
      delete payload.tvmaze_id; // otra fila ya tiene ese ID de TVMaze
    } else {
      throw new Error(error.message);
    }
  }
}

async function syncShow(supabase: ReturnType<typeof createClient>, show: ShowRow, tmdbApiKey: string): Promise<void> {
  let tvmazeData: TvmazeShow | null = null;
  let episodesData: TvmazeEpisode[] = [];
  let tmdbData: any = null;
  let tmdbId = show.tmdb_id;
  let tvmazeId = show.tvmaze_id;

  if (tvmazeId) {
    const res = await fetchTvmaze(`/shows/${tvmazeId}?embed[]=episodes&embed[]=cast`);
    if (res.ok) {
      tvmazeData = (await res.json()) as TvmazeShow;
      episodesData = tvmazeData._embedded?.episodes ?? [];
    }
  } else if (show.title) {
    try {
      const searchRes = await fetchTvmaze(
        `/singlesearch/shows?q=${encodeURIComponent(show.title)}&embed[]=episodes&embed[]=cast`,
      );
      if (searchRes.ok) {
        tvmazeData = (await searchRes.json()) as TvmazeShow;
        if (tvmazeData?.id) {
          tvmazeId = tvmazeData.id;
          episodesData = tvmazeData._embedded?.episodes ?? [];
        }
      }
    } catch {
      // Ignorar si no está en TVMaze
    }
  }

  if (!tmdbId && (show.title || tvmazeData?.name)) {
    const searchTitle = show.title || tvmazeData?.name;
    const searchRes = await fetchTmdb(`/search/tv?query=${encodeURIComponent(searchTitle!)}`, tmdbApiKey);
    if (searchRes?.results?.[0]) {
      tmdbId = searchRes.results[0].id;
    }
  }

  let providers = { us: [] as string[], es: [] as string[] };
  if (tmdbId) {
    tmdbData = await fetchTmdb(`/tv/${tmdbId}`, tmdbApiKey);
    if (tmdbApiKey) {
      providers = await fetchTmdbWatchProviders(tmdbId, tmdbApiKey);
    }
  }

  if (isLikelyMovieOrNonSeries(tvmazeData, tmdbData)) {
    await supabase
      .from("shows")
      .update({ tv_type: "movie", tv_synced_at: new Date().toISOString() })
      .eq("id", show.id);
    return;
  }

  const tmdbNetwork = tmdbData?.networks?.[0] ?? null;
  const tvmazeChannel = tvmazeData ? channelOf(tvmazeData) : { name: null, country: null };
  const networkName = tmdbNetwork?.name ?? tvmazeChannel.name ?? null;
  const networkCountry = tmdbNetwork ? (tmdbNetwork.origin_country ?? null) : tvmazeChannel.country;

  const platforms = buildPlatformFields(networkName, providers.us, providers.es, networkCountry);

  const posterUrl = tmdbData?.poster_path
    ? `https://image.tmdb.org/t/p/original${tmdbData.poster_path}`
    : (tvmazeData?.image?.original ?? tvmazeData?.image?.medium ?? null);

  const synopsis = tmdbData?.overview || stripHtml(tvmazeData?.summary ?? null) || null;
  const rating = tmdbData?.vote_average ?? tvmazeData?.rating?.average ?? null;
  const runtime = medianRuntime(episodesData) ?? tvmazeData?.averageRuntime ?? tvmazeData?.runtime ?? null;
  const genres = tmdbData?.genres
    ? tmdbData.genres.map((g: any) => g.name).join(", ")
    : ((tvmazeData?.genres ?? []).join(", ") || null);

  const normalizedTvType = (tvmazeData?.type ?? "scripted").trim().toLowerCase();
  const safeTvType = ALLOWED_TV_SHOW_TYPES.has(normalizedTvType) ? normalizedTvType : "scripted";

  const updatePayload: any = {
    tv_type: safeTvType,
    ...platforms,
    tv_status: tmdbData?.status ?? tvmazeData?.status,
    premiered: tmdbData?.first_air_date ?? tvmazeData?.premiered,
    ended: tmdbData?.last_air_date ?? tvmazeData?.ended,
    rating,
    runtime,
    network_name: networkName,
    genres,
    poster_url: posterUrl,
    synopsis_es: synopsis,
    tv_synced_at: new Date().toISOString(),
  };

  if (tmdbId) updatePayload.tmdb_id = tmdbId;
  if (tvmazeId) updatePayload.tvmaze_id = tvmazeId;

  if (tmdbId && tmdbApiKey) {
    const videos = await fetchTmdb(`/tv/${tmdbId}/videos?include_video_language=es,en,null`, tmdbApiKey);
    const trailerUrl = pickBestTrailer(videos?.results);
    if (trailerUrl) updatePayload.trailer_url = trailerUrl;
  }

  if (tvmazeData?._embedded?.cast) {
    updatePayload.characters = toCharacters(tvmazeData._embedded.cast);
  }

  await updateShowRow(supabase, show.id, updatePayload);

  // Sinopsis de episodios en español (TMDB); la de TVMaze (inglés) solo como respaldo
  const tmdbEpisodes = tmdbId && tmdbApiKey ? await fetchTmdbEpisodes(tmdbId, tmdbData, tmdbApiKey) : [];

  if (episodesData.length > 0) {
    const overviewByEpisode = new Map(
      tmdbEpisodes.filter((ep) => ep.overview).map((ep) => [`${ep.season}-${ep.number}`, ep.overview as string]),
    );
    const episodes = episodesData
      .filter((e) => e.season !== null && e.number !== null && e.airdate)
      .map((e) => ({
        tvmaze_episode_id: e.id,
        show_id: show.id,
        season: e.season!,
        number: e.number!,
        name: e.name,
        airdate: e.airdate!,
        runtime: e.runtime,
        episode_type: e.type,
        overview_es: overviewByEpisode.get(`${e.season}-${e.number}`) ?? stripHtml(e.summary ?? null),
      }));

    if (episodes.length > 0) {
      await upsertEpisodes(supabase, episodes);
      // Ya hay datos de TVMaze: se retiran los episodios "solo TMDB" que hubiera antes
      await supabase
        .from("episodes")
        .delete()
        .eq("show_id", show.id)
        .lte("tvmaze_episode_id", -TMDB_ONLY_EPISODE_OFFSET);
    }
  } else if (tmdbEpisodes.length > 0) {
    // Serie que TVMaze no conoce (p. ej. producciones de Filmin o Movistar+): episodios desde TMDB
    const episodes = tmdbEpisodes
      .filter((ep) => ep.airdate && Number.isFinite(ep.id))
      .map((ep) => ({
        tvmaze_episode_id: -(TMDB_ONLY_EPISODE_OFFSET + ep.id),
        show_id: show.id,
        season: ep.season,
        number: ep.number,
        name: ep.name,
        airdate: ep.airdate!,
        runtime: ep.runtime,
        episode_type: "regular",
        overview_es: ep.overview,
      }));
    if (episodes.length > 0) await upsertEpisodes(supabase, episodes);
  }
}

async function discover(
  supabase: ReturnType<typeof createClient>,
  fromPage: number,
  toPage: number,
  tmdbApiKey: string,
) {
  await seedNewTmdbDiscoverShows(supabase, tmdbApiKey);

  const rows: any[] = [];
  let pages = 0;
  let reachedEnd = false;

  for (let page = fromPage; page <= toPage; page++) {
    const res = await fetchTvmaze(`/shows?page=${page}`);
    if (res.status === 404) {
      reachedEnd = true;
      break;
    }
    if (!res.ok) throw new Error(`TVMaze ${res.status} en la página ${page}`);
    const shows = (await res.json()) as TvmazeShow[];

    for (const show of shows) {
      const showType = (show.type ?? "").trim().toLowerCase();
      if (ALLOWED_TV_SHOW_TYPES.has(showType) && isTargetNetworkOrChannel(show)) {
        const { name: channelName, country } = channelOf(show);
        rows.push({
          tvmaze_id: show.id,
          title: show.name,
          tv_type: showType,
          network_name: channelName,
          ...buildPlatformFields(channelName, [], [], country),
        });
      }
    }
    pages += 1;
    await sleep(REQUEST_SPACING_MS);
  }

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    await supabase
      .from("shows")
      .upsert(rows.slice(i, i + BATCH_SIZE), { onConflict: "tvmaze_id", ignoreDuplicates: false });
  }

  return { pages, series: rows.length, removed: 0, reachedEnd, nextPage: toPage + 1 };
}

async function syncBatch(supabase: ReturnType<typeof createClient>, tmdbApiKey: string) {
  const started = Date.now();
  await seedNewTmdbDiscoverShows(supabase, tmdbApiKey);

  // Altas automáticas de las plataformas objetivo (una combinación distinta en cada ejecución)
  const slot = Math.floor(Date.now() / (2 * 60 * 1000));
  try {
    await seedProviderShows(supabase, tmdbApiKey, slot);
    await seedScheduleShows(supabase, slot);
  } catch (err) {
    console.error("Siembra por plataformas:", err instanceof Error ? err.message : err);
  }

  const cutoff = new Date(Date.now() - STALE_AFTER_MS).toISOString();

  const { data: shows, error } = await supabase
    .from("shows")
    .select("id, tvmaze_id, tmdb_id, title")
    .or(`tv_synced_at.is.null,tv_synced_at.lt.${cutoff}`)
    .order("tv_synced_at", { ascending: true, nullsFirst: true })
    .order("id", { ascending: false })
    .limit(BATCH_SIZE);

  if (error) throw new Error(error.message);

  let synced = 0;
  const failures: string[] = [];

  for (const show of (shows ?? []) as ShowRow[]) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    try {
      await syncShow(supabase, show, tmdbApiKey);
      synced += 1;
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
    await sleep(REQUEST_SPACING_MS);
  }
  return { synced, failed: failures.length, failures };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const tmdbApiKey = Deno.env.get("TMDB_API_KEY") || "";

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    if (body.mode === "discover") {
      const expected = `Bearer ${supabaseServiceKey}`;
      if (req.headers.get("Authorization") !== expected) {
        return json({ error: "No autorizado" }, 403);
      }
      const fromPage = Number(body.fromPage);
      const toPage = Number(body.toPage);
      if (
        !Number.isInteger(fromPage) ||
        !Number.isInteger(toPage) ||
        fromPage < 0 ||
        toPage < fromPage ||
        toPage - fromPage >= MAX_PAGES_PER_DISCOVER
      ) {
        return json({ error: "Rango de páginas no válido" }, 400);
      }
      return json(await discover(supabase, fromPage, toPage, tmdbApiKey));
    }

    return json(await syncBatch(supabase, tmdbApiKey));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return json({ error: message }, 500);
  }
});