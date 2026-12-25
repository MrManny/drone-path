# Ligne de commande

Utilise `drone-path` pour produire des vidéos cartographiques de tes vols, exporter des traces et des images clés, indexer et interroger une bibliothèque locale, créer des marqueurs de montage ou lancer un serveur MCP pour des agents IA.

## Démarrage rapide

### Produire des vidéos de carte à superposer et des traces de vol

```sh
# Rendu par défaut d’un enregistrement dans out/flight_map.mp4
drone-path "flight.mp4"

# Carte topographique avec cap, altitude et vitesse
drone-path "flight.mp4" --style topo --hud heading,alt,speed

# Couleur personnalisée en hexadécimal RVB ou RVBA, # initial facultatif
drone-path "flight.mp4" --trail-color e63946
drone-path "flight.mp4" --style topo --trail-color "#e63946cc"

# Trace GPX en plus du rendu
drone-path "flight.mp4" --track-out "flight.gpx"
```

### Extraire des images clés précises

```sh
# Images JPEG à 2,5 s et à l’image 90, largeur maximale de 640 pixels, réponse JSON
drone-path extract-frame "flight.mp4" --at 2.5,f90 --max-width 640 --json
```

### Analyser et interroger l’archive spatiale

```sh
# Indexation récursive d’un dossier dans l’archive locale
drone-path archive scan /path/to/footage --recurse --json

# Liste des clips indexés
drone-path archive list

# Plans en vol fluide classés par fluidité
drone-path archive list --segment-type smooth-glide --min-smoothness 0.8 --json

# Regroupement des clips en vols
drone-path archive list --group-by flight

# Clips passant à moins de 250 m du point ou le montrant
drone-path archive near 46.62,14.31 --radius 250 --include-gaze

# Plans continus montrant le point, du plus centré au moins centré
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# Analyse de netteté du clip entier (un relevé par seconde par défaut)
drone-path archive analyze-sharpness "flight.mp4" --json

# Consultation hors ligne ou exportation complète en NDJSON
drone-path archive sharpness "flight.mp4" --start-sec 5 --end-sec 20 --json
drone-path archive sharpness "flight.mp4" --ndjson
```

### Exporter des marqueurs de montage, des cartes et des traces combinées

```sh
# Marqueurs CSV DaVinci Resolve pour les plans en vol fluide
drone-path archive export-markers shots.csv --segment-type smooth-glide

# Carte HTML autonome avec emprises au sol
drone-path archive export-map flights.html --include-gaze

# Traces GeoJSON combinées des clips disponibles
drone-path archive export-tracks flights.geojson --status online
```

### Lancer le serveur MCP sur les flux standard

```sh
# Outils d’archive, de télémétrie, d’extraction, de montage et de rendu sur les flux standard
drone-path mcp --allow-root /path/to/footage
```

## Exemples de rendu

Toutes les images suivantes proviennent du même enregistrement.

![Vidéo source avec forêt en automne et panorama montagneux](../../images/example-source-frame.jpg)

*Enregistrement source utilisé pour les rendus suivants.*

![Carte satellite avec trace progressive et flèche de cap](../../images/example-map-satellite.jpg)

*Réglages par défaut (`drone-path "flight.mp4"`) avec carte satellite, trace progressive et flèche de cap.*

![Carte topographique avec indicateurs de cap, d’altitude et de vitesse](../../images/example-map-topo-hud.jpg)

*`--style topo --hud heading,alt,speed` affiche une carte topographique avec le cap, l’altitude et la vitesse.*

La flèche indique le lacet du drone si le flux CAM meta (DVTM) le fournit. Sinon, le calcul se fonde sur la trace.

## Produire une vidéo du trajet

```sh
drone-path <inputs...> [options]
```

Les entrées `<inputs...>` peuvent être des fichiers `.mp4` ou des dossiers. La recherche des `*.mp4` dans les dossiers devient récursive avec `--recurse`. Chaque enregistrement est traité séparément. Par défaut, la vidéo est enregistrée dans `out/` sous le nom `<basename>_map.mp4`.

| Option courante | Rôle |
| --- | --- |
| `--out-dir <dir>`, `--out-suffix <suffix>` | Dossier de sortie (`out`) et suffixe du nom (`_map`). |
| `--style <name>`, `--trail-color <hex>` | Fond de carte (`satellite` ou `topo`) et couleur RVB/RVBA de la trace. |
| `--view <mode>`, `--zoom <n>`, `--zoom-out <n>` | Mode de caméra (`follow` ou `overview`) et cadrage. |
| `--hud <list>`, `--heading-format <format>` | Indicateurs séparés par des virgules (`heading,alt,speed`) ou `none` et format du cap (`arrow` ou `degrees`). |
| `--codec <name>`, `--quality <level>`, `--preset <name>` | Encodeur (`h264`/`h265`), qualité et préréglage de vitesse. |
| `--track-out <file>` | Écrit un fichier `.gpx`, `.geojson`, `.kml`, `.kmz` ou `.json` à côté du rendu. |
| `--recurse`, `--skip-existing`, `--json`, `-q, --quiet` | Recherche récursive, saut des sorties existantes, résumés NDJSON et réduction des messages sur stderr. |
| `--config <path>` | Charge le fichier de configuration `.dronepath.json` indiqué. |

