// Carteles en el tamaño justo: las miniaturas pesan entre 7 y 50 veces menos que el original.
export type PosterSize = 'xs' | 'sm' | 'md' | 'lg';

const TMDB_SIZES: Record<PosterSize, string> = { xs: 'w92', sm: 'w185', md: 'w342', lg: 'w500' };

export function posterSrc(url: string | null | undefined, size: PosterSize = 'md'): string | null {
  if (!url) return null;
  if (url.includes('image.tmdb.org/t/p/')) {
    return url.replace(/\/t\/p\/(original|w\d+)\//, `/t/p/${TMDB_SIZES[size]}/`);
  }
  if (url.includes('static.tvmaze.com/uploads/images/')) {
    return size === 'lg'
      ? url.replace('/original_untouched/', '/original_untouched/')
      : url.replace('/original_untouched/', '/medium_portrait/');
  }
  return url;
}
