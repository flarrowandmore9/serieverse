import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, Pause, Play, X } from 'lucide-react';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate, toIsoDate } from '@/lib/format';
import Cartel from '@/components/Cartel';
import Cuenta from '@/components/Cuenta';
import { fetchSeguir, fetchStats, onWatchedChange, setEstadoSeguir, setWatched } from '@/lib/watched';
import { useMarcaDeslizante } from '@/hooks/useMarcaDeslizante';
import { avisar, vibrar } from '@/lib/animaciones';
import type { EstadoSeguir, SeguirItem } from '@/lib/types';

// Cerrado por defecto: con muchas series ocupa una sola línea. Se recuerda en este dispositivo.
const CLAVE_ABIERTO = 'serieverse_seguir_viendo_abierto';
const CARTELES = 5;

function leerAbierto(): boolean {
  try {
    return localStorage.getItem(CLAVE_ABIERTO) === '1';
  } catch {
    return false;
  }
}

type ContinueWatchingProps = {
  onOpenShow: (showId: number) => void;
};

/** Fila que se arrastra hacia la derecha para marcar el siguiente episodio como visto. */
function FilaDeslizable({ activa, brilla, onMarcar, children, className, style }: { activa: boolean; brilla: boolean; onMarcar: () => void; children: ReactNode; className: string; style?: CSSProperties }) {
  const caja = useRef<HTMLLIElement>(null);
  const cara = useRef<HTMLDivElement>(null);
  const marcar = useRef(onMarcar);
  marcar.current = onMarcar;
  useEffect(() => {
    const li = caja.current;
    const c = cara.current;
    if (!li || !c || !activa) return;
    let t: { x: number; y: number; d: number; dentro: boolean; fuera: boolean } | null = null;
    const UMBRAL = 90;
    const inicio = (e: TouchEvent) => {
      t = { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0, dentro: false, fuera: false };
    };
    const mueve = (e: TouchEvent) => {
      if (!t || t.fuera) return;
      const dx = e.touches[0].clientX - t.x;
      const dy = e.touches[0].clientY - t.y;
      if (!t.dentro) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          t.fuera = true;
          return;
        }
        if (dx < 12) return;
        t.dentro = true;
        li.classList.add('tira');
      }
      if (e.cancelable) e.preventDefault();
      t.d = Math.max(0, dx);
      c.style.transform = `translateX(${t.d < UMBRAL ? t.d : UMBRAL + (t.d - UMBRAL) * 0.35}px)`;
      const listo = t.d > UMBRAL;
      if (listo !== li.classList.contains('listo')) {
        li.classList.toggle('listo', listo);
        if (listo) vibrar();
      }
    };
    const fin = () => {
      if (!t) return;
      const hecho = t.dentro && t.d > UMBRAL;
      t = null;
      li.classList.remove('tira', 'listo');
      c.style.transform = '';
      if (hecho) marcar.current();
    };
    li.addEventListener('touchstart', inicio, { passive: true });
    li.addEventListener('touchmove', mueve, { passive: false });
    li.addEventListener('touchend', fin);
    li.addEventListener('touchcancel', fin);
    return () => {
      li.removeEventListener('touchstart', inicio);
      li.removeEventListener('touchmove', mueve);
      li.removeEventListener('touchend', fin);
      li.removeEventListener('touchcancel', fin);
    };
  }, [activa]);
  return (
    <li ref={caja} style={style} className={`sv-desliza ${className}`}>
      {activa && (
        <span className="sv-fondo" aria-hidden="true">
          <Check className="h-5 w-5" strokeWidth={3} />
          Visto
        </span>
      )}
      <div ref={cara} className={`sv-cara flex h-full gap-3 rounded-[inherit] bg-white p-3 dark:bg-slate-900 ${brilla ? 'sv-luz' : ''}`}>
        {children}
      </div>
    </li>
  );
}

// Filtros de la lista desplegada. Cada serie está en uno solo de los tres últimos.
type Filtro = 'todas' | 'siguiente' | 'proximos' | 'retomar';
const FILTROS: { id: Filtro; nombre: string }[] = [
  { id: 'todas', nombre: 'Todas' },
  { id: 'siguiente', nombre: 'Ver a continuación' },
  { id: 'proximos', nombre: 'Próximos' },
  { id: 'retomar', nombre: 'Para retomar' },
];
const DIAS_RETOMAR = 30;
const DIA = 864e5;

