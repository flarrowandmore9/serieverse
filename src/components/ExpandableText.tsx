import { useLayoutEffect, useRef, useState } from 'react';

type ExpandableTextProps = {
  text: string;
  className?: string;
};

/**
 * Texto limitado a dos líneas. Solo muestra "Leer más" cuando el texto
 * realmente no cabe en esas dos líneas.
 */
export default function ExpandableText({ text, className = '' }: ExpandableTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;

    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 1);
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div>
      <p ref={ref} className={`${expanded ? '' : 'line-clamp-2'} ${className}`}>
        {text}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="mt-0.5 text-[11px] font-bold text-pastel-accent hover:underline focus:outline-none focus-visible:underline"
        >
          {expanded ? 'Leer menos' : 'Leer más'}
        </button>
      )}
    </div>
  );
}
