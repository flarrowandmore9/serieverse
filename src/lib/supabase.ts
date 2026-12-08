import { createClient } from '@supabase/supabase-js';

// Base de datos de SerieVerse y su clave pública (solo deja leer el catálogo y lo que permite a cada usuario).
// Van escritas aquí y no solo en .env para que la web de Bolt y el APK usen siempre la misma base,
// aunque Bolt cambie el .env por el de su propia base de datos.
const supabaseUrl = 'https://iokuivkqygkrgnajmcjf.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_bRb-AIP36slzDV5RnVC2gg_OWdKA9Ck';
export const FUNCTIONS_URL = `${supabaseUrl}/functions/v1`;

/** A dónde vuelven los enlaces de los correos (confirmar cuenta, cambiar contraseña o correo).
 *  En la app Android, a la propia app; en la web, a la web. */
export function authRedirect(): string {
  return window.SerieVerseNativo ? 'serieverse://auth' : window.location.origin;
}

// La dirección con la que se abrió la web, antes de que Supabase la limpie (enlace de cambio de contraseña).
export const hashInicial = typeof window !== 'undefined' ? window.location.hash : '';

export const supabase = createClient(supabaseUrl, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** Cuentas creadas en la versión anterior de SerieVerse: si el correo y la contraseña son los de entonces,
 *  la cuenta pasa a esta base (confirmada, con su nombre, foto, carpetas y lista). Devuelve true si se traspasó. */
export async function traspasarCuentaAnterior(email: string, password: string): Promise<boolean> {
  try {
    const r = await fetch(`${FUNCTIONS_URL}/cuenta-anterior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) return false;
    const d = await r.json();
    return d?.estado === 'ok';
  } catch {
    return false;
  }
}
