import { supabase } from '@/lib/supabase';
import { olvidarListas } from '@/lib/userData';
import { olvidarPantallas } from '@/hooks/useAsyncData';

// Copia de seguridad de la cuenta: carpetas, lista, episodios vistos y los ajustes de este dispositivo.
// En la app Android se guarda donde se elija (el móvil, Drive, OneDrive…); en el navegador se descarga.

const AJUSTES_FIJOS = ['theme', 'serieverse_ocultar_vistos'];
const AJUSTES_PREFIJOS = ['show_custom_', 'serieverse_es_premiere_'];

export type CopiaResumen = { series: number; episodios: number; carpetas: number };
export type Recuperado = { carpetas: number; lista: number; vistos: number; sin_encontrar: number; ajustes: number };

// Un segundo intento si la red falla (el móvil puede tardar en reconectar al volver a la app).
async function rpcConReintento(fn: string, args?: Record<string, unknown>) {
  let r = await supabase.rpc(fn, args);
  if (r.error) {
    await new Promise((ok) => setTimeout(ok, 1500));
    r = await supabase.rpc(fn, args);
  }
  return r;
}

function ajustesLocales(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (AJUSTES_FIJOS.includes(k) || AJUSTES_PREFIJOS.some((p) => k.startsWith(p))) {
        const v = localStorage.getItem(k);
        if (v !== null) out[k] = v;
      }
    }
  } catch {
    // Sin acceso al almacenamiento: la copia va sin ajustes
  }
  return out;
}

export async function crearCopia(): Promise<{ json: string; nombre: string; resumen: CopiaResumen }> {
  const { data, error } = await rpcConReintento('my_backup');
  if (error || !data) throw new Error(error?.message ?? 'sin datos');
  const copia: Record<string, unknown> = { ...(data as Record<string, unknown>), ajustes: ajustesLocales() };
  const vistos = (copia.vistos as { episodios: unknown[] }[]) ?? [];
  const resumen = {
    series: ((copia.lista as unknown[]) ?? []).length,
    episodios: vistos.reduce((n, v) => n + (v.episodios?.length ?? 0), 0),
    carpetas: ((copia.carpetas as unknown[]) ?? []).length,
  };
  const hoy = new Date();
  const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  return { json: JSON.stringify(copia), nombre: `SerieVerse copia ${fecha}.json`, resumen };
}

/** Guarda la copia: en Android abre el selector de destino; en el navegador la descarga. */
export function guardarArchivo(nombre: string, json: string): Promise<boolean> {
  const nativo = window.SerieVerseNativo;
  if (nativo?.guardarCopia) {
    return new Promise((resolve) => {
      window.copiaGuardada = (ok) => {
        window.copiaGuardada = undefined;
        resolve(ok);
      };
      nativo.guardarCopia!(nombre, json);
    });
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return Promise.resolve(true);
}

export async function recuperarCopia(texto: string): Promise<Recuperado> {
  let copia: Record<string, unknown>;
  try {
    copia = JSON.parse(texto);
  } catch {
    throw new Error('El archivo no es una copia de SerieVerse.');
  }
  if (copia?.app !== 'SerieVerse') throw new Error('El archivo no es una copia de SerieVerse.');
  const { data, error } = await rpcConReintento('restore_backup', { p: copia });
  if (error) throw new Error('No se pudo recuperar la copia. Revisa la conexión e inténtalo otra vez.');
  olvidarListas();
  olvidarPantallas();

  let ajustes = 0;
  const guardados = (copia.ajustes ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(guardados)) {
    if (typeof v !== 'string') continue;
    if (!AJUSTES_FIJOS.includes(k) && !AJUSTES_PREFIJOS.some((p) => k.startsWith(p))) continue;
    try {
      localStorage.setItem(k, v);
      ajustes++;
    } catch {
      // Ignorar
    }
  }
  return { ...(data as Omit<Recuperado, 'ajustes'>), ajustes };
}

/** Copia automática semanal en la carpeta elegida (solo app Android). Se llama al abrir la app con sesión. */
export async function copiaAutomaticaSiToca(): Promise<void> {
  const nativo = window.SerieVerseNativo;
  if (!nativo?.copiaPendiente?.() || !nativo.guardarCopiaAutomatica) return;
  try {
    const { json, nombre } = await crearCopia();
    nativo.guardarCopiaAutomatica(nombre, json);
  } catch {
    // Se intentará la próxima vez que se abra la app
  }
}

// La app Android pide una copia en cuanto se elige la carpeta.
if (typeof window !== 'undefined') {
  (window as unknown as { __svCopiaAhora?: () => void }).__svCopiaAhora = () => void copiaAutomaticaSiToca();
}
