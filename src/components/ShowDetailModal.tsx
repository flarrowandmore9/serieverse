import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, Info, Layers, Pencil, Play, Plus, Star } from 'lucide-react';
import TrailerModal from '@/components/TrailerModal';
import ActorModal from '@/components/ActorModal';
import { fetchWatchedIds, onWatchedChange, setWatched } from '@/lib/watched';
import { genresEs, nombreTipoSerie, toIsoDate } from '@/lib/format';
import Modal from '@/components/Modal';
import Cartel from '@/components/Cartel';
import { useMarcaDeslizante } from '@/hooks/useMarcaDeslizante';
import ListToggle from '@/components/ListToggle';
import AdminEpisodeEditor from '@/components/AdminEpisodeEditor';
import ShowSeasons from '@/components/ShowSeasons';
import ShowExtras from '@/components/ShowExtras';
import { fetchEspeciales } from '@/lib/extras';
import { sincronizarEspeciales } from '@/lib/especialesAuto';
import EditShowForm from '@/components/EditShowForm';
import { ErrorState, LoadingState } from '@/components/PageStates';
import { useAuth } from '@/context/AuthContext';
import { useAsyncData } from '@/hooks/useAsyncData';
import { dedupeEpisodes, fetchEpisodes, fetchShow } from '@/lib/catalog';
import type { Episode, Show } from '@/lib/types';
import { extractShowExtras, formatDate, formatPlatforms, statusLabel } from '@/lib/format';

type ShowDetailModalProps = {
  showId: number;
  onClose: () => void;
  onRequireLogin: () => void;
  onOpenShow?: (showId: number) => void;
  /** Al llegar desde un widget: abre Temporadas por ese episodio. */
  inicio?: { temporada: number; episodio: number } | null;
};

