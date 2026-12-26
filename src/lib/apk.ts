// Versión y tamaño reales del APK enlazado en Gestión, leídos del propio archivo: el botón de
// descarga nunca puede decir una cosa y bajar otra. Solo se piden unos pocos KB del principio y el final.

export type DatosApk = { paquete: string; version: string; codigo: number; bytes: number };

async function trozo(url: string, rango: string): Promise<DataView> {
  const r = await fetch(url, { headers: { Range: `bytes=${rango}` }, cache: 'no-store' });
  if (r.status !== 206) {
    void r.body?.cancel();
    throw new Error('sin-trozos');
  }
  return new DataView(await r.arrayBuffer());
}

async function descomprimir(datos: ArrayBuffer): Promise<ArrayBuffer> {
  const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(flujo).arrayBuffer();
}

/** Busca AndroidManifest.xml en el índice del ZIP. */
function buscarManifiesto(v: DataView): { inicio: number; comprimido: number; metodo: number } | null {
  const txt = new TextDecoder();
  for (let p = 0; p + 46 <= v.byteLength && v.getUint32(p, true) === 0x02014b50; ) {
    const largo = v.getUint16(p + 28, true);
    if (txt.decode(new Uint8Array(v.buffer, v.byteOffset + p + 46, largo)) === 'AndroidManifest.xml') {
      return { metodo: v.getUint16(p + 10, true), comprimido: v.getUint32(p + 20, true), inicio: v.getUint32(p + 42, true) };
    }
    p += 46 + largo + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return null;
}

/** Lee paquete y versión del manifiesto, que dentro del APK va en el XML binario de Android. */
export function leerManifiesto(buf: ArrayBuffer): Omit<DatosApk, 'bytes'> {
  const v = new DataView(buf);
  const textos: string[] = [];
  for (let p = v.getUint16(2, true); p + 8 <= v.byteLength; ) {
    const tipo = v.getUint16(p, true);
    const tam = v.getUint32(p + 4, true);
    if (tam < 8) break;
    if (tipo === 0x0001) {
      const n = v.getUint32(p + 8, true);
      const utf8 = (v.getUint32(p + 16, true) & 0x100) !== 0;
      const base = p + v.getUint32(p + 20, true);
      for (let i = 0; i < n; i++) {
        let q = base + v.getUint32(p + 28 + i * 4, true);
        if (utf8) {
          q += v.getUint8(q) & 0x80 ? 2 : 1;
          let largo = v.getUint8(q++);
          if (largo & 0x80) largo = ((largo & 0x7f) << 8) | v.getUint8(q++);
          textos.push(new TextDecoder().decode(new Uint8Array(buf, q, largo)));
        } else {
          const largo = v.getUint16(q, true);
          textos.push(new TextDecoder('utf-16le').decode(new Uint8Array(buf, q + 2, largo * 2)));
        }
      }
    } else if (tipo === 0x0102 && textos[v.getInt32(p + 20, true)] === 'manifest') {
      const out = { paquete: '', version: '', codigo: 0 };
      const primero = p + 16 + v.getUint16(p + 24, true);
      const paso = v.getUint16(p + 26, true);
      for (let i = 0; i < v.getUint16(p + 28, true); i++) {
        const a = primero + i * paso;
        const nombre = textos[v.getInt32(a + 4, true)];
        const crudo = v.getInt32(a + 8, true);
        const valor = v.getInt32(a + 16, true);
        const esTexto = v.getUint8(a + 15) === 0x03;
        if (nombre === 'package') out.paquete = textos[esTexto ? valor : crudo] ?? '';
        else if (nombre === 'versionName') out.version = textos[esTexto ? valor : crudo] ?? '';
        else if (nombre === 'versionCode') out.codigo = valor;
      }
      return out;
    }
    p += tam;
  }
  throw new Error('manifiesto');
}

const leidos = new Map<string, Promise<DatosApk>>();

export function leerApk(url: string, fresco = false): Promise<DatosApk> {
  const antes = leidos.get(url);
  if (antes && !fresco) return antes;
  const p = (async () => {
    const v = await trozo(url, '-65557');
    let fin = -1;
    for (let i = v.byteLength - 22; i >= 0; i--) {
      if (v.getUint32(i, true) === 0x06054b50) {
        fin = i;
        break;
      }
    }
    if (fin < 0) throw new Error('zip');
    const tam = v.getUint32(fin + 12, true);
    const inicio = v.getUint32(fin + 16, true);
    // El navegador no deja leer el tamaño que manda el servidor: sale del propio ZIP.
    const total = inicio + tam + (v.byteLength - fin);
    const enCola = inicio - (total - v.byteLength);
    const indice = enCola >= 0 ? new DataView(v.buffer, enCola, tam) : await trozo(url, `${inicio}-${inicio + tam - 1}`);
    const m = buscarManifiesto(indice);
    if (!m) throw new Error('sin manifiesto');
    // Cabecera (30 bytes), nombre y relleno antes de los datos.
    const datos = await trozo(url, `${m.inicio}-${m.inicio + 30 + 19 + 8192 + m.comprimido}`);
    const desde = 30 + datos.getUint16(26, true) + datos.getUint16(28, true);
    const crudo = datos.buffer.slice(datos.byteOffset + desde, datos.byteOffset + desde + m.comprimido) as ArrayBuffer;
    return { ...leerManifiesto(m.metodo === 0 ? crudo : await descomprimir(crudo)), bytes: total };
  })();
  leidos.set(url, p);
  p.catch(() => leidos.delete(url));
  return p;
}

/** «8.0 · 10,8 MB» */
export function textoApk(d: DatosApk): string {
  return `${d.version} · ${(d.bytes / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}
