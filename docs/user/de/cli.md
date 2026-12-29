# Kommandozeile

Mit der Kommandozeile `drone-path` renderst du Kartenvideos mit Flugspur, exportierst Spuren und Einzelbilder, indexierst und durchsuchst eine lokale Aufnahmebibliothek, exportierst Marker für den Videoschnitt oder startest einen MCP-Server für KI-Agenten.

## Schnellstart

### Karteneinblendungen und Flugspuren erstellen

```sh
# Eine Aufnahme mit Standardwerten rendern (schreibt out/flight_map.mp4)
drone-path "flight.mp4"

# Topografische Karte mit Kurs, Höhe und Tempo im HUD
drone-path "flight.mp4" --style topo --hud heading,alt,speed

# Eigene Spurfarbe (RGB- oder RGBA-Hexwert, führendes # optional)
drone-path "flight.mp4" --trail-color e63946
drone-path "flight.mp4" --style topo --trail-color "#e63946cc"

# GPX-Flugspur zusätzlich zum gerenderten Video exportieren
drone-path "flight.mp4" --track-out "flight.gpx"
```

### Einzelbilder gezielt extrahieren

```sh
# JPEG-Bilder bei 2,5 s und Bild 90 mit maximal 640 px Breite als JSON extrahieren
drone-path extract-frame "flight.mp4" --at 2.5,f90 --max-width 640 --json
```

### Räumliches Archiv scannen und abfragen

```sh
# Aufnahmeordner samt Unterordnern im lokalen Archiv indexieren
drone-path archive scan /path/to/footage --recurse --json

# Alle indexierten Clips auflisten
drone-path archive list

# Fotos auflisten und ihre Positionen exportieren
drone-path archive list --media-type photo --json
drone-path archive export-tracks photos.gpx --media-type photo

# Gleitflüge nach Ruhigkeit sortiert finden
drone-path archive list --segment-type smooth-glide --min-smoothness 0.8 --json

# Passende Clips zu erkannten Flügen gruppieren
drone-path archive list --group-by flight

# Clips im Umkreis von 250 m oder mit der Koordinate im Kamerabild finden
drone-path archive near 46.62,14.31 --radius 250 --include-gaze

# Durchgehende Shots am Punkt nach Nähe zur Bildmitte sortieren
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# Schärfeverlauf des Clips analysieren (standardmäßig eine Messung pro Sekunde)
drone-path archive analyze-sharpness "flight.mp4" --json

# Gespeicherte Schärfeverläufe offline abfragen oder vollständig als NDJSON exportieren
drone-path archive sharpness "flight.mp4" --start-sec 5 --end-sec 20 --json
drone-path archive sharpness "flight.mp4" --ndjson
```

### Schnittmarker, Karten und gemeinsame Spuren exportieren

```sh
# Gleitflugsegmente als CSV-Marker für DaVinci Resolve exportieren
drone-path archive export-markers shots.csv --segment-type smooth-glide

# Eigenständige HTML-Karte mit Kamerasichtflächen exportieren
drone-path archive export-map flights.html --include-gaze

# Gemeinsame GeoJSON-Spuren für verfügbare Clips exportieren
drone-path archive export-tracks flights.geojson --status online
```

### MCP-Server über stdio starten

```sh
# Archiv-, Telemetrie-, Einzelbild-, Marker- und Renderwerkzeuge über stdio bereitstellen
drone-path mcp --allow-root /path/to/footage
```

## Beispielausgabe

Alle folgenden Bilder stammen aus derselben Aufnahme.

![Original mit Herbstwald und Bergpanorama](../../images/example-source-frame.jpg)

*Aus dieser Aufnahme wurden die folgenden Beispiele gerendert.*

![Satellitenkarte mit wachsender Flugspur und Kurspfeil](../../images/example-map-satellite.jpg)

*Die Standardeinstellungen (`drone-path "flight.mp4"`) zeigen eine Satellitenkarte mit wachsender Flugspur und Kurspfeil.*

![Topografische Karte mit Kurs, Höhe und Tempo](../../images/example-map-topo-hud.jpg)

*`--style topo --hud heading,alt,speed` zeigt eine topografische Karte mit Kurs, Höhe und Tempo.*

Der Kurspfeil zeigt den Gierwinkel der Drohne, sofern der CAM-Metadatenstrom (DVTM) ihn liefert. Andernfalls berechnet die App ihn aus der Spur.

## Kartenvideos mit Flugspur rendern

```sh
drone-path <inputs...> [options]
```

`<inputs...>` steht für `.mp4`-Dateien, Ordner oder beides. Ordner werden nach `*.mp4` durchsucht, optional mit `--recurse`. Jede Aufnahme wird einzeln verarbeitet. Standardmäßig liegt die Ausgabe in `out/` unter dem Namen `<basename>_map.mp4`.

| Häufige Option | Zweck |
| --- | --- |
| `--out-dir <dir>`, `--out-suffix <suffix>` | Ausgabeordner (`out`) und Dateinamenszusatz (`_map`). |
| `--style <name>`, `--trail-color <hex>` | Kartenstil (`satellite` oder `topo`) und RGB- bzw. RGBA-Spurfarbe. |
| `--view <mode>`, `--zoom <n>`, `--zoom-out <n>` | Kameramodus (`follow` oder `overview`) und Zoomausschnitt. |
| `--hud <list>`, `--heading-format <format>` | Kommagetrennte HUD-Anzeigen (`heading,alt,speed`) oder `none` und Kursformat (`arrow` oder `degrees`). |
| `--codec <name>`, `--quality <level>`, `--preset <name>` | Videokodierung (`h264`/`h265`), Qualität und Geschwindigkeitsvorgabe. |
| `--track-out <file>` | Zusätzlich eine Datei mit der Endung `.gpx`, `.geojson`, `.kml`, `.kmz` oder `.json` schreiben. |
| `--recurse`, `--skip-existing`, `--json`, `-q, --quiet` | Unterordner durchsuchen, vorhandene Ausgaben überspringen, NDJSON-Zusammenfassungen und reduzierte stderr-Ausgabe. |
| `--config <path>` | Bestimmte Konfigurationsdatei `.dronepath.json` laden. |

Der gewählte Kameramodus gilt für die gesamte Aufnahme.

