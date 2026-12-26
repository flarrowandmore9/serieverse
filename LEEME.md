# SerieVerse 8.0

Web y APK de SerieVerse. Mismo diseño que la versión anterior, con lo añadido en la propuesta.

## Qué hay en esta carpeta

- `SerieVerse 8.0.apk`: la app para Android (Android 8 o posterior). Se instala a mano, encima de la anterior.
- `SerieVerse 8.0 Efectos.apk`: versión de prueba con más animaciones. Se llama «SerieVerse Efectos» y se instala al lado de la normal, sin sustituirla. Usa la misma cuenta y los mismos datos.
- `SerieVerse 8.0 Bolt.zip` y `SerieVerse 8.0 Efectos Bolt.zip` (en la carpeta de arriba): el mismo proyecto para importarlo en Bolt. La de efectos solo se diferencia en la línea `VITE_EFECTOS=1` del `.env`.
- `src/`: la web (React + Vite + Tailwind).
- `android/`: el proyecto Android que envuelve la web y añade widgets y avisos.
- `supabase/`: base de datos (`migrations/`) y funciones (`functions/`).
- `docs/migraciones-originales/`: las migraciones de la versión anterior, solo como referencia.

## Novedades de la 8.0

Datos y rendimiento
- Añadir episodios y temporadas funciona en cualquier serie. La causa del error era que la base de datos recorría la tabla entera de episodios (no había un índice adecuado) y se pasaba del tiempo máximo. Ahora hay índices y una sola función (`admin_guardar_episodio`) que guarda y devuelve el episodio. Fecha, título y duración son opcionales.
- Marcar visto se ve al momento en la ficha, en Mis Listas y en los widgets, y se guarda por detrás. Si falla, se deshace y se puede reintentar.
- Cada sección recuerda sus últimos datos: al volver no se queda en blanco. Si una carga tarda, sale un aviso que se quita solo.
- Los errores están siempre en español y dicen qué hacer.

Web y app
- Desplegables propios en «Todos los géneros» y «Cadenas y plataformas», con buscador si la lista es larga.
- Calendario: leyenda elegida en un tono claro y «Estreno España» en mauve suave, también en las temporadas.
- Noticias: cada una puede llevar su fuente. Lo que no se puede confirmar no se publica.
- Mis Listas: orden alfabético por defecto (se recuerda el cambio) y carpetas que se renombran y se ordenan.
- Ficha: reparto más grande y centrado; tipo «Serie Diaria»; Especiales dentro de Temporadas, con contador, barra, tipos e imagen.
- Tráiler siempre dentro de la app: si la serie no tiene, la función `trailer` busca el oficial (TMDB y, si no, el canal de YouTube de la cadena o plataforma), comprueba que se deja incrustar y lo guarda. Solo se ofrece YouTube si el vídeo no se deja ver fuera o si no hay tráiler oficial, y se explica.
- APK: deslizar a los lados cambia de sección. No actúa en tiras, desplegables, ventanas ni fichas.
- Gestión › Textos y menú: «Nombre del botón Noticias». La versión y el tamaño del APK se leen del propio archivo enlazado.
- La app avisa cuando hay una versión nueva y la instala encima con un toque. Antes comprueba que es la misma app, más nueva y con la misma firma. Android siempre pide confirmar la instalación.

Widgets: quedan seis
- Ver a continuación, Próximos episodios, Siguiente por ver, Mis listas, Mi ritmo y ¿Qué veo hoy?
- Se quitan Calendario, Estrenos de la semana, Mis listas (el de la 6.0), Cuenta atrás, Renovadas y canceladas, Hoy en tus plataformas y Para retomar.
- Los seis usan clases que ya existían (`WidgetSeguir`, `WidgetProximos`, `WidgetSiguiente`, `WidgetMosaico`, `WidgetContador`, `WidgetQueVeo`): los que estaban puestos se convierten en el nuevo sin moverse.
- Android no deja que un widget se deslice hacia los lados (ese gesto es de la pantalla de inicio): en Siguiente por ver y ¿Qué veo hoy? se pasa de serie tocando los lados del cartel.
- Código: `WidgetsDatos.kt` (qué se pide y cómo se ordena), `Widgets.kt` (dibujo), `ListaServicio.kt` (filas de las listas), `Actualizador.kt` (versión nueva).

