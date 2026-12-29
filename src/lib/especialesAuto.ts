import { supabase } from '@/lib/supabase';
import { fetchAppSettings, upsertAppSetting } from '@/lib/admin';
import { findTmdbId, TMDB_KEY } from '@/lib/tmdb';
import { fetchEspeciales } from '@/lib/extras';
import { toIsoDate } from '@/lib/format';

// Especiales automáticos: temporada 0 de TMDB y especiales de TVMaze. Nunca borra filas
// (los vistos van ligados a su id). El episodio va en el título: «Making Magic · Episodio 1».
const OCULTOS = 'especiales_ocultos';

export function partirTitulo(titulo: string): { base: string; n: number | null } {
  const t = titulo.trim();
  const m = /^(.*?\S)[\s:·,|(\-–—]+(?:episodio|episode|ep\.?|parte|part|chapter|cap[ií]tulo)\s*#?(\d+)\)?$/i.exec(t);
  return m ? { base: m[1].replace(/[\s:·,\-–—]+$/, ''), n: Number(m[2]) } : { base: t, n: null };
}

export const unirTitulo = (base: string, n: number | null) => (n ? `${base} · Episodio ${n}` : base).slice(0, 200);

const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const clave = (titulo: string) => {
  const { base, n } = partirTitulo(titulo);
  return `${plano(base)}#${n ?? ''}`;
};

type Candidato = { titulo: string; fecha: string | null; duracion: number | null };

function mismo(a: { titulo: string; fecha: string | null }, b: Candidato) {
  if (clave(a.titulo) === clave(b.titulo)) return true;
  const x = partirTitulo(a.titulo);
  const y = partirTitulo(b.titulo);
  const p = plano(x.base);
  const q = plano(y.base);
  return !!a.fecha && a.fecha === b.fecha && x.n === y.n && !!p && !!q && (p.includes(q) || q.includes(p));
}

const pedir = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

async function leerOcultos(): Promise<Record<string, string[]>> {
  try {
    return JSON.parse((await fetchAppSettings())[OCULTOS] || '{}');
  } catch {
    return {};
  }
}

/** Lo que la administradora borra o renombra no vuelve a entrar solo. */
export async function ocultarEspecial(showId: number, titulo: string): Promise<void> {
  const todos = await leerOcultos();
  todos[showId] = [...new Set([...(todos[showId] ?? []), clave(titulo)])];
  await upsertAppSetting(OCULTOS, JSON.stringify(todos));
}

type Serie = Parameters<typeof findTmdbId>[0] & { id: number; tvmaze_id?: number | null };

async function sincronizar(show: Serie): Promise<boolean> {
  const tmdbId = await findTmdbId(show).catch(() => null);
  const [tm, tv] = await Promise.all([
    tmdbId ? pedir(`https://api.themoviedb.org/3/tv/${tmdbId}/season/0?api_key=${TMDB_KEY}&language=en-US`) : null,
    show.tvmaze_id && show.tvmaze_id > 0 ? pedir(`https://api.tvmaze.com/shows/${show.tvmaze_id}/episodes?specials=1`) : null,
  ]);
  const crudos: Candidato[] = [
    ...((tm?.episodes ?? []) as any[]).map((e) => ({ titulo: e.name, fecha: e.air_date || null, duracion: e.runtime || null })),
    ...((Array.isArray(tv) ? tv : []) as any[])
      .filter((e) => e.type !== 'regular')
      .map((e) => ({ titulo: e.name, fecha: e.airdate || null, duracion: e.runtime || null })),
  ];
  const lista: Candidato[] = [];
  for (const c of crudos) {
    if (!c.titulo?.trim()) continue;
    const { base, n } = partirTitulo(c.titulo);
    const nuevo = { ...c, titulo: unirTitulo(base, n), duracion: c.duracion && c.duracion <= 1000 ? c.duracion : null };
    const ya = lista.find((x) => mismo(x, nuevo));
    if (ya) {
      ya.fecha ??= nuevo.fecha;
      ya.duracion ??= nuevo.duracion;
    } else lista.push(nuevo);
  }
  if (!lista.length) return false;

  const [actuales, ocultos] = await Promise.all([fetchEspeciales(show.id), leerOcultos()]);
  const fuera = new Set(ocultos[show.id] ?? []);
  const hoy = toIsoDate(new Date());
  const altas: object[] = [];
  let cambios = false;
  for (const c of lista) {
    const e = actuales.find((x) => mismo(x, c));
    if (!e) {
      if (!fuera.has(clave(c.titulo))) altas.push({ show_id: show.id, tipo: 'especial', ...c });
      continue;
    }
    // Solo completa huecos y corrige fechas que aún no han llegado.
    const datos: { fecha?: string; duracion?: number } = {};
    if (c.fecha && c.fecha !== e.fecha && (!e.fecha || e.fecha > hoy)) datos.fecha = c.fecha;
    if (c.duracion && !e.duracion) datos.duracion = c.duracion;
    if (!Object.keys(datos).length) continue;
    const { error } = await supabase.from('show_extras').update(datos).eq('id', e.id);
    if (!error) cambios = true;
  }
  if (altas.length) {
    const { error } = await supabase.from('show_extras').insert(altas);
    if (error) throw error;
  }
  return cambios || altas.length > 0;
}

const enCurso = new Map<number, Promise<boolean>>();

/** Solo puede escribir la administradora (reglas de la base de datos). */
export function sincronizarEspeciales(show: Serie): Promise<boolean> {
  let p = enCurso.get(show.id);
  if (!p) {
    p = sincronizar(show).finally(() => enCurso.delete(show.id));
    enCurso.set(show.id, p);
  }
  return p;
}