Le mode de caméra choisi s’applique à tout l’enregistrement.

Lance `npx drone-path --help` pour afficher l’aide intégrée. La [référence des options et de la configuration](cli-reference.md) répertorie les options et les clés. Consulte le [fichier de configuration](config-file.md) pour les réglages persistants et leur ordre de priorité.

## Exporter une trace de vol

`--track-out <file>` écrit la trace décodée à côté du rendu. L’extension détermine le format.

| Extension | Format | Logiciels |
| --- | --- | --- |
| `.gpx` | Trace GPX 1.1 | Google Earth, QGIS et la plupart des outils cartographiques |
| `.geojson` | Entité GeoJSON `MultiLineString` | QGIS, cartes web |
| `.kml` | KML 2.2 | Google Earth |
| `.kmz` | KML compressé (même document dans `doc.kml`) | Google Earth |
| `.json` | Document de télémétrie (voir ci-dessous) | Drone Path |

Toute autre extension provoque une erreur. La commande doit porter sur un seul enregistrement. Un enregistrement ignoré (`--skip-existing`) ne produit aucun fichier. L’exportation couvre toujours tout l’enregistrement. La ligne de commande et l’application de bureau produisent des fichiers identiques à l’octet près, même après plusieurs exécutions sur la même entrée, y compris en `.kmz`.

Les formats de trace respectent les règles suivantes.

- **Positions** — Chaque sommet correspond à une position GPS décodée, sans interpolation ni raccord. Les interruptions de télémétrie séparent les segments. Chacun correspond à un `<trkseg>` en GPX, une ligne du `MultiLineString` GeoJSON ou un repère KML.
- **Altitude** — L’altitude absolue en mètres au-dessus du niveau moyen de la mer vient de `AbsoluteAltitude` dans CAM meta ou, à défaut, du GPS. L’altitude relative au décollage est exclue. Elle figure dans `<ele>` en GPX, en troisième coordonnée de chaque position GeoJSON et dans chaque coordonnée KML. Si elle manque, GPX omet `<ele>`, GeoJSON utilise deux coordonnées et KML écrit `0` et plaque tout le repère au sol (`clampToGround`). Les segments complets conservent le mode `absolute`.
- **Heures** — Seules les heures UTC fiables sont exportées. Aucune source DJI actuelle n’en fournit. CAM meta compte les millisecondes depuis la mise sous tension et l’heure locale des sous-titres `.SRT` ne précise aucun fuseau. Si la source fournit une heure UTC fiable, GPX ajoute `<time>`, GeoJSON ajoute `coordinateProperties.times` (convention QGIS) et KML remplace le repère `LineString` par une trajectoire horodatée `gx:Track` par segment pour le survol dans Google Earth.
- **Vitesse et cap par sommet** — Utilise le document `.json` pour ces données détaillées.

## Exporter la télémétrie en JSON

`--track-out <file>.json` écrit à côté du rendu un document JSON contenant la télémétrie brute de chaque image.

- Un en-tête indique le schéma proto déclaré, la source, le mode de cap, le nombre d’images et les constantes de la nacelle.
- Une entrée par image source contient le temps, la position, l’altitude, l’orientation du drone et de la nacelle, le cap et les valeurs d’exposition décodées.

Les valeurs absentes de la source sont omises, sans clé ni `null`. Les angles nuls omis par proto3 sont exportés sous la forme `0.0`. Seule exception, `headingDeg` reprend le cap complété utilisé par la flèche de la carte. `headingSource` précise s’il vient du lacet du drone ou de la trace.

Le document suit le schéma `docs/telemetry-json.schema.json` du dépôt. Il exclut `SensorTemperature` et les champs DVTM dont le sens reste inconnu. Traite un seul enregistrement par commande. Un enregistrement ignoré (`--skip-existing`) ne produit aucun document. Le document couvre toujours la totalité de l’enregistrement.

`--telemetry-json <file>` est un alias obsolète de `--track-out <file>.json`. Il écrit un document identique à l’octet près et avertit de sa suppression prochaine. Les deux formes désignent la même option. Les fournir ensemble provoque une erreur, même si tu répartis les deux formes entre ligne de commande et fichier de configuration.

**`--json` et `--track-out data.json`** — `--json` écrit sur la sortie standard une ligne de résumé NDJSON par enregistrement pour les scripts. `--track-out data.json` enregistre la télémétrie dans un fichier. Tu peux combiner les deux options.

## extract-frame

```sh
drone-path extract-frame <video> --at <specs> [options]
```

Extrais des images clés JPEG précises et les relevés de télémétrie les plus proches d’un seul enregistrement sans produire de vidéo de carte.

