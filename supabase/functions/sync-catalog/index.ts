// SerieVerse 2 · sincronización del catálogo con TVMaze y TMDB.
//
// Cada llamada (cada 2 minutos desde pg_cron) hace dos cosas:
// 1. Busca series nuevas de una cadena o plataforma, por turnos (DISCOVER_TARGETS).
// 2. Actualiza un lote de series: datos, plataformas, tráiler, reparto, episodios
//    y sinopsis de episodios.
//
// Modos (cuerpo JSON):
//   { mode: "sync" }               lo normal (cron o botón de la administradora)
//   { mode: "show", showId: 123 }  actualiza una serie al momento (administradora)
//
// Acceso: cabecera x-cron-secret (pg_cron) o sesión de la administradora.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { canonicalNetwork, canonicalPlatform, DISCOVER_TARGETS } from "./plataformas.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, x-cron-secret",
};

const TVMAZE = "https://api.tvmaze.com";
const TMDB = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const TIME_BUDGET_MS = 110_000;
const DISCOVER_BUDGET_MS = 30_000;
const TVMAZE_SPACING_MS = 520; // TVMaze admite 20 peticiones cada 10 s
const ALLOWED_TYPES = new Set(["scripted", "animation", "documentary"]);
// Al copiar episodios de TMDB (series sin TVMaze) se usan identificadores muy negativos
// para no chocar nunca con los de TVMaze (positivos) ni con los manuales (negativos pequeños).
const TMDB_EPISODE_OFFSET = -1_000_000_000;

const TMDB_KEY = Deno.env.get("TMDB_API_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

type Db = SupabaseClient<any, "public", any>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

let lastTvmaze = 0;
async function tvmaze(path: string): Promise<any | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lastTvmaze + TVMAZE_SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastTvmaze = Date.now();
    const res = await fetch(`${TVMAZE}${path}`);
    if (res.status === 429) { await sleep(2500 * (attempt + 1)); continue; }
    if (res.status === 404) return null;
    if (!res.ok) return null;
    return await res.json();
  }
  return null;
}

async function tmdb(path: string, params: Record<string, string> = {}): Promise<any | null> {
  if (!TMDB_KEY) return null;
  const qs = new URLSearchParams({ api_key: TMDB_KEY, language: "es-ES", ...params });
  const sep = path.includes("?") ? "&" : "?";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${TMDB}${path}${sep}${qs}`);
      if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
      if (!res.ok) return null;
      return await res.json();
    } catch { await sleep(500); }
  }
  return null;
}

const ENTIDADES: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", iquest: "¿", iexcl: "¡", hellip: "…",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü",
  laquo: "«", raquo: "»", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", ndash: "–", mdash: "—",
};

function stripHtml(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? m)
    .replace(/\s+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .trim();
  return text || null;
}

/**
 * Sinopsis de RTVE Play para series de RTVE en emisión (TMDB y TVMaze no tienen las diarias).
 * Devuelve fecha de emisión (AAAA-MM-DD) → texto de los capítulos completos recientes.
 */
async function rtveSinopsis(titulo: string, desde: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const slug = titulo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  try {
    const html = await (await fetch(`https://www.rtve.es/play/videos/${slug}/`, { headers: { "User-Agent": "Mozilla/5.0" } })).text();
    const id = html.match(/\/api\/programas\/(\d+)/)?.[1];
    if (!id) return out;
    for (let page = 1; page <= 60; page++) {
      const r = await fetch(`https://api.rtve.es/api/programas/${id}/videos.json?size=60&page=${page}`, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!r.ok) break;
      const items: any[] = (await r.json())?.page?.items ?? [];
      for (const it of items) {
        if (!(Number(it.episode) > 0)) continue; // solo capítulos completos, no los avances
        const m = String(it.publicationDate ?? "").match(/^(\d{2})-(\d{2})-(\d{4})/);
        const texto = stripHtml(it.description);
        if (m && texto && !out.has(`${m[3]}-${m[2]}-${m[1]}`)) out.set(`${m[3]}-${m[2]}-${m[1]}`, texto);
      }
      if (items.length < 60) break;
      // Vienen de más reciente a más antiguo: se para al pasar la fecha más antigua que hace falta.
      const ultima = String(items[items.length - 1]?.publicationDate ?? "").match(/^(\d{2})-(\d{2})-(\d{4})/);
      if (ultima && `${ultima[3]}-${ultima[2]}-${ultima[1]}` < desde) break;
    }
  } catch {
    // RTVE no responde: se queda como estaba.
  }
  return out;
}