## Novedades de la 7.4 (parte 5: widgets)

- Diez widgets nuevos que se adaptan al tamaño: desde 2×2 (y 4×1 donde tiene sentido) hasta tan grandes como se quiera. En cuadrado enseñan lo justo; al crecer añaden filas o información. Las filas se cuentan para que quepan enteras y los botones se miden con su texto: si no caben, pierden el icono o se quedan en uno, nunca se cortan.
  - Siguiente por ver: un episodio, cartel grande, barra con «S17» y «+1 Visto». En cuadrado, cartel, barra y check.
  - Mis listas · Mosaico: la carpeta que se elige al colocarlo, con sus carteles en mosaico y «+N».
  - Próximos episodios: solo episodios aún no emitidos de las series que se ven o están en Mis listas, por fecha. Dos episodios el mismo día van en una fila («S1 · E1 y E2»). Empieza en mañana: lo de hoy ya se está emitiendo.
  - Cuenta atrás: el estreno que se elige al colocarlo (primero los de tus series, luego los más esperados) y los días que faltan en grande.
  - Estrenos de la semana: estrenos de serie y de temporada en cadenas españolas y plataformas con catálogo en España, en tira de carteles.
  - ¿Qué veo hoy?: una serie pendiente, con «Ver» y «Otra idea».
  - Mi progreso: horas y episodios vistos este mes. No cuenta los marcados en bloque (más de dos episodios de la misma serie en el mismo minuto), porque no son visionado real.
  - Renovadas y canceladas: solo noticias confirmadas de tus series, la última de cada una.
  - Hoy en tus plataformas: lo de hoy en las plataformas que se marcan al colocarlo («Cambiar» para volver a elegir).
  - Para retomar: series sin tocar en más de 30 días o pausadas, con «Seguir» y «Pausar».
- «Siguiente por ver», «Próximos de Mis Listas», «En España esta semana» y «Hoy y esta semana» se sustituyen por sus versiones nuevas (Siguiente, Próximos episodios, Estrenos de la semana y Mi progreso). Los ya colocados se actualizan solos.
- Calendario, Seguir viendo y Mis listas (los de la 6.0) siguen igual.
- Base de datos: funciones nuevas de solo lectura para los widgets (`widget_seguir7`, `widget_proximos7`, `widget_estrenos_futuros`, `widget_cuenta`, `widget_mes`, `widget_estado7`, `widget_hoy7`, `widget_plataformas7`) y `widget_estrenos_semana` reescrita. No se crea ninguna tabla.

## Novedades de la 7.3 (parte 4: Seguir viendo)

- Cerrado, el bloque «Seguir viendo» se ve igual que antes: título, número, tira de carteles y «+N».
- Al abrirlo salen cuatro pastillas con su número: «Todas», «Ver a continuación» (la que se abre siempre), «Próximos» y «Para retomar». Cada serie está en uno solo de los tres últimos grupos.
  - Ver a continuación: tiene episodios emitidos sin ver y la has visto en los últimos 30 días.
  - Próximos: estás al día y espera un episodio. Ordenados por fecha, con la fecha y la cuenta atrás («8 ene · en 15 días»), o «Fecha por confirmar».
  - Para retomar: tiene episodios emitidos sin ver y llevas más de 30 días sin tocarla, o la has pausado. Botones «Seguir», «Pausar» y «Quitar», con «Deshacer».
- Tarjetas: cartel, título, debajo el episodio («E7 · Piranha»), barra redondeada con el progreso de la temporada actual y «S17» al final, y un botón pequeño «Visto» dentro de la tarjeta. Ya no está el total «340/364» ni la flechita.
- Pausar o quitar dura hasta que vuelves a ver un episodio de esa serie: entonces vuelve sola a su sitio.
- Base de datos: tabla `user_seguir` (estado por cuenta) y función `my_seguir`. `my_progress` y `progress_for` no cambian, porque los usan los widgets.

