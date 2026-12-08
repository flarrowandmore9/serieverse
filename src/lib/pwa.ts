export function registerServiceWorker() {
  // Dentro del APK la web va empaquetada: no hace falta caché propia.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || window.SerieVerseNativo) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
