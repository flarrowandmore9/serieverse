# SerieVerse 4.0

Web y APK de SerieVerse. Mismo diseño que la versión anterior, con lo añadido en la propuesta.

## Qué hay en esta carpeta

- `SerieVerse 4.0.apk`: la app para Android (Android 8 o posterior). Se instala a mano.
- `SerieVerse 4.0 Bolt.zip` (en la carpeta de arriba): el mismo proyecto para importarlo en Bolt. Es la web idéntica a la del APK, sin la parte Android.
- `src/`: la web (React + Vite + Tailwind).
- `android/`: el proyecto Android que envuelve la web y añade widgets y avisos.
- `supabase/`: base de datos (`migrations/`) y funciones (`functions/`).
- `docs/migraciones-originales/`: las migraciones de la versión anterior, solo como referencia.

## Novedades de la 4.0

- Web de Bolt y APK unidos: los dos usan la misma base de datos y el mismo código, así que las cuentas, listas y vistos son los mismos en los dos.
- Cuentas de la primera versión de Bolt: la primera vez que alguien con cuenta antigua entra con su correo y su contraseña de siempre, la cuenta pasa sola a la base nueva, ya confirmada, con su nombre, fecha de alta, foto, carpetas y lista (función `cuenta-anterior`). Si intenta crear la cuenta otra vez con la misma contraseña, se le recupera la antigua en vez de crear otra.
- Plataformas y Cadenas: nueva opción «Todos», que busca en todas las cadenas y plataformas sin importar el país. Se añaden 3Cat, Flooxer, AMC+ (España), USA Network, Syfy, TNT, PBS, Comedy Central, Nickelodeon, Disney Channel, Cartoon Network, National Geographic, Discovery, Investigation Discovery, The WB, Fox Kids, MGM+, BET+ y Shudder. La lista está en `src/lib/canales.ts`.
- Noticias: el filtro de cadena o plataforma muestra siempre todas, haya noticias de ellas o no.
- La dirección de la base de datos y las claves públicas van escritas en el código (`src/lib/supabase.ts`, `src/lib/tmdb.ts`), así Bolt no puede cambiarlas por las de otra base.

## Novedades de la 3.0

- Tráiler en una ventana flotante propia en el APK: sin marcos ni publicidad, se arrastra, se amplía a pantalla completa y sigue en una ventanita al salir de la app. Si YouTube no deja leer el vídeo directamente, la misma ventana usa su reproductor. En la web sigue el reproductor de YouTube.
- Reparto: al tocar un actor o actriz salen sus series. Las que están en SerieVerse se abren desde ahí; el resto aparecen en «Otras series».
- Copia de seguridad en «Mi cuenta»: guarda la lista, las carpetas, los episodios vistos y los ajustes del dispositivo en un archivo, y los recupera desde él. Recuperar solo añade lo que falta, no borra nada. En el APK el archivo se guarda donde se elija (el móvil, Drive, OneDrive…) y hay copia automática semanal en una carpeta del móvil (se guardan las 6 últimas). En la web la copia se descarga.
- Sinopsis de la serie: si no existe en español, se usa la de TMDB en inglés.
- Series duplicadas (una creada a mano y otra sincronizada) fundidas en una sola, con sus vistos y listas.
- Animación de arranque con el icono: aparece con un rebote, la tapa de la claqueta se cierra de golpe, brillan los destellos y aparece el nombre. Si el móvil tiene las animaciones desactivadas, el icono sale quieto.
- Nuevo proyecto de Supabase (el de la administradora). Se pasaron las cuentas (con su contraseña), el catálogo, los episodios, las listas y las fotos de perfil. El proyecto anterior ya no se usa y su sincronización está parada.
- Correos de la cuenta: se mantiene la confirmación del correo. En el APK, los enlaces de los correos (confirmar la cuenta, cambiar la contraseña o el correo) abren la app directamente. Al abrir el enlace de «He olvidado mi contraseña» se pide la contraseña nueva.
- Servidor de correo propio (Gmail de la administradora) con remitente «SerieVerse» y plantillas en español: la confirmación, el cambio de contraseña y el cambio de correo llegan a cualquier usuaria.
- Avisos para la administradora: recibe un correo cada vez que alguien crea una cuenta y cada vez que llega una sugerencia (función `avisos`). Al responder al aviso de una sugerencia se contesta a quien la envió, si dejó su correo.

