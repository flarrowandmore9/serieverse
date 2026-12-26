import { supabase } from '@/lib/supabase';
import type { ListEntry, ListMembership } from '@/lib/types';

async function pedirCarpetas(): Promise<string[]> {
  const { data, error } = await supabase
    .from('user_folders')
    .select('name')
    .order('orden', { nullsFirst: false })
    .order('created_at')
    .order('name');
  if (error?.code === '42703') {
    // La base de datos aún no tiene el orden propio (cambios de la versión 8 sin aplicar).
    const { data: viejas, error: otro } = await supabase.from('user_folders').select('name').order('created_at').order('name');
    if (otro) throw new Error(otro.message);
    const nombres = (viejas ?? []).map((row) => row.name as string);
    return nombres.includes('Favoritas') ? ['Favoritas', ...nombres.filter((n) => n !== 'Favoritas')] : nombres;
  }
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.name as string);
}

/** Carpeta en la que cae una serie nueva: General, como siempre; si ya no existe, la primera que haya. */
export function carpetaDeEntrada(carpetas: string[]): string {
  return carpetas.find((c) => c === 'General') ?? carpetas.find((c) => c !== 'Favoritas') ?? carpetas[0] ?? 'General';
}

// Cada ficha del catálogo necesita saber en qué carpeta está su serie. Antes cada una hacía
// dos consultas; ahora se piden una vez para todas y se guardan mientras dure la sesión.
type MisListas = { uid: string; carpetas: Promise<string[]>; series: Promise<Map<number, ListMembership>> };
let misListas: MisListas | null = null;

async function pedirSeries(): Promise<Map<number, ListMembership>> {
  const mapa = new Map<number, ListMembership>();
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase
      .from('user_list_items')
      .select('id, folder, show_id')
      .order('id')
      .range(desde, desde + 999);
    if (error) throw new Error(error.message);
    (data ?? []).forEach((r) => mapa.set(r.show_id as number, { id: r.id, folder: r.folder } as ListMembership));
    if ((data ?? []).length < 1000) return mapa;
  }
}

async function comunes(): Promise<MisListas> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id ?? '';
  if (misListas?.uid === uid) return misListas;
  const nueva: MisListas = { uid, carpetas: pedirCarpetas(), series: pedirSeries() };
  misListas = nueva;
  const soltar = () => {
    if (misListas === nueva) misListas = null;
  };
  nueva.carpetas.catch(soltar);
  nueva.series.catch(soltar);
  return nueva;
}

/** Algo ha cambiado en las listas: la próxima consulta vuelve a preguntar al servidor. */
export function olvidarListas(): void {
  misListas = null;
}

// Al volver a la app puede haber cambios hechos desde un widget o desde otro aparato.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') olvidarListas();
  });
}

export async function fetchFolders(fresco = false): Promise<string[]> {
  if (fresco) olvidarListas();
  return [...(await (await comunes()).carpetas)];
}

function avisarCarpetas() {
  olvidarListas();
  window.SerieVerseNativo?.refrescarWidgets?.();
}

export async function createFolder(name: string): Promise<void> {
  const { error } = await supabase.from('user_folders').insert({ name });
  if (error) throw new Error(error.message);
  avisarCarpetas();
}

/** Cambia el nombre de una carpeta sin mover ni perder sus series. */
export async function renameFolder(viejo: string, nuevo: string): Promise<void> {
  const { error } = await supabase.rpc('mi_carpeta_renombrar', { p_viejo: viejo, p_nuevo: nuevo });
  if (error) throw error;
  avisarCarpetas();
}

export async function orderFolders(nombres: string[]): Promise<void> {
  const { error } = await supabase.rpc('mis_carpetas_ordenar', { p_nombres: nombres });
  if (error) throw error;
  avisarCarpetas();
}

export async function deleteFolder(name: string): Promise<void> {
  if (name === 'Favoritas') {
    throw new Error('La carpeta Favoritas no se puede eliminar.');
  }
  const { error } = await supabase.from('user_folders').delete().eq('name', name);
  if (error) throw new Error('Vacía la carpeta antes de eliminarla.');
  avisarCarpetas();
}

export async function fetchListEntries(): Promise<ListEntry[]> {
  const todas: ListEntry[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase
      .from('user_list_items')
      .select('id, folder, show:shows(id, title, poster_url, tv_status, us_platforms, es_platforms)')
      .order('created_at', { ascending: false })
      .order('id')
      .range(desde, desde + 999);
    if (error) throw new Error(error.message);
    todas.push(...((data ?? []) as unknown as ListEntry[]));
    if ((data ?? []).length < 1000) return todas;
  }
}

export async function fetchListMembership(showId: number): Promise<ListMembership | null> {
  return (await (await comunes()).series).get(showId) ?? null;
}

export async function addToList(showId: number, folder: string): Promise<ListMembership> {
  const { data, error } = await supabase
    .from('user_list_items')
    .insert({ show_id: showId, folder })
    .select('id, folder')
    .single();
  if (error) throw new Error(error.message);
  avisarCarpetas();
  return data as ListMembership;
}

export async function moveListItem(itemId: number, folder: string): Promise<void> {
  const { error } = await supabase.from('user_list_items').update({ folder }).eq('id', itemId);
  if (error) throw new Error(error.message);
  avisarCarpetas();
}

export async function removeListItem(itemId: number): Promise<void> {
  const { error } = await supabase.from('user_list_items').delete().eq('id', itemId);
  if (error) throw new Error(error.message);
  avisarCarpetas();
}

export async function submitSuggestion(input: { name: string; email: string; message: string }): Promise<void> {
  const { error } = await supabase.from('suggestions').insert({
    name: input.name,
    email: input.email || null,
    message: input.message,
  });
  if (error) throw new Error(error.message);
}

export async function updateOwnProfile(userId: string, patch: { name: string; avatar_url: string | null }) {
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
  if (error) throw new Error(error.message);
}

export async function deleteOwnAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw new Error(error.message);
}
