import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Loader2, X } from 'lucide-react';
import { fetchTrailer, findTmdbId, type Trailer } from '@/lib/tmdb';
import type { Show } from '@/lib/types';

type TrailerModalProps = {
  show: Pick<Show, 'title' | 'premiered' | 'imdb_id' | 'tmdb_id' | 'trailer_key' | 'trailer_lang'>;
  onClose: () => void;
};

// Tráiler oficial: primero el guardado por la sincronización; si no hay, se busca en TMDB;
// si TMDB no tiene ninguno, se ofrece la búsqueda en YouTube.
export default function TrailerModal({ show, onClose }: TrailerModalProps) {
  const [trailer, setTrailer] = useState<Trailer | null>(
    show.trailer_key ? { key: show.trailer_key, name: 'Tráiler oficial', lang: show.trailer_lang ?? '' } : null,
  );
  const [searching, setSearching] = useState(!show.trailer_key);

  useEffect(() => {
    if (show.trailer_key) return;
    let cancelled = false;
    (async () => {
      const id = await findTmdbId(show);
      const found = id ? await fetchTrailer(id) : null;
      if (!cancelled) {
        setTrailer(found);
        setSearching(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [show]);

  // En la app Android el tráiler se abre en la ventana flotante nativa y este aviso se cierra.
  const nativo = !searching && !!trailer && !!window.SerieVerseNativo?.verTrailer;
  const enviado = useRef(false);
  useEffect(() => {
    if (!nativo || !trailer || enviado.current) return;
    enviado.current = true;
    if (window.SerieVerseNativo?.verTrailer?.(trailer.key)) onClose();
  }, [nativo, trailer, onClose]);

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

  const youtubeSearch = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${show.title} tráiler oficial`)}`;
  const youtubeWatch = trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : youtubeSearch;
  const openExternal = (url: string) => {
    if (window.SerieVerseNativo?.abrirExterno) window.SerieVerseNativo.abrirExterno(url);
    else window.open(url, '_blank', 'noopener');
  };

  if (nativo) return null;

  return createPortal(
    <div
      className="sv-velo fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={`Tráiler de ${show.title}`} className="sv-hoja w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <p className="min-w-0 truncate text-sm font-bold text-slate-900 dark:text-white">
            {show.title} · {trailer ? (trailer.lang === 'es' ? 'Tráiler oficial en español' : 'Tráiler oficial') : 'Tráiler'}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar tráiler"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-pastel-rose hover:text-pastel-accentHover dark:text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="aspect-video w-full bg-black">
          {searching && (
            <div className="flex h-full items-center justify-center gap-2 text-sm font-semibold text-white/80">
              <Loader2 className="h-5 w-5 animate-spin" />
              Buscando el tráiler oficial...
            </div>
          )}
          {!searching && trailer && (
            <iframe
              title={`Tráiler de ${show.title}`}
              src={`https://www.youtube-nocookie.com/embed/${trailer.key}?autoplay=1&rel=0&hl=es`}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
            />
          )}
          {!searching && !trailer && (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
              <p className="text-sm font-semibold">No hay tráiler oficial guardado para esta serie.</p>
              <button
                type="button"
                onClick={() => openExternal(youtubeSearch)}
                className="inline-flex items-center gap-2 rounded-xl bg-pastel-accent px-4 py-2.5 text-sm font-bold text-white transition hover:bg-pastel-accentHover"
              >
                <ExternalLink className="h-4 w-4" />
                Buscar en YouTube
              </button>
            </div>
          )}
        </div>

        {!searching && trailer && (
          <div className="flex justify-end px-5 py-3">
            <button
              type="button"
              onClick={() => openExternal(youtubeWatch)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 transition hover:text-pastel-accent"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir en YouTube
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
