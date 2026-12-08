// Traspaso de cuentas de la versión anterior de SerieVerse (la primera base de datos de Bolt).
// La primera vez que alguien con cuenta antigua entra con su correo y su contraseña, la base antigua
// comprueba la contraseña y aquí se crea la cuenta (ya confirmada) con su nombre, fecha de alta,
// foto, carpetas y lista. Si el correo ya tiene cuenta en esta base, no se toca nada.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const ANTERIOR_URL = Deno.env.get("ANTERIOR_URL") ?? "";
const ANTERIOR_CLAVE = Deno.env.get("ANTERIOR_CLAVE") ?? "";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function respuesta(estado: string, extra: Record<string, unknown> = {}, status = 200) {
  return new Response(JSON.stringify({ estado, ...extra }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

async function anterior(path: string, token: string) {
  const r = await fetch(`${ANTERIOR_URL}${path}`, {
    headers: { apikey: ANTERIOR_CLAVE, Authorization: `Bearer ${token}` },
  });
  if (!r.ok) return [];
  return await r.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return respuesta("no", {}, 405);
  if (!ANTERIOR_URL || !ANTERIOR_CLAVE) return respuesta("no");

  let email = "";
  let password = "";
  try {
    const b = await req.json();
    email = String(b.email ?? "").trim().toLowerCase();
    password = String(b.password ?? "");
  } catch {
    return respuesta("no", {}, 400);
  }
  if (!email || !password) return respuesta("no", {}, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Si ya tiene cuenta aquí, el traspaso no hace nada.
  const { data: existe } = await db.rpc("sv_correo_registrado", { p_email: email });
  if (existe) return respuesta("existe");

  // La base antigua comprueba la contraseña.
  const login = await fetch(`${ANTERIOR_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANTERIOR_CLAVE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) return respuesta("no");
  const sesion = await login.json();
  const token: string = sesion.access_token;
  const viejo = sesion.user ?? {};
  if (!token || !viejo.id) return respuesta("no");

  // Sus datos en la versión anterior (cada cuenta solo puede leer los suyos).
  const [perfiles, carpetas, lista] = await Promise.all([
    anterior(`/rest/v1/profiles?id=eq.${viejo.id}&select=name,avatar_url,is_admin,created_at`, token),
    anterior(`/rest/v1/user_folders?user_id=eq.${viejo.id}&select=name,created_at&order=created_at`, token),
    anterior(
      `/rest/v1/user_list_items?user_id=eq.${viejo.id}&select=folder,created_at,shows(tvmaze_id,title)&order=created_at`,
      token,
    ),
  ]);
  const perfil = perfiles[0] ?? {};
  const nombre = String(perfil.name ?? viejo.user_metadata?.name ?? email.split("@")[0]).slice(0, 60);

  const { data: creado, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: nombre, traspasada: true },
  });
  if (error || !creado?.user) {
    console.error("No se pudo crear la cuenta traspasada:", error?.message);
    return respuesta("error");
  }
  const uid = creado.user.id;

  // Foto de perfil: se copia a esta base para no depender de la antigua.
  let avatar: string | null = null;
  if (perfil.avatar_url) {
    try {
      const r = await fetch(perfil.avatar_url);
      if (r.ok) {
        const tipo = r.headers.get("content-type") ?? "image/jpeg";
        const ext = tipo.includes("png") ? "png" : tipo.includes("webp") ? "webp" : "jpg";
        const ruta = `${uid}/avatar-${Date.now()}.${ext}`;
        const { error: e2 } = await db.storage.from("avatars").upload(ruta, await r.arrayBuffer(), {
          contentType: tipo,
          upsert: true,
        });
        if (!e2) avatar = db.storage.from("avatars").getPublicUrl(ruta).data.publicUrl;
      }
    } catch (e) {
      console.error("Foto no copiada:", e);
    }
  }

  const { data: resumen, error: e3 } = await db.rpc("sv_traspasar_datos", {
    p_uid: uid,
    p: {
      alta: viejo.created_at ?? perfil.created_at ?? null,
      nombre,
      avatar,
      admin: perfil.is_admin === true,
      carpetas: (carpetas as { name: string }[]).map((c) => c.name),
      lista: (lista as { folder: string; created_at: string; shows: Record<string, unknown> | null }[])
        .filter((l) => l.shows)
        .map((l) => ({
          // Los ids de la base antigua no coinciden con los de esta: la serie se busca por TVMaze y por título.
          serie: { id: null, tmdb_id: null, tvmaze_id: l.shows!.tvmaze_id ?? null, titulo: l.shows!.title },
          carpeta: l.folder,
          fecha: l.created_at,
        })),
    },
  });
  if (e3) console.error("Datos no traspasados:", e3.message);

  return respuesta("ok", { resumen: resumen ?? null });
});
