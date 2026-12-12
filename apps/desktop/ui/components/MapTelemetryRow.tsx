'use client';

import { HEADING_ARROW_PATH } from 'drone-path-engine/renderer/dom';
import type { HeadingFormat } from 'drone-path-engine/config';
import { useLiveHudTelemetry } from '../hooks/useStripTelemetry.js';
import { chipAriaLabel, chipNames, chipUnits, formatChipValue } from '../lib/chipreadouts.js';
import type { HudChipId } from '../lib/chipreadouts.js';
import type { FrameSource } from '../lib/framestore.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import type { LiveHudSource } from '../lib/stripreadout.js';

const CHANNELS: readonly HudChipId[] = ['heading', 'alt', 'speed'];

interface MapTelemetryRowProps {
  source?: Partial<LiveHudSource> | null;
  frame?: FrameSource;
  enabled: boolean;
  headingFormat?: HeadingFormat;
}

export function MapTelemetryRow({ source, frame, enabled, headingFormat = 'arrow' }: MapTelemetryRowProps) {
  const t = useTranslation();
  const locale = useLocale();
  const telemetry = useLiveHudTelemetry(source, frame, enabled);
  if (telemetry.headingDeg === null && telemetry.alt === null && telemetry.speed === null) return null;

  const names = chipNames(t);
  const units = chipUnits(t);
  return (
    <div className="review-telemetry-map" role="group" aria-label={t('menumodel.liveTelemetry')}>
      {CHANNELS.map((channel) => {
        const value = channel === 'heading' ? telemetry.headingDeg : telemetry[channel];
        return (
          <div
            className="map-telemetry-cell"
            role="group"
            key={channel}
            aria-label={chipAriaLabel(channel, telemetry, true, t)}
          >
            <span className="label" aria-hidden="true">{names[channel]}</span>
            <span className="num" aria-hidden="true">
              {value === null ? '—' : channel === 'heading' && headingFormat === 'arrow' ? (
                <svg viewBox="0 0 24 24" style={{ transform: `rotate(${value}deg)` }}>
                  <path d={HEADING_ARROW_PATH} fill="currentColor" />
                </svg>
              ) : (
                <>
                  {formatChipValue(channel, telemetry, locale, headingFormat)}
                  {units[channel] ? <span className="unit">{units[channel]}</span> : null}
                </>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
