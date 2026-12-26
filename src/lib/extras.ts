import { supabase } from '@/lib/supabase';
import { notifyChange } from '@/lib/watched';

// Especiales de cada serie: documentales, making of, pódcast, entrevistas… Van aparte
// de los episodios y no cuentan en el progreso.

export type TipoEspecial = 'documental' | 'making_of' | 'podcast' | 'entrevista' | 'especial' | 'otro';

export const TIPOS_ESPECIAL: { valor: TipoEspecial; nombre: string }[] = [
  { valor: 'documental', nombre: 'Documental' },
  { valor: 'making_of', nombre: 'Making of' },
  { valor: 'podcast', nombre: 'Podcast' },
  { valor: 'entrevista', nombre: 'Entrevista' },
  { valor: 'especial', nombre: 'Episodio especial' },
  { valor: 'otro', nombre: 'Otro' },
];

export const NOMBRE_TIPO = Object.fromEntries(TIPOS_ESPECIAL.map((t) => [t.valor, t.nombre])) as Record<TipoEspecial, string>;

export type Especial = {
  id: number;
  show_id: number;
  tipo: TipoEspecial;
  titulo: string;
  fecha: string | null;
  duracion: number | null;
  imagen?: string | null;
};

export type DatosEspecial = Omit<Especial, 'id' | 'show_id'>;

const LOCAL_KEY = 'serieverse_especiales_vistos';

function leerLocal(): Set<number> {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return new Set(raw ? (JSON.parse(raw) as number[]) : []);
  } catch {
    return new Set();
  }
}

function guardarLocal(set: Set<number>) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([...set]));
  } catch {
    // Sin espacio: se ignora
  }
}

async function usuaria(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/** Fecha primero (las que no tienen, al final) y después por orden de alta. */
export function ordenarEspeciales(lista: Especial[]): Especial[] {
  return [...lista].sort((a, b) => {
    if (a.fecha && b.fecha) return a.fecha.localeCompare(b.fecha) || a.id - b.id;
    if (a.fecha) return -1;
    if (b.fecha) return 1;
    return a.id - b.id;
  });
}

export async function fetchEspeciales(showId: number): Promise<Especial[]> {
  const { data, error } = await supabase
    .from('show_extras')
    .select('*')
    .eq('show_id', showId);
  if (error) throw error;
  return ordenarEspeciales((data ?? []) as Especial[]);
}

export async function fetchEspecialesVistos(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const uid = await usuaria();
  if (!uid) {
    const local = leerLocal();
    return new Set(ids.filter((id) => local.has(id)));
  }
  const { data, error } = await supabase.from('user_extras_watched').select('extra_id').in('extra_id', ids);
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.extra_id as number));
}

/** Marca o desmarca un especial. Sin cuenta se guarda en este dispositivo. */
export async function marcarEspecial(id: number, visto: boolean): Promise<void> {
  const uid = await usuaria();
  if (!uid) {
    const set = leerLocal();
    if (visto) set.add(id);
    else set.delete(id);
    guardarLocal(set);
    return;
  }
  const { error } = visto
    ? await supabase.from('user_extras_watched').upsert({ user_id: uid, extra_id: id }, { onConflict: 'user_id,extra_id', ignoreDuplicates: true })
    : await supabase.from('user_extras_watched').delete().eq('user_id', uid).eq('extra_id', id);
  if (error) throw error;
  notifyChange();
}

/** Al iniciar sesión se suben los especiales vistos guardados en el dispositivo. */
export async function subirEspecialesLocales(): Promise<void> {
  const set = leerLocal();
  const uid = await usuaria();
  if (!set.size || !uid) return;
  const { error } = await supabase
    .from('user_extras_watched')
    .upsert([...set].map((extra_id) => ({ user_id: uid, extra_id })), { onConflict: 'user_id,extra_id', ignoreDuplicates: true });
  if (!error) localStorage.removeItem(LOCAL_KEY);
}

export async function crearEspecial(showId: number, datos: DatosEspecial): Promise<Especial> {
  const { data, error } = await supabase
    .from('show_extras')
    .insert({ show_id: showId, ...datos })
    .select('id, show_id, tipo, titulo, fecha, duracion, imagen')
    .single();
  if (error) throw error;
  return data as Especial;
}

export async function editarEspecial(id: number, datos: DatosEspecial): Promise<Especial> {
  const { data, error } = await supabase
    .from('show_extras')
    .update(datos)
    .eq('id', id)
    .select('id, show_id, tipo, titulo, fecha, duracion, imagen')
    .single();
  if (error) throw error;
  return data as Especial;
}

export async function borrarEspecial(id: number): Promise<void> {
  const { error } = await supabase.from('show_extras').delete().eq('id', id);
  if (error) throw error;
}
