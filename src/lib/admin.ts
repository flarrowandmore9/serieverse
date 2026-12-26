import { FUNCTIONS_URL, SUPABASE_ANON_KEY, supabase } from '@/lib/supabase';

async function callSync(body: Record<string, unknown>): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(`${FUNCTIONS_URL}/sync-catalog`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${data.session?.access_token ?? ''}`,
    },
    body: JSON.stringify(body),
  });
}

/** Actualiza una serie al momento (datos, plataformas, tráiler, episodios y sinopsis). */
export async function syncShowNow(showId: number): Promise<void> {
  const response = await callSync({ mode: 'show', showId });
  if (!response.ok) throw new Error('No se pudo actualizar la serie.');
}
import { saveSyncedEpisodes } from '@/lib/externalSync';
import type { Character, Episode, EpisodeRole, Profile, ShowListItem, SpecialTag, Suggestion, SuggestionStatus } from '@/lib/types';

export type ShowInput = {
  tvmaze_id: number | null;
  imdb_id: string | null;
  title: string;
  synopsis_es: string | null;
  us_platforms: string[];
  es_platforms: string[];
};

export type ShowPatch = {
  tvmaze_id?: number | null;
  rating?: number | null;
  title: string;
  synopsis_es: string | null;
  us_platforms: string[];
  es_platforms: string[];
  tv_status: string | null;
  genres: string | null;
  network_name: string | null;
  poster_url: string | null;
  runtime: number | null;
  characters: Character[];
};

export type EpisodePatch = {
  show_id?: number;
  season?: number;
  number?: number;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
  episode_type?: string | null;
  role_override?: EpisodeRole | null;
  special_tag?: SpecialTag;
};

export async function fetchAllProfiles(): Promise<Profile[]> {
  const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Profile[];
}

export async function deleteUserAccount(userId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_user', { target: userId });
  if (error) throw new Error(error.message);
}

export async function fetchSuggestions(): Promise<Suggestion[]> {
  const { data, error } = await supabase.from('suggestions').select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Suggestion[];
}

export async function setSuggestionStatus(id: number, status: SuggestionStatus): Promise<void> {
  const { error } = await supabase.from('suggestions').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteSuggestion(id: number): Promise<void> {
  const { error } = await supabase.from('suggestions').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function updateShow(id: number, patch: Record<string, any>): Promise<ShowListItem> {
  const cleanPatch = { ...patch };
  delete cleanPatch.show_type;
  delete cleanPatch.franchise;

  const { data, error } = await supabase
    .from('shows')
    .update(cleanPatch)
    .eq('id', id)
    .select('id, tvmaze_id, title, poster_url, synopsis_es, genres, tv_status, premiered, rating, imdb_id, network_name, us_platforms, es_platforms')
    .single();

  if (error) throw new Error(error.message);
  return data as ShowListItem;
}

export async function deleteShow(id: number): Promise<void> {
  const { error } = await supabase.from('shows').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function addShow(showData: Record<string, any>) {
  const { episodes, ...safeShowData } = showData;
  let extraData: Record<string, any> = {};
  let episodesToInsert: any[] = Array.isArray(episodes) ? episodes : [];

  const hasPreloadedDetails =
    Boolean(safeShowData.poster_url) ||
    Boolean(safeShowData.synopsis_es) ||
    Boolean(safeShowData.network_name) ||
    episodesToInsert.length > 0;

  if (safeShowData.tvmaze_id && !hasPreloadedDetails) {
    try {
      const res = await fetch(`https://api.tvmaze.com/shows/${safeShowData.tvmaze_id}?embed[]=episodes&embed[]=cast`);
      if (res.ok) {
        const data = await res.json();
        const networkName = data.network?.name ?? data.webChannel?.name ?? null;

        extraData = {
          title: data.name || safeShowData.title,
          synopsis_es: data.summary ? String(data.summary).replace(/<[^>]*>/g, '').trim() : null,
          poster_url: data.image?.original ?? data.image?.medium ?? null,
          rating: data.rating?.average ?? null,
          tv_status: data.status ?? null,
          premiered: data.premiered ?? null,
          genres: Array.isArray(data.genres) ? data.genres.join(', ') : null,
          network_name: networkName,
          runtime: data.averageRuntime ?? data.runtime ?? null,
          characters: (data._embedded?.cast ?? [])
            .slice(0, 12)
            .map((c: any) => ({
              actor: c.person?.name,
              character: c.character?.name,
              image: c.character?.image?.medium ?? '',
            }))
            .filter((c: any) => c.actor),
        };

        const rawEpisodes = data._embedded?.episodes ?? [];
        episodesToInsert = rawEpisodes
          .filter((e: any) => e.season !== null && e.number !== null && e.airdate)
          .map((e: any) => ({
            tvmaze_episode_id: e.id,
            season: e.season,
            number: e.number,
            name: e.name,
            airdate: e.airdate,
            runtime: e.runtime,
            episode_type: e.type ?? 'regular',
          }));
      }
    } catch (err) {
      console.error('Error al obtener datos externos al añadir:', err);
    }
  }

  const payload: Record<string, any> = {
    ...safeShowData,
    ...extraData,
    tv_type: safeShowData.tv_type ?? 'scripted',
    tv_synced_at: new Date().toISOString(),
  };

  let savedShow: any = null;

  if (payload.tvmaze_id) {
    const { data: existing, error: lookupError } = await supabase
      .from('shows')
      .select('*')
      .eq('tvmaze_id', payload.tvmaze_id)
      .maybeSingle();

    if (lookupError) throw new Error(lookupError.message);

    if (existing) {
      const { data: updated, error: updateError } = await supabase
        .from('shows')
        .update(payload)
        .eq('id', existing.id)
        .select()
        .single();

      if (updateError) throw new Error(updateError.message);
      savedShow = updated;
    }
  }

  if (!savedShow) {
    const { data, error } = await supabase
      .from('shows')
      .insert([payload])
      .select()
      .single();

    if (error) throw new Error(error.message);
    savedShow = data;
  }

  if (episodesToInsert.length > 0 && savedShow?.id) {
    await saveSyncedEpisodes(savedShow.id, episodesToInsert);
  }

  return savedShow;
}

