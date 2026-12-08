-- Datos públicos para los widgets que funcionan sin iniciar sesión.

-- Papel del episodio calculado solo para las filas pedidas (la vista episode_roles recorre todo).
CREATE OR REPLACE FUNCTION public.sv_episode_role(p_show bigint, p_season integer, p_number integer, p_override text)
RETURNS text LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(
    NULLIF(p_override, 'spain_premiere'),
    CASE
      WHEN p_season = 1 AND p_number = 1 THEN 'series_premiere'
      WHEN p_number = 1 THEN 'season_premiere'
      WHEN sz.last_number > 40 OR sz.episode_count > 40 THEN 'regular'
      WHEN p_number = sz.last_number THEN 'season_finale'
      WHEN sz.last_number >= 8 AND p_number = (sz.last_number / 2) THEN 'mid_season_finale'
      ELSE 'regular'
    END)
  FROM (SELECT max(number) AS last_number, count(*) AS episode_count
        FROM episodes WHERE show_id = p_show AND season = p_season) sz;
$$;

-- Cadenas y plataformas de España (los nombres que pone la sincronización).
CREATE OR REPLACE FUNCTION public.sv_es_network(p_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_name IN ('RTVE', 'RTVE Play', 'Antena 3', 'Atresplayer', 'La Sexta', 'Telecinco', 'Cuatro', 'Mediaset',
                    'Mitele', 'FOX España', 'AXN', 'AMC España', 'Movistar Plus+', 'Filmin', 'SkyShowtime');
$$;

-- Lo que se emite un día, sin repetir episodios. Primero estrenos y finales.
CREATE OR REPLACE FUNCTION public.widget_dia(p_dia date)
RETURNS TABLE (show_id bigint, title text, poster_url text, network_name text, episode_id integer,
               season integer, number integer, name text, airdate date, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (
    SELECT DISTINCT ON (e.show_id, e.season, e.number)
      e.show_id, s.title, s.poster_url, s.network_name, e.tvmaze_episode_id, e.season, e.number,
      COALESCE(e.name_es, e.name) AS name, e.airdate,
      CASE WHEN e.role_override = 'spain_premiere' THEN 'spain_premiere'
           ELSE public.sv_episode_role(e.show_id, e.season, e.number, e.role_override) END AS role
    FROM episodes e JOIN shows s ON s.id = e.show_id
    WHERE e.airdate = p_dia AND COALESCE(s.tv_type, '') <> 'movie'
    ORDER BY e.show_id, e.season, e.number, (e.tvmaze_episode_id < 0), e.tvmaze_episode_id
  )
  SELECT * FROM d
  ORDER BY CASE role WHEN 'series_premiere' THEN 0 WHEN 'season_premiere' THEN 1 WHEN 'spain_premiere' THEN 2
                     WHEN 'season_finale' THEN 3 WHEN 'mid_season_finale' THEN 4 ELSE 5 END, title
  LIMIT 100;
$$;
GRANT EXECUTE ON FUNCTION public.widget_dia(date) TO anon, authenticated;

-- Lo que se emite en cadenas y plataformas españolas, más los estrenos en España marcados a mano.
CREATE OR REPLACE FUNCTION public.widget_espana(p_from date, p_to date)
RETURNS TABLE (show_id bigint, title text, poster_url text, network_name text, episode_id integer,
               season integer, number integer, name text, airdate date, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT ON (e.airdate, s.title, e.season, e.number)
    e.show_id, s.title, s.poster_url, s.network_name, e.tvmaze_episode_id, e.season, e.number,
    COALESCE(e.name_es, e.name), e.airdate,
    CASE WHEN e.role_override = 'spain_premiere' THEN 'spain_premiere'
         ELSE public.sv_episode_role(e.show_id, e.season, e.number, e.role_override) END
  FROM episodes e JOIN shows s ON s.id = e.show_id
  WHERE e.airdate BETWEEN p_from AND LEAST(p_to, p_from + 31)
    AND COALESCE(s.tv_type, '') <> 'movie'
    AND (public.sv_es_network(s.network_name) OR e.role_override = 'spain_premiere')
  ORDER BY e.airdate, s.title, e.season, e.number, (e.tvmaze_episode_id < 0)
  LIMIT 100;
$$;
GRANT EXECUTE ON FUNCTION public.widget_espana(date, date) TO anon, authenticated;
