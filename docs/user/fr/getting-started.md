# Premiers pas

## Fonctions

Drone Path génère des vidéos de la trajectoire sur une carte à superposer aux enregistrements de drones DJI (DJI Neo 2 et modèles similaires). La cadence et le nombre d’images correspondent exactement à la source. Drone Path lit la télémétrie du flux de métadonnées CAM (DVTM) intégré, s’il existe, ou du fichier `.SRT` associé. Si un flux CAM existe mais ne contient aucune position GPS, le traitement s’arrête avec un message d’erreur explicite, sans consulter le fichier associé.

![Application de bureau avec vidéo du drone et carte de vol synchronisée](../../images/app-main-window.jpg)

*L’application affiche la carte à côté de la vidéo. La trace, la position du drone et les indicateurs suivent la même chronologie.*

## Installation

Lance la CLI depuis npm avec `npx drone-path`. Pour utiliser le code source, clone le dépôt GitHub et exécute ces commandes dans le dossier du projet.

```sh
npm ci
npm run build:cli
node packages/cli/bin/drone-path.mjs "my-flight.mp4"
```

## Prérequis

- **Node.js 24 ou 26**
- **ffmpeg et ffprobe** pour extraire la télémétrie et encoder la vidéo. L’application et le paquet npm les incluent. Tu peux préciser d’autres exécutables avec `--ffmpeg <path>` et `--ffprobe <path>`. En dernier recours, Drone Path consulte `PATH`.
  - L’installation, y compris au premier lancement de `npx drone-path`, télécharge les deux exécutables dans une étape de postinstallation (environ 250 Mo au total).
  - Avec `--omit=optional` ou une installation hors connexion, la recherche passe par `PATH`. Utilise `winget install Gyan.FFmpeg` sous Windows, `brew install ffmpeg` sous macOS ou `apt install ffmpeg` sous Linux.
- **Google Chrome ou Microsoft Edge** pour le rendu en ligne de commande ou via **Exporter la vidéo de la carte…** dans l’application. Si aucun des deux n’est installé, `npx playwright install chromium` convient aussi. Tu peux imposer un exécutable Chromium avec `--browser <path>`.
- **Accès Internet au premier lancement** pour télécharger les tuiles, ensuite conservées en cache de manière permanente (voir [Tuiles et crédits](tiles-and-attribution.md)).

## Démarrage rapide

```sh
npx drone-path "my-flight.mp4"

# Carte topographique avec altitude et vitesse en incrustation
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed
```

Le résultat est enregistré dans `out/` sous le nom `<basename>_map.mp4`. Tu peux modifier le dossier et le nom. Consulte [Ligne de commande](cli.md) pour les entrées et les options.

## Pour aller plus loin

- [Application de bureau](desktop-app.md) — examiner les vols et exporter des vidéos.
- [Ligne de commande](cli.md) — entrées, exemples et résultats.
