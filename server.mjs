// Servidor estático sin dependencias para la web compilada de SerieVerse (carpeta ./dist).
// Incluye fallback a index.html para que las rutas de la SPA funcionen al recargar.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('./dist', import.meta.url)));
const PORT = Number(process.env.PORT) || 5173;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

async function archivo(ruta) {
  try { return (await stat(ruta)).isFile() ? ruta : null; } catch { return null; }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const limpia = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    let ruta = join(ROOT, limpia);
    if (!ruta.startsWith(ROOT)) { res.writeHead(403).end('Forbidden'); return; }
    let f = await archivo(ruta) ?? await archivo(join(ruta, 'index.html'));
    // Archivos con extensión que no existen -> 404 real; rutas de la SPA -> index.html
    if (!f && !extname(limpia)) f = join(ROOT, 'index.html');
    if (!f) { res.writeHead(404).end('Not found'); return; }
    const cuerpo = await readFile(f);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(f).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': f.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(cuerpo);
  } catch (e) {
    res.writeHead(500).end('Error interno');
  }
}).listen(PORT, '0.0.0.0', () => console.log(`SerieVerse en http://localhost:${PORT}`));
