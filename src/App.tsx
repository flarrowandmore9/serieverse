import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import Navbar from '@/components/Navbar';
import AuthModal from '@/components/AuthModal';
import InstallSheet from '@/components/InstallSheet';
import LegalNoticeModal from '@/components/LegalNoticeModal';
import ContactModal from '@/components/ContactModal';
import ShowDetailModal from '@/components/ShowDetailModal';
import AuthLinkHandler from '@/components/AuthLinkHandler';
import SearchModal from '@/components/SearchModal';
import ScrollToTopButton from '@/components/ScrollToTopButton';
import SignInPrompt from '@/components/SignInPrompt';
import { LoadingState } from '@/components/PageStates';
import { useAuth } from '@/context/AuthContext';
import { registerShowView } from '@/lib/catalog';
import CatalogView from '@/views/CatalogView';
import LibraryView from '@/views/LibraryView';
import AvisoActualizacion from '@/components/AvisoActualizacion';
import { SECCIONES, useDeslizarSecciones } from '@/hooks/useDeslizarSecciones';
import type { ViewId } from '@/lib/types';

const cargarSeccion = {
  account: () => import('@/views/AccountView'),
  admin: () => import('@/views/AdminView'),
  calendar: () => import('@/views/CalendarView'),
  news: () => import('@/components/NewsView'),
  platforms: () => import('@/views/PlatformsView'),
  suggestions: () => import('@/views/SuggestionsView'),
};
const AccountView = lazy(cargarSeccion.account);
const AdminView = lazy(cargarSeccion.admin);
const CalendarView = lazy(cargarSeccion.calendar);
const NewsView = lazy(cargarSeccion.news);
const PlatformsView = lazy(cargarSeccion.platforms);
const SuggestionsView = lazy(cargarSeccion.suggestions);

const VIEW_STORAGE_KEY = 'serieverse_active_view';
const VALID_VIEWS: ViewId[] = [...SECCIONES, 'account', 'admin'];

function getInitialView(): ViewId {
  if (typeof window === 'undefined') return 'catalog';
  try {
    const saved = window.localStorage.getItem(VIEW_STORAGE_KEY) as ViewId | null;
    if (saved && VALID_VIEWS.includes(saved)) {
      return saved;
    }
  } catch {
    // Ignorar errores de acceso a localStorage
  }
  return 'catalog';
}

