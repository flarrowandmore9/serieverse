export const TARGET_NETWORKS_AND_PLATFORMS = [
  // EE. UU. / Internacional
  'The CW',
  'ABC',
  'CBS',
  'NBC',
  'FOX',
  'AMC',
  'AMC+',
  'FX',
  'Starz',
  'Freeform',
  'Showtime',
  'Netflix',
  'Prime Video',
  'HBO',
  'HBO Max',
  'Disney',
  'Disney+',
  'Hulu',
  'Apple TV',
  'Paramount',
  'Paramount+',
  'Peacock',
  'SkyShowtime',
  // España
  'RTVE Play',
  'Atresmedia',
  'Mediaset',
  'Movistar Plus+',
  'Filmin',
  'FOX (España)',
] as const;

const ALIAS_MAP: Record<string, string> = {
  // EE. UU. / Internacional
  'cw': 'The CW',
  'the cw': 'The CW',
  'abc': 'ABC',
  'cbs': 'CBS',
  'nbc': 'NBC',
  'fox': 'FOX',
  'fox (us)': 'FOX',
  'amc': 'AMC',
  'amc+': 'AMC+',
  'amc plus': 'AMC+',
  'fx': 'FX',
  'fx networks': 'FX',
  'fxx': 'FX',
  'starz': 'Starz',
  'freeform': 'Freeform',
  'showtime': 'Showtime',
  'netflix': 'Netflix',
  'amazon prime video': 'Prime Video',
  'prime video': 'Prime Video',
  'amazon': 'Prime Video',
  'hbo': 'HBO',
  'hbo max': 'HBO Max',
  'max': 'HBO Max',
  'disney': 'Disney',
  'disney+': 'Disney+',
  'disney plus': 'Disney+',
  'hulu': 'Hulu',
  'apple tv': 'Apple TV',
  'apple tv+': 'Apple TV',
  'apple tv plus': 'Apple TV',
  'paramount': 'Paramount',
  'paramount network': 'Paramount',
  'paramount+': 'Paramount+',
  'paramount plus': 'Paramount+',
  'peacock': 'Peacock',
  'peacock tv': 'Peacock',
  'skyshowtime': 'SkyShowtime',
  'axn': 'AXN',
  'axn españa': 'AXN',
  'axn espana': 'AXN',
  'axn spain': 'AXN',

  // España
  'rtve': 'RTVE Play',
  'rtve play': 'RTVE Play',
  'la 1': 'RTVE Play',
  'la 2': 'RTVE Play',
  'tve': 'RTVE Play',
  'atresmedia': 'Atresmedia',
  'antena 3': 'Atresmedia',
  'atresplayer': 'Atresmedia',
  'atresplayer premium': 'Atresmedia',
  'atresplayer originals': 'Atresmedia',
  'atresmedia televisión': 'Atresmedia',
  'mediaset': 'Mediaset',
  'telecinco': 'Mediaset',
  'cuatro': 'Mediaset',
  'mitele': 'Mediaset',
  'movistar plus+': 'Movistar Plus+',
  'movistar+': 'Movistar Plus+',
  'movistar plus': 'Movistar Plus+',
  'movistar': 'Movistar Plus+',
  'filmin': 'Filmin',
  'fox españa': 'FOX (España)',
  'fox espana': 'FOX (España)',
  'fox (españa)': 'FOX (España)',
  'fox spain': 'FOX (España)',
};

export function normalizePlatformOrNetwork(rawName?: string | null): string | null {
  if (!rawName) return null;
  const cleaned = rawName.trim();
  if (!cleaned) return null;

  const key = cleaned.toLowerCase();
  if (ALIAS_MAP[key]) return ALIAS_MAP[key];

  // Coincidencia parcial: gana el alias que aparece antes en el texto y, a igualdad,
  // el más largo. Así "Starz Amazon Channel" -> Starz, "AMC+ Amazon Channel" -> AMC+
  // y "SkyShowtime Spain" -> SkyShowtime (y no Showtime).
  let best: { index: number; length: number; canonical: string } | null = null;
  for (const [aliasKey, canonical] of Object.entries(ALIAS_MAP)) {
    if (aliasKey.length < 3) continue;
    const index = key.indexOf(aliasKey);
    if (index === -1) continue;
    if (!best || index < best.index || (index === best.index && aliasKey.length > best.length)) {
      best = { index, length: aliasKey.length, canonical };
    }
  }
  if (best) return best.canonical;

  return cleaned;
}

/**
 * IDs de proveedores de TMDB cuyo nombre público no coincide con el nombre canónico
 * que usa SerieVerse. Compartido entre la app y la función de sincronización.
 */
export const TMDB_PROVIDER_NAMES: Record<number, string> = {
  8: 'Netflix',
  119: 'Prime Video',
  337: 'Disney+',
  350: 'Apple TV',
  531: 'Paramount+',
  1773: 'SkyShowtime',
  149: 'Movistar Plus+',
  63: 'Filmin',
  384: 'HBO Max',
  15: 'Hulu',
  386: 'Peacock',
  528: 'AMC+',
};

export function normalizeList(values?: (string | null | undefined)[] | null): string[] {
  if (!Array.isArray(values)) return [];
  const result = new Set<string>();
  for (const item of values) {
    if (!item) continue;
    for (const part of item.split(',')) {
      const norm = normalizePlatformOrNetwork(part);
      if (norm) result.add(norm);
    }
  }
  return Array.from(result);
}