| Option | Description |
| --- | --- |
| `--at <specs>` | Liste obligatoire séparée par des virgules de temps en secondes (`2.5`, `2.5s`) ou de numéros d’image à partir de zéro (`f90`, `frame:90`). |
| `--max-width <px>` | Largeur maximale en pixels en conservant les proportions et une hauteur JPEG paire. |
| `--out-dir <dir>` | Dossier de sortie, par défaut celui de la vidéo. |
| `--sharpness` | Analyse la netteté de la luminance décodée pour chaque image (désactivé par défaut). |
| `--ffmpeg <path>` | Chemin de l’exécutable `ffmpeg`. |
| `--ffprobe <path>` | Chemin de l’exécutable `ffprobe`. |
| `--json` | Écrit le tableau JSON des images clés sur la sortie standard. |

- **Sélection et accès** — Les temps doivent appartenir à `[0, duration]` et les numéros d’image à `[0, frames - 1]`. L’accès rapide en entrée (`-ss` avant `-i`) évite de décoder les groupes d’images précédents. Les fichiers se nomment `<stem>_f<frame>_<ms>ms.jpg`.
- **Sortie et télémétrie** — Sans `--json`, chaque image produit `<path> (frame <n>, <t>s, <w>x<h>)` sur la sortie standard, suivi de `, sharpness <score> (edge coverage <pct>%)` avec `--sharpness`. Le total va sur stderr. Chaque entrée JSON contient `path`, `tSec`, `frame`, `width`, `height` et un relevé `telemetry` (`lat`, `lon`, `altRelM`, `altAbsM`, `speedMps`, `headingDeg`, `gimbalPitchDeg`, `gimbalYawDeg`, `iso`, `shutterTime` ou `null` sans télémétrie).
- **Netteté (`--sharpness` ou MCP `sharpness`)** — Désactivée par défaut. `extract-frame --sharpness` et l’outil MCP `clip_extract_keyframes` (`sharpness: true`) utilisent le même analyseur `ffmpeg-blurdetect` (`version: "1"`) avant encodage JPEG, sur la luminance décodée en niveaux de gris ramenée à 640 pixels de large. Les scores sont indépendants de la compression JPEG et comparables entre résolutions. Chaque entrée reçoit `sharpness: { sharpnessScore, edgeCoverage, analyzer }`.
  - `sharpnessScore` (`number | null` dans `(0, 100]`) augmente avec la netteté (`100 / (1 + blurWidth / 4)`). Compare les images d’un même plan ou de scènes semblables.
  - `edgeCoverage` (`number` dans `[0, 1]`) mesure la fraction de l’image de 640 pixels présentant des contours exploitables. Les valeurs faibles indiquent des surfaces uniformes comme un ciel dégagé, de l’eau calme ou une image très sombre.
  - Scores `null` — `sharpnessScore` vaut `null` si `edgeCoverage < 0.002` (trop peu de contours pour une mesure fiable) ou si `blurdetect` de FFmpeg ne fournit aucune largeur de flou valide.

## contact-sheet

```sh
drone-path contact-sheet <video> [options]
```

Génère une planche contact JPEG en grille à partir d’un enregistrement ou d’une plage temporelle via un accès rapide en entrée (`-ss` avant `-i` par vignette), sans décoder toute la vidéo.

| Option | Description |
| --- | --- |
| `--from <sec>` | Début optionnel de la plage en secondes (`2.5` ou `2.5s`, par défaut `0`). |
| `--to <sec>` | Fin optionnelle de la plage en secondes (`15` ou `15s`, par défaut la durée du clip). |
| `--cols <n>` | Nombre de colonnes de la grille (`1`–`20`, par défaut `4`). |
| `--rows <n>` | Nombre de lignes de la grille (`1`–`20`, par défaut `3`). |
| `--tile-width <px>` | Largeur d’une vignette en pixels en conservant les proportions avec une hauteur paire (par défaut `480`). |
| `--no-timestamps` | Masque les horodatages (`MM:SS.d`) incrustés sur les vignettes. |
| `--out <path>` | Chemin explicite du JPEG de sortie (par défaut `<stem>_sheet.jpg` ou `<stem>_sheet_<from>-<to>.jpg` pour une plage). |
| `--ffmpeg <path>` | Chemin de l’exécutable `ffmpeg`. |
| `--ffprobe <path>` | Chemin de l’exécutable `ffprobe`. |
| `--json` | Écrit l’objet JSON de métadonnées de la planche contact sur la sortie standard. |

- **Échantillonnage et sortie** — Échantillonne `cols * rows` instants régulièrement espacés sur le clip ou `[fromSec, toSec]`, de gauche à droite et de haut en bas. Sans `--json`, stdout affiche `<path> (<w>x<h>, <cols>x<rows>, <from>s-<to>s)` et stderr un résumé. Avec `--json`, stdout affiche `{ videoPath, path, width, height, cols, rows, fromSec, toSec, tiles: [{ index, row, col, tSec, frame }] }`.

## Archive spatiale

### Analyser une bibliothèque

