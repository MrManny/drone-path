# Archivo de configuración

## Ubicación

La CLI busca `.dronepath.json` desde el directorio de trabajo hacia los directorios superiores. Puedes indicar otro archivo con `--config <path>`.

La aplicación solo lee `.dronepath.json` en el directorio de datos del usuario, `%LOCALAPPDATA%/drone-path/` si existe `LOCALAPPDATA` o, en su defecto, `~/.cache/drone-path/`.

## Claves

Todas son opcionales. Los argumentos de la CLI tienen prioridad sobre el archivo y este sobre los [valores predeterminados](cli-reference.md). El repositorio incluye `.dronepath.example.json` con los ajustes de renderizado vigentes.

`trailColor` acepta el mismo valor hexadecimal RGB o RGBA que `--trail-color`, o `null` para conservar el color del mapa. La antigua clave `trail` se rechaza.

`trackOut` equivale a `--track-out`. La extensión de la ruta indica el formato. El alias obsoleto `telemetryJson` equivale a `trackOut` con extensión `.json`, genera una advertencia y desaparecerá en una versión futura. Usar ambos nombres en una ejecución produce un error, incluso si uno está en el archivo y otro en la CLI.