## Novedades de la 7.2 (parte 3: especiales)

- Cada serie puede tener especiales: documentales, entrevistas, especiales fuera de temporada u otros. Cada uno lleva título, tipo, fecha si la hay y duración si la hay.
- Van en su propia pestaña de la ficha, «Especiales (n)», separada de las temporadas. Solo aparece si la serie tiene alguno, salvo para la administradora, que la ve siempre para poder añadirlos.
- Se marcan como vistos con el mismo círculo que los episodios. Los que tienen fecha futura no se pueden marcar. Sin cuenta se guardan en el dispositivo y se suben al iniciar sesión.
- No cuentan en el progreso de las temporadas, ni en Seguir viendo, ni en estadísticas, ni en los widgets.
- La administradora los añade, edita y borra desde la propia pestaña. Para borrar hay que tocar dos veces.
- Tablas nuevas `show_extras` y `user_extras_watched`. La copia de seguridad incluye los especiales vistos y la restauración los recupera. Al fusionar una serie duplicada, sus especiales pasan a la buena.

## Novedades de la 7.1 (parte 2: títulos)

- Series en otros idiomas (turco, japonés, coreano, polaco…): se ven con su título en inglés; si no hay, con el original. Si el original no está en alfabeto latino y no hay inglés, se queda el que tenía. Las series en inglés, español, catalán, euskera o gallego no cambian. Lo que la administradora ha fijado a mano tampoco.
- Se guardan aparte el título original, el idioma original, el inglés y el español (`original_title`, `original_language`, `title_en`, `title_es`). El buscador encuentra la serie por cualquiera de ellos («Kulüp», «Club Estambul» o «The Club»).
- La ficha muestra «Título original» y «En España» cuando no coinciden con el que se ve.
- 723 series han cambiado de título. Los títulos de antes están guardados en la tabla `shows_titulos_antes_70`, y las copias de seguridad antiguas siguen reconociendo las series por ellos.
- La sincronización mantiene todo esto al día con las series nuevas.

## Novedades de la 7.0 (parte 1: fallos)

- Añadir episodios desde la ficha y desde el calendario: si ese número ya existe en la temporada (por ejemplo, el que trae TVMaze), se actualiza ese mismo en vez de crear una copia que luego quedaba escondida. Avisa de lo que ha hecho. Los errores dicen la causa real y salen dentro de la ventana de añadir (antes salían detrás y no se veían).
- Calendario › Estreno en España y Añadir episodio: el buscador de series busca en todo el catálogo (antes solo en las 1.000 últimas: por eso no salía Chicago Med).
- Estrenos en España guardados desde una temporada: el título sale siempre de la serie. Los ocho que estaban como «Serie #número» se han reparado (copia previa del ajuste `spain_premieres` guardada aparte).
- Menú y carpetas: la marca que se desliza ya no se queda a medias ni descolocada. Se recoloca cuando termina de cargar la letra, cuando cambia el tamaño o cuando aparecen botones nuevos, y comprueba su sitio al acabar cada viaje. «Todas» en Mis Listas vuelve a tener su fondo.
- Las ventanas (editor del calendario, contacto, aviso legal y la ventana general) se dibujan por encima de toda la página: el velo oscuro tapa también el menú de arriba.
- Noticias automáticas de todas las categorías: renovadas, canceladas o terminadas, estrenos del año y series nuevas, sin duplicados. Un barrido se ejecuta solo cada hora (`sv_noticias_barrido`, tarea `serieverse-noticias`) y la administradora puede lanzarlo con «Actualizar noticias».
- Renovadas: solo cuenta una temporada con episodios recientes, futuros o sin fecha. Antes contaban temporadas antiguas que la sincronización añadía a series viejas.
- Noticias dudosas: quedan «Pendiente de revisar» con el motivo, y solo las ve la administradora. Puede confirmarlas (✓) u ocultarlas. Las 280 renovadas dudosas que ya existían están marcadas así; no se ha borrado ninguna.
- Noticias › buscador por título: filtra las tarjetas y, para la administradora, muestra las series del catálogo que coinciden, con las noticias que ya tienen o «Sin noticia», y un botón «Añadir».
- Versión «Efectos» (solo en la de prueba): la etiqueta del menú entra letra a letra, el icono activo se balancea de vez en cuando, la píldora se aplasta y rebota al moverse, los botones de arriba rebotan al tocarlos, los avisos de error se sacuden y las tarjetas entran en cascada con rebote.

