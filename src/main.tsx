import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from '@/context/AuthContext';
import { registerServiceWorker } from '@/lib/pwa';
import './index.css';
import { iniciarAnimaciones } from '@/lib/animaciones';

registerServiceWorker();
iniciarAnimaciones();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>
);

// Cuando la app ya se ha pintado: la animación de arranque termina su secuencia y se va.
requestAnimationFrame(() =>
  requestAnimationFrame(() => {
    window.SerieVerseNativo?.listo?.();
    const a = document.getElementById('arranque');
    if (!a) return;
    const inicio = (window as unknown as { __arranqueInicio?: number }).__arranqueInicio ?? Date.now();
    const reducido =
      matchMedia('(prefers-reduced-motion: reduce)').matches || !document.documentElement.classList.contains('anim');
    setTimeout(() => {
      a.classList.add('fuera');
      setTimeout(() => a.remove(), 400);
    }, reducido ? 0 : Math.max(0, 1700 - (Date.now() - inicio)));
  }),
);
