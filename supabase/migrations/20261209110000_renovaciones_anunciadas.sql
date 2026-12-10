-- SerieVerse 6.0 · Renovaciones anunciadas sin fecha.
-- La sincronización diaria llama a esta función cuando TMDB o TVMaze ya tienen una temporada nueva
-- que todavía no tiene episodios con fecha. Mismas reglas que el disparador de episodios:
-- la serie ya tenía temporadas, la nueva es mayor que todas y la serie se sigue en la app.
CREATE OR REPLACE FUNCTION public.sv_anotar_renovacion(p_show bigint, p_temporada integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_temporada IS NULL OR p_temporada < 2 THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM episodes WHERE show_id = p_show AND season BETWEEN 1 AND p_temporada - 1) THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM episodes WHERE show_id = p_show AND season >= p_temporada) THEN RETURN; END IF;
  IF NOT sv_serie_seguida(p_show) THEN RETURN; END IF;
  INSERT INTO noticias_auto (show_id, tipo, temporada) VALUES (p_show, 'renewed', p_temporada)
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.sv_anotar_renovacion(bigint, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sv_anotar_renovacion(bigint, integer) TO service_role;