export default function ShowDetailModal({ showId, onClose, onRequireLogin, onOpenShow, inicio = null }: ShowDetailModalProps) {
  const { isAdmin } = useAuth();
  const [editing, setEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<'info' | 'seasons'>(inicio ? 'seasons' : 'info');
  // Al cambiar de pestaña, el subrayado se desliza y el contenido entra desde su lado.
  const [tabMovida, setTabMovida] = useState(false);
  const pestanas = useRef<HTMLDivElement>(null);
  const subrayado = useRef<HTMLSpanElement>(null);
  const cambiarTab = (t: 'info' | 'seasons') => {
    setTabMovida(true);
    setActiveTab(t);
  };
  const [openAddEpisodeSignal, setOpenAddEpisodeSignal] = useState(0);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [trailerFallido, setTrailerFallido] = useState<string | null>(null);
  const trailersFallidos = useRef<Set<string>>(new Set());
  // La ventana del tráiler del móvil avisa si YouTube no deja ver el vídeo fuera de su web.
  useEffect(() => {
    window.trailerBloqueado = (clave: string) => {
      setTrailerFallido(clave);
      setTrailerOpen(true);
    };
    return () => {
      window.trailerBloqueado = undefined;
    };
  }, []);
  const [actor, setActor] = useState<{ name: string; image: string } | null>(null);
  const [adminEditing, setAdminEditing] = useState(false);
  const [watched, setWatchedState] = useState<Set<number>>(new Set());
  const [watchError, setWatchError] = useState<{ texto: string; reintentar: () => void } | null>(null);

  // La ficha sale en cuanto llega; los episodios (en las series diarias son cientos), por su lado.
  const detail = useAsyncData(async () => {
    const show = await fetchShow(showId);
    if (!show) throw new Error('not-found');
    return show;
  }, [showId]);
  const episodios = useAsyncData(() => fetchEpisodes(showId), [showId]);
  const listaEpisodios = useMemo(() => episodios.data ?? [], [episodios.data]);
  const ponerEpisodio = (ep: Episode) =>
    episodios.mutate((prev) =>
      dedupeEpisodes([...(prev ?? []).filter((e) => e.tvmaze_episode_id !== ep.tvmaze_episode_id), ep]).sort(
        (a, b) => a.season - b.season || a.number - b.number,
      ),
    );
  const quitarEpisodio = (id: number) => episodios.mutate((prev) => (prev ?? []).filter((e) => e.tvmaze_episode_id !== id));

  const show = detail.data;
  // Especiales: aparte, para que un fallo aquí no impida ver la serie.
  const especiales = useAsyncData(() => fetchEspeciales(showId), [showId]);
  const listaEspeciales = especiales.data ?? [];
  useMarcaDeslizante(pestanas, subrayado, '[aria-selected="true"]', `${activeTab}|${Boolean(detail.data)}|${editing}`);

  // Mientras haya algo guardándose no se pisa lo que ya se ve marcado.
  const guardando = useRef(0);
  const loadWatched = useCallback(() => {
    if (guardando.current) return;
    fetchWatchedIds(showId)
      .then((ids) => {
        if (!guardando.current) setWatchedState(ids);
      })
      .catch(() => undefined);
  }, [showId]);
  useEffect(() => {
    loadWatched();
    return onWatchedChange(loadWatched);
  }, [loadWatched]);

  const today = toIsoDate(new Date());
  const airedIds = useMemo(
    () => listaEpisodios.filter((e) => e.airdate && e.airdate <= today && e.season > 0).map((e) => e.tvmaze_episode_id),
    [listaEpisodios, today],
  );
  const seriesDone = airedIds.length > 0 && airedIds.every((id) => watched.has(id));

  const toggleWatched = async (ids: number[], value: boolean) => {
    setWatchError(null);
    // Se ve al momento; si falla, se vuelve atrás.
    const cambian = ids.filter((id) => watched.has(id) !== value);
    const poner = (lista: number[], v: boolean) =>
      setWatchedState((antes) => {
        const s = new Set(antes);
        lista.forEach((id) => (v ? s.add(id) : s.delete(id)));
        return s;
      });
    poner(ids, value);
    guardando.current += 1;
    try {
      await setWatched(ids, value);
    } catch {
      poner(cambian, !value);
      setWatchError({ texto: 'No se ha guardado. Revisa la conexión.', reintentar: () => void toggleWatched(ids, value) });
    } finally {
      guardando.current -= 1;
      loadWatched();
    }
  };
  const status = statusLabel(show?.tv_status ?? null);

  const extracted = extractShowExtras(show?.synopsis_es);
  const savedCustom = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem(`show_custom_${showId}`) || '{}') : {};
  const rawShowType = extracted.showType ?? savedCustom.show_type ?? (show as any)?.show_type;
  const showType = nombreTipoSerie(rawShowType);
  const franchise = extracted.franchise ?? savedCustom.franchise ?? (show as any)?.franchise;

  const cerrarTrailer = useCallback(() => {
    setTrailerOpen(false);
    setTrailerFallido(null);
  }, []);
  const { mutate: cambiarSerie } = detail;
  const guardarTrailer = useCallback(
    (key: string, lang: string) => cambiarSerie((s) => (s ? { ...s, trailer_key: key, trailer_lang: lang } : s)),
    [cambiarSerie],
  );

  // Al abrir la ficha la administradora, entran o se completan los especiales de TMDB y TVMaze.
  const { reload: recargarEspeciales } = especiales;
  useEffect(() => {
    if (!isAdmin || !show) return;
    sincronizarEspeciales(show)
      .then((cambio) => cambio && recargarEspeciales())
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, show?.id]);

  const bloqueEspeciales = show && (
    <ShowExtras
      showId={show.id}
      showTitle={show.title}
      especiales={listaEspeciales}
      cargando={especiales.loading}
      fallo={especiales.error}
      edicion={isAdmin && adminEditing}
      onChanged={especiales.reload}
    />
  );

  return (
    <Modal title={editing ? 'Editar serie' : (show?.title ?? 'Serie')} onClose={onClose} maxWidth="max-w-4xl">
      {detail.loading && !show && <LoadingState label="Cargando serie..." />}
      {detail.error && <ErrorState message={detail.error} onRetry={detail.reload} />}

      {show && editing && (
        <EditShowForm
          show={show}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            detail.reload();
          }}
          onDeleted={() => {
            setEditing(false);
            onClose();
          }}
        />
      )}

      {show && !editing && (
        <div className="sv-cascada space-y-6">
          <div className="flex flex-col gap-5 sm:flex-row">
            <div className="mx-auto w-40 shrink-0 overflow-hidden rounded-2xl bg-slate-100 shadow-lg ring-1 ring-slate-200 sm:mx-0 sm:w-48 dark:ring-slate-700">
              <div className="aspect-[2/3] w-full">
                <Cartel url={show.poster_url} tam="lg" prioridad alt={show.title} icono="h-10 w-10" />
              </div>
            </div>

            <div className="flex-1 space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white sm:text-3xl">{show.title}</h2>
                  <span className={`sv-pop rounded-lg px-2.5 py-1 text-xs font-bold ${status.className}`} style={{ animationDelay: '.25s', animationFillMode: 'backwards' }}>{status.label}</span>
                  {(show as any).is_miniseries && (
                    <span className="rounded-lg bg-pastel-gold px-2.5 py-1 text-xs font-bold text-amber-800">Miniserie</span>
                  )}
                </div>

                <OtrosTitulos show={show} />

                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
                  <span><span className="font-semibold text-slate-700 dark:text-slate-300">Estreno:</span> {formatDate(show.premiered)}</span>
                  <span aria-hidden="true">·</span>
                  <span><span className="font-semibold text-slate-700 dark:text-slate-300">Emisión:</span> {show.network_name ?? 'Sin datos'}</span>
                  <span aria-hidden="true">·</span>
                  <span><span className="font-semibold text-slate-700 dark:text-slate-300">Duración Media:</span> {show.runtime ? `${show.runtime} min` : 'Sin datos'}</span>
                </p>

                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
                  <span><span className="font-semibold text-slate-700 dark:text-slate-300">Género:</span> {genresEs(show.genres) ?? 'Sin datos'}</span>

                  {showType && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span><span className="font-semibold text-slate-700 dark:text-slate-300">Tipo de Serie:</span> {showType}</span>
                    </>
                  )}

                  {franchise && franchise.trim() !== '' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span><span className="font-semibold text-slate-700 dark:text-slate-300">Franquicia:</span> {franchise}</span>
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-col divide-y divide-slate-200 rounded-xl bg-slate-50 text-sm sm:flex-row sm:divide-x sm:divide-y-0 dark:divide-slate-700 dark:bg-slate-800/80">
                <p className="flex-1 px-4 py-2.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Ver en EE.UU:</span>{' '}
                  <span className="font-bold text-slate-900 dark:text-slate-100">{formatPlatforms(show.us_platforms)}</span>
                </p>
                <p className="flex-1 px-4 py-2.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Ver en España:</span>{' '}
                  <span className="font-bold text-slate-900 dark:text-slate-100">{formatPlatforms(show.es_platforms)}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <ListToggle showId={show.id} onRequireLogin={onRequireLogin} />
                <button
                  type="button"
                  onClick={() => setTrailerOpen(true)}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:border-pastel-accent hover:text-pastel-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Ver tráiler
                </button>
                {airedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleWatched(airedIds, !seriesDone)}
                    aria-pressed={seriesDone}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                      seriesDone
                        ? 'bg-pastel-sage text-emerald-800 dark:bg-pastel-sageDark dark:text-emerald-200'
                        : 'border border-slate-200 bg-white text-slate-800 hover:border-pastel-accent hover:text-pastel-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Check className="h-4 w-4" strokeWidth={3} />
                    {seriesDone ? 'Serie vista' : 'Marcar serie como vista'}
                  </button>
                )}
                {show.rating !== null && (
                  <span className="flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-600 ring-1 ring-amber-200 dark:bg-amber-900/30 dark:ring-amber-800">
                    <Star className="h-4 w-4 fill-current" />
                    {show.rating}
                  </span>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:border-pastel-accent hover:text-pastel-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Pencil className="h-4 w-4" />
                    Editar
                  </button>
                )}
              </div>
            </div>
          </div>

          {watchError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
              {watchError.texto}
              <button type="button" onClick={watchError.reintentar} className="rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white transition hover:bg-rose-800">
                Reintentar
              </button>
            </div>
          )}

          <div className="border-b border-slate-200 dark:border-slate-800">
            <div ref={pestanas} role="tablist" aria-label="Contenido de la serie" className="relative flex items-center gap-4 sm:gap-6">
              <span ref={subrayado} aria-hidden="true" className="sv-marca -bottom-px h-0.5 rounded-full bg-pastel-accent" />
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'info'}
                onClick={() => cambiarTab('info')}
                className={`flex items-center gap-1.5 whitespace-nowrap px-0.5 pb-3 text-sm font-bold transition-colors duration-300 ${activeTab === 'info' ? 'text-pastel-accent' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
              >
                <Info className="h-4 w-4" />
                Información
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'seasons'}
                onClick={() => cambiarTab('seasons')}
                className={`flex items-center gap-1.5 whitespace-nowrap px-0.5 pb-3 text-sm font-bold transition-colors duration-300 ${activeTab === 'seasons' ? 'text-pastel-accent' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
              >
                <Layers className="h-4 w-4" />
                Temporadas{episodios.data ? ` (${new Set(listaEpisodios.map((episode) => episode.season)).size})` : ''}
              </button>
            </div>
          </div>

          <div>
          {activeTab === 'info' ? (
            <section key="info" className={`space-y-5 ${tabMovida ? 'v-izq' : ''}`}>
              <h3 className="sr-only">Información</h3>
              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Sinopsis</h4>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{extracted.cleanSynopsis ?? 'Sin sinopsis disponible.'}</p>
              </div>
              {show.characters && show.characters.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Reparto Principal</h4>
                  <ul className="grid grid-cols-2 gap-2">
                    {show.characters.slice(0, 8).map((member) => (
                      <li key={`${member.actor}-${member.character}`}>
                        <button
                          type="button"
                          onClick={() => setActor({ name: member.actor, image: member.image })}
                          aria-label={`Series de ${member.actor}`}
                          className="flex h-full w-full items-center gap-3 rounded-xl bg-pastel-cream p-2.5 text-left transition hover:ring-2 hover:ring-pastel-accent/40 dark:bg-slate-800"
                        >
                          <FotoReparto url={member.image} nombre={member.actor} />
                          <div className="min-w-0">
                            <p className="line-clamp-2 text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100">{member.character}</p>
                            <p className="line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{member.actor}</p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ) : (
            <section key="seasons" className="v-der space-y-4">
              <h3 className="sr-only">Temporadas</h3>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Fechas, duración y sinopsis de cada episodio. Pulsa el círculo para marcarlo como visto.
                </p>
                {isAdmin && (
                  <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminEditing((v) => !v)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:border-pastel-accent hover:text-pastel-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {adminEditing ? <Eye className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                    {adminEditing ? 'Ver como usuaria' : 'Editar episodios'}
                  </button>
                  {adminEditing && (
                  <button
                    type="button"
                    onClick={() => setOpenAddEpisodeSignal((n) => n + 1)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-pastel-accent px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Añadir
                  </button>
                  )}
                  </div>
                )}
              </div>

              {episodios.error && <ErrorState message={episodios.error} onRetry={episodios.reload} />}
              {!episodios.data && episodios.loading ? (
                <LoadingState label="Cargando episodios..." />
              ) : isAdmin && adminEditing ? (
                <AdminEpisodeEditor
                  show={{ id: show.id, title: show.title }}
                  episodes={listaEpisodios}
                  onEpisodio={ponerEpisodio}
                  onBorrado={quitarEpisodio}
                  openAddSignal={openAddEpisodeSignal}
                >
                  {bloqueEspeciales}
                </AdminEpisodeEditor>
              ) : (
                <ShowSeasons
                  showId={show.id}
                  tmdbId={show.tmdb_id}
                  showRef={show}
                  episodes={listaEpisodios}
                  watched={watched}
                  onToggleWatched={toggleWatched}
                  inicio={inicio}
                >
                  {bloqueEspeciales}
                </ShowSeasons>
              )}
            </section>
          )}
          </div>
        </div>
      )}
      {trailerOpen && show && (
        <TrailerModal
          show={show}
          onClose={cerrarTrailer}
          onEncontrado={guardarTrailer}
          fallida={trailerFallido}
          yaFallidas={trailersFallidos.current}
        />
      )}
      {actor && show && (
        <ActorModal
          actor={actor.name}
          photo={actor.image || null}
          showTmdbId={show.tmdb_id ?? null}
          currentShowId={show.id}
          onOpenShow={(id) => {
            setActor(null);
            onOpenShow?.(id);
          }}
          onClose={() => setActor(null)}
        />
      )}
    </Modal>
  );
}
/** Foto del reparto en círculo. Las fotos vienen de pie: se encuadra la cara, que está en el tercio de arriba. */
function FotoReparto({ url, nombre }: { url: string; nombre: string }) {
  const [falla, setFalla] = useState(!url);
  const marco = 'flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-pastel-lavender sm:h-[68px] sm:w-[68px] dark:bg-pastel-lavenderDark';
  if (falla) {
    const letras = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
    return <span aria-hidden="true" className={`${marco} text-sm font-bold text-pastel-mauveInk dark:text-pastel-mauveInkDark`}>{letras}</span>;
  }
  return (
    <span className={marco}>
      <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFalla(true)} className="h-full w-full object-cover object-[50%_18%]" />
    </span>
  );
}

/** «Título original» y «En España» cuando no coinciden con el que se ve. */
function OtrosTitulos({ show }: { show: Show }) {
  const visto = (show.title ?? '').trim().toLowerCase();
  const filas: [string, string][] = [];
  const original = show.original_title?.trim();
  const es = show.title_es?.trim();
  if (original && original.toLowerCase() !== visto) filas.push(['Título original', original]);
  if (es && es.toLowerCase() !== visto && es.toLowerCase() !== original?.toLowerCase()) filas.push(['En España', es]);
  if (!filas.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 break-words text-sm text-slate-500 dark:text-slate-400">
      {filas.map(([etiqueta, valor], i) => (
        <span key={etiqueta} className="min-w-0">
          {i > 0 && <span aria-hidden="true" className="mr-3">·</span>}
          <span className="font-semibold text-slate-700 dark:text-slate-300">{etiqueta}:</span> <span lang={etiqueta === 'En España' ? 'es' : show.original_language ?? undefined}>{valor}</span>
        </span>
      ))}
    </p>
  );
}
