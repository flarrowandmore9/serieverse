-- 7.0 parte 2: títulos en inglés, original y español.
-- No borra nada. El título que se ve sigue en «title»; los demás se guardan aparte
-- y el buscador mira todos.

alter table public.shows add column if not exists original_title text;
alter table public.shows add column if not exists original_language text;
alter table public.shows add column if not exists title_en text;
alter table public.shows add column if not exists title_es text;

-- Copia de los títulos tal como estaban antes de la 7.0.
create table if not exists public.shows_titulos_antes_70 (
  id bigint primary key,
  title text not null,
  copiado timestamptz not null default now()
);
alter table public.shows_titulos_antes_70 enable row level security;
insert into public.shows_titulos_antes_70 (id, title)
  select id, title from public.shows
  on conflict (id) do nothing;

-- Búsqueda por cualquiera de los títulos. «title_search» se queda como estaba
-- porque la restauración de copias compara con él.
alter table public.shows add column if not exists titles_search text
  generated always as (public.sv_fold(
    coalesce(title, '') || ' | ' || coalesce(original_title, '') || ' | ' ||
    coalesce(title_en, '') || ' | ' || coalesce(title_es, ''))) stored;
create index if not exists shows_titles_search_trgm on public.shows using gin (titles_search gin_trgm_ops);

-- Qué título se ve:
--   idioma original inglés, español, catalán, euskera o gallego (o desconocido): el de siempre;
--   cualquier otro idioma: el inglés; si no hay, el original. Si el original no
--   está en alfabeto latino y el de siempre sí, se queda el de siempre.
create or replace function public.sv_titulo_visible(p_lang text, p_original text, p_en text, p_actual text)
returns text language sql immutable as $$
  select case
    when p_lang is null or p_lang in ('en', 'es', 'ca', 'eu', 'gl') then p_actual
    when nullif(p_en, '') is not null then p_en
    when p_original ~ '[^\u0001-\u024F\u1E00-\u1EFF\u2000-\u206F]' and p_actual !~ '[^\u0001-\u024F\u1E00-\u1EFF\u2000-\u206F]' then p_actual
    else coalesce(nullif(p_original, ''), p_actual)
  end
$$;

-- Restaurar copias: si la serie solo se puede reconocer por el título, vale
-- cualquiera de sus títulos, también el que tenía antes de la 7.0.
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
    (SELECT s.id FROM shows s WHERE coalesce(p->>'titulo', '') <> '' AND s.title_search = sv_fold(p->>'titulo') ORDER BY s.id LIMIT 1),
    (SELECT s.id FROM shows s WHERE coalesce(p->>'titulo', '') <> ''
       AND sv_fold(p->>'titulo') IN (sv_fold(s.original_title), sv_fold(s.title_en), sv_fold(s.title_es)) ORDER BY s.id LIMIT 1),
    (SELECT b.id FROM shows_titulos_antes_70 b WHERE coalesce(p->>'titulo', '') <> '' AND sv_fold(b.title) = sv_fold(p->>'titulo') ORDER BY b.id LIMIT 1)
  );
$$;
