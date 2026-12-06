# SerieVerse 3.0 (versión web)

Extraído del APK `SerieVerse_3.0.apk`. La app Android era un WebView que cargaba esta web
ya compilada (React + Vite + Supabase + TMDB), así que aquí se sirve tal cual desde `dist/`.

    npm run dev      # http://localhost:5173

## Notas
- Es código **compilado/minificado**: no existe el código fuente original en el APK.
  Para seguir desarrollando en Bolt, pídele que lo reescriba a partir de `dist/` como referencia.
- Las funciones nativas de Android (widgets, ventana de tráiler, copias en carpeta, avisos)
  no existen en web; la app ya las desactiva sola.
- Inicio de sesión (Supabase): añade la URL de Bolt en *Authentication → URL Configuration → Redirect URLs*.
