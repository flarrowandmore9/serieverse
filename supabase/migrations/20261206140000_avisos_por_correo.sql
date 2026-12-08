-- Avisos por correo a la administradora (función avisos): cuenta nueva y sugerencia nueva.
-- La dirección de la función y su clave se guardan en el almacén cifrado (vault):
--   select vault.create_secret('<clave>', 'avisos_secret');
--   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/avisos', 'avisos_url');

CREATE OR REPLACE FUNCTION public.sv_avisar(p jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_url text;
  v_clave text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'avisos_url';
  SELECT decrypted_secret INTO v_clave FROM vault.decrypted_secrets WHERE name = 'avisos_secret';
  IF v_url IS NULL OR v_clave IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-avisos-secret', v_clave),
    body := p,
    timeout_milliseconds := 20000
  );
EXCEPTION WHEN OTHERS THEN
  -- Un fallo del aviso nunca impide crear la cuenta o guardar la sugerencia.
  RAISE WARNING 'Aviso no enviado: %', SQLERRM;
END;
$$;
REVOKE ALL ON FUNCTION public.sv_avisar(jsonb) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sv_aviso_cuenta()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM sv_avisar(jsonb_build_object(
    'tipo', 'cuenta',
    'nombre', NEW.raw_user_meta_data->>'name',
    'correo', NEW.email,
    'fecha', to_char(now() AT TIME ZONE 'Europe/Madrid', 'DD/MM/YYYY HH24:MI')
  ));
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sv_aviso_sugerencia()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM sv_avisar(jsonb_build_object('tipo', 'sugerencia', 'nombre', NEW.name, 'correo', NEW.email, 'mensaje', NEW.message));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sv_aviso_cuenta ON auth.users;
CREATE TRIGGER sv_aviso_cuenta AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.sv_aviso_cuenta();

DROP TRIGGER IF EXISTS sv_aviso_sugerencia ON public.suggestions;
CREATE TRIGGER sv_aviso_sugerencia AFTER INSERT ON public.suggestions FOR EACH ROW EXECUTE FUNCTION public.sv_aviso_sugerencia();
