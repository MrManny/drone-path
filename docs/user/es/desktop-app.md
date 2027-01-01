# Aplicación de escritorio

## Instalación

Descarga el instalador o ejecutable portátil de Windows o la AppImage de Linux desde [GitHub Releases](https://github.com/MrManny/drone-path/releases). Desde el repositorio, ejecuta `npm run build && npm run app`.

## Barra de menús

- **Archivo** permite abrir archivos (`Ctrl+O`) o carpetas, exportar el vídeo del mapa o la telemetría y salir. Si hay una exportación en curso, confirma la salida.
- **Ver** incluye disposición y aspecto del mapa, telemetría en directo y ajustes. Las tres disposiciones y ambas exportaciones necesitan una grabación abierta con GPS.
- **Ayuda** contiene el manual y la información de la aplicación. Consulta los [atajos de menú](keyboard-shortcuts.md#barra-de-menús).

## Modos del espacio de trabajo

La barra superior alterna entre tres modos: **Atlas** (biblioteca de vuelos y **Tomas del punto**), **Reproductor** (vídeo y mapa sincronizados, **Tomas** y **Map Studio**) y **Compartir y conectar** (exportación combinada de rutas/HTML con vista previa del mapa y configuración MCP para asistentes de IA). El control **Carpetas** a la derecha gestiona las carpetas vigiladas desde cualquier modo.

## Idioma

Elige **Ver → Configuración de la aplicación → Idioma**. La interfaz y el manual sin conexión cambian de inmediato y recuerdan la selección al reiniciar. La opción predeterminada del sistema usa el idioma preferido del equipo si está disponible y, en caso contrario, el inglés.

## Abrir una grabación

La aplicación abre el [Archivo](archive.md) y vuelve a analizar las carpetas vigiladas en segundo plano. Para abrir un vídeo MP4, elige **Abrir archivo…** en la barra lateral, **Archivo → Abrir…** o `Ctrl+O`. Si la última carpeta sigue disponible, el selector se abre allí. Para indexar una carpeta, usa **Añadir carpeta…** en la barra vacía o **Archivo → Abrir carpeta…**.

![Archivo vacío con las opciones de añadir carpeta y abrir archivo](../../images/app-empty-workspace.jpg)

**Abrir una foto:** En [Atlas](archive.md), selecciona **Añadir carpeta…**, abre **Filtros → Fotos** y abre un JPEG. El **Reproductor** muestra la imagen fija y, si hay datos GPS, su posición en la pestaña **Mapa** además de altitud, dimensiones y **Exportar track** (GPX, GeoJSON, KML, KMZ) en la pestaña **Telemetría**. La línea de tiempo, las tomas y Map Studio solo están disponibles para vídeos. Atlas puede indexar los metadatos DNG. Usa un JPEG para ver la imagen.

## Revisar un vuelo

Al abrir una grabación se cambia a **Reproductor**, donde el dron avanza por la ruta al ritmo del vídeo. Usa **← Atlas** en la cabecera (o **Atlas** arriba) para volver a la biblioteca.

### Disposición

En **Ver → Disposición del mapa**, elige una opción para toda la sesión. Al lado del vídeo, arrastra el divisor o enfócalo y usa `Left`, `Right`, `Home` o `End`. En imagen en imagen, arrastra el tirador para mover el mapa o sus bordes y esquinas para cambiar el tamaño. Restablece la disposición para recuperar el tamaño y la posición iniciales. También puedes ocultar el mapa.

En ambas vistas, los controles flotan sobre el mapa: **2D/3D** arriba a la izquierda, vista de cámara (icono de ojo) arriba a la derecha, **+** / **−** abajo a la derecha en 2D y una píldora compacta de telemetría abajo a la izquierda. La escala indica la distancia. **Ver → Telemetría en directo → En el mapa** muestra rumbo, altitud y velocidad en la parte inferior. Un guion indica un valor ausente. Si faltan todos o desactivas esta opción, se oculta la fila. Abre **Créditos del mapa** bajo el vídeo para ver los enlaces de las capas activas.

![Vídeo y mapa sincronizados en paralelo](../../images/app-review-split.jpg)

![Mapa superpuesto en una esquina del vídeo](../../images/app-review-overlay.jpg)

### Buscar un momento

- En 2D, pasa el puntero sobre la ruta para ver el tiempo y haz clic para saltar allí. En los cruces se elige el paso más cercano al instante actual, incluso en pausa.
- Enfoca una toma o pasa el puntero para consultar duración, movimiento, fluidez y estabilidad de exposición. Haz clic o pulsa `Enter` para ir al principio.
- La línea de tiempo indica tiempo, velocidad y altitud disponibles al pasar el puntero. Enfoca el control de posición y usa las flechas con un lector de pantalla. El [análisis de nitidez](cli.md#nitidez) guardado añade una pista. La búsqueda por punto añade la distancia al centro del fotograma, con huecos fuera de cuadro o sin proyección. Al enfocar o apuntar verás posición 2D y distancia sincronizadas con la reproducción, el zoom y el desplazamiento.

Usa **Acercar** o `Ctrl` y la rueda para ampliar. Desplázate horizontalmente o con `Shift` y la rueda sin interrumpir la reproducción. Ajusta a la grabación para verla completa. Consulta los [atajos](keyboard-shortcuts.md).

La telemetría permite estimar despegue y aterrizaje (ascenso inicial o descenso final rápidos), vuelo estacionario (posición, altura e inclinación estables), revelado con estabilizador (inclinación sin aceleración brusca), órbita (giro moderado en movimiento), planeo suave (velocidad, rumbo y altura estables) y reposicionamiento (otros movimientos).

### Vista de cámara

Activa el icono de ojo en la esquina superior derecha del mapa. Está apagado inicialmente y conserva el estado entre grabaciones y vistas durante la sesión. El botón pulsado indica que está activo. Pasa el puntero para consultar los detalles.

![Huella estimada en azul en el mapa 2D](../../images/app-review-camera-view.jpg)

> La estimación supone terreno plano a la altura de despegue y un objetivo de 75° × 50°. Pendientes, zoom y recortes cambian la cobertura real.

Con GPS reciente y orientación e inclinación del estabilizador, verás una línea discontinua con un polígono 2D (requiere inclinación hacia abajo y altura relativa) o esquinas abiertas en 3D. Cerca del horizonte, al mirar arriba o sin altura, en 2D solo aparece la dirección con una flecha. Sin inclinación en 3D se muestra una referencia horizontal. Sin orientación, como en grabaciones solo con `.SRT`, o con lagunas de GPS o estabilizador de más de tres segundos, se oculta.

Al abrir una toma de la [búsqueda por punto](archive.md#búsqueda-por-punto), la reproducción se pausa al inicio del paso, se amplía y resalta el intervalo con contexto y se marca el punto en 2D sin cambiar la vista de cámara.

### Vuelo en 3D

La cámara sigue al dron al reproducir o buscar. Arrastra con el botón derecho horizontalmente para girar o verticalmente para inclinar. Usa la rueda o `+` y `-` para el zoom. Cambiar de modo mantiene la reproducción y la indicación de cámara anclada al dron.

> La altitud parte del suelo en la primera posición GPS válida y aplica cambios relativos. No sirve para medir la distancia al terreno.

Requiere internet y WebGL2. Si falla, usa 2D. El relieve procede de [Mapterhorn](https://mapterhorn.com/attribution/) y las imágenes de [EOxCloudless 2016, CC BY 4.0](https://cloudless.eox.at/documentation/license), hasta unos 85° norte y sur. La resolución de 10 m limita el detalle.

#### Edificios y árboles

Activa esta capa opcional de [OpenStreetMap](https://www.openstreetmap.org/copyright). Sin alturas se estiman 3 m por planta o 6 m sin número de plantas, y alturas variables para la vegetación. La caché guarda ocho consultas durante 24 horas. Si falta una, se envían los límites de la zona con hasta 500 m de margen, sin audio ni vídeo, a [FOSSGIS](https://overpass-api.de/), [Private.coffee](https://overpass.private.coffee/#privacy-policy) y después [VK Maps en Rusia](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances). Si falla o la zona es demasiado grande, continúa sin la capa o actívala de nuevo para reintentar.

![Árboles junto al recorrido en 3D](../../images/app-review-3d.jpg)

## Exportar vídeo

Se exporta solo el mapa. Superpón el vídeo resultante al original en una capa independiente del editor.

1. Con una grabación abierta en **Reproductor**, selecciona la pestaña **Estudio** en el panel lateral (o **Archivo → Exportar vídeo del mapa…**).
2. En **Exportar**, elige tamaño, **Calidad / Códec** (H.264 o H.265), **Carpeta de salida** y pista de vuelo adicional opcional.
3. Inicia el renderizado. El progreso y el nombre final aparecen en el panel.

![Inspector Map Studio en la sección Exportar](../../images/app-export-form.jpg)

## Exportar telemetría

**Archivo → Exportar telemetría…** guarda posición, altitud, orientación del dron y cámara y ajustes como el obturador cuando estén disponibles. En vídeos sugiere `<recording>.telemetry.json` en la carpeta de exportación (sin extensión guarda JSON por fotograma). En fotos con GPS sugiere `<recording>.gpx` y exporta a `.gpx`, `.geojson`, `.kml` o `.kmz` (el formato `.json` solo está disponible para vídeos). Muestra el archivo en la carpeta o reintenta con otro destino si falla.

Como en [`--track-out`](cli.md#exportar-rutas), las rutas usan posiciones GPS, se interrumpen en lagunas y dan altitud sobre el nivel medio del mar en metros cuando existe. Sin UTC fiable en las fuentes actuales no hay marcas de tiempo y KML usa líneas.

## Aspecto del mapa

Abre la pestaña **Estudio** en el panel lateral (o **Ver → Aspecto del mapa…**) para ajustar el mapa y la exportación. Los cambios se aplican y guardan al instante.

- **Preajustes:** selecciona un preajuste guardado o guarda tu configuración actual.
- **Mapa base y color del trazo:** elige **Satélite** o **Topográfico**, el color predeterminado, una muestra o un color personalizado (`#e63946` o `#e63946cc`).
- **Cámara y zoom:** **Seguir** centra el dron y **Vista general** muestra toda la ruta. Activa el ajuste automático de zoom o fija un nivel manual de 2 a 19.
- **HUD:** alterna rumbo (**Flecha** o **Grados**), altitud y velocidad para la exportación. Usa **Tamaño de lecturas** (**Pequeño**, **Mediano**, **Grande**) para cambiar el tamaño de los indicadores del HUD independientemente de la escala y la atribución, y **Posición** para anclarlos en cualquiera de seis posiciones del cuadro (arriba/abajo × izquierda/centro/derecha), con vista previa en vivo y colocación coherente sobre el vídeo. Los colores de rastro oscuros cambian automáticamente los indicadores a un fondo claro con texto oscuro para mantener el contraste.

![Reproductor con Map Studio abierto mostrando Preajustes, Apariencia, HUD y Exportar](../../images/app-review-map-appearance.jpg)

### Telemetría y zoom

**Ver → Telemetría en directo** se recuerda, está activa inicialmente y es independiente de la exportación. La velocidad horizontal GPS se muestra en ambos casos en m/s con un decimal unas cinco veces por segundo y de inmediato al pausar o buscar. El zoom 2D con botones o teclas fija también la exportación. Reactiva el ajuste automático o abre otra grabación para restablecerlo. El zoom 3D solo afecta a la cámara de reproducción.

![Velocidad y altitud junto al zoom 2D](../../images/app-map-strip.jpg)

## Actualizaciones

Windows instalado y AppImage descargan [actualizaciones](https://github.com/MrManny/drone-path/releases) en segundo plano. Pulsa el botón naranja junto a Ayuda para reiniciar ahora o posponer. Puedes reabrir el diálogo. También se instalan al salir normalmente, incluso tras un reinicio fallido. Descarga la versión portátil manualmente.

## Ayuda

Abre el manual sin conexión o consulta versión, licencia MIT y enlaces en **Acerca de**. Comunica errores y sugerencias en [GitHub](https://github.com/MrManny/drone-path/issues).

## Notas

Puedes sustituir `ffmpeg` y `ffprobe` incluidos mediante la configuración. Se busca también en `PATH`. Las [teselas](tiles-and-attribution.md) se guardan en caché. Para procesar varias grabaciones usa la CLI.
