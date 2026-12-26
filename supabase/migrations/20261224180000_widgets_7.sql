-- 7.4 parte 5: datos de los widgets nuevos. Todas las funciones solo leen.
-- Las de cada persona entran con su clave privada de widgets (user_widget_keys), nunca con la contraseña.

-- Seguir viendo de una persona (lo mismo que my_seguir). Interna: no se puede llamar desde fuera.
create or replace function public.sv_seguir_de(p_user uuid)
returns table (
  show_id bigint, title text, poster_url text, network_name text, folder text,
  aired int, watched int, last_watched_at timestamptz,
  next_episode_id int, next_season int, next_number int, next_name text, next_airdate date, upcoming_airdate date,
  season int, season_aired int, season_watched int, season_total int,
  upcoming_season int, upcoming_number int, upcoming_name text,
  estado text, estado_cambiado timestamptz
)
language sql stable security definer
set search_path to 'public'
as $$
  with p as (select * from public.progress_for(p_user)),
  t as (
    select p.*,
      coalesce(p.next_season,
        (select max(e.season) from episodes e where e.show_id = p.show_id and e.season > 0 and e.airdate <= current_date),
        (select min(e.season) from episodes e where e.show_id = p.show_id and e.season > 0)) as temporada
    from p
  ),
  up as (
    select distinct on (e.show_id) e.show_id, e.season, e.number, coalesce(nullif(e.name_es, ''), e.name) as name
    from episodes e join t on t.show_id = e.show_id
    where e.season > 0 and e.airdate > current_date
    order by e.show_id, e.airdate, e.season, e.number
  )
  select
    t.show_id, t.title, t.poster_url, t.network_name, t.folder,
    t.aired, t.watched, t.last_watched_at,
    t.next_episode_id, t.next_season, t.next_number,
    coalesce((select nullif(e.name_es, '') from episodes e where e.tvmaze_episode_id = t.next_episode_id), t.next_name),
    t.next_airdate, t.upcoming_airdate,
    t.temporada,
    (select count(distinct e.number) from episodes e where e.show_id = t.show_id and e.season = t.temporada and e.airdate <= current_date)::int,
    (select count(distinct e.number) from user_watched w join episodes e on e.tvmaze_episode_id = w.episode_id
      where w.user_id = p_user and e.show_id = t.show_id and e.season = t.temporada)::int,
    (select count(distinct e.number) from episodes e where e.show_id = t.show_id and e.season = t.temporada)::int,
    up.season, up.number, up.name,
    us.estado, us.cambiado
  from t
  left join up on up.show_id = t.show_id
  left join user_seguir us on us.user_id = p_user and us.show_id = t.show_id
  where p_user is not null;
$$;
revoke all on function public.sv_seguir_de(uuid) from public, anon, authenticated;

create or replace function public.my_seguir()
returns table (
  show_id bigint, title text, poster_url text, network_name text, folder text,
  aired int, watched int, last_watched_at timestamptz,
  next_episode_id int, next_season int, next_number int, next_name text, next_airdate date, upcoming_airdate date,
  season int, season_aired int, season_watched int, season_total int,
  upcoming_season int, upcoming_number int, upcoming_name text,
  estado text, estado_cambiado timestamptz
)
language sql stable security definer
set search_path to 'public'
as $$ select * from public.sv_seguir_de(auth.uid()) $$;
revoke all on function public.my_seguir() from public, anon;
grant execute on function public.my_seguir() to authenticated;

-- Widgets «Siguiente por ver», «¿Qué veo hoy?» y «Para retomar».
create or replace function public.widget_seguir7(p_key uuid)
returns table (
  show_id bigint, title text, poster_url text, network_name text, folder text,
  aired int, watched int, last_watched_at timestamptz,
  next_episode_id int, next_season int, next_number int, next_name text, next_airdate date, upcoming_airdate date,
  season int, season_aired int, season_watched int, season_total int,
  upcoming_season int, upcoming_number int, upcoming_name text,
  estado text, estado_cambiado timestamptz
)
language sql stable security definer
set search_path to 'public'
as $$ select * from public.sv_seguir_de(public.widget_user(p_key)) $$;

