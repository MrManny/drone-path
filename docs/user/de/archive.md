# Archiv

Im Archiv kannst du Ordner mit DJI-Drohnenaufnahmen indexieren, automatisch erkannte Flüge auf einer gemeinsamen Karte ansehen und Aufnahmen finden, bei denen die Drohne in der Nähe eines bestimmten Orts flog oder ihn filmte. Du kannst nach Flugdauer und GPS-Verfügbarkeit filtern und gemeinsame Flugspuren oder interaktive Karten exportieren.

## Überwachte Ordner hinzufügen, neu scannen und entfernen

Die App startet immer im Archiv. Wenn du noch keine Ordner überwachst, bietet die leere Seitenleiste **Ordner hinzufügen…** und **Datei öffnen…** an. Wähle zum Aufbau eines Archivs **Ordner hinzufügen…** oder in der [Menüleiste](desktop-app.md#menüleiste) **Datei → Ordner öffnen…** und dann einen Ordner mit Drohnenaufnahmen.

Die App merkt sich den Ordner und durchsucht ihn samt Unterordnern im Hintergrund. Sind beim Start bereits überwachte Ordner vorhanden, führt die App im Archiv automatisch einen neuen Hintergrundscan durch.

Klicke zum Verwalten der überwachten Ordner über der Archivliste auf **Ordner** oder öffne **Ansicht → App-Einstellungen…**. Mit **Neu scannen** neben **Ordner** aktualisierst du das Archiv direkt.

- **Ordner hinzufügen…** nimmt einen weiteren Ordner auf und durchsucht ihn.
- **Neu scannen** indexiert alle überwachten Ordner erneut. Unveränderte Aufnahmen und `.SRT`-Begleitdateien werden wiederverwendet, fehlgeschlagene Clips erneut geprüft und die Verfügbarkeit aktualisiert.
- **Scan abbrechen** in der Statusanzeige oder im Dialog **Ordner** stoppt den Scan. Bereits indexierte Clips bleiben erhalten.
- **Entfernen** beendet die Überwachung eines Ordners und löscht seine Einträge aus dem Index. Die Videodateien bleiben auf dem Datenträger.

Die Seitenleiste zeigt den Scanfortschritt laufend an. Der Index verwendet dieselbe benutzerspezifische SQLite-Datenbank wie `drone-path archive` (siehe [Räumliches Archiv](cli.md#räumliches-archiv)).

## Flüge durchsuchen

Die Seitenleiste gruppiert Vorschaubilder nach dem Startdatum jedes Flugs (UTC). Flüge ohne Aufnahmedatum stehen unter **Ohne Datum**. Mit **Älteste zuerst** oder **Neueste zuerst** über der Liste änderst du die Reihenfolge.

Gib unter **Dateinamen oder Tags suchen** einen Teil eines Dateinamens oder Tags ein. Die Liste und die Spuren auf der Karte zeigen dann nur noch Treffer. Die Suche ignoriert Groß- und Kleinschreibung und funktioniert zusammen mit den **Filtern**. Ein passender Clip genügt, damit der Flug erscheint. Klappe den Eintrag auf, um die Treffer zu sehen. Exporte berücksichtigen die aktiven Archivfilter.

Während der Eingabe schlägt das Suchfeld bis zu acht Tags mit der jeweiligen Anzahl an Aufnahmen vor. Zuerst erscheinen Tags, die mit deiner Eingabe beginnen, danach solche, die sie enthalten. Die Dateinamensuche läuft dabei weiter.

Klicke auf einen Vorschlag, um ihn als Tag-Filter zu übernehmen und das Suchfeld zu leeren. Mit **Up** oder **Down** markierst du einen Vorschlag, mit **Enter** wählst du ihn aus. **Esc** schließt die Vorschläge und behält den Text.

![Tags Harbor, Harbor approach und Old harbor mit Aufnahmezahlen in den Suchvorschlägen](../../images/app-archive-tag-suggestions.jpg)

Ein Flug mit nur einem Clip öffnet direkt die Wiedergabe. Klappe Flüge mit mehreren Clips auf, um einzelne Aufnahmen zu öffnen oder im Dateimanager anzuzeigen. Offlineclips bleiben sichtbar, lassen sich aber nicht öffnen. Wählst du eine Spur auf der Karte aus, klappt das Archiv den zugehörigen Flug auf und scrollt zum Clip, sofern der Flug in der Seitenleiste sichtbar ist.

Lasse den Mauszeiger auf einem Flugeintrag oder einer aufgeklappten Aufnahmezeile ruhen oder fokussiere den Eintrag mit der Tastatur. Die Vorschau zeigt acht Standbilder aus dem Clip. Sobald Mauszeiger oder Fokus den Eintrag verlassen, erscheint wieder das statische Vorschaubild. Bei Offlineaufnahmen sind gespeicherte Vorschauen verfügbar. Wenn das System Bewegungen reduziert, bleiben die Bilder statisch.

![Archivseitenleiste mit datierten Vorschaubildern neben der Satellitenkarte](../../images/app-archive-workspace.jpg)

## Aufnahme-Tags

Tags sind frei wählbare Bezeichnungen für indexierte Aufnahmen. Öffne den Editor über das Tag-Symbol einer Aufnahme. Klappe Flüge mit mehreren Aufnahmen zuerst auf. Gib unter **Tag hinzufügen** Text ein, um dieselben Vorschläge wie in der Archivsuche zu sehen. Wähle einen Vorschlag oder drücke ohne markierten Vorschlag **Enter**, um die Eingabe zu übernehmen. Trenne mehrere Tags durch Kommas. Mit **×** neben einem Tag entfernst du es.

![Der Tag-Editor schlägt Harbor approach vor](../../images/app-archive-tag-editor.jpg)

Flugeinträge zeigen die Tags ihrer Aufnahmen. Klicke auf ein Tag, um Aufnahmen mit genau diesem Tag zu finden. Wähle weitere Tags aus Suchvorschlägen oder Flugeinträgen, um nur Aufnahmen mit allen aktiven Tags zu finden. Die Suche nach Dateinamen oder Tags bleibt verfügbar. Klicke unter dem Suchfeld auf ein aktives Tag, um nur diesen Filter zu entfernen. Standardmäßig erscheinen Tags in einer Zeile. **+N weitere** blendet die übrigen ein, **Weniger anzeigen** kehrt zu einer Zeile zurück.

![Die Filter Harbor und Evening lassen nur die Aufnahme mit beiden Tags übrig](../../images/app-archive-tag-filters.jpg)

Die Seitenleiste, die [CLI-Befehle für Tags](cli.md#aufnahmen-mit-tags-versehen) und die [MCP-Werkzeuge](cli.md#mcp-server) nutzen dieselbe Archivdatenbank. Änderungen über CLI oder MCP erscheinen automatisch in der Seitenleiste. Tags ändern nur den Archivindex. Die Videodatei bleibt unverändert.

Trenne mehrere Tags durch Kommas. Leerraum am Anfang und Ende jedes Tags entfällt. Ein Tag muss 1 bis 64 druckbare Unicode-Codepunkte enthalten. Leerzeichen im Tag sind zulässig, Tabulatoren und Zeilenumbrüche nicht. Ein abschließendes Komma erzeugt ein leeres Tag. Deshalb sind sowohl `Castle,` als auch `Castle,,Ruins` ungültig. Das Archiv bewahrt die zuerst eingegebene Schreibweise. Der Vergleich verwendet Unicode-Kleinbuchstaben und behandelt kanonisch äquivalente Schreibweisen gleich.

Tags sind an Dateiname und Dateigröße gebunden, unabhängig von Ordner und Laufwerk. Beim erneuten Scan einer verschobenen Aufnahme bleiben sie erhalten, selbst wenn der frühere Archiveintrag entfernt wurde. Umbenennen löst die Zuordnung. Zwei Aufnahmen mit gleichem Dateinamen und gleicher Größe teilen sich die Tags.

## Aufnahmen aus dem Archiv öffnen

- Klicke auf eine verfügbare Aufnahme in der Liste, auf **In Prüfung öffnen** in der Kartenanzeige oder auf einen Treffer unter **Was wurde hier gefilmt?**. Die Wiedergabe öffnet die Aufnahme mit automatischem Zoom.
- Eine weitere Aufnahme ersetzt die aktuelle Wiedergabe. Der Archivkontext bleibt erhalten.

## Karte mit mehreren Flügen

Rechts zeichnet die App alle passenden GPS-Spuren in neutraler Farbe auf eine Canvas-Karte. Mauszeiger und Auswahl heben einzelne Spuren hervor. Während die Basiskartenkacheln laden, erscheint oben der Hinweis `Karte wird vorbereitet…`.

- **Gruppierung** — Bis einschließlich Zoomstufe `11` bilden nahe Aufnahmen nummerierte korallenfarbene Gruppen. Fahre über eine Gruppe, um die Anzahl der Aufnahmen zu sehen. Klicke zum Vergrößern, bis einzelne Spuren erscheinen.
- **Aufnahmebeginn** — Nach dem Auflösen einer Gruppe bleibt an der ersten GPS-Position jeder Aufnahme ein heller Kreis, auch bei sehr kurzen Spuren. Heller Ring und dunkler Rand heben sich vom Satellitenbild ab. Die erste aufgezeichnete Position muss nicht der Startort sein. Ohne GPS-Spur fehlt der Kreis. Überlappende Anfangspunkte behalten einen nummerierten Kreis. Klicke zum Vergrößern oder wähle eine Aufnahme, wenn Punkte zusammenfallen oder sich bei maximalem Zoom nicht trennen lassen.
- **Flug auf der Karte finden** — Bewege den Mauszeiger über einen Flugeintrag, um die sichtbare GPS-Spur hervorzuheben. Bei kurzen Spuren erscheint ein Punkt an der ersten sichtbaren GPS-Position, auch über einer Gruppe. Verlässt der Mauszeiger den Eintrag, verschwindet die Hervorhebung. Kartenausschnitt und Zoom bleiben gleich.
- **Auswahl und Anzeige** — Zeige oder klicke auf eine Spur oder ihren Anfangskreis. Die App hebt sie hervor und zeigt unten links Dateiname, Flugnummer, Entfernung und Dauer. Für einen ausgewählten verfügbaren Clip erscheint **In Prüfung öffnen**. Anfangskreise lassen sich per Tastatur fokussieren und mit `Enter` oder `Space` aktivieren. Der ausgewählte Anfang hat eine größere korallenfarbene Mitte, Offlineaufnahmen einen gestrichelten Ring.
- **Kartenstil und Navigation** — Wechsle oben links zwischen **Satellit** und **Topografisch**. Die Einstellung gilt auch für die [Kartendarstellung](desktop-app.md#kartendarstellung) bei der Wiedergabe. Mit **Alle zeigen**, `+` und `−` unten rechts zeigst du alle passenden Spuren oder änderst die Zoomstufe. Siehe [Kartenkacheln und Quellenangaben](tiles-and-attribution.md).

![Kompaktes Archiv mit Suchaufforderung und Abbrechen](../../images/app-archive-compact.jpg)

*Bei der Mindestgröße von 1024 × 600 Pixeln rückt die Suchaufforderung unter die oberen Kartensteuerelemente.*

## Punktsuche

Mit **Was wurde hier gefilmt?** findest du alle Aufnahmen, bei denen die Drohne nahe einer Koordinate flog oder die Kamera auf diesen Ort gerichtet war.

1. Klicke rechts oben auf der Karte auf **Was wurde hier gefilmt?**.
2. Klicke bei **Punkt auf der Karte auswählen** auf einen Ort. Mit **Abbrechen** verlässt du den Suchmodus.

Drücke auf **Was wurde hier gefilmt?** die Taste `Enter`, um die Suche zu starten und die Karte zu fokussieren. Richte das Fadenkreuz mit den Pfeiltasten auf den Ort (Zoom mit `+` / `-`) und drücke `Enter`. Vor dem Suchen beendet `Esc` den Suchmodus.

Auch ein Klick auf eine Flugspur sucht an dieser Stelle.

Der Bereich **Was wurde hier gefilmt?** erscheint unten auf der Karte. Die Archivseitenleiste bleibt sichtbar. Für den gewählten Ort stehen zwei Registerkarten bereit.

- **Aufnahmen** öffnet sich zuerst. Treffer beruhen auf der **Kameraansicht** (`0 m`) oder einer nahen **Spur** innerhalb eines zoomabhängigen Radius von `50 m` bis `500 m`. Der geringste Abstand steht zuerst.
- **Shots** zeigt zusammenhängende Überflüge, bei denen die Kamera den Ort erfasst, als horizontale Reihe von Vorschaubildern. Wenn möglich zeigt das Bild den Ort möglichst nahe der Bildmitte. Barrierefrei abrufbare Details umfassen Dateiname, Zeitraum, Dauer, Bewegungsart, Ruhigkeit, geschätzten mittleren Abstand zur Bildmitte und Bildstabilität. Filtere nach **Mindestdauer**, **Bewegung** und **Ruhigkeit**. Sortiere nach **Dauer**, **Ruhigkeit** oder **Nächste zur Mitte**. Fehlen Projektionsdaten, etwa bei älteren Offlineeinträgen, erscheint **Kameradaten fehlen**. **Offline**-Shots bleiben für die Kartenvorschau fokussierbar und erklären, warum die Wiedergabe nicht verfügbar ist.

Zeige auf einen Shot oder fokussiere ihn, um den zugehörigen Spurabschnitt ohne Verschieben der Karte hervorzuheben. Unter **Aufnahmen** siehst du bei einem Treffer der **Kameraansicht** die geschätzte Bodenfläche. Öffne einen verfügbaren Shot per Klick oder Tastatur. Die Wiedergabe pausiert am Anfang des Überflugs. Die vergrößerte Zeitleiste hebt den Abschnitt hervor und die Referenzmarkierung bleibt auf der Karte. Mit `Esc` oder **Schließen** schließt du den Bereich.

![Punktsuche mit Aufnahmen am gewählten Ort über der Satellitenkarte](../../images/app-archive-point-search.jpg)

*Unter **Was wurde hier gefilmt?** erscheinen sortierte Treffer für **Shots** und **Aufnahmen** am gewählten Ort.*

## Aufnahmen filtern

Klicke über der Aufnahmeliste auf **Filter**, um die Steuerelemente ein- oder auszublenden. Sie bleiben beim Scrollen sichtbar. Die Schaltfläche zeigt die Anzahl aktiver Filter. Liste und Karte zeigen dieselben passenden Flüge.

| Filter | Wirkung |
| --- | --- |
| **Flugdauer** | Stelle mit den beiden Griffen die kürzeste und längste Gesamtdauer eines Flugs ein. Alle Clips zählen mit, beide Grenzwerte sind eingeschlossen. |
| **Zeitraum** | Grenze das Aufnahmedatum optional mit **Von** und **Bis** ein. Beide UTC-Kalendertage zählen mit. |
| **Ort oder Ordner** | Gib einen Ordner- oder Pfadteil oder Koordinaten als `lat, lon` ein. Für Koordinaten gilt ein Radius von `5 km`. |
| **Nur im aktuellen Kartenausschnitt** | Beim Verschieben und Zoomen bleiben nur Flüge in der Liste, die den aktuellen Kartenausschnitt schneiden. |
| **GPS** | **Beliebig** zeigt alle Flüge, **Ja** solche mit GPS-Positionen in mindestens einem Clip, **Nein** solche ohne GPS-Positionen. |

Ein Flug muss alle aktiven Filter erfüllen.

**Alle löschen** im Filterbereich oder neben **Filter** setzt alle Suchen und Filter zurück. Liste und Karte zeigen wieder die gesamte Bibliothek. Die zusätzliche Schaltfläche erscheint, sobald eine Suche oder ein Filter aktiv ist.

## Vorschaubilder, Dateimanager und Archivexport

Jeder Flugeintrag zeigt ein Vorschaubild, den ersten Dateinamen, Aufnahmedatum, Gesamtdauer, Streckenlänge und GPS-Statussymbol. Ohne GPS entfällt die Streckenlänge. Zeige auf den Dateinamen oder fokussiere den Eintrag, um den vollständigen Namen zu sehen. **Esc** schließt den Hinweis. Fehlt das Vorschaubild, erscheint ein Filmsymbol.

Klappe einen Flug mit mehreren Clips auf, um einzelne Dateinamen, Laufzeiten, Streckenlängen und Statusanzeigen zu sehen. **Im Ordner anzeigen** markiert einen verfügbaren Clip im Dateimanager.

Wähle für einen einzelnen Flug den Flug auf der Karte aus und öffne neben **In Prüfung öffnen** das Menü **Export**.

- **Flugtrack…** öffnet **Flug exportieren** nur für diesen Flug. Das funktioniert auch offline, da die Spur aus dem Archivindex stammt.
- **Kartenvideo…** öffnet **Kartenvideo exportieren** zum Rendern von Karte und Spur direkt aus dem Archiv. Bei mehreren Aufnahmen wählst du zuerst die gewünschte aus. Offline- oder unlesbare Aufnahmen sind deaktiviert. Maus- oder Tastaturfokus zeigt den Grund.

Ohne GPS-Flugdaten sind beide Einträge und die Schaltfläche **Export** deaktiviert. Der Hinweis lautet *Keine GPS-Flugdaten*.

Klicke über der Liste auf das Downloadsymbol **Archiv exportieren…**, um **Archiv exportieren** zu öffnen. Bei aktiver Datei- oder Tag-Suche oder aktiven Filtern heißt die Schaltfläche **Gefilterte Aufnahmen exportieren…** und der Export berücksichtigt die Auswahl.

- **Format** — Wähle GPX (`.gpx`), GeoJSON (`.geojson`), KML (`.kml`), KMZ (`.kmz`) oder eine interaktive HTML-Karte (`.html`).
- **Startbereich unkenntlich machen** — Entfernt Geometrie im angegebenen positiven Radius in Metern (Standard `500 m`) um die erste und letzte indexierte GPS-Position jedes exportierten Flugs. HTML-Karten lassen dabei auch Kamerasichtflächen und Clipbeschriftungen weg.
- **HTML-Kartenoptionen** — Bei einer interaktiven HTML-Karte kannst du die Kameraansicht einbeziehen (bei verborgenem Startbereich deaktiviert) und mit **Offline-Karte (ohne Online-Basiskarten)** externe Kachelanfragen verhindern.

Nach der Zielwahl zeigt ein Balken den Fortschritt. Der Dialog bleibt bis zum Abschluss offen. Wähle anschließend **Im Ordner anzeigen** für den Speicherort oder **Schließen**. Weitere Angaben zu Formaten und Datenschutz findest du unter [Aufnahmebibliothek exportieren](cli.md#aufnahmebibliothek-exportieren).

## Offlinelaufwerke und fehlende Aufnahmen

Wenn ein externes Laufwerk oder eine SD-Karte mit überwachtem Ordner getrennt ist oder indexierte Aufnahmen verschoben oder gelöscht wurden, gilt Folgendes.

- Fehlende Aufnahmen bleiben als **Offline** im Archiv, erscheinen als gestrichelte Spuren und bleiben über **Was wurde hier gefilmt?** auffindbar.
- Überwachte Ordner mit fehlenden oder unerreichbaren Dateien tragen die Kennzeichnung **Offline**. Beim Aufklappen erscheint der Ordnername gedimmt.
- Öffnen und **Im Ordner anzeigen** bleiben deaktiviert, bis du das Laufwerk wieder anschließt und **Neu scannen** wählst.

Für dauerhaft gelöschte oder verschobene Dateien öffne **Ordner**, wähle **Offline-Einträge entfernen…** und bestätige den Vorgang. Die App entfernt nur zwischengespeicherte Flugspuren und Telemetriestatistiken der Offlineaufnahmen aus der Archivdatenbank. Videodateien bleiben unangetastet.

## Tastaturnavigation

Unter [Tastenkürzel](keyboard-shortcuts.md#archiv) erfährst du, wie du mit `Up` und `Down` durch die Liste navigierst, die Griffe des Dauerfilters verstellst und die Punktsuche mit `Esc` schließt.
