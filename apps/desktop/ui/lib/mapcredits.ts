import type { MapStyle } from 'drone-path-engine/config';
import { TILE_SOURCES } from 'drone-path-engine/tilesources';
import { parseAttributionCredits } from 'drone-path-engine/renderer/tilesources';
import type { AttributionSegment } from 'drone-path-engine/renderer/tilesources';
import type { Translate } from '../../shared/desktop-i18n/loader.js';

export interface MapCreditState {
  mode: '2d' | '3d';
  style: MapStyle;
  buildings: boolean;
}

export interface PersistentMapCredit {
  key: string;
  label: string;
  href: string;
}

export interface MapCreditEntry {
  key: string;
  layer: string;
  segments: readonly AttributionSegment[];
}

export interface ResolvedMapCredits {
  persistent: readonly PersistentMapCredit[];
  entries: readonly MapCreditEntry[];
}

const URLS = {
  esri: 'https://www.esri.com/',
  osm: 'https://www.openstreetmap.org/copyright',
  openTopoMap: 'https://opentopomap.org',
  mapterhorn: 'https://mapterhorn.com/attribution/',
  eox: 'https://cloudless.eox.at/documentation/license',
} as const;

function stripLeadingStylePrefix(segments: readonly AttributionSegment[]): AttributionSegment[] {
  if (segments.length === 0) return [];
  const [first, ...rest] = segments;
  if (first.href !== undefined || !first.text.startsWith('Style: ')) return [...segments];
  return [{ ...first, text: first.text.slice('Style: '.length) }, ...rest];
}

/** Resolves the persistent playback-bar credits and full popover entries for
    the active map mode, style, and optional 3D layers. */
export function buildMapCredits(state: MapCreditState, t: Translate): ResolvedMapCredits {
  if (state.mode === '3d') {
    const persistent: PersistentMapCredit[] = [
      { key: 'eox', label: t('mapCredits.eoxShort'), href: URLS.eox },
    ];
    const entries: MapCreditEntry[] = [
      {
        key: 'terrain',
        layer: t('mapCredits.layerTerrain'),
        segments: [{ text: '© Mapterhorn', href: URLS.mapterhorn }],
      },
      {
        key: 'imagery',
        layer: t('mapCredits.layerImagery'),
        segments: [{ text: t('replay.imageryCredit'), href: URLS.eox }],
      },
    ];
    if (state.buildings) {
      persistent.push({ key: 'osm', label: t('mapCredits.osmShort'), href: URLS.osm });
      entries.push({
        key: 'buildings',
        layer: t('replay.buildings'),
        segments: [{ text: t('replay.buildingsCredit'), href: URLS.osm }],
      });
    }
    return { persistent, entries };
  }

  const parsed = parseAttributionCredits(TILE_SOURCES[state.style].attribution);
  if (state.style === 'topo') {
    return {
      persistent: [
        { key: 'osm', label: t('mapCredits.osmShort'), href: URLS.osm },
        { key: 'opentopomap', label: t('mapCredits.openTopoMapShort'), href: URLS.openTopoMap },
      ],
      entries: [
        {
          key: 'map-data',
          layer: t('mapCredits.layerMapData'),
          segments: parsed[0] ?? [],
        },
        {
          key: 'map-style',
          layer: t('mapCredits.layerMapStyle'),
          segments: stripLeadingStylePrefix(parsed[1] ?? []),
        },
      ],
    };
  }

  return {
    persistent: [
      { key: 'esri', label: t('mapCredits.esriShort'), href: URLS.esri },
    ],
    entries: [
      {
        key: 'imagery',
        layer: t('mapCredits.layerImagery'),
        segments: parsed[0] ?? [],
      },
    ],
  };
}
