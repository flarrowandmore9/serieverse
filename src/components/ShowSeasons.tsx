import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Check, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { vibrar } from '@/lib/animaciones';
import EpisodeSynopsis from '@/components/EpisodeSynopsis';
import { fetchSeasonOverviews, fetchTvmazeSummaries, findTmdbId, fetchSeasonTotals, type Synopsis } from '@/lib/tmdb';
import { toIsoDate } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { useAsyncData } from '@/hooks/useAsyncData';
import { explicarError, fetchAppSettings, upsertAppSetting } from '@/lib/admin';
import { formatDate } from '@/lib/format';
import { SPECIAL_TAG_LABELS, SPECIAL_TAG_STYLES, fetchShow } from '@/lib/catalog';
import type { Episode, EpisodeRole } from '@/lib/types';

type ShowSeasonsProps = {
  showId?: number;
  tmdbId?: number | null;
  /** Datos para buscar sinopsis fuera cuando la base de datos aún no las tiene. */
  showRef?: { tmdb_id?: number | null; tvmaze_id?: number | null; imdb_id?: string | null; title: string; premiered?: string | null };
  episodes: Episode[];
  watched?: Set<number>;
  onToggleWatched?: (episodeIds: number[], watched: boolean) => void;
  /** Temporada y episodio por los que se abre (al llegar desde un widget). */
  inicio?: { temporada: number; episodio: number } | null;
  /** Lo que va debajo de la última temporada. */
  children?: ReactNode;
};

type SpainPremiereEntry = {
  id: number;
  title: string;
  poster_url?: string | null;
  season?: number | null;
  platform?: string | null;
};

type SpainPremieresMap = Record<string, SpainPremiereEntry[]>;
type SeasonNoteMap = Record<string, string>;
type SeasonHeaderMap = Record<string, string>;
type SeasonNotePosition = 'before' | 'after';
type SeasonNotePositionMap = Record<string, SeasonNotePosition>;

const SPAIN_PREMIERES_SETTING_KEY = 'spain_premieres';
const SEASON_NOTES_SETTING_KEY = 'season_notes';
const SEASON_HEADERS_SETTING_KEY = 'season_headers';
const SEASON_NOTE_POSITIONS_SETTING_KEY = 'season_note_positions';

type SeasonPremiereMatch = {
  dateIso: string;
  indexInDay: number;
  entry: SpainPremiereEntry;
};

const ROLE_LABELS: Partial<Record<EpisodeRole, string>> = {
  series_premiere: 'Estreno',
  season_premiere: 'Estreno Temporada',
  mid_season_finale: 'Final Mitad Temporada',
  season_finale: 'Final Temporada',
};

const ROLE_STYLES: Partial<Record<EpisodeRole, string>> = {
  series_premiere: 'mt-1 ml-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-100',
  season_premiere: 'mt-1 ml-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100',
  mid_season_finale: 'mt-1 ml-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100',
  season_finale: 'mt-1 ml-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100 ',
};