## Novedades de la 6.1

- La página ya no puede ser más ancha que la pantalla. Con la cuenta de administradora, la cabecera no cabía en móviles estrechos y la app se desplazaba de lado, cortando el borde de las ventanas.
- Más rápida en el móvil. Las fichas y los botones sobre los carteles ya no llevan desenfoque, que era lo que más frenaba al pintar decenas de fichas a la vez. Las fichas entran en cascada más corta y ligera.
- Carteles con reflejo mientras llegan y fundido al llegar. Solo brilla lo que está en pantalla. Los primeros de cada pantalla se piden antes.
- El catálogo abre al instante: guarda la primera página de la última vez y la cambia por la nueva al llegar. Mientras no hay nada, salen fichas de espera.
- Calendario en tres formas: Mes, Semana y Lista. Se recuerda la elegida. Semana muestra los siete días con sus estrenos; Lista, los días del mes que tienen algo, desde hoy (los anteriores, con un botón).
- Menús y pestañas con marca que se desliza: menú principal, carpetas de Mis Listas, orden del catálogo, pestañas de la ficha y todas las pestañas líquidas. En la 6.0 la marca saltaba sin deslizarse; arreglado.
- Más movimiento: cada icono del menú hace su gesto, franja de carga bajo la cabecera, ventanas que se cierran bajando y se arrastran hacia abajo, buscador que baja desde arriba con puntos mientras busca, temporadas que se despliegan con episodios en cascada y anillo en el próximo por ver, cifras de Mis Listas que suben, barras con brillo y un «play» que las recorre, deslizar una serie de Seguir viendo a la derecha para marcar el siguiente episodio, aviso con deshacer al marcar o quitar, serie recién guardada que entra con un salto, interruptores elásticos, sol y luna que giran, vacíos con la claqueta flotando.

## Novedades de la 6.0

- Solo series: los programas de televisión (concursos, realities, entrevistas, informativos, galas…) quedan con tipo `programa` y no salen en Todo, la búsqueda, Plataformas, el calendario, Noticias ni los widgets públicos. Se marcan solos por los géneros y por el tipo de TVMaze o TMDB. Quien ya tenía uno en su lista lo sigue viendo en Mis Listas. La administradora lo corrige en «Editar serie» › «Es un programa de televisión»; esa marca no la cambia la sincronización. En Administración › Series, el buscador encuentra también los programas (con la etiqueta «Programa · oculto»). Las series documentales se quedan.
- Calendario rápido: una sola consulta (`calendario_mes`) devuelve el mes con el tipo de cada episodio ya calculado. Los meses anterior y siguiente se cargan en segundo plano.
- Mis Listas › Seguir viendo: desplegable. Cerrado ocupa una línea con los carteles de las series más recientes y el total; abierto, la lista completa. Recuerda cómo se dejó; la primera vez sale cerrado.
- Instalar › App para Android: enlace al APK, alojado en el almacenamiento de Supabase (`descargas/SerieVerse.apk`). El enlace y el texto de versión y tamaño se cambian en Administración › Ajustes (`apk_url`, `apk_info`). No sale dentro del APK; en iPhone sale en gris. En el móvil el botón «Instalar» queda como icono.
- Noticias automáticas (`noticias_auto`): renovación cuando aparece una temporada nueva (con o sin fecha) y «Cancelada o terminada» cuando la serie pasa a terminada. Solo de las cadenas y plataformas de los menús y de las series que alguien tiene en su lista. Llevan la marca «Auto». La administradora puede ocultarlas o editarlas (al editar, se convierten en tarjeta suya). Si ya hay una tarjeta manual de esa serie en esa sección, la automática no sale.
- Temporada o episodio sin fecha de estreno: ya no da error. Sale como «Sin fecha» y no aparece en el calendario ni en los avisos hasta que tenga fecha.
- Animaciones: pestañas líquidas, pantallas que entran desde su lado, carteles en cascada, ventanas que suben con rebote, tirar para actualizar en Todo y Mis Listas, onda y hundimiento al tocar, chispas al guardar una serie, marca de visto que se dibuja, avisos apilados con «Deshacer» y campana de avisos. En el APK vibra un instante. Se apagan en Mi cuenta › Animaciones.
- Widgets nuevos «Mis listas» (una carpeta con sus carteles, lo pendiente y el próximo estreno; el botón de carpeta pasa a la siguiente) y «Seguir viendo» (una serie cada vez, con «Seguir viendo» o «Próximo episodio», progreso de la temporada y «+1 Visto»). Todos los widgets de lista estrenan diseño, con el círculo para marcar visto en «Siguiente por ver».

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