Mit `npx drone-path --help` rufst du die integrierte Übersicht auf. Die [CLI- und Konfigurationsreferenz](cli-reference.md) enthält alle Optionen und Schlüssel. Unter [Konfigurationsdatei](config-file.md) findest du dauerhafte Einstellungen und ihre Rangfolge.

## Flugspur exportieren

`--track-out <file>` schreibt zusätzlich zum Video die dekodierte Flugspur. Die Dateiendung bestimmt das Format.

| Endung | Format | Öffnen mit |
| --- | --- | --- |
| `.gpx` | GPX-1.1-Spur | Google Earth, QGIS und die meisten Kartenprogramme |
| `.geojson` | GeoJSON-Objekt vom Typ `MultiLineString` | QGIS, Webkarten |
| `.kml` | KML 2.2 | Google Earth |
| `.kmz` | Komprimiertes KML (dasselbe Dokument in einer `doc.kml`) | Google Earth |
| `.json` | Telemetriedokument (siehe unten) | Drone Path |

Jede andere Endung führt zu einem Fehler. Pro Durchlauf ist genau eine Aufnahme erlaubt. Bei übersprungenen Aufnahmen (`--skip-existing`) entsteht keine Datei. Der Export umfasst immer die ganze Aufnahme. CLI und Desktop-App schreiben bytegleiche Dateien, auch bei wiederholten Durchläufen mit denselben Eingaben (einschließlich `.kmz`).

Die Spurformate enthalten folgende Daten.

- **Stützpunkte** entsprechen jeweils einer dekodierten GPS-Position, ohne Interpolation oder Überbrückung. Telemetrielücken teilen die Linie in Segmente. Jedes Segment erhält in GPX ein `<trkseg>`, in GeoJSON eine Linie in `MultiLineString` und in KML eine Ortsmarkierung.
- **Höhe** ist die absolute GPS-Höhe in Metern über dem mittleren Meeresspiegel (CAM-Metadatum `AbsoluteAltitude`, ersatzweise GPS-Höhe, nie die relative Höhe über dem Start). Sie steht in GPX als `<ele>`, in GeoJSON als dritte Positionskoordinate und in jeder KML-Koordinate. Fehlt sie, lässt GPX `<ele>` weg, GeoJSON schreibt zwei Koordinaten und KML schreibt `0` und bindet die Ortsmarkierung an den Boden (`clampToGround`). Vollständige Segmente behalten die Höhenangabe `absolute`.
- **Zeitangaben** erfordern verlässliche UTC-Zeit. Derzeit liefert keine DJI-Quelle diese Daten. Der CAM-Gerätezeitstempel zählt Millisekunden seit dem Einschalten, und die Zeit in `.SRT` hat keine Zeitzone. Deshalb fehlen Zeitangaben im Export. Bei verlässlicher UTC-Zeit ergänzt GPX `<time>` und GeoJSON `coordinateProperties.times` (QGIS-Konvention). KML wechselt pro Segment von einer einfachen `LineString`-Markierung zu einer zeitlich definierten `gx:Track` für den Überflug in Google Earth.
- **Tempo und Kurs pro Stützpunkt** entfallen. Für umfangreiche Daten dient das `.json`-Dokument.

## Telemetrie als JSON exportieren

`--track-out <file>.json` schreibt zusätzlich zum Video ein JSON-Dokument mit den Telemetrierohdaten jedes Bilds. Es enthält

- einen Schemakopf mit deklariertem Proto-Schema, Quelle, Kursmodus, Bildzahl und Gimbal-Gerätekonstanten,
- genau einen Datensatz pro Quellbild mit den dekodierten Werten für Zeit, Position, Höhe, Lage von Drohne und Gimbal, Kurs und Kamerabelichtung.

Fehlende Quellwerte erscheinen als fehlende Schlüssel, nie als `null`. Bei der Übertragung ausgelassene Nullwinkel (proto3) erscheinen als `0.0`. Eine Ausnahme ist `headingDeg` mit demselben ergänzten Kurs wie beim Kartenpfeil. `headingSource` gibt an, ob er vom Gierwinkel der Drohne oder aus der Flugspur stammt.

Das Dokument folgt `docs/telemetry-json.schema.json` im Repository. `SensorTemperature` und DVTM-Felder mit ungeklärter Bedeutung fehlen bewusst. Pro Durchlauf ist genau eine Aufnahme erlaubt. Bei übersprungenen Aufnahmen (`--skip-existing`) entsteht kein Dokument. Das Dokument umfasst die volle Aufnahme.

`--telemetry-json <file>` ist ein veralteter Alias für `--track-out <file>.json`. Er schreibt dasselbe Dokument bytegenau und warnt vor der Entfernung in einer künftigen Version. Beide Schreibweisen stehen für dieselbe Option. Ihre gemeinsame Verwendung führt zu einem Fehler, auch verteilt auf Kommandozeile und Konfigurationsdatei.

**`--json` und `--track-out data.json` lassen sich kombinieren.** `--json` schreibt pro Aufnahme eine NDJSON-Zusammenfassung auf stdout für Skripte. `--track-out data.json` schreibt das Telemetriedokument in eine Datei.

## `extract-frame`

```sh
drone-path extract-frame <video> (--at <specs> | --range <start-end@step>) [options]
```

Extrahiert gezielt JPEG-Einzelbilder und die zeitlich nächsten Telemetriedaten aus einer Aufnahme, ohne ein Kartenvideo zu rendern.

| Option | Beschreibung |
| --- | --- |
| `--at <specs>` | Kommagetrennte Auswahl nach Zeit in Sekunden (`2.5`, `2.5s`) oder Bildnummer ab null (`f90`, `frame:90`). Erforderlich, wenn `--range` fehlt. |
| `--range <start-end@step>` | Gleichmäßiger Zeitbereich in Sekunden (`10-20@0.5` oder `10s-20s@0.5s`). Schließt `--at` aus. |
| `--max-width <px>` | Maximale Breite in Pixeln bei gleichem Seitenverhältnis und gerader JPEG-Höhe. |
| `--out-dir <dir>` | Ausgabeverzeichnis (standardmäßig das Verzeichnis des Quellvideos). |
| `--sharpness` | Schärfe der dekodierten Luminanz für jedes Bild analysieren (standardmäßig aus). |
| `--ffmpeg <path>` | Pfad zur Programmdatei `ffmpeg`. |
| `--ffprobe <path>` | Pfad zur Programmdatei `ffprobe`. |
| `--json` | JSON-Array der extrahierten Bilder auf stdout schreiben. |

