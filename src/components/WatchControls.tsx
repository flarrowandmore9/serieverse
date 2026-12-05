import { Check, CheckCheck } from 'lucide-react';
import type { WatchedStats } from '@/lib/watched';

type EpisodeWatchToggleProps = {
  checked: boolean;
  /** Falso si el episodio todavía no se ha emitido. */
  aired: boolean;
  episodeLabel: string;
  onToggle: () => void;
};

export function EpisodeWatchToggle({ checked, aired, episodeLabel, onToggle }: EpisodeWatchToggleProps) {
  const label = !aired
    ? `${episodeLabel}: aún no se ha emitido`
    : checked
      ? `Desmarcar ${episodeLabel} como visto`
      : `Marcar ${episodeLabel} como visto`;

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={!aired}
      aria-pressed={checked}
      aria-label={label}
      title={label}
      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-pastel-accent disabled:cursor-not-allowed disabled:opacity-40 ${
        checked
          ? 'border-emerald-500 bg-emerald-500 text-white'
          : 'border-slate-300 bg-white text-transparent hover:border-emerald-500 hover:text-emerald-500 dark:border-slate-600 dark:bg-slate-900'
      }`}
    >
      <Check className="h-3.5 w-3.5" strokeWidth={3} />
    </button>
  );
}

type BulkWatchButtonProps = {
  stats: WatchedStats;
  /** Ej.: "temporada" o "serie". */
  scope: string;
  onToggle: () => void;
  busy?: boolean;
  size?: 'sm' | 'md';
};

export function BulkWatchButton({ stats, scope, onToggle, busy = false, size = 'sm' }: BulkWatchButtonProps) {
  const noneAired = stats.aired === 0;
  const label = stats.complete ? `Desmarcar ${scope} como vista` : `Marcar ${scope} como vista`;
  const sizing = size === 'md' ? 'px-4 py-2.5 text-sm' : 'px-2.5 py-1 text-[11px]';

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={busy || noneAired}
      aria-pressed={stats.complete}
      aria-label={label}
      title={noneAired ? 'Todavía no hay episodios emitidos' : label}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-pastel-accent disabled:cursor-not-allowed disabled:opacity-50 ${sizing} ${
        stats.complete
          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-100'
          : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
      }`}
    >
      <CheckCheck className={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      <span>{stats.complete ? (scope === 'serie' ? 'Serie vista' : 'Vista') : scope === 'serie' ? 'Marcar serie vista' : 'Marcar vista'}</span>
      {!noneAired && (
        <span className="font-semibold opacity-70" aria-hidden="true">
          {stats.watched}/{stats.aired}
        </span>
      )}
    </button>
  );
}
