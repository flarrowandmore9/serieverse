-- Copias de seguridad de cada usuario: carpetas, lista y episodios vistos.
-- La copia guarda cada serie con todos sus identificadores y cada episodio por temporada y número,
-- así se puede recuperar aunque la serie o el episodio hayan cambiado de id en el catálogo.

CREATE OR REPLACE FUNCTION public.sv_serie_de_copia(p jsonb)
RETURNS bigint
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $$
  SELECT coalesce(
    (SELECT s.id FROM shows s
      WHERE s.id = (p->>'id')::bigint
        AND (p->>'tmdb_id' IS NULL OR s.tmdb_id IS NULL OR s.tmdb_id = (p->>'tmdb_id')::int)
        AND (p->>'tvmaze_id' IS NULL OR s.tvmaze_id IS NULL OR s.tvmaze_id = (p->>'tvmaze_id')::int)),
    (SELECT s.id FROM shows s WHERE p->>'tmdb_id' IS NOT NULL AND s.tmdb_id = (p->>'tmdb_id')::int LIMIT 1),
    (SELECT s.id FROM shows s WHERE p->>'tvmaze_id' IS NOT NULL AND s.tvmaze_id = (p->>'tvmaze_id')::int LIMIT 1),
    (SELECT s.id FROM shows s WHERE coalesce(p->>'titulo', '') <> '' AND s.title_search = sv_fold(p->>'titulo') ORDER BY s.id LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.my_backup()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'app', 'SerieVerse',
    'formato', 1,
    'creada', now(),
    'carpetas', coalesce((SELECT jsonb_agg(f.name ORDER BY f.created_at) FROM user_folders f WHERE f.user_id = auth.uid()), '[]'::jsonb),
    'lista', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'serie', jsonb_build_object('id', s.id, 'tmdb_id', s.tmdb_id, 'tvmaze_id', s.tvmaze_id, 'titulo', s.title),
        'carpeta', l.folder) ORDER BY l.created_at)
      FROM user_list_items l JOIN shows s ON s.id = l.show_id
      WHERE l.user_id = auth.uid()), '[]'::jsonb),
    'vistos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('serie', t.serie, 'episodios', t.eps))
      FROM (
        SELECT jsonb_build_object('id', s.id, 'tmdb_id', s.tmdb_id, 'tvmaze_id', s.tvmaze_id, 'titulo', s.title) AS serie,
               jsonb_agg(jsonb_build_array(e.season, e.number, w.episode_id, w.watched_at) ORDER BY e.season, e.number) AS eps
        FROM user_watched w
        JOIN episodes e ON e.tvmaze_episode_id = w.episode_id
        JOIN shows s ON s.id = w.show_id
        WHERE w.user_id = auth.uid()
        GROUP BY s.id
      ) t), '[]'::jsonb)
  )
  WHERE auth.uid() IS NOT NULL;
$$;

-- Recupera una copia sin borrar nada: añade lo que falte.
CREATE OR REPLACE FUNCTION public.restore_backup(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  uid uuid := auth.uid();
  n_carpetas int := 0;
  n_lista int := 0;
  n_vistos int := 0;
  n_perdidas int := 0;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Inicia sesión'; END IF;
  IF p->>'app' IS DISTINCT FROM 'SerieVerse' THEN RAISE EXCEPTION 'Este archivo no es una copia de SerieVerse'; END IF;

  INSERT INTO user_folders (user_id, name)
  SELECT DISTINCT uid, c FROM (
    SELECT jsonb_array_elements_text(coalesce(p->'carpetas', '[]'::jsonb)) AS c
    UNION
    SELECT x->>'carpeta' FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
  ) t
  WHERE c IS NOT NULL AND char_length(c) BETWEEN 1 AND 40
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n_carpetas = ROW_COUNT;

  WITH l AS (
    SELECT sv_serie_de_copia(x->'serie') AS sid, coalesce(nullif(x->>'carpeta', ''), 'Favoritas') AS carpeta
    FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
  )
  INSERT INTO user_list_items (user_id, show_id, folder)
  SELECT DISTINCT ON (sid) uid, sid, carpeta FROM l WHERE sid IS NOT NULL
  ON CONFLICT (user_id, show_id) DO NOTHING;
  GET DIAGNOSTICS n_lista = ROW_COUNT;

  WITH g AS (
    SELECT sv_serie_de_copia(x->'serie') AS sid, x->'episodios' AS eps
    FROM jsonb_array_elements(coalesce(p->'vistos', '[]'::jsonb)) x
  ),
  e AS (
    SELECT g.sid, (ep->>0)::int AS temporada, (ep->>1)::int AS numero, (ep->>2)::int AS id_copia,
           nullif(ep->>3, '')::timestamptz AS cuando
    FROM g, jsonb_array_elements(g.eps) ep
    WHERE g.sid IS NOT NULL
  ),
  m AS (
    SELECT e.cuando, coalesce(
      (SELECT x.tvmaze_episode_id FROM episodes x
        WHERE x.show_id = e.sid AND x.season = e.temporada AND x.number = e.numero
        ORDER BY (x.tvmaze_episode_id > 0) DESC, (x.tvmaze_episode_id <= -1000000000) DESC LIMIT 1),
      (SELECT x.tvmaze_episode_id FROM episodes x WHERE x.tvmaze_episode_id = e.id_copia)
    ) AS eid
    FROM e
  )
  INSERT INTO user_watched (user_id, episode_id, show_id, watched_at)
  SELECT DISTINCT ON (m.eid) uid, m.eid, x.show_id, coalesce(m.cuando, now())
  FROM m JOIN episodes x ON x.tvmaze_episode_id = m.eid
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n_vistos = ROW_COUNT;

  SELECT count(*) INTO n_perdidas FROM (
    SELECT x->'serie' AS s FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
    UNION
    SELECT x->'serie' FROM jsonb_array_elements(coalesce(p->'vistos', '[]'::jsonb)) x
  ) t WHERE sv_serie_de_copia(t.s) IS NULL;

  RETURN jsonb_build_object('carpetas', n_carpetas, 'lista', n_lista, 'vistos', n_vistos, 'sin_encontrar', n_perdidas);
END;
$$;

REVOKE ALL ON FUNCTION public.my_backup() FROM public, anon;
REVOKE ALL ON FUNCTION public.restore_backup(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_backup() TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_backup(jsonb) TO authenticated;
