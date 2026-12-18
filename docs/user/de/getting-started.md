# Erste Schritte

## Funktionen

Drone Path erstellt aus DJI-Drohnenaufnahmen (DJI Neo 2 und ähnliche Modelle) Kartenvideos mit der Flugspur zum Einblenden. Bildrate und Bildanzahl stimmen exakt mit der Quelle überein. Drone Path liest die Telemetrie aus dem eingebetteten CAM-Metadatenstrom (DVTM), sofern vorhanden, sonst aus der zugehörigen `.SRT`-Datei. Enthält ein vorhandener CAM-Metadatenstrom keine GPS-Positionen, bricht der Vorgang mit einer Fehlermeldung ab. Die Begleitdatei kommt dann nicht zum Einsatz.

![Desktop-App mit Drohnenaufnahme und synchronisierter Flugkarte](../../images/app-main-window.jpg)

*Bei der Wiedergabe zeigt die Desktop-App neben der Aufnahme die synchronisierte Flugkarte. Flugspur, Drohnenposition und Messwertleiste folgen derselben Zeitleiste.*

## Installation

Starte die Kommandozeile mit `npx drone-path` über npm. Für die Ausführung aus dem Quellcode klonst du das GitHub-Repository und führst im Projektverzeichnis folgende Befehle aus.

```sh
npm ci
npm run build:cli
node packages/cli/bin/drone-path.mjs "my-flight.mp4"
```

## Voraussetzungen

- **Node.js 24 oder 26**
- **ffmpeg und ffprobe** zum Auslesen der Telemetrie und Kodieren von Videos. Beide sind in der Desktop-App und im npm-Paket enthalten. Über `--ffmpeg <path>` und `--ffprobe <path>` kannst du andere Programme angeben. Falls nötig sucht Drone Path in `PATH`.
  - Bei der Installation (auch beim ersten Aufruf von `npx drone-path`) lädt ein Installationsskript beide Programme herunter (zusammen ca. 250 MB).
  - Bei `--omit=optional` oder einer Offlineinstallation gilt die Suche in `PATH`. Verwende unter Windows `winget install Gyan.FFmpeg`, unter macOS `brew install ffmpeg` und unter Linux `apt install ffmpeg`.
- **Google Chrome oder Microsoft Edge** zum Rendern von Videos über die Kommandozeile oder über **Kartenvideo exportieren…** in der Desktop-App. Fehlen beide Browser, funktioniert auch `npx playwright install chromium`. Mit `--browser <path>` kannst du eine beliebige Chromium-Programmdatei festlegen.
- **Internetzugang beim ersten Start** für den Download der Kartenkacheln. Sie bleiben dauerhaft gespeichert (siehe [Kartenkacheln und Quellenangaben](tiles-and-attribution.md)).

## Schnellstart

```sh
npx drone-path "my-flight.mp4"

# Topografische Karte mit Höhe und Geschwindigkeit im HUD
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed
```

Das Ergebnis liegt als `<basename>_map.mp4` im Ordner `out/`. Ordner und Dateiname sind konfigurierbar. Einzelheiten zu Eingaben und Optionen findest du unter [Kommandozeile](cli.md).

## Weiterführende Informationen

- [Desktop-App](desktop-app.md) — Flüge ansehen und Videos exportieren.
- [Kommandozeile](cli.md) — Eingaben, Beispiele und Beispielausgabe.
