# Kartenkacheln und Quellenangaben

## Quellen

- `satellite` verwendet Esri World Imagery mit dem Hinweis *Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community*. Es gelten die Nutzungsbeschränkungen von Esri.
- `topo` verwendet OpenTopoMap mit dem Hinweis *© OpenStreetMap contributors, SRTM | Style: © OpenTopoMap (CC-BY-SA)*.

## Abruf und Zwischenspeicherung

Jedes exportierte Kartenbild enthält die Quellenangaben. Bei der Wiedergabe in der Desktop-App findest du die Angaben zu aktiven Ebenen und die Schaltfläche **Kartenquellen** in der Wiedergabeleiste unter dem Video. Drone Path ruft Kacheln mit etwa 2,5 Anfragen pro Sekunde und eigenem `User-Agent` ab und speichert sie dauerhaft. Fehlgeschlagene Abrufe werden beim nächsten Durchlauf wiederholt.
