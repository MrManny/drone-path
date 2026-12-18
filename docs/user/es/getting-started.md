# Primeros pasos

## Qué hace Drone Path

Drone Path genera vídeos de mapas para superponerlos a grabaciones de drones DJI como el Neo 2. Conserva exactamente la frecuencia y el número de fotogramas. Lee la telemetría del flujo CAM meta (DVTM) integrado o, si no existe, del archivo `.SRT` adjunto. Si el flujo existe pero no contiene posiciones GPS, muestra un error y se detiene sin consultar el archivo adjunto.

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
- **ffmpeg y ffprobe** para extraer telemetría y codificar vídeo. Se incluyen en la aplicación y en npm. Puedes indicar `--ffmpeg <path>` y `--ffprobe <path>`. Como último recurso se busca en `PATH`.
  - La instalación, incluida la primera ejecución con npx, descarga ambos binarios en la fase posterior a la instalación (unos 250 MB).
  - Sin conexión o con `--omit=optional`, instálalos en `PATH` con `winget install Gyan.FFmpeg` (Windows), `brew install ffmpeg` (macOS) o `apt install ffmpeg` (Linux).
- **Google Chrome o Microsoft Edge** para renderizar desde la CLI o **Exportar vídeo del mapa…**. También puedes ejecutar `npx playwright install chromium` o elegir Chromium con `--browser <path>`.
- **Internet la primera vez** para descargar las [teselas](tiles-and-attribution.md) que se guardan en la caché permanente.

## Primer vídeo

```sh
npx drone-path "my-flight.mp4"

# Mapa topográfico con rumbo, altitud y velocidad
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed
```

El resultado se guarda como `out/<basename>_map.mp4`. Puedes cambiar la carpeta y el nombre. Consulta [Uso de la CLI](cli.md) para ver entradas y ejemplos, o [Aplicación de escritorio](desktop-app.md) para revisar y exportar vuelos.