- **Auswahl und Positionierung** — Zeiten müssen in `[0, duration]` liegen, Bildnummern in `[0, frames - 1]`. `--range` dehnt `[start, end]` im Abstand `step` aus (maximal 1000 Bilder) und prüft `end` gegen die Cliplänge. Die schnelle Positionierung am Eingang (`-ss` vor `-i`) erspart das Dekodieren vorheriger Bildgruppen. Dateinamen folgen dem Muster `<stem>_f<frame>_<ms>ms.jpg`.
- **Ausgabe und Telemetrie** — Ohne `--json` erscheint pro Bild `<path> (frame <n>, <t>s, <w>x<h>)` auf stdout, ergänzt um `, sharpness <score> (edge coverage <pct>%)` bei aktivem `--sharpness`. Die Gesamtzahl geht an stderr. Jeder JSON-Eintrag enthält `path`, `tSec`, `frame`, `width`, `height` und eine Momentaufnahme `telemetry` (`lat`, `lon`, `altRelM`, `altAbsM`, `speedMps`, `headingDeg`, `gimbalPitchDeg`, `gimbalYawDeg`, `iso`, `shutterTime` oder `null` bei fehlender Telemetrie).
- **Schärfebewertung (`--sharpness` / MCP `sharpness`)** — Standardmäßig aus. Bei aktivierter Analyse verwenden `extract-frame --sharpness` und MCP `clip_extract_keyframes` (`sharpness: true`) denselben Analysator `ffmpeg-blurdetect` (`version: "1"`). Er prüft die dekodierte Graustufenluminanz bei 640 px Breite vor der JPEG-Kodierung. So bleiben die Werte unabhängig von der JPEG-Kompression und über Auflösungen hinweg vergleichbar. Jeder Eintrag erhält `sharpness: { sharpnessScore, edgeCoverage, analyzer }`.
  - `sharpnessScore` (`number | null` in `(0, 100]`) steigt mit der Schärfe (`100 / (1 + blurWidth / 4)`). Vergleiche damit Bilder desselben Shots oder ähnlicher Szenen.
  - `edgeCoverage` (`number` in `[0, 1]`) ist der Anteil des 640 px breiten Analysebilds mit brauchbaren Kanten. Kleine Werte deuten auf gleichmäßige Flächen wie klaren Himmel, ruhiges Wasser oder sehr dunkle Bilder hin.
  - Bei `null`-Werten gilt für `sharpnessScore` der Wert `null`, wenn `edgeCoverage < 0.002` (zu wenige brauchbare Kanten für eine zuverlässige Messung) oder wenn FFmpeg `blurdetect` keine gültige Unschärfebreite meldet.

## `contact-sheet`

```sh
drone-path contact-sheet <video> [options]
```

Erzeugt ein gekacheltes JPEG-Kontaktblatt aus einer Aufnahme oder einem Zeitbereich per schneller Eingangspositionierung (`-ss` vor `-i` pro Kachel), ohne das gesamte Video zu dekodieren.

| Option | Beschreibung |
| --- | --- |
| `--from <sec>` | Optionaler Startzeitpunkt in Sekunden (`2.5` oder `2.5s`, Standard: `0`). |
| `--to <sec>` | Optionaler Endzeitpunkt in Sekunden (`15` oder `15s`, Standard: Cliplänge). |
| `--cols <n>` | Anzahl der Rasterspalten (`1`–`20`, Standard: `4`). |
| `--rows <n>` | Anzahl der Rasterzeilen (`1`–`20`, Standard: `3`). |
| `--tile-width <px>` | Kachelbreite in Pixeln bei gleichem Seitenverhältnis und gerader Höhe (Standard: `480`). |
| `--no-timestamps` | Eingebrannte Zeitstempel (`MM:SS.d`) auf den Kacheln weglassen. |
| `--telemetry` | Nächste Telemetriedaten je Kachel in der JSON-Ausgabe aufnehmen (erfordert `--json`). |
| `--out <path>` | Expliziter Ausgabepfad für das JPEG (standardmäßig `<stem>_sheet.jpg` oder `<stem>_sheet_<from>-<to>.jpg` bei einem Zeitbereich). |
| `--ffmpeg <path>` | Pfad zur Programmdatei `ffmpeg`. |
| `--ffprobe <path>` | Pfad zur Programmdatei `ffprobe`. |
| `--json` | Metadaten des Kontaktblatts als JSON-Objekt auf stdout schreiben. |

- **Abtastung und Ausgabe** — Wählt `cols * rows` gleichmäßig verteilte Zeitpunkte über den Clip oder `[fromSec, toSec]` von links nach rechts und oben nach unten. Ohne `--json` schreibt stdout `<path> (<w>x<h>, <cols>x<rows>, <from>s-<to>s)` und stderr eine Zusammenfassung. Mit `--json` enthält stdout `{ videoPath, path, width, height, cols, rows, fromSec, toSec, tiles: [{ index, row, col, tSec, frame }] }`. Mit `--telemetry` und `--json` erhält jede Kachel zusätzlich `telemetry` (`TelemetrySnapshot | null`, gleiche Felder wie `extract-frame`).

## Räumliches Archiv

### Aufnahmebibliothek scannen

```sh
drone-path archive scan <dirs...> [options]
```

