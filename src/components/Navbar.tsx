import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bookmark, CalendarDays, Clapperboard, LayoutGrid, LogIn, Moon, MessageSquare, Newspaper, Search, Shield, Sun, Tv, Download, UserRound, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAppSettings } from '@/hooks/useAppSettings';
import { triggerCatalogSync } from '@/lib/admin';
import type { ViewId } from '@/lib/types';
import { useMarcaDeslizante } from '@/hooks/useMarcaDeslizante';
import { useHayCarga } from '@/lib/franja';
import { EFECTOS } from '@/lib/animaciones';


type NavbarProps = {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  onOpenAuth: () => void;
  onOpenInstall: () => void;
  onOpenSearch: () => void;
};

type NavItem = { id: ViewId; label: string; icon: LucideIcon };

const NAV_ITEMS: NavItem[] = [
  { id: 'catalog', label: 'Catálogo', icon: LayoutGrid },
  { id: 'calendar', label: 'Calendario', icon: CalendarDays },
  { id: 'platforms', label: 'Plataformas y Cadenas', icon: Tv },
  { id: 'library', label: 'Mis Listas', icon: Bookmark },
  { id: 'suggestions', label: 'Sugerencias', icon: MessageSquare },
];

const EN_EL_APK = typeof navigator !== 'undefined' && /SerieVerseApp/.test(navigator.userAgent);

