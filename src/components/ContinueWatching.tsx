import { useEffect, useState } from 'react';
import { Check, Loader2, Tv } from 'lucide-react';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate, toIsoDate } from '@/lib/format';
import { posterSrc } from '@/lib/images';
import { fetchProgress, fetchStats, onWatchedChange, setWatched } from '@/lib/watched';
import type { ShowProgress } from '@/lib/types';

type ContinueWatchingProps = {
  onOpenShow: (showId: number) => void;
};

function nextLabel(p: ShowProgress, today: string): string {
  if (!p.next_episode_id) {
    return p.upcoming_airdate ? `Al día · siguiente el ${formatDate(p.upcoming_airdate)}` : 'Al día';
  }
  const code = `T${p.next_season}·E${p.next_number}`;
  if (p.next_airdate && p.next_airdate > today) return `${code} · se emite el ${formatDate(p.next_airdate)}`;
  return p.next_name ? `${code} · ${p.next_name}` : code;
}

// «Seguir viendo» y estadísticas, calculados en la base de datos a partir de los episodios vistos.
export default function ContinueWatching({ onOpenShow }: ContinueWatchingProps) {
  const progress = useAsyncData(fetchProgress, []);
  const stats = useAsyncData(fetchStats, []);
  const [busy, setBusy] = useState<number | null>(null);
  const today = toIsoDate(new Date());

  useEffect(
    () =>
      onWatchedChange(() => {
        progress.reload();
        stats.reload();
      }),
    [progress.reload, stats.reload],
  );

  const started = (progress.data ?? [])
    .filter((p) => p.watched > 0 && (p.next_episode_id !== null || p.upcoming_airdate !== null))
    .sort((a, b) => (b.last_watched_at ?? '').localeCompare(a.last_watched_at ?? ''));

  const markNext = async (p: ShowProgress) => {
    if (!p.next_episode_id) return;
    setBusy(p.show_id);
    try {
      await setWatched([p.next_episode_id], true);
    } finally {
      setBusy(null);
    }
  };

  const s = stats.data;
  const hours = s ? Math.round(s.minutes / 60) : 0;

  return (
    <div className="space-y-6">
      {s && s.episodes > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { value: s.episodes.toLocaleString('es-ES'), label: s.episodes === 1 ? 'Episodio visto' : 'Episodios vistos' },
            { value: `${hours.toLocaleString('es-ES')} h`, label: 'Tiempo visto' },
            { value: s.shows_finished.toLocaleString('es-ES'), label: s.shows_finished === 1 ? 'Serie terminada' : 'Series terminadas' },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xl font-black tracking-tight text-slate-900 dark:text-white sm:text-2xl">{item.value}</p>
              <p className="text-[11px] font-semibold text-slate-500 sm:text-xs">{item.label}</p>
            </div>
          ))}
        </div>
      )}

      {started.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Seguir viendo</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {started.map((p) => {
              const pct = p.aired > 0 ? Math.min(100, (p.watched / p.aired) * 100) : 0;
              const canMark = Boolean(p.next_episode_id && p.next_airdate && p.next_airdate <= today);
              return (
                <li key={p.show_id} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => onOpenShow(p.show_id)}
                    className="h-[84px] w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"
                    aria-label={`Abrir ${p.title}`}
                  >
                    {p.poster_url ? (
                      <img src={posterSrc(p.poster_url, 'sm') ?? undefined} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full items-center justify-center text-slate-400">
                        <Tv className="h-5 w-5" />
                      </span>
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => onOpenShow(p.show_id)} className="block max-w-full truncate text-left text-sm font-bold text-slate-900 hover:text-pastel-accent dark:text-white">
                      {p.title}
                    </button>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{nextLabel(p, today)}</p>
                    <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <span className="block h-full rounded-full bg-pastel-accent" style={{ width: `${pct}%` }} />
                      </span>
                      {p.watched}/{p.aired}
                    </div>
                    {canMark && (
                      <button
                        type="button"
                        disabled={busy === p.show_id}
                        onClick={() => markNext(p)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200 transition hover:text-pastel-accent hover:ring-pastel-accent disabled:opacity-60 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
                      >
                        {busy === p.show_id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        Marcar T{p.next_season}·E{p.next_number} como visto
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
