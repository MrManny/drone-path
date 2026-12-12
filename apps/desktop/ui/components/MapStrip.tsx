'use client';

import { Fragment } from 'react';

import { fixed } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import type { FrameSource } from '../lib/framestore.js';
import type { TelemetrySource } from '../lib/stripreadout.js';
import { useStripTelemetry } from '../hooks/useStripTelemetry.js';

export interface MapStripProps {
  telemetrySource?: Partial<TelemetrySource> | null;
  /** Whether the Review live telemetry readout row is enabled (default true). */
  showTelemetry?: boolean;
  /** The playhead frame the readout follows; frame 0 when omitted. */
  frame?: FrameSource;
}

/** Optional outside-footage telemetry below the map. */
export function MapStrip({
  telemetrySource,
  showTelemetry = true,
  frame,
}: MapStripProps) {
  const t = useTranslation();
  const telemetry = useStripTelemetry(telemetrySource, frame, showTelemetry);
  const items: string[] = [];
  if (telemetry.speed !== null) items.push(t('mapStrip.speedValue', { value: fixed(telemetry.speed, 1) }));
  if (telemetry.alt !== null) items.push(t('mapStrip.altitudeValue', { value: telemetry.alt }));
  if (items.length === 0) return null;

  return (
    <div className="map-card-strip">
      <div className="map-strip-telemetry">
        {items.map((text, index) => (
          <Fragment key={index}>
            {index > 0 ? <span className="map-strip-sep" aria-hidden="true">{' · '}</span> : null}
            <span>{text}</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
