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
];

export function statusLabel(status: string | null): { label: string; className: string } {
  switch (status) {
    case 'Running':
      return { label: 'En Emisión', className: 'bg-pastel-sage text-emerald-800 dark:bg-pastel-sageDark dark:text-emerald-200' };
    case 'In Development':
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

export type ShowMeta = {
  show_type?: string | null;
  franchise?: string | null;
};

const META_REGEX = /\n?\[\[sv_meta:([^\]]+)\]\]\s*$/i;

export function parseSynopsisAndMeta(
  synopsisEs: string | null | undefined,
  fallback?: ShowMeta,
): { cleanSynopsis: string | null; showType: string | null; franchise: string | null } {
  const raw = synopsisEs ?? '';
  const match = raw.match(META_REGEX);
  const cleanSynopsis = (match ? raw.replace(META_REGEX, '') : raw).trim() || null;

  let parsedType: string | null = null;
  let parsedFranchise: string | null = null;

  if (match?.[1]) {
    for (const part of match[1].split('|')) {
      const [k, ...rest] = part.split('=');
      const val = decodeURIComponent(rest.join('=').trim());
      if (!val) continue;
      if (k.trim() === 'show_type') parsedType = val;
      if (k.trim() === 'franchise') parsedFranchise = val;
    }
  }

  return {
    cleanSynopsis,
    showType: parsedType ?? fallback?.show_type ?? null,
    franchise: parsedFranchise ?? fallback?.franchise ?? null,
  };
}

export function attachMetaToSynopsis(
  synopsisEs: string | null | undefined,
  meta: ShowMeta,
): string | null {
  const { cleanSynopsis } = parseSynopsisAndMeta(synopsisEs);
  const parts: string[] = [];
  if (meta.show_type && meta.show_type.trim()) {
    parts.push(`show_type=${encodeURIComponent(meta.show_type.trim())}`);
  }
  if (meta.franchise && meta.franchise.trim()) {
    parts.push(`franchise=${encodeURIComponent(meta.franchise.trim())}`);
  }

  if (parts.length === 0) return cleanSynopsis;
  const tag = `[[sv_meta:${parts.join('|')}]]`;
  return cleanSynopsis ? `${cleanSynopsis}\n${tag}` : tag;
}