| Option | Beschreibung |
| --- | --- |
| `--recurse` | Beim Scannen von `<dirs...>` Unterordner einbeziehen. |
| `--prune` | Fehlende Aufnahmen in den gescannten Ordnern aus dem Index entfernen. |
| `--archive-db <path>` | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--json` | Pro Clip einen schlanken JSON-Datensatz nach Pfad sortiert auf stdout schreiben (NDJSON). |
| `--fields <list>` | Erfordert `--json`. Kommagetrennte Felder (`path`, `mediaType`, `size`, `mtimeMs`, `status`, `video`, `video.*`, `photo`, `cameraCreationTime`, `telemetry`, `bbox`, `track`, `error`) oder `all` für vollständige Datensätze. |

Drone Path indexiert `.mp4`-Videos und DJI-Fotos (`.jpg`, `.jpeg`, `.dng`), überspringt erzeugte Kartenvideos (`*_map.mp4`) und schreibt den Fortschritt nach stderr.

- **Datenbankpfade** — Die benutzerspezifische SQLite-Datenbank liegt unter Windows in `%LOCALAPPDATA%/drone-path/archive.sqlite`, unter macOS in `~/Library/Application Support/drone-path/archive.sqlite` und unter Linux in `$XDG_DATA_HOME/drone-path/archive.sqlite` (Standard `~/.local/share/drone-path/archive.sqlite`).
- **Folgescans und Verfügbarkeit** — Unveränderte Aufnahmen samt `.SRT`-Begleitdatei behalten ihre Einträge. Fehlerhafte Clips werden erneut geprüft. Fehlt ein Clip im gescannten Ordner, bleibt sein Datensatz als `offline` erhalten. Schließe das Laufwerk an und scanne denselben Ordner erneut, um ihn wieder als `online` zu markieren. `--prune` entfernt fehlende Clips aus den gescannten Ordnern.
- **Indexdaten und schlankes JSON** — Standardmäßig gibt `archive scan --json` schlanke Datensätze mit `path`, `mediaType`, `status` und `cameraCreationTime` aus, ergänzt um `video: { durationSec }` (falls `video` vorhanden ist) und `error` (falls nicht `null`), ohne gespeicherte Spuren. Nutze `--fields <list>` für `size`, `mtimeMs`, `telemetry`, `bbox`, `track`, `photo`, vollständiges `video` oder `video.*`-Unterfelder (`fps`, `frames`, `durationSec`, `width`, `height`), oder `--fields all` für vollständige Datensätze. Bei Videos mit GPS-Positionen speichert der Index Begrenzungsrechtecke, Übersichts- und Detailspuren (bis zu 60 bzw. 500 Punkte), etwa sekündliche GPS-Werte mit cliprelativem `tSec`, geschätzte Kamerasichtflächen (DVTM) und bewegungsbasierte Shotsegmente.
- **Fotos** — Der Scanner liest zuerst DJI-XMP-Daten, ersatzweise EXIF-GPS-Daten. Ein Foto mit GPS hat eine Position bei `tSec: 0`. Zum Einlesen von Fotos sind weder FFmpeg noch SRT-Dateien nötig.

### Aufnahmebibliothek abfragen

```sh
drone-path archive list [options]
drone-path archive near <lat,lon> [options]
drone-path archive shots-at <lat,lon> [options]
```

Optionen für `drone-path archive list`

| Option | Beschreibung |
| --- | --- |
| `--in-bbox <s,w,n,e>` | Clips, deren Begrenzungsrechteck den Ausschnitt einschließlich Rand berührt (West > Ost überquert den Gegenmeridian). |
| `--after <date>` | Kameratag ab `<date>` einschließlich. |
| `--before <date>` | Kameratag vor `<date>` ausschließlich. |
| `--min-dist <m>` | Mindestlänge der GPS-Spur in Metern. |
| `--status <state>` | Verfügbarkeit `online` oder `offline`. |
| `--media-type <type>` | Medientyp: `video`, `photo` oder `all` (Standard). |
| `--segment-type <type>` | Bewegungsart (`takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`, `gimbal-reveal` oder `reposition`). |
| `--min-smoothness <score>` | Segmente mit Ruhigkeit ab `<score>` (`0` bis `1`). |
| `--tag <tag>` | Exaktes Tag ohne Beachtung der Großschreibung. Wiederholen, um alle Tags zu verlangen. |
| `--group-by flight` | Passende Clips in Aufnahmereihenfolge zu Flügen gruppieren. |
| `--archive-db <path>` | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--json` | JSON-Array auf stdout schreiben (`[]` ohne Treffer). |
| `--fields <list>` | Erfordert `--json`. Kommagetrennte Clip-Felder (oder `video.*`-Unterfelder) oder `all` für vollständige Datensätze. |

Optionen für `drone-path archive near <lat,lon>`

| Option | Beschreibung |
| --- | --- |
| `--radius <m>` | Suchradius in Metern (Standard `100`). |
| `--include-gaze` | Auch Clips finden, deren geschätzte Kamerasichtfläche den Punkt enthält. |
| `--media-type <type>` | Medientyp: `video`, `photo` oder `all` (Standard). |
| `--tag <tag>` | Exaktes Tag ohne Beachtung der Großschreibung. Wiederholen, um alle Tags zu verlangen. |
| `--archive-db <path>` | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--json` | JSON-Array auf stdout schreiben (`[]` ohne Treffer). |
| `--fields <list>` | Erfordert `--json`. Kommagetrennte `clip`-Felder (oder `video.*`-Unterfelder) oder `all` für vollständige Datensätze. |

Optionen für `drone-path archive shots-at <lat,lon>`

| Option | Beschreibung |
| --- | --- |
| `--min-duration <sec>` | Mindestdauer eines ununterbrochenen Shots in Sekunden. |
| `--status <state>` | Verfügbarkeit `online` oder `offline`. |
| `--media-type <type>` | Medientyp: `video`, `photo` oder `all` (Standard). |
| `--segment-type <type>` | Bewegungsart (`takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`, `gimbal-reveal` oder `reposition`). |
| `--min-smoothness <score>` | Segmente mit Ruhigkeit ab `<score>` (`0` bis `1`). |
| `--sort <order>` | Sortierung nach `duration` (Standard, längste zuerst), `smoothness` (höchste zuerst) oder `closest-to-center` (kleinster Wert für `meanCenterDistancePct` zuerst). |
| `--tag <tag>` | Exaktes Tag ohne Beachtung der Großschreibung. Wiederholen, um alle Tags zu verlangen. |
| `--archive-db <path>` | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--json` | JSON-Array auf stdout schreiben (`[]` ohne Treffer). |
| `--fields <list>` | Erfordert `--json`. Kommagetrennte `clip`-Felder (oder `video.*`-Unterfelder) oder `all` für vollständige Datensätze. |

