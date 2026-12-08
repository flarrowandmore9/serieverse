-- Series creadas a mano que ya existen con datos de TVMaze/TMDB: se funden en la buena.
-- Pasan las marcas de los capítulos, los vistos, las listas y las referencias en Noticias; la copia se borra.
CREATE OR REPLACE FUNCTION public.merge_duplicate_show(p_manual bigint, p_real bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

  UPDATE app_settings SET value = regexp_replace(value, '"showId":\s*' || p_manual || '\y', '"showId":' || p_real, 'g')
  WHERE value ~ ('"showId":\s*' || p_manual || '\y');

  DELETE FROM shows WHERE id = p_manual;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.merge_duplicate_show(bigint, bigint) FROM PUBLIC, anon, authenticated;

SELECT public.merge_duplicate_show(57617, 58203);  -- SEAL Team
SELECT public.merge_duplicate_show(57588, 57654);  -- El Laberinto de las Mariposas
SELECT public.merge_duplicate_show(57573, 12005);  -- Los Secretos de la Cortesana

SELECT public.merge_duplicate_show(57599, 58100);  -- MobLand / Tierra de mafiosos

-- Series manuales enlazadas con su ficha de TMDB (título exacto y único).
UPDATE shows SET tmdb_id = 341791, tv_synced_at = NULL WHERE id = 57531;
UPDATE shows SET tmdb_id = 301385, tv_synced_at = NULL WHERE id = 57550;
UPDATE shows SET tmdb_id = 326435, tv_synced_at = NULL WHERE id = 57604;
