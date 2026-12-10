import { useEffect, useState, type ChangeEvent } from 'react';
import { DatabaseBackup, FolderSync, Loader2, Upload } from 'lucide-react';
import { crearCopia, guardarArchivo, recuperarCopia } from '@/lib/backup';
import { avisar, vibrar } from '@/lib/animaciones';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export default function BackupSection() {
  const nativo = window.SerieVerseNativo;
  const automatica = !!nativo?.elegirCarpetaCopias;
  const [ocupado, setOcupado] = useState<'crear' | 'recuperar' | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [carpeta, setCarpeta] = useState(() => nativo?.carpetaCopias?.() ?? '');

  useEffect(() => {
    if (!automatica) return;
    window.carpetaCopiasElegida = (nombre) => setCarpeta(nombre);
    return () => {
      window.carpetaCopiasElegida = undefined;
    };
  }, [automatica]);

  const crear = async () => {
    setOcupado('crear');
    setAviso(null);
    setError(null);
    try {
      const { json, nombre, resumen } = await crearCopia();
      const ok = await guardarArchivo(nombre, json);
      if (ok) {
        avisar('Copia guardada');
        vibrar('ok');
        setAviso(
          `Copia guardada: ${plural(resumen.series, 'serie', 'series')} en tu lista y ${plural(resumen.episodios, 'episodio visto', 'episodios vistos')}.`,
        );
      }
    } catch {
      setError('No se pudo crear la copia. Revisa la conexión e inténtalo otra vez.');
    } finally {
      setOcupado(null);
    }
  };

  const recuperar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setOcupado('recuperar');
    setAviso(null);
    setError(null);
    try {
      const r = await recuperarCopia(await file.text());
      const partes = [
        plural(r.lista, 'serie añadida a tu lista', 'series añadidas a tu lista'),
        plural(r.vistos, 'episodio marcado como visto', 'episodios marcados como vistos'),
      ];
      if (r.carpetas) partes.push(plural(r.carpetas, 'carpeta', 'carpetas'));
      let texto = `Copia recuperada: ${partes.join(', ')}.`;
      if (!r.lista && !r.vistos && !r.carpetas) texto = 'Copia recuperada. Ya tenías todo lo que contenía.';
      if (r.sin_encontrar) texto += ` ${plural(r.sin_encontrar, 'serie de la copia ya no está', 'series de la copia ya no están')} en el catálogo.`;
      setAviso(texto);
      avisar('Copia recuperada');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo recuperar la copia.');
    } finally {
      setOcupado(null);
    }
  };

  const boton =
    'flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:opacity-60';

  return (
    <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Copia de seguridad</h2>
        <p className="mt-1 text-sm text-slate-500">
          Guarda tu lista, tus carpetas y los episodios vistos en un archivo. Si algo falla, recupéralos desde ese archivo.
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={crear} disabled={!!ocupado} className={`${boton} bg-pastel-accent text-white hover:bg-pastel-accentHover`}>
          {ocupado === 'crear' ? <Loader2 className="h-4 w-4 animate-spin" /> : <DatabaseBackup className="h-4 w-4" />}
          Crear copia
        </button>
        <label
          className={`${boton} cursor-pointer bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 ${ocupado ? 'pointer-events-none opacity-60' : ''}`}
        >
          {ocupado === 'recuperar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Recuperar copia
          <input type="file" className="sr-only" onChange={recuperar} disabled={!!ocupado} />
        </label>
      </div>

      {aviso && <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{aviso}</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}

      {automatica && (
        <div className="flex items-center gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <FolderSync className="h-5 w-5 shrink-0 text-pastel-accent" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Copia automática cada semana</p>
            <p className="truncate text-xs text-slate-500">{carpeta ? `En la carpeta «${carpeta}»` : 'Desactivada'}</p>
          </div>
          {carpeta ? (
            <div className="flex shrink-0 gap-1">
              <button type="button" onClick={() => nativo?.elegirCarpetaCopias?.()} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-pastel-accent hover:bg-pastel-cream dark:hover:bg-slate-800">
                Cambiar
              </button>
              <button
                type="button"
                onClick={() => {
                  nativo?.quitarCarpetaCopias?.();
                  setCarpeta('');
                }}
                className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Quitar
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => nativo?.elegirCarpetaCopias?.()} className="shrink-0 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100">
              Elegir carpeta
            </button>
          )}
        </div>
      )}
    </div>
  );
}
