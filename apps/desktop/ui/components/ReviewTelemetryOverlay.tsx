'use client';

import type { CSSProperties } from 'react';

import type { HeadingFormat, MapStyle } from 'drone-path-engine/config';
import { EXPORT_HUD_LABELS, HEADING_ARROW_PATH } from 'drone-path-engine/renderer/dom';
import { themeFor } from 'drone-path-engine/renderer/theme';
import { DEFAULT_LOCALE, tEnglish } from '../../shared/desktop-i18n/loader.js';
import { useLiveHudTelemetry } from '../hooks/useStripTelemetry.js';
import type { ChipReadouts, HudChipId } from '../lib/chipreadouts.js';
import { chipAriaLabel, chipUnits, formatChipValue } from '../lib/chipreadouts.js';
import type { FrameSource } from '../lib/framestore.js';
import { useTranslation } from '../lib/i18n.js';
import type { LiveHudSource } from '../lib/stripreadout.js';

export interface ReviewTelemetryOverlayProps {
  source?: Partial<LiveHudSource> | null;
  frame?: FrameSource;
  enabled: boolean;
  style?: MapStyle;
  trailColor?: string | null;
  headingFormat?: HeadingFormat;
}

function readingOf(chip: HudChipId, readouts: ChipReadouts): number | null {
  if (chip === 'heading') return readouts.headingDeg;
  return chip === 'alt' ? readouts.alt : readouts.speed;
}

// The units mirror the English export HUD, like the abbreviated Map Appearance preview.
const UNITS = chipUnits(tEnglish);

/** Live telemetry HUD chips overlaid on the Review footage. */
export function ReviewTelemetryOverlay({
  source,
  frame,
  enabled,
  style,
  trailColor = null,
  headingFormat = 'arrow',
}: ReviewTelemetryOverlayProps) {
  const t = useTranslation();
  const telemetry = useLiveHudTelemetry(source, frame, enabled);
  if (!enabled) return null;
  const hasAny =
    telemetry.headingDeg !== null || telemetry.alt !== null || telemetry.speed !== null;
  if (!hasAny) return null;

  const chipStyle = style
    ? ({ '--hud-readout-accent': themeFor(style, trailColor).core } as CSSProperties)
    : undefined;

  return (
    <div
      className="review-telemetry-overlay hud-readout-stack review-telemetry-footage"
      role="group"
      aria-label={t('menumodel.liveTelemetry')}
      style={chipStyle}
    >
      {(['heading', 'alt', 'speed'] as const).map((chip) =>
        readingOf(chip, telemetry) === null ? null : (
          <div key={chip} className="hud-readout" aria-label={chipAriaLabel(chip, telemetry, true, t)}>
            <span className="label">{EXPORT_HUD_LABELS[chip]}</span>
            {chip === 'heading' && headingFormat === 'arrow' ? (
              <span
                className="chip-arrow"
                aria-hidden="true"
                style={{ transform: `rotate(${telemetry.headingDeg}deg)` }}
              >
                <svg viewBox="0 0 24 24">
                  <path d={HEADING_ARROW_PATH} fill="currentColor" />
                </svg>
              </span>
            ) : (
              <span className="num">{formatChipValue(chip, telemetry, DEFAULT_LOCALE, headingFormat)}</span>
            )}
            {UNITS[chip] ? <span className="unit">{UNITS[chip]}</span> : null}
          </div>
        ),
      )}
    </div>
  );
}
