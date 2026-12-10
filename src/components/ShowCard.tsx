import { useState, useEffect, type CSSProperties } from 'react';
import { Star } from 'lucide-react';
import ListToggle from '@/components/ListToggle';
import { extractShowExtras, genresEs } from '@/lib/format';
import Cartel from '@/components/Cartel';
import type { ShowListItem } from '@/lib/types';

type ShowCardProps = {
  show: ShowListItem;
  onOpen: (showId: number) => void;
  onRequireLogin: () => void;
  /** Posición en la rejilla: las fichas entran en cascada. */
  orden?: number;
};

// Sin desenfoque: con decenas de fichas a la vez, el desenfoque es lo que más frena el móvil.
const CAPSULE = 'rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm';

const showTypeLabels: Record<string, string> = {
  SpinOff: 'Spin-off',
  Reboot: 'Reboot',
  Secuela: 'Secuela',
  Precuela: 'Precuela',
  Anthology: 'Antología',
  Miniseries: 'Miniserie',
};

export default function ShowCard({ show, onOpen, onRequireLogin, orden = 0 }: ShowCardProps) {
  const platform =
    show.network_name?.trim() ||
    show.us_platforms?.[0] ||
    show.es_platforms?.[0] ||
    'Sin emisión';

  const [customData, setCustomData] = useState<{ show_type?: string; franchise?: string }>({});

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`show_custom_${show.id}`);
      if (saved) {
        setCustomData(JSON.parse(saved));
      }
    } catch {
      // Ignorar errores de formato JSON
    }
  }, [show.id]);

  const extracted = extractShowExtras(show.synopsis_es);
  const rawShowType = extracted.showType ?? show.show_type ?? customData.show_type;
  const showType = rawShowType ? (showTypeLabels[rawShowType] ?? rawShowType) : null;
  const franchise = extracted.franchise ?? show.franchise ?? customData.franchise;

  const genresText = genresEs(show.genres) ?? 'Sin género';
  const subtitleText = [genresText, showType, franchise].filter(Boolean).join(' · ');

  return (
    <article
      data-pulsa
      style={{ '--i': orden % 30 } as CSSProperties}
      className="sv-entra group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900">
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => onOpen(show.id)}
          aria-label={`Ver ficha de ${show.title}`}
          className="sv-abre absolute inset-0 z-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pastel-accent"
        />
        <div className="pointer-events-none absolute inset-0">
          <Cartel
            url={show.poster_url}
            tam="md"
            prioridad={orden < 4}
            icono="h-10 w-10"
            className="h-full w-full object-cover transition-[opacity,transform] duration-500 group-hover:scale-105"
          />
        </div>
        <span className={`pointer-events-none absolute left-2 top-2 z-10 max-w-[65%] truncate ${CAPSULE}`}>{platform}</span>
        <div className="absolute right-2 top-2 z-10">
          <ListToggle showId={show.id} onRequireLogin={onRequireLogin} variant="icon" />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <button
          type="button"
          onClick={() => onOpen(show.id)}
          className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-pastel-accent"
        >
          <h3 className="line-clamp-1 text-[11px] font-bold text-slate-900 dark:text-white">{show.title}</h3>
          <p className="mt-0.5 line-clamp-1 text-[9px] font-medium text-slate-500 dark:text-slate-400">
            {subtitleText}
          </p>
        </button>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          {show.rating !== null ? (
            <span className="flex items-center gap-1 text-[10px] font-bold text-amber-600">
              <Star className="h-3 w-3 fill-current" />
              {show.rating}
            </span>
          ) : <span />}
        </div>
      </div>
    </article>
  );
}