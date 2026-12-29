# Uso de la CLI

Con la CLI `drone-path` puedes renderizar vídeos del mapa de vuelo, exportar rutas y fotogramas clave, indexar y consultar una biblioteca local de grabaciones, exportar marcadores para edición no lineal (NLE) o iniciar un servidor MCP para agentes de IA.

## Inicio rápido

### Renderizar mapas superpuestos y rutas

```sh
# Renderiza una grabación con los valores predeterminados en out/flight_map.mp4
drone-path "flight.mp4"

# Mapa topográfico con indicadores de rumbo, altitud y velocidad
drone-path "flight.mp4" --style topo --hud heading,alt,speed

# Color de ruta personalizado (RGB o RGBA hexadecimal, # inicial opcional)
drone-path "flight.mp4" --trail-color e63946
drone-path "flight.mp4" --style topo --trail-color "#e63946cc"

# Exporta también la ruta GPX
drone-path "flight.mp4" --track-out "flight.gpx"
```

### Extraer fotogramas clave concretos

```sh
# Extrae JPEG a los 2,5 s y en el fotograma 90, con ancho máximo de 640 px y salida JSON
drone-path extract-frame "flight.mp4" --at 2.5,f90 --max-width 640 --json
```

### Analizar y consultar el archivo espacial

```sh
# Indexa una carpeta y sus subcarpetas en el archivo local
drone-path archive scan /path/to/footage --recurse --json

# Enumera todos los clips indexados
drone-path archive list

# Enumera las fotos y exporta sus ubicaciones
drone-path archive list --media-type photo --json
drone-path archive export-tracks photos.gpx --media-type photo

# Busca tomas de desplazamiento suave ordenadas por suavidad
drone-path archive list --segment-type smooth-glide --min-smoothness 0.8 --json

# Agrupa las coincidencias en vuelos detectados
drone-path archive list --group-by flight

# Busca clips que pasaron a 250 m o menos de un punto o lo captaron con la cámara
drone-path archive near 46.62,14.31 --radius 250 --include-gaze

# Busca tomas continuas de un punto, primero las más cercanas al centro del fotograma
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# Activa el análisis de nitidez de todo el clip (una muestra por segundo de forma predeterminada)
drone-path archive analyze-sharpness "flight.mp4" --json

# Consulta la nitidez guardada sin conexión o exporta la serie completa como NDJSON
drone-path archive sharpness "flight.mp4" --start-sec 5 --end-sec 20 --json
drone-path archive sharpness "flight.mp4" --ndjson
```

### Exportar marcadores NLE, mapas y rutas combinadas

```sh
# Exporta segmentos de desplazamiento suave como marcadores CSV para DaVinci Resolve
drone-path archive export-markers shots.csv --segment-type smooth-glide

# Exporta un mapa HTML independiente con la cobertura de la cámara sobre el terreno
drone-path archive export-map flights.html --include-gaze

# Exporta rutas GeoJSON combinadas de clips disponibles
drone-path archive export-tracks flights.geojson --status online
```

### Iniciar el servidor MCP por stdio

```sh
# Ofrece herramientas de archivo, telemetría, fotogramas clave, marcadores y renderizado por stdio
drone-path mcp --allow-root /path/to/footage
```

## Ejemplos de salida

Todos los fotogramas proceden de una misma grabación.

![Grabación original de un bosque otoñal y una panorámica de montañas](../../images/example-source-frame.jpg)

*Grabación original utilizada para los siguientes ejemplos.*

![Mapa por satélite con trazo progresivo y flecha de rumbo](../../images/example-map-satellite.jpg)

*Ajustes predeterminados (`drone-path "flight.mp4"`) con mapa por satélite, trazo progresivo y flecha de rumbo.*

![Mapa topográfico con indicadores de rumbo, altitud y velocidad](../../images/example-map-topo-hud.jpg)

*`--style topo --hud heading,alt,speed` genera un mapa topográfico con indicadores de rumbo, altitud y velocidad.*

La flecha representa la guiñada del dron si la proporciona el flujo CAM meta (DVTM). En caso contrario se calcula a partir de la ruta.

## Renderizar vídeos de la ruta de vuelo

```sh
drone-path <inputs...> [options]
```

`<inputs...>` admite archivos `.mp4` y carpetas. Se buscan archivos `*.mp4` en cada carpeta y, con `--recurse`, también en las subcarpetas. Cada grabación se procesa por separado. De forma predeterminada se guarda en `out/` como `<basename>_map.mp4`.

| Opción | Descripción |
| --- | --- |
| `--out-dir <dir>`, `--out-suffix <suffix>` | Carpeta de salida (`out`) y sufijo del nombre (`_map`). |
| `--style <name>`, `--trail-color <hex>` | Estilo (`satellite` o `topo`) y color del trazo RGB/RGBA. |
| `--view <mode>`, `--zoom <n>`, `--zoom-out <n>` | Modo de cámara (`follow` u `overview`) y encuadre mediante zoom. |
| `--hud <list>`, `--heading-format <format>` | Indicadores separados por comas (`heading,alt,speed`) o `none` y formato de rumbo (`arrow` o `degrees`). |
| `--codec <name>`, `--quality <level>`, `--preset <name>` | Codificador (`h264`/`h265`), calidad y preajuste de velocidad. |
| `--track-out <file>` | Guarda un archivo `.gpx`, `.geojson`, `.kml`, `.kmz` o `.json` junto al vídeo. |
| `--recurse`, `--skip-existing`, `--json`, `-q, --quiet` | Búsqueda recursiva, omisión de resultados existentes, resúmenes NDJSON y reducción de mensajes en stderr. |
| `--config <path>` | Carga un archivo `.dronepath.json` concreto. |

