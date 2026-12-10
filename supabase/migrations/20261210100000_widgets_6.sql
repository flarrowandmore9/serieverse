-- SerieVerse 6.0 · Datos de los widgets nuevos (Mis listas por carpeta y Seguir viendo).
-- Igual que los demás widget_*: entran con la clave privada del widget, nunca con la contraseña.

-- Carpetas de la cuenta, en el mismo orden que en la app, con cuántas series tiene cada una.
CREATE OR REPLACE FUNCTION public.widget_carpetas(p_key uuid)
RETURNS TABLE (folder text, series integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH u AS (SELECT public.widget_user(p_key) AS uid),
  nombres AS (
    SELECT f.name AS folder, min(f.created_at) AS orden FROM user_folders f, u WHERE f.user_id = u.uid GROUP BY f.name
    UNION ALL
    SELECT li.folder, now() + interval '1 day' FROM user_list_items li, u
    WHERE li.user_id = u.uid AND li.folder IS NOT NULL GROUP BY li.folder
  )
  SELECT n.folder,
         (SELECT count(*) FROM user_list_items li, u WHERE li.user_id = u.uid AND li.folder = n.folder)::int
  FROM (SELECT folder, min(orden) AS orden FROM nombres GROUP BY folder) n
  ORDER BY n.orden, n.folder;
$$;

-- Series de una carpeta (la última añadida primero), con lo pendiente de las ya empezadas
-- y la fecha del próximo episodio que se emite.
CREATE OR REPLACE FUNCTION public.widget_carpeta(p_key uuid, p_folder text)
RETURNS TABLE (show_id bigint, title text, poster_url text, pending integer, upcoming date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH u AS (SELECT public.widget_user(p_key) AS uid)
  SELECT p.show_id, p.title, p.poster_url,
         CASE WHEN p.watched > 0 THEN GREATEST(p.aired - p.watched, 0) ELSE 0 END,
         p.upcoming_airdate
  FROM u
  CROSS JOIN LATERAL public.progress_for(u.uid) p
  JOIN user_list_items li ON li.user_id = u.uid AND li.show_id = p.show_id AND li.folder = p_folder
  WHERE u.uid IS NOT NULL
  ORDER BY li.created_at DESC;
$$;

-- Una serie cada vez, con el progreso de su temporada.
--   'seguir':  el siguiente episodio ya emitido de las series empezadas (la última vista primero).
--   'proximo': el siguiente episodio que se emite de cada serie de Mis Listas (el más cercano primero).
CREATE OR REPLACE FUNCTION public.widget_seguir(p_key uuid, p_modo text DEFAULT 'seguir')
RETURNS TABLE (
  show_id bigint, title text, poster_url text, network_name text,
  episode_id integer, season integer, number integer, name text, airdate date, upcoming date,
  season_total integer, season_seen integer, pending integer
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH u AS (SELECT public.widget_user(p_key) AS uid),
  base AS (
    SELECT p.* FROM u CROSS JOIN LATERAL public.progress_for(u.uid) p WHERE u.uid IS NOT NULL
  ),
  elegidos AS (
    SELECT b.show_id, b.title, b.poster_url, b.network_name,
           b.next_episode_id AS episode_id, b.next_season AS season, b.next_number AS number, b.next_name AS name,
           b.next_airdate AS airdate, b.upcoming_airdate AS upcoming,
           GREATEST(b.aired - b.watched, 0) AS pending,
           b.last_watched_at AS orden_t, NULL::date AS orden_d
    FROM base b
    WHERE p_modo = 'seguir' AND b.watched > 0 AND b.next_episode_id IS NOT NULL AND b.next_airdate <= current_date
    UNION ALL
    SELECT b.show_id, b.title, b.poster_url, b.network_name,
           e.tvmaze_episode_id, e.season, e.number, e.name, e.airdate, e.airdate,
           GREATEST(b.aired - b.watched, 0), NULL::timestamptz, e.airdate
    FROM base b
    CROSS JOIN u
    JOIN LATERAL (
      SELECT x.tvmaze_episode_id, x.season, x.number, x.name, x.airdate
      FROM episodes x
      WHERE x.show_id = b.show_id AND x.season > 0 AND x.airdate >= current_date
        AND NOT EXISTS (SELECT 1 FROM user_watched w WHERE w.user_id = u.uid AND w.episode_id = x.tvmaze_episode_id)
      ORDER BY x.airdate, x.season, x.number, (x.tvmaze_episode_id < 0), x.tvmaze_episode_id
      LIMIT 1
    ) e ON true
    WHERE p_modo = 'proximo'
  )
  SELECT el.show_id, el.title, el.poster_url, el.network_name,
         el.episode_id, el.season, el.number, el.name, el.airdate, el.upcoming,
         (SELECT count(DISTINCT x.number) FROM episodes x WHERE x.show_id = el.show_id AND x.season = el.season)::int,
         (SELECT count(DISTINCT x.number)
            FROM user_watched w JOIN episodes x ON x.tvmaze_episode_id = w.episode_id
            WHERE w.user_id = (SELECT uid FROM u) AND x.show_id = el.show_id AND x.season = el.season)::int,
         el.pending
  FROM elegidos el
  ORDER BY el.orden_t DESC NULLS LAST, el.orden_d ASC NULLS LAST, el.title
  LIMIT 20;
$$;

GRANT EXECUTE ON FUNCTION public.widget_carpetas(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.widget_carpeta(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.widget_seguir(uuid, text) TO anon, authenticated;