```sh
drone-path archive scan <dirs...> [options]
```

| Option | Description |
| --- | --- |
| `--recurse` | Inclut les sous-dossiers de `<dirs...>`. |
| `--prune` | Retire de l’index les enregistrements manquants dans les dossiers analysés. |
| `--archive-db <path>` | Remplace le chemin de la base SQLite personnelle. |
| `--json` | Écrit sur la sortie standard une entrée JSON par clip dans l’ordre des chemins (NDJSON). |

Drone Path ignore les fichiers autres que MP4 et les superpositions `*_map.mp4` déjà produites. La progression va sur stderr.

- **Emplacement** — La base SQLite personnelle se trouve dans `%LOCALAPPDATA%/drone-path/archive.sqlite` sous Windows, `~/Library/Application Support/drone-path/archive.sqlite` sous macOS et `$XDG_DATA_HOME/drone-path/archive.sqlite` sous Linux (`~/.local/share/drone-path/archive.sqlite` par défaut).
- **Analyse incrémentale et disponibilité** — Une nouvelle analyse réutilise les entrées dont la vidéo et le fichier annexe `.SRT` sont inchangés et réessaie les clips en erreur. Un clip manquant reste dans la base avec l’état `offline`. Reconnecte le lecteur et analyse le même dossier pour le remettre à l’état `online`. Avec `--prune`, les clips absents des dossiers analysés sont retirés.
- **Données indexées** — Chaque entrée indique le chemin canonique, la taille et la date de modification du fichier, les métadonnées vidéo et un état parmi `ok`, `no-telemetry`, `no-gps` et `error`. Si présent, `cameraCreationTime` conserve la valeur originale non vérifiée de la caméra. Pour les clips avec positions GPS, l’index conserve les rectangles englobants, les traces générales (60 sommets au maximum) et détaillées (500 sommets au maximum), des relevés GPS environ chaque seconde (avec `tSec` relatif au clip), les emprises estimées de la caméra (DVTM) et les plans découpés selon le mouvement.

### Interroger la bibliothèque

```sh
drone-path archive list [options]
drone-path archive near <lat,lon> [options]
drone-path archive shots-at <lat,lon> [options]
```

Options de `drone-path archive list`

| Option | Description |
| --- | --- |
| `--in-bbox <s,w,n,e>` | Conserve les clips dont le rectangle englobant touche la fenêtre, bords inclus (ouest > est pour traverser l’antiméridien). |
| `--after <date>` | Date de la caméra supérieure ou égale à `<date>`. |
| `--before <date>` | Date de la caméra strictement antérieure à `<date>`. |
| `--min-dist <m>` | Distance GPS minimale en mètres. |
| `--status <state>` | Disponibilité souhaitée (`online` ou `offline`). |
| `--segment-type <type>` | Type de mouvement (`takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`, `gimbal-reveal` ou `reposition`). |
| `--min-smoothness <score>` | Fluidité supérieure ou égale à `<score>` (de `0` à `1`). |
| `--tag <tag>` | Exige une étiquette exacte sans tenir compte de la casse. Répète l’option pour exiger toutes les étiquettes. |
| `--group-by flight` | Regroupe les clips correspondants en vols reconstitués dans l’ordre d’enregistrement. |
| `--archive-db <path>` | Remplace le chemin de la base SQLite personnelle. |
| `--json` | Écrit un tableau JSON sur la sortie standard (`[]` sans résultat). |

Options de `drone-path archive near <lat,lon>`

| Option | Description |
| --- | --- |
| `--radius <m>` | Rayon de recherche en mètres (`100` par défaut). |
| `--include-gaze` | Inclut les clips dont l’emprise estimée de la caméra au sol contient le point. |
| `--tag <tag>` | Exige une étiquette exacte sans tenir compte de la casse. Répète l’option pour exiger toutes les étiquettes. |
| `--archive-db <path>` | Remplace le chemin de la base SQLite personnelle. |
| `--json` | Écrit un tableau JSON sur la sortie standard (`[]` sans résultat). |

Options de `drone-path archive shots-at <lat,lon>`

| Option | Description |
| --- | --- |
| `--min-duration <sec>` | Durée minimale du plan continu en secondes. |
| `--status <state>` | Disponibilité souhaitée (`online` ou `offline`). |
| `--segment-type <type>` | Type de mouvement (`takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`, `gimbal-reveal` ou `reposition`). |
| `--min-smoothness <score>` | Fluidité supérieure ou égale à `<score>` (de `0` à `1`). |
| `--sort <order>` | Tri par `duration` (par défaut, du plus long au plus court), `smoothness` (fluidité décroissante) ou `closest-to-center` (par `meanCenterDistancePct` croissant). |
| `--tag <tag>` | Exige une étiquette exacte sans tenir compte de la casse. Répète l’option pour exiger toutes les étiquettes. |
| `--archive-db <path>` | Remplace le chemin de la base SQLite personnelle. |
| `--json` | Écrit un tableau JSON sur la sortie standard (`[]` sans résultat). |

