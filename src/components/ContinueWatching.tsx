import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, Loader2, Play } from 'lucide-react';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate, toIsoDate } from '@/lib/format';
import Cartel from '@/components/Cartel';
import Cuenta from '@/components/Cuenta';
import { fetchProgress, fetchStats, onWatchedChange, setWatched } from '@/lib/watched';
import { avisar, vibrar } from '@/lib/animaciones';
import type { ShowProgress } from '@/lib/types';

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

function nextLabel(p: ShowProgress, today: string): string {
  if (!p.next_episode_id) {
    return p.upcoming_airdate ? `Al día · siguiente el ${formatDate(p.upcoming_airdate)}` : 'Al día';
  }
  const code = `T${p.next_season}·E${p.next_number}`;
  if (p.next_airdate && p.next_airdate > today) return `${code} · se emite el ${formatDate(p.next_airdate)}`;
  return p.next_name ? `${code} · ${p.next_name}` : code;
}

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

// «Seguir viendo» y estadísticas, calculados en la base de datos a partir de los episodios vistos.
export default function ContinueWatching({ onOpenShow }: ContinueWatchingProps) {
  const progress = useAsyncData(fetchProgress, []);
  const stats = useAsyncData(fetchStats, []);
  const [busy, setBusy] = useState<number | null>(null);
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

  const started = (progress.data ?? [])
    .filter((p) => p.watched > 0 && (p.next_episode_id !== null || p.upcoming_airdate !== null))
    .sort((a, b) => (b.last_watched_at ?? '').localeCompare(a.last_watched_at ?? ''));

  const markNext = async (p: ShowProgress) => {
    if (!p.next_episode_id || busy) return;
    const episodio = p.next_episode_id;
    setBusy(p.show_id);
    try {
      await setWatched([episodio], true);
      vibrar('ok');
      setCambiada({ id: p.show_id, vez: Date.now() });
      avisar(`Visto: ${p.title} T${p.next_season}·E${p.next_number}`, {
        deshacer: () => void setWatched([episodio], false),
      });
    } finally {
      setBusy(null);
    }
  };

  const s = stats.data;
  const hours = s ? Math.round(s.minutes / 60) : 0;

  return (
    <div className="space-y-6">
      {s && s.episodes > 0 && (
        <div className="grid grid-cols-3 gap-3">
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
          <ul className="grid gap-3 pt-3 sm:grid-cols-2 xl:grid-cols-3">
            {started.map((p, i) => {
              const pct = p.aired > 0 ? Math.min(100, (p.watched / p.aired) * 100) : 0;
              const canMark = Boolean(p.next_episode_id && p.next_airdate && p.next_airdate <= today);
              const brilla = cambiada?.id === p.show_id;
              return (
                <FilaDeslizable
                  key={p.show_id}
                  activa={canMark}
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
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => onOpenShow(p.show_id)} className="block max-w-full truncate text-left text-sm font-bold text-slate-900 hover:text-pastel-accent dark:text-white">
                      {p.title}
                    </button>
                    <p className={`truncate text-xs text-slate-500 dark:text-slate-400 ${brilla ? 'sv-brilla' : ''}`}>{nextLabel(p, today)}</p>
                    <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                      <span className="relative h-1.5 flex-1 rounded-full bg-slate-200 dark:bg-slate-700">
                        <span className={`sv-carga block h-full rounded-full bg-pastel-accent transition-[width] duration-700 ease-out ${canMark ? 'sv-viva' : ''}`} style={{ width: `${pct}%`, '--i': i } as CSSProperties} />
                        {/* el «play» recorre la barra hasta donde vas y, si queda algo por ver, tiembla un poco */}
                        <span
                          aria-hidden="true"
                          className={`sv-punta absolute top-1/2 -ml-1.5 -mt-1.5 text-pastel-accent transition-[left] duration-700 ease-out ${canMark ? 'tiembla' : ''}`}
                          style={{ left: `${pct}%`, '--i': i } as CSSProperties}
                        >
                          <Play className="h-3 w-3 fill-current" />
                        </span>
                      </span>
                      <span className="tabular-nums">
                        <span key={p.watched} className={brilla ? 'sv-pop inline-block' : ''}>{p.watched}</span>/{p.aired}
                      </span>
                    </div>
                    {canMark && (
                      <button
                        type="button"
                        disabled={busy === p.show_id}
                        onClick={() => markNext(p)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200 transition hover:text-pastel-accent hover:ring-pastel-accent disabled:opacity-60 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
                      >
                        {busy === p.show_id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        Marcar T{p.next_season}·E{p.next_number} como visto
                      </button>
                    )}
                  </div>
                </FilaDeslizable>
              );
            })}
          </ul>
          )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
