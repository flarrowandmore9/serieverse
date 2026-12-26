export type Character = {
  actor: string;
  character: string;
  image: string;
};

export type ShowListItem = {
  id: number;
  tvmaze_id: number | null;
  title: string;
  poster_url: string | null;
  synopsis_es: string | null;
  genres: string | null;
  tv_status: string | null;
  show_type?: string | null;      // 'SpinOff', 'Reboot', etc.
  franchise?: string | null;
  premiered: string | null;
  rating: number | null;
  imdb_id: string | null;
  network_name: string | null;
  us_platforms: string[];
  es_platforms: string[];
};

export type Show = ShowListItem & {
  synopsis_source: string | null;
  ended: string | null;
  runtime: number | null;
  characters: Character[] | null;
  tmdb_id?: number | null;
  trailer_key?: string | null;
  trailer_lang?: string | null;
  admin_locked?: string[] | null;
  /** Títulos en otros idiomas (7.1). El que se ve siempre es «title». */
  original_title?: string | null;
  original_language?: string | null;
  title_en?: string | null;
  title_es?: string | null;
  /** scripted, animation, documentary, programa (concursos, realities…) o movie. */
  tv_type?: string | null;
};

export type ShowProgress = {
  show_id: number;
  title: string;
  poster_url: string | null;
  network_name: string | null;
  folder: string | null;
  aired: number;
  watched: number;
  last_watched_at: string | null;
  next_episode_id: number | null;
  next_season: number | null;
  next_number: number | null;
  next_name: string | null;
  next_airdate: string | null;
  upcoming_airdate: string | null;
};

/** Seguir viendo (7.3): progreso más la temporada actual y el estado guardado. */
export type EstadoSeguir = 'pausada' | 'quitada' | 'retomada';
export type SeguirItem = ShowProgress & {
  season: number | null;
  season_aired: number;
  season_watched: number;
  season_total: number;
  upcoming_season: number | null;
  upcoming_number: number | null;
  upcoming_name: string | null;
  estado: EstadoSeguir | null;
  estado_cambiado: string | null;
};

export type WatchStats = {
  episodes: number;
  minutes: number;
  shows_finished: number;
  shows_started: number;
};

export type SpecialTag = 'crossover' | 'halloween' | 'christmas' | 'special' | null;

export type Episode = {
  tvmaze_episode_id: number;
  season: number;
  number: number;
  name: string | null;
  airdate: string | null;
  runtime: number | null;
  episode_type?: string | null;
  role_override?: EpisodeRole | null;
  special_tag?: SpecialTag;
  overview?: string | null;
  name_es?: string | null;
  overview_lang?: string | null;
};

export type EpisodeRole = 'series_premiere' | 'season_premiere' | 'season_finale' | 'mid_season_finale' | 'regular';

export type CalendarEpisode = Episode & {
  role: EpisodeRole;
  show: {
    id: number;
    title: string;
    poster_url: string | null;
    tv_status: string | null;
  };
};

export type Profile = {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  is_admin: boolean;
  notify?: boolean;
  created_at: string;
};

export type ListMembership = {
  id: number;
  folder: string;
};

export type ListEntry = ListMembership & {
  show: Pick<ShowListItem, 'id' | 'title' | 'poster_url' | 'tv_status' | 'us_platforms' | 'es_platforms'>;
};

export const SUGGESTION_STATUSES = ['Por hacer', 'Prioridad', 'En proceso', 'Completada'] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export type ViewId = 'catalog' | 'calendar' | 'platforms' | 'library' | 'suggestions' | 'news' | 'admin' | 'account';

export type Suggestion = {
  id: number;
  name: string;
  email: string | null;
  message: string;
  status: SuggestionStatus;
  created_at: string;
};
