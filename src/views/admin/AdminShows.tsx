import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Loader2, Pencil, Search, Trash2, X } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '@/components/PageStates';
import { useAsyncData } from '@/hooks/useAsyncData';
import { addShow, deleteShow, syncShowNow } from '@/lib/admin';
import { fetchCatalog } from '@/lib/catalog';
import { posterSrc } from '@/lib/images';
import {
  fetchFromTmdbById,
  fetchFromTvmazeById,
  saveSyncedEpisodes,
} from '@/lib/externalSync';

type AdminShowsProps = {
  onOpenShow: (showId: number) => void;
};

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

export default function AdminShows({ onOpenShow }: AdminShowsProps) {
  const [catalogSearch, setCatalogSearch] = useState('');
  // Con texto, se busca en todo el catálogo (también los programas, para poder desmarcarlos).
  const [buscado, setBuscado] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setBuscado(catalogSearch.trim()), 300);
    return () => window.clearTimeout(t);
  }, [catalogSearch]);
  const shows = useAsyncData(
    () => fetchCatalog({ search: buscado, genre: '', sort: 'recent' }, buscado ? 100 : 1000, 0, true),
    [buscado],
  );
  const [tvmazeId, setTvmazeId] = useState('');
  const [tmdbId, setTmdbId] = useState('');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const allShows = shows.data ?? [];
  const trimmedSearch = catalogSearch.trim().toLowerCase();

  const matchingShows = useMemo(() => {
    if (!trimmedSearch) return allShows;
    return allShows.filter((s) => s.title.toLowerCase().includes(trimmedSearch));
  }, [allShows, trimmedSearch]);

  const suggestions = useMemo(() => {
    if (!trimmedSearch) return [];
    return matchingShows.slice(0, 6);
  }, [matchingShows, trimmedSearch]);

  const handleAdd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTvmaze = tvmazeId.trim();
    const trimmedTmdb = tmdbId.trim();
    const trimmedTitle = title.trim();

    const tvmazeNum = trimmedTvmaze ? Number(trimmedTvmaze) : null;
    const tmdbNum = trimmedTmdb ? Number(trimmedTmdb) : null;

    if (tvmazeNum !== null && (!Number.isInteger(tvmazeNum) || tvmazeNum <= 0)) {
      setMessage({ type: 'error', text: 'El ID de TVMaze debe ser un número entero positivo.' });
      return;
    }

    if (tmdbNum !== null && (!Number.isInteger(tmdbNum) || tmdbNum <= 0)) {
      setMessage({ type: 'error', text: 'El ID de TMDB debe ser un número entero positivo.' });
      return;
    }

    if (!trimmedTitle && tvmazeNum === null && tmdbNum === null) {
      setMessage({ type: 'error', text: 'Indica un título o un ID de TVMaze / TMDB.' });
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      let synced = null;
      if (tmdbNum !== null) {
        synced = await fetchFromTmdbById(tmdbNum);
      } else if (tvmazeNum !== null) {
        synced = await fetchFromTvmazeById(tvmazeNum);
      }

      const finalTitle = trimmedTitle || synced?.title || '';
      if (!finalTitle) {
        setMessage({ type: 'error', text: 'No se pudo obtener el título de la serie.' });
        return;
      }

      const created = await addShow({
        tvmaze_id: tvmazeNum ?? synced?.tvmaze_id ?? null,
        tmdb_id: tmdbNum ?? synced?.tmdb_id ?? null,
        title: finalTitle,
        tv_type: 'scripted',
        synopsis_es: synced?.synopsis_es ?? null,
        poster_url: synced?.poster_url ?? null,
        premiered: synced?.premiered ?? null,
        tv_status: synced?.tv_status ?? null,
        network_name: synced?.network_name ?? null,
        genres: synced?.genres ?? null,
        runtime: synced?.runtime ?? null,
        rating: synced?.rating ?? null,
        us_platforms: synced?.us_platforms ?? [],
        es_platforms: synced?.es_platforms ?? [],
        characters: synced?.characters ?? [],
      });

      // El servidor completa la serie al momento: episodios, sinopsis, tráiler y plataformas.
      const createdId = (created as { id?: number } | null)?.id;
      let serverOk = false;
      if (createdId) {
        try {
          await syncShowNow(createdId);
          serverOk = true;
        } catch {
          if (synced?.episodes?.length) await saveSyncedEpisodes(createdId, synced.episodes.filter(() => tvmazeNum !== null || synced?.tvmaze_id));
        }
      }

      setTvmazeId('');
      setTmdbId('');
      setTitle('');
      setMessage({
        type: 'ok',
        text: serverOk
          ? `«${finalTitle}» añadida y sincronizada.`
          : 'Serie añadida. Sus episodios se completarán en la próxima sincronización automática.',
      });
      shows.reload();
    } catch (error) {
      const text = error instanceof Error ? error.message : 'No se pudo añadir la serie. Revisa los datos.';
      setMessage({ type: 'error', text });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!window.confirm(`¿Eliminar "${name}" del catálogo? Se borrarán también sus episodios.`)) return;
    try {
      await deleteShow(id);
      shows.reload();
    } catch {
      setMessage({ type: 'error', text: 'No se pudo eliminar la serie. Inténtalo de nuevo.' });
    }
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleAdd} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Añadir serie al catálogo</h3>
        <p className="text-xs text-slate-500">Indica el ID de TVMaze o TMDB (o el título manual). La información, plataformas, carátula, temporadas y episodios se sincronizarán automáticamente.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">ID de TVMaze (opcional)</span>
            <input inputMode="numeric" value={tvmazeId} onChange={(e) => setTvmazeId(e.target.value)} placeholder="Ej: 59344" className={inputClass} />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">ID de TMDB (opcional)</span>
            <input inputMode="numeric" value={tmdbId} onChange={(e) => setTmdbId(e.target.value)} placeholder="Ej: 1399" className={inputClass} />
          </label>
          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título de la serie (opcional si pones ID)</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej: Tulsa King" className={inputClass} />
          </label>
        </div>
        {message && (
          <p role="alert" className={`text-sm font-medium ${message.type === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>
            {message.text}
          </p>
        )}
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-2 rounded-xl bg-pastel-accent px-5 py-2.5 text-sm font-bold text-white transition hover:bg-pastel-accentHover disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Añadir serie
        </button>
      </form>

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Series del catálogo</h3>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={catalogSearch}
            onChange={(e) => setCatalogSearch(e.target.value)}
            placeholder="Buscar serie por título..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          {catalogSearch && (
            <button
              type="button"
              onClick={() => setCatalogSearch('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          {suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="Sugerencias de series"
              className="mt-1.5 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-md dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900"
            >
              {suggestions.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setCatalogSearch(item.title)}
                    className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-xs transition hover:bg-pastel-rose/40 dark:hover:bg-slate-800"
                  >
                    <span className="flex h-9 w-6 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                      {item.poster_url && <img src={posterSrc(item.poster_url, 'xs') ?? undefined} alt="" className="h-full w-full object-cover" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-bold text-slate-900 dark:text-white">{item.title}</span>
                    <span className="shrink-0 text-[11px] text-slate-500">{item.network_name ?? 'Sin cadena'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {shows.loading && <LoadingState label="Cargando series..." />}
        {shows.error && <ErrorState message={shows.error} onRetry={shows.reload} />}
        {shows.data && matchingShows.length === 0 && (
          <EmptyState message={trimmedSearch ? `No se encontraron series para "${catalogSearch}".` : 'No hay series en el catálogo.'} />
        )}
        {shows.data && matchingShows.length > 0 && (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {matchingShows.map((show) => (
              <li key={show.id} className="flex items-center gap-4 bg-white px-4 py-3 dark:bg-slate-900">
                <button type="button" onClick={() => onOpenShow(show.id)} className="h-16 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                  {show.poster_url && <img src={posterSrc(show.poster_url, 'xs') ?? undefined} alt="" className="h-full w-full object-cover" />}
                </button>
                <button type="button" onClick={() => onOpenShow(show.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-sm font-black text-slate-900 hover:text-pastel-accent dark:text-white">
                    {show.title}
                    {(show as { tv_type?: string | null }).tv_type === 'programa' && (
                      <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800">Programa · oculto</span>
                    )}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">{show.genres ?? 'Sin género'} · {show.network_name ?? 'Cadena por confirmar'}</p>
                  <p className="mt-1 text-[11px] text-slate-400">Editar serie y temporadas desde la ficha</p>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" aria-label={`Editar ${show.title}`} onClick={() => onOpenShow(show.id)} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-pastel-rose hover:text-pastel-accentHover dark:text-slate-300"><Pencil className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Eliminar ${show.title}`} onClick={() => handleDelete(show.id, show.title)} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 dark:text-slate-300"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}