-- 7.2 parte 3: especiales de cada serie (documentales, entrevistas, especiales
-- fuera de temporada). Van aparte de los episodios: no cuentan en el progreso
-- de las temporadas, ni en Seguir viendo, ni en los widgets.

create table if not exists public.show_extras (
  id bigint generated always as identity primary key,
  show_id bigint not null references public.shows(id) on delete cascade,
  tipo text not null default 'especial' check (tipo in ('especial', 'documental', 'entrevista', 'otro')),
  titulo text not null check (char_length(btrim(titulo)) between 1 and 200),
  fecha date,
  duracion int check (duracion is null or duracion between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists show_extras_show_idx on public.show_extras (show_id, fecha);

alter table public.show_extras enable row level security;
drop policy if exists "especiales visibles" on public.show_extras;
create policy "especiales visibles" on public.show_extras for select to anon, authenticated using (true);
drop policy if exists "especiales administradora" on public.show_extras;
create policy "especiales administradora" on public.show_extras for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select on public.show_extras to anon, authenticated;
grant insert, update, delete on public.show_extras to authenticated;

create table if not exists public.user_extras_watched (
  user_id uuid not null references auth.users(id) on delete cascade,
  extra_id bigint not null references public.show_extras(id) on delete cascade,
  watched_at timestamptz not null default now(),
  primary key (user_id, extra_id)
);
alter table public.user_extras_watched enable row level security;
drop policy if exists "especiales vistos propios" on public.user_extras_watched;
create policy "especiales vistos propios" on public.user_extras_watched for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.user_extras_watched to authenticated;

-- Fusión de una serie creada a mano con la sincronizada: los especiales pasan a la real.
CREATE OR REPLACE FUNCTION public.merge_duplicate_show(p_manual bigint, p_real bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE episodes r SET role_override = COALESCE(r.role_override, m.role_override), special_tag = COALESCE(r.special_tag, m.special_tag)
  FROM episodes m WHERE m.show_id = p_manual AND r.show_id = p_real AND r.season = m.season AND r.number = m.number;

  INSERT INTO user_watched (user_id, episode_id, show_id, watched_at)
  SELECT DISTINCT ON (w.user_id, r.tvmaze_episode_id) w.user_id, r.tvmaze_episode_id, p_real, w.watched_at
  FROM user_watched w JOIN episodes m ON m.tvmaze_episode_id = w.episode_id
  JOIN episodes r ON r.show_id = p_real AND r.season = m.season AND r.number = m.number
  WHERE w.show_id = p_manual
  ON CONFLICT DO NOTHING;

  INSERT INTO user_list_items (user_id, show_id, folder)
  SELECT user_id, p_real, folder FROM user_list_items WHERE show_id = p_manual
  ON CONFLICT DO NOTHING;

  UPDATE show_extras SET show_id = p_real WHERE show_id = p_manual;

  UPDATE app_settings SET value = regexp_replace(value, '"showId":\s*' || p_manual || '\y', '"showId":' || p_real, 'g')
  WHERE value ~ ('"showId":\s*' || p_manual || '\y');

  DELETE FROM shows WHERE id = p_manual;
END;
$function$;

-- Copia de seguridad: añade los especiales vistos (clave «especiales»).
CREATE OR REPLACE FUNCTION public.my_backup()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      ) t), '[]'::jsonb),
    'especiales', coalesce((
      SELECT jsonb_agg(jsonb_build_object('serie', t.serie, 'vistos', t.vistos))
      FROM (
        SELECT jsonb_build_object('id', s.id, 'tmdb_id', s.tmdb_id, 'tvmaze_id', s.tvmaze_id, 'titulo', s.title) AS serie,
               jsonb_agg(jsonb_build_array(x.tipo, x.titulo, x.id, w.watched_at) ORDER BY x.fecha NULLS LAST, x.id) AS vistos
        FROM user_extras_watched w
        JOIN show_extras x ON x.id = w.extra_id
        JOIN shows s ON s.id = x.show_id
        WHERE w.user_id = auth.uid()
        GROUP BY s.id
      ) t), '[]'::jsonb)
  )
  WHERE auth.uid() IS NOT NULL;
$function$;

CREATE OR REPLACE FUNCTION public.restore_backup(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  n_carpetas int := 0;
  n_lista int := 0;
  n_vistos int := 0;
  n_especiales int := 0;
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

  -- Especiales vistos: por serie, tipo y título; si no, por su id.
  WITH g AS (
    SELECT sv_serie_de_copia(x->'serie') AS sid, x->'vistos' AS vs
    FROM jsonb_array_elements(coalesce(p->'especiales', '[]'::jsonb)) x
  ),
  e AS (
    SELECT g.sid, v->>0 AS tipo, v->>1 AS titulo, nullif(v->>2, '')::bigint AS id_copia, nullif(v->>3, '')::timestamptz AS cuando
    FROM g, jsonb_array_elements(g.vs) v
    WHERE g.sid IS NOT NULL
  ),
  m AS (
    SELECT e.cuando, coalesce(
      (SELECT x.id FROM show_extras x WHERE x.show_id = e.sid AND x.tipo = e.tipo AND sv_fold(x.titulo) = sv_fold(e.titulo) ORDER BY x.id LIMIT 1),
      (SELECT x.id FROM show_extras x WHERE x.id = e.id_copia AND x.show_id = e.sid)
    ) AS xid
    FROM e
  )
  INSERT INTO user_extras_watched (user_id, extra_id, watched_at)
  SELECT DISTINCT ON (m.xid) uid, m.xid, coalesce(m.cuando, now())
  FROM m WHERE m.xid IS NOT NULL
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n_especiales = ROW_COUNT;

  SELECT count(*) INTO n_perdidas FROM (
    SELECT x->'serie' AS s FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
    UNION
    SELECT x->'serie' FROM jsonb_array_elements(coalesce(p->'vistos', '[]'::jsonb)) x
  ) t WHERE sv_serie_de_copia(t.s) IS NULL;

  RETURN jsonb_build_object('carpetas', n_carpetas, 'lista', n_lista, 'vistos', n_vistos,
    'especiales', n_especiales, 'sin_encontrar', n_perdidas);
END;
$function$;