- **Dates** — `--after` et `--before` acceptent `YYYY-MM-DD` à minuit UTC ou un horodatage ISO avec fuseau explicite. La comparaison porte sur `cameraCreationTime` uniquement si le fuseau est indiqué. Elle ignore les dates de modification des fichiers et les heures locales sans fuseau.
- **Regroupement** — `--group-by flight` reconstitue les vols à partir des numéros DJI consécutifs dans un même dossier, des dates avec fuseau et de la proximité des extrémités GPS. Un écart supérieur à 45 secondes commence un nouveau vol. Les clips proches du seuil de découpage de 4 Go sont reliés si l’heure et la position restent continues. Le JSON groupé contient des entrées `{ flightId, clips }`. Pour chaque clip, `splitFromKey` indique la clé du chemin canonique du prédécesseur dans l’archive, en minuscules sous Windows, ou `null`.
- **Plans par mouvement** — Sans `--group-by flight`, `--segment-type` ou `--min-smoothness` fait renvoyer à `archive list` des segments plutôt que des clips entiers. Ils sont classés par fluidité (de `0` à `1`) avec le type de plan, l’intervalle `startSec`–`endSec`, la fluidité et la stabilité de l’exposition.
- **Proximité et emprises** — `archive near` accepte des coordonnées négatives comme `-33.86,151.21`, inclut les clips hors ligne et trie les résultats par distance croissante. Les correspondances de trace indiquent `matchType: "track"` avec `tSec` interpolé sur un même segment GPS continu. Avec `--include-gaze`, les clips dont l’emprise DVTM estimée contient le point renvoient `matchType: "gaze"` avec `distanceM: 0` et le `tSec` du premier échantillon correspondant. Le modèle estime environ une emprise par seconde avec un champ horizontal de 75° et vertical de 50° sur sol plat et le lacet de la nacelle en repère NED. Il ignore relief, zoom et recadrage optique. Les clips SRT seuls ne donnent que des correspondances de trace. Réanalyse les anciens clips DVTM avec les sources accessibles pour compléter les emprises et les segments.
- **Plans continus d’un lieu (`archive shots-at`)** — Recherche tous les passages où `<lat,lon>` reste dans le champ. Un échantillon hors cadre, une lacune de plus de `1.5 s`, une interruption de télémétrie ou un changement de segment de mouvement sépare les passages. Les coordonnées négatives comme `-33.86,151.21` sont acceptées. Chaque résultat contient les champs suivants.
  - `startSec`, `endSec`, `durationSec` — bornes relatives au clip et durée en secondes (`s`).
  - `motionType`, `smoothness` — classe de mouvement et fluidité du segment (de `0` à `1`).
  - `meanCenterDistancePct` (`number | null`) — distance moyenne au centre en pourcentage (`0` au centre, `100` au bord), ou `null` sans paramètres de caméra.
  - `framingStability` (`number | null`) — stabilité dans `(0, 1]` calculée à partir de la variance de la position 2D normalisée dans l’image (`1` pour un cadrage stable), ou `null` sans paramètres de caméra.
  - `closestSampleTimeSec` (`number | null`) — instant relatif au clip (`s`) de l’échantillon visible le plus proche du centre. Passe-le directement à `drone-path extract-frame <video> --at <closestSampleTimeSec>` si le clip est disponible.
  - `clip`, `clipKey`, `availability` — métadonnées indexées du clip et disponibilité `online` ou `offline`.
- **Limites et accès hors ligne** — Les mesures de cadrage utilisent une projection sténopé DVTM à environ 1 Hz (champ de `75° × 50°` sur sol plat, altitude relative au décollage `altRel`, orientation NED de la nacelle). Elles ignorent les occultations par le relief ou les obstacles, le zoom optique ou numérique, le recadrage et les mouvements entre échantillons. Les clips uniquement `.SRT` ne donnent aucun résultat. Les anciennes entrées DVTM sans paramètres de caméra restent accessibles par emprise avec `null` pour `meanCenterDistancePct`, `framingStability` et `closestSampleTimeSec` et arrivent en dernier avec le tri `closest-to-center`. Les requêtes utilisent exclusivement SQLite hors ligne. Les clips déconnectés restent accessibles à la recherche avec `availability: "offline"`.

```sh
# Comparaison des passages fluides d’au moins 4 secondes, les plus centrés en premier
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# Extraction à l’instant closestSampleTimeSec obtenu (clip disponible requis)
drone-path extract-frame "/footage/pier.mp4" --at 30 --json
```

### Étiqueter les enregistrements

```sh
drone-path archive tag add "/footage/DJI_0001.MP4" Castle "Golden hour"
drone-path archive list --tag castle --tag "golden hour" --json
drone-path archive near 46.62,14.31 --tag castle --json
drone-path archive tag remove "/footage/DJI_0001.MP4" CASTLE
```