/** Todos los episodios guardados de una serie, de 1.000 en 1.000, con las copias repetidas incluidas. */
export async function fetchEpisodesForAdmin(showId: number): Promise<Episode[]> {
  const todos: Episode[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase
      .from('episodes')
      .select('tvmaze_episode_id, show_id, season, number, name, airdate, runtime, episode_type, role_override, special_tag')
      .eq('show_id', showId)
      .order('season', { ascending: true })
      .order('number', { ascending: true })
      .order('tvmaze_episode_id')
      .range(desde, desde + 999);
    if (error) throw new Error(error.message);
    todos.push(...((data ?? []) as Episode[]));
    if ((data ?? []).length < 1000) return todos;
  }
}

export async function updateEpisode(episodeId: number, patch: EpisodePatch): Promise<void> {
  const { data, error } = await supabase
    .from('episodes')
    .update(patch)
    .eq('tvmaze_episode_id', episodeId)
    .select('tvmaze_episode_id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('No se actualizó ningún episodio.');
}

/** Traduce el error de la base de datos a una frase en español que diga qué hacer. Nunca enseña texto técnico. */
export function explicarError(error: unknown): string {
  const e = error as { message?: unknown; details?: unknown; code?: unknown } | null;
  const texto =
    error instanceof Error
      ? error.message
      : e && typeof e === 'object' && typeof e.message === 'string'
        ? [e.message, typeof e.details === 'string' ? e.details : ''].filter(Boolean).join(' · ')
        : typeof error === 'string'
          ? error
          : '';
  const t = `${typeof e?.code === 'string' ? e.code : ''} ${texto}`.toLowerCase();
  if (t.includes('statement timeout') || t.includes('57014')) return 'El servidor ha tardado demasiado. Espera unos segundos y pulsa otra vez.';
  if (t.includes('pgrst202') || t.includes('could not find the function')) return 'Falta aplicar en la base de datos los cambios de la versión 8. Hasta entonces no se puede guardar.';
  if (t.includes('failed to fetch') || t.includes('network') || t.includes('load failed')) return 'Sin conexión con el servidor. Revisa internet y vuelve a probar.';
  if (t.includes('jwt') || t.includes('not authenticated') || t.includes('401')) return 'La sesión ha caducado. Sal y vuelve a entrar en tu cuenta.';
  if (t.includes('solo') && t.includes('admin')) return 'Esta cuenta no tiene permiso de administración.';
  if (t.includes('row-level security') || t.includes('permission denied')) return 'Esta cuenta no tiene permiso para guardar esto. Entra con la cuenta de administración.';
  if (t.includes('invalid input syntax for type date')) return 'La fecha no es válida. Corrígela o déjala vacía.';
  if (t.includes('out of range') || t.includes('invalid input syntax')) return 'Alguno de los números no es válido. Revísalos y vuelve a guardar.';
  if (t.includes('duplicate key') || t.includes('23505')) return 'Ya existe uno igual. Cambia el número o el nombre.';
  if (t.includes('violates check constraint')) return 'Alguno de los datos elegidos no es válido. Revísalos y vuelve a guardar.';
  if (t.includes('foreign key')) return 'La serie ya no existe en el catálogo.';
  // Los avisos propios de la base de datos ya vienen en español.
  if (texto && /[áéíóúñ¿¡]|\b(la|el|una?|no|ya|esa?|esta?|serie|carpeta|episodio|temporada|sesión)\b/i.test(texto) && !/\b(the|of|error:|column|relation|function|value|violates|null)\b/i.test(texto)) return texto;
  return 'No se ha podido completar. Vuelve a intentarlo dentro de un momento.';
}

export type ResultadoEpisodio = { existia: boolean; episodio: Episode };

/**
 * Guarda un episodio en una sola llamada. Si la serie ya tiene ese número en esa temporada
 * (por ejemplo, el que trae TVMaze), actualiza ese mismo en vez de crear una copia.
 * Título, fecha y duración son opcionales.
 */
export async function guardarEpisodioNuevo(input: {
  showId: number;
  season: number;
  number: number;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
  role_override?: EpisodeRole | null;
  special_tag?: SpecialTag;
}): Promise<ResultadoEpisodio> {
  const { data, error } = await supabase.rpc('admin_guardar_episodio', {
    p_show_id: input.showId,
    p_season: input.season,
    p_number: input.number,
    p_name: input.name?.trim() || null,
    p_airdate: input.airdate || null,
    p_runtime: input.runtime,
    p_role: input.role_override && input.role_override !== 'regular' ? input.role_override : null,
    p_tag: input.special_tag ?? null,
  });
  if (error) throw new Error(explicarError(error));
  const r = data as ResultadoEpisodio | null;
  if (!r?.episodio) throw new Error('El servidor no ha confirmado el episodio. Vuelve a intentarlo.');
  return r;
}

export async function deleteEpisode(episodeId: number): Promise<void> {
  const { error } = await supabase.from('episodes').delete().eq('tvmaze_episode_id', episodeId);
  if (error) throw new Error(error.message);
}

export type AppSetting = { key: string; value: string };

export async function fetchAppSettings(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('app_settings').select('key, value');
  if (error) throw new Error(error.message);
  return Object.fromEntries((data as AppSetting[] ?? []).map((row) => [row.key, row.value]));
}

export async function upsertAppSetting(key: string, value: string): Promise<void> {
  const { error } = await supabase
    .from('app_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
}

export async function triggerCatalogSync(): Promise<void> {
  const response = await callSync({ mode: 'sync' });

  if (!response.ok) {
    throw new Error('No se pudo sincronizar el catálogo.');
  }
}