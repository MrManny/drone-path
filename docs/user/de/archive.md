# Archiv

Im Archiv kannst du Ordner mit DJI-Drohnenaufnahmen indexieren, automatisch erkannte Flüge auf einer gemeinsamen Karte ansehen und Aufnahmen finden, bei denen die Drohne in der Nähe eines bestimmten Orts flog oder ihn filmte. Du kannst nach Flugdauer und GPS-Verfügbarkeit filtern und gemeinsame Flugspuren oder interaktive Karten exportieren.

## Überwachte Ordner hinzufügen, neu scannen und entfernen

Die App startet immer im Archiv. Wenn du noch keine Ordner überwachst, bietet die leere Seitenleiste **Ordner hinzufügen…** und **Datei öffnen…** an. Wähle zum Aufbau eines Archivs **Ordner hinzufügen…** oder in der [Menüleiste](desktop-app.md#menüleiste) **Datei → Ordner öffnen…** und dann einen Ordner mit Drohnenaufnahmen.

Die App merkt sich den Ordner und durchsucht ihn samt Unterordnern im Hintergrund. Sind beim Start bereits überwachte Ordner vorhanden, führt die App im Archiv automatisch einen neuen Hintergrundscan durch.

Ein Ordner darf MP4-Videos und DJI-Fotos (`.jpg`, `.jpeg`, `.dng`) enthalten. Atlas liest die Fotokoordinaten zuerst aus den eingebetteten DJI-XMP-Daten, ersatzweise aus den EXIF-GPS-Daten. Fotos benötigen keine `.SRT`-Datei.

Klicke zum Verwalten der überwachten Ordner rechts in der oberen Leiste auf **Ordner** oder öffne **Ansicht → App-Einstellungen…**:

- **Ordner hinzufügen…** nimmt einen weiteren Ordner auf und durchsucht ihn.
- **Neu scannen** indexiert alle überwachten Ordner erneut. Unveränderte Aufnahmen und `.SRT`-Begleitdateien werden wiederverwendet, fehlgeschlagene Clips erneut geprüft und die Verfügbarkeit aktualisiert.
- **Scan abbrechen** in der Statusanzeige oder im Dialog **Ordner** stoppt den Scan. Bereits indexierte Clips bleiben erhalten.
- **Entfernen** beendet die Überwachung eines Ordners und löscht seine Einträge aus dem Index. Die Originaldateien bleiben auf dem Datenträger.

Die Seitenleiste zeigt den Scanfortschritt laufend an. Der Index verwendet dieselbe benutzerspezifische SQLite-Datenbank wie `drone-path archive` (siehe [Räumliches Archiv](cli.md#räumliches-archiv)).

## Flüge durchsuchen

Atlas synchronisiert die Flugliste standardmäßig mit dem aktuellen Kartenausschnitt (`N im Ausschnitt · Alle anzeigen`). Klicke auf **Alle anzeigen**, um die gesamte Bibliothek unabhängig von der Karte zu sehen, oder auf **Nur Karte**, um wieder mit dem Kartenausschnitt zu synchronisieren. Atlas kann Fotos und Videos desselben Orts mit ähnlicher Aufnahmezeit zu einem Flug zusammenfassen. Klappe den Flug auf, um seine Aufnahmen zu sehen, und ändere über das Sortiermenü (**Neueste**, **Älteste**, **Längste**, **Name**) die Reihenfolge.

Gib unter **Flüge, Tags, Daten suchen…** einen Teil eines Dateinamens oder Tags ein. Die Liste und die Spuren auf der Karte zeigen dann nur noch Treffer. Die Suche ignoriert Groß- und Kleinschreibung und funktioniert zusammen mit den **Filtern**. Ein passender Clip genügt, damit der Flug erscheint. Klappe den Eintrag auf, um die Treffer zu sehen. Exporte berücksichtigen die aktiven Archivfilter.

Während der Eingabe schlägt das Suchfeld bis zu acht Tags mit der jeweiligen Anzahl an Aufnahmen vor. Zuerst erscheinen Tags, die mit deiner Eingabe beginnen, danach solche, die sie enthalten. Die Dateinamensuche läuft dabei weiter.

Klicke auf einen Vorschlag, um ihn als Tag-Filter zu übernehmen und das Suchfeld zu leeren. Mit **Up** oder **Down** markierst du einen Vorschlag, mit **Enter** wählst du ihn aus. **Esc** schließt die Vorschläge und behält den Text.

![Tags Hill, Hills und Foothill mit Aufnahmezahlen in den Suchvorschlägen](../../images/app-archive-tag-suggestions.jpg)

Ein Flug mit nur einem Clip öffnet direkt die Wiedergabe. Klappe Flüge mit mehreren Clips auf, um einzelne Aufnahmen zu öffnen oder im Dateimanager anzuzeigen. Offlineclips bleiben sichtbar, lassen sich aber nicht öffnen. Wählst du eine Spur auf der Karte aus, klappt das Archiv den zugehörigen Flug auf und scrollt zum Clip, sofern der Flug in der Seitenleiste sichtbar ist.

Ein Foto mit GPS-Daten erscheint als Pin statt als Flugspur. Zoome hinein, um Gruppen aufzulösen und einzelne Vorschaubilder zu sehen. Fotos ohne GPS-Daten haben keinen Pin.

![Atlas mit drei Fotos, zwei Videos und Foto-Pins auf der Satellitenkarte](../../images/app-archive-workspace.jpg)

## Aufnahme-Tags

Tags sind frei wählbare Bezeichnungen für indexierte Aufnahmen. Öffne das Menü **⋯** eines Flugs, auch per Rechtsklick auf den Flug, und wähle **Tags bearbeiten**. Klappe Flüge mit mehreren Aufnahmen stattdessen auf und wähle das Tag-Symbol neben einer Aufnahme. Gib unter **Tag hinzufügen** Text ein, um dieselben Vorschläge wie in der Archivsuche zu sehen. Wähle einen Vorschlag oder drücke ohne markierten Vorschlag **Enter**, um die Eingabe zu übernehmen. Trenne mehrere Tags durch Kommas. Mit **×** neben einem Tag entfernst du es.

![Der Tag-Editor schlägt Hills vor](../../images/app-archive-tag-editor.jpg)

Flugeinträge zeigen die Tags ihrer Aufnahmen. Klicke auf ein Tag, um Aufnahmen mit genau diesem Tag zu finden. Wähle weitere Tags aus Suchvorschlägen oder Flugeinträgen, um nur Aufnahmen mit allen aktiven Tags zu finden. Die Suche nach Dateinamen oder Tags bleibt verfügbar. Klicke unter dem Suchfeld auf ein aktives Tag, um nur diesen Filter zu entfernen. Standardmäßig erscheinen Tags in einer Zeile. **+N weitere** blendet die übrigen ein, **Weniger anzeigen** kehrt zu einer Zeile zurück.

![Die Filter Hill und Evening lassen nur die Aufnahme mit beiden Tags übrig](../../images/app-archive-tag-filters.jpg)

Die Seitenleiste, die [CLI-Befehle für Tags](cli.md#aufnahmen-mit-tags-versehen) und die [MCP-Werkzeuge](cli.md#mcp-server) nutzen dieselbe Archivdatenbank. Änderungen über CLI oder MCP erscheinen automatisch in der Seitenleiste. Tags ändern nur den Archivindex. Die Originaldatei bleibt unverändert.

Trenne mehrere Tags durch Kommas. Leerraum am Anfang und Ende jedes Tags entfällt. Ein Tag muss 1 bis 64 druckbare Unicode-Codepunkte enthalten. Leerzeichen im Tag sind zulässig, Tabulatoren und Zeilenumbrüche nicht. Ein abschließendes Komma erzeugt ein leeres Tag. Deshalb sind sowohl `Castle,` als auch `Castle,,Ruins` ungültig. Das Archiv bewahrt die zuerst eingegebene Schreibweise. Der Vergleich verwendet Unicode-Kleinbuchstaben und behandelt kanonisch äquivalente Schreibweisen gleich.

Tags sind an Dateiname und Dateigröße gebunden, unabhängig von Ordner und Laufwerk. Beim erneuten Scan einer verschobenen Aufnahme bleiben sie erhalten, selbst wenn der frühere Archiveintrag entfernt wurde. Umbenennen löst die Zuordnung. Zwei Aufnahmen mit gleichem Dateinamen und gleicher Größe teilen sich die Tags.

## Aufnahmen aus dem Archiv öffnen

- Klicke auf eine verfügbare Aufnahme in der Liste, auf **Öffnen** in der Kartenanzeige oder auf einen Treffer unter **Zielpunkt-Shots**. Die Wiedergabe öffnet die Aufnahme mit automatischem Zoom.
- Eine weitere Aufnahme ersetzt die aktuelle Wiedergabe. Der Archivkontext bleibt erhalten.

## Karte mit mehreren Flügen

Rechts zeichnet die App alle passenden GPS-Spuren in neutraler Farbe auf eine Canvas-Karte. Mauszeiger und Auswahl heben einzelne Spuren hervor. Während die Basiskartenkacheln laden, erscheint oben der Hinweis `Karte wird vorbereitet…`.

- **Gruppierung** — Bis einschließlich Zoomstufe `11` bilden nahe Aufnahmen nummerierte korallenfarbene Gruppen. Fahre über eine Gruppe, um die Anzahl der Aufnahmen zu sehen. Klicke zum Vergrößern, bis einzelne Spuren erscheinen.
- **Aufnahmebeginn** — Nach dem Auflösen einer Gruppe bleibt an der ersten GPS-Position jeder Aufnahme ein heller Kreis, auch bei sehr kurzen Spuren. Heller Ring und dunkler Rand heben sich vom Satellitenbild ab. Die erste aufgezeichnete Position muss nicht der Startort sein. Ohne GPS-Spur fehlt der Kreis. Überlappende Anfangspunkte behalten einen nummerierten Kreis. Klicke zum Vergrößern oder wähle eine Aufnahme, wenn Punkte zusammenfallen oder sich bei maximalem Zoom nicht trennen lassen.
- **Flug auf der Karte finden** — Bewege den Mauszeiger über einen Flugeintrag, um die sichtbare GPS-Spur hervorzuheben. Bei kurzen Spuren erscheint ein Punkt an der ersten sichtbaren GPS-Position, auch über einer Gruppe. Verlässt der Mauszeiger den Eintrag, verschwindet die Hervorhebung. Kartenausschnitt und Zoom bleiben gleich.
- **Auswahl und Anzeige** — Zeige oder klicke auf eine Spur oder ihren Anfangskreis. Die App hebt sie hervor und zeigt unten links Dateiname, Flugnummer, Entfernung und Dauer, darüber eine einklappbare Vorschau sowie die geteilte Schaltfläche **Öffnen** (zum Öffnen oder Exportieren) für verfügbare Clips. Anfangskreise lassen sich per Tastatur fokussieren und mit `Enter` oder `Space` aktivieren. Der ausgewählte Anfang hat eine größere korallenfarbene Mitte, Offlineaufnahmen einen gestrichelten Ring.
- **Kartenstil und Navigation** — Wechsle oben links zwischen **Satellit** und **Topografisch**. Die Einstellung gilt auch für die [Kartendarstellung](desktop-app.md#kartendarstellung) bei der Wiedergabe. Mit `+` und `−` unten rechts änderst du die Zoomstufe. Siehe [Kartenkacheln und Quellenangaben](tiles-and-attribution.md).

![Atlas mit aktivem Fotofilter und drei Vorschaubildern](../../images/app-archive-compact.jpg)

*Bei kompakten Fenstergrößen bleiben Atlas-Leiste und Satellitenkarte mit Suche, Filtern und Kartensteuerung nebeneinander.*

## Punktsuche

Mit **Zielpunkt-Shots** findest du alle Aufnahmen, bei denen die Kamera auf einen gewählten Ort gerichtet war (oder die Drohne in der Nähe vorbeiflog):

1. Klicke auf eine beliebige freie Stelle der Karte, um einen orangefarbenen Koordinaten-Pin zu setzen und den Bereich **Zielpunkt-Shots** in der Seitenleiste zu öffnen.
2. Über **Kamerasichtkegel** rechts oben auf der Karte blendest du die geschätzten Sichtflächen ein oder aus.

Ein Foto-Pin markiert die Position der Drohne, nicht das Motiv. Um Fotos eines Zielpunkts zu finden, braucht Atlas Höhen- und Gimbaldaten, aus denen sich das Sichtfeld schätzen lässt.

Per Tastatur fokussierst du die Karte, verschiebst sie mit den Pfeiltasten (Zoom mit `+` / `-`) und drückst `Enter`, um den Punkt unter dem Fadenkreuz zu markieren. Klicke auf **← Flüge** oder **Pin entfernen** (oder drücke `Esc`), um den Pin zu entfernen und zur Flugliste zurückzukehren.

Die Leiste **Zielpunkt-Shots** listet zusammenhängende Kamerablick-Passagen als Vorschaubildkarten mit Dateiname, Zeitraum, Dauer, Bewegungsart, Abstand zur Bildmitte und Ruhigkeit. Sortiere nach **Zentriert**, **Ruhigste** oder **Längste**. Wenn keine direkte Kamerablick-Passage den Punkt erfasst hat, lassen sich nahe Clips im Umkreis von `250 m` über **Nahe Clips anzeigen** einblenden.

Zeige auf einen Shot oder fokussiere ihn, um den zugehörigen Spurabschnitt und die geschätzte Bodenfläche auf der Karte hervorzuheben. Klicke auf einen verfügbaren Video-Shot (oder aktiviere ihn per Tastatur), um die Aufnahme im **Player** pausiert am Beginn der Passage zu öffnen.

![Atlas-Leiste Zielpunkt-Shots mit fünf sortierten Kamerablick-Passagen neben der Satellitenkarte mit Koordinaten-Pin und orangefarbenem Sichtfeld](../../images/app-archive-point-search.jpg)

*Zielpunkt-Shots: Ein Klick auf die Atlas-Karte sortiert alle Kamerablick-Passagen für diese Koordinate und hebt das geschätzte Sichtfeld auf der Karte hervor.*

## Aufnahmen filtern

Klicke auf die Schaltfläche **Filter** neben dem Suchfeld, um das Filtermenü zu öffnen. Die Schaltfläche zeigt nur dann eine Anzahl an, wenn Filter aktiv sind; aktive Filter erscheinen als entfernbare Chips unter dem Suchfeld. Liste und Karte zeigen dieselben passenden Flüge.

| Filter | Wirkung |
| --- | --- |
| **Verfügbarkeit** | Wähle **Alle**, **Online** oder **Offline**, um nach erreichbaren oder getrennten Dateien zu filtern. |
| **Medientyp** | Wähle **Alle**, **Videos** oder **Fotos**, um Liste und Karte nach Medientyp einzugrenzen. |
| **Zeitraum** | Grenze das Aufnahmedatum optional mit **Von** und **Bis** ein. Beide UTC-Kalendertage zählen mit. |
| **Aufnahmeart** | Zeigt nur Flüge mit einer bestimmten Bewegungsart. |
| **Ordner** | Beschränkt die Ergebnisse auf einen überwachten Ordner. |
| **GPS** | **Beliebig** zeigt alle Flüge, **Ja** solche mit GPS-Positionen in mindestens einem Clip, **Nein** solche ohne GPS-Positionen. |
| **Ort oder Ordner** | Gib einen Ordner- oder Pfadteil oder Koordinaten als `lat, lon` ein. Für Koordinaten gilt ein Radius von `5 km`. |

Ein Flug muss alle aktiven Filter erfüllen.

Klicke auf einen Filter-Chip, um nur diesen Filter zu entfernen, oder wähle **Alle löschen** im Filtermenü bzw. neben den aktiven Chips, um alle Suchen und Filter zurückzusetzen und wieder die gesamte Bibliothek anzuzeigen.

## Vorschaubilder, Dateimanager und Archivexport

Flugeinträge zeigen ein Vorschaubild (mit Videodauer oder Foto-Symbol), den Flug- oder Dateinamen, das Datum und die Tags. Ziehe die Trennlinie zwischen Seitenleiste und Karte, um die Breite anzupassen (Doppelklick zum Zurücksetzen). Über **⋯ → Flug umbenennen** kannst du den Namen ändern, ohne die Dateinamen zu ändern.

Beim Spurexport erscheinen Fotos mit GPS-Daten als GPX-Wegpunkte oder GeoJSON-/KML-Punkte statt als Linien. Wähle auf der interaktiven HTML-Karte einen Fotomarker aus, um verfügbare Angaben wie Höhe und Gimbalwinkel zu sehen. **Kartenvideo…** erfordert ein Video.

Klappe einen Flug mit mehreren Clips auf, um einzelne Dateinamen, Laufzeiten, Streckenlängen und Statusanzeigen zu sehen. **Im Ordner anzeigen** markiert einen verfügbaren Clip im Dateimanager.

Wähle für einen einzelnen Flug den Flug auf der Karte aus und öffne das Exportmenü über den Pfeil an **Öffnen** (bei Offlineaufnahmen über **Export**):

- **Flugtrack…** öffnet **Flug exportieren** nur für diesen Flug. Das funktioniert auch offline, da die Spur aus dem Archivindex stammt.
- **Kartenvideo…** öffnet **Kartenvideo exportieren** zum Rendern von Karte und Spur direkt aus dem Archiv. Bei mehreren Aufnahmen wählst du zuerst die gewünschte aus. Offline- oder unlesbare Aufnahmen sind deaktiviert. Maus- oder Tastaturfokus zeigt den Grund.

Ohne GPS-Flugdaten sind beide Einträge und die Schaltfläche **Export** deaktiviert. Der Hinweis lautet *Keine GPS-Flugdaten*.

Für Exporte mehrerer Flüge oder des gesamten Archivs wechsle oben zu **Teilen & Verbinden** (**Kombinierte Tracks exportieren**). Wähle den Umfang (alle Flüge, aktueller Atlas-Filter, nach Tag oder ausgewählte Flüge), prüfe die ausgewählten Flüge live auf der Karte und exportiere als GPX, GeoJSON, KML, KMZ oder interaktive HTML-Karte (`.html`). Weitere Angaben zu Formaten findest du unter [Aufnahmebibliothek exportieren](cli.md#aufnahmebibliothek-exportieren).

## Offlinelaufwerke und fehlende Aufnahmen

Wenn ein externes Laufwerk oder eine SD-Karte mit überwachtem Ordner getrennt ist oder indexierte Aufnahmen verschoben oder gelöscht wurden, gilt Folgendes.

- Fehlende Aufnahmen bleiben als **Offline** im Archiv, erscheinen als gestrichelte Spuren und bleiben über **Zielpunkt-Shots** auffindbar.
- Überwachte Ordner mit fehlenden oder unerreichbaren Dateien tragen die Kennzeichnung **Offline**. Beim Aufklappen erscheint der Ordnername gedimmt.
- Öffnen und **Im Ordner anzeigen** bleiben deaktiviert, bis du das Laufwerk wieder anschließt und **Neu scannen** wählst.

Für dauerhaft gelöschte oder verschobene Dateien öffne **Ordner**, wähle **Offline-Einträge entfernen…** und bestätige den Vorgang. Die App entfernt nur zwischengespeicherte Flugspuren und Telemetriestatistiken der Offlineaufnahmen aus der Archivdatenbank. Originaldateien bleiben unangetastet.

## Tastaturnavigation

Unter [Tastenkürzel](keyboard-shortcuts.md#archiv) erfährst du, wie du mit `Up` und `Down` durch die Liste navigierst, die Griffe des Dauerfilters verstellst und die Punktsuche mit `Esc` schließt.
