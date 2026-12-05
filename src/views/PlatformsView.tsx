import { useEffect, useMemo, useState } from 'react';
import { Tv } from 'lucide-react';
import ShowCard from '@/components/ShowCard';
import { EmptyState, ErrorState, LoadingState } from '@/components/PageStates';
import { useAsyncData } from '@/hooks/useAsyncData';
import { fetchCatalog, isTvSeriesOnly } from '@/lib/catalog';
import { normalizePlatformOrNetwork } from '@/lib/platforms';
import type { ShowListItem } from '@/lib/types';

type PlatformsViewProps = { onOpenShow: (showId: number) => void; onRequireLogin: () => void };
type Region = 'us' | 'es';
type Category = 'networks' | 'platforms';
type Choice = {
  label: string;
  names: string[];
  hideIfEmpty?: boolean;
};

const REGIONS: { value: Region; label: string }[] = [
  { value: 'us', label: 'Estados Unidos' },
  { value: 'es', label: 'España' },
];

const CHOICES: Record<Region, Record<Category, Choice[]>> = {
  es: {
    networks: [
      { label: 'RTVE', names: ['RTVE', 'TVE', 'La 1', 'La 2'] },
      { label: 'Antena 3', names: ['Antena 3', 'A3Series'] },
      { label: 'Cuatro', names: ['Cuatro'], hideIfEmpty: true },
      { label: 'Telecinco', names: ['Telecinco', 'Telencinco'] },
      { label: 'La Sexta', names: ['La Sexta'], hideIfEmpty: true },
      { label: 'AXN', names: ['AXN'] },
      { label: 'FOX (España)', names: ['FOX (España)', 'FOX España'] },
    ],
    platforms: [
      { label: 'RTVE Play', names: ['RTVE', 'RTVE Play'] },
      {
        label: 'Atresmedia',
        names: ['Atresplayer', 'Atresplayer Premium', 'Atresplayer Originals', 'Atresmedia Televisión', 'Atresmedia'],
      },
      { label: 'Mediaset', names: ['Mediaset'] },
      { label: 'Movistar Plus+', names: ['Movistar', 'Movistar Plus', 'Movistar Plus+'] },
      { label: 'SkyShowtime', names: ['SkyShowtime'] },
      { label: 'Filmin', names: ['Filmin'] },
    ],
  },
  us: {
    networks: [
      { label: 'The CW', names: ['The CW', 'CW'] },
      { label: 'ABC', names: ['ABC'] },
      { label: 'NBC', names: ['NBC'] },
      { label: 'CBS', names: ['CBS'] },
      { label: 'FOX', names: ['FOX'] },
      { label: 'AMC', names: ['AMC', 'AMC+'] },
      { label: 'FX', names: ['FX'] },
      { label: 'Starz', names: ['Starz'] },
      { label: 'Freeform', names: ['Freeform'] },
      { label: 'Showtime', names: ['Showtime'] },
    ],
    platforms: [
      { label: 'Netflix', names: ['Netflix'] },
      { label: 'Prime Video', names: ['Prime Video', 'Amazon Prime Video', 'Amazon'] },
      { label: 'HBO', names: ['HBO', 'HBO Max', 'Max', 'Warner Bros.'] },
      { label: 'Disney+', names: ['Disney+', 'Disney', 'Marvel', 'Star Wars'] },
      { label: 'Hulu', names: ['Hulu'] },
      { label: 'Apple TV', names: ['Apple TV', 'Apple TV+'] },
      { label: 'Paramount', names: ['Paramount', 'Paramount+', 'Paramount Plus', 'Paramount Network'] },
      { label: 'Peacock', names: ['Peacock', 'Universal'] },
      { label: 'AMC+', names: ['AMC+', 'AMC Plus'] },
    ],
  },
};

function matchesChoice(show: ShowListItem, choice: Choice): boolean {
  if (!isTvSeriesOnly(show)) return false;

  const rawTargets = choice.names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  const normTargets = new Set<string>();
  for (const name of choice.names) {
    const norm = normalizePlatformOrNetwork(name);
    if (norm) normTargets.add(norm.toLowerCase());
    normTargets.add(name.trim().toLowerCase());
  }

  const checkValue = (val: string | null | undefined): boolean => {
    if (!val) return false;
    const low = val.trim().toLowerCase();
    if (!low) return false;
    const norm = (normalizePlatformOrNetwork(val) ?? val).trim().toLowerCase();
    if (normTargets.has(norm) || normTargets.has(low)) return true;
    return rawTargets.some((t) => low === t || low.includes(t) || norm === t || norm.includes(t));
  };

  const netMatch = checkValue(show.network_name);
  const esList = Array.isArray(show.es_platforms) ? show.es_platforms : [];
  const usList = Array.isArray(show.us_platforms) ? show.us_platforms : [];

  return netMatch || esList.some(checkValue) || usList.some(checkValue);
}

export default function PlatformsView({ onOpenShow, onRequireLogin }: PlatformsViewProps) {
  const [region, setRegion] = useState<Region>('us');
  const [category, setCategory] = useState<Category>('networks');
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const allShowsState = useAsyncData(() => fetchCatalog({ search: '', genre: '', sort: 'all' }, 2000), []);
  const allShows = useMemo(
    () => (allShowsState.data ?? []).filter((show) => isTvSeriesOnly(show)),
    [allShowsState.data],
  );

  const choices = useMemo(() => {
    const base = CHOICES[region][category];
    if (!allShowsState.data) return base;
    return base.filter((choice) => {
      if (!choice.hideIfEmpty) return true;
      return allShows.some((show) => matchesChoice(show, choice));
    });
  }, [region, category, allShows, allShowsState.data]);

  const activeChoice = useMemo(() => {
    if (choices.length === 0) return null;
    return choices.find((c) => c.label === selectedLabel) ?? choices[0];
  }, [choices, selectedLabel]);

  useEffect(() => {
    if (choices.length > 0 && !choices.some((c) => c.label === selectedLabel)) {
      setSelectedLabel(choices[0].label);
    }
  }, [choices, selectedLabel]);

  const filteredShows = useMemo(() => {
    if (!activeChoice) return [];
    return allShows.filter((show) => matchesChoice(show, activeChoice));
  }, [allShows, activeChoice]);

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

      {allShowsState.loading && <LoadingState label="Cargando series..." />}
      {allShowsState.error && <ErrorState message={allShowsState.error} onRetry={allShowsState.reload} />}
      {allShowsState.data && choices.length === 0 && (
        <EmptyState message={`Todavía no hay ${category === 'networks' ? 'cadenas' : 'plataformas'} para esta región.`} />
      )}

      {allShowsState.data && choices.length > 0 && (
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

          <>
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {filteredShows.length} {filteredShows.length === 1 ? 'serie' : 'series'} en {activeChoice?.label}
            </p>
            {filteredShows.length === 0 ? (
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                <Tv className="h-5 w-5 shrink-0" />
                <p className="text-sm">Aún no hay series asignadas aquí.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {filteredShows.map((show) => (
                  <ShowCard key={show.id} show={show} onOpen={onOpenShow} onRequireLogin={onRequireLogin} />
                ))}
              </div>
            )}
          </>
        </div>
      )}
    </section>
  );
}