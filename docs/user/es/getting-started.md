# Primeros pasos

## Qué hace Drone Path

Drone Path genera vídeos de mapas para superponerlos a grabaciones de drones DJI como el Neo 2. Conserva exactamente la frecuencia y el número de fotogramas. Lee la telemetría del flujo CAM meta (DVTM) integrado o, si no existe, del archivo `.SRT` adjunto. Si el flujo existe pero no contiene posiciones GPS, muestra un error y se detiene sin consultar el archivo adjunto.

Para las fotos DJI no hace falta generar un vídeo. [Añade la carpeta a Atlas](archive.md) para buscar por ubicación y exportar las posiciones GPS como puntos de ruta.

![Grabación junto al mapa sincronizado, con la ruta, la posición y los indicadores en la misma línea de tiempo](../../images/app-main-window.jpg)

## Instalación

Ejecuta `npx drone-path` desde npm. Para usar el código fuente, clona el repositorio de GitHub y ejecuta estos comandos desde su raíz.

```sh
npm ci
npm run build:cli
node packages/cli/bin/drone-path.mjs "my-flight.mp4"
```

## Requisitos

- **Node.js 24 o 26**
- **Los vídeos de mapa** se generan con Canvas nativo. Ya no hace falta un navegador. Quita las opciones obsoletas `--browser` y `--capture` de los comandos antiguos.
- **ffmpeg y ffprobe** para extraer la telemetría de los vídeos y codificarlos. Se incluyen en la aplicación y en npm. Puedes indicar `--ffmpeg <path>` y `--ffprobe <path>`. Como último recurso se busca en `PATH`.
  - La instalación, incluida la primera ejecución con npx, descarga ambos binarios en la fase posterior a la instalación (unos 250 MB).
  - Si las herramientas incluidas no están disponibles tras una instalación sin conexión, Drone Path las busca en `PATH`. Para usar las herramientas de `PATH` en lugar de las incluidas, indica `--ffmpeg ffmpeg` y `--ffprobe ffprobe`. Instálalas con `winget install Gyan.FFmpeg` (Windows), `brew install ffmpeg` (macOS) o `apt install ffmpeg` (Linux).
- **Internet la primera vez** para descargar las [teselas](tiles-and-attribution.md) que se guardan en la caché permanente.

## Primer vídeo

```sh
npx drone-path "my-flight.mp4"

# Mapa topográfico con rumbo, altitud y velocidad
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed
```

El resultado se guarda como `out/<basename>_map.mp4`. Puedes cambiar la carpeta y el nombre. Consulta [Uso de la CLI](cli.md) para ver entradas y ejemplos, o [Aplicación de escritorio](desktop-app.md) para revisar y exportar vuelos.
