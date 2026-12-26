import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Check, ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import Capa from '@/components/Capa';
import Cartel from '@/components/Cartel';
import PosterField from '@/components/PosterField';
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

const LAVANDA = 'bg-pastel-lavender text-pastel-mauveInk dark:bg-pastel-lavenderDark dark:text-pastel-mauveInkDark';
const ROSA = 'bg-pastel-rose text-rose-900 dark:bg-pastel-roseDark dark:text-rose-200';
const ESTILO_TIPO: Record<TipoEspecial, string> = {
  documental: LAVANDA,
  making_of: ROSA,
  podcast: LAVANDA,
  entrevista: ROSA,
  especial: LAVANDA,
  otro: ROSA,
};

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2 text-sm text-slate-900 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

type Props = {
  showTitle: string;
  showId: number;
  /** Cartel de la serie, para los especiales sin imagen propia. */
  poster: string | null;
  especiales: Especial[];
  cargando: boolean;
  /** No se han podido cargar: se ofrece volver a pedirlos. */
  fallo?: string | null;
  isAdmin: boolean;
  onChanged: () => void;
};

/** «Especiales»: se despliega debajo de la última temporada, como una más, pero no cuenta en el progreso. */
export default function ShowExtras({ showTitle, showId, poster, especiales, cargando, fallo, isAdmin, onChanged }: Props) {
  const [abierto, setAbierto] = useState(false);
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
      await borrarEspecial(e.id);
      avisar(`Especial borrado: ${e.titulo}`);
      onChanged();
    } catch (err) {
      setError(`No se pudo borrar. ${explicarError(err)}`);
    }
  };

  const total = especiales.length;
  const cuenta = especiales.filter((e) => vistos.has(e.id)).length;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex w-full items-center justify-between gap-2 px-3 py-3 text-left transition hover:bg-pastel-cream/60 dark:hover:bg-slate-800 sm:gap-3 sm:px-4"
      >
        <p className="min-w-0 truncate text-xs font-black uppercase tracking-wide text-pastel-accent">Especiales</p>
        <span className="flex shrink-0 items-center gap-3">
          <span className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700 sm:w-16">
              <span className="block h-full rounded-full bg-pastel-accent transition-all duration-500 ease-out" style={{ width: `${total ? (cuenta / total) * 100 : 0}%` }} />
            </span>
            <span className="tabular-nums">
              {cuenta}/{total}
            </span>
          </span>
          <ChevronDown className="sv-chevron h-4 w-4 text-slate-500" />
        </span>
      </button>

      {abierto && (
        <div className="sv-despliega border-t border-slate-200 dark:border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <p className="min-w-0 flex-1 basis-52 text-xs text-slate-500 dark:text-slate-400">Los especiales no cuentan como episodios de la temporada.</p>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setFormulario('nuevo')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-pastel-accent px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir especial
              </button>
            )}
          </div>

          {error && (
            <p key={error} role="alert" className="sv-sacude mx-4 mb-3 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
              {error}
            </p>
          )}

          {fallo ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 pb-4 text-xs font-semibold text-rose-700 dark:text-rose-300">
              No se han podido cargar los especiales.
              <button type="button" onClick={onChanged} className="rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white transition hover:bg-rose-800">
                Reintentar
              </button>
            </div>
          ) : total === 0 ? (
            <p className="px-4 pb-5 pt-1 text-center text-sm text-slate-500 dark:text-slate-400">
              {cargando ? 'Cargando especiales...' : 'Esta serie todavía no tiene especiales.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {especiales.map((e, i) => {
                const visto = vistos.has(e.id);
                const emitido = !e.fecha || e.fecha <= hoy;
                const datos = [`E${String(i + 1).padStart(2, '0')}`, e.fecha ? formatDate(e.fecha) : 'Sin fecha', e.duracion ? `${e.duracion} min` : null].filter(Boolean).join(' · ');
                return (
                  <li key={e.id} style={{ '--i': i } as CSSProperties} className="sv-ep flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
                    <span className={`flex h-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 ${e.imagen ? 'w-20' : 'w-10'}`}>
                      <Cartel url={e.imagen ?? poster} tam="sm" icono="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${ESTILO_TIPO[e.tipo] ?? LAVANDA}`}>{NOMBRE_TIPO[e.tipo] ?? 'Otro'}</span>
                      <p className={`break-words text-xs font-bold leading-snug transition-colors duration-300 ${visto ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>{e.titulo}</p>
                      <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{datos}</p>
                    </div>
                    {isAdmin && (
                      <div className="order-last flex w-full justify-end gap-1 sm:order-none sm:w-auto">
                        <button
                          type="button"
                          onClick={() => setFormulario(e)}
                          aria-label={`Editar ${e.titulo}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-pastel-accent dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => borrar(e)}
                          onBlur={() => porBorrar === e.id && setPorBorrar(null)}
                          aria-label={porBorrar === e.id ? `Confirmar: borrar ${e.titulo}` : `Borrar ${e.titulo}`}
                          className={`flex h-8 min-w-8 items-center justify-center rounded-lg text-xs font-bold transition ${porBorrar === e.id ? 'bg-rose-50 px-2 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200' : 'text-slate-500 hover:bg-slate-100 hover:text-rose-600 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                        >
                          {porBorrar === e.id ? 'Borrar' : <Trash2 className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={!emitido}
                      onClick={() => cambiarVisto(e)}
                      aria-pressed={visto}
                      aria-label={visto ? `Desmarcar ${e.titulo}` : `Marcar ${e.titulo} como visto`}
                      title={emitido ? (visto ? 'Visto' : 'Marcar como visto') : 'Todavía no se ha emitido'}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${visto && recien === e.id ? 'sv-pop' : ''} ${
                        visto
                          ? 'bg-pastel-accent text-white'
                          : emitido
                            ? 'text-transparent ring-2 ring-inset ring-slate-300 hover:ring-pastel-accent dark:ring-slate-600'
                            : 'cursor-not-allowed text-transparent opacity-50 ring-2 ring-inset ring-slate-200 dark:ring-slate-700'
                      }`}
                    >
                      <Check className={`h-4 w-4 ${visto && recien === e.id ? 'sv-tick' : ''}`} strokeWidth={3.5} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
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
  const [tipo, setTipo] = useState<TipoEspecial>(especial?.tipo ?? 'documental');
  const [titulo, setTitulo] = useState(especial?.titulo ?? '');
  const [fecha, setFecha] = useState(especial?.fecha ?? '');
  const [duracion, setDuracion] = useState(especial?.duracion ? String(especial.duracion) : '');
  const [imagen, setImagen] = useState(especial?.imagen ?? '');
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
    const img = imagen.trim();
    if (img && !/^https:\/\/\S+$/.test(img)) return setError('La imagen tiene que ser una dirección que empiece por https://');
    const datos: DatosEspecial = { tipo, titulo: t, fecha: fecha || null, duracion: min, imagen: img || null };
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
                      tipo === t.valor ? 'bg-pastel-accent text-white' : 'bg-pastel-lavender text-pastel-mauveInk hover:ring-2 hover:ring-pastel-accent/40 dark:bg-pastel-lavenderDark dark:text-pastel-mauveInkDark'
                    }`}
                  >
                    {t.nombre}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título</span>
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} placeholder="Ej: Así se hizo" className={inputClass} />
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

            <PosterField value={imagen} onChange={setImagen} etiqueta="Imagen (opcional)" apaisada />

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
