import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Check, Clapperboard, Mic, Film, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import Capa from '@/components/Capa';
import { avisar, vibrar } from '@/lib/animaciones';
import { explicarError } from '@/lib/admin';
import { formatDate, toIsoDate } from '@/lib/format';
import {
  NOMBRE_TIPO,
  TIPOS_ESPECIAL,
  borrarEspecial,
  crearEspecial,
  editarEspecial,
  fetchEspecialesVistos,
  marcarEspecial,
  type DatosEspecial,
  type Especial,
  type TipoEspecial,
} from '@/lib/extras';

const ESTILO_TIPO: Record<TipoEspecial, string> = {
  especial: 'bg-pastel-rose text-rose-800 dark:bg-pastel-roseDark dark:text-rose-200',
  documental: 'bg-pastel-lavender text-violet-800 dark:bg-pastel-lavenderDark dark:text-violet-200',
  entrevista: 'bg-pastel-gold text-amber-800 dark:bg-pastel-goldDark dark:text-amber-200',
  otro: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const ICONO_TIPO: Record<TipoEspecial, typeof Sparkles> = {
  especial: Sparkles,
  documental: Film,
  entrevista: Mic,
  otro: Clapperboard,
};

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2 text-sm text-slate-900 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

type Props = {
  showTitle: string;
  showId: number;
  especiales: Especial[];
  isAdmin: boolean;
  onChanged: () => void;
};

export default function ShowExtras({ showTitle, showId, especiales, isAdmin, onChanged }: Props) {
  const [vistos, setVistos] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [recien, setRecien] = useState<number | null>(null);
  const [formulario, setFormulario] = useState<Especial | 'nuevo' | null>(null);
  const [porBorrar, setPorBorrar] = useState<number | null>(null);
  const hoy = toIsoDate(new Date());
  const ids = especiales.map((e) => e.id).join(',');

  useEffect(() => {
    let vivo = true;
    fetchEspecialesVistos(especiales.map((e) => e.id))
      .then((s) => vivo && setVistos(s))
      .catch(() => vivo && setVistos(new Set()));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const cambiarVisto = async (e: Especial) => {
    setError(null);
    const valor = !vistos.has(e.id);
    const antes = vistos;
    const sig = new Set(vistos);
    if (valor) sig.add(e.id);
    else sig.delete(e.id);
    setVistos(sig);
    if (valor) {
      setRecien(e.id);
      vibrar('ok');
    } else vibrar();
    try {
      await marcarEspecial(e.id, valor);
    } catch {
      setVistos(antes);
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
      await borrarEspecial(e.id);
      avisar(`Especial borrado: ${e.titulo}`);
      onChanged();
    } catch (err) {
      setError(`No se pudo borrar. ${explicarError(err)}`);
    }
  };

  const vistosCuenta = especiales.filter((e) => vistos.has(e.id)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Documentales, entrevistas y especiales fuera de las temporadas. No cuentan en el progreso de la serie.
        </p>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setFormulario('nuevo')}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl bg-pastel-accent px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            Añadir especial
          </button>
        )}
      </div>

      {error && (
        <p key={error} role="alert" className="sv-sacude rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
          {error}
        </p>
      )}

      {especiales.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700">
          Esta serie todavía no tiene especiales.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <p className="text-xs font-black uppercase tracking-wide text-pastel-accent">
              Especiales <span className="font-semibold normal-case text-slate-500 dark:text-slate-400">· {especiales.length}</span>
            </p>
            <span className="text-[11px] font-semibold tabular-nums text-slate-500">
              <span key={vistosCuenta} className="sv-pop inline-block">{vistosCuenta}</span> {vistosCuenta === 1 ? 'visto' : 'vistos'}
            </span>
          </div>
          <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {especiales.map((e, i) => {
              const visto = vistos.has(e.id);
              const emitido = !e.fecha || e.fecha <= hoy;
              const Icono = ICONO_TIPO[e.tipo] ?? Sparkles;
              const datos = [e.fecha ? formatDate(e.fecha) : null, e.duracion ? `${e.duracion} min` : null].filter(Boolean).join(' · ');
              return (
                <li key={e.id} style={{ '--i': i } as CSSProperties} className="sv-ep flex items-start gap-3 px-4 py-3 text-sm">
                  <button
                    type="button"
                    disabled={!emitido}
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
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className={`break-words text-xs font-bold transition-colors duration-300 ${visto ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                      <span className={visto ? 'line-through decoration-slate-300 dark:decoration-slate-600' : ''}>{e.titulo}</span>
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${ESTILO_TIPO[e.tipo]}`}>
                        <Icono className="h-3 w-3" aria-hidden="true" />
                        {NOMBRE_TIPO[e.tipo]}
                      </span>
                      {datos && <span>{datos}</span>}
                      {!e.fecha && !e.duracion && <span>Sin fecha</span>}
                    </p>
                  </div>
                  {isAdmin && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setFormulario(e)}
                        aria-label={`Editar ${e.titulo}`}
                        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-pastel-accent dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => borrar(e)}
                        onBlur={() => porBorrar === e.id && setPorBorrar(null)}
                        aria-label={porBorrar === e.id ? `Confirmar: borrar ${e.titulo}` : `Borrar ${e.titulo}`}
                        className={`rounded-lg p-1.5 text-xs font-bold transition ${porBorrar === e.id ? 'bg-rose-50 px-2 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200' : 'text-slate-500 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800'}`}
                      >
                        {porBorrar === e.id ? 'Borrar' : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {formulario && (
        <FormularioEspecial
          showId={showId}
          showTitle={showTitle}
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

function FormularioEspecial({
  showId,
  showTitle,
  especial,
  onClose,
  onSaved,
}: {
  showId: number;
  showTitle: string;
  especial: Especial | null;
  onClose: () => void;
  onSaved: (texto: string) => void;
}) {
  const [tipo, setTipo] = useState<TipoEspecial>(especial?.tipo ?? 'especial');
  const [titulo, setTitulo] = useState(especial?.titulo ?? '');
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
    const datos: DatosEspecial = { tipo, titulo: t, fecha: fecha || null, duracion: min };
    setGuardando(true);
    try {
      if (especial) {
        await editarEspecial(especial.id, datos);
        onSaved(`Guardado: ${t}`);
      } else {
        await crearEspecial(showId, datos);
        onSaved(`Especial añadido: ${t}`);
      }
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
            <fieldset className="space-y-1">
              <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300">Tipo</legend>
              <div className="flex flex-wrap gap-2 pt-1">
                {TIPOS_ESPECIAL.map((t) => (
                  <button
                    key={t.valor}
                    type="button"
                    aria-pressed={tipo === t.valor}
                    onClick={() => setTipo(t.valor)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                      tipo === t.valor ? 'bg-pastel-accent text-white' : 'bg-pastel-lavender text-violet-900 hover:ring-2 hover:ring-pastel-accent/40 dark:bg-pastel-lavenderDark dark:text-violet-100'
                    }`}
                  >
                    {t.nombre}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título</span>
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} placeholder="Ej: Especial de Navidad" className={inputClass} />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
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
