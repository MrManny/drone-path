'use client';

import { useCallback, useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';

import type { FrameSource } from '../lib/framestore.js';
import { formatTime, formatTimeReadout, timelineTicks } from '../lib/frametime.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import { laneLabel, lanePlot, shotLabel, timelineReadouts, timelineTime } from '../lib/timelinedata.js';
import type { TimelineData } from '../lib/timelinedata.js';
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
  frame?: FrameSource;
  src?: string;
  data?: TimelineData;
  scrubReadout?: (index: number) => string;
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
  frame,
  src = '',
  data,
  scrubReadout = (index) => formatTimeReadout(index, fps, durationSec),
}: TimelinePanelProps) {
  const t = useTranslation();
  const locale = useLocale();
  const headingId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const hasData = !disabled && data !== undefined && (data.lanes.length > 0 || data.shots.length > 0);
  const subscribe = useCallback(
    (onStoreChange: () => void) => (frame ? frame.subscribe(onStoreChange) : () => {}),
    [frame],
  );
  const activeShotIndex = useSyncExternalStore(
    subscribe,
    () => {
      if (!hasData || !data || data.shots.length === 0 || !(fps > 0) || !frame) return -1;
      const tSec = frame.get() / fps;
      return data.shots.findIndex(
        ({ startSec, endSec: shotEnd }, index) =>
          tSec >= startSec && (tSec < shotEnd || (index === data.shots.length - 1 && tSec <= shotEnd)),
      );
    },
    () => -1,
  );
  const activeShot = activeShotIndex >= 0 ? data?.shots[activeShotIndex] : undefined;
  const bandPct = (i: number): number => (maxFrame > 0 ? (i / maxFrame) * 100 : 0);
  const endSec = fps > 0 ? maxFrame / fps : 0;
  const percentAt = (time: number) => endSec > 0 ? Math.max(0, Math.min(100, time / endSec * 100)) : 0;
  const time = hover === null ? null : hover * endSec;
  const playhead = <div className="playhead" ref={playheadRef} aria-hidden="true" />;
  const paths = useMemo(() => data?.lanes.map((lane) => lanePlot(lane, endSec)), [data, endSec]);
  const ruler = (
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
  );
  const track = (
      <div className="track">
        {disabled ? null : <Filmstrip src={src} frames={frames} fps={fps} />}
        {!hasData && playhead}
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
            e.currentTarget.setAttribute('aria-valuetext', scrubReadout(frame));
            scrubTo?.(frame);
          }}
        />
      </div>
  );

  return (
    <section className={hasData ? 'timeline timeline-with-data' : 'timeline'} aria-labelledby={headingId}>
      <div className="timeline-header">
        <h2 id={headingId} className="preview-title">
          {t('timelinePanel.timeline')}
        </h2>
        {activeShot ? (
          <span className="timeline-current-shot">{shotLabel(activeShot.type, t)}</span>
        ) : null}
      </div>
      {hasData ? (
        <div
          className="timeline-plot"
          onPointerMove={(event) => {
            if (event.pointerType === 'touch') return;
            const { left, width } = event.currentTarget.getBoundingClientRect();
            if (width > 0) setHover(Math.max(0, Math.min(1, (event.clientX - left) / width)));
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ruler}
          {track}
          {data.shots.length > 0 && (
            <div className="timeline-lane timeline-shots" role="group" aria-label={t('timelinePanel.shots')}>
              <span className="timeline-lane-label" aria-hidden="true">{t('timelinePanel.shots')}</span>
              {data.shots.map(({ type, startSec, endSec: shotEndSec }, index) => {
                const label = shotLabel(type, t);
                const left = percentAt(startSec);
                if (left >= 100 || shotEndSec <= startSec) return null;
                const precedingFrame = Math.floor(startSec * fps);
                const startFrame = precedingFrame / fps < startSec ? precedingFrame + 1 : precedingFrame;
                return (
                  <button
                    key={index}
                    type="button"
                    className="timeline-shot"
                    data-shot={type}
                    data-active={index === activeShotIndex ? 'true' : undefined}
                    aria-label={t('timelinePanel.seekShot', { label, time: timelineTime(startSec, locale) })}
                    style={{ left: `${left}%`, width: `${percentAt(shotEndSec) - left}%` }}
                    onClick={() => scrubTo?.(startFrame)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          {data.lanes.map(({ metric }, index) => (
            <div key={metric} className="timeline-lane" data-metric={metric}>
              <span className="timeline-lane-label">{laneLabel(metric, t)}</span>
              <svg aria-hidden="true" viewBox="0 0 1000 20" preserveAspectRatio="none">
                <path d={paths?.[index]} vectorEffect="non-scaling-stroke" />
              </svg>
            </div>
          ))}
          {playhead}
          {hover !== null && time !== null && (
            <>
              <div className="timeline-hover-line" style={{ left: `${hover * 100}%` }} aria-hidden="true" />
              <div
                className="timeline-tooltip"
                role="tooltip"
                style={{ left: `clamp(0px, ${hover * 100}% - 100px, 100% - 200px)` }}
              >
                <strong>{timelineTime(time, locale)}</strong>
                <dl>
                  {timelineReadouts(data, time, t, locale).map(({ label, reading }) => (
                    <div key={label}><dt>{label}</dt><dd>{reading}</dd></div>
                  ))}
                </dl>
              </div>
            </>
          )}
        </div>
      ) : <>{ruler}{track}</>}
    </section>
  );
}