function parseJsonMap<T extends Record<string, any>>(raw: string | undefined | null): T {
  if (!raw) return {} as T;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

export default function ShowSeasons({ showId, tmdbId, showRef, episodes, watched, onToggleWatched, inicio, children }: ShowSeasonsProps) {
  const today = toIsoDate(new Date());
  // Sinopsis que aún no están en la base de datos: se piden a TMDB al abrir la temporada.
  const [fallbackOverviews, setFallbackOverviews] = useState<Record<string, Synopsis>>({});
  const { isAdmin } = useAuth();
  const settingsState = useAsyncData(() => fetchAppSettings(), [showId]);

  const seasons = useMemo(() => {
    const grouped = new Map<number, Episode[]>();
    for (const episode of episodes) {
      const list = grouped.get(episode.season) ?? [];
      list.push(episode);
      grouped.set(episode.season, list);
    }
    return [...grouped.entries()].sort(([a], [b]) => a - b);
  }, [episodes]);

  // Total real de cada temporada, aunque aún no estén cargados todos sus episodios.
  const totales = useAsyncData(async () => {
    const id = tmdbId ?? (showRef ? await findTmdbId(showRef).catch(() => null) : null);
    return id ? fetchSeasonTotals(id) : new Map<number, number>();
  }, [showId, tmdbId]);

  const [openSeason, setOpenSeason] = useState<number | null>(inicio?.temporada ?? null);
  const caja = useRef<HTMLDivElement>(null);
  const llegado = useRef(false);
  useEffect(() => {
    if (!inicio || llegado.current) return;
    const fila = caja.current?.querySelector(`[data-ep="${inicio.temporada}-${inicio.episodio}"]`);
    if (!fila) return;
    llegado.current = true;
    // Tras el despliegue de la temporada, el episodio queda a la vista y brilla un momento.
    const t = window.setTimeout(() => {
      fila.scrollIntoView({ block: 'center', behavior: 'smooth' });
      fila.classList.add('sv-luz');
    }, 450);
    return () => window.clearTimeout(t);
  }, [inicio, episodes]);
  const [editingSeason, setEditingSeason] = useState<number | null>(null);
  const [dateInput, setDateInput] = useState<string>('');
  const [platformInput, setPlatformInput] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // El episodio recién marcado dibuja su marca y salta.
  const [recien, setRecien] = useState<number | null>(null);

  const spainPremieresMap = useMemo(
    () => parseJsonMap<SpainPremieresMap>(settingsState.data?.[SPAIN_PREMIERES_SETTING_KEY]),
    [settingsState.data],
  );

  const seasonNotesMap = useMemo(
    () => parseJsonMap<SeasonNoteMap>(settingsState.data?.[SEASON_NOTES_SETTING_KEY]),
    [settingsState.data],
  );

  const seasonHeadersMap = useMemo(
    () => parseJsonMap<SeasonHeaderMap>(settingsState.data?.[SEASON_HEADERS_SETTING_KEY]),
    [settingsState.data],
  );

  const seasonNotePositionsMap = useMemo(
    () => parseJsonMap<SeasonNotePositionMap>(settingsState.data?.[SEASON_NOTE_POSITIONS_SETTING_KEY]),
    [settingsState.data],
  );

  const matchesBySeason = useMemo(() => {
    const result = new Map<number, SeasonPremiereMatch[]>();
    if (!showId) return result;

    const entries = Object.entries(spainPremieresMap).sort(([a], [b]) => a.localeCompare(b));
    for (const [dateIso, list] of entries) {
      (list ?? []).forEach((entry, indexInDay) => {
        if (Number(entry.id) === Number(showId)) {
          const sNum = entry.season && entry.season > 0 ? Number(entry.season) : 1;
          const arr = result.get(sNum) ?? [];
          arr.push({ dateIso, indexInDay, entry });
          result.set(sNum, arr);
        }
      });
    }
    return result;
  }, [spainPremieresMap, showId]);

  useEffect(() => {
    if (editingSeason === null) return;
    const existing = (matchesBySeason.get(editingSeason) ?? [])[0];
    setDateInput(existing?.dateIso ?? '');
    setPlatformInput(existing?.entry.platform ?? '');
    setErrorMsg(null);
  }, [editingSeason, matchesBySeason]);

  const handleSaveSeasonPremiere = async (event: FormEvent<HTMLFormElement>, seasonNum: number) => {
    event.preventDefault();
    if (!isAdmin || !showId) return;
    if (!dateInput) {
      setErrorMsg('Indica la fecha de estreno en España.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const nextMap: SpainPremieresMap = {};
      for (const [dKey, dList] of Object.entries(spainPremieresMap)) {
        const filtered = (dList ?? []).filter(
          (item) => !(Number(item.id) === Number(showId) && Number(item.season || 1) === seasonNum),
        );
        if (filtered.length > 0) nextMap[dKey] = filtered;
      }

      // El título sale siempre de la propia serie; nunca de otra entrada del día ni de un número.
      let titulo = showRef?.title?.trim() ?? '';
      if (!titulo) {
        const guardada = Object.values(spainPremieresMap).flat().find(
          (item) => Number(item?.id) === Number(showId) && item.title && !/^Serie #\d+$/.test(item.title),
        );
        titulo = guardada?.title ?? '';
      }
      if (!titulo) titulo = (await fetchShow(showId))?.title ?? '';
      if (!titulo) throw new Error('No se encontró el título de la serie.');

      const targetList = [...(nextMap[dateInput] ?? [])];
      targetList.push({
        id: showId,
        title: titulo,
        season: seasonNum,
        platform: platformInput.trim() || null,
      });

      nextMap[dateInput] = targetList;
      await upsertAppSetting(SPAIN_PREMIERES_SETTING_KEY, JSON.stringify(nextMap));
      setEditingSeason(null);
      settingsState.reload();
    } catch (e) {
      setErrorMsg(`No se pudo guardar el estreno en España. ${explicarError(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePremiere = async (match: SeasonPremiereMatch) => {
    if (!isAdmin) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const nextMap: SpainPremieresMap = { ...spainPremieresMap };
      const updatedDay = (nextMap[match.dateIso] ?? []).filter((_, idx) => idx !== match.indexInDay);
      if (updatedDay.length > 0) nextMap[match.dateIso] = updatedDay;
      else delete nextMap[match.dateIso];
      await upsertAppSetting(SPAIN_PREMIERES_SETTING_KEY, JSON.stringify(nextMap));
      settingsState.reload();
    } catch {
      setErrorMsg('No se pudo eliminar el aviso.');
    } finally {
      setSaving(false);
    }
  };

  // Episodios de la temporada abierta sin sinopsis en español: se buscan en TMDB (español o inglés)
  // y en TVMaze. Así se ven aunque la sincronización todavía no haya pasado por esta serie.
  useEffect(() => {
    if (openSeason === null) return;
    const season = openSeason;
    const list = episodes.filter((e) => e.season === season);
    if (!list.some((e) => !e.overview || e.overview_lang === 'en')) return;
    let cancelled = false;
    const merge = (entries: [string, Synopsis][]) => {
      if (cancelled || !entries.length) return;
      setFallbackOverviews((prev) => {
        const next = { ...prev };
        for (const [key, value] of entries) {
          const current = next[key];
          if (!current || (current.lang === 'en' && value.lang === 'es')) next[key] = value;
        }
        return next;
      });
    };
    (async () => {
      const id = tmdbId ?? (showRef ? await findTmdbId(showRef).catch(() => null) : null);
      if (id) {
        const map = await fetchSeasonOverviews(id, season);
        merge([...map.entries()].map(([number, value]) => [`${season}-${number}`, value]));
      }
      if (showRef?.tvmaze_id) {
        const map = await fetchTvmazeSummaries(showRef.tvmaze_id);
        merge([...map.entries()].filter(([key]) => key.startsWith(`${season}-`)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openSeason, tmdbId, showRef, episodes]);

  return (
    <div ref={caja} className="space-y-4 rounded-2xl border border-pastel-accent/25 bg-pastel-cream/60 p-4 dark:bg-slate-800/60">
      {seasons.length === 0 && <p className="text-sm text-slate-500">Todavía no hay episodios cargados para esta serie.</p>}
      {seasons.map(([season, list]) => {
        const isOpen = openSeason === season;
        const key = showId ? `${showId}-${season}` : '';
        const customLabel = key ? seasonHeadersMap[key]?.trim() : '';
        const headerLabel = customLabel ? (
          customLabel
        ) : (
          <>
            Temporada {season}
            <span className="font-semibold normal-case text-slate-500 dark:text-slate-400"> · {Math.max(list.length, totales.data?.get(season) ?? 0)} ep.</span>
          </>
        );
        const seasonPremieres = matchesBySeason.get(season) ?? [];
        const seasonNote = key ? (seasonNotesMap[key] ?? '').trim() : '';
        const hasCustomNote = Boolean(seasonNote);
        const position = key && seasonNotePositionsMap[key] === 'before' ? 'before' : 'after';

        const noteBanner = hasCustomNote ? (
          <div className="border-t border-slate-200 bg-pastel-mauve/80 px-4 py-2.5 text-xs font-semibold text-pastel-mauveInk dark:border-slate-700 dark:bg-pastel-mauveDark dark:text-pastel-mauveInkDark">
            {seasonNote}
          </div>
        ) : null;

        const airedIds = list.filter((e) => e.airdate && e.airdate <= today).map((e) => e.tvmaze_episode_id);
        const seenCount = watched ? airedIds.filter((id) => watched.has(id)).length : 0;
        const seasonDone = airedIds.length > 0 && seenCount === airedIds.length;
        const total = Math.max(list.length, totales.data?.get(season) ?? 0);
        const alDia = seasonDone && airedIds.length < total;
        const proximo = watched && watched.size > 0 ? airedIds.find((id) => !watched.has(id)) : undefined;

        const episodesList = (
          <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {list.map((episode, i) => {
              const role = episode.role_override ?? 'regular';
              const showRoleBadge = role !== 'regular' && Boolean(ROLE_LABELS[role]);
              const showSpecialBadge = episode.special_tag !== null && episode.special_tag !== undefined;
              const aired = episode.airdate !== null && episode.airdate !== '' && episode.airdate <= today;
              const isSeen = watched?.has(episode.tvmaze_episode_id) ?? false;
              const fallback = fallbackOverviews[`${episode.season}-${episode.number}`];
              // Orden: español guardado, español de TMDB, inglés guardado, inglés de fuera.
              const stored = episode.overview?.trim() ? { text: episode.overview, lang: episode.overview_lang === 'en' ? 'en' : 'es' } : null;
              const best =
                stored?.lang === 'es' ? stored : fallback?.lang === 'es' ? fallback : stored ?? fallback ?? null;
              const synopsis = best?.text ?? null;
              const synopsisLang = best?.lang ?? null;
              return (
                <li key={episode.tvmaze_episode_id} data-ep={`${episode.season}-${episode.number}`} style={{ '--i': i } as CSSProperties} className="sv-ep flex gap-3 px-4 py-2.5 text-sm">
                  {onToggleWatched && (
                    <button
                      type="button"
                      disabled={!aired}
                      onClick={() => {
                        if (!isSeen) {
                          setRecien(episode.tvmaze_episode_id);
                          vibrar('ok');
                        } else vibrar();
                        onToggleWatched([episode.tvmaze_episode_id], !isSeen);
                      }}
                      aria-pressed={isSeen}
                      aria-label={isSeen ? `Desmarcar episodio ${episode.number}` : `Marcar episodio ${episode.number} como visto`}
                      title={aired ? (isSeen ? 'Visto' : 'Marcar como visto') : 'Todavía no se ha emitido'}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${isSeen && recien === episode.tvmaze_episode_id ? 'sv-pop' : ''} ${proximo === episode.tvmaze_episode_id ? 'sv-anillo' : ''} ${
                        isSeen
                          ? 'bg-pastel-accent text-white'
                          : aired
                            ? 'text-transparent ring-2 ring-inset ring-slate-300 hover:ring-pastel-accent dark:ring-slate-600'
                            : 'cursor-not-allowed text-transparent ring-2 ring-inset ring-slate-200 opacity-50 dark:ring-slate-700'
                      }`}
                    >
                      <Check className={`h-3 w-3 ${isSeen && recien === episode.tvmaze_episode_id ? 'sv-tick' : ''}`} strokeWidth={3.5} />
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className={`min-w-0 text-xs font-bold transition-colors duration-300 ${isSeen ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                        <span className="mr-1.5 font-bold text-pastel-accent">E{episode.number}</span>
                        <span className={isSeen ? 'line-through decoration-slate-300 dark:decoration-slate-600' : ''}>{episode.name_es ?? episode.name ?? `Episodio ${episode.number}`}</span>
                        {showRoleBadge && (
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${ROLE_STYLES[role]}`}>{ROLE_LABELS[role]}</span>
                        )}
                        {showSpecialBadge && episode.special_tag != null && (
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${SPECIAL_TAG_STYLES[episode.special_tag!]}`}>{SPECIAL_TAG_LABELS[episode.special_tag!]}</span>
                        )}
                      </div>
                      <span className="shrink-0 text-xs text-slate-500">
                        {episode.airdate ? formatDate(episode.airdate) : 'Sin fecha'}
                        {episode.runtime ? ` · ${episode.runtime} min` : ''}
                      </span>
                    </div>
                    <EpisodeSynopsis text={synopsis} lang={synopsisLang} />
                  </div>
                </li>
              );
            })}
          </ul>
        );

        return (
          <div key={season} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-2 pr-3 transition hover:bg-pastel-cream/60 dark:hover:bg-slate-800">
              <button
                type="button"
                onClick={() => setOpenSeason(isOpen ? null : season)}
                aria-expanded={isOpen}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-3 text-left sm:gap-3 sm:px-4"
              >
                <p className="min-w-0 truncate whitespace-nowrap text-xs font-black uppercase tracking-wide text-pastel-accent">{headerLabel}</p>
                <span className="flex shrink-0 items-center gap-3">
                  {watched && airedIds.length > 0 && (
                    <span className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                      <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 sm:block dark:bg-slate-700">
                        <span className={`block h-full rounded-full bg-pastel-accent transition-all duration-500 ease-out ${seenCount > 0 && seenCount < airedIds.length ? 'sv-viva' : ''}`} style={{ width: `${(seenCount / total) * 100}%` }} />
                      </span>
                      <span className="tabular-nums">
                        <span key={seenCount} className="sv-pop inline-block">{seenCount}</span>/{total}
                      </span>
                    </span>
                  )}
                  <ChevronDown className="sv-chevron h-4 w-4 text-slate-500" />
                </span>
              </button>
              {onToggleWatched && airedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onToggleWatched(airedIds, !seasonDone)}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                    seasonDone
                      ? 'bg-pastel-sage text-emerald-800 dark:bg-pastel-sageDark dark:text-emerald-200'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:text-pastel-accent hover:ring-pastel-accent dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                  }`}
                >
                  <span className="sm:hidden">{alDia ? 'Al día' : seasonDone ? 'Vista' : 'Marcar'}</span>
                  <span className="hidden sm:inline">{alDia ? 'Al día' : seasonDone ? 'Temporada vista' : 'Marcar temporada'}</span>
                </button>
              )}
            </div>

            {isOpen && (
              <div className="sv-despliega">
                {position === 'before' && noteBanner}
                {episodesList}
                {position === 'after' && noteBanner}

                {((!hasCustomNote && seasonPremieres.length > 0) || isAdmin) && (
                  <div className="space-y-2.5 border-t border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/40">
                    {!hasCustomNote &&
                      seasonPremieres.map((match) => (
                        <div
                          key={`${match.dateIso}-${match.indexInDay}`}
                          className="flex items-center justify-between gap-2 rounded-xl bg-pastel-mauve/90 px-3 py-2 text-xs text-pastel-mauveInk dark:bg-pastel-mauveDark dark:text-pastel-mauveInkDark"
                        >
                          <p className="font-semibold">
                            Estreno en España: <span className="font-bold">{formatDate(match.dateIso)}</span>
                            {match.entry.platform ? ` en ${match.entry.platform}` : ''}
                          </p>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleDeletePremiere(match)}
                              aria-label="Eliminar estreno en España de esta temporada"
                              className="rounded-lg p-1 text-pastel-mauveInk transition hover:bg-pastel-mauveDot/40 dark:text-pastel-mauveInkDark dark:hover:bg-pastel-mauveDot/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}

                    {isAdmin && showId && (
                      <div>
                        {editingSeason === season ? (
                          <form onSubmit={(e) => handleSaveSeasonPremiere(e, season)} className="space-y-2 rounded-xl border border-pastel-mauveDot/50 bg-white p-3 dark:border-pastel-mauveDot/40 dark:bg-slate-900">
                            <p className="text-[11px] font-bold text-pastel-mauveInk dark:text-pastel-mauveInkDark">
                              Estreno en España · Temporada {season}
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <label className="block space-y-1">
                                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Fecha en España</span>
                                <input
                                  type="date"
                                  value={dateInput}
                                  onChange={(e) => setDateInput(e.target.value)}
                                  className="w-full rounded-lg border border-slate-200 bg-pastel-cream px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Plataforma / Cadena</span>
                                <input
                                  type="text"
                                  value={platformInput}
                                  onChange={(e) => setPlatformInput(e.target.value)}
                                  placeholder="Ej: Disney+ España"
                                  className="w-full rounded-lg border border-slate-200 bg-pastel-cream px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </label>
                            </div>
                            {errorMsg && <p key={errorMsg} role="alert" className="sv-sacude text-[11px] font-medium text-rose-600">{errorMsg}</p>}
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingSeason(null)}
                                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Cancelar
                              </button>
                              <button
                                type="submit"
                                disabled={saving}
                                className="rounded-lg bg-pastel-accent px-3 py-1.5 text-xs font-bold text-white transition hover:bg-pastel-accentHover disabled:opacity-60"
                              >
                                {saving ? 'Guardando...' : 'Guardar'}
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingSeason(season)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-pastel-mauveDot px-2.5 py-1.5 text-[11px] font-bold text-pastel-mauveInk transition hover:bg-pastel-mauve/50 dark:border-pastel-mauveDot/40 dark:text-pastel-mauveInkDark dark:hover:bg-pastel-mauveDark"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {seasonPremieres.length > 0 ? 'Editar estreno en España' : 'Añadir estreno en España'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {children}
    </div>
  );
}
