-- SerieVerse 7.0 · Noticias automáticas de todas las categorías y marca «pendiente de revisar».
-- No borra nada: añade columnas, amplía los tipos y crea un barrido que no repite noticias.

-- 1. Tabla: dos tipos nuevos, la fecha del suceso y la marca de revisión ----------------------------
ALTER TABLE public.noticias_auto DROP CONSTRAINT IF EXISTS noticias_auto_tipo_check;
ALTER TABLE public.noticias_auto
  ADD CONSTRAINT noticias_auto_tipo_check CHECK (tipo IN ('renewed', 'canceled', 'estrenos', 'nuevas'));
ALTER TABLE public.noticias_auto ADD COLUMN IF NOT EXISTS evento date;
ALTER TABLE public.noticias_auto ADD COLUMN IF NOT EXISTS revisar boolean NOT NULL DEFAULT false;
ALTER TABLE public.noticias_auto ADD COLUMN IF NOT EXISTS motivo text;

-- Las dudosas solo las ve la administradora hasta que las confirme.
DROP POLICY IF EXISTS noticias_auto_leer ON public.noticias_auto;
CREATE POLICY noticias_auto_leer ON public.noticias_auto FOR SELECT TO anon USING (NOT oculta AND NOT revisar);
DROP POLICY IF EXISTS noticias_auto_leer_cuenta ON public.noticias_auto;
CREATE POLICY noticias_auto_leer_cuenta ON public.noticias_auto FOR SELECT TO authenticated
  USING ((NOT oculta AND NOT revisar) OR is_admin());
GRANT UPDATE (oculta, revisar) ON public.noticias_auto TO authenticated;

-- 2. Cada noticia nueva se examina al entrar: si algo no cuadra, queda pendiente de revisar ---------
CREATE OR REPLACE FUNCTION public.sv_noticia_revisar()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  s shows%ROWTYPE;
BEGIN
  SELECT * INTO s FROM shows WHERE id = NEW.show_id;
  IF NEW.tipo = 'renewed' AND s.tv_status = 'Ended' THEN
    NEW.revisar := true;
    NEW.motivo := 'La serie figura como terminada';
  ELSIF NEW.tipo = 'canceled' AND EXISTS (
          SELECT 1 FROM episodes WHERE show_id = NEW.show_id AND airdate > current_date) THEN
    NEW.revisar := true;
    NEW.motivo := 'Aún tiene episodios por emitir';
  ELSIF NEW.tipo = 'estrenos' AND s.premiered IS NOT NULL AND NEW.evento IS NOT NULL
        AND abs(s.premiered - NEW.evento) > 7 THEN
    NEW.revisar := true;
    NEW.motivo := 'Las fechas de estreno no coinciden';
  ELSIF NEW.tipo = 'nuevas' AND s.premiered IS NULL THEN
    NEW.revisar := true;
    NEW.motivo := 'Sin fecha de estreno';
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sv_noticia_revisar ON public.noticias_auto;
CREATE TRIGGER sv_noticia_revisar BEFORE INSERT ON public.noticias_auto
  FOR EACH ROW EXECUTE FUNCTION public.sv_noticia_revisar();

-- 3. Barrido de estrenos y series nuevas. Idempotente: el índice único impide duplicados ------------
CREATE OR REPLACE FUNCTION public.sv_noticias_barrido()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  n1 integer := 0;
  n2 integer := 0;
