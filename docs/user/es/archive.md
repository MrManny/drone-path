# Archivo

En Archivo puedes indexar carpetas de grabaciones de drones DJI, explorar los vuelos detectados en un mismo mapa, localizar clips que pasaron cerca de un punto o lo grabaron, filtrar por duración y disponibilidad de GPS y exportar rutas combinadas o mapas interactivos.

## Añadir, reanalizar y quitar carpetas vigiladas

La aplicación siempre se inicia en Archivo. Si aún no hay carpetas vigiladas, la barra lateral ofrece **Añadir carpeta…** y **Abrir archivo…**. Para empezar, selecciona **Añadir carpeta…** o **Archivo → Abrir carpeta…** en la [barra de menús](desktop-app.md#barra-de-menús) y elige una carpeta con grabaciones.

La aplicación recuerda la carpeta y la analiza en segundo plano, incluidas las subcarpetas. Si ya hay carpetas configuradas al iniciar, vuelve a analizarlas en segundo plano.

Para administrarlas, pulsa **Carpetas** sobre la lista o abre **Ver → Configuración de la aplicación…**. También puedes pulsar **Reanalizar** junto a **Carpetas** para actualizar la lista directamente.

- **Añadir carpeta…** incorpora otra carpeta vigilada y la analiza.
- **Reanalizar** actualiza el índice de todas las carpetas. Reutiliza los datos de las grabaciones y los archivos adjuntos `.SRT` que no han cambiado, reintenta los clips que fallaron y actualiza su disponibilidad.
- **Cancelar análisis**, en el indicador de progreso o en **Carpetas**, detiene el análisis y conserva los clips ya indexados.
- **Quitar** deja de vigilar la carpeta y borra sus entradas del índice. Los vídeos permanecen en el disco.

La barra lateral muestra el progreso en tiempo real. El índice comparte la base de datos SQLite de cada usuario con `drone-path archive` (consulta [Archivo espacial](cli.md#archivo-espacial)).

## Explorar y buscar vuelos

La barra lateral agrupa las tarjetas con miniaturas por fecha de inicio del vuelo (UTC). Los vuelos sin fecha de grabación aparecen en **Sin fecha**. Cambia el orden con **Más antiguos primero** o **Más recientes primero** sobre la lista.

Escribe parte de un nombre o etiqueta en **Buscar nombres de archivo o etiquetas** para limitar la lista y las rutas del mapa. La búsqueda no distingue mayúsculas y se combina con **Filtros**. Basta con que coincida un clip para que aparezca el vuelo. Despliega la tarjeta para ver las coincidencias. Las exportaciones respetan los filtros activos.

Mientras escribes aparecen hasta ocho etiquetas con su número de grabaciones, primero las que empiezan por el texto y luego las que lo contienen. La búsqueda por nombre sigue activa.

Pulsa una sugerencia para convertirla en filtro y borrar el texto. Con el teclado, usa **Arriba** o **Abajo** para resaltarla, **Intro** para elegirla y **Esc** para cerrar las sugerencias sin borrar el texto.

![Sugerencias Harbor, Harbor approach y Old harbor con recuentos de grabaciones](../../images/app-archive-tag-suggestions.jpg)

Una tarjeta de un solo clip abre la grabación en Revisión. Despliega los vuelos con varios clips para abrirlos individualmente o mostrarlos en el administrador de archivos. Los clips sin conexión siguen visibles pero no se pueden abrir. Al seleccionar una ruta en el mapa, si el vuelo está visible en la barra lateral, Archivo lo despliega y se desplaza hasta el clip.

Pasa el puntero por una tarjeta o una fila de grabación desplegada, o enfócala con el teclado, para ver ocho fotogramas del clip. Al retirar el puntero o el foco vuelve la miniatura estática. Las grabaciones sin conexión pueden mostrar vistas previas en caché. Si el sistema tiene activada la reducción de movimiento, las miniaturas permanecen estáticas.

![Tarjetas con miniaturas agrupadas por fecha junto al mapa por satélite](../../images/app-archive-workspace.jpg)

## Etiquetas de grabaciones

Puedes asignar etiquetas libres a las grabaciones indexadas. Pulsa el icono de etiqueta de la tarjeta para abrir el editor. Si el vuelo tiene varias grabaciones, despliega primero la tarjeta. Escribe en **Añadir una etiqueta** para ver las mismas sugerencias que en la búsqueda. Elige una o pulsa **Intro** sin resaltar ninguna para añadir el texto escrito. Separa varias etiquetas con comas. Pulsa **×** junto a una etiqueta para quitarla.

![El editor sugiere Harbor approach al añadir una etiqueta](../../images/app-archive-tag-editor.jpg)

Las tarjetas de vuelo muestran las etiquetas de sus grabaciones. Pulsa una para buscar coincidencias exactas. Añade otras desde las sugerencias o las tarjetas para exigir que una misma grabación tenga todas las etiquetas activas. Puedes seguir buscando por nombre o etiqueta. Pulsa una etiqueta bajo el buscador para quitar solo ese filtro. De forma predeterminada se muestra una línea. Usa **+N más** para ver las demás y **Mostrar menos** para volver a una línea.

![Los filtros Harbor y Evening dejan solo la grabación con ambas etiquetas](../../images/app-archive-tag-filters.jpg)

La barra lateral, los [comandos de etiquetas](cli.md#etiquetar-grabaciones) y las [herramientas MCP](cli.md#servidor-mcp) comparten la base de datos. Los cambios de la CLI o MCP aparecen automáticamente en la barra lateral. Las etiquetas modifican el índice y dejan intacto el vídeo.

Se eliminan los espacios en los extremos de cada etiqueta. Se admiten entre 1 y 64 puntos de código Unicode imprimibles, incluidos espacios interiores. Se rechazan tabulaciones, saltos de línea y etiquetas vacías, como en `Castle,` (coma final) y `Castle,,Ruins` (dos comas seguidas). Se conserva la primera grafía introducida. Las comparaciones usan minúsculas Unicode y reconocen grafías canónicamente equivalentes.

La asociación depende del nombre y tamaño del archivo, independientemente de la carpeta o unidad. Al volver a analizar una grabación trasladada se recuperan sus etiquetas aunque se haya eliminado la entrada antigua. Cambiar el nombre rompe la asociación. Dos grabaciones de igual nombre y tamaño comparten etiquetas.

## Abrir grabaciones desde Archivo

- Pulsa una grabación disponible en la lista, **Abrir en Revisión** en la información del mapa o una coincidencia de **¿Qué se grabó aquí?** para abrirla en el reproductor con zoom automático.
- Abrir otra grabación sustituye el contenido del reproductor y conserva el contexto de Archivo.

## Explorar el mapa de vuelos

El panel derecho dibuja con Canvas las rutas GPS coincidentes en un tono neutro y las resalta al pasar el puntero o seleccionarlas. Mientras se cargan las teselas aparece `Preparando mapa…` en la parte superior.

- **Agrupación.** En niveles de zoom 11 o inferiores, los clips cercanos forman grupos numerados de color coral. Pasa el puntero para ver cuántas grabaciones hay y pulsa para acercarte hasta distinguir las rutas.
- **Inicio de grabación.** Al desplegar un grupo queda un círculo claro con borde oscuro sobre la primera posición GPS de cada grabación, incluso en rutas muy cortas. Se distingue sobre imágenes por satélite. Puede diferir del despegue y solo aparece si hay ruta GPS. Los inicios superpuestos conservan un círculo numerado. Pulsa para acercarte o elige una grabación si coinciden o siguen juntos con el zoom máximo.
- **Localizar un vuelo.** Pasa el puntero sobre una tarjeta para resaltar la ruta visible. En rutas cortas aparece un punto en la primera posición GPS visible, incluso sobre un grupo. Al retirar el puntero desaparece el resaltado. Se mantienen la posición y el zoom.
- **Selección e información.** Al apuntar o pulsar una ruta o su círculo se resaltan y aparecen nombre del archivo, número de vuelo, distancia y duración abajo a la izquierda. Si el clip seleccionado está disponible, aparece **Abrir en Revisión**. Puedes enfocar los círculos con el teclado y activarlos con `Intro` o `Espacio`. El inicio seleccionado tiene un centro coral mayor. El contorno discontinuo indica que falta conexión.
- **Estilo y navegación.** Alterna entre **Satélite** y **Topográfico** en la barra superior izquierda, compartida con [Aspecto del mapa](desktop-app.md#aspecto-del-mapa) en Revisión. Abajo a la derecha, **Ajustar todo**, `+` y `−` permiten encuadrar todas las rutas coincidentes o cambiar el zoom por pasos. Consulta [Teselas y atribución](tiles-and-attribution.md) para conocer las fuentes y la caché.

![Archivo compacto con el aviso de búsqueda y el botón Cancelar](../../images/app-archive-compact.jpg)

*Con el tamaño mínimo de ventana de 1024 × 600, el aviso pasa debajo de los controles superiores del mapa.*

## Búsqueda por punto

Para encontrar grabaciones en las que el dron pasó cerca de unas coordenadas o apuntó la cámara hacia ellas:

1. Pulsa **¿Qué se grabó aquí?** arriba a la derecha del mapa.
2. Cuando aparezca **Selecciona un punto en el mapa**, pulsa una ubicación. Usa **Cancelar** para salir.

Con el teclado, pulsa `Intro` sobre **¿Qué se grabó aquí?** para enfocar el mapa. Centra el punto bajo la mira con las flechas (`+` / `-` para el zoom) y pulsa `Intro`. Antes de buscar puedes salir con `Esc`.

Pulsar una ruta también busca en esa ubicación.

El panel **¿Qué se grabó aquí?** aparece al pie del mapa y deja visible la barra lateral. Incluye dos pestañas para las coordenadas elegidas.

- **Grabaciones** se abre primero. Ordena por proximidad las coincidencias de **Vista de cámara** (`0 m`) y **Trayectoria** (radio de `50 m` a `500 m` según el zoom).
- **Tomas** muestra los pasos continuos con el punto en cuadro en una fila horizontal de tarjetas. La miniatura usa el fotograma más cercano al centro cuando está disponible. Los detalles accesibles incluyen nombre, intervalo, duración, movimiento, suavidad, distancia media estimada al centro y estabilidad del encuadre. Filtra por **Duración mín.**, **Movimiento** y **Suavidad** y ordena por **Duración**, **Suavidad** o **Más cerca del centro**. Si falta la proyección, como en registros antiguos sin conexión, aparece **Faltan datos de cámara**. Puedes enfocar tomas **Sin conexión** para verlas en el mapa y consultar por qué no se reproducen.

Apunta o enfoca una toma para resaltar su tramo sin mover el mapa. En **Grabaciones**, haz lo mismo con una coincidencia de **Vista de cámara** para ver la superficie estimada que cubría en el suelo. Pulsa una toma disponible o actívala con el teclado para abrirla en Revisión, pausada al inicio del paso. El intervalo se resalta en la línea de tiempo ampliada y se conserva la marca de referencia en el mapa. Pulsa `Esc` o **Cerrar** para cerrar el panel.

![Búsqueda por punto con las grabaciones de ese lugar sobre el mapa por satélite](../../images/app-archive-point-search.jpg)

*El panel inferior de **¿Qué se grabó aquí?** muestra las **Tomas** y **Grabaciones** ordenadas para el punto elegido.*

## Filtrar grabaciones

Pulsa **Filtros** sobre la lista para mostrar u ocultar los controles. Permanecen visibles al desplazarte. El botón indica cuántos filtros están activos y el mapa y la lista muestran los mismos vuelos.

| Filtro | Efecto |
| --- | --- |
| **Duración del vuelo** | Ajusta con los dos tiradores el mínimo y el máximo inclusivos de la duración total de todos los clips del vuelo. |
| **Rango de fechas** | Introduce fechas opcionales **Desde** y **Hasta** para filtrar por día de grabación UTC, ambos incluidos. |
| **Ubicación o carpeta** | Introduce parte de una ruta o carpeta, o coordenadas `lat, lon` para buscar trayectorias a menos de `5 km`. |
| **Solo en la vista actual del mapa** | Al mover el mapa o cambiar el zoom, limita la lista a vuelos que cruzan el área visible. |
| **GPS** | Elige **Cualquiera** para todos los vuelos, **Sí** si al menos un clip debe tener posiciones GPS o **No** para vuelos sin posiciones GPS. |

Cada vuelo debe cumplir todos los filtros activos.

Pulsa **Limpiar todo** en el panel o junto a **Filtros** cuando haya una búsqueda o filtro activo para restablecer todos los valores y volver a mostrar la biblioteca completa en la lista y el mapa.

## Miniaturas, ubicación y exportaciones

Cada tarjeta muestra una miniatura, el nombre del primer clip, la fecha, la duración total, la distancia recorrida si hay GPS y un icono de estado GPS. Apunta al nombre o enfoca la tarjeta para ver el nombre completo. Pulsa **Esc** para cerrarlo. Si falta la miniatura aparece un icono de película.

Despliega un vuelo con varios clips para ver nombres, duraciones, distancias y estados individuales. **Mostrar en la carpeta** resalta un clip disponible en el administrador de archivos del sistema.

Para exportar un vuelo, selecciónalo en el mapa y abre **Exportar** junto a **Abrir en Revisión**.

- **Trayectoria de vuelo…** abre **Exportar vuelo** para ese vuelo. Funciona incluso sin conexión porque la ruta procede del índice.
- **Vídeo del mapa…** abre **Exportar vídeo del mapa** para renderizar el mapa y la ruta sin pasar por Revisión. Si hay varias grabaciones, primero debes elegir una. Las grabaciones sin conexión o ilegibles están desactivadas. Apunta o enfócalas para ver el motivo.

Si faltan datos GPS, tanto **Exportar** como las dos opciones se desactivan con el aviso *Sin datos GPS de vuelo*.

Pulsa **Exportar archivo…** (icono de descarga sobre la lista) para abrir **Exportar archivo**. Si hay una búsqueda por nombre o etiqueta o un filtro activo, aparece **Exportar grabaciones filtradas…** y se respetan esos criterios.

- **Formato.** Elige una ruta GPX (.gpx), GeoJSON (.geojson), KML (.kml) o KMZ (.kmz), o un mapa HTML interactivo (.html).
- **Ocultar zona de despegue.** Recorta la geometría dentro del radio positivo en metros (`500 m` de forma predeterminada) alrededor de la primera y la última posición GPS indexadas de cada vuelo. En HTML también se omiten las áreas de cobertura de la cámara y los nombres de los clips.
- **Opciones del mapa HTML.** Con **Mapa HTML interactivo (.html)** puedes activar **Incluir vista de cámara** (no disponible al ocultar el despegue) y **Mapa sin conexión (sin mapas base en línea)** para bloquear las solicitudes externas de teselas.

Tras elegir el destino aparece una barra de progreso. El cuadro permanece abierto hasta terminar. Pulsa **Mostrar en la carpeta** para abrir la ubicación del resultado o **Cerrar** para salir. Consulta [Exportar la biblioteca](cli.md#exportar-la-biblioteca) para conocer los formatos y las reglas de ocultación.

## Unidades desconectadas y grabaciones ausentes

Si desconectas una unidad externa o tarjeta SD con una carpeta vigilada, o si mueves o borras grabaciones indexadas:

- Las grabaciones ausentes siguen marcadas como **Sin conexión**. Aparecen con rutas discontinuas y siguen disponibles en las búsquedas de **¿Qué se grabó aquí?**.
- Las carpetas vigiladas con archivos ausentes o inaccesibles muestran **Sin conexión** y su nombre aparece atenuado al desplegarlas.
- Para volver a abrir las grabaciones o usar **Mostrar en la carpeta**, conecta la unidad y pulsa **Reanalizar**.

Para limpiar las entradas de archivos trasladados o borrados definitivamente, abre **Carpetas**, pulsa **Quitar entradas sin conexión…** y confirma. Solo se eliminan de la base de datos las rutas y estadísticas de telemetría guardadas de las grabaciones sin conexión. Los vídeos del disco permanecen intactos.

## Navegación con el teclado

Consulta [Atajos de teclado](keyboard-shortcuts.md#archivo) para recorrer la lista con `Arriba` / `Abajo`, ajustar los límites de duración y cerrar los resultados de la búsqueda por punto con `Esc`.