export default function App() {
  const { session, isAdmin, loading } = useAuth();
  const [view, setView] = useState<ViewId>(() => getInitialView());
  // Hacia dónde entra la sección nueva: desde la derecha si está después en el menú.
  const [entrada, setEntrada] = useState('');
  const [selectedShowId, setSelectedShowId] = useState<number | null>(null);
  // Episodio por el que se abre la ficha cuando se llega desde un widget.
  const [vezFicha, setVezFicha] = useState(0);
  const [inicioFicha, setInicioFicha] = useState<{ temporada: number; episodio: number } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);

  // Los widgets del móvil abren una serie concreta a través de esta función.
  useEffect(() => {
    window.abrirSerieDesdeNativo = (showId: number, temporada?: number, episodio?: number) => {
      setInicioFicha(temporada && episodio ? { temporada, episodio } : null);
      setVezFicha((v) => v + 1);
      setSelectedShowId(showId);
      registerShowView(showId).catch(() => undefined);
    };
    const pendiente = new URLSearchParams(window.location.search).get('serie');
    if (pendiente && /^\d+$/.test(pendiente)) {
      const q = new URLSearchParams(window.location.search);
      const temporada = Number(q.get('temporada'));
      const episodio = Number(q.get('episodio'));
      if (temporada && episodio) setInicioFicha({ temporada, episodio });
      setSelectedShowId(Number(pendiente));
    }
    return () => {
      window.abrirSerieDesdeNativo = undefined;
    };
  }, []);

  // Los botones de los widgets (Mis Listas, Ver calendario) abren una sección.
  useEffect(() => {
    window.abrirVistaDesdeNativo = (v: string) => {
      // «Mi ritmo» abre las estadísticas, que están arriba en Mis Listas.
      const destino = v === 'estadisticas' ? 'library' : v;
      if (!VALID_VIEWS.includes(destino as ViewId)) return;
      setSelectedShowId(null);
      navigateRef.current(destino as ViewId);
      if (v !== 'estadisticas') return;
      let veces = 0;
      const t = window.setInterval(() => {
        const caja = document.querySelector('[data-estadisticas]');
        if (caja) caja.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (caja || ++veces > 40) window.clearInterval(t);
      }, 200);
    };
    const pendiente = window.__svVistaPendiente;
    if (pendiente) {
      window.__svVistaPendiente = undefined;
      window.abrirVistaDesdeNativo(pendiente);
    }
    return () => {
      window.abrirVistaDesdeNativo = undefined;
    };
  }, []);

  const openAuth = () => setAuthOpen(true);
  const closeAuth = () => setAuthOpen(false);
  const navigateRef = useRef<(next: ViewId) => void>(() => undefined);
  const navigate = (next: ViewId) => {
    if (next !== view) setEntrada(VALID_VIEWS.indexOf(next) > VALID_VIEWS.indexOf(view) ? 'v-der' : 'v-izq');
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Ignorar errores de escritura en localStorage
    }
    window.scrollTo({ top: 0 });
  };
  navigateRef.current = navigate;

  const principal = useRef<HTMLElement>(null);
  useDeslizarSecciones(principal, view, navigate);

  // Las demás secciones se descargan en un rato libre: al entrar en ellas ya no hay espera.
  useEffect(() => {
    const t = window.setTimeout(() => Object.values(cargarSeccion).forEach((f) => void f().catch(() => undefined)), 2500);
    return () => window.clearTimeout(t);
  }, []);

  const renderView = () => {
    const openShow = (showId: number) => {
      setInicioFicha(null);
      setSelectedShowId(showId);
      registerShowView(showId).catch(() => undefined);
    };
    if (loading) return <LoadingState label="Cargando SerieVerse..." />;

    switch (view) {
      case 'catalog':
        return <CatalogView onOpenShow={openShow} onRequireLogin={openAuth} />;
      case 'calendar':
        return <CalendarView onOpenShow={openShow} />;
      case 'news':
        return <NewsView onOpenShow={openShow} />;
      case 'platforms':
        return <PlatformsView onOpenShow={openShow} onRequireLogin={openAuth} />;
      case 'suggestions':
        return <SuggestionsView />;
      case 'library':
        return session ? (
          <LibraryView onOpenShow={openShow} />
        ) : (
          <SignInPrompt message="Inicia sesión para guardar series en tu lista y organizarlas en carpetas." onSignIn={openAuth} />
        );
      case 'account':
        return session ? (
          <AccountView />
        ) : (
          <SignInPrompt message="Inicia sesión para ver y editar tu cuenta." onSignIn={openAuth} />
        );
      case 'admin':
        return isAdmin ? (
          <AdminView onOpenShow={openShow} />
        ) : (
          <CatalogView onOpenShow={openShow} onRequireLogin={openAuth} />
        );
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-pastel-cream text-pastel-textPrimary dark:bg-pastel-creamDark dark:text-pastel-textPrimaryDark">
      <Navbar view={view} onNavigate={navigate} onOpenAuth={openAuth} onOpenInstall={() => setInstallOpen(true)} onOpenSearch={() => setSearchOpen(true)} />

      <main ref={principal} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8" style={{ overflowX: 'clip' }}>
        <AvisoActualizacion />
        <div key={view} className={entrada}>
          <Suspense fallback={<LoadingState label="Cargando..." />}>{renderView()}</Suspense>
        </div>
      </main>

      <footer className="mt-12 border-t border-slate-200/80 bg-white py-8 text-center transition-colors dark:border-slate-800/80 dark:bg-slate-950">
        <p className="text-sm font-extrabold text-slate-900 dark:text-white">SerieVerse</p>
        <p className="mt-1 text-xs text-slate-500">
          Creada por <strong className="font-bold text-pastel-accent">Flarrow & More</strong> · Datos de TVMaze y TMDB (The Movie db), actualizados cada día
        </p>
        <button
          type="button"
          onClick={() => setLegalOpen(true)}
          className="mt-3 text-xs font-semibold text-slate-500 underline-offset-4 transition hover:text-pastel-accent hover:underline"
        >
          Aviso legal
        </button>
        <span className="mx-1 text-slate-300">·</span>
        <button
          type="button"
          onClick={() => setContactOpen(true)}
          className="text-xs font-semibold text-slate-500 underline-offset-4 transition hover:text-pastel-accent hover:underline"
        >
          Contacto
        </button>
      </footer>

      {searchOpen && (
        <SearchModal
          onClose={() => setSearchOpen(false)}
          onSelect={(showId) => {
            setSearchOpen(false);
            setInicioFicha(null);
            setSelectedShowId(showId);
          }}
        />
      )}
      {selectedShowId !== null && (
        <ShowDetailModal
          key={`${selectedShowId}-${vezFicha}`}
          showId={selectedShowId}
          inicio={inicioFicha}
          onClose={() => setSelectedShowId(null)}
          onRequireLogin={openAuth}
          onOpenShow={(id) => {
            setInicioFicha(null);
            setSelectedShowId(id);
            registerShowView(id).catch(() => undefined);
          }}
        />
      )}
      {authOpen && <AuthModal onClose={closeAuth} />}
      <AuthLinkHandler />
      {installOpen && <InstallSheet onClose={() => setInstallOpen(false)} />}
      {legalOpen && <LegalNoticeModal onClose={() => setLegalOpen(false)} />}
      {contactOpen && <ContactModal onClose={() => setContactOpen(false)} />}
      <ScrollToTopButton />
    </div>
  );
}