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

export type NewEpisodeInput = {
  show_id: number;
  season: number;
  number: number;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
  episode_type: string | null;
  special_tag: SpecialTag;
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

export async function fetchEpisodesForAdmin(showId: number): Promise<Episode[]> {
  const { data, error } = await supabase
    .from('episodes')
    .select('tvmaze_episode_id, show_id, season, number, name, airdate, runtime, episode_type, role_override, special_tag')
    .eq('show_id', showId)
    .order('season', { ascending: true })
    .order('number', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Episode[];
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

export async function addManualEpisode(input: {
  showId: number;
  season: number;
  number: number;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
}): Promise<number> {
  const { data, error } = await supabase.rpc('admin_add_episode', {
    p_show_id: input.showId,
    p_season: input.season,
    p_number: input.number,
    p_name: input.name,
    p_airdate: input.airdate,
    p_runtime: input.runtime,
    p_episode_type: 'regular',
  });
  if (error) throw new Error(error.message);
  return data as number;
}

export async function addEpisode(input: NewEpisodeInput): Promise<number> {
  const { data, error } = await supabase.rpc('admin_add_episode', {
    p_show_id: input.show_id,
    p_season: input.season,
    p_number: input.number,
    p_name: input.name,
    p_airdate: input.airdate,
    p_runtime: input.runtime,
    p_episode_type: input.episode_type,
  });
  if (error) throw new Error(error.message);
  return data as number;
}

/** Traduce el error de la base de datos a algo que se entienda, sin perder el detalle. */
export function explicarError(error: unknown): string {
  const e = error as { message?: unknown; details?: unknown; hint?: unknown } | null;
  const texto =
    error instanceof Error
      ? error.message
      : e && typeof e === 'object' && typeof e.message === 'string'
        ? [e.message, typeof e.details === 'string' ? e.details : ''].filter(Boolean).join(' · ')
        : typeof error === 'string'
          ? error
          : '';
  const t = texto.toLowerCase();
  if (!texto) return 'Error desconocido.';
  if (t.includes('failed to fetch') || t.includes('network')) return 'Sin conexión con el servidor. Revisa internet y vuelve a probar.';
  if (t.includes('jwt') || t.includes('not authenticated') || t.includes('401')) return 'La sesión ha caducado. Sal y vuelve a entrar en tu cuenta.';
  if (t.includes('solo') && t.includes('admin')) return 'Esta cuenta no tiene permiso de administración.';
  if (t.includes('row-level security') || t.includes('permission denied')) return 'Esta cuenta no tiene permiso para guardar episodios.';
  if (t.includes('invalid input syntax for type date')) return 'La fecha no es válida.';
  if (t.includes('violates check constraint')) return 'El tipo de episodio elegido no es válido.';
  if (t.includes('foreign key')) return 'La serie ya no existe en el catálogo.';
  return texto;
}

export type ResultadoEpisodio = { id: number; existia: boolean };

/**
 * Guarda un episodio nuevo. Si esa serie ya tiene ese número en esa temporada
 * (por ejemplo, el que trae TVMaze), actualiza ese mismo en vez de crear una copia
 * que luego quedaría escondida.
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
  const { data: previos, error: errorPrevio } = await supabase
    .from('episodes')
    .select('tvmaze_episode_id, name, airdate, runtime')
    .eq('show_id', input.showId)
    .eq('season', input.season)
    .eq('number', input.number)
    .order('tvmaze_episode_id', { ascending: false });
  if (errorPrevio) throw new Error(explicarError(errorPrevio));

  const nombre = input.name?.trim() || null;
  const previo = (previos ?? [])[0] as { tvmaze_episode_id: number; name: string | null; airdate: string | null; runtime: number | null } | undefined;

  if (previo) {
    const patch: EpisodePatch = {
      name: nombre ?? previo.name,
      airdate: input.airdate ?? previo.airdate,
      runtime: input.runtime ?? previo.runtime,
    };
    if (input.role_override !== undefined) patch.role_override = input.role_override;
    if (input.special_tag !== undefined) patch.special_tag = input.special_tag;
    try {
      await updateEpisode(previo.tvmaze_episode_id, patch);
    } catch (e) {
      throw new Error(explicarError(e));
    }
    return { id: previo.tvmaze_episode_id, existia: true };
  }

  const { data, error } = await supabase.rpc('admin_add_episode', {
    p_show_id: input.showId,
    p_season: input.season,
    p_number: input.number,
    p_name: nombre,
    p_airdate: input.airdate,
    p_runtime: input.runtime,
    p_episode_type: 'regular',
  });
  if (error) throw new Error(explicarError(error));
  const id = Number(data);
  if (!Number.isFinite(id)) throw new Error('El servidor no devolvió el episodio creado.');

  if ((input.role_override && input.role_override !== 'regular') || input.special_tag) {
    try {
      await updateEpisode(id, {
        name: nombre,
        airdate: input.airdate,
        runtime: input.runtime,
        role_override: input.role_override ?? null,
        special_tag: input.special_tag ?? null,
      });
    } catch (e) {
      throw new Error(`El episodio se creó, pero no se pudo guardar su tipo: ${explicarError(e)}`);
    }
  }
  return { id, existia: false };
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