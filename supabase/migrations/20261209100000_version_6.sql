-- SerieVerse 6.0
-- 1. Programas de televisión: tipo «programa» (la app solo muestra series, animación y documentales).
-- 2. Fecha de emisión opcional (temporadas anunciadas sin fecha).
-- 3. Calendario: un mes en una sola consulta, con el tipo de episodio ya calculado.
-- 4. Noticias automáticas de renovaciones y cancelaciones.
-- 5. Enlace de descarga del APK (Instalar) y carpeta pública para alojarlo.

-- 1. Programas ----------------------------------------------------------------------------------
-- Marcados por género; la sincronización marca además los que TMDB clasifica como reality, talk show o noticias.
-- Lo que la administradora fije a mano (admin_locked contiene 'tv_type') no se toca.
UPDATE shows SET tv_type = 'programa'
WHERE COALESCE(tv_type, 'scripted') IN ('scripted', 'animation', 'documentary')
  AND genres ~* '(^|,\s*)(Reality|Entrevistas|Noticias)(\s*,|$)'
  AND NOT ('tv_type' = ANY(COALESCE(admin_locked, '{}')));

-- Los widgets públicos (Hoy y España) solo muestran series.
CREATE OR REPLACE FUNCTION public.widget_dia(p_dia date)
 RETURNS TABLE(show_id bigint, title text, poster_url text, network_name text, episode_id integer, season integer, number integer, name text, airdate date, role text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH d AS (
    SELECT DISTINCT ON (e.show_id, e.season, e.number)
      e.show_id, s.title, s.poster_url, s.network_name, e.tvmaze_episode_id, e.season, e.number,
      COALESCE(e.name_es, e.name) AS name, e.airdate,
      CASE WHEN e.role_override = 'spain_premiere' THEN 'spain_premiere'
           ELSE public.sv_episode_role(e.show_id, e.season, e.number, e.role_override) END AS role
    FROM episodes e JOIN shows s ON s.id = e.show_id
    WHERE e.airdate = p_dia AND COALESCE(s.tv_type, 'scripted') IN ('scripted', 'animation', 'documentary')
    ORDER BY e.show_id, e.season, e.number, (e.tvmaze_episode_id < 0), e.tvmaze_episode_id
  )
  SELECT * FROM d
  ORDER BY CASE role WHEN 'series_premiere' THEN 0 WHEN 'season_premiere' THEN 1 WHEN 'spain_premiere' THEN 2
                     WHEN 'season_finale' THEN 3 WHEN 'mid_season_finale' THEN 4 ELSE 5 END, title
  LIMIT 100;
$function$;

CREATE OR REPLACE FUNCTION public.widget_espana(p_from date, p_to date)
 RETURNS TABLE(show_id bigint, title text, poster_url text, network_name text, episode_id integer, season integer, number integer, name text, airdate date, role text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT DISTINCT ON (e.airdate, s.title, e.season, e.number)
    e.show_id, s.title, s.poster_url, s.network_name, e.tvmaze_episode_id, e.season, e.number,
    COALESCE(e.name_es, e.name), e.airdate,
    CASE WHEN e.role_override = 'spain_premiere' THEN 'spain_premiere'
         ELSE public.sv_episode_role(e.show_id, e.season, e.number, e.role_override) END
  FROM episodes e JOIN shows s ON s.id = e.show_id
  WHERE e.airdate BETWEEN p_from AND LEAST(p_to, p_from + 31)
    AND COALESCE(s.tv_type, 'scripted') IN ('scripted', 'animation', 'documentary')
    AND (public.sv_es_network(s.network_name) OR e.role_override = 'spain_premiere')
  ORDER BY e.airdate, s.title, e.season, e.number, (e.tvmaze_episode_id < 0)
  LIMIT 100;
$function$;

-- 2. Fecha opcional ------------------------------------------------------------------------------
ALTER TABLE episodes ALTER COLUMN airdate DROP NOT NULL;

-- 3. Calendario -----------------------------------------------------------------------------------
-- Antes se pedía el tipo de cada episodio a la vista episode_roles, que recorre todo el catálogo
-- (unos 3 s por cada 300 episodios). Aquí solo se miran las temporadas de las series de ese mes.
CREATE OR REPLACE FUNCTION public.calendario_mes(p_desde date, p_hasta date)
RETURNS TABLE (
  tvmaze_episode_id integer, season integer, number integer, name text, name_es text, airdate date,
  runtime integer, role_override text, special_tag text,
  show_id bigint, title text, poster_url text, tv_status text, genres text, tv_type text, network_name text,
  episode_role text
)
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $$
  WITH ep AS (
    SELECT e.* FROM episodes e
    JOIN shows s ON s.id = e.show_id
    WHERE e.airdate BETWEEN p_desde AND p_hasta
      AND COALESCE(s.tv_type, 'scripted') IN ('scripted', 'animation', 'documentary')
  ),
  tam AS (
    SELECT x.show_id, x.season, max(x.number) AS last_number, count(*) AS n
    FROM episodes x
    WHERE (x.show_id, x.season) IN (SELECT DISTINCT ep.show_id, ep.season FROM ep)
    GROUP BY x.show_id, x.season
  )
  SELECT ep.tvmaze_episode_id, ep.season, ep.number, ep.name, ep.name_es, ep.airdate, ep.runtime,
         ep.role_override, ep.special_tag,
         s.id, s.title, s.poster_url, s.tv_status, s.genres, s.tv_type, s.network_name,
         COALESCE(NULLIF(ep.role_override, 'spain_premiere'),
           CASE
             WHEN ep.season = 1 AND ep.number = 1 THEN 'series_premiere'
             WHEN ep.number = 1 THEN 'season_premiere'
             WHEN t.last_number > 40 OR t.n > 40 THEN 'regular'
             WHEN ep.number = t.last_number THEN 'season_finale'
             WHEN t.last_number >= 8 AND ep.number = t.last_number / 2 THEN 'mid_season_finale'
             ELSE 'regular'
           END)
  FROM ep
  JOIN shows s ON s.id = ep.show_id
  JOIN tam t ON t.show_id = ep.show_id AND t.season = ep.season
  ORDER BY ep.airdate, ep.tvmaze_episode_id;
$$;
GRANT EXECUTE ON FUNCTION public.calendario_mes(date, date) TO anon, authenticated;

-- 4. Noticias automáticas -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.noticias_auto (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  show_id bigint NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('renewed', 'canceled')),
  temporada integer,
  fecha date NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/Madrid')::date,
  oculta boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS noticias_auto_unica ON public.noticias_auto (show_id, tipo, COALESCE(temporada, 0));
CREATE INDEX IF NOT EXISTS noticias_auto_fecha ON public.noticias_auto (fecha DESC);
ALTER TABLE public.noticias_auto ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS noticias_auto_leer ON public.noticias_auto;
-- Sin sesión no se puede llamar a is_admin(): cada papel tiene su regla.
CREATE POLICY noticias_auto_leer ON public.noticias_auto FOR SELECT TO anon USING (NOT oculta);
DROP POLICY IF EXISTS noticias_auto_leer_cuenta ON public.noticias_auto;
CREATE POLICY noticias_auto_leer_cuenta ON public.noticias_auto FOR SELECT TO authenticated USING (NOT oculta OR is_admin());
DROP POLICY IF EXISTS noticias_auto_ocultar ON public.noticias_auto;
CREATE POLICY noticias_auto_ocultar ON public.noticias_auto FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
DROP POLICY IF EXISTS noticias_auto_borrar ON public.noticias_auto;
CREATE POLICY noticias_auto_borrar ON public.noticias_auto FOR DELETE TO authenticated USING (is_admin());
GRANT SELECT ON public.noticias_auto TO anon, authenticated;
GRANT UPDATE (oculta), DELETE ON public.noticias_auto TO authenticated;

-- Solo cuentan las series de las cadenas y plataformas de los menús (src/lib/canales.ts)
-- y las que alguien tiene en sus listas.
CREATE OR REPLACE FUNCTION public.sv_serie_seguida(p_show bigint)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM shows s
    WHERE s.id = p_show
      AND COALESCE(s.tv_type, 'scripted') IN ('scripted', 'animation', 'documentary')
      AND (
        s.network_name = ANY(ARRAY['3Cat', 'ABC', 'AMC', 'AMC+', 'ATRESplayer PREMIUM', 'AXN', 'Adult Swim', 'Antena 3', 'Apple TV', 'Atresplayer', 'BET+', 'CBS', 'Cartoon Network', 'Comedy Central', 'Cuatro', 'Discovery', 'Disney Channel', 'Disney Junior', 'Disney+', 'FOX', 'FOX (España)', 'FOX España', 'FX', 'FXX', 'Filmin', 'Flooxer', 'Fox Family', 'Fox Kids', 'Freeform', 'HBO', 'HBO España', 'HBO Max', 'Hulu', 'Investigation Discovery', 'La 1', 'La 2', 'La Sexta', 'MGM+', 'Mediaset', 'Mitele', 'Movistar Plus', 'Movistar Plus+', 'Movistar+', 'NBC', 'National Geographic', 'Netflix', 'Nick Jr.', 'Nickelodeon', 'PBS', 'Paramount+', 'Peacock', 'Prime Video', 'RTVE', 'RTVE Play', 'Showtime', 'Showtime on Demand', 'Shudder', 'SkyShowtime', 'Starz', 'Syfy', 'TNT', 'TV3', 'TVE', 'Telecinco', 'The CW', 'The WB', 'USA Network', 'discovery+', 'fox.com', 'laSexta']::text[])
        OR COALESCE(s.us_platforms, '{}') && ARRAY['3Cat', 'ABC', 'AMC', 'AMC+', 'ATRESplayer PREMIUM', 'AXN', 'Adult Swim', 'Antena 3', 'Apple TV', 'Atresplayer', 'BET+', 'CBS', 'Cartoon Network', 'Comedy Central', 'Cuatro', 'Discovery', 'Disney Channel', 'Disney Junior', 'Disney+', 'FOX', 'FOX (España)', 'FOX España', 'FX', 'FXX', 'Filmin', 'Flooxer', 'Fox Family', 'Fox Kids', 'Freeform', 'HBO', 'HBO España', 'HBO Max', 'Hulu', 'Investigation Discovery', 'La 1', 'La 2', 'La Sexta', 'MGM+', 'Mediaset', 'Mitele', 'Movistar Plus', 'Movistar Plus+', 'Movistar+', 'NBC', 'National Geographic', 'Netflix', 'Nick Jr.', 'Nickelodeon', 'PBS', 'Paramount+', 'Peacock', 'Prime Video', 'RTVE', 'RTVE Play', 'Showtime', 'Showtime on Demand', 'Shudder', 'SkyShowtime', 'Starz', 'Syfy', 'TNT', 'TV3', 'TVE', 'Telecinco', 'The CW', 'The WB', 'USA Network', 'discovery+', 'fox.com', 'laSexta']::text[]
        OR COALESCE(s.es_platforms, '{}') && ARRAY['3Cat', 'ABC', 'AMC', 'AMC+', 'ATRESplayer PREMIUM', 'AXN', 'Adult Swim', 'Antena 3', 'Apple TV', 'Atresplayer', 'BET+', 'CBS', 'Cartoon Network', 'Comedy Central', 'Cuatro', 'Discovery', 'Disney Channel', 'Disney Junior', 'Disney+', 'FOX', 'FOX (España)', 'FOX España', 'FX', 'FXX', 'Filmin', 'Flooxer', 'Fox Family', 'Fox Kids', 'Freeform', 'HBO', 'HBO España', 'HBO Max', 'Hulu', 'Investigation Discovery', 'La 1', 'La 2', 'La Sexta', 'MGM+', 'Mediaset', 'Mitele', 'Movistar Plus', 'Movistar Plus+', 'Movistar+', 'NBC', 'National Geographic', 'Netflix', 'Nick Jr.', 'Nickelodeon', 'PBS', 'Paramount+', 'Peacock', 'Prime Video', 'RTVE', 'RTVE Play', 'Showtime', 'Showtime on Demand', 'Shudder', 'SkyShowtime', 'Starz', 'Syfy', 'TNT', 'TV3', 'TVE', 'Telecinco', 'The CW', 'The WB', 'USA Network', 'discovery+', 'fox.com', 'laSexta']::text[]
        OR EXISTS (SELECT 1 FROM user_list_items l WHERE l.show_id = s.id)
      )
  );
$$;

-- Renovada: llega la primera fila de una temporada nueva (mayor que todas las anteriores) de una serie
-- que ya tenía temporadas. Las series que entran por primera vez en el catálogo no cuentan.
CREATE OR REPLACE FUNCTION public.sv_noticia_renovacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO noticias_auto (show_id, tipo, temporada)
  SELECT n.show_id, 'renewed', n.season
  FROM (SELECT DISTINCT show_id, season FROM nuevos WHERE season > 1) n
  WHERE NOT EXISTS (
          SELECT 1 FROM episodes e
          WHERE e.show_id = n.show_id AND e.season >= n.season
            AND NOT EXISTS (SELECT 1 FROM nuevos x WHERE x.tvmaze_episode_id = e.tvmaze_episode_id))
    AND EXISTS (
          SELECT 1 FROM episodes e
          WHERE e.show_id = n.show_id AND e.season BETWEEN 1 AND n.season - 1
            AND NOT EXISTS (SELECT 1 FROM nuevos x WHERE x.tvmaze_episode_id = e.tvmaze_episode_id))
    AND sv_serie_seguida(n.show_id)
  ON CONFLICT DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Una noticia nunca impide guardar episodios.
  RAISE WARNING 'Noticia de renovación no creada: %', SQLERRM;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS sv_noticia_renovacion ON public.episodes;
CREATE TRIGGER sv_noticia_renovacion AFTER INSERT ON public.episodes
  REFERENCING NEW TABLE AS nuevos FOR EACH STATEMENT EXECUTE FUNCTION public.sv_noticia_renovacion();

-- Cancelada o terminada: la serie pasa a «Ended».
CREATE OR REPLACE FUNCTION public.sv_noticia_final()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.tv_status = 'Ended' AND OLD.tv_status IS NOT NULL AND OLD.tv_status <> 'Ended' AND sv_serie_seguida(NEW.id) THEN
    INSERT INTO noticias_auto (show_id, tipo, temporada)
    VALUES (NEW.id, 'canceled', (SELECT max(season) FROM episodes WHERE show_id = NEW.id AND season > 0))
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Noticia de final no creada: %', SQLERRM;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sv_noticia_final ON public.shows;
CREATE TRIGGER sv_noticia_final AFTER UPDATE OF tv_status ON public.shows
  FOR EACH ROW EXECUTE FUNCTION public.sv_noticia_final();

-- 5. APK ------------------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('descargas', 'descargas', true, 52428800)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO app_settings (key, value)
VALUES ('apk_url', 'https://iokuivkqygkrgnajmcjf.supabase.co/storage/v1/object/public/descargas/SerieVerse.apk')
ON CONFLICT (key) DO NOTHING;
