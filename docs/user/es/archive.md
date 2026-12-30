# Archivo

En Archivo puedes indexar carpetas de grabaciones de drones DJI, explorar los vuelos detectados en un mismo mapa, localizar clips que pasaron cerca de un punto o lo grabaron, filtrar por duración y disponibilidad de GPS y exportar rutas combinadas o mapas interactivos.

## Añadir, reanalizar y quitar carpetas vigiladas

La aplicación siempre se inicia en Archivo. Si aún no hay carpetas vigiladas, la barra lateral ofrece **Añadir carpeta…** y **Abrir archivo…**. Para empezar, selecciona **Añadir carpeta…** o **Archivo → Abrir carpeta…** en la [barra de menús](desktop-app.md#barra-de-menús) y elige una carpeta con grabaciones.

La aplicación recuerda la carpeta y la analiza en segundo plano, incluidas las subcarpetas. Si ya hay carpetas configuradas al iniciar, vuelve a analizarlas en segundo plano.

Puedes combinar vídeos MP4 y fotos DJI (`.jpg`, `.jpeg`, `.dng`) en una carpeta. Atlas lee las coordenadas de los datos XMP de DJI y, si faltan, de los datos GPS de EXIF. Las fotos no necesitan un archivo `.SRT`.

Para administrarlas, pulsa **Carpetas** sobre la lista o abre **Ver → Configuración de la aplicación…**. También puedes pulsar **Reanalizar** junto a **Carpetas** para actualizar la lista directamente.

- **Añadir carpeta…** incorpora otra carpeta vigilada y la analiza.
- **Reanalizar** actualiza el índice de todas las carpetas. Reutiliza los datos de las grabaciones y los archivos adjuntos `.SRT` que no han cambiado, reintenta los clips que fallaron y actualiza su disponibilidad.
- **Cancelar análisis**, en el indicador de progreso o en **Carpetas**, detiene el análisis y conserva los clips ya indexados.
- **Quitar** deja de vigilar la carpeta y borra sus entradas del índice. Los archivos originales permanecen en el disco.

La barra lateral muestra el progreso en tiempo real. El índice comparte la base de datos SQLite de cada usuario con `drone-path archive` (consulta [Archivo espacial](cli.md#archivo-espacial)).

## Explorar y buscar vuelos

De forma predeterminada, Atlas mantiene la lista de vuelos sincronizada con la vista actual del mapa (`N en vista · Mostrar todos`). Pulsa **Mostrar todos** para explorar toda la biblioteca sin importar el mapa, o **Solo mapa** para volver a sincronizar. Atlas puede agrupar fotos y vídeos tomados en el mismo lugar y a una hora similar en un solo vuelo. Despliega el vuelo para ver sus archivos y usa el menú de orden (**Más recientes**, **Más antiguos**, **Más largos**, **Nombre**) para cambiar el orden.

Escribe parte de un nombre o etiqueta en **Buscar vuelos, etiquetas, fechas…** para limitar la lista y las rutas del mapa. La búsqueda no distingue mayúsculas y se combina con **Filtros**. Basta con que coincida un clip para que aparezca el vuelo. Despliega la tarjeta para ver las coincidencias. Las exportaciones respetan los filtros activos.

Mientras escribes aparecen hasta ocho etiquetas con su número de grabaciones, primero las que empiezan por el texto y luego las que lo contienen. La búsqueda por nombre sigue activa.

Pulsa una sugerencia para convertirla en filtro y borrar el texto. Con el teclado, usa **Arriba** o **Abajo** para resaltarla, **Intro** para elegirla y **Esc** para cerrar las sugerencias sin borrar el texto.

![Sugerencias Hill, Hills y Foothill con recuentos de grabaciones](../../images/app-archive-tag-suggestions.jpg)

Una tarjeta de un solo clip abre la grabación en Revisión. Despliega los vuelos con varios clips para abrirlos individualmente o mostrarlos en el administrador de archivos. Los clips sin conexión siguen visibles pero no se pueden abrir. Al seleccionar una ruta en el mapa, si el vuelo está visible en la barra lateral, Archivo lo despliega y se desplaza hasta el clip.

Cada foto con GPS tiene un marcador en vez de una ruta. Acerca el mapa para separar los grupos y ver las miniaturas. Las fotos sin GPS no tienen marcador.

![Atlas con tres fotos, dos vídeos y marcadores de fotos en el mapa por satélite](../../images/app-archive-workspace.jpg)

## Etiquetas de grabaciones

Puedes asignar etiquetas libres a las grabaciones indexadas. Abre el menú **⋯** de la tarjeta, o haz clic derecho en ella, y elige **Editar etiquetas**. Si el vuelo tiene varias grabaciones, despliega la tarjeta y pulsa el icono de etiqueta junto a una grabación. Escribe en **Añadir una etiqueta** para ver las mismas sugerencias que en la búsqueda. Elige una o pulsa **Intro** sin resaltar ninguna para añadir el texto escrito. Separa varias etiquetas con comas. Pulsa **×** junto a una etiqueta para quitarla.

![El editor sugiere Hills al añadir una etiqueta](../../images/app-archive-tag-editor.jpg)

Las tarjetas de vuelo muestran las etiquetas de sus grabaciones. Pulsa una para buscar coincidencias exactas. Añade otras desde las sugerencias o las tarjetas para exigir que una misma grabación tenga todas las etiquetas activas. Puedes seguir buscando por nombre o etiqueta. Pulsa una etiqueta bajo el buscador para quitar solo ese filtro. De forma predeterminada se muestra una línea. Usa **+N más** para ver las demás y **Mostrar menos** para volver a una línea.

![Los filtros Hill y Evening dejan solo la grabación con ambas etiquetas](../../images/app-archive-tag-filters.jpg)

La barra lateral, los [comandos de etiquetas](cli.md#etiquetar-grabaciones) y las [herramientas MCP](cli.md#servidor-mcp) comparten la base de datos. Los cambios de la CLI o MCP aparecen automáticamente en la barra lateral. Las etiquetas modifican el índice y dejan intacto el archivo original.

Se eliminan los espacios en los extremos de cada etiqueta. Se admiten entre 1 y 64 puntos de código Unicode imprimibles, incluidos espacios interiores. Se rechazan tabulaciones, saltos de línea y etiquetas vacías, como en `Castle,` (coma final) y `Castle,,Ruins` (dos comas seguidas). Se conserva la primera grafía introducida. Las comparaciones usan minúsculas Unicode y reconocen grafías canónicamente equivalentes.

La asociación depende del nombre y tamaño del archivo, independientemente de la carpeta o unidad. Al volver a analizar una grabación trasladada se recuperan sus etiquetas aunque se haya eliminado la entrada antigua. Cambiar el nombre rompe la asociación. Dos grabaciones de igual nombre y tamaño comparten etiquetas.

## Abrir grabaciones desde Archivo

- Pulsa una grabación disponible en la lista, **Abrir en Revisión** en la información del mapa o una coincidencia de **Tomas del punto** para abrirla en el reproductor con zoom automático.
- Abrir otra grabación sustituye el contenido del reproductor y conserva el contexto de Archivo.

## Explorar el mapa de vuelos

El panel derecho dibuja con Canvas las rutas GPS coincidentes en un tono neutro y las resalta al pasar el puntero o seleccionarlas. Mientras se cargan las teselas aparece `Preparando mapa…` en la parte superior.

- **Agrupación.** En niveles de zoom 11 o inferiores, los clips cercanos forman grupos numerados de color coral. Pasa el puntero para ver cuántas grabaciones hay y pulsa para acercarte hasta distinguir las rutas.
- **Inicio de grabación.** Al desplegar un grupo queda un círculo claro con borde oscuro sobre la primera posición GPS de cada grabación, incluso en rutas muy cortas. Se distingue sobre imágenes por satélite. Puede diferir del despegue y solo aparece si hay ruta GPS. Los inicios superpuestos conservan un círculo numerado. Pulsa para acercarte o elige una grabación si coinciden o siguen juntos con el zoom máximo.
- **Localizar un vuelo.** Pasa el puntero sobre una tarjeta para resaltar la ruta visible. En rutas cortas aparece un punto en la primera posición GPS visible, incluso sobre un grupo. Al retirar el puntero desaparece el resaltado. Se mantienen la posición y el zoom.
- **Selección e información.** Al apuntar o pulsar una ruta o su círculo se resaltan y aparecen nombre del archivo, número de vuelo, distancia y duración abajo a la izquierda. Si el clip seleccionado está disponible, aparece **Abrir en Revisión**. Puedes enfocar los círculos con el teclado y activarlos con `Intro` o `Espacio`. El inicio seleccionado tiene un centro coral mayor. El contorno discontinuo indica que falta conexión.
- **Estilo y navegación.** Alterna entre **Satélite** y **Topográfico** en la barra superior izquierda, compartida con [Aspecto del mapa](desktop-app.md#aspecto-del-mapa) en Revisión. Abajo a la derecha, `+` y `−` permiten cambiar el zoom por pasos. Consulta [Teselas y atribución](tiles-and-attribution.md) para conocer las fuentes y la caché.

![Atlas filtrado por Fotos con tres miniaturas](../../images/app-archive-compact.jpg)

*En tamaños compactos, la barra de Atlas y el mapa por satélite permanecen lado a lado con búsqueda, filtros y controles de mapa.*

## Búsqueda por punto

Usa **Tomas del punto** para encontrar cada grabación cuya cámara apuntó a un lugar elegido (o pasó cerca):

1. Haz clic en cualquier espacio vacío del mapa para colocar un marcador naranja y abrir el panel **Tomas del punto** en la barra lateral.
2. Activa **Conos de vista de cámara** arriba a la derecha del mapa para previsualizar las huellas estimadas de la cámara.

El marcador de una foto indica la posición del dron, no la del sujeto. Para encontrar fotos del punto elegido, Atlas necesita datos de altitud y orientación del estabilizador que permitan estimar el campo de visión.

Con el teclado, enfoca el mapa, desplázate con las flechas (`+` / `-` para el zoom) y pulsa `Intro` para fijar el punto bajo la mira. Pulsa **← Vuelos**, **Quitar marcador** o `Esc` para borrar el marcador y volver a la lista de vuelos.

El panel **Tomas del punto** muestra las pasadas continuas como tarjetas con miniatura, nombre, intervalo, duración, movimiento, porcentaje descentrado y estabilidad. Ordena por **Centradas**, **Más suaves** o **Más largas**. Si ninguna pasada encuadró el punto, puedes mostrar clips cercanos en `250 m` con **Mostrar clips cercanos**.

![Panel Tomas del punto de Atlas con cinco pasadas ordenadas junto al mapa por satélite y el marcador con huella de cámara](../../images/app-archive-point-search.jpg)

*Tomas del punto: al hacer clic en un punto del mapa de Atlas se ordenan las pasadas que encuadraron esa coordenada y se destaca su huella estimada.*

## Filtrar grabaciones

Pulsa el botón **Filtros** junto al buscador para abrir el panel de filtros. El botón muestra un contador solo cuando hay filtros activos, los filtros activos aparecen como etiquetas extraíbles debajo del buscador y el mapa y la lista muestran los mismos vuelos.

| Filtro | Efecto |
| --- | --- |
| **Disponibilidad** | Elige **Todos**, **En línea** o **Sin conexión** para filtrar según si los archivos están disponibles. |
| **Tipo de medio** | Elige **Todos**, **Videos** o **Fotos** para limitar la lista y el mapa por tipo de medio. |
| **Rango de fechas** | Introduce fechas opcionales **Desde** y **Hasta** para filtrar por día de grabación UTC, ambos incluidos. |
| **Tipo de toma** | Filtra los vuelos que contienen una maniobra específica. |
| **Carpeta** | Limita los resultados a una carpeta vigilada. |
| **GPS** | Elige **Cualquiera** para todos los vuelos, **Sí** si al menos un clip debe tener posiciones GPS o **No** para vuelos sin posiciones GPS. |
| **Ubicación o carpeta** | Introduce parte de una ruta o carpeta, o coordenadas `lat, lon` para buscar trayectorias a menos de `5 km`. |

Cada vuelo debe cumplir todos los filtros activos.

Pulsa cualquier etiqueta de filtro para quitar solo ese filtro, o pulsa **Limpiar todo** en el panel o junto a las etiquetas activas para restablecer todos los valores y volver a mostrar la biblioteca completa en la lista y el mapa.

## Miniaturas, ubicación y exportaciones

Las tarjetas muestran el nombre del vuelo o del archivo, la fecha y las etiquetas. Usa **⋯ → Renombrar vuelo** para cambiar el nombre del vuelo sin renombrar los archivos.

Al exportar rutas, las fotos con GPS se guardan como puntos de ruta GPX o puntos GeoJSON/KML, no como líneas. En un mapa HTML interactivo, selecciona el marcador de una foto para consultar datos como la altitud y los ángulos del estabilizador. **Vídeo del mapa…** requiere un vídeo.

> Un vuelo con una sola foto tiene una única posición GPS. Cualquier radio de ocultación del despegue mayor que cero elimina ese punto de la exportación.

Despliega un vuelo con varios clips para ver nombres, duraciones, distancias y estados individuales. **Mostrar en la carpeta** resalta un clip disponible en el administrador de archivos del sistema.

Para exportar un vuelo, selecciónalo en el mapa y abre **Exportar** junto a **Abrir en Revisión**.

- **Trayectoria de vuelo…** abre **Exportar vuelo** para ese vuelo. Funciona incluso sin conexión porque la ruta procede del índice.
- **Vídeo del mapa…** abre **Exportar vídeo del mapa** para renderizar el mapa y la ruta sin pasar por Revisión. Si hay varias grabaciones, primero debes elegir una. Las grabaciones sin conexión o ilegibles están desactivadas. Apunta o enfócalas para ver el motivo.

Si faltan datos GPS, tanto **Exportar** como las dos opciones se desactivan con el aviso *Sin datos GPS de vuelo*.

Para exportar varios vuelos o toda la biblioteca, cambia a **Compartir y conectar** en la barra superior (**Exportar trazas combinadas**). Elige el alcance (todos los vuelos, vista actual de Atlas, por etiqueta o vuelos seleccionados), ajusta el radio de privacidad de despegue/aterrizaje en la vista previa del mapa y exporta a GPX, GeoJSON, KML, KMZ o mapa HTML interactivo (`.html`). Consulta [Exportar la biblioteca](cli.md#exportar-la-biblioteca) para conocer los formatos y las reglas de ocultación.

## Unidades desconectadas y grabaciones ausentes

Si desconectas una unidad externa o tarjeta SD con una carpeta vigilada, o si mueves o borras grabaciones indexadas:

- Las grabaciones ausentes siguen marcadas como **Sin conexión**. Aparecen con rutas discontinuas y siguen disponibles en las búsquedas de **Tomas del punto**.
- Las carpetas vigiladas con archivos ausentes o inaccesibles muestran **Sin conexión** y su nombre aparece atenuado al desplegarlas.
- Para volver a abrir las grabaciones o usar **Mostrar en la carpeta**, conecta la unidad y pulsa **Reanalizar**.

Para limpiar las entradas de archivos trasladados o borrados definitivamente, abre **Carpetas**, pulsa **Quitar entradas sin conexión…** y confirma. Solo se eliminan de la base de datos las rutas y estadísticas de telemetría guardadas de las grabaciones sin conexión. Los archivos originales del disco permanecen intactos.

## Navegación con el teclado

Consulta [Atajos de teclado](keyboard-shortcuts.md#archivo) para recorrer la lista con `Arriba` / `Abajo`, ajustar los límites de duración y cerrar los resultados de la búsqueda por punto con `Esc`.
