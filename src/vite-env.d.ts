/// <reference types="vite/client" />

interface Window {
  SerieVerseNativo?: {
    guardarClave?: (clave: string, nombre: string, avisos: boolean) => void;
    borrarClave?: () => void;
    refrescarWidgets?: () => void;
    abrirExterno?: (url: string) => void;
    verTrailer?: (clave: string) => boolean;
    guardarCopia?: (nombre: string, json: string) => void;
    elegirCarpetaCopias?: () => void;
    quitarCarpetaCopias?: () => void;
    carpetaCopias?: () => string;
    copiaPendiente?: () => boolean;
    guardarCopiaAutomatica?: (nombre: string, json: string) => void;
    version?: () => string;
    listo?: () => void;
    vibrar?: (tipo: string) => void;
    /** Actualizar la app (8.0). */
    codigoVersion?: () => number;
    paquete?: () => string;
    actualizar?: (url: string) => void;
  };
  estadoActualizacion?: (e: EstadoActualizacion) => void;
  trailerBloqueado?: (clave: string) => void;
  abrirSerieDesdeNativo?: (showId: number, temporada?: number, episodio?: number) => void;
  abrirVistaDesdeNativo?: (vista: string) => void;
  __svVistaPendiente?: string;
  copiaGuardada?: (ok: boolean) => void;
  enlaceDeSesion?: (texto: string) => void;
  __svEnlacePendiente?: string;
  carpetaCopiasElegida?: (nombre: string) => void;
}

type EstadoActualizacion = { fase: 'bajando' | 'permiso' | 'instalando' | 'error'; porcentaje?: number; texto?: string };