function median(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === "number" && x > 0).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

// TMDB no traduce algunos géneros y TVMaze los da en inglés.
const GENRE_ES: Record<string, string> = {
  "Action & Adventure": "Acción y aventura", "Sci-Fi & Fantasy": "Ciencia ficción y fantasía",
  "War & Politics": "Bélica y política", Kids: "Infantil", News: "Noticias", Reality: "Reality",
  Soap: "Telenovela", Talk: "Entrevistas", Drama: "Drama", Comedy: "Comedia", Crime: "Crimen",
  Thriller: "Suspense", Mystery: "Misterio", "Science-Fiction": "Ciencia ficción", Fantasy: "Fantasía",
  Horror: "Terror", Action: "Acción", Adventure: "Aventura", Romance: "Romance", Anime: "Anime",
  Family: "Familia", Medical: "Médica", Legal: "Legal", Supernatural: "Sobrenatural", Espionage: "Espionaje",
  War: "Bélica", History: "Historia", Children: "Infantil", Sports: "Deporte", Music: "Música",
  Nature: "Naturaleza", Western: "Western", Food: "Cocina", Travel: "Viajes", Animation: "Animación",
  Documentary: "Documental",
};
const genresEs = (list: string[]) => [...new Set(list.map((g) => GENRE_ES[g] ?? g))].join(", ") || null;

const TMDB_STATUS: Record<string, string> = {
  "Returning Series": "Running",
  "Ended": "Ended",
  "Canceled": "Ended",
  "In Production": "In Development",
  "Planned": "In Development",
  "Pilot": "Pilot",
};

// Marcas invisibles con las que la administradora guarda «tipo de serie» y «franquicia» dentro de la sinopsis.
const ZW_START = "​‌";
const ZW_END = "‌​";
function keepExtras(oldSynopsis: string | null, newSynopsis: string | null): string | null {
  if (!oldSynopsis) return newSynopsis;
  const s = oldSynopsis.indexOf(ZW_START);
  const e = s >= 0 ? oldSynopsis.indexOf(ZW_END, s + 2) : -1;
  if (s < 0 || e < 0) return newSynopsis;
  return `${newSynopsis ?? ""}${oldSynopsis.slice(s, e + 2)}`;
}