El modo de cámara elegido se mantiene durante toda la grabación.

Ejecuta `npx drone-path --help` para ver la ayuda integrada. Consulta todas las opciones y claves en la [referencia de la CLI y la configuración](cli-reference.md) y los ajustes persistentes y su prioridad en [Archivo de configuración](config-file.md).

## Exportar rutas

`--track-out <file>` guarda la ruta decodificada junto al vídeo. La extensión determina el formato.

| Extensión | Formato | Aplicaciones |
| --- | --- | --- |
| `.gpx` | Ruta GPX 1.1 | Google Earth, QGIS y la mayoría de las herramientas cartográficas |
| `.geojson` | Entidad GeoJSON `MultiLineString` | QGIS y mapas web |
| `.kml` | KML 2.2 | Google Earth |
| `.kmz` | KML comprimido (el mismo documento en `doc.kml`) | Google Earth |
| `.json` | Documento de telemetría (véase más abajo) | Estas herramientas |

Cualquier otra extensión produce un error. Cada ejecución debe procesar una sola grabación. Si se omite con `--skip-existing`, no se escribe ningún archivo. La exportación abarca la grabación completa. Tanto la CLI como la aplicación de escritorio generan archivos idénticos byte a byte, incluso al repetir la operación y también para `.kmz`.

Los formatos de ruta incluyen los siguientes datos.

- **Vértices.** Se usa uno por posición GPS decodificada, sin interpolar ni unir puntos separados por lagunas de telemetría. Cada tramo genera un `<trkseg>` en GPX, una línea en `MultiLineString` de GeoJSON y una marca de posición en KML.
- **Altitud absoluta o GPS en metros sobre el nivel medio del mar.** Se usa `AbsoluteAltitude` de CAM meta o, si falta, la altitud GPS. Se excluye la altitud relativa al despegue. GPX escribe `<ele>`, GeoJSON añade una tercera coordenada y KML incluye la altitud en cada posición. Si falta, GPX omite `<ele>`, GeoJSON escribe dos coordenadas y KML usa `0` y ajusta la marca al suelo (`clampToGround`). Los tramos con altitud en todos los vértices conservan `absolute`.
- **Tiempo.** Solo se incluyen horas UTC fiables. Actualmente ninguna fuente DJI las ofrece. CAM meta cuenta milisegundos desde el encendido y las horas de `.SRT` carecen de zona horaria. Por eso se omiten. Con UTC fiable, GPX añade `<time>`, GeoJSON añade `coordinateProperties.times` (convención de QGIS) y KML sustituye `LineString` por un `gx:Track` con tiempos por tramo para recorrerlo en Google Earth.
- **Velocidad y rumbo por vértice.** Se excluyen de estos formatos. Usa `.json` para obtener los datos detallados.

## Exportar telemetría JSON

`--track-out <file>.json` guarda junto al vídeo un documento JSON con la telemetría sin procesar de cada fotograma. Incluye los siguientes elementos.

- Una cabecera con el esquema proto declarado, la fuente, el modo de rumbo, el número de fotogramas y las constantes del estabilizador.
- Un registro por fotograma original con tiempo, posición, altitud, orientación del dron y del estabilizador, rumbo y exposición decodificados.

Cuando falta un valor en la fuente se omite la clave en lugar de escribir `null`. Las orientaciones de valor cero omitidas por proto3 se exportan como `0.0`. La excepción es `headingDeg`, que conserva el rumbo completado que usa la flecha del mapa. `headingSource` indica si procede de la guiñada del dron o de la ruta.

El documento sigue el esquema `docs/telemetry-json.schema.json` del repositorio. Se excluyen `SensorTemperature` y los campos DVTM cuyo significado no se ha descifrado. Cada ejecución admite una sola grabación y la incluye completa. Si se omite con `--skip-existing` no se genera documento.

`--telemetry-json <file>` es un alias obsoleto de `--track-out <file>.json`. Genera un documento idéntico byte a byte y avisa de su futura eliminación. Ambas formas representan la misma opción. Usarlas juntas produce un error, tanto en la línea de comandos como en la configuración o repartidas entre ambas.

**Puedes combinar `--json` y `--track-out data.json`.** La primera opción imprime en stdout una línea de resumen NDJSON por grabación para scripts. La segunda guarda la telemetría en un archivo.

## extract-frame

```sh
drone-path extract-frame <video> (--at <specs> | --range <start-end@step>) [options]
```

Extrae fotogramas clave JPEG concretos y las muestras de telemetría más cercanas de una grabación sin renderizar el mapa.

| Opción | Descripción |
| --- | --- |
| `--at <specs>` | Lista de selectores separados por comas: segundos (`2.5`, `2.5s`) o fotogramas desde cero (`f90`, `frame:90`). Obligatoria salvo si se usa `--range`. |
| `--range <start-end@step>` | Intervalo uniforme en segundos (`10-20@0.5` o `10s-20s@0.5s`). Incompatible con `--at`. |
| `--max-width <px>` | Ancho máximo en píxeles. Conserva la proporción con altura JPEG par. |
| `--out-dir <dir>` | Directorio de salida (por defecto, el del vídeo original). |
| `--sharpness` | Analiza la nitidez de la luminancia decodificada de cada fotograma (desactivado por defecto). |
| `--ffmpeg <path>` | Ruta del ejecutable `ffmpeg`. |
| `--ffprobe <path>` | Ruta del ejecutable `ffprobe`. |
| `--json` | Escribe en stdout la matriz JSON de fotogramas extraídos. |

