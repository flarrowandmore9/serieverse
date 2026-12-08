-- Búsqueda sin tildes ni mayúsculas
create or replace function public.sv_fold(t text) returns text
language sql immutable parallel safe as $$
  select lower(translate(coalesce(t,''), 'áàâäãåāăéèêëēěíìîïīóòôöõōøőúùûüūůűñńçćčšśžźżýÿłđÁÀÂÄÃÅĀĂÉÈÊËĒĚÍÌÎÏĪÓÒÔÖÕŌØŐÚÙÛÜŪŮŰÑŃÇĆČŠŚŽŹŻÝŸŁĐ', 'aaaaaaaaeeeeeeiiiiioooooooouuuuuuunncccsszzzyyldAAAAAAAAEEEEEEIIIIIOOOOOOoOUUUUUUUNNCCCSSZZZYYld'))
$$;
alter table public.shows add column if not exists title_search text generated always as (public.sv_fold(title)) stored;
create extension if not exists pg_trgm;
create index if not exists shows_title_search_trgm on public.shows using gin (title_search gin_trgm_ops);