function pickTrailer(videos: any[] | undefined): { key: string; lang: string } | null {
  const list = (videos ?? []).filter((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
  if (!list.length) return null;
  const score = (v: any) =>
    (v.iso_639_1 === "es" ? 100 : v.iso_639_1 === "en" ? 50 : 0) +
    (v.type === "Trailer" ? 20 : 0) +
    (v.official ? 10 : 0) +
    (Date.parse(v.published_at ?? "") || 0) / 1e13;
  list.sort((a, b) => score(b) - score(a));
  return { key: list[0].key, lang: list[0].iso_639_1 ?? "" };
}

function providers(tmdbData: any, region: "US" | "ES"): string[] {
  const r = tmdbData?.["watch/providers"]?.results?.[region];
  if (!r) return [];
  const out = new Set<string>();
  for (const p of [...(r.flatrate ?? []), ...(r.ads ?? []), ...(r.free ?? [])]) {
    const name = canonicalPlatform(p.provider_name);
    if (name) out.add(name);
  }
  return [...out];
}

// Programas de televisión (concursos, realities, magacines, noticias...): se guardan con tipo «programa»
// y la app no los muestra. Los documentales se quedan.
const GENEROS_PROGRAMA = /(^|,\s*)(Reality|Entrevistas|Noticias)(\s*,|$)/i;
function esPrograma(tv: any | null, tm: any | null, generos: string | null): boolean {
  // TVMaze: reality, concurso, talk show, magacín, noticias, deportes, gala o tertulia.
  const tvType = String(tv?.type ?? "").toLowerCase();
  if (["reality", "game show", "talk show", "variety", "news", "sports", "award show", "panel show"].includes(tvType)) return true;
  // TMDB: reality, talk show o noticias.
  const tmType = String(tm?.type ?? "").toLowerCase();
  if (["reality", "talk show", "news"].includes(tmType)) return true;
  return GENEROS_PROGRAMA.test(generos ?? "");
}

function isMovieLike(tv: any | null, tm: any | null): boolean {
  if (tm && tm.title && !tm.name) return true;
  if (tm && typeof tm.number_of_seasons === "number" && tm.number_of_seasons < 1 && !tv) return true;
  const type = String(tv?.type ?? "").toLowerCase();
  if (type && !ALLOWED_TYPES.has(type)) return true;
  // TMDB: 1 noticias, 3 reality, 5 talk show
  const tmType = String(tm?.type ?? "").toLowerCase();
  if (!tv && ["news", "reality", "talk show"].includes(tmType)) return true;
  return false;
}

type ShowRow = {
  id: number; tvmaze_id: number | null; tmdb_id: number | null; tvdb_id: number | null; imdb_id: string | null;
  title: string; synopsis_es: string | null; admin_locked: string[] | null; premiered: string | null;
  title_es?: string | null;
};

// Idiomas cuyo título se deja como está (inglés y lenguas de España).
const IDIOMAS_TITULO_PROPIO = new Set(["en", "es", "ca", "eu", "gl"]);

// Títulos de TMDB: original, inglés y español. El que se ve solo cambia
// en series de otros idiomas: inglés y, si no hay, el original.
function titulos(tm: any, actual: string, esGuardado: string | null | undefined) {
  const trad: any[] = tm?.translations?.translations ?? [];
  const nombre = (lang: string, pais?: string): string | null =>
    trad.find((t) => t.iso_639_1 === lang && (!pais || t.iso_3166_1 === pais) && t.data?.name?.trim())
      ?.data.name.trim() ?? null;
  const original = String(tm?.original_name ?? "").trim() || null;
  const lang = String(tm?.original_language ?? "").trim() || null;
  const en = nombre("en", "US") || nombre("en") || (lang === "en" ? original : null);
  let es = nombre("es", "ES") || nombre("es") || (lang && ["es", "ca", "eu", "gl"].includes(lang) ? original : null);
  if (!es && esGuardado) es = esGuardado;
  if (!es && actual && actual !== original && actual !== en) es = actual; // no perder el título en español
  const noLatino = (t: string | null) => !!t && /[^\u0001-\u024F\u1E00-\u1EFF\u2000-\u206F]/.test(t);
  const visible = !lang || IDIOMAS_TITULO_PROPIO.has(lang) ? actual
    : en ? en
    : noLatino(original) && actual && !noLatino(actual) ? actual
    : original || actual;
  return { original_title: original, original_language: lang, title_en: en, title_es: es, title: visible };
}

async function findTmdbId(tv: any | null, row: ShowRow): Promise<number | null> {
  const imdb = tv?.externals?.imdb ?? row.imdb_id;
  const tvdb = tv?.externals?.thetvdb ?? row.tvdb_id;
  if (imdb) {
    const r = await tmdb(`/find/${imdb}`, { external_source: "imdb_id" });
    if (r?.tv_results?.[0]?.id) return r.tv_results[0].id;
  }
  if (tvdb) {
    const r = await tmdb(`/find/${tvdb}`, { external_source: "tvdb_id" });
    if (r?.tv_results?.[0]?.id) return r.tv_results[0].id;
  }
  // Último recurso: título + año de estreno exactos.
  const name = tv?.name ?? row.title;
  const year = (tv?.premiered ?? row.premiered ?? "").slice(0, 4);
  if (name && year) {
    const r = await tmdb(`/search/tv`, { query: name, first_air_date_year: year });
    const hit = (r?.results ?? []).find((x: any) =>
      (x.first_air_date ?? "").startsWith(year) &&
      [x.name, x.original_name].some((n: string) => String(n ?? "").toLowerCase() === String(name).toLowerCase()));
    if (hit) return hit.id;
  }
  return null;
}

async function syncShow(db: Db, row: ShowRow): Promise<string> {
  const locked = new Set(row.admin_locked ?? []);

  // 1. TVMaze
  let tv: any | null = null;
  if (row.tvmaze_id) {
    tv = await tvmaze(`/shows/${row.tvmaze_id}?embed[]=episodes&embed[]=cast`);
  } else if (row.imdb_id || row.tvdb_id) {
    const found = row.imdb_id
      ? await tvmaze(`/lookup/shows?imdb=${row.imdb_id}`)
      : await tvmaze(`/lookup/shows?thetvdb=${row.tvdb_id}`);
    if (found?.id) {
      const { data: clash } = await db.from("shows").select("id").eq("tvmaze_id", found.id).neq("id", row.id).maybeSingle();
      if (!clash) tv = await tvmaze(`/shows/${found.id}?embed[]=episodes&embed[]=cast`);
    }
  }

  // 2. TMDB
  let tmdbId = row.tmdb_id;
  if (!tmdbId) tmdbId = await findTmdbId(tv, row);
  if (tmdbId) {
    const { data: clash } = await db.from("shows").select("id").eq("tmdb_id", tmdbId).neq("id", row.id).maybeSingle();
    if (clash) tmdbId = row.tmdb_id; // otra fila ya es esa serie: no se duplica
  }
  const tm = tmdbId
    ? await tmdb(`/tv/${tmdbId}`, {
      append_to_response: "videos,external_ids,watch/providers,credits,translations",
      include_video_language: "es,en,null",
    })
    : null;

  if (!tv && !tm) {
    await db.from("shows").update({ tv_synced_at: new Date().toISOString() }).eq("id", row.id);
    return "sin datos externos";
  }

  if (isMovieLike(tv, tm) && !locked.has("tv_type")) {
    await db.from("shows").update({ tv_type: "movie", tv_synced_at: new Date().toISOString() }).eq("id", row.id);
    return "no es serie";
  }

  // 3. Cadena y plataformas (con el país de la cadena)
  const tvNet = tv?.network
    ? canonicalNetwork(tv.network.name, tv.network.country?.code ?? null)
    : tv?.webChannel
    ? canonicalNetwork(tv.webChannel.name, tv.webChannel.country?.code ?? null)
    : null;
  const tmNetRaw = tm?.networks?.[0];
  const tmNet = tmNetRaw ? canonicalNetwork(tmNetRaw.name, tmNetRaw.origin_country || null) : null;
  // Si una cadena de la lista es del país de origen de la serie, esa es la de emisión
  // (La Promesa: Netflix, La 1, RTVE Play → RTVE).
  const origen: string | null = tm?.origin_country?.[0] ?? tv?.network?.country?.code ?? null;
  const delOrigen = origen
    ? (tm?.networks ?? []).find((n: any) => n.origin_country === origen)
    : null;
  const propia = delOrigen
    ? canonicalNetwork(delOrigen.name, delOrigen.origin_country)
    : (tvNet && tv?.network?.country?.code === origen ? tvNet : null);
  const network = propia ?? ((tmNet && tmNet.region) ? tmNet : (tvNet ?? tmNet));
  const cadenasTodas = [tvNet, ...(tm?.networks ?? []).map((x: any) => canonicalNetwork(x.name, x.origin_country || null))]
    .map((n) => n?.name).filter(Boolean) as string[];

  const us = new Set<string>(providers(tm, "US"));
  const es = new Set<string>(providers(tm, "ES"));
  for (const n of [tvNet, tmNet, ...(tm?.networks ?? []).slice(1).map((x: any) => canonicalNetwork(x.name, x.origin_country || null))]) {
    if (!n || !n.region) continue;
    (n.region === "us" ? us : es).add(n.name);
  }

  // 4. Datos de la serie
  const tvStatus = tv?.status ?? (tm?.status ? TMDB_STATUS[tm.status] ?? null : null);
  const status = tvStatus === "Canceled" ? "Ended" : tvStatus;
  const episodesTv: any[] = tv?._embedded?.episodes ?? [];
  let synopsisEn = "";
  if (!(tm?.overview || "").trim() && !stripHtml(tv?.summary) && tmdbId) {
    // Sin sinopsis en español ni en TVMaze: la de TMDB en inglés
    const en = await tmdb(`/tv/${tmdbId}`, { language: "en-US" });
    synopsisEn = (en?.overview || "").trim();
  }
  const synopsisNew = (tm?.overview || "").trim() || stripHtml(tv?.summary) || synopsisEn;
  const trailer = pickTrailer(tm?.videos?.results);
  const castTv = (tv?._embedded?.cast ?? [])
    .filter((c: any) => c.person?.name)
    .slice(0, 12)
    .map((c: any) => ({
      actor: c.person.name,
      character: c.character?.name ?? "",
      image: c.character?.image?.medium ?? c.person?.image?.medium ?? "",
    }));
  const castTm = (tm?.credits?.cast ?? []).slice(0, 12).map((c: any) => ({
    actor: c.name,
    character: c.character ?? "",
    image: c.profile_path ? `${IMG}/w185${c.profile_path}` : "",
  }));
  const rating = tm?.vote_count >= 5 && tm?.vote_average
    ? Math.round(tm.vote_average * 10) / 10
    : tv?.rating?.average ?? null;

  const patch: Record<string, unknown> = {
    tv_type: String(tv?.type ?? (tm?.type === "Miniseries" ? "scripted" : "scripted")).toLowerCase(),
    tv_status: status,
    premiered: tv?.premiered ?? tm?.first_air_date ?? null,
    ended: status === "Ended" ? tv?.ended ?? tm?.last_air_date ?? null : null,
    rating,
    runtime: median(episodesTv.map((e) => e.runtime)) ?? tv?.averageRuntime ?? tm?.episode_run_time?.[0] ?? null,
    network_name: network?.name ?? null,
    genres: tm?.genres?.length ? genresEs(tm.genres.map((g: any) => g.name)) : genresEs(tv?.genres ?? []),
    poster_url: tm?.poster_path ? `${IMG}/w500${tm.poster_path}` : tv?.image?.medium ?? tv?.image?.original ?? null,
    synopsis_es: keepExtras(row.synopsis_es, synopsisNew),
    synopsis_source: tm?.overview || synopsisEn ? "tmdb" : tv?.summary ? "tvmaze" : null,
    us_platforms: [...us],
    es_platforms: [...es],
    characters: castTv.some((c: any) => c.image) ? castTv : castTm.length ? castTm : castTv,
    trailer_key: trailer?.key ?? null,
    trailer_lang: trailer?.lang ?? null,
    imdb_id: tv?.externals?.imdb ?? tm?.external_ids?.imdb_id ?? row.imdb_id,
    tvdb_id: tv?.externals?.thetvdb ?? tm?.external_ids?.tvdb_id ?? row.tvdb_id,
    tv_synced_at: new Date().toISOString(),
  };
  if (esPrograma(tv, tm, patch.genres as string | null)) patch.tv_type = "programa";
  if (tv?.id) patch.tvmaze_id = tv.id;
  if (tmdbId) patch.tmdb_id = tmdbId;
  if (!row.tvmaze_id && !tv && tm?.name) patch.title = tm.name;
  if (tm) {
    const t = titulos(tm, String(patch.title ?? row.title ?? ""), row.title_es);
    Object.assign(patch, { original_title: t.original_title, original_language: t.original_language, title_en: t.title_en, title_es: t.title_es });
    if (t.title && t.title !== row.title) patch.title = t.title;
  }

  // Lo que la administradora ha cambiado a mano no se toca.
  const lockMap: Record<string, string[]> = {
    title: ["title"], synopsis_es: ["synopsis_es", "synopsis_source"], poster_url: ["poster_url"],
    us_platforms: ["us_platforms"], es_platforms: ["es_platforms"], tv_status: ["tv_status"],
    genres: ["genres"], network_name: ["network_name"], runtime: ["runtime"], characters: ["characters"],
    rating: ["rating"], premiered: ["premiered"], tv_type: ["tv_type"],
  };
  for (const [field, cols] of Object.entries(lockMap)) if (locked.has(field)) for (const c of cols) delete patch[c];
  if (!patch.synopsis_es && row.synopsis_es) delete patch.synopsis_es;
  // Sin tráiler en TMDB se conserva el que haya (puede haberlo encontrado la app en YouTube).
  if (!trailer) { delete patch.trailer_key; delete patch.trailer_lang; }

  const { error } = await db.from("shows").update(patch).eq("id", row.id);
  if (error) throw new Error(`${row.title}: ${error.message}`);

  // 5. Episodios
  const { data: existing } = await db
    .from("episodes")
    .select("tvmaze_episode_id, season, number, overview, overview_lang, airdate, name_es, tmdb_episode_id")
    .eq("show_id", row.id);
  const known = new Map<string, any>((existing ?? []).map((e: any) => [`${e.season}-${e.number}`, e]));

  type EpRow = Record<string, unknown>;
  const rows: EpRow[] = [];
  const overviews = new Map<string, { text: string; lang: string; tmdbId?: number }>();
  const namesEs = new Map<string, { name: string; tmdbId: number }>();

  // Sinopsis desde TMDB: todas las temporadas a las que les falte algo, de 20 en 20 por consulta.
  // Primero en español; lo que siga sin texto se pide en inglés.
  if (tm?.seasons?.length) {
    const needing = (tm.seasons as any[])
      .filter((s) => s.season_number > 0)
      .filter((s) => {
        const eps = [...known.values()].filter((e) => e.season === s.season_number);
        if (!eps.length || (s.episode_count ?? 0) > eps.length) return true;
        return eps.some((e) => !e.overview || (e.overview_lang !== "es" && Date.parse(e.airdate) > Date.now() - 90 * 864e5));
      })
      .map((s) => s.season_number as number);
    const porTemporadas = async (nums: number[], language: string) => {
      const out: any[] = [];
      for (let i = 0; i < nums.length; i += 20) {
        const grupo = nums.slice(i, i + 20);
        const r = await tmdb(`/tv/${tmdbId}`, { language, append_to_response: grupo.map((n) => `season/${n}`).join(",") });
        for (const n of grupo) if (r?.[`season/${n}`]) out.push({ n, sd: r[`season/${n}`] });
      }
      return out;
    };
    for (const { n, sd } of await porTemporadas(needing, "es-ES")) {
      for (const ep of sd?.episodes ?? []) {
        const key = `${n}-${ep.episode_number}`;
        if (ep.overview?.trim()) overviews.set(key, { text: ep.overview.trim(), lang: "es", tmdbId: ep.id });
        const nm = String(ep.name ?? "").trim();
        if (nm && !/^(episodio|episode|cap[ií]tulo) \d+$/i.test(nm)) namesEs.set(key, { name: nm, tmdbId: ep.id });
        if (!tv && ep.air_date) {
          rows.push({
            tvmaze_episode_id: TMDB_EPISODE_OFFSET - Number(ep.id),
            show_id: row.id,
            season: n,
            number: ep.episode_number,
            name: ep.name || `Episodio ${ep.episode_number}`,
            airdate: ep.air_date,
            runtime: ep.runtime ?? null,
            episode_type: "regular",
            tmdb_episode_id: ep.id,
          });
        }
      }
    }
    // Temporadas con episodios ya emitidos sin texto en español ni en TVMaze: se pide el inglés de TMDB.
    const tvSummary = new Set(
      episodesTv.filter((e: any) => stripHtml(e.summary)).map((e: any) => `${e.season}-${e.number}`),
    );
    const hoy = new Date().toISOString().slice(0, 10);
    const sinTexto = needing.filter((n) =>
      [...known.values(), ...rows.map((r) => ({ season: r.season, number: r.number, airdate: r.airdate }))]
        .some((e: any) => e.season === n && e.airdate && e.airdate <= hoy &&
          !overviews.has(`${n}-${e.number}`) && !tvSummary.has(`${n}-${e.number}`) && !known.get(`${n}-${e.number}`)?.overview),
    );
    for (const { n, sd } of await porTemporadas(sinTexto, "en-US")) {
      for (const ep of sd?.episodes ?? []) {
        const key = `${n}-${ep.episode_number}`;
        if (!overviews.has(key) && ep.overview?.trim()) overviews.set(key, { text: ep.overview.trim(), lang: "en", tmdbId: ep.id });
      }
    }
  }

  for (const e of episodesTv) {
    if (e.season == null || e.number == null || !e.airdate) continue;
    rows.push({
      tvmaze_episode_id: e.id,
      show_id: row.id,
      season: e.season,
      number: e.number,
      name: e.name,
      airdate: e.airdate,
      runtime: e.runtime ?? null,
      episode_type: e.type ?? "regular",
    });
    const key = `${e.season}-${e.number}`;
    const en = stripHtml(e.summary);
    const prev = known.get(key);
    if (!overviews.has(key) && en && (!prev?.overview || prev.overview_lang !== "es")) {
      overviews.set(key, { text: en, lang: "en" });
    }
  }

  // Series de RTVE: lo que siga sin sinopsis en español en los últimos meses se busca en RTVE Play.
  if (cadenasTodas.some((n) => n === "RTVE" || n === "RTVE Play")) {
    const desde = new Date(Date.now() - 4 * 365 * 864e5).toISOString().slice(0, 10);
    const hoyIso = new Date().toISOString().slice(0, 10);
    const candidatos = new Map<string, string>(); // fecha → clave temporada-episodio
    for (const e of [...known.values(), ...rows] as any[]) {
      const key = `${e.season}-${e.number}`;
      if (!e.airdate || e.airdate < desde || e.airdate > hoyIso) continue;
      if (overviews.get(key)?.lang === "es" || (known.get(key)?.overview && known.get(key)?.overview_lang === "es")) continue;
      candidatos.set(e.airdate, key);
    }
    if (candidatos.size) {
      const porFecha = await rtveSinopsis(row.title, [...candidatos.keys()].sort()[0]);
      for (const [fecha, key] of candidatos) {
        const texto = porFecha.get(fecha);
        if (texto) overviews.set(key, { text: texto, lang: "es" });
      }
    }
  }

  // Todas las filas llevan las mismas columnas. Lo que no llega nuevo se conserva del valor anterior,
  // así nunca se borra una sinopsis o un título en español ya guardados.
  const upserts: EpRow[] = rows.map((r) => {
    const key = `${r.season}-${r.number}`;
    const prev = known.get(key);
    const ov = overviews.get(key);
    const nameEs = namesEs.get(key);
    const keepPrevEs = prev?.overview && prev.overview_lang === "es";
    return {
      ...r,
      overview: ov?.lang === "es" ? ov.text : keepPrevEs ? prev.overview : ov?.text ?? prev?.overview ?? null,
      overview_lang: ov?.lang === "es" ? "es" : keepPrevEs ? "es" : ov?.lang ?? prev?.overview_lang ?? null,
      name_es: nameEs?.name ?? prev?.name_es ?? null,
      tmdb_episode_id: ov?.tmdbId ?? nameEs?.tmdbId ?? (r.tmdb_episode_id as number | undefined) ?? prev?.tmdb_episode_id ?? null,
    };
  });
  for (let i = 0; i < upserts.length; i += 500) {
    const { error: epErr } = await db.from("episodes").upsert(upserts.slice(i, i + 500), { onConflict: "tvmaze_episode_id" });
    if (epErr) throw new Error(`${row.title} episodios: ${epErr.message}`);
  }

  // Renovación anunciada sin fechas: TMDB o TVMaze ya tienen la temporada nueva aunque no haya episodios
  // con fecha. La base de datos comprueba que sea nueva y que la serie se siga (noticias automáticas).
  const temporadaGuardada = Math.max(0, ...(existing ?? []).map((e: any) => Number(e.season) || 0));
  const temporadaAnunciada = Math.max(
    0,
    ...((tm?.seasons ?? []) as any[]).map((s) => Number(s.season_number) || 0),
    ...episodesTv.map((e: any) => Number(e.season) || 0),
  );
  if (temporadaGuardada >= 1 && temporadaAnunciada > temporadaGuardada) {
    const { error: renErr } = await db.rpc("sv_anotar_renovacion", { p_show: row.id, p_temporada: temporadaAnunciada });
    if (renErr) console.warn(`${row.title} renovación: ${renErr.message}`);
  }

  // Series sin TVMaze: quitar episodios antiguos guardados con otro identificador.
  if (!tv && rows.length) {
    const fresh = new Set(rows.map((r) => `${r.season}-${r.number}`));
    const old = (existing ?? [])
      .filter((e: any) => e.tvmaze_episode_id > 0 && fresh.has(`${e.season}-${e.number}`))
      .map((e: any) => e.tvmaze_episode_id);
    for (let i = 0; i < old.length; i += 200) await db.from("episodes").delete().in("tvmaze_episode_id", old.slice(i, i + 200));
    await db.rpc("merge_manual_episodes", { p_show_id: row.id });
  }

  // Episodios que TVMaze ya no tiene (cambios de numeración): se quitan.
  if (tv && episodesTv.length) {
    const keep = new Set(rows.map((r) => Number(r.tvmaze_episode_id)));
    const stale = (existing ?? []).map((e: any) => e.tvmaze_episode_id).filter((id: number) => id > 0 && !keep.has(id));
    for (let i = 0; i < stale.length; i += 200) {
      await db.from("episodes").delete().in("tvmaze_episode_id", stale.slice(i, i + 200));
    }
    await db.rpc("merge_manual_episodes", { p_show_id: row.id });
  }

  return "ok";
}

async function discoverStep(db: Db, deadline: number) {
  const { data: state } = await db.from("catalog_sync").select("*").eq("id", 1).single();
  let index = state?.discover_index ?? 0;
  let page = state?.discover_page ?? 1;
  let round = state?.discover_round ?? 0;
  if (index >= DISCOVER_TARGETS.length) { index = 0; page = 1; round += 1; }
  const target = DISCOVER_TARGETS[index];

  const data = await tmdb(`/discover/tv?${target.query}`, {
    sort_by: "first_air_date.desc",
    "first_air_date.lte": new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10),
    with_type: "0|2|4",
    include_adult: "false",
    page: String(page),
  });
  const results: any[] = data?.results ?? [];
  let added = 0;
  let finished = true;

  if (results.length) {
    const ids = results.map((r) => r.id);
    const { data: have } = await db.from("shows").select("tmdb_id").in("tmdb_id", ids);
    const haveSet = new Set((have ?? []).map((r: any) => r.tmdb_id));
    for (const item of results) {
      if (haveSet.has(item.id)) continue;
      if (Date.now() > deadline) { finished = false; break; }
      const ext = await tmdb(`/tv/${item.id}/external_ids`);
      let tvmazeId: number | null = null;
      if (ext?.imdb_id) tvmazeId = (await tvmaze(`/lookup/shows?imdb=${ext.imdb_id}`))?.id ?? null;
      if (!tvmazeId && ext?.tvdb_id) tvmazeId = (await tvmaze(`/lookup/shows?thetvdb=${ext.tvdb_id}`))?.id ?? null;

      if (tvmazeId) {
        const { data: already } = await db.from("shows").select("id, tmdb_id").eq("tvmaze_id", tvmazeId).maybeSingle();
        if (already) {
          if (!already.tmdb_id) await db.from("shows").update({ tmdb_id: item.id }).eq("id", already.id);
          continue;
        }
      }
      const { error } = await db.from("shows").insert({
        tvmaze_id: tvmazeId,
        tmdb_id: item.id,
        imdb_id: ext?.imdb_id ?? null,
        tvdb_id: ext?.tvdb_id ?? null,
        title: item.name,
        original_title: item.original_name || null,
        original_language: item.original_language || null,
        title_es: item.name && item.name !== item.original_name ? item.name : null,
        tv_type: "scripted",
        premiered: item.first_air_date || null,
        poster_url: item.poster_path ? `${IMG}/w500${item.poster_path}` : null,
        synopsis_es: item.overview || null,
        rating: item.vote_count >= 5 ? Math.round(item.vote_average * 10) / 10 : null,
      });
      if (!error) added += 1;
    }
  }

  if (finished) {
    const lastPage = !results.length || page >= Math.min(data?.total_pages ?? 1, target.maxPages);
    if (lastPage) { index += 1; page = 1; } else page += 1;
  }
  await db.from("catalog_sync").update({ discover_index: index, discover_page: page, discover_round: round }).eq("id", 1);
  return { target: target.label, page, added };
}

async function syncBatch(db: Db, started: number) {
  const now = Date.now();
  const iso = (ms: number) => new Date(now - ms).toISOString();
  // Primero las nunca sincronizadas; luego las que están en emisión (cada 12 h); el resto cada 3 días.
  const { data: shows, error } = await db
    .from("shows")
    .select("id, tvmaze_id, tmdb_id, tvdb_id, imdb_id, title, title_es, synopsis_es, admin_locked, premiered, tv_status, tv_type")
    .or("tv_type.is.null,tv_type.neq.movie")
    .or(
      `tv_synced_at.is.null,and(tv_status.in.(Running,"To Be Determined","In Development",Pilot),tv_synced_at.lt.${iso(12 * 3600e3)}),tv_synced_at.lt.${iso(72 * 3600e3)}`,
    )
    .order("tv_synced_at", { ascending: true, nullsFirst: true })
    .limit(140);
  if (error) throw new Error(error.message);

  let synced = 0;
  const failures: string[] = [];
  for (const show of (shows ?? []) as ShowRow[]) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    try {
      await syncShow(db, show);
      synced += 1;
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
      await db.from("shows").update({ tv_synced_at: new Date().toISOString() }).eq("id", show.id);
    }
  }
  await db.from("catalog_sync").update({ last_synced_at: new Date().toISOString() }).eq("id", 1);
  return { synced, failed: failures.length, failures: failures.slice(0, 5) };
}

async function isAllowed(req: Request, db: Db): Promise<boolean> {
  const secret = req.headers.get("x-cron-secret");
  if (CRON_SECRET && secret === CRON_SECRET) return true;
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data } = await db.auth.getUser(token);
  if (!data?.user) return false;
  const { data: profile } = await db.from("profiles").select("is_admin").eq("id", data.user.id).maybeSingle();
  return profile?.is_admin === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  const started = Date.now();
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });
    if (!(await isAllowed(req, db))) return json({ error: "No autorizado" }, 401);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

    if (body.mode === "show") {
      const { data: row } = await db
        .from("shows")
        .select("id, tvmaze_id, tmdb_id, tvdb_id, imdb_id, title, title_es, synopsis_es, admin_locked, premiered")
        .eq("id", Number(body.showId))
        .maybeSingle();
      if (!row) return json({ error: "Serie no encontrada" }, 404);
      return json({ result: await syncShow(db, row as ShowRow) });
    }

    const discovered = await discoverStep(db, started + DISCOVER_BUDGET_MS).catch((e) => ({ error: String(e) }));
    const batch = await syncBatch(db, started);
    return json({ discovered, ...batch, ms: Date.now() - started });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Error desconocido" }, 500);
  }
});
