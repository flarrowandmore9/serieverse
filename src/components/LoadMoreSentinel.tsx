import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';

type LoadMoreSentinelProps = {
  onVisible: () => void;
  loading: boolean;
  hasMore: boolean;
};

// Carga la siguiente página sola al acercarse al final de la lista.
export default function LoadMoreSentinel({ onVisible, loading, hasMore }: LoadMoreSentinelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onVisible);
  callback.current = onVisible;

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) callback.current();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading]);

  if (!hasMore) return null;
  return (
    <div ref={ref} className="flex justify-center py-6 text-slate-400">
      {loading && <Loader2 className="h-5 w-5 animate-spin" aria-label="Cargando más series" />}
    </div>
  );
}
