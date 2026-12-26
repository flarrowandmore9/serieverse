// Animaciones de la app (Mi cuenta › Animaciones). Vienen encendidas y no dependen del ajuste
// de accesibilidad del móvil: se apagan solo desde la app. Con ellas apagadas, la clase «anim»
// desaparece de <html> y el CSS quita todas las transiciones (index.css).

const CLAVE = 'serieverse_animaciones';

export function animacionesActivas(): boolean {
  try {
    return localStorage.getItem(CLAVE) !== '0';
  } catch {
    return true;
  }
}

export function setAnimaciones(activas: boolean) {
  try {
    if (activas) localStorage.removeItem(CLAVE);
    else localStorage.setItem(CLAVE, '0');
  } catch {
    // Sin almacenamiento: solo para esta sesión
  }
  document.documentElement.classList.toggle('anim', activas);
}

const anima = () => document.documentElement.classList.contains('anim');

/** Una vibración corta. En el APK la hace Android (sin permisos); en la web, el navegador si puede. */
export function vibrar(tipo: 'toque' | 'largo' | 'ok' = 'toque') {
  try {
    if (window.SerieVerseNativo?.vibrar) window.SerieVerseNativo.vibrar(tipo);
    else navigator.vibrate?.(tipo === 'ok' ? [6, 40, 10] : tipo === 'largo' ? 18 : 6);
  } catch {
    // Sin vibración
  }
}

/** Vuelve a lanzar una animación CSS en un elemento (quita la clase, fuerza el repintado y la pone). */
export function relanzar(el: Element | null, clase: string) {
  if (!el || !anima()) return;
  el.classList.remove(clase);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(clase);
}

/* ---------- onda al tocar ---------- */
const TOCABLE = 'button, a[href], [role="button"], [data-onda]';

function onda(e: PointerEvent) {
  if (!anima() || e.button > 0) return;
  const el = (e.target as Element | null)?.closest?.(TOCABLE) as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled || el.hasAttribute('data-sin-onda')) return;
  const cs = getComputedStyle(el);
  if (cs.display === 'inline' || cs.display === 'contents' || cs.display === 'none') return;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8 || r.width > 1000 || r.height > 600) return;
  // La onda necesita que el botón sea su caja de referencia. Si no lo es y dentro hay piezas
  // colocadas en absoluto, no se toca para no moverlas.
  let devolver = false;
  if (cs.position === 'static') {
    if (el.querySelector('.absolute, .fixed')) return;
    el.style.position = 'relative';
    devolver = true;
  }
  const capa = document.createElement('span');
  capa.className = 'sv-onda';
  capa.setAttribute('aria-hidden', 'true');
  const d = Math.max(r.width, r.height) * 2.2;
  const gota = document.createElement('i');
  gota.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  capa.appendChild(gota);
  el.appendChild(capa);
  window.setTimeout(() => {
    capa.remove();
    if (devolver) el.style.position = '';
  }, 650);
}

/* ---------- avisos apilados ---------- */
let pila: HTMLElement[] = [];

function zonaAvisos(): HTMLElement {
  let z = document.getElementById('sv-avisos');
  if (!z) {
    z = document.createElement('div');
    z.id = 'sv-avisos';
    z.setAttribute('role', 'status');
    z.setAttribute('aria-live', 'polite');
    document.body.appendChild(z);
  }
  return z;
}

function recolocar() {
  pila.forEach((el, i) => {
    const k = pila.length - 1 - i;
    el.style.transform = `translateY(${-k * 10}px) scale(${1 - k * 0.05})`;
    el.style.opacity = String(k > 2 ? 0 : 1 - k * 0.15);
    el.style.zIndex = String(10 - k);
  });
}

function quitar(el: HTMLElement) {
  if (el.dataset.fuera) return;
  el.dataset.fuera = '1';
  el.classList.add('fuera');
  window.setTimeout(() => {
    el.remove();
    pila = pila.filter((x) => x !== el);
    recolocar();
  }, anima() ? 300 : 0);
}

/** Aviso pequeño abajo. Con «deshacer», lleva una cuenta atrás y un botón. */
export function avisar(texto: string, opciones: { deshacer?: () => void; duracion?: number } = {}) {
  const dur = opciones.duracion ?? (opciones.deshacer ? 4500 : 2600);
  const el = document.createElement('div');
  el.className = 'sv-aviso';
  if (opciones.deshacer) {
    el.innerHTML = `<svg class="sv-cuenta" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" pathLength="100" style="animation-duration:${dur}ms"/></svg><span></span><button type="button">Deshacer</button>`;
    el.querySelector('button')!.addEventListener('click', () => {
      quitar(el);
      opciones.deshacer?.();
    });
  } else {
    el.innerHTML = '<span></span>';
  }
  el.querySelector('span')!.textContent = texto;
  zonaAvisos().appendChild(el);
  pila.push(el);
  recolocar();
  window.setTimeout(() => quitar(el), dur);
}

/* ---------- series recién guardadas ----------
   Al guardar una serie se apunta aquí; al abrir Mis Listas entra con un salto y un brillo. */
const RECIEN = 'serieverse_recien';

export function marcarRecien(showId: number) {
  try {
    const m = JSON.parse(sessionStorage.getItem(RECIEN) ?? '{}') as Record<string, number>;
    m[showId] = Date.now();
    sessionStorage.setItem(RECIEN, JSON.stringify(m));
  } catch {
    // Sin almacenamiento: no pasa nada
  }
}

/** Devuelve las series guardadas en los últimos minutos y las olvida. */
export function tomarRecientes(): Set<number> {
  try {
    const m = JSON.parse(sessionStorage.getItem(RECIEN) ?? '{}') as Record<string, number>;
    sessionStorage.removeItem(RECIEN);
    const limite = Date.now() - 10 * 60 * 1000;
    return new Set(Object.entries(m).filter(([, t]) => t > limite).map(([id]) => Number(id)));
  } catch {
    return new Set();
  }
}

let iniciado = false;

/** Versión de prueba «Efectos»: se compila con VITE_EFECTOS=1 y añade más animaciones. */
export const EFECTOS = import.meta.env.VITE_EFECTOS === '1';
export function iniciarAnimaciones() {
  document.documentElement.classList.toggle('anim', animacionesActivas());
  document.documentElement.classList.toggle('efectos', EFECTOS);
  if (iniciado) return;
  iniciado = true;
  document.addEventListener('pointerdown', onda, { passive: true });
}
