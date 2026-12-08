-- Traspaso de cuentas de la versión anterior (función cuenta-anterior).
-- Solo la función, con la clave de servicio, puede usar estas dos funciones.

-- ¿Este correo ya tiene cuenta aquí?
CREATE OR REPLACE FUNCTION public.sv_correo_registrado(p_email text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = lower(trim(p_email)));
$$;
REVOKE ALL ON FUNCTION public.sv_correo_registrado(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sv_correo_registrado(text) TO service_role;

-- Fecha de alta, nombre, foto, administración, carpetas y lista de la cuenta anterior.
CREATE OR REPLACE FUNCTION public.sv_traspasar_datos(p_uid uuid, p jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_alta timestamptz := nullif(p->>'alta', '')::timestamptz;
  n_lista int := 0;
  n_perdidas int := 0;
BEGIN
  IF v_alta IS NOT NULL THEN
    UPDATE auth.users SET created_at = v_alta WHERE id = p_uid;
    UPDATE profiles SET created_at = v_alta WHERE id = p_uid;
  END IF;

  UPDATE profiles SET
    name = coalesce(nullif(trim(p->>'nombre'), ''), name),
    avatar_url = coalesce(nullif(p->>'avatar', ''), avatar_url),
    is_admin = is_admin OR coalesce((p->>'admin')::boolean, false)
  WHERE id = p_uid;

  INSERT INTO user_folders (user_id, name)
  SELECT DISTINCT p_uid, c FROM (
    SELECT jsonb_array_elements_text(coalesce(p->'carpetas', '[]'::jsonb)) AS c
    UNION
    SELECT x->>'carpeta' FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
  ) t
  WHERE c IS NOT NULL AND char_length(c) BETWEEN 1 AND 40
  ON CONFLICT DO NOTHING;

  WITH l AS (
    SELECT sv_serie_de_copia(x->'serie') AS sid,
           coalesce(nullif(x->>'carpeta', ''), 'General') AS carpeta,
           coalesce(nullif(x->>'fecha', '')::timestamptz, now()) AS fecha
    FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
  )
  INSERT INTO user_list_items (user_id, show_id, folder, created_at)
  SELECT DISTINCT ON (sid) p_uid, sid, carpeta, fecha FROM l WHERE sid IS NOT NULL
  ON CONFLICT (user_id, show_id) DO NOTHING;
  GET DIAGNOSTICS n_lista = ROW_COUNT;

  SELECT count(*) INTO n_perdidas
  FROM jsonb_array_elements(coalesce(p->'lista', '[]'::jsonb)) x
  WHERE sv_serie_de_copia(x->'serie') IS NULL;

  RETURN jsonb_build_object('lista', n_lista, 'sin_encontrar', n_perdidas);
END;
$$;
REVOKE ALL ON FUNCTION public.sv_traspasar_datos(uuid, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sv_traspasar_datos(uuid, jsonb) TO service_role;

-- Una cuenta traspasada no es una cuenta nueva: no se avisa a la administradora.
CREATE OR REPLACE FUNCTION public.sv_aviso_cuenta()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF coalesce(NEW.raw_user_meta_data->>'traspasada', '') = 'true' THEN RETURN NEW; END IF;
  PERFORM sv_avisar(jsonb_build_object(
    'tipo', 'cuenta',
    'nombre', NEW.raw_user_meta_data->>'name',
    'correo', NEW.email,
    'fecha', to_char(now() AT TIME ZONE 'Europe/Madrid', 'DD/MM/YYYY HH24:MI')
  ));
  RETURN NEW;
END;
$$;
