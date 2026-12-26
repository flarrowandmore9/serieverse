import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as TeclaReact } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import Capa from '@/components/Capa';
import { vibrar } from '@/lib/animaciones';
import { foldText } from '@/lib/catalog';

export type OpcionDesplegable = { value: string; label: string };

type Props = {
  opciones: OpcionDesplegable[];
  valor: string;
  onCambio: (valor: string) => void;
  /** Para qué sirve: encabeza la lista en el móvil y lo leen los lectores de pantalla. */
  etiqueta: string;
  /** Valor que significa «sin filtro». Con cualquier otro, el botón queda marcado. */
  neutro?: string;
  className?: string;
};

const CON_BUSCADOR = 9;
const MARGEN = 12;
const CIERRE_MS = 200;

/**
 * Desplegable propio de la app. En el móvil la lista sube desde abajo; en tablet y ordenador
 * sale junto al botón, siempre entera dentro de la pantalla. Si es larga, lleva buscador.
 */
export default function Desplegable({ opciones, valor, onCambio, etiqueta, neutro = '', className = '' }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [busca, setBusca] = useState('');
  const [cursor, setCursor] = useState(0);
  const [sitio, setSitio] = useState<CSSProperties | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const elegida = opciones.find((o) => o.value === valor) ?? opciones[0];
  const filtrado = valor !== neutro;
  const conBuscador = opciones.length > CON_BUSCADOR;

  const visibles = useMemo(() => {
    const t = foldText(busca.trim());
    return t ? opciones.filter((o) => foldText(o.label).includes(t)) : opciones;
  }, [opciones, busca]);

  const abrir = () => {
    setBusca('');
    setCursor(Math.max(0, opciones.findIndex((o) => o.value === valor)));
    setCerrando(false);
    setAbierto(true);
    vibrar();
  };
  const cerrar = (devolverFoco = true) => {
    if (cerrando) return;
    setCerrando(true);
    window.setTimeout(() => {
      setAbierto(false);
      setCerrando(false);
    }, document.documentElement.classList.contains('anim') ? CIERRE_MS : 0);
    if (devolverFoco) boton.current?.focus({ preventScroll: true });
  };
  const elegir = (v: string) => {
    if (v !== valor) {
      vibrar();
      onCambio(v);
    }
    cerrar();
  };

  // Junto al botón: debajo si cabe y, si no, encima. Nunca se sale por los lados.
  useLayoutEffect(() => {
    if (!abierto) return;
    const colocar = () => {
      if (window.innerWidth < 640) return setSitio(null);
      const r = boton.current?.getBoundingClientRect();
      if (!r) return;
      const ancho = Math.min(Math.max(r.width, 280), window.innerWidth - MARGEN * 2);
      const abajo = window.innerHeight - r.bottom - MARGEN - 6;
      const arriba = r.top - MARGEN - 6;
      const debajo = abajo >= 320 || abajo >= arriba;
      setSitio({
        width: ancho,
        // Alineada con el botón por la izquierda; si no cabe, por la derecha.
        left: r.left + ancho <= window.innerWidth - MARGEN ? Math.max(MARGEN, r.left) : Math.max(MARGEN, r.right - ancho),
        maxHeight: Math.min(440, Math.max(160, debajo ? abajo : arriba)),
        ...(debajo ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }),
      });
    };
    colocar();
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, { passive: true });
    return () => {
      window.removeEventListener('resize', colocar);
      window.removeEventListener('scroll', colocar);
    };
  }, [abierto]);

  // En el móvil, lo de detrás no se mueve. Escape cierra solo la lista.
  const cerrarRef = useRef(cerrar);
  cerrarRef.current = cerrar;
  useEffect(() => {
    if (!abierto) return;
    const antes = document.body.style.overflow;
    if (window.innerWidth < 640) document.body.style.overflow = 'hidden';
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      cerrarRef.current();
    };
    document.addEventListener('keydown', tecla, true);
    return () => {
      document.body.style.overflow = antes;
      document.removeEventListener('keydown', tecla, true);
    };
  }, [abierto]);

  // La elegida queda a la vista al abrir y el cursor del teclado, al moverlo.
  useEffect(() => {
    if (!abierto) return;
    const fila = lista.current?.children[cursor] as HTMLElement | undefined;
    fila?.scrollIntoView({ block: 'nearest' });
  }, [abierto, cursor, sitio]);
  useEffect(() => {
    if (abierto && window.matchMedia('(hover: hover)').matches) panel.current?.querySelector<HTMLElement>('input, ul')?.focus({ preventScroll: true });
  }, [abierto]);

  const teclas = (e: TeclaReact) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const paso = e.key === 'ArrowDown' ? 1 : -1;
      setCursor((c) => Math.min(visibles.length - 1, Math.max(0, c + paso)));
    } else if (e.key === 'Enter' && visibles[cursor]) {
      e.preventDefault();
      elegir(visibles[cursor].value);
    } else if (e.key === 'Tab') cerrar();
  };

  return (
    <>
      <span className={`relative inline-flex max-w-full items-stretch ${className}`}>
        <button
          ref={boton}
          type="button"
          onClick={() => (abierto ? cerrar() : abrir())}
          aria-haspopup="listbox"
          aria-expanded={abierto}
          aria-label={`${etiqueta}: ${elegida?.label ?? ''}`}
          className={`flex min-h-[40px] min-w-0 items-center gap-2 rounded-full py-2 pl-4 text-xs font-bold shadow-sm ring-1 transition ${filtrado ? 'pr-10' : 'pr-3.5'} ${
            filtrado
              ? 'bg-pastel-rose text-pastel-accentHover ring-pastel-accent/40 dark:bg-pastel-roseDark dark:text-pastel-rose'
              : 'bg-white text-slate-700 ring-slate-200 hover:ring-pastel-accent dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
          }`}
        >
          <span className="truncate">{elegida?.label}</span>
          {!filtrado && <ChevronDown className="sv-chevron h-4 w-4 shrink-0 text-slate-500" strokeWidth={2.5} />}
        </button>
        {filtrado && (
          <button
            type="button"
            onClick={() => {
              vibrar();
              onCambio(neutro);
            }}
            aria-label={`Quitar el filtro: ${elegida?.label}`}
            title="Quitar el filtro"
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-full text-pastel-accentHover dark:text-pastel-rose"
          >
            <X className="h-4 w-4" strokeWidth={2.5} />
          </button>
        )}
      </span>

      {abierto && (
        <Capa>
          <div
            className={`sv-lista-velo fixed inset-0 z-[60] ${sitio ? '' : 'flex items-end bg-slate-950/50'} ${cerrando ? 'cierra' : ''}`}
            onClick={(e) => e.target === e.currentTarget && cerrar()}
          >
            <div
              ref={panel}
              style={sitio ?? undefined}
              onKeyDown={teclas}
              className={`sv-lista flex flex-col overflow-hidden bg-white shadow-2xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700 ${
                sitio ? 'fixed rounded-2xl' : 'max-h-[78dvh] w-full rounded-t-3xl pb-[env(safe-area-inset-bottom)]'
              }`}
            >
              {!sitio && (
                <div className="flex items-center justify-between px-5 pb-1 pt-4">
                  <p className="text-base font-bold text-slate-900 dark:text-white">{etiqueta}</p>
                  <button type="button" onClick={() => cerrar()} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 dark:text-slate-300">
                    <X className="h-5 w-5" />
                  </button>
                </div>
              )}
              {conBuscador && (
                <label className="relative block shrink-0 p-3 pb-2">
                  <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={busca}
                    onChange={(e) => {
                      setBusca(e.target.value);
                      setCursor(0);
                    }}
                    placeholder="Escribe para buscar"
                    aria-label={`Buscar en ${etiqueta}`}
                    className="w-full rounded-xl bg-slate-100 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-pastel-accent/50 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
              )}
              <ul ref={lista} role="listbox" aria-label={etiqueta} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 pt-1 focus:outline-none">
                {visibles.map((o, i) => {
                  const activa = o.value === valor;
                  return (
                    <li
                      key={o.value}
                      role="option"
                      aria-selected={activa}
                      onClick={() => elegir(o.value)}
                      onMouseMove={() => cursor !== i && setCursor(i)}
                      className={`flex min-h-[46px] cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 text-sm sm:min-h-[42px] ${
                        activa
                          ? 'bg-pastel-rose font-bold text-pastel-accentHover dark:bg-pastel-roseDark dark:text-pastel-rose'
                          : `font-medium text-slate-700 dark:text-slate-200 ${cursor === i ? '[@media(hover:hover)]:bg-slate-100 dark:[@media(hover:hover)]:bg-slate-800' : ''}`
                      }`}
                    >
                      <span className="min-w-0 break-words py-1.5">{o.label}</span>
                      {activa && <Check className="h-4 w-4 shrink-0" strokeWidth={3} />}
                    </li>
                  );
                })}
                {visibles.length === 0 && <li className="px-3.5 py-5 text-center text-sm text-slate-500">No hay ninguna con ese nombre.</li>}
              </ul>
            </div>
          </div>
        </Capa>
      )}
    </>
  );
}
