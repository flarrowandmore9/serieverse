import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2, Tv } from 'lucide-react';
import AdminCalendarEditor from '@/components/AdminCalendarEditor';
import { EmptyState, ErrorState, LoadingState } from '@/components/PageStates';
import { useAuth } from '@/context/AuthContext';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useToday } from '@/hooks/useToday';
import { fetchAppSettings, upsertAppSetting } from '@/lib/admin';
import {
  fetchCalendarEpisodes,
  SPECIAL_TAG_LABELS,
  SPECIAL_TAG_STYLES,
  type CalendarEpisodeWithSpain,
} from '@/lib/catalog';
import { formatDate, monthBounds, parseIsoDate, toIsoDate } from '@/lib/format';
import type { CalendarEpisode, EpisodeRole } from '@/lib/types';
import { posterSrc } from '@/lib/images';
import { getHideWatched } from '@/lib/preferences';
import { supabase } from '@/lib/supabase';

type CalendarViewProps = {
  onOpenShow: (showId: number) => void;
};

type SpainPremiereEntry = {
  id: number;
  title: string;
  poster_url?: string | null;
  season?: number | null;
  platform?: string | null;
};

type SpainPremieresMap = Record<string, SpainPremiereEntry[]>;
type LegendFilterType = EpisodeRole | 'spain_premiere' | null;

const SPAIN_PREMIERES_SETTING_KEY = 'spain_premieres';
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTHS = Array.from({ length: 12 }, (_, index) =>
  new Date(2000, index, 1).toLocaleDateString('es-ES', { month: 'long' }),
);
const YEAR_SPAN = 10;
const MAX_CHIPS_PER_DAY = 2;

const SPAIN_PREMIERE_CHIP = 'bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-100';
const SPAIN_PREMIERE_DOT = 'bg-violet-400';

const ROLE_LEGEND: { role: EpisodeRole; label: string; chip: string; dot: string }[] = [
  {
    role: 'regular',
    label: 'Emisión Normal',
    chip: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-100',
    dot: 'bg-slate-300 dark:bg-slate-500',
  },
  {
    role: 'series_premiere',
    label: 'Estreno Serie',
    chip: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-100',
    dot: 'bg-sky-400',
  },
  {
    role: 'season_premiere',
    label: 'Estreno Temporada',
    chip: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100',
    dot: 'bg-emerald-400',
  },
  {
    role: 'mid_season_finale',
    label: 'Final Mitad Temporada',
    chip: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100',
    dot: 'bg-amber-400',
  },
  {
    role: 'season_finale',
    label: 'Final Temporada',
    chip: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100',
    dot: 'bg-rose-400',
  },
];

const ROLE_CHIP: Record<EpisodeRole, string> = Object.fromEntries(
  ROLE_LEGEND.map((item) => [item.role, item.chip]),
) as Record<EpisodeRole, string>;

function parseSpainPremieres(raw: string | undefined | null): SpainPremieresMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function formatSpainPremiereSubtitle(entry: SpainPremiereEntry): string | null {
  const parts: string[] = [];
  if (entry.season && entry.season > 0) parts.push(`Temporada ${entry.season}`);
  if (entry.platform && entry.platform.trim()) parts.push(entry.platform.trim());
  return parts.length > 0 ? parts.join(' · ') : null;
}

