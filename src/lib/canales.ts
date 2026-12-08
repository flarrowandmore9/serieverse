// Cadenas y plataformas que se pueden elegir en la app (Plataformas y Cadenas, Noticias).
// Cada opción lleva los nombres exactos guardados en la base de datos (unificados por la sincronización),
// más las variantes antiguas mientras se termina de actualizar el catálogo.

export type Region = 'all' | 'us' | 'es';
export type Category = 'networks' | 'platforms';
export type Choice = {
  label: string;
  names: string[];
};

// Nombres exactos guardados en la base de datos (unificados por la sincronización),
// más las variantes antiguas mientras se termina de actualizar el catálogo.
const POR_PAIS: Record<Exclude<Region, 'all'>, Record<Category, Choice[]>> = {
  es: {
    networks: [
      { label: 'RTVE', names: ['RTVE', 'TVE', 'La 1', 'La 2'] },
      { label: 'Antena 3', names: ['Antena 3'] },
      { label: 'Telecinco', names: ['Telecinco'] },
      { label: 'Cuatro', names: ['Cuatro'] },
      { label: 'La Sexta', names: ['La Sexta', 'laSexta'] },
      { label: 'AXN', names: ['AXN'] },
      { label: 'FOX España', names: ['FOX España', 'FOX (España)'] },
      { label: 'Movistar Plus+', names: ['Movistar Plus+', 'Movistar Plus', 'Movistar+'] },
      { label: '3Cat', names: ['3Cat', 'TV3'] },
    ],
    platforms: [
      { label: 'Movistar Plus+', names: ['Movistar Plus+', 'Movistar Plus', 'Movistar+'] },
      { label: 'SkyShowtime', names: ['SkyShowtime'] },
      { label: 'Filmin', names: ['Filmin'] },
      { label: 'Netflix', names: ['Netflix'] },
      { label: 'Prime Video', names: ['Prime Video'] },
      { label: 'HBO Max', names: ['HBO Max', 'HBO España'] },
      { label: 'Disney+', names: ['Disney+'] },
      { label: 'Apple TV', names: ['Apple TV'] },
      { label: 'Atresplayer', names: ['Atresplayer', 'ATRESplayer PREMIUM'] },
      { label: 'RTVE Play', names: ['RTVE Play'] },
      { label: 'Mitele', names: ['Mitele', 'Mediaset'] },
      { label: 'Flooxer', names: ['Flooxer'] },
      { label: 'AMC+', names: ['AMC+'] },
    ],
  },
  us: {
    networks: [
      { label: 'ABC', names: ['ABC'] },
      { label: 'CBS', names: ['CBS'] },
      { label: 'NBC', names: ['NBC'] },
      { label: 'FOX', names: ['FOX', 'fox.com'] },
      { label: 'Fox Kids', names: ['Fox Kids', 'Fox Family'] },
      { label: 'The CW', names: ['The CW'] },
      { label: 'AMC', names: ['AMC'] },
      { label: 'FX', names: ['FX', 'FXX'] },
      { label: 'Starz', names: ['Starz'] },
      { label: 'Freeform', names: ['Freeform'] },
      { label: 'Showtime', names: ['Showtime', 'Showtime on Demand'] },
      { label: 'HBO', names: ['HBO'] },
      { label: 'USA Network', names: ['USA Network'] },
      { label: 'Syfy', names: ['Syfy'] },
      { label: 'TNT', names: ['TNT'] },
      { label: 'PBS', names: ['PBS'] },
      { label: 'Comedy Central', names: ['Comedy Central'] },
      { label: 'Nickelodeon', names: ['Nickelodeon', 'Nick Jr.'] },
      { label: 'Disney Channel', names: ['Disney Channel', 'Disney Junior'] },
      { label: 'Cartoon Network', names: ['Cartoon Network', 'Adult Swim'] },
      { label: 'National Geographic', names: ['National Geographic'] },
      { label: 'Discovery', names: ['Discovery', 'discovery+'] },
      { label: 'Investigation Discovery', names: ['Investigation Discovery'] },
      { label: 'The WB', names: ['The WB'] },
    ],
    platforms: [
      { label: 'Netflix', names: ['Netflix'] },
      { label: 'Prime Video', names: ['Prime Video'] },
      { label: 'HBO Max', names: ['HBO Max'] },
      { label: 'Disney+', names: ['Disney+'] },
      { label: 'Hulu', names: ['Hulu'] },
      { label: 'Apple TV', names: ['Apple TV'] },
      { label: 'Paramount+', names: ['Paramount+'] },
      { label: 'Peacock', names: ['Peacock'] },
      { label: 'AMC+', names: ['AMC+'] },
      { label: 'MGM+', names: ['MGM+'] },
      { label: 'BET+', names: ['BET+'] },
      { label: 'Shudder', names: ['Shudder'] },
    ],
  },
};

// Todos los países: cada cadena o plataforma una sola vez, con los nombres de todos los países.
function juntar(listas: Choice[][]): Choice[] {
  const porNombre = new Map<string, Set<string>>();
  for (const lista of listas) {
    for (const c of lista) {
      const nombres = porNombre.get(c.label) ?? new Set<string>();
      c.names.forEach((n) => nombres.add(n));
      porNombre.set(c.label, nombres);
    }
  }
  return [...porNombre.entries()]
    .map(([label, names]) => ({ label, names: [...names] }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }));
}

export const CHOICES: Record<Region, Record<Category, Choice[]>> = {
  all: {
    networks: juntar([POR_PAIS.us.networks, POR_PAIS.es.networks]),
    platforms: juntar([POR_PAIS.us.platforms, POR_PAIS.es.platforms]),
  },
  ...POR_PAIS,
};

/** Todas las cadenas y plataformas, sin repetir (para el filtro de Noticias). */
export const TODAS: Choice[] = juntar([CHOICES.all.networks, CHOICES.all.platforms]);

