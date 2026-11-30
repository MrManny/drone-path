'use client';

import { useTranslation } from '../lib/i18n.js';
import { useId } from 'react';
import type { RefObject } from 'react';

import { formatTime, formatTimeReadout, timelineTicks } from '../lib/frametime.js';
import { Filmstrip } from './Filmstrip.js';

export interface TimelinePanelProps {
  disabled?: boolean;
  fps?: number;
  frames?: number;
  durationSec?: number;
  maxFrame?: number;
  scrubTo?: (i: number) => void;
  scrubRef?: RefObject<HTMLInputElement | null>;
  playheadRef?: RefObject<HTMLDivElement | null>;
  src?: string;
}

export function TimelinePanel({
  disabled = false,
  fps = 0,
  frames = 0,
  durationSec = 0,
  maxFrame = 0,
  scrubTo,
  scrubRef,
  playheadRef,
  src = '',
}: TimelinePanelProps) {
  const t = useTranslation();
  const headingId = useId();
  const bandPct = (i: number): number => (maxFrame > 0 ? (i / maxFrame) * 100 : 0);

  return (
    <section className="timeline" aria-labelledby={headingId}>
      <div className="timeline-header">
        <div className="timeline-heading">
          <h2 id={headingId} className="preview-title">
            {t('timelinePanel.timeline')}
          </h2>
        </div>
      </div>
      <div className="ruler">
        {timelineTicks(durationSec).map((tick) => {
          const pct = bandPct(Math.round(tick * fps));
          return (
            <span
              key={tick}
              className="ruler-tick"
              style={{
                left: `${Math.min(100, pct)}%`,
                transform:
                  pct <= 0 ? 'none' : pct >= 100 ? 'translateX(-100%)' : 'translateX(-50%)',
              }}
            >
              {formatTime(tick)}
            </span>
          );
        })}
      </div>
      <div className="track">
        {disabled ? null : <Filmstrip src={src} frames={frames} fps={fps} />}
        <div className="playhead" ref={playheadRef} />
        <input
          ref={scrubRef}
          type="range"
          aria-label={t('timelinePanel.playbackPosition')}
          min={0}
          max={maxFrame}
          step={1}
          defaultValue={0}
          disabled={disabled}
          onChange={(e) => {
            const frame = Number(e.currentTarget.value);
            // Keyboard scrubbing announces the time, not the raw frame index.
            e.currentTarget.setAttribute('aria-valuetext', formatTimeReadout(frame, fps, durationSec));
            scrubTo?.(frame);
          }}
        />
      </div>
    </section>
  );
}