- **Selección y búsqueda.** El tiempo debe estar en `[0, duration]` y el fotograma en `[0, frames - 1]`. `--range` expande `[start, end]` a intervalos `step` (hasta 1000 fotogramas) y valida `end` frente a la duración del clip. La búsqueda rápida de entrada (`-ss` antes de `-i`) evita decodificar los GOP anteriores. Los archivos se llaman `<stem>_f<frame>_<ms>ms.jpg`.
- **Salida y telemetría.** Sin `--json` se imprime `<path> (frame <n>, <t>s, <w>x<h>)` por fotograma en stdout y un recuento en stderr. Con `--sharpness` se añade `, sharpness <score> (edge coverage <pct>%)`. Cada entrada JSON contiene `path`, `tSec`, `frame`, `width`, `height` y una muestra `telemetry` (`lat`, `lon`, `altRelM`, `altAbsM`, `speedMps`, `headingDeg`, `gimbalPitchDeg`, `gimbalYawDeg`, `iso`, `shutterTime` o `null` si no hay telemetría).
- **Nitidez (`--sharpness` o `sharpness` en MCP).** Desactivada por defecto. Tanto `extract-frame --sharpness` como `clip_extract_keyframes` de MCP (`sharpness: true`) aplican `ffmpeg-blurdetect` (`version: "1"`) a la luminancia decodificada en escala de grises con ancho de 640 px antes de codificar el JPEG. Así, la compresión JPEG no afecta a la puntuación y se pueden comparar resoluciones. Se añade `sharpness: { sharpnessScore, edgeCoverage, analyzer }` a cada entrada.
  - `sharpnessScore` (`number | null` en `(0, 100]`) aumenta con la nitidez (`100 / (1 + blurWidth / 4)`). Úsalo para ordenar fotogramas de una toma o escenas similares.
  - `edgeCoverage` (`number` en `[0, 1]`) indica la fracción del fotograma de 640 px con bordes útiles. Los valores bajos son habituales en cielo despejado, agua tranquila o imágenes muy oscuras.
  - `sharpnessScore` vale `null` si `edgeCoverage < 0.002` (bordes insuficientes para medir el desenfoque con fiabilidad) o si `blurdetect` de FFmpeg no devuelve un ancho de desenfoque válido.

## contact-sheet

```sh
drone-path contact-sheet <video> [options]
```

Genera una hoja de contactos JPEG en cuadrícula de una grabación o un intervalo de tiempo mediante búsqueda rápida de entrada (`-ss` antes de `-i` por miniatura), sin decodificar todo el vídeo.

| Opción | Descripción |
| --- | --- |
| `--from <sec>` | Inicio opcional del intervalo en segundos (`2.5` o `2.5s`, por defecto `0`). |
| `--to <sec>` | Fin opcional del intervalo en segundos (`15` o `15s`, por defecto la duración del clip). |
| `--cols <n>` | Número de columnas de la cuadrícula (`1`–`20`, por defecto `4`). |
| `--rows <n>` | Número de filas de la cuadrícula (`1`–`20`, por defecto `3`). |
| `--tile-width <px>` | Ancho de cada miniatura en píxeles, conservando la proporción con altura par (por defecto `480`). |
| `--no-timestamps` | Omite las etiquetas de tiempo (`MM:SS.d`) sobre las miniaturas. |
| `--telemetry` | Incluye la muestra de telemetría más cercana de cada miniatura en la salida JSON (requiere `--json`). |
| `--out <path>` | Ruta explícita del JPEG de salida (por defecto `<stem>_sheet.jpg` o `<stem>_sheet_<from>-<to>.jpg` para un intervalo). |
| `--ffmpeg <path>` | Ruta del ejecutable `ffmpeg`. |
| `--ffprobe <path>` | Ruta del ejecutable `ffprobe`. |
| `--json` | Escribe en stdout el objeto JSON con los metadatos de la hoja de contactos. |

- **Muestreo y salida.** Toma `cols * rows` instantes espaciados uniformemente en todo el clip o en `[fromSec, toSec]` de izquierda a derecha y de arriba abajo. Sin `--json`, stdout imprime `<path> (<w>x<h>, <cols>x<rows>, <from>s-<to>s)` y stderr un resumen. Con `--json`, stdout imprime `{ videoPath, path, width, height, cols, rows, fromSec, toSec, tiles: [{ index, row, col, tSec, frame }] }`. Al combinar `--telemetry` con `--json`, cada miniatura incluye `telemetry` (`TelemetrySnapshot | null`, con los mismos campos que `extract-frame`).

## Archivo espacial

### Analizar una biblioteca de grabaciones

```sh
drone-path archive scan <dirs...> [options]
```

| Opción | Descripción |
| --- | --- |
| `--recurse` | Incluye las subcarpetas de `<dirs...>`. |
| `--prune` | Elimina del índice las grabaciones ausentes en las carpetas analizadas. |
| `--archive-db <path>` | Usa otra ruta para la base de datos SQLite del usuario. |
| `--json` | Escribe un registro JSON ligero por clip en stdout, ordenado por ruta (NDJSON). |
| `--fields <list>` | Requiere `--json`. Campos separados por comas (`path`, `mediaType`, `size`, `mtimeMs`, `status`, `video`, `video.*`, `photo`, `cameraCreationTime`, `telemetry`, `bbox`, `track`, `error`) o `all` para registros completos. |

Drone Path indexa vídeos `.mp4` y fotos DJI (`.jpg`, `.jpeg`, `.dng`). Omite los vídeos de mapa generados (`*_map.mp4`) y muestra el progreso en stderr.

