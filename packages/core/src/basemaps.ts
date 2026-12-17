/** Raster basemap styles shared by rendered videos and archive HTML exports. */
export type BasemapStyle = 'satellite' | 'topo';

/** Provider metadata for a Leaflet-style raster tile service. */
export interface Basemap {
  url: string;
  subdomains: string[];
  attribution: string;
  maxZoom: number;
  maxNativeZoom?: number;
}

export const BASEMAPS: Record<BasemapStyle, Basemap> = {
  // Esri World Imagery (free for non-commercial use, attribution required).
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    subdomains: [''],
    attribution:
      'Imagery &copy; <a href="https://www.esri.com/">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19,
  },
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: ['a', 'b', 'c'],
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    maxZoom: 19,
    maxNativeZoom: 17,
  },
};