## Novedades de la 2.0

- Botón «Ver tráiler» en la ficha. Tráiler en español si existe; si no, en inglés.
- Cadenas nuevas: AMC+, FX, Starz, Freeform, Showtime, Paramount+, Peacock, Movistar Plus+, SkyShowtime, Filmin y FOX España.
- Sinopsis de cada episodio, en dos líneas con «Leer más». Fuentes, por orden: TMDB en español, RTVE Play (series de RTVE), TMDB en inglés y TVMaze. Las que solo existen en inglés llevan la nota «Sinopsis en inglés». Si la sincronización aún no ha pasado por una serie, la app las busca al abrir la temporada.
- Marcar como visto un episodio, una temporada o la serie entera.
- Mis Listas: Seguir viendo, estadísticas, avisos, calendario para el móvil y ocultar vistos en el calendario.
- Búsqueda sin tildes («shogun» encuentra «Shōgun»).
- Catálogo y plataformas con desplazamiento continuo. Cada sección se descarga al abrirla.

## Widgets del APK

- Calendario: lo que se emite cada día, con flechas. Tocar la fecha vuelve a hoy.
- Siguiente por ver: el círculo marca el episodio sin abrir la app.
- Próximos de Mis Listas: próximos 7 días.
- En España esta semana: cadenas y plataformas españolas y estrenos en España.
- Hoy y esta semana: dos cifras.

Calendario y España funcionan sin cuenta. Los de Mis Listas usan la cuenta con la que se entra en la app. Se refrescan cada pocas horas, al salir de la app y al marcar algo.

## Sincronización

La función `sync-catalog` se ejecuta cada 2 minutos (pg_cron). Primero carga las series que nunca se han sincronizado. Después repasa las que siguen en emisión cada 12 horas y el resto cada 3 días. Las cadenas nuevas se descubren poco a poco en TMDB.

Los capítulos añadidos a mano se funden con los que llegan de TVMaze o TMDB: se conservan sus marcas y los vistos.

Lo que la administradora cambia a mano en «Editar serie» queda bloqueado y la sincronización no lo pisa.

## Compilar

Web:

```
npm install
npm run build
```

APK (necesita Java 17 y el SDK de Android):

```
npm run apk
```

Deja `SerieVerse <versión>.apk` en esta carpeta. La versión está en `android/app/build.gradle.kts`.

Si se cambia `src/lib/platforms.ts`, hay que copiarlo a la función con `npm run copiar-plataformas` y volver a publicarla.

## Base de datos

- `20261205120000_serieverse_v2.sql`: esquema completo.
- `20261205130000_busqueda_sin_tildes.sql`: búsqueda sin tildes.
- `20261205140000_widgets_publicos.sql`: datos para los widgets sin cuenta.
- `20261206090000_fusion_manual_tmdb.sql`: fusión de capítulos manuales con los de TMDB.
- `20261206100000_fusion_series_duplicadas.sql`: fusión de una serie creada a mano con la sincronizada.
- `20261206120000_copias_de_seguridad.sql`: crear y recuperar copias de seguridad (`my_backup`, `restore_backup`). La copia guarda cada serie con todos sus identificadores y cada episodio por temporada y número, así se recupera aunque cambien los ids del catálogo.
- `20261207100000_traspaso_cuentas_anteriores.sql`: traspaso de cuentas de la primera versión de Bolt (`sv_correo_registrado`, `sv_traspasar_datos`); las cuentas traspasadas no generan aviso de cuenta nueva.
- `20261206140000_avisos_por_correo.sql`: avisos por correo a la administradora al crear una cuenta o llegar una sugerencia. Llama a la función `avisos` con la dirección y la clave guardadas en el almacén de secretos (vault) de Supabase.

Los widgets y el calendario del móvil usan una clave privada por usuaria (`user_widget_keys`), nunca la contraseña.

## Pendiente

- Cuando la web esté publicada, añadir su dirección en Supabase (Authentication › URL Configuration) junto a `serieverse://auth`.
- Unas 420 series no tienen sinopsis en ninguna fuente (TMDB en español o inglés, TVMaze). Se pueden escribir a mano en «Editar serie».

