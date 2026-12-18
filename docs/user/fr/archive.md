# Espace Archive

Dans l’archive, tu peux indexer des dossiers d’enregistrements de drones DJI, parcourir les vols reconstitués sur une carte commune, trouver les clips tournés près d’un lieu ou qui le montrent, filtrer les vols par durée et disponibilité du GPS et exporter des traces combinées ou des cartes interactives.

## Ajouter, réanalyser et retirer des dossiers surveillés

L’application s’ouvre toujours sur l’archive. Si tu n’as encore configuré aucun dossier, la barre latérale propose **Ajouter un dossier…** et **Ouvrir un fichier…**. Pour créer ton archive, choisis **Ajouter un dossier…** ou **Fichier → Ouvrir un dossier…** dans la [barre de menus](desktop-app.md#barre-de-menus), puis sélectionne un dossier contenant tes enregistrements.

L’application mémorise le dossier et analyse son contenu et ses sous-dossiers en arrière-plan. Aux démarrages suivants, elle relance cette analyse à l’ouverture de l’archive.

Clique sur **Dossiers** au-dessus de la liste ou ouvre **Affichage → Paramètres de l’application…** pour gérer les dossiers surveillés. Le raccourci **Réanalyser** à côté de **Dossiers** permet aussi d’actualiser la liste sur place.

- **Ajouter un dossier…** ajoute un dossier à surveiller et lance son analyse.
- **Réanalyser** réindexe tous les dossiers surveillés, réutilise les enregistrements et fichiers annexes `.SRT` inchangés, réessaie de lire les clips en erreur et actualise leur disponibilité.
- Pendant l’analyse, **Annuler l’analyse** dans la zone de progression ou la fenêtre **Dossiers** interrompt le travail en conservant les clips déjà indexés.
- **Retirer** arrête la surveillance et supprime les entrées du dossier dans l’index. Les vidéos restent sur le disque.

La barre latérale affiche la progression en direct. L’index partage la base SQLite de ton compte avec `drone-path archive` (voir [Archive spatiale](cli.md#archive-spatiale)).

## Parcourir et rechercher des vols

La barre latérale regroupe les fiches illustrées selon la date de début du vol en UTC. Les vols sans date d’enregistrement apparaissent sous **Sans date**. Choisis **Plus anciens d’abord** ou **Plus récents d’abord** au-dessus de la liste pour changer l’ordre.

Saisis une partie d’un nom ou d’une étiquette dans **Rechercher des noms de fichiers ou des étiquettes** pour restreindre à la fois la liste et les traces sur la carte. La recherche ignore la casse et se combine avec les **Filtres**. Un seul clip correspondant suffit à afficher un vol. Déplie sa fiche pour voir les correspondances. Les exportations respectent les filtres actifs.

Pendant la saisie, jusqu’à huit étiquettes apparaissent avec leur nombre d’enregistrements. Celles qui commencent par ta saisie précèdent celles qui la contiennent ailleurs. La recherche par nom reste active.

Clique sur une suggestion pour filtrer par étiquette et vider le champ. Au clavier, utilise **Haut** ou **Bas** pour parcourir les suggestions, **Entrée** pour valider et **Échap** pour fermer la liste sans effacer le texte.

![Suggestions Harbor, Harbor approach et Old harbor avec le nombre d’enregistrements](../../images/app-archive-tag-suggestions.jpg)

Une fiche à clip unique ouvre directement l’enregistrement dans Examen. Déplie une fiche à plusieurs clips pour les ouvrir séparément ou les afficher dans le gestionnaire de fichiers. Les clips hors ligne restent visibles mais ne peuvent pas s’ouvrir. Si tu sélectionnes une trace sur la carte et que son vol figure dans la barre latérale, l’archive déplie le vol et fait défiler la liste jusqu’au clip.

Survole une fiche ou une ligne d’enregistrement dépliée, ou sélectionne-la au clavier, pour prévisualiser huit images du clip. Éloigne le pointeur ou déplace le focus pour retrouver la vignette fixe. Les aperçus en cache fonctionnent hors ligne. Si tu as activé la réduction des animations du système, les vignettes restent fixes.

![Fiches de vol datées dans la barre latérale à côté de la carte satellite](../../images/app-archive-workspace.jpg)

## Étiquettes des enregistrements

Tu peux attribuer librement des étiquettes aux enregistrements indexés. Clique sur l’icône d’étiquette de la fiche pour ouvrir l’éditeur. Pour un vol à plusieurs clips, déplie d’abord la fiche. Le champ **Ajouter une étiquette** propose les mêmes suggestions que la recherche. Choisis une suggestion ou appuie sur **Entrée** sans en sélectionner pour ajouter ta saisie. Sépare plusieurs étiquettes par des virgules. Clique sur **×** à côté d’une étiquette pour la retirer.

![Le champ d’ajout de l’éditeur suggère Harbor approach](../../images/app-archive-tag-editor.jpg)

Chaque fiche de vol affiche les étiquettes de ses enregistrements. Clique sur une pastille pour chercher cette étiquette exacte. Ajoute d’autres étiquettes depuis les suggestions ou les fiches pour exiger leur présence sur un même enregistrement. Tu peux toujours rechercher un nom ou une étiquette en conservant ces filtres. Clique sur une pastille sous le champ pour retirer ce seul filtre. Les étiquettes occupent une ligne par défaut. Utilise **+N autres** pour toutes les voir et **Afficher moins** pour revenir à une ligne.

![Les filtres Harbor et Evening ne gardent que l’enregistrement portant les deux étiquettes](../../images/app-archive-tag-filters.jpg)

La barre latérale, les [commandes d’étiquetage](cli.md#étiqueter-les-enregistrements) et les [outils MCP](cli.md#serveur-mcp) partagent la base de l’archive. Les modifications en ligne de commande ou via MCP apparaissent automatiquement dans la barre latérale. Seul l’index change. La vidéo reste intacte.

Les espaces en bordure de chaque étiquette sont supprimés. Chaque étiquette doit compter de 1 à 64 points de code Unicode imprimables. Les espaces internes sont permis, les tabulations et retours à la ligne interdits. Une virgule finale (`Castle,`) ou deux virgules consécutives (`Castle,,Ruins`) créent une étiquette vide et entraînent un refus. L’archive conserve la première orthographe saisie. La comparaison utilise les minuscules Unicode et reconnaît les formes canoniquement équivalentes.

Les étiquettes dépendent du nom et de la taille du fichier, indépendamment du dossier ou du lecteur. Une nouvelle analyse les retrouve après un déplacement, même si tu as retiré l’ancienne entrée. Renommer le fichier rompt ce lien. Deux fichiers de même nom et de même taille partagent leurs étiquettes.

## Ouvrir un enregistrement depuis l’archive

- Clique sur un clip disponible dans la liste, sur **Ouvrir dans Examen** dans les informations de la carte ou sur un résultat de **Qu’est-ce qui a filmé ici ?** pour ouvrir le lecteur avec un zoom automatique.
- Ouvrir un autre enregistrement remplace le contenu du lecteur et conserve le contexte de l’archive.

## Parcourir la carte des vols

À droite, la carte dessinée avec Canvas affiche toutes les traces GPS correspondantes dans une teinte neutre et les souligne au survol ou à la sélection. Pendant le chargement des tuiles, un discret message `Préparation de la carte…` apparaît en haut.

- **Regroupement** — Au niveau de `zoom` 11 ou inférieur, les clips voisins forment des groupes numérotés couleur corail. Survole un groupe pour connaître son effectif et clique pour zoomer jusqu’aux traces individuelles.
- **Départs** — Une fois le groupe déployé, un petit cercle clair à bord sombre marque la première position GPS de chaque clip, même très court. Il reste visible sur l’imagerie satellite. Cette position peut différer du lieu de décollage. Sans trace GPS, aucun cercle n’apparaît. Les départs superposés gardent un cercle numéroté. Clique pour zoomer ou choisis un enregistrement si les points coïncident ou restent confondus au zoom maximal.
- **Repérer un vol** — Survole sa fiche pour souligner sa trace visible. Une trace courte apparaît sous forme de point à sa première position visible, même sur un groupe. Quitte la fiche pour annuler la surbrillance. Le cadrage reste inchangé.
- **Sélection et détails** — Survole une trace ou son départ, ou clique dessus, pour la souligner et afficher en bas à gauche le nom du fichier, le numéro du vol, la distance et la durée. Pour un clip disponible sélectionné, tu peux aussi choisir **Ouvrir dans Examen**. Les départs sont accessibles au clavier avec `Entrée` ou `Espace`. Le centre corail du départ sélectionné s’agrandit. Les départs hors ligne ont un contour en pointillés.
- **Fond et navigation** — En haut à gauche, alterne entre **Satellite** et **Topographique**. Le réglage est partagé avec [Apparence de la carte](desktop-app.md#apparence-de-la-carte) dans Examen. En bas à droite, **Tout afficher** cadre les traces correspondantes et `+` ou `−` modifie le zoom. Voir [Tuiles et attribution](tiles-and-attribution.md) pour les sources et le cache.

![Archive compacte avec consigne de recherche et commande d’annulation](../../images/app-archive-compact.jpg)

*À la taille minimale de 1024 × 600, la consigne passe sous les commandes supérieures de la carte.*

## Recherche par point

Pour retrouver tous les enregistrements dont le drone est passé près d’un point ou dont la caméra visait cet endroit, procède ainsi.

1. Clique sur **Qu’est-ce qui a filmé ici ?** en haut à droite.
2. À l’invite **Sélectionner un point sur la carte**, clique sur un lieu. **Annuler** quitte ce mode.

Au clavier, appuie sur `Entrée` sur **Qu’est-ce qui a filmé ici ?** pour activer la carte. Place le lieu sous le réticule avec les flèches (`+` et `-` règlent le zoom), puis appuie sur `Entrée`. Avant de lancer la recherche, `Échap` permet de quitter ce mode.

Cliquer sur une trace lance aussi la recherche à cet endroit.

Le volet **Qu’est-ce qui a filmé ici ?** s’ancre en bas de la carte en laissant la barre latérale visible. Deux onglets présentent les résultats aux coordonnées choisies.

- **Enregistrements** — Ouvert par défaut, il classe par distance croissante les correspondances **Vue caméra** (`0 m`) et **Trace** dans un rayon de `50 m` à `500 m` selon le zoom.
- **Plans** — Une rangée horizontale de vignettes présente les passages continus où le point reste dans le champ. Chaque vignette utilise si possible l’image où il est le plus proche du centre. Les détails accessibles indiquent le fichier, l’intervalle, la durée, le mouvement, la fluidité, la distance moyenne estimée au centre et la stabilité du cadrage. Filtre par **Durée min.**, **Mouvement** et **Fluidité**, puis trie par **Durée**, **Fluidité** ou **Plus proche du centre**. En l’absence de projection, par exemple pour une ancienne entrée hors ligne, tu verras **Données caméra manquantes**. Les plans **Hors ligne** restent accessibles au clavier pour l’aperçu cartographique avec une explication de l’indisponibilité de la lecture.

Survole un plan ou place le focus dessus pour souligner son trajet sans déplacer la carte. Dans **Enregistrements**, fais de même sur un résultat **Vue caméra** pour voir l’emprise estimée au sol. Clique sur un plan disponible ou active-le au clavier pour ouvrir Examen en pause au début du passage. La chronologie agrandie souligne l’intervalle et la carte conserve le repère. Appuie sur `Échap` ou clique sur **Fermer** pour fermer le volet.

![Résultats de la recherche par point sur la carte satellite](../../images/app-archive-point-search.jpg)

*Le volet inférieur de **Qu’est-ce qui a filmé ici ?** classe les **Plans** et **Enregistrements** correspondant au point choisi.*

## Filtrer les enregistrements

Clique sur **Filtres** au-dessus de la liste pour afficher ou masquer les commandes. Elles restent visibles pendant le défilement. Le bouton indique le nombre de filtres actifs et les vols restent synchronisés entre liste et carte.

| Filtre | Effet |
| --- | --- |
| **Durée du vol** | Règle les deux poignées pour fixer les durées minimale et maximale incluses. La durée totale comprend tous les clips du vol. |
| **Plage de dates** | Indique éventuellement les dates **Du** et **Au** pour filtrer par jour d’enregistrement UTC, bornes incluses. |
| **Lieu ou dossier** | Saisis un fragment de chemin ou de dossier ou des coordonnées `lat, lon` pour trouver les traces dans un rayon de `5 km`. |
| **Uniquement dans la vue actuelle** | La liste suit les déplacements et le zoom de la carte et conserve les vols qui traversent la zone visible. |
| **GPS** | Choisis **Tous** pour tous les vols, **Oui** pour ceux dont au moins un clip contient une position GPS ou **Non** pour ceux sans position GPS. |

Un vol doit satisfaire tous les filtres actifs.

Clique sur **Tout effacer** dans le panneau ou à côté de **Filtres** dès qu’une recherche ou un filtre est actif pour réinitialiser tous les critères et retrouver toute la bibliothèque sur la carte et dans la liste.

## Vignettes, emplacement des fichiers et exportations

Chaque fiche affiche une vignette, le nom du premier clip, la date, la durée totale, la distance parcourue si le GPS est disponible et une icône d’état GPS. Survole le nom ou place le focus sur la fiche pour voir le nom complet. **Échap** le masque. Une icône de film remplace les vignettes indisponibles.

Déplie un vol à plusieurs clips pour voir chaque nom, durée, distance et badge d’état. **Afficher dans le dossier** sélectionne le clip disponible dans le gestionnaire de fichiers.

Pour un seul vol, sélectionne-le sur la carte et ouvre **Exporter** à côté de **Ouvrir dans Examen**.

- **Trace de vol…** ouvre **Exporter le vol** pour ce seul vol. La trace vient de l’index et reste disponible hors ligne.
- **Vidéo de la carte…** ouvre **Exporter la vidéo de la carte** pour produire le rendu de la carte et du trajet sans passer par Examen. Si le vol comporte plusieurs clips, choisis d’abord lequel utiliser. Les clips hors ligne ou illisibles sont désactivés. Le survol ou le focus en indique la raison.

Sans données GPS de vol, les deux choix et le bouton **Exporter** sont désactivés et indiquent *Aucune donnée GPS de vol*.

Clique sur **Exporter l’archive…** (icône de téléchargement au-dessus de la liste) pour ouvrir **Exporter l’archive**. Si une recherche par nom ou étiquette ou un filtre est actif, le bouton devient **Exporter les enregistrements filtrés…** et l’exportation respecte ces critères.

- **Format** — Choisis **Trace GPX (.gpx)**, **Trace GeoJSON (.geojson)**, **Trace KML (.kml)**, **Trace KMZ (.kmz)** ou **Carte HTML interactive (.html)**.
- **Masquer la zone de décollage** — Retire les portions de trace dans un rayon positif en mètres (`500 m` par défaut) autour des première et dernière positions GPS indexées de chaque vol. Sur la carte HTML, cette option retire aussi les emprises de la caméra et les libellés des clips.
- **Options HTML** — Avec **Carte HTML interactive (.html)**, active ou désactive **Inclure la vue caméra** (indisponible pendant le masquage) et **Carte hors ligne (sans fonds de carte en ligne)** pour bloquer les requêtes de tuiles externes.

Après le choix de la destination, une barre de progression reste visible dans la fenêtre jusqu’à la fin de l’exportation. Clique ensuite sur **Afficher dans le dossier** pour retrouver le fichier ou sur **Fermer**. Voir [Exporter la bibliothèque](cli.md#exporter-la-bibliothèque) pour les formats et les règles de masquage.

## Lecteurs hors ligne et enregistrements manquants

Si tu débranches un lecteur externe ou une carte SD contenant un dossier surveillé, ou si tu déplaces ou supprimes des enregistrements indexés, voici ce qui change.

- Les enregistrements manquants restent dans l’archive avec la mention **Hors ligne**. Leurs traces apparaissent en pointillés et **Qu’est-ce qui a filmé ici ?** continue de les retrouver.
- Les dossiers surveillés dont les fichiers manquent ou sont inaccessibles affichent un badge **Hors ligne** et leur nom est grisé une fois dépliés.
- L’ouverture et **Afficher dans le dossier** restent indisponibles jusqu’à ce que tu reconnectes le lecteur et cliques sur **Réanalyser**.

Pour nettoyer les entrées des fichiers définitivement déplacés ou supprimés, ouvre **Dossiers**, clique sur **Retirer les entrées hors ligne…** et confirme. Seules les traces et statistiques de télémétrie en cache des enregistrements hors ligne sont supprimées de la base. Les vidéos sur disque restent intactes.

## Navigation au clavier

Consulte les [raccourcis clavier](keyboard-shortcuts.md#archive) pour parcourir la liste avec `Haut` et `Bas`, régler les poignées de durée et fermer les résultats de recherche par point avec `Échap`.
