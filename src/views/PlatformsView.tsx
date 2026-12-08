import { useEffect, useState } from 'react';
import { Tv } from 'lucide-react';
import ShowCard from '@/components/ShowCard';
import LoadMoreSentinel from '@/components/LoadMoreSentinel';
import { ErrorState, LoadingState } from '@/components/PageStates';
import { useAsyncData } from '@/hooks/useAsyncData';
import { usePagedList } from '@/hooks/usePagedList';
import { countShowsByNames, fetchShowsByNames } from '@/lib/catalog';
import { CHOICES, type Category, type Region } from '@/lib/canales';

type PlatformsViewProps = { onOpenShow: (showId: number) => void; onRequireLogin: () => void };

const REGIONS: { value: Region; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'us', label: 'Estados Unidos' },
  { value: 'es', label: 'España' },
];

export default function PlatformsView({ onOpenShow, onRequireLogin }: PlatformsViewProps) {
  const [region, setRegion] = useState<Region>('all');
  const [category, setCategory] = useState<Category>('networks');
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const choices = CHOICES[region][category];
  const activeChoice = choices.find((c) => c.label === selectedLabel) ?? choices[0] ?? null;
  const names = activeChoice?.names ?? [];
  const key = names.join('|');

  const list = usePagedList((offset, limit) => fetchShowsByNames(names, offset, limit), [key], 30);
  const count = useAsyncData(() => countShowsByNames(names), [key]);

  useEffect(() => {
    if (!choices.some((c) => c.label === selectedLabel)) setSelectedLabel(choices[0]?.label ?? null);
  }, [choices, selectedLabel]);

  return (
    <section className="space-y-8">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-pastel-accent">Plataformas y cadenas</p>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white sm:text-3xl">Encuentra series por dónde las ves</h1>
        <p className="max-w-xl text-sm text-slate-600 dark:text-slate-300">Elige un país, una categoría y después una cadena o plataforma.</p>
      </header>

      <div className="flex flex-wrap gap-3">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm font-semibold dark:bg-slate-800">
          {REGIONS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setRegion(item.value)}
              className={`rounded-lg px-5 py-2 transition ${
                region === item.value
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-xl bg-pastel-rose/60 p-1 text-sm font-semibold dark:bg-slate-800">
          {(['networks', 'platforms'] as Category[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={`rounded-lg px-5 py-2 transition ${
                category === item
                  ? 'bg-pastel-accent text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {item === 'networks' ? 'Cadenas' : 'Plataformas'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-8">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={category === 'networks' ? 'Cadenas' : 'Plataformas'}>
          {choices.map((choice) => (
            <button
              key={choice.label}
              type="button"
              role="tab"
              aria-selected={activeChoice?.label === choice.label}
              onClick={() => setSelectedLabel(choice.label)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                activeChoice?.label === choice.label
                  ? 'bg-pastel-accent text-white shadow-sm'
                  : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-pastel-rose/40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'
              }`}
            >
              {choice.label}
            </button>
          ))}
        </div>

        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          {typeof count.data === 'number'
            ? `${count.data.toLocaleString('es-ES')} ${count.data === 1 ? 'serie' : 'series'} en ${activeChoice?.label}`
            : `Series en ${activeChoice?.label ?? ''}`}
        </p>

        {list.error && <ErrorState message={list.error} onRetry={list.reload} />}
        {list.loading && list.items.length === 0 && <LoadingState label="Cargando series..." />}
        {!list.loading && !list.error && list.items.length === 0 && (
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            <Tv className="h-5 w-5 shrink-0" />
            <p className="text-sm">Aún no hay series aquí. El catálogo se va completando solo cada día.</p>
          </div>
        )}
        {list.items.length > 0 && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {list.items.map((show) => (
              <ShowCard key={show.id} show={show} onOpen={onOpenShow} onRequireLogin={onRequireLogin} />
            ))}
          </div>
        )}
        <LoadMoreSentinel onVisible={list.more} loading={list.loading} hasMore={list.hasMore && list.items.length > 0} />
      </div>
    </section>
  );
}
