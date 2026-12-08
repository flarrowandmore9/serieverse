// Cadenas y plataformas: un solo nombre por cada una.
// Este archivo se copia tal cual a supabase/functions/sync-catalog/plataformas.ts
// (npm run copiar-plataformas) para que la sincronización y la app usen las mismas reglas.

export type Region = 'us' | 'es';

type Rule = [RegExp, string];

// Plataformas (proveedores de TMDB y canales web de TVMaze). El orden importa:
// las reglas más concretas van primero para que «SkyShowtime» no acabe como «Showtime».
const PLATFORM_RULES: Rule[] = [
  [/sky\s*showtime/, 'SkyShowtime'],
  [/paramount\s*(\+|plus)|cbs all access/, 'Paramount+'],
  [/^showtime( anytime)?$/, 'Showtime'],
  [/amc\s*(\+|plus)/, 'AMC+'],
  [/starz/, 'Starz'],
  [/peacock/, 'Peacock'],
  [/movistar/, 'Movistar Plus+'],
  [/filmin/, 'Filmin'],
  [/netflix/, 'Netflix'],
  [/^(amazon )?prime video|^amazon$|amazon prime video/, 'Prime Video'],
  [/disney\s*(\+|plus)/, 'Disney+'],
  [/^(hbo )?max$|hbo max/, 'HBO Max'],
  [/^apple tv/, 'Apple TV'],
  [/^hulu/, 'Hulu'],
  [/atresplayer/, 'Atresplayer'],
  [/rtve/, 'RTVE Play'],
  [/mitele/, 'Mitele'],
  [/^freeform$/, 'Freeform'],
  [/^fxnow$|^fx now$/, 'FX'],
];

// Cadenas de EE. UU.
const US_NETWORK_RULES: Rule[] = [
  [/^(the )?cw$/, 'The CW'],
  [/^abc$/, 'ABC'],
  [/^cbs$/, 'CBS'],
  [/^nbc$/, 'NBC'],
  [/^fox$/, 'FOX'],
  [/^amc\s*(\+|plus)$/, 'AMC+'],
  [/^amc$/, 'AMC'],
  [/^fx(x| on hulu| networks)?$/, 'FX'],
  [/^starz( encore)?$/, 'Starz'],
  [/^(freeform|abc family)$/, 'Freeform'],
  [/^showtime$/, 'Showtime'],
  [/^hbo$/, 'HBO'],
  [/^paramount network$/, 'Paramount Network'],
  ...PLATFORM_RULES,
];

// Cadenas de España.
const ES_NETWORK_RULES: Rule[] = [
  [/^(la 1|la 2|tve|rtve|rtve play|clan|24h|tve internacional)$/, 'RTVE'],
  [/^(antena 3|a3series|atreseries|neox|nova)$/, 'Antena 3'],
  [/^la ?sexta$/, 'La Sexta'],
  [/^telecinco$/, 'Telecinco'],
  [/^cuatro$/, 'Cuatro'],
  [/^(mediaset|mediaset españa|divinity|fdf|energy)$/, 'Mediaset'],
  [/^fox( españa| espana| spain|\s*\(españa\))?$/, 'FOX España'],
  [/^axn( españa| spain)?$/, 'AXN'],
  [/^amc( españa| spain)?$/, 'AMC España'],
  ...PLATFORM_RULES,
];

const US_ORIGIN_PLATFORMS = new Set([
  'Netflix', 'Prime Video', 'Disney+', 'HBO Max', 'Apple TV', 'Hulu', 'Paramount+', 'Peacock', 'AMC+', 'Starz', 'Showtime', 'Freeform', 'FX',
]);

