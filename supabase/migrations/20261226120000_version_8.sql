-- SerieVerse 8.0. No borra series, listas, episodios ni vistos. Se puede ejecutar más de una vez.

-- 1. AÑADIR EPISODIOS Y TEMPORADAS -----------------------------------------------------------------
-- El fallo: para inventar el número interno de un episodio nuevo se recorría la tabla de episodios
-- entera y el servidor cortaba la operación por tiempo. Ahora ese número sale de un contador.
create sequence if not exists public.sv_episodio_manual_seq
  as integer increment by -1 minvalue -999999999 maxvalue -1 start with -1;
revoke all on sequence public.sv_episodio_manual_seq from public, anon, authenticated;
do $$
declare
  menor integer;
  usado integer;
begin
  -- Va por el índice de la clave: solo mira el primero.
  select tvmaze_episode_id into menor from episodes
   where tvmaze_episode_id > -1000000000 and tvmaze_episode_id < 0
   order by tvmaze_episode_id limit 1;
  select last_value into usado from public.sv_episodio_manual_seq;
  perform setval('public.sv_episodio_manual_seq', least(coalesce(menor, -1), usado), true);
end $$;

create or replace function public.sv_episodio_manual_id()
returns integer language plpgsql volatile security definer set search_path to 'public' as $$
declare v integer;
begin
  loop
    v := nextval('public.sv_episodio_manual_seq');
    exit when not exists (select 1 from episodes where tvmaze_episode_id = v);
  end loop;
  return v;
end;
$$;
revoke all on function public.sv_episodio_manual_id() from public, anon, authenticated;

-- La función de antes, con el contador (por si queda abierta una versión anterior de la app).
create or replace function public.admin_add_episode(
  p_show_id bigint, p_season integer, p_number integer, p_name text,
  p_airdate date, p_runtime integer, p_episode_type text
)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare new_id integer;
begin
  if not is_admin() then raise exception 'Solo la administradora puede añadir episodios'; end if;
  new_id := sv_episodio_manual_id();
  insert into episodes (tvmaze_episode_id, show_id, season, number, name, airdate, runtime, episode_type)
  values (new_id, p_show_id, p_season, p_number, nullif(trim(p_name), ''), p_airdate, p_runtime, p_episode_type);
  return new_id;
end;
$$;

-- Guarda un episodio en una sola llamada. Si la serie ya tiene ese número en esa temporada,
-- completa el que hay en vez de crear una copia. Fecha, título y duración son opcionales.
create or replace function public.admin_guardar_episodio(
  p_show_id bigint, p_season integer, p_number integer, p_name text default null,
  p_airdate date default null, p_runtime integer default null, p_role text default null, p_tag text default null
)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  fila episodes%rowtype;
  existia boolean := false;
begin
  if not is_admin() then raise exception 'Solo la administradora puede añadir episodios'; end if;
  if coalesce(p_season, 0) < 1 or coalesce(p_number, 0) < 1 then
    raise exception 'La temporada y el episodio tienen que ser números mayores que 0';
  end if;
  if not exists (select 1 from shows where id = p_show_id) then
    raise exception 'La serie ya no existe en el catálogo';
  end if;
  -- Dos toques seguidos no crean dos copias.
  perform pg_advisory_xact_lock(hashtextextended(p_show_id || '-' || p_season || '-' || p_number, 8));

  select * into fila from episodes
   where show_id = p_show_id and season = p_season and number = p_number
   order by (tvmaze_episode_id > 0) desc, (tvmaze_episode_id <= -1000000000) desc, tvmaze_episode_id desc
   limit 1;
  if found then
    existia := true;
    update episodes set
      name = coalesce(nullif(trim(p_name), ''), name),
      name_es = case when nullif(trim(p_name), '') is not null then null else name_es end,
      airdate = coalesce(p_airdate, airdate),
      runtime = coalesce(p_runtime, runtime),
      role_override = coalesce(p_role, role_override),
      special_tag = coalesce(p_tag, special_tag)
    where tvmaze_episode_id = fila.tvmaze_episode_id
    returning * into fila;
  else
    insert into episodes (tvmaze_episode_id, show_id, season, number, name, airdate, runtime, episode_type, role_override, special_tag)
    values (sv_episodio_manual_id(), p_show_id, p_season, p_number, nullif(trim(p_name), ''), p_airdate, p_runtime, 'regular',
            nullif(p_role, 'regular'), p_tag)
    returning * into fila;
  end if;
  return jsonb_build_object('existia', existia, 'episodio', to_jsonb(fila));