- **Base de datos.** Cada usuario tiene una base SQLite en `%LOCALAPPDATA%/drone-path/archive.sqlite` en Windows, `~/Library/Application Support/drone-path/archive.sqlite` en macOS y `$XDG_DATA_HOME/drone-path/archive.sqlite` en Linux (`~/.local/share/drone-path/archive.sqlite` por defecto).
- **Actualización y disponibilidad.** Si la grabación y su archivo adjunto `.SRT` no han cambiado, se reutiliza el registro. Se reintentan los clips con errores previos. Los clips ausentes se conservan como `offline`. Al conectar la unidad y analizar la misma carpeta vuelven a figurar como `online`. Con `--prune` se eliminan del índice los clips ausentes de las carpetas analizadas.
- **Datos indexados y JSON ligero.** Por defecto, `archive scan --json` devuelve registros ligeros con `path`, `mediaType`, `status` y `cameraCreationTime`, más `video: { durationSec }` cuando hay vídeo y `error` cuando no es `null` (omitiendo `video` si es `null`, `error` si es `null` y las rutas). Usa `--fields <list>` para incluir `size`, `mtimeMs`, `telemetry`, `bbox`, `track`, `photo`, `video` completo o subcampos `video.*` (`fps`, `frames`, `durationSec`, `width`, `height`), o `--fields all` para registros completos. Para vídeos con GPS se guardan rectángulos delimitadores, rutas resumidas (hasta 60 vértices) y detalladas (hasta 500), muestras GPS aproximadamente cada segundo (con `tSec` relativo al clip), cobertura estimada de la cámara (DVTM) y segmentos de toma según el movimiento.
- **Fotos.** El análisis usa los datos XMP de DJI y, si faltan las coordenadas, el GPS de EXIF. Una foto geolocalizada tiene una sola posición en `tSec: 0`. Para analizar fotos no se necesita FFmpeg ni un archivo SRT.

### Consultar la biblioteca

```sh
drone-path archive list [options]
drone-path archive near <lat,lon> [options]
drone-path archive shots-at <lat,lon> [options]
```

Opciones de `drone-path archive list`

| Opción | Descripción |
| --- | --- |
| `--in-bbox <s,w,n,e>` | Selecciona clips cuyo rectángulo toca el área visible, incluidos los límites (oeste > este cruza el antimeridiano). |
| `--after <date>` | Fecha de cámara igual o posterior a `<date>`. |
| `--before <date>` | Fecha de cámara anterior a `<date>`, sin incluirla. |
| `--min-dist <m>` | Distancia GPS mínima en metros. |
| `--status <state>` | Filtra por disponibilidad (`online` u `offline`). |
| `--media-type <type>` | Tipo de medio: `video`, `photo` o `all` (por defecto). |
| `--segment-type <type>` | Filtra por movimiento (`takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`, `gimbal-reveal` o `reposition`). |
| `--min-smoothness <score>` | Exige suavidad igual o superior a `<score>` (de `0` a `1`). |
| `--tag <tag>` | Exige una etiqueta exacta sin distinguir mayúsculas. Repite la opción para exigir todas. |
| `--group-by flight` | Agrupa las coincidencias en vuelos por orden de grabación. |
| `--archive-db <path>` | Usa otra ruta para la base de datos SQLite del usuario. |
| `--json` | Escribe una matriz JSON en stdout (`[]` si no hay coincidencias). |
| `--fields <list>` | Requiere `--json`. Campos de clip separados por comas (o subcampos `video.*`), o `all` para registros completos. |

Opciones de `drone-path archive near <lat,lon>`

| Opción | Descripción |
| --- | --- |
| `--radius <m>` | Radio en metros (`100` por defecto). |
| `--include-gaze` | Incluye clips cuya cobertura estimada de cámara sobre el suelo abarca el punto. |
| `--media-type <type>` | Tipo de medio: `video`, `photo` o `all` (por defecto). |
| `--tag <tag>` | Exige una etiqueta exacta sin distinguir mayúsculas. Repite la opción para exigir todas. |
| `--archive-db <path>` | Usa otra ruta para la base de datos SQLite del usuario. |
| `--json` | Escribe una matriz JSON en stdout (`[]` si no hay coincidencias). |
| `--fields <list>` | Requiere `--json`. Campos de `clip` separados por comas (o subcampos `video.*`), o `all` para registros completos. |

Opciones de `drone-path archive shots-at <lat,lon>`

| Opción | Descripción |
| --- | --- |
| `--min-duration <sec>` | Duración continua mínima en segundos. |
| `--status <state>` | Filtra por disponibilidad (`online` u `offline`). |
| `--media-type <type>` | Tipo de medio: `video`, `photo` o `all` (por defecto). |
| `--segment-type <type>` | Filtra por movimiento (`takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`, `gimbal-reveal` o `reposition`). |
| `--min-smoothness <score>` | Exige suavidad igual o superior a `<score>` (de `0` a `1`). |
| `--sort <order>` | Ordena por `duration` (predeterminado, mayor primero), `smoothness` (mayor primero) o `closest-to-center` (menor `meanCenterDistancePct` primero). |
| `--tag <tag>` | Exige una etiqueta exacta sin distinguir mayúsculas. Repite la opción para exigir todas. |
| `--archive-db <path>` | Usa otra ruta para la base de datos SQLite del usuario. |
| `--json` | Escribe una matriz JSON en stdout (`[]` si no hay coincidencias). |
| `--fields <list>` | Requiere `--json`. Campos de `clip` separados por comas (o subcampos `video.*`), o `all` para registros completos. |

