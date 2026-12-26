import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Loader2, X } from 'lucide-react';
import { buscarTrailer, type ResultadoTrailer, type SerieTrailer } from '@/lib/trailer';

type TrailerModalProps = {
  show: SerieTrailer;
  onClose: () => void;
  /** Se ha encontrado y guardado un tráiler que la ficha no tenía. */
  onEncontrado?: (key: string, lang: string) => void;
  /** Vídeo que la ventana nativa del móvil no ha podido enseñar: se busca otro o se explica. */
  fallida?: string | null;
  /** Los que ya han fallado en esta ficha. */
  yaFallidas?: Set<string>;
};

// Errores del reproductor de YouTube: 2 y 5 (no se puede leer), 100 (borrado), 101, 150 y 153 (no se deja ver fuera).
const ESPERA_REPRODUCTOR = 12000;

/** El tráiler se ve siempre dentro de la app. Si no se puede, se dice por qué y se ofrece YouTube. */
export default function TrailerModal({ show, onClose, onEncontrado, fallida = null, yaFallidas }: TrailerModalProps) {
  const [estado, setEstado] = useState<ResultadoTrailer | null>(
    show.trailer_key && !fallida ? { tipo: 'ver', key: show.trailer_key, lang: show.trailer_lang ?? '' } : null,
  );
  const [listo, setListo] = useState(false);
  const [vez, setVez] = useState(0);
  const fallidas = useRef<Set<string>>(yaFallidas ?? new Set());
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  const buscar = useCallback(
    async (fallida?: string) => {
      setListo(false);
      setEstado(null);
      const r = await buscarTrailer(show, fallida);
      if (!vivo.current) return;
      // Nunca se vuelve a poner uno que ya ha fallado.
      if (r.tipo === 'ver' && fallidas.current.has(r.key)) return setEstado({ tipo: 'bloqueado', key: r.key });
      if (r.tipo === 'ver' && r.key !== show.trailer_key) onEncontrado?.(r.key, r.lang);
      setEstado(r);
    },
    [show, onEncontrado],
  );
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;
  const inicial = useRef(!show.trailer_key && !fallida);
  useEffect(() => {
    if (inicial.current) void buscarRef.current();
  }, [vez]);

  const haFallado = useCallback((key: string) => {
    if (fallidas.current.has(key)) return;
    fallidas.current.add(key);
    // Dos intentos como mucho: si tampoco va el segundo, se explica.
    if (fallidas.current.size > 2) setEstado({ tipo: 'bloqueado', key });
    else void buscarRef.current(key);
  }, []);

  useEffect(() => {
    if (fallida) haFallado(fallida);
  }, [fallida, haFallado]);

  // En la app Android el tráiler se abre en la ventana flotante nativa y este aviso se cierra.
  const claveActual = estado?.tipo === 'ver' ? estado.key : null;
  const nativo = Boolean(claveActual && window.SerieVerseNativo?.verTrailer);
  const enviado = useRef<string | null>(null);
  useEffect(() => {
    if (!nativo || !claveActual || enviado.current === claveActual) return;
    enviado.current = claveActual;
    if (window.SerieVerseNativo?.verTrailer?.(claveActual)) onClose();
  }, [nativo, claveActual, onClose]);

  // El reproductor avisa por mensajes de que está listo o de que no puede enseñar el vídeo.
  const marco = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!claveActual || nativo) return;
    let contesta = false;
    const oir = (e: MessageEvent) => {
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || e.source !== marco.current?.contentWindow) return;
      let m: { event?: string; info?: unknown };
      try {
        m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      contesta = true;
      setListo(true);
      if (m?.event === 'onError') haFallado(claveActual);
    };
    window.addEventListener('message', oir);
    const llamar = () => {
      const w = marco.current?.contentWindow;
      w?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), 'https://www.youtube-nocookie.com');
      w?.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'], id: 1, channel: 'widget' }), 'https://www.youtube-nocookie.com');
    };
    const cada = window.setInterval(llamar, 500);
    // Sin respuesta no se deja la ventana en negro: se quita el aviso de carga y se ve lo que diga YouTube.
    const tope = window.setTimeout(() => {
      window.clearInterval(cada);
      if (!contesta) setListo(true);
    }, ESPERA_REPRODUCTOR);
    return () => {
      window.removeEventListener('message', oir);
      window.clearInterval(cada);
      window.clearTimeout(tope);
    };
  }, [claveActual, nativo, haFallado]);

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

  const openExternal = (url: string) => {
    if (window.SerieVerseNativo?.abrirExterno) window.SerieVerseNativo.abrirExterno(url);
    else window.open(url, '_blank', 'noopener');
  };

  if (nativo) return null;

  const enYoutube = (key: string) => `https://www.youtube.com/watch?v=${key}`;
  const busqueda = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${show.title} tráiler oficial`)}`;
  const aviso =
    estado?.tipo === 'bloqueado'
      ? { texto: 'El tráiler existe, pero quien lo publicó solo deja verlo en YouTube.', boton: 'Verlo en YouTube', url: enYoutube(estado.key) }
      : estado?.tipo === 'sin_oficial'
        ? { texto: 'Todavía no hay un tráiler oficial de esta serie. En YouTube puede haber vídeos de otras personas.', boton: 'Buscar en YouTube', url: busqueda }
        : null;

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
            {show.title} · {estado?.tipo === 'ver' ? (estado.lang === 'es' ? 'Tráiler oficial en español' : 'Tráiler oficial') : 'Tráiler'}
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

        {estado === null || estado.tipo === 'ver' ? (
          <div className="relative aspect-video w-full bg-black">
            {estado?.tipo === 'ver' && (
              <iframe
                key={estado.key}
                ref={marco}
                title={`Tráiler de ${show.title}`}
                src={`https://www.youtube-nocookie.com/embed/${estado.key}?autoplay=1&rel=0&hl=es&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0"
              />
            )}
            {!(estado?.tipo === 'ver' && listo) && (
              <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-slate-900 px-6 text-center text-sm font-semibold text-white/90">
                <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
                {estado === null ? 'Buscando el tráiler oficial...' : 'Abriendo el tráiler...'}
              </div>
            )}
          </div>
        ) : (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-4 px-6 py-10 text-center">
            <p className="max-w-md text-sm font-semibold text-slate-700 dark:text-slate-200">
              {aviso?.texto ?? 'No se ha podido buscar el tráiler. Revisa la conexión y vuelve a probar.'}
            </p>
            {aviso ? (
              <button
                type="button"
                onClick={() => openExternal(aviso.url)}
                className="inline-flex items-center gap-2 rounded-xl bg-pastel-accent px-4 py-2.5 text-sm font-bold text-white transition hover:bg-pastel-accentHover"
              >
                <ExternalLink className="h-4 w-4" />
                {aviso.boton}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  inicial.current = true;
                  setVez((v) => v + 1);
                }}
                className="rounded-xl bg-pastel-accent px-4 py-2.5 text-sm font-bold text-white transition hover:bg-pastel-accentHover"
              >
                Volver a buscar
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
