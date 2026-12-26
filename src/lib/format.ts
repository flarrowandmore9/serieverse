export function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function monthBounds(year: number, monthIndex: number) {
  return {
    start: toIsoDate(new Date(year, monthIndex, 1)),
    end: toIsoDate(new Date(year, monthIndex + 1, 0)),
  };
}

export function parseIsoDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(iso: string | null): string {
  if (!iso) return 'Por confirmar';
  return parseIsoDate(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const SHOW_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Sin Datos' },
  { value: 'Running', label: 'En Emisión' },
  { value: 'In Development', label: 'En Desarrollo' },
  { value: 'To Be Determined', label: 'Por Confirmar' },
  { value: 'Pilot', label: 'Por Estrenar' },
  { value: 'Ended', label: 'Terminada' },
];

export const SHOW_TYPES_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Serie independiente' },
  { value: 'SpinOff', label: 'Spin-off' },
  { value: 'Reboot', label: 'Reboot' },
  { value: 'Secuela', label: 'Secuela' },
  { value: 'Precuela', label: 'Precuela' },
  { value: 'Anthology', label: 'Antología' },
  { value: 'Miniserie', label: 'Miniserie' },
  { value: 'Serie Diaria', label: 'Serie Diaria' },
];

/** Nombre que se ve de un tipo guardado, también de los que se guardaron con nombres antiguos. */
const TIPOS_ANTIGUOS: Record<string, string> = { Miniseries: 'Miniserie' };
export function nombreTipoSerie(tipo: string | null | undefined): string | null {
  if (!tipo) return null;
  return SHOW_TYPES_OPTIONS.find((o) => o.value === tipo)?.label ?? TIPOS_ANTIGUOS[tipo] ?? tipo;
}

export function statusLabel(status: string | null): { label: string; className: string } {
  switch (status) {
    case 'Running':
    case 'Returning Series':
      return { label: 'En Emisión', className: 'bg-pastel-sage text-emerald-800 dark:bg-pastel-sageDark dark:text-emerald-200' };
    case 'In Development':
    case 'In Production':
    case 'Planned':
      return { label: 'En Desarrollo', className: 'bg-pastel-rose text-rose-800 dark:bg-pastel-roseDark dark:text-rose-200' };
    case 'To Be Determined':
      return { label: 'Por Confirmar', className: 'bg-pastel-gold text-amber-800 dark:bg-pastel-goldDark dark:text-amber-200' };
    case 'Pilot':
      return { label: 'Por Estrenar', className: 'bg-pastel-lavender text-slate-700 dark:bg-pastel-lavenderDark dark:text-slate-200' };
    case 'Ended':
    case 'Canceled':
      return { label: 'Terminada', className: 'bg-pastel-lavender text-slate-700 dark:bg-pastel-lavenderDark dark:text-slate-200' };
    default:
      return { label: 'Sin Datos', className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' };
  }
}

export function formatPlatforms(list: string[]): string {
  return list.length > 0 ? list.join(', ') : 'Sin datos';
}

export function parsePlatformInput(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const ZW_MARK_START = '\u200B\u200C';
const ZW_MARK_END = '\u200C\u200B';

export function extractShowExtras(synopsis: string | null | undefined): {
  cleanSynopsis: string | null;
  showType: string | null;
  franchise: string | null;
} {
  if (!synopsis) {
    return { cleanSynopsis: null, showType: null, franchise: null };
  }

  const startIdx = synopsis.indexOf(ZW_MARK_START);
  const endIdx = startIdx !== -1 ? synopsis.indexOf(ZW_MARK_END, startIdx + ZW_MARK_START.length) : -1;

  if (startIdx === -1 || endIdx === -1) {
    return { cleanSynopsis: synopsis, showType: null, franchise: null };
  }

  const cleanSynopsis = synopsis.slice(0, startIdx).trimEnd() || null;
  const payload = synopsis.slice(startIdx + ZW_MARK_START.length, endIdx);

  try {
    const parsed = JSON.parse(payload) as { show_type?: string | null; franchise?: string | null };
    return {
      cleanSynopsis,
      showType: parsed.show_type?.trim() || null,
      franchise: parsed.franchise?.trim() || null,
    };
  } catch {
    return { cleanSynopsis, showType: null, franchise: null };
  }
}

export function embedShowExtras(
  synopsis: string | null | undefined,
  extras: { show_type?: string | null; franchise?: string | null },
): string | null {
  const { cleanSynopsis } = extractShowExtras(synopsis);
  const showType = extras.show_type?.trim() || null;
  const franchise = extras.franchise?.trim() || null;

  if (!showType && !franchise) {
    return cleanSynopsis;
  }

  const encoded = JSON.stringify({ show_type: showType, franchise });
  const baseText = cleanSynopsis ?? '';
  return `${baseText}${ZW_MARK_START}${encoded}${ZW_MARK_END}`;
}

// Géneros en español aunque vengan en inglés (TVMaze) o sin traducir (TMDB).
const GENRE_ES: Record<string, string> = {
  'Action & Adventure': 'Acción y aventura', 'Sci-Fi & Fantasy': 'Ciencia ficción y fantasía',
  'War & Politics': 'Bélica y política', Kids: 'Infantil', News: 'Noticias', Soap: 'Telenovela', Talk: 'Entrevistas',
  Comedy: 'Comedia', Crime: 'Crimen', Thriller: 'Suspense', Mystery: 'Misterio', 'Science-Fiction': 'Ciencia ficción',
  Fantasy: 'Fantasía', Horror: 'Terror', Action: 'Acción', Adventure: 'Aventura', Family: 'Familia', Medical: 'Médica',
  Supernatural: 'Sobrenatural', Espionage: 'Espionaje', War: 'Bélica', History: 'Historia', Children: 'Infantil',
  Sports: 'Deporte', Music: 'Música', Nature: 'Naturaleza', Food: 'Cocina', Travel: 'Viajes', Animation: 'Animación',
  Documentary: 'Documental',
};

export function genresEs(genres: string | null | undefined): string | null {
  if (!genres) return null;
  const list = genres.split(',').map((g) => g.trim()).filter(Boolean).map((g) => GENRE_ES[g] ?? g);
  return [...new Set(list)].join(', ') || null;
}