end;
$$;
revoke all on function public.admin_guardar_episodio(bigint, integer, integer, text, date, integer, text, text) from public, anon;
grant execute on function public.admin_guardar_episodio(bigint, integer, integer, text, date, integer, text, text) to authenticated;

-- Al borrar un episodio había que recorrer todos los vistos de todas las cuentas.
create index if not exists user_watched_episode_idx on public.user_watched (episode_id);
create index if not exists user_list_items_show_idx on public.user_list_items (show_id);

-- Un episodio sin fecha en medio de una temporada no tapa a los siguientes, que ya se han emitido.
CREATE OR REPLACE FUNCTION public.progress_for(p_user uuid)
RETURNS TABLE (
  show_id bigint, title text, poster_url text, network_name text, folder text,
  aired integer, watched integer, last_watched_at timestamptz,
  next_episode_id integer, next_season integer, next_number integer, next_name text, next_airdate date,
  upcoming_airdate date
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH mine AS (
    SELECT li.show_id, li.folder FROM user_list_items li WHERE li.user_id = p_user
    UNION
    SELECT DISTINCT w.show_id, NULL FROM user_watched w WHERE w.user_id = p_user
      AND NOT EXISTS (SELECT 1 FROM user_list_items l2 WHERE l2.user_id = p_user AND l2.show_id = w.show_id)
  ),
  eps AS (
    SELECT DISTINCT ON (e.show_id, e.season, e.number)
      e.show_id, e.season, e.number, e.name, e.airdate, e.tvmaze_episode_id
    FROM episodes e JOIN mine m ON m.show_id = e.show_id
    WHERE e.season > 0
    ORDER BY e.show_id, e.season, e.number, (e.tvmaze_episode_id < 0), e.tvmaze_episode_id
  ),
  seen AS (
    SELECT DISTINCT e.show_id, e.season, e.number
    FROM user_watched w JOIN episodes e ON e.tvmaze_episode_id = w.episode_id
    WHERE w.user_id = p_user
  )
  SELECT
    s.id, s.title, s.poster_url, s.network_name, m.folder,
    (SELECT count(*) FROM eps WHERE eps.show_id = s.id AND eps.airdate <= current_date)::int,
    (SELECT count(*) FROM seen WHERE seen.show_id = s.id)::int,
    (SELECT max(w.watched_at) FROM user_watched w WHERE w.user_id = p_user AND w.show_id = s.id),
    nx.tvmaze_episode_id, nx.season, nx.number, nx.name, nx.airdate,
    (SELECT min(eps.airdate) FROM eps WHERE eps.show_id = s.id AND eps.airdate > current_date)
  FROM mine m
  JOIN shows s ON s.id = m.show_id
  LEFT JOIN LATERAL (
    SELECT eps.* FROM eps
    WHERE eps.show_id = s.id
      AND NOT EXISTS (SELECT 1 FROM seen WHERE seen.show_id = eps.show_id AND seen.season = eps.season AND seen.number = eps.number)
    ORDER BY (eps.airdate <= current_date) IS TRUE DESC, eps.season, eps.number
    LIMIT 1
  ) nx ON true;
$$;

-- 2. CARPETAS: ORDEN Y CAMBIO DE NOMBRE --------------------------------------------------------------
alter table public.user_folders add column if not exists orden integer;
-- Las que ya existen se quedan en el orden en el que se veían: Favoritas primero y luego por antigüedad.
update public.user_folders f set orden = o.pos
from (select user_id, name, row_number() over (partition by user_id order by (name = 'Favoritas') desc, created_at, name) as pos
      from public.user_folders) o
where o.user_id = f.user_id and o.name = f.name and f.orden is null
  and not exists (select 1 from public.user_folders x where x.user_id = f.user_id and x.orden is not null);

create or replace function public.sv_carpeta_orden()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.orden is null then
    if new.name = 'Favoritas' then
      new.orden := 0;
    else
      select coalesce(max(orden), 0) + 1 into new.orden from user_folders where user_id = new.user_id;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists sv_carpeta_orden on public.user_folders;
create trigger sv_carpeta_orden before insert on public.user_folders for each row execute function public.sv_carpeta_orden();

-- Cambia el nombre; las series de dentro van con ella (la clave de las listas se actualiza en cascada).
create or replace function public.mi_carpeta_renombrar(p_viejo text, p_nuevo text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  uid uuid := auth.uid();
  n text := trim(regexp_replace(coalesce(p_nuevo, ''), '\s+', ' ', 'g'));
begin
  if uid is null then raise exception 'Inicia sesión'; end if;
  if char_length(n) not between 1 and 40 then raise exception 'El nombre tiene que tener entre 1 y 40 letras'; end if;
  if lower(n) = 'todas' then raise exception '«Todas» ya es el nombre de la vista con todas tus series. Elige otro'; end if;
  if not exists (select 1 from user_folders where user_id = uid and name = p_viejo) then
    raise exception 'Esa carpeta ya no existe. Actualiza la página';
  end if;
  if exists (select 1 from user_folders where user_id = uid and lower(name) = lower(n) and name <> p_viejo) then
    raise exception 'Ya tienes una carpeta que se llama así';
  end if;
  if n <> p_viejo then update user_folders set name = n where user_id = uid and name = p_viejo; end if;
end;
$$;
revoke all on function public.mi_carpeta_renombrar(text, text) from public, anon;
grant execute on function public.mi_carpeta_renombrar(text, text) to authenticated;

create or replace function public.mis_carpetas_ordenar(p_nombres text[])
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  update user_folders f set orden = o.pos
  from (select nombre, min(n)::int as pos from unnest(p_nombres) with ordinality x(nombre, n) group by nombre) o
  where f.user_id = auth.uid() and f.name = o.nombre;
end;
$$;
revoke all on function public.mis_carpetas_ordenar(text[]) from public, anon;
grant execute on function public.mis_carpetas_ordenar(text[]) to authenticated;

-- La copia de seguridad guarda y devuelve también el orden.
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
    'carpetas', coalesce((SELECT jsonb_agg(f.name ORDER BY f.orden NULLS LAST, f.created_at, f.name) FROM user_folders f WHERE f.user_id = auth.uid()), '[]'::jsonb),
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
  -- El orden de las carpetas, como estaba en la copia.
  UPDATE user_folders f SET orden = o.pos
  FROM (SELECT c, min(n)::int AS pos FROM jsonb_array_elements_text(coalesce(p->'carpetas', '[]'::jsonb)) WITH ORDINALITY x(c, n) GROUP BY c) o
  WHERE f.user_id = uid AND f.name = o.c;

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

-- 3. ESPECIALES: tipos nuevos e imagen ----------------------------------------------------------------
alter table public.show_extras drop constraint if exists show_extras_tipo_check;
alter table public.show_extras add constraint show_extras_tipo_check
  check (tipo in ('documental', 'making_of', 'podcast', 'entrevista', 'especial', 'otro'));
alter table public.show_extras add column if not exists imagen text;
alter table public.show_extras drop constraint if exists show_extras_imagen_check;
alter table public.show_extras add constraint show_extras_imagen_check
  check (imagen is null or (imagen ~ '^https://' and char_length(imagen) <= 500));

-- 4. NOTICIAS: solo lo confirmado ----------------------------------------------------------------------
alter table public.noticias_auto add column if not exists fuente text;
grant update (oculta, revisar, motivo, fuente, evento) on public.noticias_auto to authenticated;

-- Series que figuran como terminadas pero aún tienen episodios por emitir: la noticia espera al último.
create table if not exists public.noticias_espera (
  show_id bigint primary key references public.shows(id) on delete cascade,
  temporada integer,
  created_at timestamptz not null default now()
);
alter table public.noticias_espera enable row level security;
revoke all on public.noticias_espera from anon, authenticated;

create or replace function public.sv_noticia_revisar()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  s shows%rowtype;
begin
  select * into s from shows where id = new.show_id;
  if new.tipo = 'renewed' and s.tv_status = 'Ended' then
    -- Una serie terminada no se renueva: es una temporada antigua que ha rellenado la sincronización.
    new.oculta := true; new.revisar := false; new.motivo := 'La serie figura como terminada';
  elsif new.tipo = 'renewed' and new.temporada > 1900 then
    new.oculta := true; new.revisar := false; new.motivo := 'Temporada numerada por año: no es una renovación';
  elsif new.tipo = 'canceled' and exists (
          select 1 from episodes where show_id = new.show_id and airdate > current_date) then
    insert into noticias_espera (show_id, temporada) values (new.show_id, new.temporada) on conflict do nothing;
    return null;
  elsif new.tipo = 'nuevas' and s.premiered is null then
    -- Sin fecha confirmada no es noticia todavía. El barrido la crea cuando la tenga.
    return null;
  elsif new.tipo = 'estrenos' and s.premiered is not null and new.evento is not null
        and abs(s.premiered - new.evento) > 7 then
    new.revisar := true;
    new.motivo := 'La ficha dice ' || to_char(s.premiered, 'DD/MM/YYYY') || ' y el primer episodio ' || to_char(new.evento, 'DD/MM/YYYY');
  end if;
  return new;
exception when others then
  return new;
end;
$$;

create or replace function public.sv_noticias_barrido()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  n1 integer := 0;
  n2 integer := 0;
  n3 integer := 0;
begin
  -- Desde la app solo puede lanzarlo la administradora; el reloj del servidor no tiene sesión.
  if auth.uid() is not null and not is_admin() then
    raise exception 'Solo la administradora puede actualizar las noticias';
  end if;

  -- Estreno: el primer episodio de la temporada 1 cae entre hace 60 días y dentro de 45.
  insert into noticias_auto (show_id, tipo, temporada, evento)
  select p.show_id, 'estrenos', 1, p.dia
  from (select show_id, min(airdate) as dia from episodes
        where season = 1 and show_id in (select show_id from episodes where season = 1 and airdate between current_date - 60 and current_date + 45)
        group by show_id) p
  where p.dia between current_date - 60 and current_date + 45
    and sv_serie_seguida(p.show_id)
  on conflict do nothing;
  get diagnostics n1 = row_count;

  -- Serie nueva: con fecha de estreno confirmada, sin temporadas anteriores y sin estrenar
  -- todavía (o estrenada hace menos de 30 días).
  insert into noticias_auto (show_id, tipo, temporada, evento)
  select s.id, 'nuevas', null, s.premiered
  from shows s
  where s.created_at > now() - interval '180 days'
    and s.premiered >= current_date - 30
    and not exists (select 1 from episodes e where e.show_id = s.id and e.season > 1)
    and sv_serie_seguida(s.id)
  on conflict do nothing;
  get diagnostics n2 = row_count;

  -- Terminadas que esperaban a su último episodio.
  with listas as (
    delete from noticias_espera w
    where not exists (select 1 from episodes e where e.show_id = w.show_id and e.airdate > current_date)
    returning w.show_id, w.temporada
  )
  insert into noticias_auto (show_id, tipo, temporada)
  select l.show_id, 'canceled', l.temporada from listas l join shows s on s.id = l.show_id
  where s.tv_status = 'Ended'
  on conflict do nothing;
  get diagnostics n3 = row_count;

  -- Dudas que se han aclarado solas: las dos fechas ya coinciden.
  update noticias_auto n set revisar = false, motivo = null, evento = s.premiered
  from shows s
  where s.id = n.show_id and n.revisar and not n.oculta and n.tipo = 'estrenos' and s.premiered is not null
    and abs(s.premiered - (select min(e.airdate) from episodes e where e.show_id = s.id and e.season = 1)) <= 7;
  -- Renovación de una serie que después ha terminado: deja de ser noticia.
  update noticias_auto n set oculta = true, revisar = false, motivo = 'La serie figura como terminada'
  from shows s
  where s.id = n.show_id and not n.oculta and n.tipo = 'renewed' and s.tv_status = 'Ended';

  return n1 + n2 + n3;
end;
$$;

-- 5. WIDGETS ----------------------------------------------------------------------------------------------
-- Carpetas en el orden que ha elegido cada persona.
create or replace function public.widget_carpetas(p_key uuid)
returns table (folder text, series integer)
language sql stable security definer set search_path to 'public' as $$
  with u as (select public.widget_user(p_key) as uid)
  select f.name, (select count(*) from user_list_items li where li.user_id = f.user_id and li.folder = f.name)::int
  from user_folders f, u
  where f.user_id = u.uid
  order by f.orden nulls last, f.created_at, f.name;
$$;

-- «Mis listas»: todas las carpetas con sus carteles, para cambiar de carpeta sin esperar a la red.
create or replace function public.widget_listas8(p_key uuid)
returns table (folder text, total integer, series jsonb)
language sql stable security definer set search_path to 'public' as $$
  with u as (select public.widget_user(p_key) as uid)
  select f.name,
    (select count(*) from user_list_items li where li.user_id = f.user_id and li.folder = f.name)::int,
    coalesce((
      select jsonb_agg(jsonb_build_object('show_id', x.id, 'title', x.title, 'poster_url', x.poster_url) order by x.clave)
      from (select s.id, s.title, s.poster_url, sv_fold(s.title) as clave
            from user_list_items li join shows s on s.id = li.show_id
            where li.user_id = f.user_id and li.folder = f.name
            order by sv_fold(s.title) limit 40) x), '[]'::jsonb)
  from user_folders f, u
  where f.user_id = u.uid
  order by f.orden nulls last, f.created_at, f.name;
$$;

-- «Visto» desde un widget: marca y devuelve la lista ya al día, en un solo viaje.
create or replace function public.widget_visto8(p_key uuid, p_episode_id integer)
returns table (
  show_id bigint, title text, poster_url text, network_name text, folder text,
  aired int, watched int, last_watched_at timestamptz,
  next_episode_id int, next_season int, next_number int, next_name text, next_airdate date, upcoming_airdate date,
  season int, season_aired int, season_watched int, season_total int,
  upcoming_season int, upcoming_number int, upcoming_name text,
  estado text, estado_cambiado timestamptz
)
language plpgsql volatile security definer set search_path to 'public' as $$
begin
  if public.widget_user(p_key) is null then return; end if;
  perform public.widget_mark(p_key, p_episode_id, true);
  return query select * from public.widget_seguir7(p_key);
end;
$$;

-- «Mi ritmo»: esta semana por días, el mes, las series más vistas y las terminadas. Hora de España.
-- Como hasta ahora, no cuentan las marcas en bloque (más de 2 episodios de una serie en el mismo minuto).
create or replace function public.widget_ritmo8(p_key uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with u as (select public.widget_user(p_key) as uid),
  hoy as (select (now() at time zone 'Europe/Madrid')::date as d),
  lim as (select date_trunc('week', d)::date as lunes, date_trunc('month', d)::date as mes from hoy),
  marcas as (
    select uw.episode_id, uw.show_id, uw.watched_at,
      count(*) over (partition by uw.show_id, date_trunc('minute', uw.watched_at)) as juntas
    from user_watched uw, u, lim
    where uw.user_id = u.uid and uw.watched_at >= (least(lim.lunes, lim.mes)::timestamp at time zone 'Europe/Madrid')
  ),
  w as (
    select e.show_id, e.season, e.number, min((m.watched_at at time zone 'Europe/Madrid')::date) as dia,
      max(coalesce(e.runtime, s.runtime, 0)) as rt
    from marcas m join episodes e on e.tvmaze_episode_id = m.episode_id join shows s on s.id = e.show_id
    where m.juntas <= 2
    group by e.show_id, e.season, e.number
  ),
  sem as (select w.* from w, lim where w.dia >= lim.lunes),
  mes as (select w.* from w, lim where w.dia >= lim.mes),
  -- Las más vistas de la semana; si aún no hay, las del mes.
  origen as (select * from sem union all select * from mes where not exists (select 1 from sem)),
  mejores as (
    select o.show_id, count(*)::int as n from origen o group by o.show_id order by count(*) desc, max(o.dia) desc limit 6
  )
  select jsonb_build_object(
    'lunes', (select lunes from lim),
    'dias', (select jsonb_agg((select count(*) from sem where sem.dia = lim.lunes + g) order by g) from generate_series(0, 6) g, lim),
    'semana', (select count(*) from sem), 'semana_min', (select coalesce(sum(rt), 0) from sem),
    'mes', (select count(*) from mes), 'mes_min', (select coalesce(sum(rt), 0) from mes),
    'total', (select count(distinct (e.show_id, e.season, e.number)) from user_watched uw join episodes e on e.tvmaze_episode_id = uw.episode_id where uw.user_id = u.uid),
    'terminadas', (select count(*) from public.progress_for(u.uid) p join shows s on s.id = p.show_id
                   where p.aired > 0 and p.watched >= p.aired and s.tv_status in ('Ended', 'Canceled')),
    'series', coalesce((select jsonb_agg(jsonb_build_object('show_id', s.id, 'title', s.title, 'poster_url', s.poster_url, 'n', b.n) order by b.n desc, s.title)
                        from mejores b join shows s on s.id = b.show_id), '[]'::jsonb)
  )
  from u where u.uid is not null;
$$;

-- Un mismo género llega en inglés (TVMaze) o en español (TMDB).
create or replace function public.sv_genero(g text)
returns text language sql immutable set search_path to 'public' as $$
  select case lower(trim(g))
    when 'crime' then 'Crimen' when 'comedy' then 'Comedia' when 'mystery' then 'Misterio' when 'thriller' then 'Suspense'
    when 'horror' then 'Terror' when 'romance' then 'Romance' when 'family' then 'Familia' when 'children' then 'Infantil' when 'kids' then 'Infantil'
    when 'medical' then 'Médica' when 'history' then 'Historia' when 'western' then 'Western' when 'animación' then 'Animación' when 'anime' then 'Anime'
    when 'science-fiction' then 'Ciencia ficción' when 'fantasy' then 'Fantasía' when 'supernatural' then 'Sobrenatural'
    when 'ciencia ficción y fantasía' then 'Ciencia ficción' when 'sci-fi & fantasy' then 'Ciencia ficción'
    when 'action' then 'Acción' when 'adventure' then 'Acción' when 'aventura' then 'Acción' when 'action & adventure' then 'Acción' when 'acción y aventura' then 'Acción'
    when 'war' then 'Bélica' when 'bélica y política' then 'Bélica' when 'war & politics' then 'Bélica'
    when 'soap' then 'Telenovela' when 'espionage' then 'Espionaje' when 'documentary' then 'Documental'
    else trim(g) end;
$$;

-- «¿Qué veo hoy?»: series que la persona no ha visto ni guardado, parecidas a las de sus listas
-- (género, reparto y plataforma), con el motivo de cada una.
create or replace function public.widget_ideas8(p_key uuid)
returns table (show_id bigint, title text, poster_url text, premiered date, network_name text, genres text, motivo text, valor text)
language sql stable security definer set search_path to 'public' as $$
  with u as (select public.widget_user(p_key) as uid),
  mias as materialized (
    select li.show_id from user_list_items li, u where li.user_id = u.uid
    union select w.show_id from user_watched w, u where w.user_id = u.uid
    union select us.show_id from user_seguir us, u where us.user_id = u.uid
  ),
  -- «Drama» lo llevan casi todas: pesa poco.
  gustos as materialized (
    select sv_genero(g) as g, count(*)::numeric * case when sv_genero(g) = 'Drama' then 0.25 else 1 end as peso
    from mias m join shows s on s.id = m.show_id, unnest(string_to_array(coalesce(s.genres, ''), ',')) g
    where trim(g) <> '' group by sv_genero(g)
  ),
  tope as (select greatest(max(peso), 1) as t from gustos),
  redes as materialized (
    select n, count(*)::numeric as peso from mias m join shows s on s.id = m.show_id,
      unnest(array[s.network_name] || coalesce(s.es_platforms, '{}')) n
    where n is not null and n <> '' group by n
  ),
  toper as (select greatest(max(peso), 1) as t from redes),
  actores as materialized (
    select c->>'actor' as actor, count(distinct s.id)::int as n from mias m join shows s on s.id = m.show_id,
      jsonb_array_elements(case when jsonb_typeof(s.characters) = 'array' then s.characters else '[]'::jsonb end) c
    where coalesce(c->>'actor', '') <> '' group by 1
  ),
  cand as materialized (
    select s.id, s.title, s.poster_url, s.premiered, s.network_name, s.genres, s.rating, s.characters,
      coalesce(ge.p, 0) / (select t from tope) as pg, ge.mejor,
      coalesce(re.p, 0) / (select t from toper) as pr, re.mejor as red
    from shows s
    left join lateral (
      select sum(x.peso) as p, (array_agg(x.g order by x.peso desc, x.g))[1] as mejor
      from gustos x where x.g in (select sv_genero(g) from unnest(string_to_array(coalesce(s.genres, ''), ',')) g)
    ) ge on true
    left join lateral (
      select max(x.peso) as p, (array_agg(x.n order by x.peso desc, x.n))[1] as mejor
      from redes x where x.n = any (array[s.network_name] || coalesce(s.es_platforms, '{}'))
    ) re on true
    where s.poster_url is not null and s.rating >= 6.5 and s.premiered <= current_date
      and coalesce(s.tv_type, 'scripted') in ('scripted', 'animation', 'documentary')
      and not exists (select 1 from mias m where m.show_id = s.id)
    order by least(coalesce(ge.p, 0) / (select t from tope), 2) + 0.6 * coalesce(re.p, 0) / (select t from toper) + s.rating / 10
             + case when s.views_count > 0 then 0.1 else 0 end desc, s.id
    limit 250
  ),
  conactor as (
    select c.*, a.actor from cand c
    left join lateral (
      select x.actor from actores x
      where x.actor in (select e->>'actor' from jsonb_array_elements(case when jsonb_typeof(c.characters) = 'array' then c.characters else '[]'::jsonb end) e)
      order by x.n desc, x.actor limit 1
    ) a on true
  )
  select c.id, c.title, c.poster_url, c.premiered, c.network_name, c.genres,
    case when c.actor is not null then 'actor' when c.mejor is not null then 'genero' when c.red is not null then 'plataforma' else 'nota' end,
    case when c.actor is not null then c.actor when c.mejor is not null then c.mejor when c.red is not null then c.red else null end
  from conactor c, u
  where u.uid is not null
  order by least(c.pg, 2) + 0.6 * c.pr + c.rating / 10 + case when c.actor is not null then 0.7 else 0 end desc, c.id
  limit 40;
$$;

-- «Guardar» en ¿Qué veo hoy?: a Pendientes si existe; si no, a la primera carpeta.
create or replace function public.widget_guardar8(p_key uuid, p_show_id bigint)
returns text language plpgsql volatile security definer set search_path to 'public' as $$
declare
  uid uuid := public.widget_user(p_key);
  carpeta text;
begin
  if uid is null then return null; end if;
  select folder into carpeta from user_list_items where user_id = uid and show_id = p_show_id;
  if carpeta is not null then return carpeta; end if;
  select name into carpeta from user_folders where user_id = uid
   order by (name = 'Pendientes') desc, orden nulls last, created_at, name limit 1;
  if carpeta is null then
    insert into user_folders (user_id, name) values (uid, 'Pendientes') on conflict do nothing;
    carpeta := 'Pendientes';
  end if;
  insert into user_list_items (user_id, show_id, folder) values (uid, p_show_id, carpeta) on conflict (user_id, show_id) do nothing;
  return carpeta;
end;
$$;

revoke all on function public.widget_listas8(uuid), public.widget_visto8(uuid, integer), public.widget_ritmo8(uuid),
  public.widget_ideas8(uuid), public.widget_guardar8(uuid, bigint) from public;
grant execute on function public.widget_listas8(uuid), public.widget_visto8(uuid, integer), public.widget_ritmo8(uuid),
  public.widget_ideas8(uuid), public.widget_guardar8(uuid, bigint) to anon, authenticated;

-- 6. TEXTOS -------------------------------------------------------------------------------------------------
insert into public.app_settings (key, value) values ('nav_news', 'Noticias') on conflict (key) do nothing;

-- La app se entera al momento de las funciones nuevas.
notify pgrst, 'reload schema';
