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
  };
  abrirSerieDesdeNativo?: (showId: number) => void;
  abrirVistaDesdeNativo?: (vista: string) => void;
  __svVistaPendiente?: string;
  copiaGuardada?: (ok: boolean) => void;
  enlaceDeSesion?: (texto: string) => void;
  __svEnlacePendiente?: string;
  carpetaCopiasElegida?: (nombre: string) => void;
}
