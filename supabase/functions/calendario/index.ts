// Calendario suscribible (.ics) con los episodios de las series de un usuario.
// Se identifica con la clave privada de widgets (?k=...), nunca con la sesión.

import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function esc(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Líneas de 75 octetos como pide el formato.
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  for (const ch of line) {
    if (new TextEncoder().encode(current + ch).length > 74) {
      out.push(current);
      current = " " + ch;
    } else current += ch;
  }
  out.push(current);
  return out.join("\r\n");
}

const day = (iso: string) => iso.replaceAll("-", "");
const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replaceAll("-", "");
};

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const key = url.searchParams.get("k") ?? "";
  if (!UUID.test(key)) return new Response("Enlace no válido", { status: 400 });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10);
  const { data, error } = await db.rpc("widget_upcoming", { p_key: key, p_from: from, p_to: to });
  if (error) return new Response("Error", { status: 500 });

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SerieVerse//Calendario//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:SerieVerse · Mis series",
    "X-WR-TIMEZONE:Europe/Madrid",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];
  for (const e of (data ?? []) as any[]) {
    const code = `T${e.season}·E${e.number}`;
    const summary = `${e.title} ${code}${e.name ? ` · ${e.name}` : ""}`;
    const desc = [e.network_name ? `Emisión: ${e.network_name}` : "", e.runtime ? `${e.runtime} min` : ""].filter(Boolean).join(" · ");
    lines.push(
      "BEGIN:VEVENT",
      `UID:serieverse-${e.episode_id}@serieverse`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(e.airdate)}`,
      `DTEND;VALUE=DATE:${nextDay(e.airdate)}`,
      fold(`SUMMARY:${esc(summary)}`),
      ...(desc ? [fold(`DESCRIPTION:${esc(desc)}`)] : []),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");

  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="serieverse.ics"',
      "Cache-Control": "public, max-age=1800",
    },
  });
});