export default function Navbar({ view, onNavigate, onOpenAuth, onOpenInstall, onOpenSearch }: NavbarProps) {
  const { session, profile, isAdmin } = useAuth();
  const settings = useAppSettings();
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [syncing, setSyncing] = useState(false);
  // La pastilla del menú se desliza de una sección a otra.
  const menu = useRef<HTMLElement>(null);
  const menuMarca = useRef<HTMLSpanElement>(null);
  const menuMovil = useRef<HTMLElement>(null);
  const menuMovilMarca = useRef<HTMLSpanElement>(null);
  useMarcaDeslizante(menu, menuMarca, '[aria-current="page"]', view);
  useMarcaDeslizante(menuMovil, menuMovilMarca, '[aria-current="page"]', view, { centrar: true });
  const cargando = useHayCarga();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  const handleForceSync = async () => {
    if (syncing) return;

    setSyncing(true);
    try {
      await triggerCatalogSync();
      alert('¡Catálogo actualizado y sincronizado correctamente con éxito!');
      window.location.reload();
    } catch (err) {
      console.error(err);
      alert('Hubo un problema al conectar con el servidor de sincronización. Comprueba los secretos de la API.');
      setSyncing(false);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white transition-colors dark:border-slate-800/80 dark:bg-slate-950 md:bg-white/90 md:backdrop-blur-md md:dark:bg-slate-950/90">
      <div aria-hidden="true" className={`sv-franja ${cargando ? 'on' : ''}`}><i /></div>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
        <button type="button" onClick={() => onNavigate('catalog')} className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-pastel-rose via-pastel-lavender to-pastel-sage text-pastel-accent shadow-sm dark:from-pastel-roseDark dark:via-pastel-lavenderDark dark:to-pastel-sageDark dark:text-pastel-rose">
            <Clapperboard className="h-5 w-5" />
          </span>
          <span className="truncate text-lg font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-xl">
            {settings.hero_title?.includes('Verse') ? settings.hero_title : <>Serie<span className="text-pastel-accent">Verse</span></>}
          </span>
        </button>

        <nav ref={menu} className="relative hidden items-center gap-1 md:flex" aria-label="Principal">
          <span ref={menuMarca} aria-hidden="true" className="sv-marca inset-y-0 rounded-xl bg-pastel-rose dark:bg-pastel-roseDark" />
          <NavButton item={{ id: 'catalog', label: settings.nav_catalog ?? 'Catálogo', icon: LayoutGrid }} active={view === 'catalog'} onClick={() => onNavigate('catalog')} />
          <NavButton item={{ id: 'calendar', label: settings.nav_calendar ?? 'Calendario', icon: CalendarDays }} active={view === 'calendar'} onClick={() => onNavigate('calendar')} />
          <NavButton item={{ id: 'news', label: 'Noticias', icon: Newspaper }} active={view === 'news'} onClick={() => onNavigate('news')} />
          <NavButton item={{ id: 'platforms', label: settings.nav_platforms ?? 'Plataformas y Cadenas', icon: Tv }} active={view === 'platforms'} onClick={() => onNavigate('platforms')} />
          <NavButton item={{ id: 'library', label: settings.nav_library ?? 'Mis Listas', icon: Bookmark }} active={view === 'library'} onClick={() => onNavigate('library')} />
          <NavButton item={{ id: 'suggestions', label: settings.nav_suggestions ?? 'Sugerencias', icon: MessageSquare }} active={view === 'suggestions'} onClick={() => onNavigate('suggestions')} />
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Buscar series"
            title="Buscar series"
            className="rounded-xl bg-slate-100 p-2 text-slate-600 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          >
            <Search className="h-4 w-4" />
          </button>
          {/* En el móvil queda solo el icono; dentro de la app de Android no hace falta. */}
          {!EN_EL_APK && (
            <button
              type="button"
              onClick={onOpenInstall}
              aria-label={settings.btn_download ?? 'Instalar App'}
              className="flex items-center gap-2 rounded-xl bg-pastel-sage p-2 text-xs font-semibold text-emerald-800 transition hover:opacity-90 dark:bg-pastel-sageDark dark:text-emerald-200 sm:px-3"
            >
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">{settings.btn_download ?? 'Instalar App'}</span>
            </button>
          )}

          {/* Botón de Sincronización Manual (Solo visible para Administradora) */}
          {isAdmin && (
            <button
              type="button"
              onClick={handleForceSync}
              disabled={syncing}
              title={syncing ? 'Sincronizando con TVMaze y TMDB...' : 'Actualizar Catálogo'}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
            >
              <svg
                className={`w-4 h-4 transition-transform duration-500 ${syncing ? 'animate-spin text-pastel-accent' : 'hover:rotate-180'}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
              </svg>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              title="Panel de administración"
              aria-current={view === 'admin' ? 'page' : undefined}
              className={`rounded-xl p-2 transition ${
                view === 'admin' ? 'bg-pastel-accent text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Shield className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setDark((value) => !value)}
            title="Modo día / noche"
            className="rounded-xl bg-slate-100 p-2 text-slate-600 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          >
            {dark ? <Sun key="sol" className="sv-tema h-4 w-4" /> : <Moon key="luna" className="sv-tema h-4 w-4" />}
          </button>

          {session && profile ? (
            <button
              type="button"
              onClick={() => onNavigate('account')}
              aria-label="Mi cuenta"
              className={`flex items-center gap-2 rounded-full border border-slate-200 p-1 text-xs font-bold transition dark:border-slate-800 sm:pr-3 ${
                view === 'account'
                  ? 'bg-pastel-accent text-white'
                  : 'bg-pastel-lavender text-slate-800 hover:opacity-90 dark:bg-pastel-lavenderDark dark:text-slate-100'
              }`}
            >
              <UserRound className="h-5 w-5 rounded-full bg-white p-0.5 text-pastel-accent" />
              <span className="hidden max-w-[90px] truncate sm:inline">{profile.name}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-2 rounded-xl bg-pastel-accent px-3.5 py-2 text-xs font-bold text-white transition hover:bg-pastel-accentHover"
            >
              <LogIn className="h-4 w-4" />
              Entrar
            </button>
          )}
        </div>
      </div>

      <nav ref={menuMovil} className="relative flex gap-1 overflow-x-auto border-t border-slate-100 px-4 py-2 dark:border-slate-800 md:hidden" aria-label="Principal móvil">
        <span ref={menuMovilMarca} aria-hidden="true" className="sv-marca inset-y-2 rounded-xl bg-pastel-rose dark:bg-pastel-roseDark" />
        <NavButton item={{ id: 'catalog', label: settings.nav_catalog ?? 'Catálogo', icon: LayoutGrid }} active={view === 'catalog'} onClick={() => onNavigate('catalog')} compact />
        <NavButton item={{ id: 'calendar', label: settings.nav_calendar ?? 'Calendario', icon: CalendarDays }} active={view === 'calendar'} onClick={() => onNavigate('calendar')} compact />
        <NavButton item={{ id: 'news', label: 'Noticias', icon: Newspaper }} active={view === 'news'} onClick={() => onNavigate('news')} compact />
        <NavButton item={{ id: 'platforms', label: settings.nav_platforms ?? 'Plataformas y Cadenas', icon: Tv }} active={view === 'platforms'} onClick={() => onNavigate('platforms')} compact />
        <NavButton item={{ id: 'library', label: settings.nav_library ?? 'Mis Listas', icon: Bookmark }} active={view === 'library'} onClick={() => onNavigate('library')} compact />
        <NavButton item={{ id: 'suggestions', label: settings.nav_suggestions ?? 'Sugerencias', icon: MessageSquare }} active={view === 'suggestions'} onClick={() => onNavigate('suggestions')} compact />
      </nav>
    </header>
  );
}

type NavButtonProps = {
  item: NavItem;
  active: boolean;
  onClick: () => void;
  compact?: boolean;
};

function NavButton({ item, active, onClick, compact = false }: NavButtonProps) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative z-[1] flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors duration-300 ${
        active
          ? 'text-pastel-accentHover dark:text-pastel-rose'
          : 'text-slate-700 hover:bg-pastel-rose/50 dark:text-slate-200 dark:hover:bg-pastel-roseDark/50'
      } ${compact ? 'whitespace-nowrap' : ''}`}
    >
      {EFECTOS && active ? (
        <>
          <span className="sv-vivo inline-flex">
            <Icon className={`h-4 w-4 text-pastel-accent sv-i-${item.id}`} />
          </span>
          <span className="sr-only">{item.label}</span>
          <span aria-hidden="true" className="whitespace-nowrap">
            {Array.from(item.label).map((letra, i) => (
              <span key={i} className="sv-letra" style={{ '--l': i } as CSSProperties}>
                {letra === ' ' ? '\u00a0' : letra}
              </span>
            ))}
          </span>
        </>
      ) : (
        <>
          <Icon className={`h-4 w-4 text-pastel-accent ${active ? `sv-i-${item.id}` : ''}`} />
          {item.label}
        </>
      )}
    </button>
  );
}