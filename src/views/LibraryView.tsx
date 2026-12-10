import { useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowDownAZ, Plus, Trash2 } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '@/components/PageStates';
import { useAsyncData } from '@/hooks/useAsyncData';
import { addToList, createFolder, deleteFolder, fetchFolders, fetchListEntries, moveListItem, removeListItem } from '@/lib/userData';
import Cartel from '@/components/Cartel';
import { avisar, tomarRecientes, vibrar } from '@/lib/animaciones';
import { useMarcaDeslizante } from '@/hooks/useMarcaDeslizante';
import { useFranja } from '@/lib/franja';
import ContinueWatching from '@/components/ContinueWatching';
import TirarParaActualizar from '@/components/TirarParaActualizar';
import LibrarySettings from '@/components/LibrarySettings';

type LibraryViewProps = {
  onOpenShow: (showId: number) => void;
};

type SortMode = 'recent' | 'title';

export default function LibraryView({ onOpenShow }: LibraryViewProps) {
  const folders = useAsyncData(fetchFolders, []);
  const entries = useAsyncData(fetchListEntries, []);
  // Al tirar para actualizar, «Seguir viendo» también se vuelve a pedir.
  const [vuelta, setVuelta] = useState(0);
  const [activeFolder, setActiveFolder] = useState<string>('Todas');
  const [newFolder, setNewFolder] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [manageMode, setManageMode] = useState(false);
  // Las que se están quitando encogen antes de irse.
  const [saliendo, setSaliendo] = useState<Set<number>>(new Set());
  // Las guardadas hace un momento entran con un salto y un brillo.
  const [recientes] = useState(tomarRecientes);
  // Al cambiar de carpeta, la marca se desliza y las fichas entran desde su lado.
  const [lado, setLado] = useState('');
  const carpetas = useRef<HTMLDivElement>(null);
  const carpetaMarca = useRef<HTMLSpanElement>(null);
  const cargandoTodo = !folders.data || !entries.data;
  useFranja((folders.loading || entries.loading) && !cargandoTodo);

  const folderNames = useMemo(() => {
    const names = folders.data ?? [];
    return names.includes('Favoritas') ? ['Favoritas', ...names.filter((name) => name !== 'Favoritas')] : names;
  }, [folders.data]);

  const visible = useMemo(() => {
    const filtered = (entries.data ?? []).filter((entry) => activeFolder === 'Todas' || entry.folder === activeFolder);
    if (sortMode === 'title') {
      return [...filtered].sort((a, b) => a.show.title.localeCompare(b.show.title, 'es'));
    }
    return filtered;
  }, [entries.data, activeFolder, sortMode]);

  const handleCreateFolder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newFolder.trim();
    if (!name) return;
    setActionError(null);
    try {
      await createFolder(name);
      setNewFolder('');
      setActiveFolder(name);
      folders.reload();
    } catch {
      setActionError('No se pudo crear la carpeta. Puede que ya exista.');
    }
  };

  const removeFolder = async (name: string) => {
    if (!window.confirm(`¿Eliminar la carpeta "${name}"?`)) return;
    setActionError(null);
    try {
      await deleteFolder(name);
      if (activeFolder === name) setActiveFolder('Todas');
      folders.reload();
      entries.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'No se pudo eliminar la carpeta.');
    }
  };

  const changeFolder = async (itemId: number, folder: string) => {
    setBusyId(itemId);
    setActionError(null);
    try {
      await moveListItem(itemId, folder);
      entries.reload();
    } catch {
      setActionError('No se pudo mover la serie. Inténtalo de nuevo.');
    } finally {
      setBusyId(null);
    }
  };

  const removeEntry = async (itemId: number, showId: number, folder: string) => {
    setBusyId(itemId);
    setActionError(null);
    vibrar();
    setSaliendo((prev) => new Set(prev).add(itemId));
    try {
      await Promise.all([removeListItem(itemId), new Promise((r) => window.setTimeout(r, 300))]);
      entries.reload();
      avisar('Quitada de Mis Listas', {
        deshacer: () => {
          void addToList(showId, folder)
            .then(() => {
              vibrar('ok');
              entries.reload();
            })
            .catch(() => setActionError('No se pudo volver a añadir la serie.'));
        },
      });
    } catch {
      setSaliendo((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
      setActionError('No se pudo quitar la serie. Inténtalo de nuevo.');
    } finally {
      setBusyId(null);
    }
  };

  const tabs = ['Todas', ...folderNames];
  useMarcaDeslizante(carpetas, carpetaMarca, '[data-carpeta][aria-pressed="true"]', `${activeFolder}|${tabs.join('|')}`, { vertical: true });
  const elegirCarpeta = (name: string) => {
    if (name === activeFolder) return;
    setLado(tabs.indexOf(name) > tabs.indexOf(activeFolder) ? 'v-der' : 'v-izq');
    vibrar();
    setActiveFolder(name);
  };

  return (
    <section className="space-y-8">
      <TirarParaActualizar
        onActualizar={() => {
          folders.reload();
          entries.reload();
          setVuelta((v) => v + 1);
        }}
        ocupado={folders.loading || entries.loading}
        hueco="-mb-8"
      />
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-pastel-accent">Mis Listas</p>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white sm:text-3xl">Tus series guardadas</h1>
        <p className="max-w-xl text-sm text-slate-600 dark:text-slate-300">Organízalas en carpetas para saber qué ves, qué tienes pendiente y qué te encanta.</p>
      </header>

      <ContinueWatching key={vuelta} onOpenShow={onOpenShow} />

      {cargandoTodo && (folders.loading || entries.loading) && <LoadingState label="Cargando tu lista..." />}
      {(folders.error || entries.error) && (
        <ErrorState message={folders.error ?? entries.error ?? ''} onRetry={() => { folders.reload(); entries.reload(); }} />
      )}

      {folders.data && entries.data && (
        <div className="space-y-6">
          <div ref={carpetas} className="relative flex flex-wrap items-center gap-2">
            <span ref={carpetaMarca} aria-hidden="true" className="sv-marca rounded-full bg-pastel-accent shadow-sm" />
            {tabs.map((name) => (
              <button
                key={name}
                type="button"
                data-carpeta
                aria-pressed={activeFolder === name}
                onClick={() => elegirCarpeta(name)}
                className={`relative z-[1] rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-300 ${activeFolder === name ? 'text-white ring-1 ring-transparent' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-pastel-rose/40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'}`}
              >
                {name}
              </button>
            ))}
            <form onSubmit={handleCreateFolder} className="flex items-center gap-2">
              <input
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                maxLength={40}
                placeholder="Nueva carpeta"
                className="w-40 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                aria-label="Crear carpeta"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-pastel-accent text-white transition hover:bg-pastel-accentHover"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>
            <button
              type="button"
              aria-label={sortMode === 'recent' ? 'Ordenar alfabéticamente' : 'Ordenar por recientes'}
              title={sortMode === 'recent' ? 'Ordenar A-Z' : 'Ordenar por recientes'}
              onClick={() => setSortMode((prev) => (prev === 'recent' ? 'title' : 'recent'))}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-600 ring-1 ring-slate-200 transition hover:bg-pastel-rose/40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700"
            >
              <ArrowDownAZ className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label={manageMode ? 'Salir de modo gestión' : 'Eliminar carpetas'}
              title={manageMode ? 'Salir de gestión' : 'Eliminar carpetas'}
              onClick={() => setManageMode((prev) => !prev)}
              className={`flex h-9 w-9 items-center justify-center rounded-full ring-1 transition ${manageMode ? 'bg-rose-100 text-rose-700 ring-rose-300 dark:bg-rose-900/40 dark:text-rose-200 dark:ring-rose-800' : 'bg-white text-slate-600 ring-slate-200 hover:bg-pastel-rose/40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {manageMode && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/40">
              <p className="mb-3 text-xs font-bold text-rose-700 dark:text-rose-300">Modo gestión — pulsa el botón para eliminar una carpeta personal:</p>
              <div className="flex flex-wrap gap-2">
                {folderNames.filter((name) => name !== 'Favoritas').map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => removeFolder(name)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-100 dark:bg-slate-800 dark:text-rose-300 dark:ring-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {name}
                  </button>
                ))}
                {folderNames.filter((name) => name !== 'Favoritas').length === 0 && (
                  <p className="text-xs text-slate-500">No hay carpetas personales para eliminar.</p>
                )}
              </div>
            </div>
          )}

          {actionError && <p role="alert" className="text-sm font-medium text-rose-700">{actionError}</p>}

          {visible.length === 0 ? (
            <EmptyState message="Esta lista está vacía. Añade series desde el catálogo." />
          ) : (
            <ul key={activeFolder} className={`grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 ${lado}`}>
              {visible.map((entry, i) => {
                const busy = busyId === entry.id;
                const sale = saliendo.has(entry.id);
                const nueva = recientes.has(entry.show.id);
                return (
                  <li
                    key={entry.id}
                    data-pulsa
                    style={{ '--i': i % 30 } as CSSProperties}
                    className={`flex flex-col gap-3 rounded-2xl ${sale ? 'sv-encoge' : nueva ? 'sv-recien' : 'sv-entra'}`}
                  >
                    <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-slate-200 shadow-sm dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => onOpenShow(entry.show.id)}
                        aria-label={`Ver ficha de ${entry.show.title}`}
                        className="sv-abre absolute inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pastel-accent"
                      >
                        <Cartel
                          url={entry.show.poster_url}
                          tam="md"
                          prioridad={i < 4}
                          icono="h-10 w-10"
                          className="h-full w-full object-cover transition-[opacity,transform] duration-500 hover:scale-105"
                        />
                      </button>
                      <button
                        type="button"
                        aria-label="Quitar de mi lista"
                        disabled={busy}
                        onClick={() => removeEntry(entry.id, entry.show.id, entry.folder)}
                        className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-[10px] bg-slate-900/70 text-white shadow-sm transition hover:bg-rose-600 disabled:opacity-60"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <button type="button" onClick={() => onOpenShow(entry.show.id)} className="line-clamp-2 text-left text-sm font-bold leading-snug text-slate-900 hover:text-pastel-accent dark:text-white">
                        {entry.show.title}
                      </button>
                      <select
                        aria-label={`Carpeta de ${entry.show.title}`}
                        value={entry.folder}
                        disabled={busy}
                        onChange={(e) => changeFolder(entry.id, e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        {folderNames.map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Ajustes</h2>
        <LibrarySettings />
      </div>
    </section>
  );
}
