'use client';

import { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';

import { useTranslation } from '../lib/i18n.js';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import { sameStripTelemetry, stripTelemetryAt } from '../lib/stripreadout.js';
import type { StripTelemetry, TelemetrySource } from '../lib/stripreadout.js';
import { ZoomReadout } from './ZoomReadout.js';
import { ZoomStepper } from './ZoomStepper.js';

export interface MapStripProps {
  layout: StageLayout;
  telemetry?: StripTelemetry;
  telemetrySource?: Partial<TelemetrySource>;
  subscribeFrame?: (listener: (frame: number) => void) => () => void;
  onOpenMapAppearance?: () => void;
  zoomControls?: ZoomControls;
  /** The level the map currently shows, as planned for the preview. */
  visibleZoom: number;
}

/** Optional footer strip below the map: inline live telemetry (only when
    enabled and available) with a Map appearance cog, plus 2D zoom controls. */
export function MapStrip({
  layout,
  telemetry,
  telemetrySource,
  subscribeFrame,
  onOpenMapAppearance,
  zoomControls,
  visibleZoom,
}: MapStripProps) {
  const t = useTranslation();
  const [liveState, setLiveState] = useState<{
    source: Partial<TelemetrySource> | undefined;
    value: StripTelemetry;
  }>(() => ({
    source: telemetrySource,
    value: stripTelemetryAt(telemetrySource, 0),
  }));

  useEffect(() => {
    if (telemetry || !telemetrySource || !subscribeFrame) return;
    return subscribeFrame((frame) => {
      const next = stripTelemetryAt(telemetrySource, frame);
      setLiveState((prev) =>
        prev.source === telemetrySource && sameStripTelemetry(prev.value, next)
          ? prev
          : { source: telemetrySource, value: next },
      );
    });
  }, [telemetry, telemetrySource, subscribeFrame]);

  const activeTelemetry =
    telemetry ??
    (liveState.source === telemetrySource
      ? liveState.value
      : stripTelemetryAt(telemetrySource, 0));
  const hasSpeed = activeTelemetry.speed !== null;
  const hasAlt = activeTelemetry.alt !== null;
  const hasTelemetry = hasSpeed || hasAlt;

  if (!hasTelemetry && !zoomControls) return null;

  return (
    <div className="map-card-strip">
      {hasTelemetry ? (
        <div className="map-strip-telemetry">
          {hasSpeed ? (
            <span className="map-strip-reading">
              {t('mapStrip.speedValue', { value: activeTelemetry.speed! })}
            </span>
          ) : null}
          {hasSpeed && hasAlt ? (
            <span className="map-strip-sep" aria-hidden="true">{' · '}</span>
          ) : null}
          {hasAlt ? (
            <span className="map-strip-reading">
              {t('mapStrip.altitudeValue', { value: activeTelemetry.alt! })}
            </span>
          ) : null}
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
