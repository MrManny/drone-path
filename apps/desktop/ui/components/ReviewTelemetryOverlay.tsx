'use client';

import { Fragment } from 'react';
import type { CSSProperties } from 'react';

import type { MapStyle } from 'drone-path-engine/config';
import { EXPORT_HUD_LABELS } from 'drone-path-engine/renderer/dom';
import { themeFor } from 'drone-path-engine/renderer/theme';
import { DEFAULT_LOCALE, fixed, formatNumber } from '../../shared/desktop-i18n/loader.js';
import { useLiveHudTelemetry, useStripTelemetry } from '../hooks/useStripTelemetry.js';
import { chipAriaLabel } from '../lib/chipreadouts.js';
import type { FrameSource } from '../lib/framestore.js';
import { useTranslation } from '../lib/i18n.js';
import type { LiveHudSource, TelemetrySource } from '../lib/stripreadout.js';

export interface ReviewFootageTelemetryOverlayProps {
  source?: Partial<TelemetrySource> | null;
  frame?: FrameSource;
  enabled: boolean;
}

/** Live telemetry readout pill overlaid on the drone footage in Review. */
export function ReviewFootageTelemetryOverlay({
  source,
  frame,
  enabled,
}: ReviewFootageTelemetryOverlayProps) {
  const t = useTranslation();
  const telemetry = useStripTelemetry(source, frame, enabled);
  if (!enabled) return null;
  const items: string[] = [];
  if (telemetry.speed !== null) items.push(t('mapStrip.speedValue', { value: fixed(telemetry.speed, 1) }));
  if (telemetry.alt !== null) items.push(t('mapStrip.altitudeValue', { value: telemetry.alt }));
  if (items.length === 0) return null;

  return (
    <div
      className="review-telemetry-overlay review-telemetry-footage"
      role="group"
      aria-label={t('menumodel.liveTelemetry')}
    >
      {items.map((text, index) => (
        <Fragment key={index}>
          {index > 0 ? <span className="review-telemetry-sep" aria-hidden="true">{' · '}</span> : null}
          <span>{text}</span>
        </Fragment>
      ))}
    </div>
  );
}

export interface ReviewMapTelemetryOverlayProps {
  source?: Partial<LiveHudSource> | null;
  frame?: FrameSource;
  enabled: boolean;
  style: MapStyle;
  trailColor: string | null;
}

/** Live telemetry HUD chips overlaid on the Review map, matching map video export styling. */
export function ReviewMapTelemetryOverlay({
  source,
  frame,
  enabled,
  style,
  trailColor,
}: ReviewMapTelemetryOverlayProps) {
  const t = useTranslation();
  const telemetry = useLiveHudTelemetry(source, frame, enabled);
  if (!enabled) return null;
  const hasAny =
    telemetry.headingDeg !== null || telemetry.alt !== null || telemetry.speed !== null;
  if (!hasAny) return null;

  const accent = themeFor(style, trailColor).core;
  const chipStyle = { '--review-hud-accent': accent } as CSSProperties;

  return (
    <div
      className="review-telemetry-overlay review-telemetry-map"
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
          <span
            className="chip-arrow"
            aria-hidden="true"
            style={{ transform: `rotate(${telemetry.headingDeg}deg)` }}
          >
            ▲
          </span>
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
