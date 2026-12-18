# Fichier de configuration

## Emplacement

Drone Path recherche les options dans un fichier `.dronepath.json` en remontant depuis le répertoire de travail. Tu peux aussi préciser un fichier avec `--config <path>`.

L’application de bureau lit `.dronepath.json` uniquement dans le répertoire de données de l’utilisateur (`%LOCALAPPDATA%/drone-path/` si `LOCALAPPDATA` est définie, sinon `~/.cache/drone-path/`).

## Clés

Toutes les clés sont facultatives. En leur absence, les valeurs de la [référence de la CLI et de la configuration](cli-reference.md) s’appliquent. Les options de la ligne de commande priment sur le fichier, qui prime sur les valeurs intégrées. Le fichier `.dronepath.example.json` du dépôt présente les paramètres de rendu actifs.

La clé `trailColor` accepte la même valeur hexadécimale RVB ou RVBA que `--trail-color`. Utilise `null` pour conserver la couleur du tracé du style de carte. L’ancienne clé `trail` reste invalide.

`trackOut` correspond à `--track-out`. L’extension du chemin de fichier fourni détermine le format de la trace. Son ancien alias `telemetryJson` produit le même résultat que `trackOut` avec l’extension `.json`, affiche un avertissement et disparaîtra dans une prochaine version. Les deux noms désignent la même option. Leur utilisation simultanée provoque une erreur, même si tu les répartis entre le fichier et la ligne de commande.
