'use client';

import type { CSSProperties } from 'react';

import type { HeadingFormat, MapStyle } from 'drone-path-engine/config';
import {
  EXPORT_HUD_LABELS,
  HEADING_ARROW_PATH,
  formatHeadingDegrees,
} from 'drone-path-engine/renderer/dom';
import { themeFor } from 'drone-path-engine/renderer/theme';
import { DEFAULT_LOCALE, formatNumber } from '../../shared/desktop-i18n/loader.js';
import { useLiveHudTelemetry } from '../hooks/useStripTelemetry.js';
import { chipAriaLabel } from '../lib/chipreadouts.js';
import type { FrameSource } from '../lib/framestore.js';
import { useTranslation } from '../lib/i18n.js';
import type { LiveHudSource } from '../lib/stripreadout.js';

export interface ReviewTelemetryOverlayProps {
  source?: Partial<LiveHudSource> | null;
  frame?: FrameSource;
  enabled: boolean;
  placement: 'footage' | 'map';
  style?: MapStyle;
  trailColor?: string | null;
  headingFormat?: HeadingFormat;
}

/** Live telemetry HUD chips overlaid on the Review footage or map, matching export HUD styling. */
export function ReviewTelemetryOverlay({
  source,
  frame,
  enabled,
  placement,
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
    ? ({ '--review-hud-accent': themeFor(style, trailColor).core } as CSSProperties)
    : undefined;

  return (
    <div
      className={`review-telemetry-overlay review-telemetry-hud review-telemetry-${placement}`}
      role="group"
      aria-label={t('menumodel.liveTelemetry')}
      style={chipStyle}
    >
      {telemetry.headingDeg !== null ? (
        <div
          className="review-hud-chip"
          data-chip="heading"
          aria-label={chipAriaLabel('heading', telemetry, true, t)}
        >
          <span className="label">{EXPORT_HUD_LABELS.heading}</span>
          {headingFormat === 'degrees' ? (
            <span className="num">{formatHeadingDegrees(telemetry.headingDeg)}</span>
          ) : (
            <span
              className="chip-arrow"
              aria-hidden="true"
              style={{ transform: `rotate(${telemetry.headingDeg}deg)` }}
            >
              <svg viewBox="0 0 24 24">
                <path d={HEADING_ARROW_PATH} fill="currentColor" />
              </svg>
            </span>
          )}
        </div>
      ) : null}
      {telemetry.alt !== null ? (
        <div
          className="review-hud-chip"
          data-chip="alt"
          aria-label={chipAriaLabel('alt', telemetry, true, t)}
        >
          <span className="label">{EXPORT_HUD_LABELS.alt}</span>
          <span className="num">{formatNumber(DEFAULT_LOCALE, telemetry.alt, { grouping: false })}</span>
          <span className="unit">m</span>
        </div>
      ) : null}
      {telemetry.speed !== null ? (
        <div
          className="review-hud-chip"
          data-chip="speed"
          aria-label={chipAriaLabel('speed', telemetry, true, t)}
        >
          <span className="label">{EXPORT_HUD_LABELS.speed}</span>
          <span className="num">
            {formatNumber(DEFAULT_LOCALE, telemetry.speed, { fractionDigits: 1, grouping: false })}
          </span>
          <span className="unit">m/s</span>
        </div>
      ) : null}
    </div>
  );
}
