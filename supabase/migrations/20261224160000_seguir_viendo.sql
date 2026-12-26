-- 7.3 parte 4: Seguir viendo con filtros.
-- Una tabla nueva guarda, por cuenta, las series pausadas, quitadas o retomadas.
-- No toca listas ni vistos. Volver a ver un episodio después del cambio la devuelve a su sitio.

create table if not exists public.user_seguir (
  user_id uuid not null references auth.users(id) on delete cascade,
  show_id bigint not null references public.shows(id) on delete cascade,
  estado text not null check (estado in ('pausada', 'quitada', 'retomada')),
  cambiado timestamptz not null default now(),
  primary key (user_id, show_id)
);
alter table public.user_seguir enable row level security;
drop policy if exists "seguir propio" on public.user_seguir;
create policy "seguir propio" on public.user_seguir for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.user_seguir to authenticated;

-- Lo mismo que my_progress y, además: temporada actual con sus emitidos y vistos,
-- título del siguiente en español si lo hay, y el estado guardado.
-- my_progress y progress_for no cambian (los usan los widgets).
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
as $$
  with p as (select * from public.progress_for(auth.uid())),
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
      where w.user_id = auth.uid() and e.show_id = t.show_id and e.season = t.temporada)::int,
    (select count(distinct e.number) from episodes e where e.show_id = t.show_id and e.season = t.temporada)::int,
    up.season, up.number, up.name,
    us.estado, us.cambiado
  from t
  left join up on up.show_id = t.show_id
  left join user_seguir us on us.user_id = auth.uid() and us.show_id = t.show_id
  where auth.uid() is not null;
$$;
revoke all on function public.my_seguir() from public, anon;
grant execute on function public.my_seguir() to authenticated;
