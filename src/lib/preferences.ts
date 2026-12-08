// Preferencias guardadas en el dispositivo.
const HIDE_WATCHED = 'serieverse_ocultar_vistos';

export function getHideWatched(): boolean {
  try {
    return localStorage.getItem(HIDE_WATCHED) === '1';
  } catch {
    return false;
  }
}

export function setHideWatched(value: boolean) {
  try {
    if (value) localStorage.setItem(HIDE_WATCHED, '1');
    else localStorage.removeItem(HIDE_WATCHED);
  } catch {
    // Ignorar
  }
}
