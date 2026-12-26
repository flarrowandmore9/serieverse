import { supabase } from '@/lib/supabase';
import type { EstadoSeguir, SeguirItem, ShowProgress, WatchStats } from '@/lib/types';

// Episodios vistos. Con cuenta se guardan en la nube; sin cuenta, en este dispositivo.
const LOCAL_KEY = 'serieverse_vistos';

function readLocal(): Set<number> {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return new Set(raw ? (JSON.parse(raw) as number[]) : []);
  } catch {
    return new Set();
  }
}

function writeLocal(set: Set<number>) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([...set]));
  } catch {
    // Sin espacio: se ignora
  }
}

async function userId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function fetchWatchedIds(showId: number): Promise<Set<number>> {
  const uid = await userId();
  if (!uid) return readLocal();
  const vistos = new Set<number>();
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.from('user_watched').select('episode_id').eq('show_id', showId).order('episode_id').range(desde, desde + 999);
    if (error) throw new Error(error.message);
    (data ?? []).forEach((r) => vistos.add(r.episode_id as number));
    if ((data ?? []).length < 1000) return vistos;
  }
}

/** Marca o desmarca episodios. Solo cuenta los ya emitidos (lo comprueba también la base de datos). */
export async function setWatched(episodeIds: number[], watched: boolean): Promise<void> {
  if (!episodeIds.length) return;
  const uid = await userId();
  if (!uid) {
    const set = readLocal();
    for (const id of episodeIds) {
      if (watched) set.add(id);
      else set.delete(id);
    }
    writeLocal(set);
    return;
  }
  const { error } = await supabase.rpc('mark_watched_bulk', { p_episode_ids: episodeIds, p_watched: watched });
  if (error) throw new Error(error.message);
  notifyChange();
}

/** Al iniciar sesión se suben los vistos guardados en el dispositivo. */
export async function uploadLocalWatched(): Promise<void> {
  const set = readLocal();
  if (!set.size || !(await userId())) return;
  const { error } = await supabase.rpc('mark_watched_bulk', { p_episode_ids: [...set], p_watched: true });
  if (!error) localStorage.removeItem(LOCAL_KEY);
}

export async function fetchProgress(): Promise<ShowProgress[]> {
  const { data, error } = await supabase.rpc('my_progress');
  if (error) throw new Error(error.message);
  return (data ?? []) as ShowProgress[];
}

export async function fetchSeguir(): Promise<SeguirItem[]> {
  const { data, error } = await supabase.rpc('my_seguir');
  if (error) throw new Error(error.message);
  return (data ?? []) as SeguirItem[];
}

/** Pausa, quita o retoma una serie en Seguir viendo. Con null vuelve a como estaba. */
export async function setEstadoSeguir(showId: number, estado: EstadoSeguir | null): Promise<void> {
  const uid = await userId();
  if (!uid) throw new Error('Inicia sesión');
  const { error } = estado
    ? await supabase.from('user_seguir').upsert({ user_id: uid, show_id: showId, estado, cambiado: new Date().toISOString() }, { onConflict: 'user_id,show_id' })
    : await supabase.from('user_seguir').delete().eq('user_id', uid).eq('show_id', showId);
  if (error) throw new Error(error.message);
  notifyChange();
}

export async function fetchStats(): Promise<WatchStats | null> {
  const { data, error } = await supabase.rpc('my_stats');
  if (error) throw new Error(error.message);
  return ((data ?? [])[0] ?? null) as WatchStats | null;
}

export async function fetchWidgetKey(): Promise<string | null> {
  const { data, error } = await supabase.rpc('my_widget_key');
  if (error) return null;
  return data as string;
}

// Aviso al resto de la app (y a los widgets del móvil) de que algo ha cambiado.
const listeners = new Set<() => void>();
export function onWatchedChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function notifyChange() {
  listeners.forEach((fn) => fn());
  window.SerieVerseNativo?.refrescarWidgets?.();
}
