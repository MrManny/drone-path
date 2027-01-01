# Desktop-App

## Installation

Lade das Windows-Installationsprogramm, die portable Windows-Version oder das Linux-AppImage von [GitHub Releases](https://github.com/MrManny/drone-path/releases) herunter. Aus dem Projektverzeichnis startest du die App mit `npm run build && npm run app`.

## Menüleiste

| Menü | Befehle |
| --- | --- |
| **Datei** | **Öffnen…** (`Ctrl+O`), **Ordner öffnen…**, **Kartenvideo exportieren…**, **Telemetrie exportieren…**, **Beenden** |
| **Ansicht** | **Kartenlayout**, **Kartendarstellung…**, **Live-Telemetrie**, **App-Einstellungen…** |
| **Hilfe** | **Handbuch**, **Über Drone Path** |

Beide Exportbefehle und die drei Kartenmodi erfordern eine geöffnete Aufnahme mit GPS. Während eines Exports fragt **Beenden** nach einer Bestätigung. Siehe [Tastenkürzel der Menüleiste](keyboard-shortcuts.md#menüleiste).

## Arbeitsbereiche

Über die obere Leiste wechselst du zwischen drei Arbeitsbereichen:

- **Atlas** — durchsuche deine Aufnahmebibliothek, filtere nach Tags, Datum oder Dauer und finde Clips über **Zielpunkt-Shots** im [Archiv](archive.md).
- **Player** — sieh eine Aufnahme neben der synchronisierten 2D- oder 3D-Karte an, prüfe **Shots** und gestalte oder rendere Kartenvideos im **Map Studio**.
- **Teilen & Verbinden** — exportiere kombinierte Tracks oder eigenständige HTML-Karten mit Live-Kartenvorschau oder richte MCP-Verbindungen für KI-Assistenten ein.

Über **Ordner** rechts in der oberen Leiste (sichtbar, sobald mindestens ein Ordner überwacht wird) verwaltest du überwachte Ordner aus jedem Arbeitsbereich heraus.

## App-Sprache ändern

Wähle unter **Ansicht → App-Einstellungen…** eine **Sprache**. Die App übernimmt und speichert die Änderung sofort. **Systemsprache** verwendet die bevorzugte Sprache des Betriebssystems, sofern unterstützt, andernfalls Englisch. Das Offlinehandbuch folgt der gewählten Sprache.

## Aufnahme laden

Die App startet im [Archiv](archive.md) und durchsucht überwachte Ordner im Hintergrund erneut.

- **Ein MP4-Video ansehen** — Wähle **Datei öffnen…** in der Seitenleiste oder **Datei → Öffnen…** oder drücke `Ctrl+O`. Der Dialog öffnet sich im Ordner der letzten Aufnahme, sofern er noch verfügbar ist.
- **Bibliothek aufbauen** — Wähle in der leeren Seitenleiste **Ordner hinzufügen…** oder **Datei → Ordner öffnen…**, um einen Aufnahmeordner zu indexieren.

![Leeres Archiv mit den Aktionen Ordner hinzufügen und Datei öffnen](../../images/app-empty-workspace.jpg)

**Foto öffnen:** Wähle in [Atlas](archive.md) **Ordner hinzufügen…**, öffne **Filter → Fotos** und wähle ein JPEG. Der **Player** zeigt das Standbild und bei vorhandenen GPS-Daten die Position im Tab **Karte** sowie Höhe, Abmessungen und **Track exportieren** (GPX, GeoJSON, KML, KMZ) im Tab **Telemetrie**. Zeitleiste, Shots und Map Studio gibt es nur für Videos. Atlas kann DNG-Metadaten indexieren. Verwende zur Anzeige ein JPEG.

## Flug ansehen

Beim Öffnen einer Aufnahme wechselt die App in den **Player**, in dem die Drohne ihrer Flugspur auf derselben Zeitleiste folgt. Über **Zurück zum Atlas** in der Kopfzeile (oder **Atlas** oben) kehrst du jederzeit zur Flugbibliothek zurück.

### Layout wählen

Wähle das Layout über die Layout-Schaltfläche in der Seitenleiste (**Karte | Shots | Studio**) oder unter **Ansicht → Kartenlayout**. Deine Wahl gilt für alle Aufnahmen, bis du die App schließt.

- **Nebeneinander** zeigt die Karte neben dem Video in der Seitenleiste. Ziehe die Trennlinie oder fokussiere sie und drücke `Left`, `Right`, `Home` oder `End`, um die Breite anzupassen.
- **PiP** (Bild im Bild) legt die Karte als schwebendes Fenster über oder neben das Video. Ziehe den Verschiebegriff zum Bewegen, eine Kante oder Ecke zum Skalieren oder setze Position und Größe über die Zurücksetzen-Schaltfläche zurück.
- **Aus** verbirgt die Karte.

In beiden sichtbaren Layouts schweben die Bedienelemente direkt auf der Karte: **2D/3D** oben links, **Kameraansicht** (Augensymbol) oben rechts, **+** / **−** unten rechts in 2D und eine kompakte Telemetrie-Anzeige unten links. Der Maßstabsbalken zeigt die Entfernung auf der Karte.

Mit **Ansicht → Live-Telemetrie → Auf der Karte** erscheinen Kurs, Höhe und Tempo unter der Werkzeugleiste. Ein Strich kennzeichnet einen fehlenden Wert. Fehlen alle drei Werte oder ist die Live-Telemetrie ausgeschaltet, verschwindet die Zeile.

In beiden Layouts stehen die Quellenangaben und die Schaltfläche **Kartenquellen** in der Wiedergabeleiste unter dem Video. So bleibt die Karte frei. **Kartenquellen** öffnet die vollständigen Quellenangaben und Links für die aktiven 2D- oder 3D-Ebenen.

![Aufnahme und synchronisierte Flugkarte nebeneinander](../../images/app-review-split.jpg)

![Synchronisierte Flugkarte in einer Ecke des Videos](../../images/app-review-overlay.jpg)

### Eine Stelle in der Aufnahme finden

- **Nach Ort** — Bewege den Mauszeiger über die Spur auf der 2D-Karte, um die Wiedergabezeit zu sehen. Klicke, um dorthin zu springen. An Kreuzungen wählt die App den zeitlich nächsten Überflug zur aktuellen Position. Das funktioniert in beiden Layouts bei laufender und pausierter Wiedergabe.
- **Nach Manöver** — Bewege den Mauszeiger über ein beschriftetes Shotsegment oder fokussiere es, um Zeitraum, Bewegungsart, Ruhigkeit und Belichtungsstabilität zu prüfen. Klicke oder drücke `Enter`, um zum Anfang zu springen.
- **Nach Telemetrie** — Fahre über die Zeitleiste, um Zeit, Tempo und Höhe zu sehen, soweit verfügbar. Fokussiere den Regler für die Wiedergabeposition und verwende die Pfeiltasten zum Navigieren mit Tastatur und Screenreader. Bei Archivaufnahmen mit gespeicherter [Schärfeanalyse](cli.md#schärfeverläufe-analysieren-und-abfragen) erscheint zusätzlich die Spur **Schärfe**. Öffnest du eine Aufnahme über **Was wurde hier gefilmt?**, zeigt **Abstand zur Bildmitte** den Abstand des Zielpunkts von der Bildmitte im zeitlichen Verlauf. Wo keine Projektion möglich ist oder der Punkt außerhalb des Bilds liegt, bleiben Lücken. Bei Maus- oder Tastaturfokus siehst du die geschätzte 2D-Position und den Abstand. Die Spur folgt der Wiedergabeposition, dem Zoom, dem Bildlauf und der Spur **Schärfe**.

Wähle **Vergrößern** oder halte `Ctrl` gedrückt und scrolle über der Zeitleiste. Horizontales Scrollen oder Scrollen mit `Shift` verschiebt den sichtbaren Zeitraum, während die Wiedergabe weiterläuft. **An Aufnahme anpassen** zeigt wieder die ganze Zeitleiste.

Siehe alle [Tastenkürzel für die Wiedergabe](keyboard-shortcuts.md).

Die App schätzt Manöver anhand der Telemetrie.

| Manöver | Typischer Verlauf |
| --- | --- |
| **Start** | Die Drohne steigt kurz nach Beginn der Aufnahme schnell auf. |
| **Landung** | Die Drohne sinkt gegen Ende der Aufnahme schnell. |
| **Schwebeflug** | Position, Höhe und Kameraneigung ändern sich kaum. |
| **Gimbal-Enthüllung** | Die Kamera neigt sich nach oben oder unten, während die Drohne kaum beschleunigt oder abbremst. |
| **Kreisflug** | Die Drohne bewegt sich und dreht sich dabei mit mäßiger Geschwindigkeit. |
| **Gleitflug** | Tempo, Richtung und Höhe ändern sich kaum. |
| **Neupositionierung** | Die Bewegung entspricht keinem der anderen Muster. |

### Kameraansicht

Aktiviere **Kameraansicht** über das Augensymbol oben rechts auf der Karte. Die standardmäßig ausgeschaltete Funktion zeigt die Blickrichtung der Kamera in 2D und 3D in beiden Layouts. Die gedrückte Schaltfläche kennzeichnet die aktive Einblendung. Bewege den Mauszeiger darüber, um Details zur Schätzung zu sehen. Die Einstellung bleibt während der Sitzung beim Wechsel der Aufnahme oder zwischen **2D** und **3D** erhalten.

![Geschätztes Kamerasichtfeld in Blau auf der 2D-Karte neben der synchronisierten Aufnahme](../../images/app-review-camera-view.jpg)

> **Die Kameraansicht ist eine Schätzung.** Die 2D-Projektion auf den Boden geht von ebenem Gelände auf Starthöhe und einem typischen Weitwinkelobjektiv (75° × 50° Sichtfeld) aus. Hangneigung, Zoomobjektive und Sensorausschnitte verändern den tatsächlichen Bildausschnitt.

| Kamerainformation | 2D-Karte | 3D-Wiedergabe | Voraussetzung |
| --- | --- | --- | --- |
| **Geschätzte Kameraansicht** | Bodenfläche als Polygon und gestrichelte Sichtlinie | Gestrichelte Sichtlinie und offene Eckmarkierungen an der Drohne (Richtung und Neigung) | Eingebettete Gimbal-Daten liefern Gier- und Nickwinkel und eine aktuelle GPS-Position. 2D erfordert zusätzlich Abwärtsneigung und relative Höhe. |
| **Nur Richtung (Schätzung)** | Gestrichelte Sichtlinie und Richtungspfeil | Waagerechte gestrichelte Sichtlinie und offene Eckmarkierungen (nur Richtung) | Gierwinkel und GPS liegen vor. In 2D ist keine Bodenprojektion möglich (Blick zum Horizont oder nach oben oder fehlende Höhe), oder in 3D fehlt der Nickwinkel. |
| **Kameraansicht nicht verfügbar** | Einblendung ausgeblendet | Markierung ausgeblendet | Der Gierwinkel fehlt, etwa bei reinen `.SRT`-Daten, oder GPS- bzw. Gimbal-Daten fehlen länger als 3 Sekunden. |

Bei der [Punktsuche im Archiv](archive.md#punktsuche) hebt Maus- oder Tastaturfokus auf einem Shot den passenden Spurabschnitt auf der Archivkarte hervor. Bei einer Aufnahme mit **Kameraansicht** siehst du die geschätzte Bodenfläche. Die Markierung des Suchpunkts bleibt sichtbar und der Kartenausschnitt unverändert. Das gilt auch für zwischengespeicherte Daten von Offlineaufnahmen. Öffnest du einen verfügbaren Shot, springt die Wiedergabe pausiert zum Beginn des Überflugs. Die vergrößerte Zeitleiste hebt den Abschnitt mit etwas Kontext hervor. Auf der 2D-Karte erscheint eine Referenzmarkierung am Suchort. **Kameraansicht** behält ihren aktuellen Zustand.

### 3D-Flugwiedergabe

Wähle **3D**, um den Flug im Gelände zu sehen. Die Kamera folgt der Drohne bei der Wiedergabe und beim Navigieren. Ziehe mit der rechten Maustaste horizontal zum Umkreisen oder vertikal zum Neigen. Zoome mit dem Mausrad oder `+` / `-`. Beim Wechsel zwischen **2D** und **3D** bleiben Wiedergabe und **Kameraansicht** erhalten. Bei aktiver **Kameraansicht** bleibt die Richtungsmarkierung beim Umkreisen an der Drohne verankert.

> **Die Höhe ist geschätzt.** Die Wiedergabe beginnt an der ersten brauchbaren GPS-Position nahe dem Boden und übernimmt danach relative Höhenänderungen aus der Telemetrie. Verwende sie nicht zur Messung des Bodenabstands.

3D erfordert Internetzugang und WebGL2. Schlägt das Laden fehl, bleibt die 2D-Karte verfügbar. Die Geländedaten stammen von [Mapterhorn](https://mapterhorn.com/attribution/), die Bilder von [EOxCloudless 2016, CC BY 4.0](https://cloudless.eox.at/documentation/license). Die Abdeckung reicht bis etwa 85° nördlicher und südlicher Breite. Bei starker Vergrößerung können die Bilder mit rund 10 m Auflösung unscharf wirken.

#### Gebäude und Bäume

Aktiviere **Gebäude & Bäume** (standardmäßig aus), um den Flug im Verhältnis zu Bauwerken, Bäumen und Wäldern zu sehen. Die Kartendaten stammen von [OpenStreetMap](https://www.openstreetmap.org/copyright). Fehlt die Gebäudehöhe, schätzt die App 3 m pro Stockwerk oder 6 m bei unbekannter Stockwerkzahl. Bäume und Wälder ohne Höhenangabe erhalten unterschiedliche naturnahe Höhen.

- **Datenschutz** — Fehlt ein gespeichertes Ergebnis, übermittelt die Abfrage die Grenzen des Fluggebiets mit bis zu 500 m Rand. Ton und Bild der Aufnahme bleiben lokal. Die App fragt nacheinander [FOSSGIS](https://overpass-api.de/), [Private.coffee](https://overpass.private.coffee/#privacy-policy) und [VK Maps in Russland](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances) ab.
- **Verfügbarkeit** — Die App speichert bis zu acht erfolgreiche Abfragen für 24 Stunden. Ist das Gebiet zu groß oder schlägt die Abfrage fehl, funktioniert die Wiedergabe ohne Gebäude und Bäume weiter. Wähle **Gebäude & Bäume** erneut, um die Abfrage zu wiederholen.

![3D-Flug mit Baumgruppen neben dem Drohnenvideo](../../images/app-review-3d.jpg)

## Export

> **Verwende die Karte als Einblendung.** Der Export enthält nur die Karte. Lege das Kartenvideo in deinem Schnittprogramm als separate Ebene über die Originalaufnahme.

1. Wähle bei geöffneter Aufnahme im **Player** den Tab **Studio** in der Seitenleiste (oder **Datei → Kartenvideo exportieren…**), um **Map Studio** zu öffnen.
2. Wähle unter **Export** Größe, **Qualität / Codec** (H.264 oder H.265), **Ausgabeordner** und optional eine begleitende Flugspur.
3. Starte den Rendervorgang. Der Fortschritt erscheint direkt im Inspektor und nennt nach Abschluss die Ausgabedatei.

![Map-Studio-Inspektor im Exportbereich mit Größe, Qualität / Codec, Ausgabeordner und Render-Schaltfläche](../../images/app-export-form.jpg)

## Telemetrie exportieren

Mit **Datei → Telemetrie exportieren…** speicherst du Flugdaten ohne Videorendering. Je nach Aufnahme zeigt die Telemetrie Flugroute, Höhe, Ausrichtung von Drohne und Kamera sowie Kameraeinstellungen wie die Verschlusszeit.

Der Speicherdialog schlägt für Videos `<recording>.telemetry.json` im Exportordner vor (ohne Endung entsteht Telemetrie-JSON). Für Fotos mit GPS schlägt er `<recording>.gpx` vor und unterstützt GPX, GeoJSON, KML und KMZ (`.json` gibt es nur für Videos). Wähle danach **Im Ordner anzeigen**, um die Datei zu finden. Bei einem Fehler kannst du mit **Erneut versuchen** ein Ziel wählen und erneut speichern.

| Zweck | Format |
| --- | --- |
| Telemetrie Bild für Bild analysieren | `.json` mit einem Datensatz pro Bild der gesamten Aufnahme |
| Flugspur in ein Kartenprogramm importieren | `.gpx` (GPX), `.geojson` (GeoJSON) oder `.kml` / `.kmz` (KML / KMZ) |

Spurformate verwenden dekodierte GPS-Positionen, unterbrechen die Linie bei Telemetrielücken und geben verfügbare GPS-Höhen in Metern über dem mittleren Meeresspiegel an. Zeitstempel erscheinen nur bei verlässlicher UTC-Zeit. Aktuelle Quellen liefern sie nicht, daher zeigt KML Linien ohne Zeitbezug. Die Dateien entsprechen den [Formaten von `--track-out`](cli.md#flugspur-exportieren).

## Kartendarstellung

Öffne den Tab **Studio** in der Seitenleiste (oder **Ansicht → Kartendarstellung…**), um Karte und Export zu gestalten. Änderungen gelten sofort und bleiben nach einem Neustart erhalten.

- **Vorlagen** — Wähle eine gespeicherte Vorlage oder speichere dein aktuelles Karten- und HUD-Setup.
- **Basiskarte & Spurfarbe** — Wähle **Satellit** oder **Topografisch**, behalte die Standardspurfarbe bei, wähle ein Farbfeld oder gib unter **Benutzerdefiniert…** einen Hexwert wie `#e63946` oder `#e63946cc` ein.
- **Kamera & Zoom** — **Folgen** hält die Drohne in der Mitte, **Übersicht** zeigt die gesamte Route. **Automatischer Zoom** wählt eine passende Zoomstufe; schalte ihn aus, um die Stufe manuell zwischen 2 und 19 zu fixieren.
- **HUD** — Schalte **Kurs**, **Höhe** und **Tempo** für den Export ein und aus. Bei aktivem **Kurs** wählst du **Pfeil** (Standard) oder **Grad** (etwa `135°`). Über **Anzeigegröße** (**Klein**, **Mittel**, **Groß**) skalierst du die HUD-Chips unabhängig von Maßstab und Quellenangabe, und über **Position** verankerst du sie an einer von sechs Bildpositionen (oben/unten × links/mitte/rechts) mit Live-Vorschau und entsprechender Platzierung im Video-Overlay. Dunkle Spurfarben schalten die HUD-Chips für besseren Kontrast automatisch auf einen hellen Hintergrund mit dunkler Schrift um. Höhe und Tempo sind standardmäßig aus.

![Player mit geöffnetem Map-Studio-Inspektor für Vorlagen, Darstellung, Spurfarbe, HUD und Export](../../images/app-review-map-appearance.jpg)

### Live-Telemetrie und Zoom

- **Anzeigen** — **Ansicht → Live-Telemetrie** schaltet **Tempo** und **Höhe** bei der Wiedergabe unabhängig vom Export ein oder aus. Die Funktion ist standardmäßig aktiv. Die App speichert deine Wahl und zeigt nur die am aktuellen Bild verfügbaren Werte.
- **Tempo** — Wiedergabe und Export-HUD zeigen dieselbe horizontale GPS-Geschwindigkeit mit einer Nachkommastelle in Metern pro Sekunde. Die Anzeige aktualisiert sich etwa fünfmal pro Videosekunde. Beim Pausieren und Navigieren erscheint sofort der Wert des gewählten Bilds.
- **2D-Zoom** — Verwende die Schaltflächen `−` und `+` unten rechts auf der Karte oder die Tasten `-` und `+` in beiden Layouts. Jeder Schritt fixiert die Zoomstufe für Wiedergabe und Export. Aktiviere **Automatischer Zoom** erneut, um den Ausschnitt automatisch zu wählen. Auch das Öffnen einer Aufnahme aktiviert die Automatik wieder.
- **3D-Zoom** — `-` und `+` ändern die Wiedergabekamera unabhängig vom 2D- und Exportzoom.

![Live-Anzeigen für Tempo und Höhe neben den 2D-Zoomtasten](../../images/app-map-strip.jpg)

## Updates

Die installierte Windows-App und das Linux-AppImage laden [Updates](https://github.com/MrManny/drone-path/releases) im Hintergrund herunter. Danach erscheint im Archiv und bei der Wiedergabe die orange Schaltfläche **Update bereit** neben **Hilfe**. Öffne damit den Dialog und wähle **Jetzt neu starten** zur Installation oder **Später**, um weiterzuarbeiten. Dieselbe Schaltfläche öffnet den Dialog erneut. Auch beim normalen Beenden wird das Update installiert, selbst nach einem fehlgeschlagenen Neustart. Neue portable Windows-Versionen erhältst du über GitHub Releases.

## Hilfe

- **Hilfe → Handbuch** öffnet dieses Handbuch offline.
- **Hilfe → Über Drone Path** zeigt Version, MIT-Lizenz und Links zur Website und zum Repository.

Du hast einen Fehler gefunden oder eine Idee? Beschreibe im [GitHub-Issue-Tracker](https://github.com/MrManny/drone-path/issues), was passiert ist oder was du gern tun würdest.

## Hinweise

- Die App enthält ffmpeg und ffprobe. Mit den Schlüsseln `ffmpeg` und `ffprobe` in der Konfigurationsdatei legst du andere Programme fest. Bei Bedarf sucht die App in `PATH`.
- Die App lädt Kartenkacheln nach Bedarf und speichert sie zwischen. Siehe [Kartenkacheln und Quellenangaben](tiles-and-attribution.md).
- Die App verarbeitet jeweils eine Aufnahme. Für die Stapelverarbeitung nutze die Kommandozeile.
