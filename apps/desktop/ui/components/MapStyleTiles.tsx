'use client';

import { useTranslation } from '../lib/i18n.js';
import { MAP_STYLE_VALUES } from 'drone-path-engine/config';
import type { MapStyle } from 'drone-path-engine/config';
import { styleLabels } from '../lib/settings.js';

interface MapStyleTilesProps {
  value: MapStyle;
  onChange: (style: MapStyle) => boolean;
}

/** Map style as compact choice buttons. */
export function MapStyleTiles({ value, onChange }: MapStyleTilesProps) {
  const t = useTranslation();
  const labels = styleLabels(t);
  return (
    <div className="map-style-tiles" role="group" aria-label={t('mapStyleTiles.mapStyle')}>
      {MAP_STYLE_VALUES.map((style) => (
        <button
          key={style}
          type="button"
          className="map-style-tile"
          aria-pressed={value === style}
          onClick={() => onChange(style)}
        >
          <span className="map-style-label">{labels[style]}</span>
        </button>
      ))}
    </div>
  );
}
