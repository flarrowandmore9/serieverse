import { useEffect, useState, type CSSProperties } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { addToList, carpetaDeEntrada, createFolder, fetchFolders, fetchListMembership, moveListItem, removeListItem } from '@/lib/userData';
import { avisar, marcarRecien, vibrar } from '@/lib/animaciones';
import type { ListMembership } from '@/lib/types';

const ANGULOS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Chispas que salen del marcador al guardar una serie. */
function Chispas({ vez }: { vez: number }) {
  if (!vez) return null;
  return (
    <span key={vez} aria-hidden="true" className="sv-chispas sale">
      {ANGULOS.map((a) => (
        <i key={a} style={{ '--a': `${a}deg` } as CSSProperties} />
      ))}
    </span>
  );
}

type ListToggleProps = {
  showId: number;
  onRequireLogin: () => void;
  variant?: 'full' | 'icon';
};

export default function ListToggle({ showId, onRequireLogin, variant = 'full' }: ListToggleProps) {
  const { session } = useAuth();
  const [membership, setMembership] = useState<ListMembership | null>(null);
  const [folders, setFolders] = useState<string[]>(['General']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cuenta las veces que se ha guardado: cada una lanza otra vez el salto y las chispas.
  const [vez, setVez] = useState(0);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    (async () => {
      try {
        const [loadedFolders, loadedMembership] = await Promise.all([fetchFolders(), fetchListMembership(showId)]);
        if (cancelled) return;
        if (loadedFolders.length > 0) setFolders(loadedFolders);
        setMembership(loadedMembership);
      } catch {
        if (!cancelled) setError('No se pudo cargar tu lista.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, showId]);

  // Se ve al momento; si no se puede guardar, vuelve a como estaba y se avisa.
  const run = async (action: () => Promise<void>) => {
    const antes = membership;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setMembership(antes);
      setError('No se pudo guardar el cambio. Inténtalo de nuevo.');
      if (variant === 'icon') avisar('No se pudo guardar. Revisa la conexión e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    if (!session) {
      onRequireLogin();
      return;
    }
    void run(async () => {
      if (membership) {
        const carpeta = membership.folder;
        setMembership(null);
        vibrar();
        await removeListItem(membership.id);
        avisar('Quitada de Mis Listas', {
          deshacer: () =>
            void run(async () => {
              setMembership(await addToList(showId, carpeta));
              setVez((v) => v + 1);
              vibrar('ok');
            }),
        });
      } else {
        const carpeta = carpetaDeEntrada(folders);
        setMembership({ id: 0, folder: carpeta });
        setVez((v) => v + 1);
        vibrar('ok');
        setMembership(await addToList(showId, carpeta));
        marcarRecien(showId);
        avisar('Guardada en Mis Listas');
      }
    });
  };

  const changeFolder = (folder: string) => {
    if (!membership) return;
    if (folder === '__new__') {
      const name = window.prompt('Nombre de la nueva carpeta:')?.trim();
      if (!name) return;
      void run(async () => {
        await createFolder(name);
        await moveListItem(membership.id, name);
        setFolders((prev) => (prev.includes(name) ? prev : [...prev, name]));
        setMembership({ ...membership, folder: name });
      });
      return;
    }
    void run(async () => {
      setMembership({ ...membership, folder });
      await moveListItem(membership.id, folder);
    });
  };

  const saved = membership !== null;

  if (variant === 'icon') {
    return (
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-label={saved ? 'Quitar de Mis Listas' : 'Añadir a Mis Listas'}
        title={saved ? 'Quitar de Mis Listas' : 'Añadir a Mis Listas'}
        className={`relative flex h-8 w-8 items-center justify-center rounded-[10px] shadow-sm transition hover:scale-110 ${
          saved ? 'bg-pastel-accent/90 text-white' : 'bg-slate-900/70 text-white hover:bg-slate-900/80'
        }`}
      >
        <span key={vez} className={`inline-flex ${vez ? 'sv-salta' : ''}`}>
          {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
        </span>
        <Chispas vez={vez} />
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        className={`relative flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
          saved ? 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100' : 'bg-pastel-accent text-white hover:bg-pastel-accentHover'
        }`}
      >
        <span key={vez} className={`relative inline-flex ${vez ? 'sv-salta' : ''}`}>
          {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          <Chispas vez={vez} />
        </span>
        {saved ? 'En mi lista' : 'Añadir a mi lista'}
      </button>

      {saved && (
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <span className="font-semibold">Carpeta</span>
          <select
            value={membership.folder}
            onChange={(e) => changeFolder(e.target.value)}
            disabled={busy}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {folders.map((folder) => (
              <option key={folder} value={folder}>
                {folder}
              </option>
            ))}
            <option value="__new__">+ Nueva carpeta</option>
          </select>
        </label>
      )}

      {error && <p role="alert" className="w-full text-sm text-rose-700">{error}</p>}
    </div>
  );
}
