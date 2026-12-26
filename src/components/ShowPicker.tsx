import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { fetchCatalog } from '@/lib/catalog';

export type ShowPickerItem = { id: number; title: string; poster_url?: string | null };

type ShowPickerProps = {
  /** Serie ya elegida (por ejemplo, al editar). */
  selected: ShowPickerItem | null;
  onChange: (show: ShowPickerItem) => void;
};

const inputClass = 'w-full rounded-xl border border-slate-200 bg-pastel-cream py-2.5 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

/** Busca en todo el catálogo, en el servidor, sin tildes y sin distinguir mayúsculas. */
export default function ShowPicker({ selected, onChange }: ShowPickerProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<ShowPickerItem[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [fallo, setFallo] = useState(false);
  const turno = useRef(0);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setMatches([]);
      setBuscando(false);
      return;
    }
    const mio = ++turno.current;
    setBuscando(true);
    setFallo(false);
    const espera = window.setTimeout(async () => {
      try {
        const lista = await fetchCatalog({ search: term, genre: '', sort: 'popular' }, 40, 0, true);
        if (mio !== turno.current) return;
        // Primero las que empiezan por lo escrito; luego el resto, por orden alfabético.
        const inicio = term.toLocaleLowerCase('es');
        lista.sort((a, b) => {
          const pa = a.title.toLocaleLowerCase('es').startsWith(inicio) ? 0 : 1;
          const pb = b.title.toLocaleLowerCase('es').startsWith(inicio) ? 0 : 1;
          return pa - pb || a.title.localeCompare(b.title, 'es');
        });
        setMatches(lista.map((s) => ({ id: s.id, title: s.title, poster_url: s.poster_url })));
      } catch {
        if (mio === turno.current) setFallo(true);
      } finally {
        if (mio === turno.current) setBuscando(false);
      }
    }, 250);
    return () => window.clearTimeout(espera);
  }, [query]);

  const choose = (show: ShowPickerItem) => {
    onChange(show);
    setQuery('');
    setOpen(false);
  };

  const term = query.trim();

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        value={open ? query : (selected?.title ?? '')}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        placeholder="Escribe para buscar una serie"
        role="combobox"
        aria-expanded={open}
        aria-label="Buscar serie"
        className={inputClass}
      />
      {buscando ? (
        <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-pastel-accent" />
      ) : (
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      )}
      {open && (
        <ul role="listbox" className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {term.length < 2 && <li className="px-3 py-2 text-xs text-slate-500">Escribe al menos dos letras</li>}
          {term.length >= 2 && fallo && <li className="px-3 py-2 text-xs text-rose-600">No se pudo buscar. Revisa la conexión.</li>}
          {term.length >= 2 && !fallo && !buscando && matches.length === 0 && (
            <li className="px-3 py-2 text-xs text-slate-500">Ninguna serie coincide</li>
          )}
          {matches.map((show) => (
            <li key={show.id}>
              <button
                type="button"
                role="option"
                aria-selected={show.id === selected?.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(show)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-800 transition hover:bg-pastel-rose/50 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <span className="truncate">{show.title}</span>
                {show.id === selected?.id && <Check className="h-4 w-4 shrink-0 text-pastel-accent" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