- **JSON ligero y `--fields`.** Por defecto, `archive list --json` (incluso con `--group-by flight`) proyecta cada clip a `path`, `mediaType` y `cameraCreationTime`, añadiendo `availability: "offline"` cuando está sin conexión, `tags` cuando no está vacío, `video: { durationSec }` cuando hay vídeo y `splitFromKey` cuando no es `null` con `--group-by flight` (conservando `flightId` y `name` en el vuelo). En los modos de coincidencia (`archive near --json`, `archive shots-at --json` y `archive list` con `--segment-type`/`--min-smoothness`), se conservan todos los campos de nivel superior y el `clip` incrustado por defecto es `{ path }`. Pasa `--fields <list>` para incluir campos concretos incondicionalmente (`availability`, `tags`, `telemetry`, `bbox`, `track`, `size`, `mtimeMs`, `status`, `photo`, `error`, `splitFromKey` al agrupar, `video` completo o `video.durationSec`, `video.width`, `video.height`, `video.fps`, `video.frames`), o `--fields all` para obtener los registros completos incluyendo `track`. `--fields` requiere `--json`.

- **Fechas.** `--after` y `--before` aceptan `YYYY-MM-DD` a medianoche UTC o una marca ISO con zona horaria explícita. Solo se compara `cameraCreationTime` si incluye zona horaria. Se excluyen fechas de modificación y horas locales sin zona.
- **Vuelos.** `--group-by flight` detecta vuelos a partir de números de clip DJI consecutivos en la misma carpeta, fechas de cámara con zona horaria y extremos GPS cercanos. Una pausa de más de 45 segundos inicia otro vuelo. Los clips cercanos al límite de división de 4 GB se enlazan si hay continuidad temporal y espacial. El JSON agrupado devuelve entradas `{ flightId, clips }`, donde `splitFromKey` (la clave de ruta canónica del anterior en el archivo, en minúsculas en Windows) se incluye por defecto solo en continuaciones divididas y siempre al pedir `--fields splitFromKey` o `--fields all` (o `null`).
- **Segmentos por movimiento.** Sin `--group-by flight`, si usas `--segment-type` o `--min-smoothness`, `archive list` devuelve segmentos ordenados por suavidad (de `0` a `1`) en vez de clips completos. Incluye tipo, intervalo `startSec`–`endSec`, suavidad y estabilidad de la exposición.
- **Buscar fotos.** `archive near <lat,lon> --media-type photo` busca por posición de la cámara. Añade `--include-gaze` o usa `archive shots-at` para buscar por campo de visión estimado si hay datos de altitud relativa y orientación del estabilizador. Una foto dura cero segundos, así que omite los valores positivos de `--min-duration`.
- **Solo vídeos.** La generación de vídeos de mapa, la extracción de fotogramas, las hojas de contacto y la exportación de marcadores requieren vídeo. En `archive list`, no combines `--media-type photo` con `--segment-type` ni `--min-smoothness`, ni siquiera con `--group-by flight`.
- **Proximidad y cobertura.** `archive near` acepta coordenadas negativas como `-33.86,151.21`, incluye clips sin conexión y ordena por distancia mínima. Las coincidencias de ruta indican `matchType: "track"` y un `tSec` interpolado dentro del mismo tramo GPS continuo. Con `--include-gaze`, si la cobertura DVTM estimada incluye el punto, se devuelve `matchType: "gaze"`, `distanceM: 0` y el `tSec` de la primera muestra coincidente. Se estima una cobertura por segundo con campo visual de 75° horizontales × 50° verticales sobre suelo plano y guiñada del estabilizador en coordenadas NED. Se excluyen relieve, zoom y recorte óptico. Los clips con solo SRT únicamente coinciden por ruta. Vuelve a analizar los clips DVTM ya indexados con los originales disponibles para guardar coberturas y segmentos.
- **Tomas continuas de un lugar (`archive shots-at`).** Busca todos los pasos en que la cámara abarca `<lat,lon>`. Separa las tomas cuando el punto sale del cuadro, faltan muestras durante más de `1.5 s`, se interrumpe la telemetría o cambia el segmento de movimiento. Admite coordenadas negativas como `-33.86,151.21`. Cada resultado incluye estos campos.
  - `startSec`, `endSec`, `durationSec` indican inicio y fin relativos al clip y duración en segundos (`s`).
  - `motionType` y `smoothness` indican la clase de movimiento y la suavidad del segmento (de `0` a `1`).
  - `meanCenterDistancePct` (`number | null`) es la distancia porcentual media al centro (`0` en el centro y `100` en el borde) o `null` sin parámetros de cámara.
  - `framingStability` (`number | null`) mide la estabilidad en `(0, 1]` según la varianza de la posición 2D normalizada (`1` indica encuadre estable). Vale `null` sin parámetros de cámara.
  - `closestSampleTimeSec` (`number | null`) indica el instante relativo al clip (`s`) de la muestra en cuadro más cercana al centro. Si el clip está disponible, úsalo en `drone-path extract-frame <video> --at <closestSampleTimeSec>`.
  - `clip`, `clipKey` y `availability` contienen los metadatos indexados y el estado `online` / `offline`.
- **Límites y consultas sin conexión.** El encuadre se estima con un modelo de cámara estenopeica DVTM a aproximadamente 1 Hz (campo de `75° × 50°`, suelo plano, altitud relativa al despegue `altRel` y orientación NED del estabilizador). Se ignoran ocultaciones por relieve u obstáculos, zoom óptico o digital, recorte del objetivo y movimientos entre muestras. Los clips con solo `.SRT` no producen resultados. Los registros DVTM antiguos sin parámetros de cámara guardados pueden coincidir por cobertura, con `null` en `meanCenterDistancePct`, `framingStability` y `closestSampleTimeSec`. Al ordenar por `closest-to-center` aparecen al final. Las consultas usan SQLite sin conexión e incluyen clips con `availability: "offline"`.