-- «Próximos episodios»: solo los que aún no se han emitido, de las series de la persona.
-- Los de la misma serie el mismo día van juntos.
create or replace function public.widget_proximos7(p_key uuid, p_dias int default 60)
returns table (show_id bigint, title text, poster_url text, network_name text, airdate date, season int, numbers int[], names text[])
language sql stable security definer
set search_path to 'public'
as $$
  with u as (select public.widget_user(p_key) as uid),
  mine as (
    select li.show_id from user_list_items li, u where li.user_id = u.uid
    union select w.show_id from user_watched w, u where w.user_id = u.uid
  ),
  eps as (
    select distinct on (e.show_id, e.season, e.number) e.show_id, e.season, e.number,
      coalesce(nullif(e.name_es, ''), e.name) as name, e.airdate, e.tvmaze_episode_id
    from episodes e join mine m on m.show_id = e.show_id
    where e.season > 0 and e.airdate > current_date and e.airdate <= current_date + least(greatest(p_dias, 1), 120)
    order by e.show_id, e.season, e.number, (e.tvmaze_episode_id < 0)
  )
  select s.id, s.title, s.poster_url, s.network_name, eps.airdate, eps.season,
    array_agg(eps.number order by eps.number), array_agg(eps.name order by eps.number)
  from eps join shows s on s.id = eps.show_id
  where (select uid from u) is not null
  group by s.id, s.title, s.poster_url, s.network_name, eps.airdate, eps.season
  order by eps.airdate, s.title, eps.season
  limit 40;
$$;

-- «Cuenta atrás»: estrenos de temporada o de serie del próximo año para elegir.
-- Primero los de las series de la persona (si hay clave); después los más vistos.
create or replace function public.widget_estrenos_futuros(p_key uuid default null)
returns table (show_id bigint, title text, poster_url text, season int, airdate date, mine boolean)
language sql stable security definer
set search_path to 'public'
as $$
  with u as (select public.widget_user(p_key) as uid),
  mine as (
    select li.show_id from user_list_items li, u where li.user_id = u.uid
    union select w.show_id from user_watched w, u where w.user_id = u.uid
  ),
  est as (
    select distinct on (e.show_id, e.season) e.show_id, e.season, e.airdate
    from episodes e
    where e.season > 0 and e.number = 1 and e.airdate > current_date and e.airdate <= current_date + 365
    order by e.show_id, e.season, e.airdate
  ),
  todo as (
    select s.id, s.title, s.poster_url, est.season, est.airdate,
      exists (select 1 from mine m where m.show_id = s.id) as mia, coalesce(s.views_count, 0) as vistas
    from est join shows s on s.id = est.show_id
    where coalesce(s.tv_type, 'scripted') in ('scripted', 'animation', 'documentary')
  )
  select id, title, poster_url, season, airdate, mia from (
    (select * from todo where mia order by airdate limit 60)
    union all
    (select * from todo where not mia order by vistas desc, airdate limit 40)
  ) x
  order by mia desc, airdate, title;
$$;

-- «Cuenta atrás»: la fecha al día del estreno elegido.
create or replace function public.widget_cuenta(p_show bigint, p_season int)
returns table (show_id bigint, title text, poster_url text, season int, airdate date)
language sql stable security definer
set search_path to 'public'
as $$
  select s.id, s.title, s.poster_url, p_season,
    (select min(e.airdate) from episodes e where e.show_id = s.id and e.season = p_season and e.number = 1)
  from shows s where s.id = p_show;
$$;

-- «Estrenos de la semana»: estrenos de serie o de temporada que se pueden ver en España
-- (cadena española o plataforma con catálogo en España) y estrenos en España marcados a mano.
create or replace function public.widget_estrenos_semana(p_from date, p_to date)
returns table (show_id bigint, title text, poster_url text, network_name text, season int, airdate date, role text)
language sql stable security definer
set search_path to 'public'
as $$
  select distinct on (s.id) s.id, s.title, s.poster_url, s.network_name, e.season, e.airdate,
    case when e.role_override = 'spain_premiere' then 'spain_premiere'
         when e.season = 1 then 'series_premiere' else 'season_premiere' end
  from episodes e join shows s on s.id = e.show_id
  where e.airdate between p_from and least(p_to, p_from + 31)
    and e.season > 0
    and (e.role_override = 'spain_premiere'
         or (e.number = 1 and (public.sv_es_network(s.network_name) or coalesce(array_length(s.es_platforms, 1), 0) > 0)))
    and coalesce(s.tv_type, 'scripted') in ('scripted', 'animation', 'documentary')
  order by s.id, e.airdate;
$$;