- **Schlankes JSON und `--fields`** — Standardmäßig reduziert `archive list --json` (auch mit `--group-by flight`) jeden Clip auf `path`, `mediaType` und `cameraCreationTime` und ergänzt `availability: "offline"` bei Offline-Clips, `tags` bei gesetzten Tags, `video: { durationSec }` bei Videos sowie `splitFromKey` bei `--group-by flight`, sofern nicht `null` (`flightId` und `name` auf dem Flug bleiben erhalten). Bei Treffermodi (`archive near --json`, `archive shots-at --json` sowie `archive list` mit `--segment-type`/`--min-smoothness`) bleiben alle Felder der obersten Ebene erhalten und `clip` wird standardmäßig auf `{ path }` reduziert. Mit `--fields <list>` forderst du Felder gezielt und bedingungslos an (`availability`, `tags`, `telemetry`, `bbox`, `track`, `size`, `mtimeMs`, `status`, `photo`, `error`, `splitFromKey` bei Fluggruppierung, vollständiges `video` oder `video.durationSec`, `video.width`, `video.height`, `video.fps`, `video.frames`), und `--fields all` liefert vollständige Clip-Einträge einschließlich `track`. `--fields` ohne `--json` wird abgelehnt.

- **Datumsgrenzen** — `--after` und `--before` akzeptieren `YYYY-MM-DD` um Mitternacht UTC oder einen ISO-Zeitstempel mit expliziter Zeitzone. Der Vergleich verwendet `cameraCreationTime` nur mit Zeitzone. Dateiänderungszeiten und lokale Kamerazeiten ohne Zeitzone bleiben außer Betracht.
- **Fluggruppierung** — `--group-by flight` erkennt Flüge anhand aufeinanderfolgender DJI-Clipnummern im selben Ordner, Kamerazeiten mit Zeitzone und naher GPS-Endpunkte. Lücken über 45 Sekunden beginnen einen neuen Flug. Clips nahe der 4-GB-Grenze werden bei zeitlich und räumlich lückenlosem Anschluss verbunden. Gruppiertes JSON liefert Einträge `{ flightId, clips }`. `splitFromKey` (kanonischer Archivpfadschlüssel des Vorgängers, unter Windows kleingeschrieben) erscheint standardmäßig nur bei nahtlos geteilten Fortsetzungen und immer bei `--fields splitFromKey` oder `--fields all` (sonst `null`).
- **Bewegungsbasierte Shotsegmente** — Ohne `--group-by flight` bewirkt `--segment-type` oder `--min-smoothness` bei `archive list` die Ausgabe nach Ruhigkeit (`0` bis `1`) sortierter Segmente anstelle ganzer Clips. Angezeigt werden Art, `startSec`–`endSec`, Ruhigkeit und Belichtungsstabilität.
- **Fotos finden** — `archive near <lat,lon> --media-type photo` sucht nach Kameraposition. Mit `--include-gaze` oder `archive shots-at` findest du auch Motive im geschätzten Sichtfeld, sofern relative Höhe und Gimbaldaten vorliegen. Fototreffer dauern null Sekunden. Lass daher eine positive Mindestdauer (`--min-duration`) weg.
- **Nur Videos** — Rendern, Einzelbildextraktion, Kontaktabzüge und Markerexport erfordern Videos. Kombiniere bei `archive list` den Filter `--media-type photo` nicht mit `--segment-type` oder `--min-smoothness`, auch nicht mit `--group-by flight`.
- **Nähe und Kamerasichtfläche** — `archive near` akzeptiert negative Koordinaten wie `-33.86,151.21`, berücksichtigt Offlineclips und sortiert nach geringstem Abstand. Spurtreffer liefern `matchType: "track"` mit einem innerhalb desselben durchgehenden GPS-Segments interpolierten `tSec`. Mit `--include-gaze` liefern Clips, deren geschätzte DVTM-Bodenfläche den Punkt enthält, `matchType: "gaze"` mit `distanceM: 0` und dem `tSec` des ersten passenden Bilds. Die Schätzung verwendet etwa eine Projektion pro Sekunde, 75° horizontales und 50° vertikales Sichtfeld auf ebenem Boden und den NED-Gierwinkel des Gimbals. Gelände, Zoom und Objektivbeschnitt bleiben unberücksichtigt. Reine SRT-Clips liefern nur Spurtreffer. Scanne ältere DVTM-Einträge bei verfügbaren Quelldateien erneut, um Sichtflächen und Shotsegmente zu ergänzen.
- **Durchgehende Aufnahmen eines Orts (`archive shots-at`)** — Findet alle durchgehenden Überflüge mit `<lat,lon>` im Bild. Abschnitte enden bei Punkten außerhalb des Bilds, Datenlücken über `1.5 s`, Telemetrieunterbrechungen und Wechseln des Bewegungssegments. Negative Koordinaten wie `-33.86,151.21` sind zulässig. Jeder Treffer enthält folgende Felder.
  - `startSec`, `endSec`, `durationSec` — Grenzen relativ zum Clip und Dauer in Sekunden (`s`).
  - `motionType`, `smoothness` — Bewegungsart und Ruhigkeit (`0` bis `1`).
  - `meanCenterDistancePct` (`number | null`) — mittlerer prozentualer Abstand zur Bildmitte (`0` = Mitte, `100` = Rand) oder `null` bei fehlenden Kameraparametern.
  - `framingStability` (`number | null`) — Stabilität in `(0, 1]` aus der Varianz der normalisierten 2D-Bildposition (`1` = stabiler Ausschnitt) oder `null` bei fehlenden Kameraparametern.
  - `closestSampleTimeSec` (`number | null`) — cliprelativer Zeitpunkt (`s`) der Messung im Bild mit geringstem Abstand zur Mitte. Bei verfügbarem Clip direkt an `drone-path extract-frame <video> --at <closestSampleTimeSec>` übergeben.
  - `clip`, `clipKey`, `availability` — indexierte Clipmetadaten und Status `online` / `offline`.
- **Grenzen der Schätzung und Offlinebetrieb** — Die Bildlage beruht auf einer DVTM-Lochkameraschätzung mit etwa 1 Hz (Sichtfeld `75° × 50°` über ebenem Boden relativ zur Starthöhe `altRel`, NED-Gimbal-Lage). Verdeckungen durch Gelände oder Hindernisse, optischer und digitaler Zoom, Objektivbeschnitt und Bewegungen zwischen den sekündlichen Messungen bleiben unberücksichtigt. Reine `.SRT`-Clips liefern keine Treffer. Ältere DVTM-Einträge ohne gespeicherte Kameraparameter liefern weiterhin Flächentreffer mit `null` für `meanCenterDistancePct`, `framingStability` und `closestSampleTimeSec` (bei Sortierung nach `closest-to-center` zuletzt). Die Abfrage läuft vollständig offline in SQLite. Offlineclips bleiben mit `availability: "offline"` auffindbar.

