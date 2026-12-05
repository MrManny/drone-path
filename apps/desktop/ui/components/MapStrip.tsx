'use client';

import { Fragment } from 'react';
import { Settings } from 'lucide-react';

import { useLocale, useTranslation } from '../lib/i18n.js';
import { formatNumber } from '../lib/numberformat.js';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { FrameSource } from '../lib/framestore.js';
import type { TelemetrySource } from '../lib/stripreadout.js';
import { useStripTelemetry } from '../hooks/useStripTelemetry.js';
import { ZoomReadout } from './ZoomReadout.js';
import { ZoomStepper } from './ZoomStepper.js';

export interface MapStripProps {
  layout: StageLayout;
  telemetrySource?: Partial<TelemetrySource> | null;
  /** Whether the Review live telemetry readout row is enabled (default true). */
  showTelemetry?: boolean;
  /** The playhead frame the readout follows; frame 0 when omitted. */
  frame?: FrameSource;
  onOpenMapAppearance?: () => void;
  zoomControls?: ZoomControls;
  /** The level the map currently shows, as planned for the preview. */
  visibleZoom: number;
}

/** Optional footer strip below the map: inline live telemetry (only when
    enabled and available) with a Map appearance cog, plus 2D zoom controls. */
export function MapStrip({
  layout,
  telemetrySource,
  showTelemetry = true,
  frame,
  onOpenMapAppearance,
  zoomControls,
  visibleZoom,
}: MapStripProps) {
  const t = useTranslation();
  const locale = useLocale();
  const telemetry = useStripTelemetry(telemetrySource, frame, showTelemetry);
  const items: string[] = [];
  if (telemetry.speed !== null) items.push(t('mapStrip.speedValue', { value: formatNumber(locale, telemetry.speed, { fractionDigits: 1 }) }));
  if (telemetry.alt !== null) items.push(t('mapStrip.altitudeValue', { value: formatNumber(locale, telemetry.alt) }));
  const hasTelemetry = items.length > 0;

  if (!hasTelemetry && !zoomControls) return null;

  return (
    <div className="map-card-strip">
      {hasTelemetry ? (
        <div className="map-strip-telemetry">
          {items.map((text, index) => (
            <Fragment key={index}>
              {index > 0 ? <span className="map-strip-sep" aria-hidden="true">{' · '}</span> : null}
              <span>{text}</span>
            </Fragment>
          ))}
          <button
            type="button"
            className="map-strip-settings"
            aria-label={t('mapStrip.mapAppearance')}
            title={t('mapStrip.mapAppearance')}
            onClick={onOpenMapAppearance}
          >
            <Settings size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {zoomControls ? (
        <div className="map-strip-zoom">
          <span className="label">{t('mapStrip.zoom')}</span>
          {layout === 'split' ? (
            <ZoomStepper
              zoom={zoomControls.zoom}
              visibleZoom={visibleZoom}
              style={zoomControls.style}
              onStep={zoomControls.onStep}
              notice={zoomControls.notice}
            />
          ) : (
            <ZoomReadout
              zoom={zoomControls.zoom}
              visibleZoom={visibleZoom}
              notice={zoomControls.notice}
            />
          )}
          {zoomControls.notice ? (
            <span className="field-message map-zoom-message" aria-hidden="true">
              {zoomControls.notice}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
