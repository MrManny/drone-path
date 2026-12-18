# Application de bureau

## Installation

Télécharge le programme d’installation Windows, l’exécutable portable Windows ou l’AppImage Linux depuis [GitHub Releases](https://github.com/MrManny/drone-path/releases). Depuis le dépôt local, utilise `npm run build && npm run app`.

## Barre de menus

| Menu | Commandes |
| --- | --- |
| **Fichier** | **Ouvrir…** (`Ctrl+O`), **Ouvrir un dossier…**, **Exporter la vidéo de la carte…**, **Exporter la télémétrie…**, **Quitter** |
| **Affichage** | **Disposition de la carte**, **Apparence de la carte…**, **Télémétrie en direct**, **Paramètres de l’application…** |
| **Aide** | **Manuel d’utilisation**, **À propos** |

Les deux commandes d’exportation et les trois modes de carte nécessitent un enregistrement ouvert avec GPS. **Quitter** demande confirmation pendant une exportation. Consulte les [raccourcis des menus](keyboard-shortcuts.md#barre-de-menus).

## Changer la langue

Choisis une **Langue** sous **Affichage → Paramètres de l’application…**. Le changement est immédiat et enregistré. **Langue du système** utilise la langue préférée du système si elle est prise en charge, sinon l’anglais. Le manuel hors ligne suit la langue choisie.

## Charger un enregistrement

L’application s’ouvre sur l’[archive](archive.md) et réanalyse les dossiers surveillés en arrière-plan.

- **Examiner un enregistrement** — Choisis **Ouvrir un fichier…** dans la barre latérale ou **Fichier → Ouvrir…**, ou appuie sur `Ctrl+O`. Le sélecteur s’ouvre dans le dossier du dernier enregistrement si celui-ci reste accessible.
- **Constituer une bibliothèque** — Choisis **Ajouter un dossier…** dans la barre latérale vide ou **Fichier → Ouvrir un dossier…** pour indexer un dossier d’enregistrements.

![Archive vide avec les commandes pour ajouter un dossier ou ouvrir un fichier](../../images/app-empty-workspace.jpg)

## Examiner un vol

Dans Examen, le drone suit sa trace sur la carte au rythme de la vidéo. La barre latérale de l’archive se replie à l’ouverture d’un enregistrement. **Développer le panneau des vols** et **Réduire le panneau des vols** permettent de l’afficher ou de la masquer sans quitter Examen.

### Choisir une disposition

Consulte ou modifie la disposition sous **Affichage → Disposition de la carte**. Ton choix s’applique aux enregistrements suivants jusqu’à la fermeture de l’application.

- **À côté de la vidéo** place la carte à côté du lecteur. Fais glisser le séparateur ou sélectionne-le et appuie sur `Left`, `Right`, `Home` ou `End` pour redimensionner la carte.
- **Image dans l’image** superpose la carte à la vidéo. Fais glisser la poignée pour déplacer la carte, un bord ou un coin pour la redimensionner. **Réinitialiser la disposition PiP** rétablit sa position et sa taille initiales.
- **Masquée** cache la carte.

Dans les deux dispositions visibles, la barre sous la carte contient **2D/3D** et **Vue caméra**. En 2D, **−** et **+** modifient le zoom d’un niveau. La barre d’échelle indique la distance sur la carte.

Avec **Affichage → Télémétrie en direct → Sur la carte**, le cap, l’altitude et la vitesse apparaissent sous les commandes. Un tiret indique une valeur absente. La ligne disparaît si les trois valeurs manquent ou si la télémétrie en direct est désactivée.

Les crédits des fournisseurs et le bouton **Crédits de la carte** figurent dans la barre de lecture sous la vidéo quelle que soit la disposition. La carte reste dégagée. **Crédits de la carte** ouvre les crédits complets et les liens des couches 2D ou 3D actives.

![Enregistrement et carte de vol synchronisée côte à côte dans Examen](../../images/app-review-split.jpg)

![Carte de vol synchronisée en incrustation dans un coin de la vidéo](../../images/app-review-overlay.jpg)

### Retrouver un moment

- **Par lieu** — Survole la trace en 2D pour lire le temps de lecture ou clique pour y accéder. À une intersection, l’application choisit le passage le plus proche dans le temps de la position de lecture. Cela fonctionne dans les deux dispositions, en lecture et en pause.
- **Par manœuvre** — Survole ou sélectionne un plan nommé pour examiner son intervalle, le mouvement, la fluidité et la stabilité de l’exposition. Clique ou appuie sur `Enter` pour aller au début du plan.
- **Par télémétrie** — Survole la chronologie pour voir le temps, la vitesse et l’altitude disponibles. Pour naviguer au clavier ou utiliser un lecteur d’écran, sélectionne le curseur de position de lecture et utilise les flèches. Les enregistrements de l’archive avec une [analyse de netteté](cli.md#analyse-de-netteté) enregistrée affichent aussi une piste **Netteté**. Après ouverture depuis **Qu’est-ce qui a filmé ici ?**, la piste **Distance du centre** trace la distance du point recherché au centre de l’image. Elle laisse des lacunes si la projection manque ou sort du cadre. Au survol ou au focus clavier, elle affiche la position 2D estimée et la distance. Elle reste alignée sur la lecture, le zoom, le défilement et la piste **Netteté**.

Choisis **Zoom avant** ou maintiens `Ctrl` et fais défiler la chronologie pour l’agrandir. Le défilement horizontal ou avec `Shift` déplace l’intervalle visible sans interrompre la lecture. **Ajuster à l’enregistrement** réaffiche toute la chronologie.

Consulte les [raccourcis de lecture](keyboard-shortcuts.md).

L’application estime les manœuvres à partir de la télémétrie.

| Manœuvre | Aspect habituel |
| --- | --- |
| **Décollage** | Le drone monte rapidement au début de la vidéo. |
| **Atterrissage** | Le drone descend rapidement vers la fin. |
| **Vol stationnaire** | Le drone bouge à peine. L’altitude et l’inclinaison de la caméra varient peu. |
| **Révélation à la nacelle** | La caméra bascule vers le haut ou le bas sans forte accélération ni décélération du drone. |
| **Orbite** | Le drone avance tout en tournant à vitesse modérée. |
| **Vol fluide** | La vitesse, la direction et l’altitude varient peu. |
| **Repositionnement** | Le mouvement ne correspond à aucun autre modèle. |

### Vue caméra

Active **Vue caméra** (icône de caméra à côté de **2D/3D**, désactivée par défaut) pour voir la direction de la caméra sur la carte 2D ou 3D, en vue partagée ou en incrustation. Le bouton enfoncé indique que la superposition est active. Survole-le pour obtenir des précisions sur l’estimation. Le choix reste actif pendant la session quand tu changes de clip ou passes de **2D** à **3D**.

![Emprise estimée de la caméra en bleu sur la carte 2D à côté de la vidéo synchronisée](../../images/app-review-camera-view.jpg)

> **La vue caméra est une estimation.** La projection au sol en 2D suppose un terrain plat à l’altitude du décollage et un objectif grand-angle courant (champ de 75° × 50°). Le relief, les zooms et le recadrage du capteur modifient la couverture réelle.

| Information | Carte 2D | Relecture 3D | Conditions |
| --- | --- | --- | --- |
| **Vue caméra estimée** | Polygone au sol et ligne de visée en pointillés | Ligne de visée en pointillés et repères d’angle ouverts ancrés au drone (direction et inclinaison) | Lacet et tangage de la nacelle intégrés et position GPS récente. La 2D exige aussi une inclinaison vers le bas et une altitude relative. |
| **Direction uniquement (estimation)** | Ligne de visée en pointillés et flèche de direction | Ligne de visée horizontale en pointillés et repères d’angle ouverts (direction seule) | Lacet et GPS disponibles, mais projection 2D impossible (visée vers l’horizon ou le haut, altitude absente) ou tangage absent en 3D. |
| **Vue caméra indisponible** | Superposition masquée | Repère masqué | Lacet de la nacelle absent, par exemple avec un fichier `.SRT` seul, ou interruption GPS ou nacelle de plus de 3 secondes. |

Lors d’une [recherche par point](archive.md#recherche-par-point), le survol ou le focus d’un plan met en évidence la section correspondante sur la carte de l’archive. Sur un enregistrement **Vue caméra**, tu vois l’emprise estimée au sol. Le point recherché reste visible et la carte ne bouge pas, même pour les données en cache de vidéos hors ligne. Ouvrir un plan disponible place la lecture en pause au début du passage. La chronologie agrandie souligne le passage et montre son contexte. La carte 2D garde un repère au point recherché et **Vue caméra** conserve son état.

### Relecture du vol en 3D

Choisis **3D** pour situer le vol dans le relief. La caméra suit le drone pendant la lecture et les déplacements dans la vidéo. Maintiens le bouton droit et fais glisser horizontalement pour tourner autour du drone ou verticalement pour incliner la vue. Utilise la molette ou `+` / `-` pour zoomer. Le passage entre **2D** et **3D** préserve la lecture et **Vue caméra**. Si cette option est active, le repère de direction reste ancré au drone pendant la rotation.

> **L’altitude est estimée.** La relecture commence près du sol à la première position GPS exploitable, puis applique les variations relatives de la télémétrie. Ne t’en sers pas pour mesurer la distance au sol.

La 3D nécessite Internet et WebGL2. La carte 2D reste accessible si le chargement échoue. Le relief provient de [Mapterhorn](https://mapterhorn.com/attribution/) et les images de [EOxCloudless 2016, CC BY 4.0](https://cloudless.eox.at/documentation/license). La couverture s’étend jusqu’à environ 85° au nord et au sud. La résolution d’environ 10 m peut produire une image floue à fort grossissement.

#### Bâtiments et arbres

Active **Bâtiments et arbres** (désactivé par défaut) pour situer le vol par rapport aux constructions, aux arbres et aux forêts. Les données proviennent d’[OpenStreetMap](https://www.openstreetmap.org/copyright). En l’absence de hauteur, l’application estime 3 m par étage ou 6 m si le nombre d’étages est inconnu. Les arbres et forêts sans hauteur renseignée reçoivent des hauteurs naturelles variées.

- **Confidentialité** — Sans résultat en cache, la requête transmet les limites de la zone de vol avec une marge de 500 m maximum. Le son et la vidéo restent sur ton appareil. L’application interroge successivement [FOSSGIS](https://overpass-api.de/), [Private.coffee](https://overpass.private.coffee/#privacy-policy) et [VK Maps en Russie](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances).
- **Disponibilité** — L’application conserve jusqu’à huit résultats pendant 24 heures. Si la zone est trop vaste ou si une requête échoue, la relecture continue sans bâtiments ni arbres. Sélectionne à nouveau **Bâtiments et arbres** pour réessayer.

![Relecture 3D avec bâtiments en relief et groupes d’arbres à côté de la vidéo](../../images/app-review-3d.jpg)

## Exportation

> **Utilise la carte en incrustation.** L’exportation produit uniquement la carte. Dans ton logiciel de montage, place cette vidéo sur une piste distincte au-dessus de l’enregistrement original.

1. Ouvre un enregistrement et choisis **Fichier → Exporter la vidéo de la carte…**. Vérifie le cadrage aux dimensions de sortie dans **Aperçu du résultat**.
2. Règle la largeur et la hauteur (64 px minimum chacune), le codec (H.264 ou H.265), la qualité et le préréglage d’encodage (**Équilibré** ou **Plus rapide**). **Lancer l’exportation** reste désactivé si une dimension est invalide.
3. Choisis **Lancer l’exportation** puis la destination. La fenêtre indique la progression, puis le nom du fichier à la fin.

Le rendu nécessite Chrome, Edge ou Playwright Chromium. Consulte les [prérequis](getting-started.md#prérequis).

![Fenêtre d’exportation avec aperçu à côté du formulaire](../../images/app-export-form.jpg)

## Exporter la télémétrie

Choisis **Fichier → Exporter la télémétrie…** pour enregistrer les données de vol sans rendu vidéo. Selon les données disponibles, la télémétrie indique la trajectoire, l’altitude, la direction du drone et de la caméra ainsi que les réglages de la caméra comme le temps de pose.

La fenêtre propose `<recording>.telemetry.json` dans le dossier d’exportation. L’extension détermine le format. Sans extension, tu obtiens la télémétrie JSON. Après l’enregistrement, choisis **Afficher dans le dossier** pour retrouver le fichier. En cas d’échec, choisis **Réessayer** pour sélectionner une destination et recommencer.

| Utilisation | Format |
| --- | --- |
| Analyser la télémétrie image par image | `.json` avec une entrée par image de la vidéo entière |
| Importer la trajectoire dans un outil cartographique | `.gpx` (GPX), `.geojson` (GeoJSON) ou `.kml` / `.kmz` (KML / KMZ) |

Les traces utilisent les positions GPS décodées, coupent la ligne aux interruptions de télémétrie et indiquent l’altitude GPS disponible en mètres au-dessus du niveau moyen de la mer. Les horodatages exigent une heure UTC fiable. Les sources actuelles n’en fournissent pas, donc KML affiche des lignes sans données temporelles. Les fichiers suivent les [formats de `--track-out`](cli.md#exporter-une-trace-de-vol).

## Apparence de la carte

Ouvre **Affichage → Apparence de la carte…** pour afficher un aperçu en direct de l’image exportée au format 16:9. Il utilise l’enregistrement ouvert ou un vol d’exemple intégré. Chaque changement s’applique immédiatement et reste enregistré entre les sessions.

- **Aspect de la carte** — Choisis **Satellite** ou **Topographique**. Conserve la couleur par défaut du style, sélectionne une pastille ou utilise **Personnalisée…** pour saisir une couleur hexadécimale comme `#e63946` ou `#e63946cc`.
- **Caméra** — **Vue d’ensemble** garde tout le trajet visible. **Suivi** centre la carte sur le drone. **Zoom automatique** adapte le zoom à la trajectoire. Augmente **Marge du cadre** pour voir plus de terrain ou désactive le zoom automatique pour fixer le niveau actuel et le régler de 2 à 19.
- **Données incrustées** — Active ou désactive **Cap**, **Altitude** et **Vitesse** pour l’exportation via les commandes ou les indicateurs de l’aperçu (**HDG**, **ALT**, **SPD**). Si le **Cap** est actif, choisis **Flèche** (par défaut) ou **Degrés** (comme `135°`) pour l’aperçu et le rendu. Altitude et vitesse sont désactivées par défaut. Sans données d’altitude, l’altitude reste désactivée.

Choisis **Rétablir les valeurs par défaut** pour réinitialiser les paramètres. Ferme avec **Terminé**, **Fermer** ou `Esc`. Les raccourcis de lecture restent suspendus pendant que la fenêtre est ouverte.

![Aperçu en direct à côté des réglages de la carte, de la caméra et des données incrustées](../../images/app-review-map-appearance.jpg)

### Télémétrie en direct et zoom

- **Indicateurs** — **Affichage → Télémétrie en direct** affiche ou masque la **Vitesse** et l’**Altitude** dans Examen indépendamment des incrustations exportées. Cette fonction est active par défaut et l’application mémorise ton choix. Seules les valeurs disponibles pour l’image courante apparaissent.
- **Vitesse** — Examen et les données incrustées exportées affichent la même vitesse horizontale GPS en mètres par seconde avec une décimale. La valeur se renouvelle environ cinq fois par seconde de vidéo. En pause ou en navigation, celle de l’image choisie apparaît immédiatement.
- **Zoom 2D** — Utilise les boutons `−` et `+` en vue partagée ou les touches `-` et `+` dans les deux dispositions. Chaque pas fixe le niveau pour Examen et l’exportation. Réactive **Zoom automatique** pour retrouver le cadrage automatique. Ouvrir un enregistrement le réactive aussi.
- **Zoom 3D** — Les touches `-` et `+` règlent la caméra de relecture indépendamment du zoom 2D et de l’exportation.

![Vitesse et altitude en direct à côté des commandes de zoom 2D](../../images/app-map-strip.jpg)

## Mises à jour

L’application Windows installée et l’AppImage Linux téléchargent les [mises à jour](https://github.com/MrManny/drone-path/releases) en arrière-plan. À la fin du téléchargement, le bouton orange **Mise à jour prête** apparaît à côté d’**Aide** dans Archive et Examen. Ouvre la fenêtre avec ce bouton, puis choisis **Redémarrer** pour installer la mise à jour ou **Plus tard** pour continuer. Le même bouton rouvre la fenêtre. La mise à jour s’installe aussi quand tu quittes normalement, même après un échec du redémarrage. Télécharge les nouvelles versions de l’exécutable portable Windows depuis GitHub Releases.

## Aide

- **Aide → Manuel d’utilisation** ouvre ce manuel hors ligne.
- **Aide → À propos** affiche la version installée, la licence MIT et les liens vers le site et le dépôt.

Tu as trouvé un problème ou tu souhaites une nouvelle fonction ? Décris ce qui s’est passé ou ce que tu aimerais faire dans le [suivi des problèmes GitHub](https://github.com/MrManny/drone-path/issues).

## Remarques

- L’application inclut ffmpeg et ffprobe. Les clés `ffmpeg` et `ffprobe` du fichier de configuration permettent de changer les exécutables. En dernier recours, l’application consulte `PATH`.
- Les tuiles sont téléchargées à la demande et mises en cache. Consulte [Tuiles et crédits](tiles-and-attribution.md).
- L’application traite un enregistrement à la fois. Pour le traitement par lots, utilise la CLI.
