// Busca el tráiler oficial de una serie, comprueba que se pueda ver dentro de la app y lo guarda.
// 1) TMDB (solo vídeos de YouTube). 2) Búsqueda en YouTube, aceptando solo canales de la propia
// cadena o plataforma de la serie. Si no hay ninguno seguro, lo dice: nunca guarda uno dudoso.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const TMDB_KEY = Deno.env.get("TMDB_API_KEY") ?? "";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Video = { key: string; lang: string };
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();
const junto = (s: string) => fold(s).replace(/ /g, "");

/** ok: se puede incrustar · bloqueado: existe, pero YouTube no deja verlo fuera · no: ya no existe. */
async function estado(key: string): Promise<"ok" | "bloqueado" | "no"> {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${key}`)}`);
    if (r.ok) return "ok";
    return r.status === 401 || r.status === 403 ? "bloqueado" : r.status === 429 || r.status >= 500 ? "ok" : "no";
  } catch {
    return "ok";
  }
}

async function deTmdb(show: any): Promise<Video[]> {
  if (!TMDB_KEY) return [];
  const get = async (path: string, p: Record<string, string> = {}) => {
    const r = await fetch(`https://api.themoviedb.org/3${path}?${new URLSearchParams({ api_key: TMDB_KEY, language: "es-ES", ...p })}`).catch(() => null);
    return r?.ok ? await r.json() : null;
  };
  let id = show.tmdb_id;
  if (!id && show.imdb_id) id = (await get(`/find/${show.imdb_id}`, { external_source: "imdb_id" }))?.tv_results?.[0]?.id;
  if (!id) return [];
  const lista = ((await get(`/tv/${id}/videos`, { include_video_language: "es,en,null" }))?.results ?? [])
    .filter((v: any) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
  const nota = (v: any) => (v.iso_639_1 === "es" ? 100 : v.iso_639_1 === "en" ? 50 : 0) + (v.type === "Trailer" ? 20 : 0) + (v.official ? 10 : 0);
  return lista.sort((a: any, b: any) => nota(b) - nota(a)).map((v: any) => ({ key: v.key, lang: v.iso_639_1 ?? "" }));
}

async function deYoutube(show: any): Promise<Video[]> {
  const casas = [show.network_name, ...(show.es_platforms ?? []), ...(show.us_platforms ?? [])]
    .filter(Boolean).map((n: string) => junto(n)).filter((n: string) => n.length >= 3);
  if (!casas.length) return [];
  const titulos = [show.title, show.title_es, show.original_title].filter(Boolean).map((t: string) => fold(t)).filter(Boolean);
  const res = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
    body: JSON.stringify({
      context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "es", gl: "ES" } },
      query: `${show.title} tráiler oficial ${show.network_name ?? ""}`,
    }),
  }).catch(() => null);
  if (!res?.ok) return [];
  const vistos: any[] = [];
  const recorre = (o: any) => {
    if (Array.isArray(o)) o.forEach(recorre);
    else if (o && typeof o === "object") {
      if (o.videoRenderer) vistos.push(o.videoRenderer);
      else Object.values(o).forEach(recorre);
    }
  };
  recorre(await res.json().catch(() => null));
  const out: (Video & { nota: number })[] = [];
  for (const v of vistos.slice(0, 20)) {
    const titulo = fold((v.title?.runs ?? []).map((r: any) => r.text).join(""));
    const canal = junto(v.ownerText?.runs?.[0]?.text ?? "");
    const [m, s] = String(v.lengthText?.simpleText ?? "").split(":").map(Number);
    const segundos = m * 60 + s;
    const esTrailer = /\b(trailer|teaser)\b/.test(titulo);
    const esDeLaSerie = titulos.some((t) => ` ${titulo} `.includes(` ${t} `));
    // El canal tiene que ser de la casa: «atresplayer», «Netflix España», «Movistar Plus+»…
    const oficial = casas.some((c: string) => canal === c || canal.startsWith(c) || (canal.length >= 4 && c.startsWith(canal)));
    if (!esTrailer || !esDeLaSerie || !oficial || !(segundos >= 10 && segundos <= 360)) continue;
    out.push({ key: v.videoId, lang: "es", nota: (/\btrailer\b/.test(titulo) ? 20 : 0) + (/\boficial\b/.test(titulo) ? 10 : 0) - (/\btemporada [2-9]/.test(titulo) ? 5 : 0) });
  }
  return out.sort((a, b) => b.nota - a.nota);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  try {
    const { showId, fallida } = await req.json().catch(() => ({}));
    const id = Number(showId);
    if (!Number.isInteger(id) || id <= 0) return json({ error: "Falta la serie" }, 400);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: show } = await db
      .from("shows")
      .select("id, title, title_es, original_title, tmdb_id, imdb_id, network_name, es_platforms, us_platforms, trailer_key, trailer_lang")
      .eq("id", id)
      .maybeSingle();
    if (!show) return json({ error: "Serie no encontrada" }, 404);

    let bloqueado: string | null = null;
    // «fallida»: la app ha intentado ver ese vídeo y YouTube no ha dejado.
    const mala = typeof fallida === "string" && /^[\w-]{6,20}$/.test(fallida) ? fallida : null;
    if (show.trailer_key && show.trailer_key !== mala) {
      const e = await estado(show.trailer_key);
      if (e === "ok") return json({ key: show.trailer_key, lang: show.trailer_lang ?? "", guardado: true });
      if (e === "bloqueado") bloqueado = show.trailer_key;
    } else if (mala) bloqueado = mala;
    // Si el que falla se deja ver en general (solo está cerrado en ese país), no se quita a los demás.
    const conservar = show.trailer_key && show.trailer_key === mala && (await estado(mala)) === "ok";

    for (const buscar of [deTmdb, deYoutube]) {
      for (const v of (await buscar(show)).slice(0, 4)) {
        if (v.key === mala) continue;
        const e = await estado(v.key);
        if (e === "ok") {
          if (!conservar) await db.from("shows").update({ trailer_key: v.key, trailer_lang: v.lang }).eq("id", id);
          return json({ key: v.key, lang: v.lang, guardado: !conservar });
        }
        if (e === "bloqueado") bloqueado ??= v.key;
      }
    }
    return json({ key: null, motivo: bloqueado ? "bloqueado" : "sin_oficial", externo: bloqueado });
  } catch (err) {
    console.error(err);
    return json({ error: "No se pudo buscar el tráiler" }, 500);
  }
});
