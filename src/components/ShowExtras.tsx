import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Check, ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import { clave, ocultarEspecial, partirTitulo, unirTitulo } from '@/lib/especialesAuto';
import { useAsyncData } from '@/hooks/useAsyncData';
import { fetchAppSettings, upsertAppSetting } from '@/lib/admin';
import Capa from '@/components/Capa';
import { avisar, vibrar } from '@/lib/animaciones';
import { explicarError } from '@/lib/admin';
import { formatDate, toIsoDate } from '@/lib/format';
import {
  borrarEspecial,
  crearEspecial,
  editarEspecial,
  fetchEspecialesVistos,
  marcarEspecial,
  type DatosEspecial,
  type Especial,
} from '@/lib/extras';

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2 text-sm text-slate-900 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

type Props = {
  showTitle: string;
  showId: number;
  especiales: Especial[];
  cargando: boolean;
  /** No se han podido cargar: se ofrece volver a pedirlos. */
  fallo?: string | null;
  /** «Editar episodios» abierto. */
  edicion: boolean;
  onChanged: () => void;
};

/** «Especiales»: una temporada más, debajo de la última. No cuenta en el progreso. */
export default function ShowExtras({ showTitle, showId, especiales, cargando, fallo, edicion, onChanged }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [vistos, setVistos] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [recien, setRecien] = useState<number | null>(null);
  const [formulario, setFormulario] = useState<Especial | 'nuevo' | null>(null);
  const [porBorrar, setPorBorrar] = useState<number | null>(null);
  const [cabecera, setCabecera] = useState<{ titulo: string; nota: string } | null>(null);
  const ajustes = useAsyncData(() => fetchAppSettings(), [showId]);
  const clave0 = `${showId}-0`;
  const mapa = (k: string): Record<string, string> => {
    try {
      return JSON.parse(ajustes.data?.[k] || '{}');
    } catch {
      return {};
    }
  };
  const tituloBloque = mapa('season_headers')[clave0]?.trim();
  const nota = mapa('season_notes')[clave0]?.trim();
  const hoy = toIsoDate(new Date());
  const ids = especiales.map((e) => e.id).join(',');
  const filas = agrupar(especiales);

  useEffect(() => {
    let vivo = true;
    fetchEspecialesVistos(especiales.map((e) => e.id))
      .then((s) => vivo && setVistos(s))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const poner = (id: number, valor: boolean) =>
    setVistos((antes) => {
      const s = new Set(antes);
      if (valor) s.add(id);
      else s.delete(id);
      return s;
    });

  const cambiarVisto = async (e: Especial) => {
    setError(null);
    const valor = !vistos.has(e.id);
    poner(e.id, valor);
    if (valor) {
      setRecien(e.id);
      vibrar('ok');
    } else vibrar();
    try {
      await marcarEspecial(e.id, valor);
    } catch {
      poner(e.id, !valor);
      setError('No se pudo guardar. Revisa la conexión e inténtalo otra vez.');
    }
  };

  const borrar = async (e: Especial) => {
    if (porBorrar !== e.id) {
      setPorBorrar(e.id);
      return;
    }
    setPorBorrar(null);
    setError(null);
    try {
      await ocultarEspecial(showId, e.titulo);
      await borrarEspecial(e.id);
      avisar(`Especial borrado: ${e.titulo}`);
      onChanged();
    } catch (err) {
      setError(`No se pudo borrar. ${explicarError(err)}`);
    }
  };

  const guardarCabecera = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!cabecera) return;
    try {
      for (const [k, v] of [['season_headers', cabecera.titulo], ['season_notes', cabecera.nota]]) {
        const m = mapa(k);
        if (v.trim()) m[clave0] = v.trim();
        else delete m[clave0];
        await upsertAppSetting(k, JSON.stringify(m));
      }
      setCabecera(null);
      ajustes.reload();
    } catch (err) {
      setError(`No se pudo guardar. ${explicarError(err)}`);
    }
  };

  const total = especiales.length;
  const cuenta = especiales.filter((e) => vistos.has(e.id)).length;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2 pr-3 transition hover:bg-pastel-cream/60 dark:hover:bg-slate-800">
        <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-3 text-left sm:gap-3 sm:px-4">
          <p className="min-w-0 truncate whitespace-nowrap text-xs font-black uppercase tracking-wide text-pastel-accent">
            {tituloBloque || (
              <>
                Especiales<span className="font-semibold normal-case text-slate-500 dark:text-slate-400"> · {total} ep.</span>
              </>
            )}
          </p>
          <span className="flex shrink-0 items-center gap-3">
            {total > 0 && (
              <span className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 sm:block dark:bg-slate-700">
                  <span className="block h-full rounded-full bg-pastel-accent transition-all duration-500 ease-out" style={{ width: `${(cuenta / total) * 100}%` }} />
                </span>
                <span className="tabular-nums">{cuenta}/{total}</span>
              </span>
            )}
            <ChevronDown className="sv-chevron h-4 w-4 text-slate-500" />
          </span>
        </button>
        {edicion && (
          <button
            type="button"
            onClick={() => {
              setAbierto(true);
              setCabecera({ titulo: tituloBloque ?? '', nota: nota ?? '' });
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:border-pastel-accent hover:text-pastel-accent dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Pencil className="h-3 w-3" />
            Editar
          </button>
        )}
      </div>

      {abierto && (
        <div className="sv-despliega">
          {error && (
            <p key={error} role="alert" className="sv-sacude mx-4 my-2 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
              {error}
            </p>
          )}

          {fallo ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              No se han podido cargar los especiales.
              <button type="button" onClick={onChanged} className="rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white">Reintentar</button>
            </div>
          ) : total === 0 ? (
            <p className="border-t border-slate-200 px-4 py-3 text-center text-sm text-slate-500 dark:border-slate-700">
              {cargando ? 'Cargando especiales...' : 'Esta serie todavía no tiene especiales.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {filas.map((e, i) => {
                const visto = vistos.has(e.id);
                const emitido = !e.fecha || e.fecha <= hoy;
                return (
                  <li key={e.id} style={{ '--i': i } as CSSProperties} className="sv-ep flex gap-3 px-4 py-2.5 text-sm">
                    <button
                      type="button"
                      disabled={!emitido && !visto}
                      onClick={() => cambiarVisto(e)}
                      aria-pressed={visto}
                      aria-label={visto ? `Desmarcar ${e.titulo}` : `Marcar ${e.titulo} como visto`}
                      title={emitido ? (visto ? 'Visto' : 'Marcar como visto') : 'Todavía no se ha emitido'}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${visto && recien === e.id ? 'sv-pop' : ''} ${
                        visto
                          ? 'bg-pastel-accent text-white'
                          : emitido
                            ? 'text-transparent ring-2 ring-inset ring-slate-300 hover:ring-pastel-accent dark:ring-slate-600'
                            : 'cursor-not-allowed text-transparent ring-2 ring-inset ring-slate-200 opacity-50 dark:ring-slate-700'
                      }`}
                    >
                      <Check className={`h-3 w-3 ${visto && recien === e.id ? 'sv-tick' : ''}`} strokeWidth={3.5} />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className={`min-w-0 break-words text-xs font-bold transition-colors duration-300 ${visto ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                          <span className={visto ? 'line-through decoration-slate-300 dark:decoration-slate-600' : ''}>{e.titulo}</span>
                        </div>
                        <span className="shrink-0 text-xs text-slate-500">
                          {e.fecha ? formatDate(e.fecha) : 'Fecha por confirmar'}
                          {e.duracion ? ` · ${e.duracion} min` : ''}
                        </span>
                      </div>
                    </div>
                    {edicion && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => setFormulario(e)} aria-label={`Editar ${e.titulo}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:text-pastel-accent dark:text-slate-300">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => borrar(e)} onBlur={() => porBorrar === e.id && setPorBorrar(null)} aria-label={porBorrar === e.id ? `Confirmar: borrar ${e.titulo}` : `Borrar ${e.titulo}`} className="flex h-8 min-w-8 items-center justify-center rounded-lg text-xs font-bold text-slate-500 hover:text-rose-600 dark:text-slate-300">
                          {porBorrar === e.id ? 'Borrar' : <Trash2 className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {nota && <div className="border-t border-slate-200 bg-pastel-mauve/80 px-4 py-2.5 text-xs font-semibold text-pastel-mauveInk dark:border-slate-700 dark:bg-pastel-mauveDark dark:text-pastel-mauveInkDark">{nota}</div>}

          {edicion && cabecera && (
            <form onSubmit={guardarCabecera} className="space-y-3 border-t border-slate-200 bg-pastel-cream/50 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <p className="text-xs font-bold text-slate-900 dark:text-white">Editar Especiales</p>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Texto del bloque</span>
                <input value={cabecera.titulo} onChange={(e) => setCabecera({ ...cabecera, titulo: e.target.value })} placeholder={`Especiales · ${total} ep.`} className={inputClass} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Mensaje adicional (opcional)</span>
                <input value={cabecera.nota} onChange={(e) => setCabecera({ ...cabecera, nota: e.target.value })} className={inputClass} />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCabecera(null)} className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">Cancelar</button>
                <button type="submit" className="rounded-xl bg-pastel-accent px-4 py-1.5 text-xs font-bold text-white">Guardar</button>
              </div>
            </form>
          )}
        </div>
      )}

      {edicion && (
        <div className="border-t border-slate-200 px-4 py-2.5 dark:border-slate-700">
          <button type="button" onClick={() => setFormulario('nuevo')} className="inline-flex items-center gap-1.5 rounded-xl bg-pastel-accent px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-pastel-accentHover">
            <Plus className="h-3.5 w-3.5" />
            Añadir especial
          </button>
        </div>
      )}

      {formulario && (
        <FormularioEspecial
          showId={showId}
          showTitle={showTitle}
          lista={especiales}
          especial={formulario === 'nuevo' ? null : formulario}
          onClose={() => setFormulario(null)}
          onSaved={(texto) => {
            setFormulario(null);
            avisar(texto);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/** Los episodios de un mismo especial van seguidos y en orden, sin que se note. */
function agrupar(lista: Especial[]): Especial[] {
  const grupos = new Map<string, Especial[]>();
  for (const e of lista) {
    const k = clave(e.titulo).split('#')[0];
    grupos.set(k, [...(grupos.get(k) ?? []), e]);
  }
  return [...grupos.values()].flatMap((g) => g.sort((a, b) => (partirTitulo(a.titulo).n ?? 0) - (partirTitulo(b.titulo).n ?? 0)));
}

function FormularioEspecial({
  showId,
  showTitle,
  especial,
  lista,
  onClose,
  onSaved,
}: {
  showId: number;
  showTitle: string;
  especial: Especial | null;
  lista: Especial[];
  onClose: () => void;
  onSaved: (texto: string) => void;
}) {
  const inicial = partirTitulo(especial?.titulo ?? '');
  const [titulo, setTitulo] = useState(inicial.base);
  const [numero, setNumero] = useState(inicial.n ? String(inicial.n) : '');
  const [cuantos, setCuantos] = useState('');
  const [fecha, setFecha] = useState(especial?.fecha ?? '');
  const [duracion, setDuracion] = useState(especial?.duracion ? String(especial.duracion) : '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onClose]);

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    const t = titulo.trim();
    if (!t) return setError('Escribe el título del especial.');
    const min = duracion.trim() ? Number(duracion) : null;
    if (min !== null && (!Number.isInteger(min) || min < 1 || min > 1000)) return setError('La duración va en minutos, entre 1 y 1000.');
    const n = numero.trim() ? Number(numero) : null;
    const todos = cuantos.trim() ? Number(cuantos) : null;
    if ([n, todos].some((v) => v !== null && (!Number.isInteger(v) || v < 1 || v > 200))) return setError('El número y el total de episodios van de 1 a 200.');
    const propio = todos && !n ? 1 : n;
    const nombre = unirTitulo(t, propio);
    const repetido = lista.some((x) => x.id !== especial?.id && clave(x.titulo) === clave(nombre));
    if (repetido) return setError('Ese especial ya está en la lista.');
    // Tipo e imagen no se piden: al editar se conservan los que hubiera.
    const datos: DatosEspecial = { tipo: especial?.tipo ?? 'especial', titulo: nombre, fecha: fecha || null, duracion: min, imagen: especial?.imagen ?? null };
    setGuardando(true);
    try {
      if (especial) {
        if (clave(especial.titulo) !== clave(nombre)) await ocultarEspecial(showId, especial.titulo);
        await editarEspecial(especial.id, datos);
      } else await crearEspecial(showId, datos);
      const hay = new Set([...lista.map((x) => clave(x.titulo)), clave(nombre)]);
      for (let k = 1; k <= (todos ?? 0); k++) {
        const otro = unirTitulo(t, k);
        if (!hay.has(clave(otro))) await crearEspecial(showId, { tipo: datos.tipo, titulo: otro, fecha: null, duracion: null, imagen: null });
      }
      onSaved(`Guardado: ${nombre}`);
    } catch (err) {
      setError(`No se pudo guardar el especial. ${explicarError(err)}`);
      setGuardando(false);
    }
  };

  return (
    <Capa>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={especial ? 'Editar especial' : 'Añadir especial'}
        className="sv-velo fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        onClick={(ev) => ev.target === ev.currentTarget && onClose()}
      >
        <div className="sv-hoja max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h4 className="min-w-0 break-words text-base font-black text-slate-900 dark:text-white">
              {especial ? 'Editar especial' : 'Añadir especial'} · {showTitle}
            </h4>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={guardar} noValidate className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título</span>
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} placeholder="Ej: Así se hizo" className={inputClass} />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Número de episodio (si lo tiene)</span>
                <input type="number" min={1} value={numero} onChange={(e) => setNumero(e.target.value)} className={inputClass} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Total de episodios (si se sabe)</span>
                <input type="number" min={1} value={cuantos} onChange={(e) => setCuantos(e.target.value)} className={inputClass} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Fecha (opcional)</span>
                <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputClass} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Duración en minutos (opcional)</span>
                <input type="number" inputMode="numeric" min={1} max={1000} value={duracion} onChange={(e) => setDuracion(e.target.value)} placeholder="Ej: 45" className={inputClass} />
              </label>
            </div>
            {error && (
              <p key={error} role="alert" className="sv-sacude rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                Cancelar
              </button>
              <button type="submit" disabled={guardando} className="rounded-xl bg-pastel-accent px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover disabled:opacity-60">
                {guardando ? 'Guardando...' : 'Guardar especial'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Capa>
  );
}
