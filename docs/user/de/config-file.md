# Konfigurationsdatei

## Speicherort

Drone Path sucht ab dem Arbeitsverzeichnis aufwärts nach einer `.dronepath.json` mit deinen Optionen. Mit `--config <path>` gibst du die Datei direkt an.

Die Desktop-App liest `.dronepath.json` ausschließlich aus dem Datenverzeichnis des Benutzers (`%LOCALAPPDATA%/drone-path/`, wenn `LOCALAPPDATA` gesetzt ist, sonst `~/.cache/drone-path/`).

## Schlüssel

Alle Schlüssel sind optional. Für fehlende Werte gelten die Vorgaben der [CLI- und Konfigurationsreferenz](cli-reference.md). Kommandozeilenoptionen haben Vorrang vor Dateiwerten, diese wiederum vor den integrierten Standardwerten. Die Datei `.dronepath.example.json` im Repository zeigt die verfügbaren Render-Einstellungen.

`trailColor` akzeptiert wie `--trail-color` hexadezimale RGB- oder RGBA-Werte. Mit `null` behältst du die Spurfarbe des Kartenstils. Der früher entfernte Schlüssel `trail` bleibt ungültig.

`trackOut` entspricht `--track-out`. Die Endung des angegebenen Dateipfads legt das Format der Flugspur fest. Der veraltete Alias `telemetryJson` erzeugt dieselbe Ausgabe wie `trackOut` mit der Endung `.json`, löst eine Warnung aus und entfällt in einer künftigen Version. Beide Namen stehen für dieselbe Option. Ihre gemeinsame Verwendung führt zu einem Fehler, auch wenn du sie auf Datei und Kommandozeile verteilst.
