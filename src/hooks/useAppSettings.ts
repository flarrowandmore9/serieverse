import { useEffect, useState } from 'react';
import { fetchAppSettings } from '@/lib/admin';

const DEFAULTS: Record<string, string> = {
  nav_catalog: 'Catálogo',
  nav_calendar: 'Calendario',
  nav_news: 'Noticias',
  nav_platforms: 'Plataformas y Cadenas',
  nav_library: 'Mis Listas',
  nav_suggestions: 'Sugerencias',
  hero_title: 'SerieVerse',
  hero_subtitle: 'Tu catálogo de series de televisión de EE. UU. y España',
  btn_download: 'Instalar App',
};

let cache: Record<string, string> | null = null;
let pidiendo: Promise<Record<string, string>> | null = null;
const oyentes = new Set<(s: Record<string, string>) => void>();

function guardar(data: Record<string, string>) {
  cache = { ...DEFAULTS, ...data };
  // Un texto en blanco no deja un botón vacío: vuelve al de siempre.
  for (const k of Object.keys(DEFAULTS)) if (!cache[k]?.trim()) cache[k] = DEFAULTS[k];
  oyentes.forEach((fn) => fn(cache!));
  return cache;
}

export function useAppSettings(): Record<string, string> {
  const [settings, setSettings] = useState<Record<string, string>>(cache ?? DEFAULTS);

  useEffect(() => {
    oyentes.add(setSettings);
    if (cache) setSettings(cache);
    else {
      pidiendo ??= fetchAppSettings().then(guardar);
      pidiendo.catch(() => undefined).finally(() => (pidiendo = null));
    }
    return () => {
      oyentes.delete(setSettings);
    };
  }, []);

  return settings;
}

/** Tras guardar en Gestión: los textos nuevos se ven al momento en toda la app. */
export function refreshAppSettings() {
  return fetchAppSettings().then(guardar);
}
