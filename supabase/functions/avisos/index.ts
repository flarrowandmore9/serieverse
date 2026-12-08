// Avisos por correo a la administradora: cuenta nueva y sugerencia nueva.
// La llaman los disparadores de la base de datos (pg_net) con la cabecera x-avisos-secret.
// Secretos: SMTP_USER, SMTP_PASS (contraseña de aplicación), AVISOS_A, AVISOS_SECRET.
import nodemailer from "npm:nodemailer@6.9.16";

const SMTP_USER = Deno.env.get("SMTP_USER") ?? "";
const SMTP_PASS = Deno.env.get("SMTP_PASS") ?? "";
const AVISOS_A = Deno.env.get("AVISOS_A") ?? "";
const AVISOS_SECRET = Deno.env.get("AVISOS_SECRET") ?? "";

const correo = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: { user: SMTP_USER, pass: SMTP_PASS },
});

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function plantilla(titulo: string, filas: [string, unknown][]) {
  const cuerpo = filas
    .filter(([, v]) => v !== null && v !== undefined && String(v) !== "")
    .map(([k, v]) =>
      `<p style="margin:0 0 10px"><span style="color:#6C757D;font-size:13px">${esc(k)}</span><br>${esc(v).replace(/\n/g, "<br>")}</p>`
    )
    .join("");
  return `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px 22px;color:#2B2D42">
<h1 style="font-size:19px;margin:0 0 18px">${esc(titulo)}</h1>${cuerpo}
<p style="font-size:12px;color:#9BA3AF;margin:22px 0 0">Aviso automático de SerieVerse.</p></div>`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST" || !AVISOS_SECRET || req.headers.get("x-avisos-secret") !== AVISOS_SECRET) {
    return new Response("no", { status: 401 });
  }
  if (!SMTP_USER || !SMTP_PASS || !AVISOS_A) return new Response("sin configurar", { status: 500 });
  const d = await req.json().catch(() => ({}));

  let asunto = "";
  let html = "";
  if (d.tipo === "cuenta") {
    asunto = `SerieVerse: nueva cuenta${d.nombre ? ` de ${d.nombre}` : ""}`;
    html = plantilla("Se ha creado una cuenta nueva", [["Nombre", d.nombre], ["Correo", d.correo], ["Fecha", d.fecha]]);
  } else if (d.tipo === "sugerencia") {
    asunto = `SerieVerse: nueva sugerencia de ${d.nombre ?? "alguien"}`;
    html = plantilla("Ha llegado una sugerencia", [["Nombre", d.nombre], ["Correo", d.correo], ["Mensaje", d.mensaje]]);
  } else {
    return new Response("tipo desconocido", { status: 400 });
  }

  try {
    await correo.sendMail({
      from: `"SerieVerse" <${SMTP_USER}>`,
      to: AVISOS_A,
      replyTo: d.tipo === "sugerencia" && d.correo ? String(d.correo) : undefined,
      subject: asunto,
      html,
    });
    return new Response("ok");
  } catch (e) {
    console.error("No se pudo enviar el aviso:", e instanceof Error ? e.message : e);
    return new Response("error", { status: 502 });
  }
});
