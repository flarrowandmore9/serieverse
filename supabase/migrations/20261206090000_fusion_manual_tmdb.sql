-- Los episodios añadidos a mano también se funden con los que llegan de TMDB (series sin TVMaze).
-- Se conservan las marcas de la administradora y los vistos; la copia manual se borra.
CREATE OR REPLACE FUNCTION public.merge_manual_episodes(p_show_id bigint)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH pairs AS (
    SELECT DISTINCT ON (m.tvmaze_episode_id)
      m.tvmaze_episode_id AS manual_id, t.tvmaze_episode_id AS real_id, m.role_override, m.special_tag
    FROM episodes m
    JOIN episodes t ON t.show_id = m.show_id AND t.season = m.season AND t.number = m.number
      AND (t.tvmaze_episode_id > 0 OR t.tvmaze_episode_id <= -1000000000)
    WHERE m.show_id = p_show_id AND m.tvmaze_episode_id < 0 AND m.tvmaze_episode_id > -1000000000
    ORDER BY m.tvmaze_episode_id, (t.tvmaze_episode_id > 0) DESC
  ),
  upd AS (
    UPDATE episodes e SET role_override = COALESCE(e.role_override, p.role_override), special_tag = COALESCE(e.special_tag, p.special_tag)
    FROM pairs p WHERE e.tvmaze_episode_id = p.real_id RETURNING 1
  ),
  moved AS (
    INSERT INTO user_watched (user_id, episode_id, show_id, watched_at)
    SELECT w.user_id, p.real_id, p_show_id, w.watched_at FROM user_watched w JOIN pairs p ON p.manual_id = w.episode_id
    ON CONFLICT DO NOTHING RETURNING 1
  )
  DELETE FROM episodes e USING pairs p WHERE e.tvmaze_episode_id = p.manual_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.merge_manual_episodes(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_manual_episodes(bigint) TO service_role;

-- Una pasada para las series que ya tienen las dos copias.
SELECT public.merge_manual_episodes(x.show_id)
FROM (SELECT DISTINCT m.show_id FROM episodes m JOIN episodes t
        ON t.show_id = m.show_id AND t.season = m.season AND t.number = m.number AND t.tvmaze_episode_id <= -1000000000
      WHERE m.tvmaze_episode_id < 0 AND m.tvmaze_episode_id > -1000000000) x;
