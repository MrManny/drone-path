'use client';

import { useTranslation } from '../lib/i18n.js';
import type { HeadingFormat, HudLayout } from 'drone-path-engine/config';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { useSceneIsland } from '../hooks/useSceneIsland.js';
import type { ChipReadouts, HudChipId } from '../lib/chipreadouts.js';
import { exampleStateLabel } from '../lib/exampleflight.js';
import { HudChips } from './HudChips.js';
import 'leaflet/dist/leaflet.css';

interface MapAppearancePreviewProps {
  data: SceneData;
  frame: number;
  /** Without a recording the preview draws the bundled example flight. */
  isExample: boolean;
  hud: HudLayout;
  headingFormat?: HeadingFormat;
  readouts: ChipReadouts;
  altUnavailable: boolean;
  onToggleChip: (chip: HudChipId) => void;
}

/** The export frame as a live preview: the map renderer draws it, the chips
    over it double as the toggles for the on-frame readouts. */
export function MapAppearancePreview({
  data,
  frame,
  isExample,
  hud,
  headingFormat,
  readouts,
  altUnavailable,
  onToggleChip,
}: MapAppearancePreviewProps) {
  const t = useTranslation();
  const hostRef = useSceneIsland({ data, frame });
  return (
    <div>
      <div
        className="map-appearance-frame"
        style={{ aspectRatio: `${data.width} / ${data.height}` }}
      >
        <div className="scene-host" ref={hostRef} />
        <div className="preview-chips">
          <HudChips
            abbreviated
            hud={hud}
            headingFormat={headingFormat ?? data.headingFormat ?? 'arrow'}
            readouts={readouts}
            altUnavailable={altUnavailable}
            onToggle={onToggleChip}
          />
        </div>
      </div>
      <div className="map-appearance-head">
        <h3 className="preview-title">
          {isExample ? exampleStateLabel(t) : t('mapAppearancePreview.recording')}
        </h3>
        <span className="readout">{t('mapAppearancePreview.exportFrame')}</span>
      </div>
    </div>
  );
}