function buildMonthGrid(year: number, monthIndex: number): (string | null)[] {
  const firstWeekday = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: (string | null)[] = Array(firstWeekday).fill(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(toIsoDate(new Date(year, monthIndex, day)));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export default function CalendarView({ onOpenShow }: CalendarViewProps) {
  const today = useToday();
  const todayDate = parseIsoDate(today);
  const [cursor, setCursor] = useState({ year: todayDate.getFullYear(), month: todayDate.getMonth() });
  const [selectedDay, setSelectedDay] = useState<string | null>(today);
  const [activeFilter, setActiveFilter] = useState<LegendFilterType>(null);
  const [editor, setEditor] = useState<{
    episode: CalendarEpisode | null;
    mode: 'episode' | 'spain_premiere';
  } | null>(null);
  const { isAdmin } = useAuth();
  const dayPanelRef = useRef<HTMLElement | null>(null);

  const bounds = monthBounds(cursor.year, cursor.month);
  const calendar = useAsyncData(() => fetchCalendarEpisodes(bounds.start, bounds.end), [bounds.start, bounds.end]);
  const settingsState = useAsyncData(() => fetchAppSettings(), [bounds.start, bounds.end]);
  const { session } = useAuth();
  const hideWatched = getHideWatched() && Boolean(session);
  // Episodios ya vistos del mes (solo si se ha elegido ocultarlos en Mis Listas).
  const watchedState = useAsyncData(async () => {
    if (!hideWatched || !calendar.data?.length) return new Set<number>();
    const ids = calendar.data.map((e) => e.tvmaze_episode_id);
    const seen = new Set<number>();
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await supabase.from('user_watched').select('episode_id').in('episode_id', ids.slice(i, i + 300));
      (data ?? []).forEach((r) => seen.add(r.episode_id as number));
    }
    return seen;
  }, [hideWatched, calendar.data]);

  const spainPremieresByDay = useMemo(
    () => parseSpainPremieres(settingsState.data?.[SPAIN_PREMIERES_SETTING_KEY]),
    [settingsState.data],
  );

  const episodesByDay = useMemo(() => {
    const map = new Map<string, CalendarEpisodeWithSpain[]>();
    for (const episode of calendar.data ?? []) {
      if (watchedState.data?.has(episode.tvmaze_episode_id)) continue;
      if (activeFilter && activeFilter !== 'spain_premiere' && episode.role !== activeFilter) {
        continue;
      }
      if (activeFilter === 'spain_premiere') {
        continue;
      }
      const list = map.get(episode.airdate) ?? [];
      list.push(episode);
      map.set(episode.airdate, list);
    }
    return map;
  }, [calendar.data, activeFilter, watchedState.data]);

  const filteredSpainPremieresByDay = useMemo(() => {
    if (activeFilter && activeFilter !== 'spain_premiere') {
      return {} as SpainPremieresMap;
    }
    return spainPremieresByDay;
  }, [spainPremieresByDay, activeFilter]);

  const cells = useMemo(() => buildMonthGrid(cursor.year, cursor.month), [cursor]);
  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString('es-ES', {
    month: 'long',
    year: 'numeric',
  });
  const selectedEpisodes = selectedDay ? (episodesByDay.get(selectedDay) ?? []) : [];
  const selectedSpainPremieres = selectedDay ? (filteredSpainPremieresByDay[selectedDay] ?? []) : [];
  const years = Array.from({ length: YEAR_SPAN * 2 + 1 }, (_, index) => todayDate.getFullYear() - YEAR_SPAN + index);

  const handleSelectDay = (iso: string) => {
    setSelectedDay(iso);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        dayPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  };

  const toggleFilter = (filter: Exclude<LegendFilterType, null>) => {
    setActiveFilter((prev) => (prev === filter ? null : filter));
  };

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
    setSelectedDay(null);
  };

  const goToToday = () => {
    setCursor({ year: todayDate.getFullYear(), month: todayDate.getMonth() });
    setSelectedDay(today);
  };

  const handleRemoveSpainPremiere = async (dateKey: string, indexToRemove: number) => {
    if (!isAdmin) return;
    try {
      const nextMap: SpainPremieresMap = { ...spainPremieresByDay };
      const list = (nextMap[dateKey] ?? []).filter((_, idx) => idx !== indexToRemove);
      if (list.length > 0) nextMap[dateKey] = list;
      else delete nextMap[dateKey];
      await upsertAppSetting(SPAIN_PREMIERES_SETTING_KEY, JSON.stringify(nextMap));
      settingsState.reload();
    } catch {
      // Ignorar error si no se pudo borrar
    }
  };

  const renderRoleFilterItem = (item: (typeof ROLE_LEGEND)[number]) => {
    const isActive = activeFilter === item.role;
    return (
      <li key={item.role}>
        <button
          type="button"
          onClick={() => toggleFilter(item.role)}
          aria-pressed={isActive}
          className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] transition sm:px-2.5 sm:text-xs ${
            isActive
              ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-900'
              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full sm:h-2.5 sm:w-2.5 ${item.dot}`} />
          <span>{item.label}</span>
        </button>
      </li>
    );
  };

  const earlyRoleItems = ROLE_LEGEND.filter((item) =>
    ['regular', 'series_premiere', 'season_premiere'].includes(item.role),
  );
  const lateRoleItems = ROLE_LEGEND.filter((item) =>
    ['mid_season_finale', 'season_finale'].includes(item.role),
  );

  return (
    <section className="space-y-6 sm:space-y-8">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-pastel-accent">Calendario</p>
        <h1 className="text-2xl font-black capitalize text-slate-900 dark:text-white sm:text-3xl">
          Estrenos de {monthLabel}
        </h1>
        <p className="max-w-xl text-sm text-slate-600 dark:text-slate-300">
          Calendario de episodios de series que siguen en emisión o se estrenarán próximamente.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Mes anterior"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition hover:bg-pastel-rose/60 dark:text-slate-300 dark:hover:bg-slate-800 sm:h-10 sm:w-10"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Mes siguiente"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition hover:bg-pastel-rose/60 dark:text-slate-300 dark:hover:bg-slate-800 sm:h-10 sm:w-10"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
              <button
                type="button"
                onClick={goToToday}
                className="rounded-xl bg-pastel-accent px-3 py-1.5 text-xs font-bold text-white transition hover:bg-pastel-accentHover sm:hidden"
              >
                Hoy
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Mes"
                value={cursor.month}
                onChange={(e) => {
                  setCursor((prev) => ({ ...prev, month: Number(e.target.value) }));
                  setSelectedDay(null);
                }}
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-pastel-cream px-2.5 py-2 text-xs font-semibold capitalize text-slate-800 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:flex-initial sm:px-3 sm:text-sm"
              >
                {MONTHS.map((name, index) => (
                  <option key={name} value={index}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Año"
                value={cursor.year}
                onChange={(e) => {
                  setCursor((prev) => ({ ...prev, year: Number(e.target.value) }));
                  setSelectedDay(null);
                }}
                className="rounded-xl border border-slate-200 bg-pastel-cream px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:px-3 sm:text-sm"
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={goToToday}
                className="hidden rounded-xl bg-pastel-accent px-3.5 py-2 text-sm font-bold text-white transition hover:bg-pastel-accentHover sm:inline-flex"
              >
                Hoy
              </button>
            </div>
          </div>

          <ul className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 sm:gap-x-3 sm:gap-y-2">
            {earlyRoleItems.map(renderRoleFilterItem)}
            <li>
              <button
                type="button"
                onClick={() => toggleFilter('spain_premiere')}
                aria-pressed={activeFilter === 'spain_premiere'}
                className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] transition sm:px-2.5 sm:text-xs ${
                  activeFilter === 'spain_premiere'
                    ? 'bg-violet-700 text-white shadow-sm'
                    : 'hover:bg-violet-50 dark:hover:bg-violet-950/40'
                }`}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full sm:h-2.5 sm:w-2.5 ${SPAIN_PREMIERE_DOT}`} />
                <span>Estreno España</span>
              </button>
            </li>
            {lateRoleItems.map(renderRoleFilterItem)}
            {activeFilter && (
              <li>
                <button
                  type="button"
                  onClick={() => setActiveFilter(null)}
                  className="rounded-full px-2 py-1 text-[11px] font-semibold text-pastel-accent underline-offset-4 hover:underline"
                >
                  Ver todos
                </button>
              </li>
            )}
          </ul>

          <div className="grid grid-cols-7 gap-0.5 pb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 sm:gap-1 sm:text-xs">
            {WEEKDAYS.map((day) => (
              <span key={day} className="truncate">
                {day}
              </span>
            ))}
          </div>

          {calendar.loading && <LoadingState label="Cargando estrenos..." />}
          {calendar.error && <ErrorState message={calendar.error} onRetry={calendar.reload} />}

          {calendar.data && (
            <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
              {cells.map((iso, index) => {
                if (!iso) return <div key={`empty-${index}`} className="min-h-14 rounded-lg sm:min-h-24 sm:rounded-xl" />;
                const dayEpisodes = episodesByDay.get(iso) ?? [];
                const daySpainPremieres = filteredSpainPremieresByDay[iso] ?? [];
                const totalItems = dayEpisodes.length + daySpainPremieres.length;
                const isToday = iso === today;
                const isPast = iso < today;
                const isSelected = iso === selectedDay;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => handleSelectDay(iso)}
                    className={`flex min-h-14 min-w-0 flex-col gap-0.5 rounded-lg border p-1 text-left transition sm:min-h-24 sm:gap-1 sm:rounded-xl sm:p-2 ${
                      isSelected
                        ? 'border-pastel-accent bg-white shadow-sm ring-2 ring-pastel-accent/20 dark:bg-slate-900'
                        : isPast
                          ? 'border-transparent bg-slate-50 hover:border-slate-200 dark:bg-slate-800/40 dark:hover:border-slate-700'
                          : 'border-transparent hover:border-slate-200 hover:bg-pastel-cream dark:hover:border-slate-700 dark:hover:bg-slate-800'
                    } ${isPast ? 'opacity-70' : ''}`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold sm:h-6 sm:w-6 sm:text-xs ${
                        isToday
                          ? 'bg-pastel-accent text-white ring-2 ring-pastel-accent/40 ring-offset-1 dark:ring-offset-slate-900 sm:ring-offset-2'
                          : isPast
                            ? 'text-slate-400 dark:text-slate-500'
                            : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {parseIsoDate(iso).getDate()}
                    </span>
                    {daySpainPremieres.slice(0, MAX_CHIPS_PER_DAY).map((premiere, idx) => (
                      <span
                        key={`es-${premiere.id}-${idx}`}
                        className={`block truncate rounded px-1 py-0.5 text-[9px] font-semibold leading-tight sm:rounded-md sm:px-1.5 sm:text-[11px] ${
                          isPast
                            ? 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                            : SPAIN_PREMIERE_CHIP
                        }`}
                      >
                        {premiere.title}
                      </span>
                    ))}
                    {dayEpisodes.slice(0, Math.max(0, MAX_CHIPS_PER_DAY - daySpainPremieres.length)).map((episode) => (
                      <span
                        key={episode.tvmaze_episode_id}
                        className={`block truncate rounded px-1 py-0.5 text-[9px] font-semibold leading-tight sm:rounded-md sm:px-1.5 sm:text-[11px] ${
                          isPast
                            ? 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                            : episode.special_tag
                              ? SPECIAL_TAG_STYLES[episode.special_tag]
                              : (ROLE_CHIP as Record<string, string>)[episode.role]
                        }`}
                      >
                        {episode.show.title}
                      </span>
                    ))}
                    {totalItems > MAX_CHIPS_PER_DAY && (
                      <span
                        className={`truncate text-[9px] font-semibold sm:text-[10px] ${
                          isPast ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        +{totalItems - MAX_CHIPS_PER_DAY} más
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside ref={dayPanelRef} className="min-w-0 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {selectedDay ? formatDate(selectedDay) : 'Selecciona un día'}
          </h2>
          {isAdmin && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setEditor({ episode: null, mode: 'episode' })}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-pastel-accent/60 px-3 py-2.5 text-sm font-bold text-pastel-accent transition hover:bg-pastel-rose/40"
              >
                <Plus className="h-4 w-4" />
                Añadir Episodio
              </button>
              <button
                type="button"
                onClick={() => setEditor({ episode: null, mode: 'spain_premiere' })}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-pastel-accent/60 px-3 py-2.5 text-sm font-bold text-pastel-accent transition hover:bg-pastel-rose/40"
              >
                <Plus className="h-3.5 w-3.5" />
                Estreno en España
              </button>
            </div>
          )}

          {calendar.data && selectedDay && selectedEpisodes.length === 0 && selectedSpainPremieres.length === 0 && (
            <EmptyState message="No hay episodios programados este día." />
          )}
          <ul className="space-y-3">
            {selectedSpainPremieres.map((premiere, idx) => {
              const subtitle = formatSpainPremiereSubtitle(premiere);
              return (
                <li key={`es-card-${premiere.id}-${idx}`} className="flex items-stretch gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenShow(premiere.id)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                      {premiere.poster_url ? (
                        <img src={posterSrc(premiere.poster_url, 'xs') ?? undefined} loading="lazy" alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Tv className="h-5 w-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{premiere.title}</p>
                      {subtitle && (
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
                      )}
                      <span
                        className={`mt-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${SPAIN_PREMIERE_CHIP}`}
                      >
                        Estreno en España
                      </span>
                    </div>
                  </button>
                  {isAdmin && selectedDay && (
                    <button
                      type="button"
                      aria-label={`Eliminar estreno en España de ${premiere.title}`}
                      onClick={() => handleRemoveSpainPremiere(selectedDay, idx)}
                      className="flex w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-400 shadow-sm transition hover:bg-rose-50 hover:text-rose-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
            {selectedEpisodes.map((episode) => {
              const legend = ROLE_LEGEND.find((item) => item.role === episode.role);
              return (
                <li key={episode.tvmaze_episode_id} className="flex items-stretch gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenShow(episode.show.id)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                      {episode.show.poster_url ? (
                        <img src={posterSrc(episode.show.poster_url, 'xs') ?? undefined} loading="lazy" alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Tv className="h-5 w-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{episode.show.title}</p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        T{episode.season} · E{episode.number}
                        {episode.name_es || episode.name ? ` · ${episode.name_es ?? episode.name}` : ''}
                      </p>
                      {legend && legend.role !== 'regular' && (
                        <span
                          className={`mt-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            (ROLE_CHIP as Record<string, string>)[episode.role]
                          }`}
                        >
                          {legend.label}
                        </span>
                      )}
                      {episode.special_tag && (
                        <span
                          className={`mt-1 ml-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            SPECIAL_TAG_STYLES[episode.special_tag]
                          }`}
                        >
                          {SPECIAL_TAG_LABELS[episode.special_tag]}
                        </span>
                      )}
                    </div>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      aria-label={`Editar episodio de ${episode.show.title}`}
                      onClick={() =>
                        setEditor({
                          episode: { ...episode, role: episode.role === 'spain_premiere' ? 'regular' : episode.role },
                          mode: 'episode',
                        })
                      }
                      className="flex w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:bg-pastel-rose hover:text-pastel-accent dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
      {editor && (
        <AdminCalendarEditor
          episode={editor.episode}
          mode={editor.mode}
          defaultDate={selectedDay ?? today}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            calendar.reload();
            settingsState.reload();
          }}
        />
      )}
    </section>
  );
}