type Fila = SeguirItem & { grupo: Exclude<Filtro, 'todas'>; pausada: boolean; diasSinVer: number | null };

/** Reparte cada serie empezada en su grupo. Las quitadas no salen. */
function repartir(items: SeguirItem[], hoy: string, ahora: number): Fila[] {
  const filas: Fila[] = [];
  for (const p of items) {
    if (p.watched <= 0 || (p.next_episode_id === null && p.upcoming_airdate === null)) continue;
    // Un cambio de estado vale hasta que se vuelve a ver un episodio.
    const vigente = p.estado && p.estado_cambiado && (!p.last_watched_at || p.estado_cambiado >= p.last_watched_at) ? p.estado : null;
    if (vigente === 'quitada') continue;
    const emitido = Boolean(p.next_episode_id && p.next_airdate && p.next_airdate <= hoy);
    const ultima = Math.max(
      p.last_watched_at ? Date.parse(p.last_watched_at) : 0,
      vigente === 'retomada' && p.estado_cambiado ? Date.parse(p.estado_cambiado) : 0,
    );
    const diasSinVer = ultima ? Math.floor((ahora - ultima) / DIA) : null;
    let grupo: Fila['grupo'];
    if (vigente === 'pausada') grupo = 'retomar';
    else if (!emitido) grupo = 'proximos';
    else grupo = diasSinVer !== null && diasSinVer > DIAS_RETOMAR ? 'retomar' : 'siguiente';
    filas.push({ ...p, grupo, pausada: vigente === 'pausada', diasSinVer });
  }
  return filas;
}

function diasHasta(fecha: string, hoy: string): number {
  return Math.round((Date.parse(fecha) - Date.parse(hoy)) / DIA);
}

/** «8 ene · en 15 días», «Mañana», «Hoy». */
function cuandoSale(fecha: string | null, hoy: string): string {
  if (!fecha) return 'Fecha por confirmar';
  const d = diasHasta(fecha, hoy);
  if (d <= 0) return 'Hoy';
  if (d === 1) return `${formatDate(fecha)} · mañana`;
  return `${formatDate(fecha)} · en ${d} días`;
}

function episodio(numero: number | null, nombre: string | null): string {
  if (numero === null) return '';
  return nombre ? `E${numero} · ${nombre}` : `E${numero}`;
}

