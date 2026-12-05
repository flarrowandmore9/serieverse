/*
# Tráileres, sinopsis de episodios y episodios vistos

1. Cambios en tablas existentes
- `shows.trailer_url`: enlace al tráiler oficial (lo rellena la sincronización con TMDB).
- `episodes.overview_es`: sinopsis del episodio (TMDB en español; si no existe, la de TVMaze).

2. Nueva tabla
- `user_watched_episodes`: un registro por usuario y episodio visto.
  Marcar una temporada o una serie completa inserta/borra una fila por episodio.
  No hay clave foránea a `episodes` a propósito: si un episodio se vuelve a crear
  (resincronización) el progreso del usuario no se pierde.

3. Seguridad
- RLS activado: cada usuario solo ve, inserta y borra sus propias filas.
- No se concede nada a `anon`.

4. Función `admin_add_episode`
- Los episodios creados a mano usan IDs negativos pequeños (-1, -2, ...).
- La sincronización usa IDs <= -1.000.000.000 para episodios que solo existen en TMDB.
  La función ignora ese rango al calcular el siguiente ID manual, para que nunca se mezclen.

5. Notas
- Solo cambios aditivos. Se puede ejecutar varias veces sin problema.
*/

ALTER TABLE shows ADD COLUMN IF NOT EXISTS trailer_url text;
ALTER TABLE episodes ADD COLUMN IF NOT EXISTS overview_es text;

CREATE TABLE IF NOT EXISTS user_watched_episodes (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  show_id bigint NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
  episode_id integer NOT NULL,
  watched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, episode_id)
);

CREATE INDEX IF NOT EXISTS user_watched_episodes_show_idx ON user_watched_episodes (user_id, show_id);

ALTER TABLE user_watched_episodes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON user_watched_episodes TO authenticated;
GRANT ALL ON user_watched_episodes TO service_role;

DROP POLICY IF EXISTS "select_own_watched" ON user_watched_episodes;
CREATE POLICY "select_own_watched" ON user_watched_episodes FOR SELECT
  TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "insert_own_watched" ON user_watched_episodes;
CREATE POLICY "insert_own_watched" ON user_watched_episodes FOR INSERT
  TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "delete_own_watched" ON user_watched_episodes;
CREATE POLICY "delete_own_watched" ON user_watched_episodes FOR DELETE
  TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION admin_add_episode(
  p_show_id bigint,
  p_season integer,
  p_number integer,
  p_name text,
  p_airdate date,
  p_runtime integer,
  p_episode_type text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id bigint;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Solo la administradora puede añadir episodios';
  END IF;

  SELECT LEAST(0, COALESCE(MIN(tvmaze_episode_id) FILTER (WHERE tvmaze_episode_id > -1000000000), 0)) - 1
    INTO new_id FROM episodes;

  INSERT INTO episodes (tvmaze_episode_id, show_id, season, number, name, airdate, runtime, episode_type)
  VALUES (new_id, p_show_id, p_season, p_number, NULLIF(TRIM(p_name), ''), p_airdate, p_runtime, p_episode_type);

  RETURN new_id;
END;
$$;
