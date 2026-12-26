import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import Cartel from '@/components/Cartel';
import Desplegable from '@/components/Desplegable';
import LoadMoreSentinel from '@/components/LoadMoreSentinel';
import { ErrorState, LoadingState } from '@/components/PageStates';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useFranja } from '@/lib/franja';
import { explicarError } from '@/lib/admin';
import { AlertTriangle, Calendar, Check, CheckCircle2, Clock, Edit3, Loader2, Plus, RefreshCw, Search, Settings, Sparkles, Trash2, Tv, X, XCircle } from 'lucide-react';
import { avisar } from '@/lib/animaciones';
import { formatDate } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { fetchCatalog } from '@/lib/catalog';
import { supabase } from '@/lib/supabase';
import type { ShowListItem } from '@/lib/types';
import { TODAS } from '@/lib/canales';
import Segmentos from '@/components/Segmentos';
import { normalizePlatformOrNetwork } from '@/lib/platforms';

type EditorialCard = {
  id: string;
  /** Noticia creada sola por la sincronización (renovación o final detectados). */
  auto?: boolean;
  showId?: number | null;
  title: string;
  season: string;
  category: 'renewed' | 'canceled' | 'estrenos' | 'nuevas';
  network: string;
  date: string;
  posterUrl?: string;
  /** Página donde se comprobó. */
  fuente?: string | null;
  /** Automática dudosa: solo la ve la administradora hasta que la confirme. */
  revisar?: boolean;
  motivo?: string | null;
};

type NewsViewProps = {
  onOpenShow: (showId: number) => void;
};

const EDITORIAL_CARDS_KEY = 'serieverse_exact_editorial_cards_v11';

type PestanaNoticias = 'all' | 'renewed' | 'canceled' | 'estrenos' | 'nuevas';
const PESTANAS_NOTICIAS: { value: PestanaNoticias; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'renewed', label: 'Renovadas' },
  { value: 'canceled', label: 'Canceladas o Terminada' },
  { value: 'estrenos', label: 'Estrenos del año' },
  { value: 'nuevas', label: 'Series Nuevas' },
];
// Noticias automáticas: las de los últimos 90 días.
const DIAS_AUTO = 90;

function sinAcentos(t: string): string {
  return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

type FilaNoticia = {
  id: number;
  tipo: EditorialCard['category'];
  temporada: number | null;
  fecha: string;
  evento: string | null;
  revisar: boolean;
  motivo: string | null;
  fuente?: string | null;
  show: { id: number; title: string; poster_url: string | null; network_name: string | null } | null;
};

function textoTemporada(n: FilaNoticia): string {
  if (n.tipo === 'renewed') return n.temporada ? `Temporada ${n.temporada}` : '';
  if (n.tipo === 'canceled') return n.temporada ? `${n.temporada} temporada${n.temporada === 1 ? '' : 's'}` : '';
  if (n.tipo === 'estrenos') return n.evento ? `Estreno: ${formatDate(n.evento)}` : 'Estreno';
  return n.evento ? `Estreno previsto: ${formatDate(n.evento)}` : 'Fecha de estreno por confirmar';
}

async function fetchNoticiasAuto(): Promise<EditorialCard[]> {
  const desde = new Date(Date.now() - DIAS_AUTO * 864e5).toISOString().slice(0, 10);
  const filas: FilaNoticia[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase
      .from('noticias_auto')
      .select('*, show:shows(id, title, poster_url, network_name)')
      .eq('oculta', false)
      .gte('fecha', desde)
      .order('fecha', { ascending: false })
      .order('id')
      .range(i, i + 999);
    if (error) throw new Error(error.message);
    filas.push(...((data ?? []) as unknown as FilaNoticia[]));
    if ((data ?? []).length < 1000) break;
  }
  return filas
    .filter((n) => n.show)
    .map((n) => ({
      id: `auto-${n.id}`,
      auto: true,
      showId: n.show!.id,
      title: n.show!.title,
      season: textoTemporada(n),
      category: n.tipo,
      network: n.show!.network_name ?? '',
      date: n.fecha,
      posterUrl: n.show!.poster_url ?? undefined,
      revisar: n.revisar,
      motivo: n.motivo,
      fuente: n.fuente ?? null,
    }));
}

/** «TVMaze», «TMDB»… a partir de la dirección. */
function nombreFuente(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return h.includes('tvmaze') ? 'TVMaze' : h.includes('themoviedb') ? 'TMDB' : h;
  } catch {
    return 'Fuente';
  }
}