Indique le chemin d’un clip indexé, même si son lecteur est déconnecté. Les deux commandes acceptent `--archive-db <path>` pour changer de base. La ligne de commande et MCP suivent les mêmes [règles d’étiquetage](archive.md#étiquettes-des-enregistrements). Chaque argument, valeur de `--tag` ou entrée MCP de `tags` peut contenir une liste séparée par des virgules. Entoure de guillemets les valeurs avec espaces en ligne de commande. Les résultats JSON de `list` et `near` incluent pour chaque clip un tableau `tags`, vide sans étiquette.

### Exporter la bibliothèque

```sh
drone-path archive export-markers <out> [options]
drone-path archive export-map <out.html> [options]
drone-path archive export-tracks <out> [options]
```

| Option | Commandes | Description |
| --- | --- | --- |
| `--in-bbox`, `--after`, `--before`, `--min-dist`, `--status`, `--segment-type`, `--min-smoothness` | Les trois | Mêmes filtres de clips et de plans que `archive list`. |
| `--archive-db <path>` | Les trois | Remplace le chemin de la base SQLite personnelle. |
| `--redact-launch <m>` | `export-map`, `export-tracks` | Retire la géométrie à moins de `<m>` mètres des première et dernière positions GPS indexées de chaque vol exporté. |
| `--include-gaze` | `export-map` | Inclut les emprises estimées au sol dans la carte HTML. |
| `--offline` | `export-map` | Omet les fonds en ligne et bloque les requêtes de tuiles. |

- **Marqueurs de montage (`export-markers`)** — Exporte les segments indexés correspondants au format CSV DaVinci Resolve (`.csv`) ou XML Final Cut Pro 1.10 (`.fcpxml`). Le CSV utilise des codes temporels SMPTE (`#,Clip Name,In,Out,Duration,Marker Color,Marker Name,Notes`) et protège contre l’injection de formules. FCPXML 1.10 écrit des entrées `<asset-clip>` avec des balises `<marker>`, des URL `file://` pour les médias et des durées d’image exprimées en fractions.
- **Cartes HTML (`export-map`)** — Crée un fichier `.html` autonome où chaque vol reconstitué a sa couleur. La carte s’ouvre sur OpenTopoMap. Le sélecteur de couches propose **Esri imagery** ou **No basemap**. Esri exige une [clé d’API ArcGIS](https://developers.arcgis.com/maplibre-gl-js/maps/raster-tile-basemaps/display-multiple-basemap-layers/) avec le privilège **Location services > Basemaps > Static basemap tiles**. Si la clé limite les référents, sers le fichier depuis une origine HTTP(S) autorisée. Un fichier local n’envoie aucun référent HTTP. Saisis la clé dans la visionneuse qui la transmet à Esri avec les requêtes de tuiles et la redemande après rechargement. Les fournisseurs de fonds en ligne reçoivent des requêtes pour la zone consultée. `--offline` empêche toute requête dès le chargement initial. Les traces et emprises exportées restent visibles hors ligne.
- **Traces combinées (`export-tracks`)** — Écrit un fichier `.gpx`, `.geojson`, `.kml` ou `.kmz` en conservant les groupes de vols et les limites des segments et en coupant les traces à l’antiméridien. L’archive stocke des traces simplifiées et des temps relatifs au clip. L’exportation omet donc les altitudes absolues et les heures UTC.
- **Masquage du décollage (`--redact-launch <m>`)** — Utilise les extrémités du vol complet dans l’index, même si les filtres excluent le premier ou le dernier clip. Un rayon positif retire aussi les emprises et les libellés de la carte HTML. L’index reste intact. Si la prise de vue commence après le décollage ou finit avant l’atterrissage, le trajet restant peut encore révéler la zone de vol.

### Analyse de netteté

Une analyse ordinaire avec `archive scan` ne mesure pas la netteté. Lance `archive analyze-sharpness` pour chaque enregistrement voulu, puis `archive sharpness` pour interroger les chronologies enregistrées même hors ligne.

```sh
drone-path archive analyze-sharpness <video> [options]
drone-path archive sharpness <video> [options]
```

Options de `drone-path archive analyze-sharpness <video>`

| Option | Description |
| --- | --- |
| `--mode <mode>` | Mode `sampled` par défaut (un échantillon par seconde avec `stride = Math.max(1, Math.round(fps))`) ou `every-frame` (`stride = 1`). |
| `--analysis-width <px>` | Largeur en pixels pour analyser la luminance (`640` par défaut). |
| `--min-edge-coverage <ratio>` | Fraction minimale de contours exploitables dans `[0, 1]` sous laquelle `sharpnessScore` vaut `null` (`0.002` par défaut). |
| `--force` | Relance l’analyse même si le cache contient un résultat correspondant. |
| `--ffmpeg <path>` | Chemin de l’exécutable `ffmpeg`. |
| `--ffprobe <path>` | Chemin de l’exécutable `ffprobe`. |
| `--archive-db <path>` | Remplace le chemin de la base SQLite personnelle. |
| `--json` | Écrit l’objet JSON résumant l’analyse sur la sortie standard. |

Options de `drone-path archive sharpness <video>`

| Option | Description |
| --- | --- |
| `--mode <mode>` | Sélectionne la dernière analyse du mode `sampled` ou `every-frame`. |
| `--start-sec <sec>` | Premier instant inclus en secondes depuis le début du clip. |
| `--end-sec <sec>` | Dernier instant inclus en secondes depuis le début du clip. |
| `--limit <n>` | Nombre maximal d’échantillons (de `1` à `2000`, `200` par défaut). |
| `--offset <n>` | Décalage en échantillons pour la pagination (`0` par défaut). |
| `--ndjson` | Écrit toute la chronologie correspondante en NDJSON sur la sortie standard, sans limite. |
| `--out <file>` | Écrit la chronologie complète en NDJSON dans un fichier. Par défaut, refuse d’écraser un fichier existant ou la base de l’archive. |
| `--overwrite` | Autorise le remplacement d’un fichier `--out` existant. |
| `--archive-db <path>` | Remplace le chemin de la base SQLite personnelle. |
| `--json` | Écrit la page de chronologie demandée sous forme d’objet JSON sur la sortie standard. |

- **Cache et publication atomique** — SQLite identifie chaque analyse terminée par le chemin canonique, l’empreinte vidéo (`size`, `mtimeMs`), la méthode et sa version (`ffmpeg-blurdetect` v1) et les réglages (`mode`, `stride`, `analysisWidth`, `minEdgeCoverage`). Une demande identique réutilise le cache (`cached: true`) sans lancer FFmpeg. Une transaction SQLite unique publie les résultats après la fin de FFmpeg. Une interruption ou annulation ne laisse aucun échantillon partiel.
- **Consultation hors ligne et exportation NDJSON** — Chaque échantillon conserve `frameIndex` (numéro d’image depuis zéro), `tSec` relatif au clip, `sharpnessScore` (`number | null`) et `edgeCoverage`, comme `extract-frame --sharpness` pour les mêmes images et réglages. La consultation reste possible après déconnexion du lecteur (`availability: "offline"`). Utilise `--limit` et `--offset` pour paginer le JSON ou `--ndjson` et `--out <file>` pour la chronologie complète.

## Serveur MCP

```sh
drone-path mcp --allow-root <dir...> [--archive-db <path>]
```

Lance un serveur Model Context Protocol (MCP) JSON-RPC 2.0 sur `stdin` et `stdout`. Tous les diagnostics vont sur `stderr`.

| Option ou variable | Condition | Description |
| --- | --- | --- |
| `--allow-root <dir...>` | Obligatoire | Un ou plusieurs dossiers existants délimitant toutes les entrées et sorties de fichiers et dossiers des outils. |
| `--archive-db <path>` | Facultatif | Remplace le chemin de la base SQLite personnelle. |
| `DRONE_PATH_MCP_ALLOW_OVERWRITE` | Variable d’environnement (`1` ou `true`) | Autorise `export_markers` et `render_map_video` à remplacer les fichiers existants (interdit par défaut). |

- **Chemins et sécurité** — Chaque racine est résolue avec realpath. Tous les chemins d’entrée et de sortie, y compris les clips découverts et les rendus prévus, sont contrôlés après résolution des liens symboliques et des segments `..`. Les requêtes ne renvoient que les clips des racines autorisées. Aucun outil ne peut écraser la base SQLite ni ses fichiers `-wal`, `-shm` et `-journal`. Les outils `export_markers` et `render_map_video` refusent de remplacer un fichier sauf avec `DRONE_PATH_MCP_ALLOW_OVERWRITE=1` (ou `true`). L’outil `archive_get_sharpness` (`outPath`) ne remplace jamais un fichier. Chaque appel à `render_map_video` traite au maximum 10 enregistrements. Les journaux MCP masquent les chemins absolus.

| Outil | Rôle | Arguments principaux |
| --- | --- | --- |
| `archive_scan` | Indexe les dossiers MP4 et renvoie les effectifs par état et une page d’entrées | `dirs`, `recurse?`, `prune?`, `limit?` (1–1000, par défaut 100), `offset?` |
| `archive_list_clips` | Liste une page de clips indexés correspondants | `bbox?`, `after?`/`afterMs?`, `before?`/`beforeMs?`, `minDistanceM?`, `availability?`, `segmentType?`, `minSmoothness?`, `tags?`, `limit?` (1–1000, par défaut 100), `offset?` |
| `archive_list_flights` | Liste une page de clips regroupés en vols reconstitués | Mêmes filtres que `archive_list_clips`, `limit?` (vols, 1–1000, par défaut 100), `offset?` |
| `archive_find_at_point` | Trouve les clips passant près d’un point ou le montrant | `lat`, `lon`, `radiusM?`, `includeGaze?` |
| `archive_find_shots_at_point` | Trouve les passages continus où le point reste dans le champ | `lat`, `lon`, `minDurationSec?`, `segmentType?`, `minSmoothness?`, `sortBy?` (`duration` \| `smoothness` \| `closest-to-center`), `availability?`, `tags?`, `limit?` (1–1000, par défaut 100), `offset?` |
| `archive_list_segments` | Liste une page de plans classés par fluidité | Mêmes filtres que `archive_list_clips`, `limit?` (segments, 1–1000, par défaut 100), `offset?` |
| `archive_tag_clip` | Ajoute des étiquettes à un enregistrement indexé | `clipPath`, `tags` (tableau non vide de chaînes) |
| `archive_untag_clip` | Retire des étiquettes d’un enregistrement indexé | `clipPath`, `tags` (tableau non vide de chaînes) |
| `archive_analyze_sharpness` | Analyse la netteté du clip entier et met la chronologie en cache dans SQLite | `videoPath`, `mode?` (`sampled` \| `every-frame`), `analysisWidth?`, `minEdgeCoverage?`, `force?` |
| `archive_get_sharpness` | Interroge une page de résultats hors ligne ou exporte tout le NDJSON | `videoPath`, `mode?`, `startSec?`, `endSec?`, `limit?` (1–2000, par défaut 200), `offset?`, `outPath?` |
| `clip_get_telemetry` | Examine un clip et renvoie le résumé de télémétrie, les plans et les échantillons de trace | `videoPath`, `includeSamples?`, `maxSamples?` (1–2000, par défaut 100) |
| `clip_extract_keyframes` | Extrait des images clés JPEG, les relevés de télémétrie et éventuellement la netteté | `videoPath`, `at` (chaîne ou tableau), `maxWidth?`, `outDir?`, `sharpness?` |
| `clip_extract_contact_sheet` | Génère une planche contact JPEG avec horodatages optionnels et métadonnées par vignette | `videoPath`, `fromSec?`, `toSec?`, `cols?`, `rows?`, `tileWidth?`, `timestamps?`, `outPath?` |
| `export_markers` | Crée des marqueurs CSV DaVinci Resolve ou FCPXML à partir de plages ou de filtres | `outputPath`, `ranges?` ou `filters?` |
| `render_map_video` | Produit des vidéos cartographiques à superposer et éventuellement des traces | `inputs`, `outDir?`, `outSuffix?`, `width?`, `height?`, `style?`, `view?`/`camera?`, `zoom?`, `zoomOut?`, `introSec?` (obsolète), `outroSec?` (obsolète), `trailColor?`, `hud?`, `codec?`, `quality?`, `preset?`, `trackOut?`, `skipExisting?`, `recurse?` |

- **Résultats** — Chaque appel réussi renvoie le résultat complet dans `structuredContent`. Le texte résume sur une ligne les champs scalaires et longueurs des tableaux sans dupliquer le JSON. Les outils `archive_scan`, `archive_list_clips`, `archive_list_flights`, `archive_find_at_point`, `archive_find_shots_at_point` et `archive_list_segments` omettent la géométrie `track` des clips. Utilise `clip_get_telemetry` pour les échantillons de trace. Tous sauf `archive_find_at_point` renvoient `total` (ensemble des résultats), `count` (éléments de cette page), `limit`, `offset` et `truncated` (présence d’autres éléments). L’outil `archive_scan` ajoute `statuses` avec les effectifs par état (`ok`, `no-telemetry`, `no-gps`, `error`).
- **Étiquettes** — Les outils de liste et `archive_find_shots_at_point` exigent chaque chaîne de `tags` comme étiquette exacte sans distinction de casse. Les clips indexés incluent leur tableau `tags`. Les outils d’étiquetage renvoient `{ clipPath, tags }` après modification.
- **Plans montrant un point (`archive_find_shots_at_point`)** — Les contrôles `--allow-root` précèdent le comptage et la pagination `limit`/`offset`, même pour les clips hors ligne sous une racine autorisée. Les autres clips ne modifient donc jamais `total`, `count` ou `truncated`. Chaque entrée de `shots` reprend les champs et unités de [`drone-path archive shots-at`](#interroger-la-bibliothèque) (`startSec`, `endSec`, `durationSec`, `motionType`, `smoothness`, `meanCenterDistancePct`, `framingStability`, `closestSampleTimeSec`, `availability`, `clipKey` et `clip` sans `track`), les limites de projection sténopé à 1 Hz et le fonctionnement hors ligne. Par exemple, appelle `archive_find_shots_at_point` avec `{ "lat": 46.7554, "lon": 14.4532, "minDurationSec": 4, "minSmoothness": 0.8, "sortBy": "closest-to-center", "limit": 10, "offset": 0 }`, puis passe les valeurs `clip.path` et `closestSampleTimeSec` d’un résultat disponible à `clip_extract_keyframes` (`at: [30]`) pour examiner l’image.

L’outil `render_map_video` accepte temporairement `introSec` et `outroSec` sans les utiliser. Si tu les fournis, le résultat de l’appel réussi contient un tableau `warnings` nommant chaque argument ignoré. Omets ces arguments pour éviter les avertissements. Leur utilisation provoquera une erreur après leur suppression dans une prochaine version.
