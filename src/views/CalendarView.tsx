import { useEffect, useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Modal from '@/components/Modal';
import AdminCalendarEditor from '@/components/AdminCalendarEditor';
import { ErrorState, LoadingState } from '@/components/PageStates';
import { useAuth } from '@/context/AuthContext';
import { useAsyncData } from '@/hooks/useAsyncData';
import {
  SPECIAL_TAG_LABELS,
  SPECIAL_TAG_STYLES,
  fetchCalendarEpisodes,
  type CalendarEpisodeWithSpain,
  type ExtendedEpisodeRole,
} from '@/lib/catalog';
import { monthBounds, toIsoDate } from '@/lib/format';

type CalendarViewProps = { onOpenShow: (showId: number) => void };

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const WEEKDAYS = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const MAX_PILLS = 2;

const ROLE_STYLES: Record<ExtendedEpisodeRole, string> = {
  regular: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  series_premiere: 'bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-100',
  season_premiere: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100',
  mid_season_finale: 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100',
  season_finale: 'bg-rose-100 text-rose-900 dark:bg-rose-900/60 dark:text-rose-100',
  spain_premiere: 'bg-violet-100 text-violet-900 ring-1 ring-violet-300 dark:bg-violet-900/60 dark:text-violet-100 dark:ring-violet-700',
};

const LEGEND: { label: string; dot: string }[] = [
  { label: 'Emisión Normal', dot: 'bg-slate-400' },
  { label: 'Estreno Serie', dot: 'bg-sky-500' },
  { label: 'Estreno Temporada', dot: 'bg-emerald-500' },
  { label: 'Final Mitad Temporada', dot: 'bg-amber-400' },
  { label: 'Final Temporada', dot: 'bg-rose-400' },
  { label: 'Estreno en España', dot: 'bg-violet-500' },
];

export default function CalendarView({ onOpenShow }: CalendarViewProps) {
  const { isAdmin } = useAuth();
  const today = new Date();
  const todayIso = toIsoDate(today);
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [selectedDay, setSelectedDay] = useState<string | null>(todayIso);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const bounds = useMemo(() => monthBounds(year, month), [year, month]);
  const episodesState = useAsyncData(() => fetchCalendarEpisodes(bounds.start, bounds.end), [bounds.start, bounds.end]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEpisodeWithSpain[]>();
    for (const ep of episodesState.data ?? []) {
      const list = map.get(ep.airdate) ?? [];
      list.push(ep);
      map.set(ep.airdate, list);
    }
    return map;
  }, [episodesState.data]);

  const cells = useMemo(() => {
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const list: { iso: string; day: number }[] = [];
    for (let i = 0; i < firstWeekday; i += 1) list.push({ iso: '', day: 0 });
    for (let day = 1; day <= daysInMonth; day += 1) {
      list.push({ iso: toIsoDate(new Date(year, month, day)), day });
    }
    while (list.length % 7 !== 0) list.push({ iso: '', day: 0 });
    return list;
  }, [year, month]);

  useEffect(() => {
    setSelectedDay((current) => {
      if (current && current.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`)) return current;
      const prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
      if (todayIso.startsWith(prefix)) return todayIso;
      const firstWithEp = cells.find((c) => c.iso && (byDay.get(c.iso)?.length ?? 0) > 0)?.iso;
      return firstWithEp ?? `${prefix}-01`;
    });
  }, [year, month, todayIso, cells, byDay]);

  const selectedEpisodes = selectedDay ? (byDay.get(selectedDay) ?? []) : [];
  const years = useMemo(() => Array.from({ length: 7 }, (_, i) => today.getFullYear() - 3 + i), [today]);

  const stepMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  };

  return (
    <section className="space-y-6">
      <header className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-pastel-accent">Calendario</p>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white sm:text-3xl">Estrenos de {MONTHS[month]} de {year}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">Calendario de episodios y estrenos en España de series que siguen en emisión o se estrenarán próximamente.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => stepMonth(-1)} aria-label="Mes anterior" className="rounded-lg p-2 text-slate-600 transition hover:bg-pastel-rose/50 dark:text-slate-300 dark:hover:bg-slate-800"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" onClick={() => stepMonth(1)} aria-label="Mes siguiente" className="rounded-lg p-2 text-slate-600 transition hover:bg-pastel-rose/50 dark:text-slate-300 dark:hover:bg-slate-800"><ChevronRight className="h-4 w-4" /></button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Mes" value={month} onChange={(e) => setMonth(Number(e.target.value))} className="rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                {MONTHS.map((label, idx) => <option key={label} value={idx}>{label}</option>)}
              </select>
              <select aria-label="Año" value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <button type="button" onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()); setSelectedDay(todayIso); }} className="rounded-xl bg-pastel-lavender px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-pastel-rose dark:bg-slate-800 dark:text-slate-100">Hoy</button>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-slate-100 pb-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
            {LEGEND.map((item) => (
              <span key={item.label} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-full ${item.dot}`} />
                {item.label}
              </span>
            ))}
          </div>

          {episodesState.loading && <LoadingState label="Cargando calendario..." />}
          {episodesState.error && <ErrorState message={episodesState.error} onRetry={episodesState.reload} />}

          <div className="grid grid-cols-7 gap-1.5 text-center">
            {WEEKDAYS.map((d) => <div key={d} className="py-1 text-[11px] font-bold tracking-wider text-slate-400">{d}</div>)}
            {cells.map((cell, idx) => {
              if (!cell.day) return <div key={`empty-${idx}`} className="min-h-[5.5rem] rounded-xl bg-slate-50/50 dark:bg-slate-800/20" />;
              const dayEpisodes = byDay.get(cell.iso) ?? [];
              const isSelected = selectedDay === cell.iso;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDay(cell.iso)}
                  className={`flex min-h-[5.5rem] flex-col items-start rounded-xl border p-1.5 text-left transition ${isSelected ? 'border-pastel-accent bg-pastel-rose/30 ring-2 ring-pastel-accent/40 dark:bg-slate-800' : 'border-slate-100 bg-white hover:border-pastel-rose dark:border-slate-800 dark:bg-slate-900'}`}
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${isToday ? 'bg-pastel-accent text-white' : 'text-slate-700 dark:text-slate-300'}`}>{cell.day}</span>
                  <div className="mt-1 flex w-full flex-col gap-1">
                    {dayEpisodes.slice(0, MAX_PILLS).map((ep) => (
                      <span
                        key={ep.tvmaze_episode_id}
                        className={`block w-full truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_STYLES[ep.role]}`}
                      >
                        {ep.show.title}
                      </span>
                    ))}
                    {dayEpisodes.length > MAX_PILLS && (
                      <span className="px-1 text-[10px] font-semibold text-slate-400">+{dayEpisodes.length - MAX_PILLS} más</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <aside className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <CalendarIcon className="h-4 w-4 text-pastel-accent" />
              {selectedDay ? new Date(`${selectedDay}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) : 'Selecciona un día'}
            </h2>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="flex items-center gap-1 rounded-xl bg-pastel-accent px-3 py-1.5 text-xs font-bold text-white transition hover:bg-pastel-accentHover"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir episodio
              </button>
            )}
          </div>

          {selectedEpisodes.length === 0 ? (
            <p className="rounded-2xl bg-pastel-cream p-4 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">No hay episodios ni estrenos programados para este día.</p>
          ) : (
            <ul className="space-y-2.5">
              {selectedEpisodes.map((ep) => (
                <li key={ep.tvmaze_episode_id}>
                  <button
                    type="button"
                    onClick={() => onOpenShow(ep.show.id)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-slate-100 bg-pastel-cream/70 p-2.5 text-left transition hover:border-pastel-accent dark:border-slate-800 dark:bg-slate-800/70"
                  >
                    {ep.show.poster_url && <img src={ep.show.poster_url} alt="" loading="lazy" className="h-14 w-10 shrink-0 rounded-lg object-cover" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{ep.show.title}</p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        T{ep.season}·E{ep.number} — {ep.name || 'Episodio'}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {ep.isSpainPremiere && (
                          <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900 dark:bg-violet-900/60 dark:text-violet-100">
                            Estreno en España
                          </span>
                        )}
                        {ep.special_tag && (
                          <span className={SPECIAL_TAG_STYLES[ep.special_tag]}>
                            {SPECIAL_TAG_LABELS[ep.special_tag]}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {isAdmin && addModalOpen && (
        <Modal title="Añadir episodio al calendario" onClose={() => setAddModalOpen(false)} maxWidth="max-w-lg">
          <AdminCalendarEditor
            defaultDate={selectedDay ?? todayIso}
            onSaved={() => { setAddModalOpen(false); episodesState.reload(); }}
            onCancel={() => setAddModalOpen(false)}
          />
        </Modal>
      )}
    </section>
  );
}