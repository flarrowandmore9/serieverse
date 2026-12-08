import { useEffect, useLayoutEffect, useRef, useState } from 'react';

type EpisodeSynopsisProps = {
  text: string | null | undefined;
  lang?: string | null;
};

// Sinopsis de episodio: dos líneas y «Leer más» solo si el texto no cabe.
export default function EpisodeSynopsis({ text, lang }: EpisodeSynopsisProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  const measure = () => {
    const el = ref.current;
    if (!el || open) return;
    setOverflows(el.scrollHeight > el.clientHeight + 1);
  };

  useLayoutEffect(measure);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, text]);

  if (!text) return null;

  return (
    <div className="mt-1">
      <p
        ref={ref}
        lang={lang === 'en' ? 'en' : 'es'}
        className={`text-xs leading-relaxed text-slate-600 dark:text-slate-400 ${open ? '' : 'line-clamp-2'}`}
      >
        {text}
      </p>
      {lang === 'en' && <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">Sinopsis en inglés</span>}
      {(overflows || open) && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setOpen((value) => !value);
          }}
          className="mt-0.5 text-[11px] font-bold text-pastel-accent hover:underline"
        >
          {open ? 'Leer menos' : 'Leer más'}
        </button>
      )}
    </div>
  );
}