BEGIN
  -- Desde la app solo puede lanzarlo la administradora; el reloj del servidor no tiene sesión.
  IF auth.uid() IS NOT NULL AND NOT is_admin() THEN
    RAISE EXCEPTION 'Solo la administradora puede actualizar las noticias';
  END IF;

  -- Estreno: el primer episodio de la temporada 1 cae entre hace 60 días y dentro de 45.
  INSERT INTO noticias_auto (show_id, tipo, temporada, evento)
  SELECT p.show_id, 'estrenos', 1, p.dia
  FROM (SELECT show_id, min(airdate) AS dia FROM episodes
        WHERE season = 1 AND airdate IS NOT NULL GROUP BY show_id) p
  WHERE p.dia BETWEEN current_date - 60 AND current_date + 45
    AND sv_serie_seguida(p.show_id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n1 = ROW_COUNT;

  -- Serie nueva: entra en el catálogo en los últimos 30 días, sin temporadas anteriores
  -- y sin estrenar todavía (o estrenada hace menos de 30 días).
  INSERT INTO noticias_auto (show_id, tipo, temporada, evento)
  SELECT s.id, 'nuevas', NULL, s.premiered
  FROM shows s
  WHERE s.created_at > now() - interval '30 days'
    AND (s.premiered IS NULL OR s.premiered >= current_date - 30)
    AND NOT EXISTS (SELECT 1 FROM episodes e WHERE e.show_id = s.id AND e.season > 1)
    AND sv_serie_seguida(s.id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n2 = ROW_COUNT;

  RETURN n1 + n2;
END;
$$;
REVOKE ALL ON FUNCTION public.sv_noticias_barrido() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.sv_noticias_barrido() TO authenticated, service_role;

-- 4. Se ejecuta solo cada hora (y la administradora puede lanzarlo desde Noticias) ------------------
SELECT cron.unschedule('serieverse-noticias') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'serieverse-noticias');
SELECT cron.schedule('serieverse-noticias', '17 * * * *', 'select public.sv_noticias_barrido()');

-- 5. Renovadas: solo cuenta una temporada con episodios recientes, futuros o aún sin fecha ------------
-- (la sincronización rellena a veces temporadas antiguas de series viejas: eso no es una renovación).
CREATE OR REPLACE FUNCTION public.sv_noticia_renovacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO noticias_auto (show_id, tipo, temporada)
  SELECT n.show_id, 'renewed', n.season
  FROM (SELECT DISTINCT show_id, season FROM nuevos WHERE season > 1) n
  WHERE EXISTS (
          SELECT 1 FROM nuevos x
          WHERE x.show_id = n.show_id AND x.season = n.season
            AND (x.airdate IS NULL OR x.airdate >= current_date - 60))
    AND NOT EXISTS (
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
  RAISE WARNING 'Noticia de renovación no creada: %', SQLERRM;
  RETURN NULL;
END;
$$;

-- Temporadas numeradas por años (telenovelas diarias): pendiente de revisar.
CREATE OR REPLACE FUNCTION public.sv_noticia_revisar()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  s shows%ROWTYPE;
BEGIN
  SELECT * INTO s FROM shows WHERE id = NEW.show_id;
  IF NEW.tipo = 'renewed' AND s.tv_status = 'Ended' THEN
    NEW.revisar := true;
    NEW.motivo := 'La serie figura como terminada';
  ELSIF NEW.tipo = 'renewed' AND NEW.temporada > 1900 THEN
    NEW.revisar := true;
    NEW.motivo := 'Temporada numerada por año';
  ELSIF NEW.tipo = 'canceled' AND EXISTS (
          SELECT 1 FROM episodes WHERE show_id = NEW.show_id AND airdate > current_date) THEN
    NEW.revisar := true;
    NEW.motivo := 'Aún tiene episodios por emitir';
  ELSIF NEW.tipo = 'estrenos' AND s.premiered IS NOT NULL AND NEW.evento IS NOT NULL
        AND abs(s.premiered - NEW.evento) > 7 THEN
    NEW.revisar := true;
    NEW.motivo := 'Las fechas de estreno no coinciden';
  ELSIF NEW.tipo = 'nuevas' AND s.premiered IS NULL THEN
    NEW.revisar := true;
    NEW.motivo := 'Sin fecha de estreno';
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- 6. Las que ya existían con esos mismos problemas pasan a revisar (no se borra ninguna) -----------
UPDATE noticias_auto n
SET revisar = true,
    motivo = CASE
      WHEN s.tv_status = 'Ended' THEN 'La serie figura como terminada'
      WHEN n.temporada > 1900 THEN 'Temporada numerada por año'
      ELSE 'Temporada antigua añadida por la sincronización'
    END
FROM shows s
WHERE s.id = n.show_id AND n.tipo = 'renewed' AND NOT n.oculta AND NOT n.revisar
  AND (s.tv_status = 'Ended' OR n.temporada > 1900 OR NOT EXISTS (
        SELECT 1 FROM episodes e WHERE e.show_id = n.show_id AND e.season = n.temporada
          AND (e.airdate IS NULL OR e.airdate >= n.created_at::date - 60)));

UPDATE noticias_auto n
SET revisar = true, motivo = 'Aún tiene episodios por emitir'
WHERE n.tipo = 'canceled' AND NOT n.oculta AND NOT n.revisar
  AND EXISTS (SELECT 1 FROM episodes e WHERE e.show_id = n.show_id AND e.airdate > current_date);