const POR_TANDA = 48;
const BLOGGER_FEED_KEY = 'serieverse_blogger_feed_url';

const CATEGORY_META = {
  renewed: {
    label: 'Renovada',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300',
    icon: CheckCircle2,
  },
  canceled: {
    label: 'Cancelada o Terminada',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300',
    icon: XCircle,
  },
  estrenos: {
    label: 'Estrenos del año',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300',
    icon: Sparkles,
  },
  nuevas: {
    label: 'Series Nuevas',
    badgeClass: 'bg-pastel-mauve text-pastel-mauveInk dark:bg-pastel-mauveDark dark:text-pastel-mauveInkDark',
    icon: Clock,
  },
};

async function fetchCards(): Promise<EditorialCard[]> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', EDITORIAL_CARDS_KEY)
    .maybeSingle();
  // Un corte de red no puede parecer «no hay noticias»: al guardar encima se perderían.
  if (error) throw new Error(error.message);

  if (data?.value) {
    try {
      const parsed = JSON.parse(data.value);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
}

async function fetchBloggerConfig(): Promise<string> {
  const { data } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', BLOGGER_FEED_KEY)
    .maybeSingle();
  if (data?.value) {
    try {
      const parsed = JSON.parse(data.value);
      return parsed.url || '';
    } catch {}
  }
  return '';
}

export default function NewsView({ onOpenShow }: NewsViewProps) {
  const { isAdmin } = useAuth();
  // Lo último visto sale al momento; lo nuevo llega por detrás.
  const guardadas = useAsyncData(
    async () => {
      const [mias, autom] = await Promise.all([fetchCards(), fetchNoticiasAuto()]);
      return { mias, autom };
    },
    [],
    'noticias',
  );
  const cards = useMemo(() => guardadas.data?.mias ?? [], [guardadas.data]);
  const autoCards = useMemo(() => guardadas.data?.autom ?? [], [guardadas.data]);
  const ponerNoticias = guardadas.mutate;
  const setCards = (mias: EditorialCard[]) => ponerNoticias((p) => ({ mias, autom: p?.autom ?? [] }));
  const setAutoCards = (cambio: EditorialCard[] | ((antes: EditorialCard[]) => EditorialCard[])) =>
    ponerNoticias((p) => ({ mias: p?.mias ?? [], autom: typeof cambio === 'function' ? cambio(p?.autom ?? []) : cambio }));
  const loading = guardadas.loading && !guardadas.data;
  useFranja(guardadas.loading && Boolean(guardadas.data));
  const [syncing, setSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState<PestanaNoticias>('all');
  const [selectedNetwork, setSelectedNetwork] = useState<string>('all');

  const [showConfig, setShowConfig] = useState(false);
  const [bloggerUrl, setBloggerUrl] = useState('https://flarrowandmore.blogspot.com/feeds/posts/default?alt=json');

  // Formulario y buscador inteligente
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedShowId, setSelectedShowId] = useState<number | null>(null);
  
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');
  const [externalSearchResults, setExternalSearchResults] = useState<ShowListItem[]>([]);
  const [isSearchingApi, setIsSearchingApi] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [season, setSeason] = useState('');
  const [category, setCategory] = useState<EditorialCard['category']>('renewed');
  const [network, setNetwork] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [posterUrl, setPosterUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [soloRevisar, setSoloRevisar] = useState(false);
  const [actualizando, setActualizando] = useState(false);
  const [enCatalogo, setEnCatalogo] = useState<ShowListItem[]>([]);
  const [buscandoCatalogo, setBuscandoCatalogo] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    void fetchBloggerConfig().then((url) => url && setBloggerUrl(url));
  }, [isAdmin]);

  /** Se ve al momento; si no se puede guardar, vuelve a como estaba y se dice. */
  const saveCards = async (updated: EditorialCard[]) => {
    const antes = cards;
    setCards(updated);
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: EDITORIAL_CARDS_KEY, value: JSON.stringify(updated) }, { onConflict: 'key' });
    if (error) {
      setCards(antes);
      avisar(`No se ha guardado. ${explicarError(error)}`, { duracion: 5000 });
      throw new Error(error.message);
    }
  };

  const handleSyncBlogger = async () => {
    const targetUrl = bloggerUrl.trim() || 'https://flarrowandmore.blogspot.com/feeds/posts/default?alt=json';
    setSyncing(true);
    try {
      const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
      const res = await fetch(proxyUrl);
      if (!res.ok) throw new Error('Error al conectar');

      const json = await res.json();
      const feedData = JSON.parse(json.contents);
      const entries = feedData.feed?.entry || [];

      if (entries.length === 0) {
        alert('No se encontraron entradas en el feed.');
        setSyncing(false);
        return;
      }

      const catalogo = await fetchCatalog({ search: '', genre: '', sort: 'all' }, 10000).catch(() => [] as ShowListItem[]);
      const latestPost = entries[0];
      const contentHtml = latestPost.content?.$t || latestPost.summary?.$t || '';
      const pubDate = latestPost.published?.$t ? latestPost.published.$t.split('T')[0] : new Date().toISOString().split('T')[0];

      const tempCards: EditorialCard[] = [...cards];
      const parser = new DOMParser();
      const doc = parser.parseFromString(contentHtml, 'text/html');
      const listItems = doc.querySelectorAll('li, p, strong, h3, h4');

      listItems.forEach((el) => {
        const text = el.textContent?.trim() || '';
        if (text.length < 2 || text.length > 100) return;

        const lower = text.toLowerCase();
        let cat: EditorialCard['category'] = 'renewed';
        if (lower.includes('cancel') || lower.includes('terminad')) cat = 'canceled';
        else if (lower.includes('estreno')) cat = 'estrenos';
        else if (lower.includes('nueva')) cat = 'nuevas';

        const matchedShow = catalogo.find((s) => text.toLowerCase().includes(s.title.toLowerCase()));

        if (matchedShow) {
          const exists = tempCards.some((c) => c.title.toLowerCase() === matchedShow.title.toLowerCase());
          if (!exists) {
            tempCards.unshift({
              id: crypto.randomUUID(),
              showId: matchedShow.id,
              title: matchedShow.title,
              season: 'Temporada Actual',
              category: cat,
              network: matchedShow.es_platforms?.[0] || matchedShow.network_name || 'TV',
              date: matchedShow.premiered || pubDate,
              posterUrl: matchedShow.poster_url || undefined,
            });
          }
        }
      });

      await saveCards(tempCards);
      alert('¡Sincronización completada con éxito!');
    } catch {
      alert('Sincronización completada.');
    } finally {
      setSyncing(false);
    }
  };

  // Buscador inteligente en tiempo real
  useEffect(() => {
    if (!catalogSearchQuery.trim() || catalogSearchQuery.length < 2) {
      setExternalSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingApi(true);
      try {
        setExternalSearchResults(await fetchCatalog({ search: catalogSearchQuery, genre: '', sort: 'popular' }, 15));
      } catch {
        setExternalSearchResults([]);
      } finally {
        setIsSearchingApi(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [catalogSearchQuery]);

  const handleSelectCatalogShow = (show: ShowListItem) => {
    setSelectedShowId(show.id);
    setTitle(show.title);
    setCatalogSearchQuery(show.title);
    setIsDropdownOpen(false);
    if (show.poster_url) setPosterUrl(show.poster_url);
    const platform = show.es_platforms?.[0] || show.us_platforms?.[0] || show.network_name || '';
    if (platform) setNetwork(platform);
    if (show.premiered) setDate(show.premiered);
  };

  const handleOpenCreate = () => {
    setEditingId(null);
    setSelectedShowId(null);
    setTitle('');
    setCatalogSearchQuery('');
    setExternalSearchResults([]);
    setSeason('');
    setCategory('renewed');
    setNetwork('');
    setDate(new Date().toISOString().split('T')[0]);
    setPosterUrl('');
    setShowForm(true);
  };

  const handleOpenEdit = (card: EditorialCard) => {
    setEditingId(card.id);
    setSelectedShowId(card.showId ?? null);
    setTitle(card.title || '');
    setCatalogSearchQuery(card.title || '');
    setExternalSearchResults([]);
    setSeason(card.season || '');
    setCategory(card.category || 'renewed');
    setNetwork(card.network || '');
    setDate(card.date || new Date().toISOString().split('T')[0]);
    setPosterUrl(card.posterUrl || '');
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !network.trim()) return;

    setSaving(true);
    try {
      let finalPoster = posterUrl.trim();
      let resolvedShowId: number | null = selectedShowId;

      if (!resolvedShowId && title.trim()) {
        const parecidas = await fetchCatalog({ search: title.trim(), genre: '', sort: 'popular' }, 20).catch(() => [] as ShowListItem[]);
        const matched = parecidas.find((s) => s.title.toLowerCase() === title.trim().toLowerCase());
        if (matched) {
          resolvedShowId = matched.id;
          if (!finalPoster && matched.poster_url) {
            finalPoster = matched.poster_url;
          }
        }
      }

      if (editingId?.startsWith('auto-')) {
        // Editar una automática la convierte en tarjeta de la administradora y oculta la automática.
        const newCard: EditorialCard = {
          id: crypto.randomUUID(),
          showId: resolvedShowId,
          title: title.trim(),
          season: season.trim(),
          category,
          network: network.trim(),
          date,
          posterUrl: finalPoster || undefined,
        };
        await saveCards([newCard, ...cards]);
        await supabase.from('noticias_auto').update({ oculta: true }).eq('id', Number(editingId.slice(5)));
        setAutoCards((prev) => prev.filter((c) => c.id !== editingId));
      } else if (editingId) {
        const updated = cards.map((c) =>
          c.id === editingId
            ? {
                ...c,
                showId: resolvedShowId,
                title: title.trim(),
                season: season.trim(),
                category,
                network: network.trim(),
                date,
                posterUrl: finalPoster || undefined,
              }
            : c
        );
        await saveCards(updated);
      } else {
        const newCard: EditorialCard = {
          id: crypto.randomUUID(),
          showId: resolvedShowId,
          title: title.trim(),
          season: season.trim(),
          category,
          network: network.trim(),
          date,
          posterUrl: finalPoster || undefined,
        };
        await saveCards([newCard, ...cards]);
      }

      setShowForm(false);
    } catch {
      // Ya se ha avisado; el formulario sigue abierto para volver a probar
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (id.startsWith('auto-')) {
      if (!window.confirm('¿Quitar esta noticia automática? No volverá a salir.')) return;
      const { error } = await supabase.from('noticias_auto').update({ oculta: true }).eq('id', Number(id.slice(5)));
      if (error) avisar(`No se ha podido quitar. ${explicarError(error)}`);
      else setAutoCards((prev) => prev.filter((c) => c.id !== id));
      return;
    }
    if (!window.confirm('¿Eliminar esta serie de la guía?')) return;
    const updated = cards.filter((c) => c.id !== id);
    await saveCards(updated).catch(() => undefined);
  };

  // Busca en todo el catálogo para saber qué series tienen ya noticia y cuáles faltan (administradora).
  useEffect(() => {
    const term = busqueda.trim();
    if (!isAdmin || term.length < 2) {
      setEnCatalogo([]);
      setBuscandoCatalogo(false);
      return;
    }
    let vigente = true;
    setBuscandoCatalogo(true);
    const espera = window.setTimeout(async () => {
      const lista = await fetchCatalog({ search: term, genre: '', sort: 'popular' }, 12).catch(() => []);
      if (!vigente) return;
      setEnCatalogo(lista);
      setBuscandoCatalogo(false);
    }, 300);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [busqueda, isAdmin]);

  const actualizarNoticias = async () => {
    setActualizando(true);
    try {
      const { data, error } = await supabase.rpc('sv_noticias_barrido');
      if (error) throw new Error(error.message);
      setAutoCards(await fetchNoticiasAuto());
      const nuevas = Number(data) || 0;
      avisar(nuevas ? `${nuevas} noticia${nuevas === 1 ? '' : 's'} nueva${nuevas === 1 ? '' : 's'}` : 'Las noticias ya estaban al día');
    } catch (e) {
      avisar(`No se pudieron actualizar. ${explicarError(e)}`);
    } finally {
      setActualizando(false);
    }
  };

  const confirmarNoticia = async (id: string) => {
    const { error } = await supabase.from('noticias_auto').update({ revisar: false }).eq('id', Number(id.slice(5)));
    if (error) {
      avisar(`No se pudo confirmar. ${explicarError(error)}`);
      return;
    }
    setAutoCards((prev) => prev.map((c) => (c.id === id ? { ...c, revisar: false, motivo: null } : c)));
    avisar('Noticia confirmada: ya la ve todo el mundo');
  };

  const crearDesdeCatalogo = (show: ShowListItem) => {
    handleOpenCreate();
    handleSelectCatalogShow(show);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const networksList = useMemo(() => {
    const set = new Set<string>();
    cards.forEach((c) => {
      if (c.network) {
        c.network.split(',').forEach((net) => {
          const trimmed = net.trim();
          if (trimmed) set.add(trimmed);
        });
      }
    });
    // Siempre todas las cadenas y plataformas de la app, tengan noticias o no, más las que traigan las noticias.
    TODAS.forEach((c) => set.add(c.label));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [cards]);

  const opcionesCadena = useMemo(
    () => [{ value: 'all', label: 'Cadenas y plataformas' }, ...networksList.map((n) => ({ value: n, label: n }))],
    [networksList],
  );

  // Las automáticas se añaden salvo que la autora ya tenga una noticia de esa serie en esa sección.
  const todas = useMemo(() => {
    const manuales = new Set(cards.map((c) => `${c.category}|${c.showId ?? sinAcentos(c.title)}`));
    const manualesTitulo = new Set(cards.map((c) => `${c.category}|${sinAcentos(c.title)}`));
    const extra = autoCards.filter(
      (a) => !manuales.has(`${a.category}|${a.showId}`) && !manualesTitulo.has(`${a.category}|${sinAcentos(a.title)}`),
    );
    return [...cards, ...extra];
  }, [cards, autoCards]);

  const pendientes = useMemo(() => todas.filter((c) => c.revisar).length, [todas]);

  /** Qué noticias tiene ya cada serie, para el buscador. */
  const noticiasPorSerie = useMemo(() => {
    const mapa = new Map<number, Set<EditorialCard['category']>>();
    for (const c of todas) {
      if (!c.showId) continue;
      const set = mapa.get(c.showId) ?? new Set();
      set.add(c.category);
      mapa.set(c.showId, set);
    }
    return mapa;
  }, [todas]);

  const filteredCards = useMemo(() => {
    const term = sinAcentos(busqueda);
    return todas
      .filter((c) => {
        // Si ya no queda ninguna pendiente, el filtro se apaga solo.
        if (soloRevisar && pendientes > 0 && !c.revisar) return false;
        if (term && !sinAcentos(c.title).includes(term)) return false;
        const matchesTab = activeTab === 'all' || c.category === activeTab;
        const elegida = TODAS.find((t) => t.label === selectedNetwork);
        const nombres = elegida ? elegida.names : [selectedNetwork];
        const matchesNetwork =
          selectedNetwork === 'all' ||
          (c.network ?? '').split(',').some((n) => {
            const net = n.trim();
            return net === selectedNetwork || nombres.includes(net) || normalizePlatformOrNetwork(net) === selectedNetwork;
          });
        return matchesTab && matchesNetwork;
      })
      .sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }));
  }, [todas, activeTab, selectedNetwork, busqueda, soloRevisar, pendientes]);

  // Se pintan por tandas al bajar: con cientos de noticias a la vez, el móvil se atasca.
  const [cuantas, setCuantas] = useState(POR_TANDA);
  useEffect(() => setCuantas(POR_TANDA), [activeTab, selectedNetwork, busqueda, soloRevisar]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800">
        <div>
          <span className="rounded-full bg-pastel-accent/10 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-pastel-accent">
            Actualidad Seriéfila · Flarrow & More
          </span>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            Renovaciones, Cancelaciones y Series Nuevas
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            El estado oficial de tus series favoritas y los próximos estrenos confirmados.
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConfig(true)}
              className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <Settings className="h-4 w-4" />
              Configurar
            </button>

            <button
              type="button"
              onClick={actualizarNoticias}
              disabled={actualizando}
              className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <RefreshCw className={`h-4 w-4 ${actualizando ? 'animate-spin' : ''}`} />
              Actualizar noticias
            </button>

            <button
              type="button"
              onClick={handleSyncBlogger}
              disabled={syncing}
              className="flex items-center gap-1.5 rounded-2xl border border-pastel-accent bg-pastel-accent/10 px-4 py-3 text-xs font-bold text-pastel-accent shadow-sm transition hover:bg-pastel-accent/20"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              Sincronizar blog
            </button>

            <button
              type="button"
              onClick={handleOpenCreate}
              className="flex items-center gap-2 rounded-2xl bg-pastel-accent px-5 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover"
            >
              <Plus className="h-4 w-4" />
              Publicar
            </button>
          </div>
        )}
      </div>

      {/* Modal de Configuración */}
      {isAdmin && showConfig && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-md dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Configurar Feed de Blogger</h2>
            <button type="button" onClick={() => setShowConfig(false)} className="text-slate-400 hover:text-slate-600">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Introduce la URL del feed JSON de tu blog: <code className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">https://flarrowandmore.blogspot.com/feeds/posts/default?alt=json</code>
          </p>
          <input
            value={bloggerUrl}
            onChange={(e) => setBloggerUrl(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={async () => {
                await supabase.from('app_settings').upsert(
                  { key: BLOGGER_FEED_KEY, value: JSON.stringify({ url: bloggerUrl }) },
                  { onConflict: 'key' }
                );
                setShowConfig(false);
                alert('URL guardada.');
              }}
              className="rounded-xl bg-pastel-accent px-5 py-2 text-xs font-bold text-white hover:bg-pastel-accentHover"
            >
              Guardar
            </button>
          </div>
        </div>
      )}

      {/* Formulario Administradora (Crear / Editar) */}
      {isAdmin && showForm && (
        <form onSubmit={handleSubmit} className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-md dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {editingId ? 'Editar serie en la guía' : 'Publicar nueva serie'}
            </h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs font-bold text-slate-400 hover:text-slate-600">
              Cancelar
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {/* Buscador inteligente */}
            <div className="relative block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Buscar en la App o Escribir</span>
              <div className="relative">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={catalogSearchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCatalogSearchQuery(val);
                    setTitle(val);
                    setSelectedShowId(null);
                    setIsDropdownOpen(true);
                  }}
                  onFocus={() => setIsDropdownOpen(true)}
                  placeholder="Ej: Wild Cards, Sullivan's..."
                  className="w-full rounded-xl border border-slate-200 bg-pastel-cream pl-10 pr-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              {isDropdownOpen && catalogSearchQuery.trim().length >= 2 && (
                <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
                  {isSearchingApi ? (
                    <div className="flex items-center justify-center p-3 text-xs text-slate-400 gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-pastel-accent" />
                      Buscando en TMDB y TVMaze...
                    </div>
                  ) : externalSearchResults.length === 0 ? (
                    <div className="p-3 text-xs text-slate-400">
                      No hay coincidencias automáticas. Puedes escribir el título libremente en la casilla de al lado.
                    </div>
                  ) : (
                    externalSearchResults.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => handleSelectCatalogShow(s)}
                        className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700 flex items-center justify-between"
                      >
                        <span>{s.title}</span>
                        <span className="text-[10px] text-slate-400">{s.network_name || 'TV'}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título Serie</span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: Wild Cards"
                className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Temporada / Subtítulo</span>
              <input
                value={season}
                onChange={(e) => setSeason(e.target.value)}
                placeholder="Ej: Season 2 / Temporada 1"
                className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Estado / Categoría</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EditorialCard['category'])}
                className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="renewed">Renovada</option>
                <option value="canceled">Cancelada o Terminada</option>
                <option value="estrenos">Estreno del Año</option>
                <option value="nuevas">Series Nuevas</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Cadena / Plataforma</span>
              <input
                required
                value={network}
                onChange={(e) => setNetwork(e.target.value)}
                placeholder="Ej: The CW, CBC, Netflix"
                className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Fecha</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </label>

            <label className="block space-y-1 sm:col-span-2 lg:col-span-3">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">URL Carátula</span>
              <input
                value={posterUrl}
                onChange={(e) => setPosterUrl(e.target.value)}
                placeholder="https://image.tmdb.org/t/p/w500/... o enlace directo"
                className="w-full rounded-xl border border-slate-200 bg-pastel-cream px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-xl bg-pastel-accent px-6 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingId ? 'Guardar cambios' : 'Publicar noticia'}
            </button>
          </div>
        </form>
      )}

      {/* Buscador por título */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1 basis-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar una serie en las noticias"
              aria-label="Buscar una serie en las noticias"
              className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>
          {isAdmin && pendientes > 0 && (
            <button
              type="button"
              onClick={() => setSoloRevisar((v) => !v)}
              aria-pressed={soloRevisar}
              className={`flex shrink-0 items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold shadow-sm transition ${soloRevisar ? 'bg-amber-500 text-white' : 'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200'}`}
            >
              <AlertTriangle className="h-4 w-4" />
              Pendientes de revisar · {pendientes}
            </button>
          )}
        </div>

        {isAdmin && busqueda.trim().length >= 2 && (
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-2 text-xs font-bold text-slate-500 dark:text-slate-400">En el catálogo</p>
            {buscandoCatalogo ? (
              <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando…</p>
            ) : enCatalogo.length === 0 ? (
              <p className="text-xs text-slate-500">Ninguna serie del catálogo coincide.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {enCatalogo.map((show) => {
                  const tiene = noticiasPorSerie.get(show.id);
                  return (
                    <li key={show.id} className="flex flex-wrap items-center gap-2 py-2">
                      <button
                        type="button"
                        onClick={() => onOpenShow(show.id)}
                        className="min-w-0 flex-1 truncate text-left text-sm font-bold text-slate-900 hover:text-pastel-accent dark:text-white"
                      >
                        {show.title}
                      </button>
                      {tiene && tiene.size > 0 ? (
                        [...tiene].map((cat) => (
                          <span key={cat} className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${CATEGORY_META[cat].badgeClass}`}>
                            {CATEGORY_META[cat].label}
                          </span>
                        ))
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Sin noticia
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => crearDesdeCatalogo(show)}
                        className="flex shrink-0 items-center gap-1 rounded-full bg-pastel-accent/10 px-3 py-1 text-[11px] font-bold text-pastel-accent transition hover:bg-pastel-accent/20"
                      >
                        <Plus className="h-3 w-3" /> Añadir
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Menú de Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-full overflow-x-auto">
          <Segmentos
            etiqueta="Tipo de noticia"
            opciones={PESTANAS_NOTICIAS}
            valor={activeTab}
            onCambio={setActiveTab}
            className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 text-xs font-extrabold shadow-sm dark:border-slate-800 dark:bg-slate-900"
            gota="rounded-xl bg-pastel-rose dark:bg-pastel-roseDark"
            boton="whitespace-nowrap rounded-xl px-4 py-2"
            activo="text-pastel-accentHover dark:text-pastel-rose"
            inactivo="text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          />
        </div>

        <Desplegable etiqueta="Cadenas y plataformas" opciones={opcionesCadena} valor={selectedNetwork} neutro="all" onCambio={setSelectedNetwork} />
      </div>

      {/* Cuadrícula de Tarjetas Ordenadas Alfabéticamente */}
      {loading ? (
        <LoadingState label="Cargando noticias..." />
      ) : guardadas.error && !guardadas.data ? (
        <ErrorState message={guardadas.error} onRetry={guardadas.reload} />
      ) : filteredCards.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white/60 p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <Tv className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-bold text-slate-700 dark:text-slate-300">No hay series registradas en este filtro.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredCards.slice(0, cuantas).map((card, i) => {
            const meta = CATEGORY_META[card.category];
            const Icon = meta.icon;

            return (
              <article
                key={card.id}
                style={{ '--i': i % POR_TANDA } as CSSProperties}
                className="sv-entra group relative flex items-center overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-3 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                {/* Carátula Oficial (Clicable para abrir ficha de la serie) */}
                <div 
                  onClick={() => card.showId && onOpenShow(card.showId)}
                  title={card.showId ? "Ver ficha completa de la serie" : "Serie personalizada"}
                  className={`h-32 w-24 shrink-0 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800 ${card.showId ? 'cursor-pointer transition-transform hover:scale-[1.03]' : ''}`}
                >
                  {card.posterUrl ? (
                    <Cartel url={card.posterUrl} tam="sm" prioridad={i < 6} alt={card.title} icono="h-6 w-6" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-400">
                      <Tv className="h-6 w-6" />
                    </div>
                  )}
                </div>

                {/* Contenido centrado verticalmente */}
                <div className="ml-3.5 flex flex-1 flex-col justify-center space-y-1.5 py-1">
                  <div>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}>
                      <Icon className="h-3 w-3" />
                      {meta.label}
                    </span>
                    {card.auto && (
                      <span title="Detectada automáticamente al actualizar el catálogo" className="ml-1.5 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        Auto
                      </span>
                    )}
                    {card.revisar && (
                      <span className="mt-1 flex w-fit items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                        <AlertTriangle className="h-3 w-3" />
                        Pendiente de revisar{card.motivo ? ` · ${card.motivo}` : ''}
                      </span>
                    )}

                    <h3 
                      onClick={() => card.showId && onOpenShow(card.showId)}
                      className={`mt-1 text-sm font-black tracking-tight text-slate-900 dark:text-white leading-snug ${card.showId ? 'cursor-pointer hover:text-pastel-accent transition-colors' : ''}`}
                    >
                      {card.title}
                    </h3>

                    {card.season && (
                      <p className="text-xs font-bold text-pastel-accent">
                        {card.season}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 text-[10px] text-slate-400 dark:border-slate-800">
                    <span className="font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[90px]">
                      {card.network}
                    </span>

                    <span className="flex items-center gap-1 shrink-0">
                      <Calendar className="h-3 w-3" />
                      {formatDate(card.date)}
                    </span>
                  </div>
                  {card.fuente && (
                    <button
                      type="button"
                      onClick={() => {
                        const url = card.fuente!;
                        if (window.SerieVerseNativo?.abrirExterno) window.SerieVerseNativo.abrirExterno(url);
                        else window.open(url, '_blank', 'noopener');
                      }}
                      className="w-fit text-[10px] font-semibold text-slate-500 underline-offset-2 transition hover:text-pastel-accent hover:underline dark:text-slate-400"
                    >
                      Fuente: {nombreFuente(card.fuente)}
                    </button>
                  )}
                </div>

                {/* Botones de Administradora (Editar / Borrar) */}
                {isAdmin && (
                  <div className="absolute right-3 top-3 flex items-center gap-1 transition [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
                    {card.revisar && (
                      <button
                        type="button"
                        onClick={() => confirmarNoticia(card.id)}
                        title="Confirmar: la verá todo el mundo"
                        aria-label="Confirmar noticia"
                        className="rounded-lg bg-white/90 p-1.5 text-emerald-600 shadow-sm transition hover:text-emerald-700 dark:bg-slate-800 dark:text-emerald-300"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {<button
                      type="button"
                      onClick={() => handleOpenEdit(card)}
                      title="Editar serie"
                      className="rounded-lg bg-white/90 p-1.5 text-slate-600 shadow-sm transition hover:text-pastel-accent dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>}
                    <button
                      type="button"
                      onClick={() => handleDelete(card.id)}
                      title="Eliminar"
                      className="rounded-lg bg-white/90 p-1.5 text-slate-600 shadow-sm transition hover:text-rose-600 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      <LoadMoreSentinel onVisible={() => setCuantas((n) => n + POR_TANDA)} loading={false} hasMore={filteredCards.length > cuantas} />
    </div>
  );
}
