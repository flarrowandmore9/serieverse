import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Loader2, X } from 'lucide-react';
import { fetchPersona, type Persona, type PersonaSerie } from '@/lib/tmdb';
import { fetchShowsByTmdbIds } from '@/lib/catalog';
import { posterSrc } from '@/lib/images';

type ActorModalProps = {
  actor: string;
  photo: string | null;
  showTmdbId: number | null;
  currentShowId: number;
  onOpenShow: (showId: number) => void;
  onClose: () => void;
};

type Fila = PersonaSerie & { showId: number | null; localPoster: string | null; localTitle: string | null };

// Series de un actor: las que están en SerieVerse se pueden abrir; el resto se listan aparte.
export default function ActorModal({ actor, photo, showTmdbId, currentShowId, onOpenShow, onClose }: ActorModalProps) {
  const [persona, setPersona] = useState<Persona | null>(null);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const p = await fetchPersona(actor, showTmdbId);
        if (!p) throw new Error('sin datos');
        const enCatalogo = await fetchShowsByTmdbIds(p.series.map((s) => s.tmdbId));
        if (cancelled) return;
        setPersona(p);
        setFilas(
          p.series.map((s) => {
            const local = enCatalogo.get(s.tmdbId);
            return { ...s, showId: local?.id ?? null, localPoster: local?.poster_url ?? null, localTitle: local?.title ?? null };
          }),
        );
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [actor, showTmdbId]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => document.removeEventListener('keydown', handleKey, true);
  }, [onClose]);

  const enApp = (filas ?? []).filter((f) => f.showId);
  const otras = (filas ?? []).filter((f) => !f.showId);
  const foto = persona?.photo ?? photo;

  const fila = (f: Fila) => {
    const poster = posterSrc(f.localPoster ?? f.poster, 'sm');
    const actual = f.showId === currentShowId;
    const contenido = (
      <>
        {poster ? (
          <img src={poster} alt="" loading="lazy" className="h-16 w-11 shrink-0 rounded-lg object-cover" />
        ) : (
          <div className="h-16 w-11 shrink-0 rounded-lg bg-slate-200 dark:bg-slate-700" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{f.localTitle ?? f.title}</p>
          {f.character && <p className="truncate text-xs text-slate-600 dark:text-slate-300">{f.character}</p>}
          <p className="text-[11px] text-slate-500">
            {[f.year, f.episodes ? `${f.episodes} ep.` : '', actual ? 'Esta serie' : ''].filter(Boolean).join(' · ')}
          </p>
        </div>
        {f.showId && !actual && <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
      </>
    );
    return (
      <li key={f.tmdbId}>
        {f.showId && !actual ? (
          <button
            type="button"
            onClick={() => onOpenShow(f.showId!)}
            className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-pastel-cream dark:hover:bg-slate-800"
          >
            {contenido}
          </button>
        ) : (
          <div className="flex items-center gap-3 rounded-xl p-2">{contenido}</div>
        )}
      </li>
    );
  };

  return createPortal(
    <div
      className="sv-velo fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={actor} className="sv-hoja flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-3xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          {foto ? <img src={foto} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" /> : <div className="h-12 w-12 shrink-0 rounded-full bg-slate-200 dark:bg-slate-700" />}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">{persona?.name ?? actor}</h2>
            {filas && <p className="text-xs text-slate-500">{filas.length === 1 ? '1 serie' : `${filas.length} series`}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-pastel-rose hover:text-pastel-accentHover dark:text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-3 py-3">
          {!filas && !error && (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Buscando sus series...
            </p>
          )}
          {error && <p className="py-10 text-center text-sm text-slate-500">No se encontraron más series de {actor}.</p>}
          {enApp.length > 0 && (
            <>
              <h3 className="px-2 pb-1 pt-1 text-xs font-semibold text-slate-500">En SerieVerse</h3>
              <ul>{enApp.map(fila)}</ul>
            </>
          )}
          {otras.length > 0 && (
            <>
              <h3 className="px-2 pb-1 pt-4 text-xs font-semibold text-slate-500">Otras series</h3>
              <ul>{otras.map(fila)}</ul>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
