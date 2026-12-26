import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useAppSettings } from '@/hooks/useAppSettings';
import { leerApk, textoApk, type DatosApk } from '@/lib/apk';

const CLAVE_LUEGO = 'serieverse_actualizar_luego';
const UN_DIA = 864e5;

function aplazada(codigo: number): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_LUEGO) ?? 'null') as { codigo: number; hasta: number } | null;
    return v?.codigo === codigo && Date.now() < v.hasta;
  } catch {
    return false;
  }
}

/**
 * Solo en la app de Android: si el APK de la web es más nuevo que el instalado, lo dice y con un
 * toque lo descarga y abre la instalación encima. No se pierde nada: es la misma app.
 */
export default function AvisoActualizacion() {
  const { apk_url: url = '' } = useAppSettings();
  const [nueva, setNueva] = useState<DatosApk | null>(null);
  const [estado, setEstado] = useState<EstadoActualizacion | null>(null);

  useEffect(() => {
    const nativo = window.SerieVerseNativo;
    if (!nativo?.actualizar || !nativo.codigoVersion || !nativo.paquete || !url.trim()) return;
    let vivo = true;
    const mirar = () =>
      leerApk(url.trim(), true)
        .then((d) => {
          if (vivo && d.paquete === nativo.paquete!() && d.codigo > nativo.codigoVersion!() && !aplazada(d.codigo)) setNueva(d);
        })
        .catch(() => undefined);
    const t = window.setTimeout(mirar, 2500);
    const cada = window.setInterval(mirar, 6 * 3600e3);
    window.estadoActualizacion = (e) => setEstado(e);
    return () => {
      vivo = false;
      window.clearTimeout(t);
      window.clearInterval(cada);
      window.estadoActualizacion = undefined;
    };
  }, [url]);

  if (!nueva) return null;
  const bajando = estado?.fase === 'bajando';
  return (
    <div role="status" className="sv-lento mb-5 rounded-2xl bg-pastel-lavender p-4 dark:bg-pastel-lavenderDark">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">Hay una versión nueva de SerieVerse</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {estado?.fase === 'error'
              ? estado.texto
              : estado?.fase === 'permiso'
                ? 'Activa «Permitir de esta fuente» para SerieVerse y vuelve a pulsar Actualizar.'
                : estado?.fase === 'instalando'
                  ? 'Ya está descargada. Confirma la instalación en la pantalla que se ha abierto.'
                  : bajando
                  ? `Descargando: ${estado.porcentaje ?? 0} %`
                  : `Versión ${textoApk(nueva)}. Tus listas, vistos y widgets se quedan como están.`}
          </p>
        </div>
        {!bajando && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem(CLAVE_LUEGO, JSON.stringify({ codigo: nueva.codigo, hasta: Date.now() + UN_DIA }));
                } catch {
                  // Sin almacenamiento: volverá a salir al abrir
                }
                setNueva(null);
              }}
              className="rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-600 transition hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Luego
            </button>
            <button
              type="button"
              onClick={() => {
                setEstado({ fase: 'bajando', porcentaje: 0 });
                window.SerieVerseNativo?.actualizar?.(url.trim());
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-pastel-accent px-4 py-2.5 text-xs font-bold text-white transition hover:bg-pastel-accentHover"
            >
              <Download className="h-4 w-4" />
              Actualizar
            </button>
          </div>
        )}
      </div>
      {bajando && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/70 dark:bg-slate-700">
          <div className="h-full rounded-full bg-pastel-accent transition-[width] duration-300" style={{ width: `${estado.porcentaje ?? 0}%` }} />
        </div>
      )}
    </div>
  );
}