-- «Mi progreso»: episodios vistos y tiempo de este mes (hora de España). Sin rachas ni metas.
-- No cuentan las marcas en bloque (más de 2 episodios de la misma serie en el mismo minuto:
-- «Marcar temporada», «Marcar serie como vista», importaciones), porque no son tiempo visto.
create or replace function public.widget_mes(p_key uuid)
returns table (episodes int, minutes int, desde date)
language sql stable security definer
set search_path to 'public'
as $$
  with u as (select public.widget_user(p_key) as uid),
  inicio as (select (date_trunc('month', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') as m),
  marcas as (
    select uw.episode_id, uw.show_id, date_trunc('minute', uw.watched_at) as minuto
    from user_watched uw, u, inicio
    where uw.user_id = u.uid and uw.watched_at >= inicio.m
  ),
  sueltas as (
    select m.* from marcas m
    where (select count(*) from marcas x where x.show_id = m.show_id and x.minuto = m.minuto) <= 2
  ),
  w as (
    select e.show_id, e.season, e.number, max(coalesce(e.runtime, s.runtime, 0)) as rt
    from sueltas su
    join episodes e on e.tvmaze_episode_id = su.episode_id
    join shows s on s.id = e.show_id
    group by e.show_id, e.season, e.number
  )
  select (select count(*) from w)::int, (select coalesce(sum(rt), 0) from w)::int,
    (select (m at time zone 'Europe/Madrid')::date from inicio)
  where (select uid from u) is not null;
$$;

-- «Renovadas y canceladas»: solo noticias confirmadas (no ocultas ni pendientes de revisar)
-- de las series de la persona. La más reciente de cada serie.
create or replace function public.widget_estado7(p_key uuid)
returns table (show_id bigint, title text, poster_url text, tipo text, temporada int, fecha date)
language sql stable security definer
set search_path to 'public'
as $$
  with u as (select public.widget_user(p_key) as uid),
  mine as (
    select li.show_id from user_list_items li, u where li.user_id = u.uid
    union select w.show_id from user_watched w, u where w.user_id = u.uid
  ),
  n as (
    select distinct on (na.show_id) na.show_id, na.tipo, na.temporada, coalesce(na.fecha, na.created_at::date) as fecha
    from noticias_auto na join mine m on m.show_id = na.show_id
    where not na.oculta and not na.revisar and na.tipo in ('renewed', 'canceled')
    order by na.show_id, coalesce(na.fecha, na.created_at::date) desc, na.id desc
  )
  select s.id, s.title, s.poster_url, n.tipo, n.temporada, n.fecha
  from n join shows s on s.id = n.show_id
  order by n.fecha desc, s.title
  limit 30;
$$;

-- «Hoy en tus plataformas»: episodios de un día con su cadena y sus plataformas.
create or replace function public.widget_hoy7(p_dia date)
returns table (show_id bigint, title text, poster_url text, network_name text, platforms text[], episode_id int, season int, number int, name text)
language sql stable security definer
set search_path to 'public'
as $$
  select distinct on (s.title, e.season, e.number) s.id, s.title, s.poster_url, s.network_name,
    coalesce(s.us_platforms, '{}') || coalesce(s.es_platforms, '{}'),
    e.tvmaze_episode_id, e.season, e.number, coalesce(nullif(e.name_es, ''), e.name)
  from episodes e join shows s on s.id = e.show_id
  where e.airdate = p_dia and e.season > 0
    and coalesce(s.tv_type, 'scripted') in ('scripted', 'animation', 'documentary')
  order by s.title, e.season, e.number, (e.tvmaze_episode_id < 0)
  limit 300;
$$;

-- Lista de cadenas y plataformas para elegir las propias en «Hoy en tus plataformas».
create or replace function public.widget_plataformas7()
returns table (nombre text, series int)
language sql stable security definer
set search_path to 'public'
as $$
  select n, count(*)::int from (
    select unnest(coalesce(us_platforms, '{}') || coalesce(es_platforms, '{}')) as n from shows
    union all
    select network_name from shows where network_name is not null
  ) x
  where n is not null and n <> ''
  group by n having count(*) >= 15
  order by count(*) desc, n
  limit 80;
$$;

grant execute on function public.widget_seguir7(uuid), public.widget_proximos7(uuid, int), public.widget_estrenos_futuros(uuid),
  public.widget_cuenta(bigint, int), public.widget_estrenos_semana(date, date), public.widget_mes(uuid),
  public.widget_estado7(uuid), public.widget_hoy7(date), public.widget_plataformas7() to anon, authenticated;