```sh
# Ruhige Überflüge ab vier Sekunden vergleichen, geringster Abstand zur Mitte zuerst
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# Bild bei closestSampleTimeSec extrahieren (Clip muss verfügbar sein)
drone-path extract-frame "/footage/pier.mp4" --at 30 --json
```

### Aufnahmen mit Tags versehen

```sh
drone-path archive tag add "/footage/DJI_0001.MP4" Castle "Golden hour"
drone-path archive list --tag castle --tag "golden hour" --json
drone-path archive near 46.62,14.31 --tag castle --json
drone-path archive tag remove "/footage/DJI_0001.MP4" CASTLE
```

Gib den Pfad eines indexierten Clips an, auch bei getrenntem Laufwerk. Beide Tag-Befehle akzeptieren
`--archive-db <path>` für eine andere Archivdatenbank. CLI und MCP verwenden dieselben
[Regeln für Aufnahme-Tags](archive.md#aufnahme-tags). Jedes CLI-Argument, jeder `--tag`-Wert und
jeder MCP-Eintrag in `tags` kann eine kommagetrennte Liste enthalten. Setze CLI-Werte mit Leerzeichen in Anführungszeichen.
In `archive list --json` erscheint `tags` bei Clips mit gesetzten Tags (oder immer mit `--fields tags` bzw. `--fields all`; `archive near --json` liefert `clip.tags` mit `--fields tags` oder `--fields all`).

### Aufnahmebibliothek exportieren

```sh
drone-path archive export-markers <out> [options]
drone-path archive export-map <out.html> [options]
drone-path archive export-tracks <out> [options]
```

| Option | Befehle | Beschreibung |
| --- | --- | --- |
| `--in-bbox`, `--after`, `--before`, `--min-dist`, `--status`, `--media-type`, `--segment-type`, `--min-smoothness` | Alle drei | Dieselben Clip- und Shotfilter wie `archive list`. `export-markers` lehnt `--media-type photo` ab. |
| `--archive-db <path>` | Alle drei | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--redact-launch <m>` | `export-map`, `export-tracks` | Geometrie innerhalb von `<m>` Metern um die erste und letzte indexierte GPS-Position jedes exportierten Flugs entfernen. |
| `--include-gaze` | `export-map` | Geschätzte Kamerasichtflächen in die HTML-Karte aufnehmen. |
| `--offline` | `export-map` | Online-Basiskarten weglassen und Kachelanfragen blockieren. |

- **Schnittmarker (`export-markers`)** — Erstellt aus passenden indexierten Shotsegmenten Marker für DaVinci Resolve als CSV (`.csv`) oder Final Cut Pro als XML 1.10 (`.fcpxml`). Die CSV-Datei enthält SMPTE-Zeitcodes (`#,Clip Name,In,Out,Duration,Marker Color,Marker Name,Notes`) mit Schutz vor Formeleinschleusung. FCPXML 1.10 schreibt `<asset-clip>`-Einträge mit `<marker>`-Tags, `file://`-URLs für Medien und Bilddauern als Brüche.
- **HTML-Karten (`export-map`)** — Erstellt eine eigenständige `.html`-Datei mit der gewählten Geometrie, eingefärbt nach erkanntem Flug. Die Karte startet mit OpenTopoMap. Wähle im Ebenenmenü **Esri imagery** oder **No basemap**. Esri-Bilder erfordern einen [ArcGIS-API-Schlüssel](https://developers.arcgis.com/maplibre-gl-js/maps/raster-tile-basemaps/display-multiple-basemap-layers/) mit der Berechtigung **Location services > Basemaps > Static basemap tiles**. Bei Referrer-Beschränkung musst du die Datei über eine erlaubte HTTP(S)-Quelle bereitstellen. Lokale Dateien senden keinen HTTP-Referrer. Gib den Schlüssel in der Kartenansicht ein. Sie sendet ihn mit Kachelanfragen an Esri und fragt nach dem Neuladen erneut danach. Bei Online-Basiskarten erhält der Anbieter Anfragen für das betrachtete Gebiet. `--offline` verhindert Kachelanfragen schon beim ersten Laden. Spuren und exportierte Sichtflächen bleiben offline sichtbar.
- **Gemeinsame Spuren (`export-tracks`)** — Schreibt `.gpx`, `.geojson`, `.kml` oder `.kmz` mit Fluggruppen und Segmentgrenzen. Spuren werden am Gegenmeridian geteilt. Da das Archiv vereinfachte Spuren und cliprelative Zeiten speichert, entfallen bei Videospuren absolute Höhen und UTC-Zeitstempel.
- **Fotopositionen** — `export-tracks` schreibt GPX-Wegpunkte oder GeoJSON-/KML-Punkte, je nach Daten mit Aufnahmezeit, Höhe und Gimbalwinkeln. `export-map` zeigt Fotodetails beim Anklicken eines Markers. Ein Flug mit nur einem Foto hat nur eine GPS-Position. Jeder Schutzradius über null um den Startpunkt entfernt diesen Punkt aus dem Export.
- **Startbereich verbergen (`--redact-launch <m>`)** — Maßgeblich sind die indexierten Endpunkte des gesamten Flugs, auch wenn Filter erste oder letzte Clips ausschließen. Bei positivem Radius entfallen in HTML-Karten auch Kamerasichtflächen und Clipbeschriftungen. Der Index bleibt unverändert. Beginnt die Aufnahme nach dem Start oder endet sie vor der Landung, kann die restliche Route das Fluggebiet weiterhin verraten.

### Schärfeverläufe analysieren und abfragen

Bei regulären Aufrufen von `archive scan` findet keine Schärfeanalyse statt. Starte sie pro Aufnahme mit `archive analyze-sharpness`. Mit `archive sharpness` fragst du gespeicherte Verläufe auch bei nicht verfügbarem Quellclip ab.

```sh
drone-path archive analyze-sharpness <video> [options]
drone-path archive sharpness <video> [options]
```

Optionen für `drone-path archive analyze-sharpness <video>`

| Option | Beschreibung |
| --- | --- |
| `--mode <mode>` | Abtastung mit `sampled` (standardmäßig eine Messung pro Sekunde über `stride = Math.max(1, Math.round(fps))`) oder `every-frame` (`stride = 1`). |
| `--analysis-width <px>` | Breite für die Luminanzanalyse in Pixeln (Standard `640`). |
| `--min-edge-coverage <ratio>` | Mindestanteil nutzbarer Kanten in `[0, 1]`, unter dem `sharpnessScore` den Wert `null` erhält (Standard `0.002`). |
| `--force` | Analyse auch bei passendem gespeicherten Ergebnis wiederholen. |
| `--ffmpeg <path>` | Pfad zur Programmdatei `ffmpeg`. |
| `--ffprobe <path>` | Pfad zur Programmdatei `ffprobe`. |
| `--archive-db <path>` | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--json` | JSON-Objekt mit Analyseübersicht auf stdout schreiben. |

Optionen für `drone-path archive sharpness <video>`

| Option | Beschreibung |
| --- | --- |
| `--mode <mode>` | Letzten Durchlauf für `sampled` oder `every-frame` auswählen. |
| `--start-sec <sec>` | Frühester cliprelativer Zeitpunkt in Sekunden, einschließlich. |
| `--end-sec <sec>` | Spätester cliprelativer Zeitpunkt in Sekunden, einschließlich. |
| `--limit <n>` | Maximale Anzahl von Messungen (`1`–`2000`, Standard `200`). |
| `--offset <n>` | Versatz für die Seitenausgabe (Standard `0`). |
| `--ndjson` | Vollständigen passenden Verlauf als NDJSON auf stdout schreiben (unbegrenzt). |
| `--out <file>` | Vollständigen Verlauf als NDJSON in eine Datei schreiben. Standardmäßig bleiben vorhandene Dateien und die Archivdatenbank geschützt. |
| `--overwrite` | Überschreiben einer vorhandenen `--out`-Datei erlauben. |
| `--archive-db <path>` | Pfad zur benutzerspezifischen SQLite-Datenbank ändern. |
| `--json` | Begrenzten Schärfeverlauf als JSON-Objekt auf stdout schreiben. |

- **Zwischenspeicherung und atomare Veröffentlichung** — Der SQLite-Schlüssel fertiger Durchläufe umfasst kanonischen Clippfad, Dateimerkmal (`size`, `mtimeMs`), Analyseverfahren und Version (`ffmpeg-blurdetect` v1) und Einstellungen (`mode`, `stride`, `analysisWidth`, `minEdgeCoverage`). Bei gleichen Eingaben wird das gespeicherte Ergebnis (`cached: true`) ohne FFmpeg-Start wiederverwendet. Eine einzelne SQLite-Transaktion veröffentlicht den Durchlauf nach Abschluss von FFmpeg. Unterbrechungen oder Abbrüche hinterlassen keine Teildaten.
- **Offlineabfrage und NDJSON-Export** — Jede Messung speichert `frameIndex` (Quellbild ab null), cliprelatives `tSec`, `sharpnessScore` (`number | null`) und `edgeCoverage`. Die Werte entsprechen `extract-frame --sharpness` bei gleichen Bildern und Einstellungen. Abfragen bleiben nach Trennen des Laufwerks möglich (`availability: "offline"`). Nutze `--limit` und `--offset` für begrenzte JSON-Seiten oder `--ndjson` / `--out <file>` für vollständige Verläufe.

## MCP-Server

```sh
drone-path mcp --allow-root <dir...> [--archive-db <path>]
```

Startet einen stdio-Server für das Model Context Protocol (MCP) mit JSON-RPC 2.0 über `stdin` und `stdout`. Diagnosen gehen an `stderr`.

| Option / Umgebungsvariable | Anforderung | Beschreibung |
| --- | --- | --- |
| `--allow-root <dir...>` | Erforderlich | Ein oder mehrere vorhandene Verzeichnisse als Grenzen für alle Datei- und Ordnereingaben und -ausgaben der Werkzeuge. |
| `--archive-db <path>` | Optional | Standardpfad der benutzerspezifischen SQLite-Archivdatenbank ändern. |
| `DRONE_PATH_MCP_ALLOW_OVERWRITE` | Umgebungsvariable (`1` oder `true`) | Erlaubt `export_markers`, `render_map_video`, `clip_extract_keyframes` und `clip_extract_contact_sheet` das standardmäßig blockierte Überschreiben vorhandener Ausgabedateien. |

- **Pfadgrenzen und Sicherheit** — Jeder erlaubte Stamm wird mit realpath kanonisch aufgelöst. Alle Ein- und Ausgabepfade einschließlich gefundener Clips und geplanter Videos werden nach Auflösung symbolischer Links und `..`-Segmente gegen diese Grenzen geprüft. Archivabfragen liefern nur Clips innerhalb erlaubter Verzeichnisse. Werkzeuge dürfen die SQLite-Datenbank sowie ihre `-wal`-, `-shm`- und `-journal`-Dateien nicht überschreiben. `export_markers`, `render_map_video`, `clip_extract_keyframes` und `clip_extract_contact_sheet` überschreiben vorhandene Ausgaben nur mit `DRONE_PATH_MCP_ALLOW_OVERWRITE=1` (oder `true`). `archive_get_sharpness` (`outPath`) überschreibt nie vorhandene Dateien. `render_map_video` erlaubt höchstens zehn Aufnahmen pro Aufruf. MCP-Protokolle verschleiern absolute Dateipfade.

| Werkzeug | Zweck | Wichtige Argumente |
| --- | --- | --- |
| `archive_scan` | Ordner mit MP4-Videos und DJI-Fotos (JPEG/DNG) indexieren und Anzahlen je Status sowie eine Seite gescannter Einträge liefern | `dirs`, `recurse?`, `prune?`, `limit?` (1–1000, Standard 100), `offset?` |
| `archive_list_clips` | Eine Seite passender indexierter Videos und Fotos auflisten | `bbox?`, `after?`/`afterMs?`, `before?`/`beforeMs?`, `minDistanceM?`, `availability?`, `mediaType?` (`video` \| `photo` \| `all`), `segmentType?`, `minSmoothness?`, `tags?`, `limit?` (1–1000, Standard 100), `offset?` |
| `archive_list_flights` | Eine Seite passender Clips nach erkannten Flügen gruppieren | Filter wie `archive_list_clips`, `limit?` (Flüge, 1–1000, Standard 100), `offset?` |
| `archive_find_at_point` | Videos oder Fotos in der Nähe oder mit Blick auf die Koordinate finden | `lat`, `lon`, `radiusM?`, `includeGaze?`, `mediaType?` (`video` \| `photo` \| `all`) |
| `archive_find_shots_at_point` | Zusammenhängende Shots oder Fotos mit der Koordinate im Bild finden | `lat`, `lon`, `minDurationSec?`, `segmentType?`, `minSmoothness?`, `sortBy?` (`duration` \| `smoothness` \| `closest-to-center`), `availability?`, `mediaType?` (`video` \| `photo` \| `all`), `tags?`, `limit?` (1–1000, Standard 100), `offset?` |
| `archive_list_segments` | Eine Seite passender Bewegungssegmente nach Ruhigkeit sortieren (nur Videos) | Filter wie `archive_list_clips`, `limit?` (Segmente, 1–1000, Standard 100), `offset?` |
| `archive_tag_clip` | Tags zu einer indexierten Aufnahme hinzufügen | `clipPath`, `tags` (nicht leeres Array von Zeichenketten) |
| `archive_untag_clip` | Tags von einer indexierten Aufnahme entfernen | `clipPath`, `tags` (nicht leeres Array von Zeichenketten) |
| `archive_analyze_sharpness` | Schärfe des gesamten Clips analysieren und Verlauf in SQLite speichern | `videoPath`, `mode?` (`sampled` \| `every-frame`), `analysisWidth?`, `minEdgeCoverage?`, `force?` |
| `archive_get_sharpness` | Gespeicherte Schärfeverläufe offline abfragen (begrenzt) oder als vollständiges NDJSON exportieren | `videoPath`, `mode?`, `startSec?`, `endSec?`, `limit?` (1–2000, Standard 200), `offset?`, `outPath?` |
| `clip_get_telemetry` | Telemetrie und Spurproben eines Videos oder DJI-Fotos sowie Shotsegmente (nur Videos) liefern | `videoPath`, `includeSamples?`, `maxSamples?` (1–2000, Standard 100) |
| `clip_extract_keyframes` | JPEG-Bilder, Telemetriedaten und optional Schärfewerte extrahieren | `videoPath`, `at?` (Zeichenkette oder Array) oder `range?` (`"start-end@step"` oder `{ startSec, endSec, stepSec }`), `maxWidth?`, `outDir?`, `sharpness?` |
| `clip_extract_contact_sheet` | Gekacheltes JPEG-Kontaktblatt mit optionalen Zeitstempeln, Kachelmetadaten und optionaler Kacheltelemetrie erzeugen | `videoPath`, `fromSec?`, `toSec?`, `cols?`, `rows?`, `tileWidth?`, `timestamps?`, `includeTelemetry?`, `outPath?` |
| `export_markers` | DaVinci-Resolve-CSV- oder FCPXML-Marker aus Zeitbereichen oder Archivfiltern schreiben | `outputPath`, `ranges?` oder `filters?` |
| `render_map_video` | Kartenvideos mit Flugspur rendern und optional Spuren exportieren | `inputs`, `outDir?`, `outSuffix?`, `width?`, `height?`, `style?`, `view?`/`camera?`, `zoom?`, `zoomOut?`, `introSec?` (veraltet), `outroSec?` (veraltet), `trailColor?`, `hud?`, `codec?`, `quality?`, `preset?`, `trackOut?`, `skipExisting?`, `recurse?` |

- **Fotos per MCP** — Übergib den Fotopfad in `videoPath` an `clip_get_telemetry`. Suche mit `mediaType: "photo"`. Lass dabei in `archive_list_clips` und `archive_list_flights` die Filter `segmentType` und `minSmoothness` weg. `archive_list_segments` erfordert Videos.
- **Ergebnisse** — Jeder erfolgreiche Aufruf liefert das vollständige Ergebnis als `structuredContent`. Der einzeilige Text fasst Einzelwerte und Arraylängen zusammen. `archive_scan`, `archive_list_clips`, `archive_list_flights`, `archive_find_at_point`, `archive_find_shots_at_point` und `archive_list_segments` lassen die Clipgeometrie `track` weg. Nutze `clip_get_telemetry` für Spurproben. Alle außer `archive_find_at_point` liefern `total` (alle Treffer), `count` (Einträge dieser Seite), `limit`, `offset` und `truncated` (weitere Einträge vorhanden). `archive_scan` liefert außerdem `statuses` mit der Anzahl gescannter Einträge je Status (`ok`, `no-telemetry`, `no-gps`, `error`).
- **Aufnahme-Tags** — Die Listenwerkzeuge des Archivs und `archive_find_shots_at_point` verlangen alle Zeichenketten in `tags` als exakte Tags ohne Beachtung der Großschreibung. Indexierte Clips enthalten ihr Array `tags`. Tag-Werkzeuge liefern nach der Änderung den aktuellen Stand `{ clipPath, tags }`.
- **Shots an einem Punkt (`archive_find_shots_at_point`)** — Prüft `--allow-root` vor der Zählung und Seiteneinteilung mit `limit`/`offset`, auch für Offlineclips unter einem erlaubten Pfad. Clips außerhalb erscheinen daher weder in `total` noch in `count` oder `truncated`. Jeder Eintrag in `shots` nutzt dieselben Felder und Einheiten wie [`drone-path archive shots-at`](#aufnahmebibliothek-abfragen) (`startSec`, `endSec`, `durationSec`, `motionType`, `smoothness`, `meanCenterDistancePct`, `framingStability`, `closestSampleTimeSec`, `availability`, `clipKey` und `clip` ohne `track`). Dieselben Grenzen der 1-Hz-Lochkameraschätzung und dasselbe Offlineverhalten gelten. Rufe beispielsweise `archive_find_shots_at_point` mit `{ "lat": 46.7554, "lon": 14.4532, "minDurationSec": 4, "minSmoothness": 0.8, "sortBy": "closest-to-center", "limit": 10, "offset": 0 }` auf und übergib dann `clip.path` und `closestSampleTimeSec` eines verfügbaren Treffers an `clip_extract_keyframes` (`at: [30]`), um das Bild zu prüfen.

Das Werkzeug `render_map_video` akzeptiert vorübergehend `introSec` und `outroSec` und ignoriert sie. Bei Verwendung nennt das Ergebnis im Array `warnings` jedes ignorierte Argument. Lasse beide weg, um Warnungen zu vermeiden. In einer künftigen Version führt ihre Verwendung nach der Entfernung zu einem Fehler.
