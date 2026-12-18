# Tuiles et crédits

## Sources

- `satellite` utilise Esri World Imagery avec la mention *Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community*. Les limites d’utilisation d’Esri s’appliquent.
- `topo` utilise OpenTopoMap avec la mention *© OpenStreetMap contributors, SRTM | Style: © OpenTopoMap (CC-BY-SA)*.

## Téléchargement et cache

Chaque image cartographique exportée contient les crédits. Dans le lecteur de l’application, les crédits des couches actives et le bouton **Crédits de la carte** figurent dans la barre de lecture sous la vidéo. Drone Path limite le téléchargement à environ 2,5 requêtes par seconde, utilise un `User-Agent` personnalisé et conserve les tuiles en cache de façon permanente. Il réessaie les téléchargements en échec au prochain lancement.