function clean(raw: string): string {
  return raw.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function applyRules(raw: string, rules: Rule[]): string | null {
  const key = clean(raw);
  for (const [re, name] of rules) if (re.test(key)) return name;
  return null;
}

/** Nombre de plataforma unificado o null si no es una de las que sigue la app. */
export function canonicalPlatform(raw?: string | null): string | null {
  if (!raw) return null;
  return applyRules(raw, PLATFORM_RULES);
}

/**
 * Cadena de emisión con su país. Devuelve el nombre para mostrar y en qué
 * región cuenta (null si es de otro país, p. ej. la ABC japonesa).
 */
export function canonicalNetwork(raw?: string | null, country?: string | null): { name: string; region: Region | null } | null {
  if (!raw || !raw.trim()) return null;
  const c = (country ?? '').toUpperCase();
  if (c === 'ES') {
    return { name: applyRules(raw, ES_NETWORK_RULES) ?? raw.trim(), region: 'es' };
  }
  if (c === 'US') {
    return { name: applyRules(raw, US_NETWORK_RULES) ?? raw.trim(), region: 'us' };
  }
  if (!c) {
    // Canales web sin país (Netflix, Prime Video...): se reconocen por nombre.
    const platform = canonicalPlatform(raw);
    if (platform) return { name: platform, region: US_ORIGIN_PLATFORMS.has(platform) ? 'us' : 'es' };
    return { name: raw.trim(), region: null };
  }
  return { name: `${raw.trim()} (${c})`, region: null };
}

/** Une listas quitando repetidos y aplicando los nombres unificados. */
export function normalizeList(values?: (string | null | undefined)[] | null): string[] {
  if (!Array.isArray(values)) return [];
  const out = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    for (const part of value.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      out.add(canonicalPlatform(trimmed) ?? applyRules(trimmed, US_NETWORK_RULES) ?? trimmed);
    }
  }
  return [...out];
}

/** Compatibilidad con la versión 1. */
export function normalizePlatformOrNetwork(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  return canonicalPlatform(raw) ?? applyRules(raw, US_NETWORK_RULES) ?? applyRules(raw, ES_NETWORK_RULES) ?? raw.trim();
}

/** Búsqueda de cadenas nuevas en TMDB, por turnos. */
export type DiscoverTarget = { label: string; query: string; maxPages: number };

export const DISCOVER_TARGETS: DiscoverTarget[] = [
  // Pedidas en la versión 2
  { label: 'AMC', query: 'with_networks=174', maxPages: 60 },
  { label: 'AMC+', query: 'with_networks=4661', maxPages: 60 },
  { label: 'FX', query: 'with_networks=88|1035', maxPages: 60 },
  { label: 'Starz', query: 'with_networks=318', maxPages: 60 },
  { label: 'Freeform', query: 'with_networks=1267', maxPages: 60 },
  { label: 'Showtime', query: 'with_networks=67', maxPages: 60 },
  { label: 'Paramount+', query: 'with_networks=4330|1709', maxPages: 60 },
  { label: 'Peacock', query: 'with_networks=3353', maxPages: 60 },
  { label: 'Movistar Plus+', query: 'with_networks=6920', maxPages: 60 },
  { label: 'Movistar Plus+ (plataforma)', query: 'watch_region=ES&with_watch_providers=2241|149', maxPages: 30 },
  { label: 'SkyShowtime', query: 'watch_region=ES&with_watch_providers=1773', maxPages: 30 },
  { label: 'Filmin', query: 'watch_region=ES&with_watch_providers=63', maxPages: 30 },
  { label: 'FOX España', query: 'with_networks=2145', maxPages: 30 },
  // Las que ya tenía la app (solo lo más reciente de cada una)
  { label: 'ABC', query: 'with_networks=2', maxPages: 10 },
  { label: 'CBS', query: 'with_networks=16', maxPages: 10 },
  { label: 'NBC', query: 'with_networks=6', maxPages: 10 },
  { label: 'FOX', query: 'with_networks=19', maxPages: 10 },
  { label: 'The CW', query: 'with_networks=71', maxPages: 10 },
  { label: 'HBO', query: 'with_networks=49', maxPages: 10 },
  { label: 'HBO Max', query: 'with_networks=3186', maxPages: 10 },
  { label: 'Netflix', query: 'with_networks=213', maxPages: 15 },
  { label: 'Prime Video', query: 'with_networks=1024', maxPages: 10 },
  { label: 'Disney+', query: 'with_networks=2739', maxPages: 10 },
  { label: 'Hulu', query: 'with_networks=453', maxPages: 10 },
  { label: 'Apple TV', query: 'with_networks=2552', maxPages: 10 },
  { label: 'Antena 3', query: 'with_networks=400|3744', maxPages: 10 },
  { label: 'RTVE', query: 'with_networks=443', maxPages: 10 },
  { label: 'Telecinco', query: 'with_networks=53', maxPages: 10 },
  { label: 'Cuatro', query: 'with_networks=378', maxPages: 5 },
];