Los seis usan la cuenta con la que se entra en la app. Se adaptan desde 2×2 celdas. Se refrescan cada pocas horas, a medianoche, al salir de la app y al marcar algo (detalle en «Novedades de la 8.0»).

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
npm run apk              # versión normal
bash scripts/apk.sh efectos   # versión de prueba «Efectos»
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
- `20261209100000_version_6.sql`: marca de programa, fecha de emisión opcional, `calendario_mes`, noticias automáticas (`noticias_auto` y sus disparadores) y el almacén `descargas` del APK.
- `20261209110000_renovaciones_anunciadas.sql`: renovaciones anunciadas sin fecha (`sv_anotar_renovacion`, la llama la sincronización).
- `20261210100000_widgets_6.sql`: datos de los widgets «Mis listas» y «Seguir viendo» (`widget_carpetas`, `widget_carpeta`, `widget_seguir`).
- `20261224100000_noticias_completas.sql`: noticias de todas las categorías, revisión de las dudosas y barrido horario (7.0).
- `20261224120000_titulos_idiomas.sql`: títulos original, inglés y español, búsqueda por todos (`titles_search`), copia de los títulos anteriores y restauración de copias por cualquiera de ellos (7.1).
- `20261224140000_especiales.sql`: especiales de cada serie y especiales vistos, copia de seguridad y fusión de series con especiales (7.2).
- `20261224160000_seguir_viendo.sql`: series pausadas, quitadas o retomadas en Seguir viendo y progreso por temporada (`my_seguir`) (7.3).
- `20261224180000_widgets_7.sql`: funciones de solo lectura de los widgets nuevos (7.4).
- `20261226120000_version_8.sql`: alta de episodios, índices, orden y nombre de carpetas, tipos de especiales, revisión de noticias con fuente y datos de los seis widgets (8.0).
- `SerieVerse 8.0 Supabase.sql` (carpeta de arriba): los cambios de la 7.0 a la 8.0 juntos, para pegarlos en el editor SQL si hiciera falta o para montarlos en otro proyecto. Los de la 8.0 solos están en `20261226120000_version_8.sql`.
- `20261206140000_avisos_por_correo.sql`: avisos por correo a la administradora al crear una cuenta o llegar una sugerencia. Llama a la función `avisos` con la dirección y la clave guardadas en el almacén de secretos (vault) de Supabase.

Los widgets y el calendario del móvil usan una clave privada por usuaria (`user_widget_keys`), nunca la contraseña.

## Pendiente

- Cuando la web esté publicada, añadir su dirección en Supabase (Authentication › URL Configuration) junto a `serieverse://auth`.
- Unas 420 series no tienen sinopsis en ninguna fuente (TMDB en español o inglés, TVMaze). Se pueden escribir a mano en «Editar serie».

