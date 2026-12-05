import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAsyncData } from '@/hooks/useAsyncData';
import { fetchAppSettings, upsertAppSetting } from '@/lib/admin';
import ExpandableText from '@/components/ExpandableText';
import { BulkWatchButton, EpisodeWatchToggle } from '@/components/WatchControls';
import { useToday } from '@/hooks/useToday';
import type { WatchedController } from '@/hooks/useWatched';
import { formatDate } from '@/lib/format';
import { SPECIAL_TAG_LABELS, SPECIAL_TAG_STYLES } from '@/lib/catalog';
import { getWatchedStats, hasAired } from '@/lib/watched';
import type { Episode, EpisodeRole } from '@/lib/types';

type ShowSeasonsProps = {
  showId?: number;
  episodes: Episode[];
  watched: WatchedController;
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

export default function ShowSeasons({ showId, episodes, watched }: ShowSeasonsProps) {
  const { isAdmin } = useAuth();
  const today = useToday();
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

  const [openSeason, setOpenSeason] = useState<number | null>(null);
  const [editingSeason, setEditingSeason] = useState<number | null>(null);
  const [dateInput, setDateInput] = useState<string>('');
  const [platformInput, setPlatformInput] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

      const targetList = [...(nextMap[dateInput] ?? [])];
      targetList.push({
        id: showId,
        title: targetList[0]?.title || '',
        season: seasonNum,
        platform: platformInput.trim() || null,
      });

      let knownTitle = '';
      for (const dList of Object.values(spainPremieresMap)) {
        const found = (dList ?? []).find((item) => Number(item.id) === Number(showId) && item.title);
        if (found?.title) {
          knownTitle = found.title;
          break;
        }
      }
      targetList[targetList.length - 1].title = knownTitle || `Serie #${showId}`;

      nextMap[dateInput] = targetList;
      await upsertAppSetting(SPAIN_PREMIERES_SETTING_KEY, JSON.stringify(nextMap));
      setEditingSeason(null);
      settingsState.reload();
    } catch {
      setErrorMsg('No se pudo guardar el mensaje de estreno en España.');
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

  if (seasons.length === 0) {
    return <p className="text-sm text-slate-500">Todavía no hay episodios cargados para esta serie.</p>;
  }

  return (
    <div className="space-y-4 rounded-2xl border border-pastel-accent/25 bg-pastel-cream/60 p-4 dark:bg-slate-800/60">
      {seasons.map(([season, list]) => {
        const isOpen = openSeason === season;
        const key = showId ? `${showId}-${season}` : '';
        const headerLabel = (key && seasonHeadersMap[key]?.trim()) || `Temporada ${season} · ${list.length} episodios`;
        const seasonPremieres = matchesBySeason.get(season) ?? [];
        const seasonNote = key ? (seasonNotesMap[key] ?? '').trim() : '';
        const hasCustomNote = Boolean(seasonNote);
        const position = key && seasonNotePositionsMap[key] === 'before' ? 'before' : 'after';

        const noteBanner = hasCustomNote ? (
          <div className="border-t border-slate-200 bg-violet-100/80 px-4 py-2.5 text-xs font-semibold text-violet-900 dark:border-slate-700 dark:bg-violet-900/50 dark:text-violet-100">
            {seasonNote}
          </div>
        ) : null;

        const seasonStats = getWatchedStats(list, watched.isWatched, today);
        const toggleSeason = () => {
          if (seasonStats.complete) {
            void watched.setEpisodes(list.map((ep) => ep.tvmaze_episode_id), false);
          } else {
            const pending = list
              .filter((ep) => hasAired(ep, today) && !watched.isWatched(ep.tvmaze_episode_id))
              .map((ep) => ep.tvmaze_episode_id);
            void watched.setEpisodes(pending, true);
          }
        };

        const episodesList = (
          <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {list.map((episode) => {
              const role = episode.role_override ?? 'regular';
              const showRoleBadge = role !== 'regular';
              const showSpecialBadge = episode.special_tag !== null && episode.special_tag !== undefined;
              const episodeId = episode.tvmaze_episode_id;
              const isWatched = watched.isWatched(episodeId);
              const overview = episode.overview_es?.trim();
              return (
                <li key={episodeId} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                  <EpisodeWatchToggle
                    checked={isWatched}
                    aired={hasAired(episode, today)}
                    episodeLabel={`episodio ${episode.number}`}
                    onToggle={() => void watched.setEpisodes([episodeId], !isWatched)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <div className={`truncate text-xs font-bold ${isWatched ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'}`}>
                        <span className="shrink-0 mr-1.5 font-bold text-pastel-accent">E{episode.number}</span>
                        <span className="truncate text-xs font-bold">{episode.name ?? 'Sin título'}</span>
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
                    {overview && (
                      <ExpandableText text={overview} className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400" />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        );

        return (
          <div key={season} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-2 px-4 py-3 transition hover:bg-pastel-cream/60 dark:hover:bg-slate-800">
              <button
                type="button"
                onClick={() => setOpenSeason(isOpen ? null : season)}
                aria-expanded={isOpen}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
              >
                <p className="text-xs font-black uppercase tracking-wide text-pastel-accent">{headerLabel}</p>
                <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              <BulkWatchButton stats={seasonStats} scope="temporada" onToggle={toggleSeason} busy={watched.busy} />
            </div>

            {isOpen && (
              <div>
                {position === 'before' && noteBanner}
                {episodesList}
                {position === 'after' && noteBanner}

                {((!hasCustomNote && seasonPremieres.length > 0) || isAdmin) && (
                  <div className="space-y-2.5 border-t border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/40">
                    {!hasCustomNote &&
                      seasonPremieres.map((match) => (
                        <div
                          key={`${match.dateIso}-${match.indexInDay}`}
                          className="flex items-center justify-between gap-2 rounded-xl bg-violet-100/90 px-3 py-2 text-xs text-violet-900 dark:bg-violet-900/50 dark:text-violet-100"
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
                              className="rounded-lg p-1 text-violet-800 transition hover:bg-violet-200/70 dark:text-violet-200 dark:hover:bg-violet-800/60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}

                    {isAdmin && showId && (
                      <div>
                        {editingSeason === season ? (
                          <form onSubmit={(e) => handleSaveSeasonPremiere(e, season)} className="space-y-2 rounded-xl border border-violet-200 bg-white p-3 dark:border-violet-800 dark:bg-slate-900">
                            <p className="text-[11px] font-bold text-violet-900 dark:text-violet-200">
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
                            {errorMsg && <p className="text-[11px] font-medium text-rose-600">{errorMsg}</p>}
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
                                className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-violet-700 disabled:opacity-60"
                              >
                                {saving ? 'Guardando...' : 'Guardar'}
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingSeason(season)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-violet-300 px-2.5 py-1.5 text-[11px] font-bold text-violet-800 transition hover:bg-violet-100/60 dark:border-violet-700 dark:text-violet-200 dark:hover:bg-violet-900/40"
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
    </div>
  );
}