```sh
# Compara pasos suaves de al menos 4 segundos, primero los más cercanos al centro
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# Extrae el fotograma de closestSampleTimeSec (el clip debe estar disponible)
drone-path extract-frame "/footage/pier.mp4" --at 30 --json
```

### Etiquetar grabaciones

```sh
drone-path archive tag add "/footage/DJI_0001.MP4" Castle "Golden hour"
drone-path archive list --tag castle --tag "golden hour" --json
drone-path archive near 46.62,14.31 --tag castle --json
drone-path archive tag remove "/footage/DJI_0001.MP4" CASTLE
```

Indica la ruta de un clip indexado aunque la unidad esté desconectada. Ambos comandos admiten `--archive-db <path>` para usar otra base. La CLI y MCP comparten las [reglas de etiquetado](archive.md#etiquetas-de-grabaciones). Cada argumento de la CLI, valor de `--tag` o elemento de `tags` en MCP admite una lista separada por comas. Entrecomilla los valores con espacios en la CLI. En `archive list --json`, `tags` se incluye cuando el clip tiene etiquetas (o siempre con `--fields tags` o `--fields all`; `archive near --json` incluye `clip.tags` con `--fields tags` o `--fields all`).

### Exportar la biblioteca

```sh
drone-path archive export-markers <out> [options]
drone-path archive export-map <out.html> [options]
drone-path archive export-tracks <out> [options]
```

| Opción | Comandos | Descripción |
| --- | --- | --- |
| `--in-bbox`, `--after`, `--before`, `--min-dist`, `--status`, `--media-type`, `--segment-type`, `--min-smoothness` | Los tres | Mismos filtros de clips y tomas que en `archive list`. `export-markers` no admite `--media-type photo`. |
| `--archive-db <path>` | Los tres | Usa otra ruta para la base de datos SQLite del usuario. |
| `--redact-launch <m>` | `export-map`, `export-tracks` | Elimina la geometría en un radio de `<m>` metros alrededor de la primera y última posición GPS indexadas de cada vuelo exportado. |
| `--include-gaze` | `export-map` | Incluye la cobertura estimada de la cámara sobre el suelo en el mapa HTML. |
| `--offline` | `export-map` | Omite mapas base en línea y bloquea solicitudes de teselas. |

- **Marcadores NLE (`export-markers`).** Genera marcadores CSV de DaVinci Resolve (`.csv`) o XML 1.10 de Final Cut Pro (`.fcpxml`) para los segmentos indexados coincidentes. El CSV usa códigos de tiempo SMPTE (`#,Clip Name,In,Out,Duration,Marker Color,Marker Name,Notes`) y caracteres de escape contra la inyección de fórmulas. FCPXML 1.10 escribe entradas `<asset-clip>` con etiquetas `<marker>`, URL `file://` de los recursos y duraciones de fotograma expresadas como fracciones.
- **Mapas HTML (`export-map`).** Crea un archivo `.html` independiente con la geometría seleccionada coloreada por vuelo detectado. Se abre con OpenTopoMap. El selector de capas ofrece **Esri imagery** y **No basemap**. Las imágenes de Esri requieren una [clave de API de ArcGIS](https://developers.arcgis.com/maplibre-gl-js/maps/raster-tile-basemaps/display-multiple-basemap-layers/) con el permiso **Location services > Basemaps > Static basemap tiles**. Si la clave restringe los referentes, sirve el HTML desde un origen HTTP(S) permitido. Un archivo local no envía referente HTTP. Introduce la clave en el visor. Se envía a Esri al solicitar teselas y debes volver a introducirla al recargar. Con mapas en línea el proveedor recibe solicitudes del área visible. Usa `--offline` para evitar toda solicitud, incluso al cargar. Las rutas y coberturas exportadas siguen visibles sin conexión.
- **Rutas combinadas (`export-tracks`).** Genera `.gpx`, `.geojson`, `.kml` o `.kmz` conservando grupos de vuelo y límites de tramo y dividiendo las rutas en el antimeridiano. Como el índice guarda rutas simplificadas y tiempos relativos al clip, las rutas de vídeo omiten altitudes absolutas y marcas UTC.
- **Ubicación de las fotos.** `export-tracks` genera puntos de ruta GPX o puntos GeoJSON/KML que pueden incluir hora, altitud y ángulos del estabilizador. `export-map` muestra detalles al seleccionar un marcador. Un vuelo con una sola foto tiene una única posición GPS. Cualquier radio de ocultación del despegue mayor que cero elimina ese punto de la exportación.
- **Ocultar el despegue (`--redact-launch <m>`).** Usa los extremos indexados del vuelo completo aunque los filtros excluyan el primer o último clip. Un radio positivo también omite las coberturas de cámara y los nombres de clips en HTML. El índice permanece intacto. Si se empezó a grabar después del despegue o se terminó antes del aterrizaje, la ruta restante podría revelar la zona del vuelo.

### Nitidez

`archive scan` no analiza la nitidez. Activa el análisis por grabación con `archive analyze-sharpness` y consulta la serie guardada con `archive sharpness` incluso si el clip está sin conexión.

```sh
drone-path archive analyze-sharpness <video> [options]
drone-path archive sharpness <video> [options]
```

Opciones de `drone-path archive analyze-sharpness <video>`

| Opción | Descripción |
| --- | --- |
| `--mode <mode>` | Muestreo `sampled` (por defecto, una muestra por segundo con `stride = Math.max(1, Math.round(fps))`) o `every-frame` (`stride = 1`). |
| `--analysis-width <px>` | Ancho en píxeles para analizar la luminancia (`640` por defecto). |
| `--min-edge-coverage <ratio>` | Cobertura mínima de bordes útiles en `[0, 1]` (`0.002` por defecto). Por debajo, `sharpnessScore` vale `null`. |
| `--force` | Repite el análisis aunque haya una ejecución equivalente en caché. |
| `--ffmpeg <path>` | Ruta del ejecutable `ffmpeg`. |
| `--ffprobe <path>` | Ruta del ejecutable `ffprobe`. |
| `--archive-db <path>` | Usa otra ruta para la base de datos SQLite del usuario. |
| `--json` | Escribe en stdout el objeto JSON de resumen. |

Opciones de `drone-path archive sharpness <video>`

| Opción | Descripción |
| --- | --- |
| `--mode <mode>` | Selecciona el último análisis de `sampled` o `every-frame`. |
| `--start-sec <sec>` | Primer instante relativo al clip en segundos, incluido. |
| `--end-sec <sec>` | Último instante relativo al clip en segundos, incluido. |
| `--limit <n>` | Máximo de muestras (`1`–`2000`, por defecto `200`). |
| `--offset <n>` | Desplazamiento en muestras para paginar (`0` por defecto). |
| `--ndjson` | Escribe en stdout la serie coincidente completa como NDJSON sin límite. |
| `--out <file>` | Guarda la serie completa como NDJSON. Por defecto protege los archivos existentes y la base de datos del archivo. |
| `--overwrite` | Permite sobrescribir un archivo `--out` existente. |
| `--archive-db <path>` | Usa otra ruta para la base de datos SQLite del usuario. |
| `--json` | Escribe en stdout el objeto JSON con la serie limitada. |

- **Caché y publicación atómica.** SQLite identifica los análisis terminados por ruta canónica del clip, huella del vídeo (`size`, `mtimeMs`), método y versión (`ffmpeg-blurdetect` v1) y ajustes (`mode`, `stride`, `analysisWidth`, `minEdgeCoverage`). Si coinciden, reutiliza la caché (`cached: true`) sin iniciar FFmpeg. Los resultados se publican en una única transacción SQLite cuando termina FFmpeg. Una interrupción o cancelación no deja muestras parciales.
- **Consultas sin conexión y exportación NDJSON.** Cada muestra guarda `frameIndex` (fotograma original desde cero), `tSec` relativo al clip, `sharpnessScore` (`number | null`) y `edgeCoverage`. Los valores coinciden con `extract-frame --sharpness` para los mismos fotogramas y ajustes. Puedes consultar los datos tras desconectar la unidad (`availability: "offline"`). Usa `--limit` y `--offset` para páginas JSON limitadas o `--ndjson` / `--out <file>` para series completas.

## Servidor MCP

```sh
drone-path mcp --allow-root <dir...> [--archive-db <path>]
```

Inicia un servidor Model Context Protocol (MCP) con JSON-RPC 2.0 por `stdin` y `stdout`. Todos los diagnósticos se envían a `stderr`.

| Opción o variable de entorno | Requisito | Descripción |
| --- | --- | --- |
| `--allow-root <dir...>` | Obligatoria | Uno o más directorios existentes que delimitan las entradas y salidas de archivos y carpetas de todas las herramientas. |
| `--archive-db <path>` | Opcional | Sustituye la ruta predeterminada de la base SQLite del usuario. |
| `DRONE_PATH_MCP_ALLOW_OVERWRITE` | Variable de entorno (`1` o `true`) | Permite que `export_markers`, `render_map_video`, `clip_extract_keyframes` y `clip_extract_contact_sheet` sobrescriban archivos existentes (prohibido por defecto). |

- **Rutas y seguridad.** Cada raíz permitida se resuelve con realpath. Todas las rutas de entrada y salida, incluidos los clips descubiertos y los destinos previstos, se comprueban frente a esas raíces tras resolver enlaces simbólicos y segmentos `..`. Las consultas solo devuelven clips dentro de las raíces permitidas. Las herramientas protegen la base de datos SQLite y sus archivos `-wal`, `-shm` y `-journal`. Para sobrescribir resultados existentes con `export_markers`, `render_map_video`, `clip_extract_keyframes` y `clip_extract_contact_sheet` se requiere `DRONE_PATH_MCP_ALLOW_OVERWRITE=1` (o `true`). `archive_get_sharpness` (`outPath`) nunca sobrescribe archivos. `render_map_video` admite hasta 10 grabaciones por llamada. Los registros MCP ocultan las rutas absolutas.

| Herramienta | Función | Argumentos principales |
| --- | --- | --- |
| `archive_scan` | Indexa carpetas con vídeos MP4 y fotos DJI (JPEG/DNG) y devuelve recuentos por estado y una página de registros | `dirs`, `recurse?`, `prune?`, `limit?` (1–1000, por defecto 100), `offset?` |
| `archive_list_clips` | Enumera una página de vídeos y fotos que coinciden | `bbox?`, `after?`/`afterMs?`, `before?`/`beforeMs?`, `minDistanceM?`, `availability?`, `mediaType?` (`video` \| `photo` \| `all`), `segmentType?`, `minSmoothness?`, `tags?`, `limit?` (1–1000, por defecto 100), `offset?` |
| `archive_list_flights` | Agrupa una página de coincidencias por vuelo detectado | Mismos filtros que `archive_list_clips`, `limit?` (vuelos, 1–1000, por defecto 100), `offset?` |
| `archive_find_at_point` | Busca vídeos o fotos cerca de un punto o que lo muestran | `lat`, `lon`, `radiusM?`, `includeGaze?`, `mediaType?` (`video` \| `photo` \| `all`) |
| `archive_find_shots_at_point` | Busca tomas continuas o fotos de unas coordenadas | `lat`, `lon`, `minDurationSec?`, `segmentType?`, `minSmoothness?`, `sortBy?` (`duration` \| `smoothness` \| `closest-to-center`), `availability?`, `mediaType?` (`video` \| `photo` \| `all`), `tags?`, `limit?` (1–1000, por defecto 100), `offset?` |
| `archive_list_segments` | Enumera una página de segmentos por movimiento ordenados por suavidad (solo vídeos) | Mismos filtros que `archive_list_clips`, `limit?` (segmentos, 1–1000, por defecto 100), `offset?` |
| `archive_tag_clip` | Añade etiquetas a una grabación indexada | `clipPath`, `tags` (matriz no vacía de cadenas) |
| `archive_untag_clip` | Quita etiquetas de una grabación indexada | `clipPath`, `tags` (matriz no vacía de cadenas) |
| `archive_analyze_sharpness` | Analiza la nitidez del clip completo y guarda la serie en SQLite | `videoPath`, `mode?` (`sampled` \| `every-frame`), `analysisWidth?`, `minEdgeCoverage?`, `force?` |
| `archive_get_sharpness` | Consulta la nitidez guardada sin conexión con límites o exporta todo en NDJSON | `videoPath`, `mode?`, `startSec?`, `endSec?`, `limit?` (1–2000, por defecto 200), `offset?`, `outPath?` |
| `clip_get_telemetry` | Devuelve la telemetría y muestras de ruta de un vídeo o foto DJI, y segmentos solo para vídeos | `videoPath`, `includeSamples?`, `maxSamples?` (1–2000, por defecto 100) |
| `clip_extract_keyframes` | Extrae JPEG, muestras de telemetría y, opcionalmente, puntuaciones de nitidez | `videoPath`, `at?` (cadena o matriz) o `range?` (`"start-end@step"` o `{ startSec, endSec, stepSec }`), `maxWidth?`, `outDir?`, `sharpness?` |
| `clip_extract_contact_sheet` | Genera una hoja de contactos JPEG con marcas de tiempo opcionales, metadatos por miniatura y telemetría opcional | `videoPath`, `fromSec?`, `toSec?`, `cols?`, `rows?`, `tileWidth?`, `timestamps?`, `includeTelemetry?`, `outPath?` |
| `export_markers` | Genera marcadores CSV de DaVinci Resolve o FCPXML a partir de intervalos explícitos o filtros del archivo | `outputPath`, `ranges?` o `filters?` |
| `render_map_video` | Renderiza vídeos del mapa de vuelo y opcionalmente exporta la ruta | `inputs`, `outDir?`, `outSuffix?`, `width?`, `height?`, `style?`, `view?`/`camera?`, `zoom?`, `zoomOut?`, `introSec?` (obsoleto), `outroSec?` (obsoleto), `trailColor?`, `hud?`, `codec?`, `quality?`, `preset?`, `trackOut?`, `skipExisting?`, `recurse?` |

- **Fotos por MCP.** Pasa la ruta de la foto en `videoPath` a `clip_get_telemetry`. Busca con `mediaType: "photo"` y omite `segmentType` y `minSmoothness` en `archive_list_clips` y `archive_list_flights`. `archive_list_segments` requiere vídeo.
- **Resultados.** Cada llamada correcta devuelve el resultado completo en `structuredContent`. El texto es un resumen de una línea con campos escalares y longitudes de matrices, sin duplicar el JSON. `archive_scan`, `archive_list_clips`, `archive_list_flights`, `archive_find_at_point`, `archive_find_shots_at_point` y `archive_list_segments` omiten la geometría `track` del clip (usa `clip_get_telemetry` para obtener muestras). Salvo `archive_find_at_point`, todas ellas devuelven `total` (todas las coincidencias), `count` (elementos de la página), `limit`, `offset` y `truncated` (quedan más elementos). `archive_scan` también devuelve `statuses` con recuentos por estado (`ok`, `no-telemetry`, `no-gps`, `error`).
- **Etiquetas.** Las herramientas de listas del archivo y `archive_find_shots_at_point` exigen coincidencia exacta con todas las cadenas de `tags` sin distinguir mayúsculas. Cada clip indexado incluye su matriz `tags`. Las herramientas de etiquetado devuelven `{ clipPath, tags }` tras la edición.
- **Tomas de un punto (`archive_find_shots_at_point`).** Las comprobaciones de `--allow-root` se aplican antes del recuento y la paginación con `limit`/`offset`, incluso a clips sin conexión dentro de una raíz permitida. Los clips externos quedan excluidos de `total`, `count` y `truncated`. Cada elemento de `shots` usa los campos y unidades de [`drone-path archive shots-at`](#consultar-la-biblioteca) (`startSec`, `endSec`, `durationSec`, `motionType`, `smoothness`, `meanCenterDistancePct`, `framingStability`, `closestSampleTimeSec`, `availability`, `clipKey` y `clip` sin `track`). Se aplican las mismas limitaciones del modelo estenopeico a 1 Hz y el mismo comportamiento sin conexión. Por ejemplo, llama a `archive_find_shots_at_point` con `{ "lat": 46.7554, "lon": 14.4532, "minDurationSec": 4, "minSmoothness": 0.8, "sortBy": "closest-to-center", "limit": 10, "offset": 0 }`. Pasa `clip.path` y `closestSampleTimeSec` de una coincidencia disponible a `clip_extract_keyframes` (`at: [30]`) para inspeccionar ese fotograma.

Por ahora `render_map_video` acepta e ignora `introSec` y `outroSec`. Si los incluyes, el resultado correcto contiene una matriz `warnings` que identifica cada argumento ignorado. Omite ambos para evitar avisos de obsolescencia. Se eliminarán en una versión futura y usarlos producirá un error.
