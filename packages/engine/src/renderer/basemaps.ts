// Generated from packages/core/src/basemaps.ts by scripts/generate-renderer-basemaps.mjs; do not edit.
import type { Basemap, BasemapStyle } from 'drone-path-core/basemaps';

export const BASEMAPS: Record<BasemapStyle, Basemap> = {
  "satellite": {
    "url": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    "subdomains": [
      ""
    ],
    "attribution": "Imagery &copy; <a href=\"https://www.esri.com/\">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community",
    "maxZoom": 19
  },
  "topo": {
    "url": "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    "subdomains": [
      "a",
      "b",
      "c"
    ],
    "attribution": "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors, SRTM | Style: &copy; <a href=\"https://opentopomap.org\">OpenTopoMap</a> (CC-BY-SA)",
    "maxZoom": 19,
    "maxNativeZoom": 17
  }
};