// «Seguir viendo» y estadísticas, calculados en la base de datos a partir de los episodios vistos.
export default function ContinueWatching({ onOpenShow }: ContinueWatchingProps) {
  const progress = useAsyncData(fetchSeguir, [], 'seguir');
  const stats = useAsyncData(fetchStats, [], 'estadisticas');
  // Lo recién marcado se ve como visto al momento y se guarda por detrás: serie → episodio.
  const [marcados, setMarcados] = useState<Map<number, number>>(new Map());
  const [filtro, setFiltro] = useState<Filtro>('siguiente');
  const [fallo, setFallo] = useState<{ texto: string; reintentar?: () => void } | null>(null);
  // La fila que acaba de cambiar brilla y su episodio salta.
  const [cambiada, setCambiada] = useState<{ id: number; vez: number } | null>(null);
  useEffect(() => {
    if (!cambiada) return;
    const t = window.setTimeout(() => setCambiada(null), 1900);
    return () => window.clearTimeout(t);
  }, [cambiada]);
  const [abierto, setAbierto] = useState(leerAbierto);
  // La lista se monta al abrir (para que entre en cascada) y se quita cuando ha terminado de cerrarse.
  const [lista, setLista] = useState(abierto);
  useEffect(() => {
    if (abierto) {
      setLista(true);
      return;
    }
    const t = window.setTimeout(() => setLista(false), 450);
    return () => window.clearTimeout(t);
  }, [abierto]);
  const alternar = () => {
    const siguiente = !abierto;
    setAbierto(siguiente);
    if (siguiente) setFiltro('siguiente');
    vibrar();
    try {
      if (siguiente) localStorage.setItem(CLAVE_ABIERTO, '1');
      else localStorage.removeItem(CLAVE_ABIERTO);
    } catch {
      // Sin almacenamiento: solo esta vez
    }
  };
  const today = toIsoDate(new Date());

  useEffect(
    () =>
      onWatchedChange(() => {
        progress.reload();
        stats.reload();
      }),
    [progress.reload, stats.reload],
  );

  const started = repartir(progress.data ?? [], today, Date.now()).sort((a, b) =>
    (b.last_watched_at ?? '').localeCompare(a.last_watched_at ?? ''),
  );
  const cuenta: Record<Filtro, number> = {
    todas: started.length,
    siguiente: started.filter((p) => p.grupo === 'siguiente').length,
    proximos: started.filter((p) => p.grupo === 'proximos').length,
    retomar: started.filter((p) => p.grupo === 'retomar').length,
  };
  const visibles = filtro === 'todas' ? started : started.filter((p) => p.grupo === filtro);
  // Próximos: el que antes se emite, primero.
  if (filtro === 'proximos') {
    visibles.sort((a, b) => (a.next_airdate ?? a.upcoming_airdate ?? '9999').localeCompare(b.next_airdate ?? b.upcoming_airdate ?? '9999'));
  }

  const pastillas = useRef<HTMLDivElement>(null);
  const marca = useRef<HTMLSpanElement>(null);
  useMarcaDeslizante(pastillas, marca, '[data-filtro][aria-pressed="true"]', `${filtro}|${lista}|${abierto}|${cuenta.todas}`, { vertical: true });

  const ponerMarcado = (showId: number, episodioId: number | null) =>
    setMarcados((antes) => {
      const m = new Map(antes);
      if (episodioId === null) m.delete(showId);
      else m.set(showId, episodioId);
      return m;
    });

  const markNext = async (p: SeguirItem) => {
    const episodioId = p.next_episode_id;
    if (!episodioId || marcados.get(p.show_id) === episodioId) return;
    setFallo(null);
    ponerMarcado(p.show_id, episodioId);
    vibrar('ok');
    setCambiada({ id: p.show_id, vez: Date.now() });
    const cual = `${p.title} T${p.next_season}·E${p.next_number}`;
    try {
      // Al guardarse, la lista se pide otra vez y la serie pasa a su siguiente episodio.
      await setWatched([episodioId], true);
      avisar(`Visto: ${cual}`, {
        deshacer: () => {
          ponerMarcado(p.show_id, null);
          setWatched([episodioId], false).catch(() =>
            setFallo({ texto: `No se pudo deshacer ${cual}. Revisa la conexión e inténtalo otra vez.` }),
          );
        },
      });
    } catch {
      ponerMarcado(p.show_id, null);
      setCambiada(null);
      setFallo({ texto: `${cual} no se ha guardado como visto. Revisa la conexión.`, reintentar: () => void markNext(p) });
    }
  };

  const cambiarEstado = async (p: Fila, estado: EstadoSeguir) => {
    setFallo(null);
    const anterior = p.estado;
    try {
      await setEstadoSeguir(p.show_id, estado);
      vibrar();
      const textos: Record<EstadoSeguir, string> = {
        retomada: `${p.title} vuelve a Seguir viendo`,
        pausada: `${p.title} en pausa`,
        quitada: `${p.title} quitada de Seguir viendo`,
      };
      avisar(textos[estado], { deshacer: () => void setEstadoSeguir(p.show_id, anterior) });
    } catch {
      setFallo({ texto: 'No se pudo guardar. Revisa la conexión.', reintentar: () => void cambiarEstado(p, estado) });
    }
  };

  const s = stats.data;
  const hours = s ? Math.round(s.minutes / 60) : 0;
  const vacio: Record<Filtro, string> = {
    todas: 'No hay series en Seguir viendo.',
    siguiente: 'No tienes episodios emitidos pendientes. Mira «Próximos» o «Para retomar».',
    proximos: 'Ninguna serie al día está esperando episodio.',
    retomar: 'No hay series paradas desde hace más de 30 días.',
  };

  return (
    <div className="space-y-6">
      {s && s.episodes > 0 && (
        <div data-estadisticas className="grid grid-cols-3 gap-3">
          {[
            { value: s.episodes, sufijo: '', label: s.episodes === 1 ? 'Episodio visto' : 'Episodios vistos' },
            { value: hours, sufijo: ' h', label: 'Tiempo visto' },
            { value: s.shows_finished, sufijo: '', label: s.shows_finished === 1 ? 'Serie terminada' : 'Series terminadas' },
          ].map((item, i) => (
            <div key={item.sufijo + i} style={{ '--i': i } as CSSProperties} className="sv-entra rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xl font-black tracking-tight text-slate-900 dark:text-white sm:text-2xl"><Cuenta valor={item.value} sufijo={item.sufijo} /></p>
              <p className="text-[11px] font-semibold text-slate-500 sm:text-xs">{item.label}</p>
            </div>
          ))}
        </div>
      )}

      {started.length > 0 && (
        <div>
          <button type="button" onClick={alternar} aria-expanded={abierto} className="flex w-full items-center gap-2 rounded-xl py-1.5 text-left">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Seguir viendo</h2>
            <span className="rounded-full bg-pastel-rose px-2 py-0.5 text-xs font-bold text-pastel-accentHover dark:bg-pastel-roseDark dark:text-pastel-rose">{started.length}</span>
            <ChevronDown className="sv-chevron ml-auto h-5 w-5 text-slate-500" strokeWidth={2.5} />
          </button>
          <div className={`sv-acordeon ${abierto ? '' : 'abierto'}`} aria-hidden={abierto}>
            <div>
              <button type="button" onClick={alternar} tabIndex={abierto ? -1 : 0} aria-label="Ver la lista completa" className="mt-2 flex gap-2 rounded-xl" data-sin-onda>
                {started.slice(0, CARTELES).map((p, i) => (
                  <span key={p.show_id} style={{ '--i': i } as CSSProperties} className="sv-entra h-[66px] w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                    <Cartel url={p.poster_url} tam="sm" icono="h-4 w-4" />
                  </span>
                ))}
                {started.length > CARTELES && (
                  <span className="grid h-[66px] w-11 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-extrabold text-pastel-accent dark:bg-slate-800">
                    +{started.length - CARTELES}
                  </span>
                )}
              </button>
            </div>
          </div>
          <div className={`sv-acordeon ${abierto ? 'abierto' : ''}`} aria-hidden={!abierto}>
            <div>
          {lista && (
          <div className="space-y-3 pt-3">
            <div ref={pastillas} role="group" aria-label="Filtrar Seguir viendo" className="relative flex flex-wrap items-center gap-2">
              <span ref={marca} aria-hidden="true" className="sv-marca rounded-full bg-pastel-accent shadow-sm" />
              {FILTROS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-filtro
                  aria-pressed={filtro === f.id}
                  onClick={() => {
                    setFiltro(f.id);
                    vibrar();
                  }}
                  className={`relative z-[1] whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors duration-300 ${filtro === f.id ? 'text-white ring-1 ring-transparent' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-pastel-rose/40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'}`}
                >
                  {f.nombre} <span className={`tabular-nums ${filtro === f.id ? 'text-white/85' : 'text-slate-400'}`}>· {cuenta[f.id]}</span>
                </button>
              ))}
            </div>
            {fallo && (
              <div key={fallo.texto} role="alert" className="sv-sacude flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
                <span className="min-w-0 flex-1 basis-48">{fallo.texto}</span>
                {fallo.reintentar && (
                  <button type="button" onClick={fallo.reintentar} className="shrink-0 rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white transition hover:bg-rose-800">
                    Reintentar
                  </button>
                )}
              </div>
            )}
            {visibles.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700">{vacio[filtro]}</p>
            ) : (
          <ul key={filtro} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibles.map((p, i) => {
              const canMark = Boolean(p.next_episode_id && p.next_airdate && p.next_airdate <= today);
              const brilla = cambiada?.id === p.show_id;
              const hecho = p.next_episode_id !== null && marcados.get(p.show_id) === p.next_episode_id;
              const pct = p.season_aired > 0 ? Math.min(100, ((p.season_watched + (hecho ? 1 : 0)) / p.season_aired) * 100) : 0;
              const esProximo = p.grupo === 'proximos';
              const ep = p.next_episode_id
                ? episodio(p.next_number, p.next_name)
                : episodio(p.upcoming_number, p.upcoming_name);
              const fecha = p.next_episode_id ? p.next_airdate : p.upcoming_airdate;
              return (
                <FilaDeslizable
                  key={p.show_id}
                  activa={canMark && !hecho}
                  brilla={brilla}
                  onMarcar={() => void markNext(p)}
                  style={{ '--i': i } as CSSProperties}
                  className="sv-entra rounded-2xl border border-slate-200 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => onOpenShow(p.show_id)}
                    className="h-[84px] w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"
                    aria-label={`Abrir ${p.title}`}
                  >
                    <Cartel url={p.poster_url} tam="sm" icono="h-5 w-5" />
                  </button>
                  <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                    <div className="flex items-start gap-2">
                      <button type="button" onClick={() => onOpenShow(p.show_id)} className="min-w-0 flex-1 truncate text-left text-sm font-bold text-slate-900 hover:text-pastel-accent dark:text-white">
                        {p.title}
                      </button>
                      {canMark && (
                        <button
                          type="button"
                          onClick={() => markNext(p)}
                          aria-pressed={hecho}
                          aria-label={hecho ? `${p.title} T${p.next_season}·E${p.next_number}, visto` : `Marcar ${p.title} T${p.next_season}·E${p.next_number} como visto`}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${hecho ? 'bg-pastel-accent text-white' : 'bg-pastel-lavender text-pastel-mauveInk hover:bg-pastel-accent hover:text-white dark:bg-pastel-lavenderDark dark:text-pastel-mauveInkDark'}`}
                        >
                          <Check className={`h-3 w-3 ${hecho ? 'sv-tick' : ''}`} strokeWidth={3} />
                          Visto
                        </button>
                      )}
                    </div>
                    {ep && <p className={`truncate text-xs text-slate-500 dark:text-slate-400 ${brilla ? 'sv-brilla' : ''} ${hecho ? 'line-through decoration-slate-400' : ''}`}>{ep}</p>}
                    {esProximo && (
                      <p className="truncate text-[11px] font-semibold text-pastel-accent">{cuandoSale(fecha, today)}</p>
                    )}
                    {p.grupo === 'retomar' && (
                      <p className="truncate text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                        {p.pausada ? 'En pausa' : p.diasSinVer !== null ? `Sin ver desde hace ${p.diasSinVer} días` : 'Sin ver desde hace tiempo'}
                      </p>
                    )}
                    {p.season !== null && (
                      <div className="mt-1 flex items-center gap-2" title={`Temporada ${p.season}: ${p.season_watched} de ${p.season_aired} emitidos vistos`}>
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <span className={`sv-carga block h-full rounded-full bg-pastel-accent transition-[width] duration-700 ease-out ${canMark ? 'sv-viva' : ''}`} style={{ width: `${pct}%`, '--i': i } as CSSProperties} />
                        </span>
                        <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400">S{p.season}</span>
                      </div>
                    )}
                    {p.grupo === 'retomar' && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => cambiarEstado(p, 'retomada')} className="inline-flex items-center gap-1 rounded-full bg-pastel-accent px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-pastel-accentHover">
                          <Play className="h-3 w-3 fill-current" /> Seguir
                        </button>
                        {!p.pausada && (
                          <button type="button" onClick={() => cambiarEstado(p, 'pausada')} className="inline-flex items-center gap-1 rounded-full bg-pastel-lavender px-2.5 py-1 text-[11px] font-bold text-pastel-mauveInk transition hover:ring-2 hover:ring-pastel-accent/40 dark:bg-pastel-lavenderDark dark:text-pastel-mauveInkDark">
                            <Pause className="h-3 w-3" /> Pausar
                          </button>
                        )}
                        <button type="button" onClick={() => cambiarEstado(p, 'quitada')} className="inline-flex items-center gap-1 rounded-full bg-pastel-rose px-2.5 py-1 text-[11px] font-bold text-rose-800 transition hover:ring-2 hover:ring-rose-300 dark:bg-pastel-roseDark dark:text-rose-200">
                          <X className="h-3 w-3" /> Quitar
                        </button>
                      </div>
                    )}
                  </div>
                </FilaDeslizable>
              );
            })}
          </ul>
            )}
          </div>
          )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
