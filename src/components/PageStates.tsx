import { useEffect, useState } from 'react';
import { Loader2, AlertTriangle, Clapperboard } from 'lucide-react';

/** true cuando algo lleva cargando más de lo normal. */
function useLento(activo: boolean, ms = 4000): boolean {
  const [lento, setLento] = useState(false);
  useEffect(() => {
    if (!activo) {
      setLento(false);
      return;
    }
    const t = window.setTimeout(() => setLento(true), ms);
    return () => window.clearTimeout(t);
  }, [activo, ms]);
  return lento;
}

/** Aviso de que la carga va lenta. Sale solo si tarda y desaparece al llegar los datos. */
export function AvisoLento({ activo }: { activo: boolean }) {
  if (!useLento(activo)) return null;
  return (
    <p role="status" className="sv-lento mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-pastel-gold px-4 py-2 text-center text-xs font-semibold text-amber-900 dark:bg-pastel-goldDark dark:text-amber-100">
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      La conexión va lenta. Los datos están llegando.
    </p>
  );
}

export function LoadingState({ label = 'Cargando...' }: { label?: string }) {
  return (
    <div className="space-y-4 py-16">
      <div className="flex items-center justify-center gap-3 text-sm font-medium text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-pastel-accent" />
        {label}
      </div>
      <AvisoLento activo />
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
      <AlertTriangle className="h-6 w-6 text-rose-600" />
      <p className="text-sm font-medium text-rose-800">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-800"
        >
          Reintentar
        </button>
      )}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
      <Clapperboard className="sv-flota h-8 w-8 text-pastel-accent/70" strokeWidth={1.8} aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
