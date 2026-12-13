'use client';

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent, RefObject } from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

import { timelinePointerFraction, useTimelineViewport } from '../hooks/useTimelineViewport.js';
import type { FrameSource } from '../lib/framestore.js';
import { formatTime, formatTimeReadout, timelineTicks } from '../lib/frametime.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import { laneLabel, lanePlot, shotLabel, timelineReadouts, timelineTime } from '../lib/timelinedata.js';
import type { TimelineData } from '../lib/timelinedata.js';
import { timelineFrame, timelinePercent } from '../lib/timelineviewport.js';
import type { TimelineViewport } from '../lib/timelineviewport.js';
import { Filmstrip } from './Filmstrip.js';
import styles from './TimelinePanel.module.css';

export interface TimelinePanelProps {
  disabled?: boolean;
  fps?: number;
  frames?: number;
  durationSec?: number;
  maxFrame?: number;
  scrubTo?: (i: number) => void;
  scrubRef?: RefObject<HTMLInputElement | null>;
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
  frame,
  src = '',
  data,
  scrubReadout = (index) => formatTimeReadout(index, fps, durationSec),
}: TimelinePanelProps) {
  const t = useTranslation();
  const locale = useLocale();
  const headingId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const { hostRef, rulerRef, view, fitted, canZoom, canZoomIn, zoomBy, fit, onKeyDown } =
    useTimelineViewport(src, maxFrame, fps, disabled);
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
  const endSec = fps > 0 ? maxFrame / fps : 0;
  const percentAt = (time: number) => Math.max(0, Math.min(100, timelinePercent(view, time * fps)));
  const time = hover === null || fps <= 0 ? null : timelineFrame(view, hover) / fps;
  const playhead = <TimelinePlayhead frame={frame} view={view} />;
  const paths = useMemo(() => data?.lanes.map((lane) => lanePlot(lane, endSec)), [data, endSec]);
  const svgViewBox = maxFrame > 0
    ? `${view.start / maxFrame * 1000} 0 ${view.span / maxFrame * 1000} 20`
    : '0 0 1000 20';
  const seek = (input: HTMLInputElement, frameIndex: number) => {
    input.setAttribute('aria-valuetext', scrubReadout(frameIndex));
    scrubTo?.(frameIndex);
  };
  const seekAtPointer = (event: PointerEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const index = Math.round(timelineFrame(view, timelinePointerFraction(input, event.clientX)));
    if (Number(input.value) === index) return;
    input.value = String(index);
    seek(input, index);
  };
  const ticks = fitted ? timelineTicks(durationSec) : timelineViewportTicks(view, fps);
  const ruler = (
      <div className="ruler" ref={rulerRef}>
        {ticks.map((tick) => {
          const pct = timelinePercent(view, tick * fps);
          return (
            <span
              key={tick}
              className="ruler-tick"
              style={{
                left: `${Math.min(100, pct)}%`,
                transform:
                  pct < 3 ? 'none' : pct > 97 ? 'translateX(-100%)' : 'translateX(-50%)',
              }}
            >
              {Number.isInteger(tick) ? formatTime(tick) : timelineTime(tick, locale)}
            </span>
          );
        })}
      </div>
  );
  const track = (
      <div className="track">
        {disabled ? null : <Filmstrip src={src} frames={frames} fps={fps} view={fitted ? undefined : view} />}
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
          className={fitted ? undefined : styles.zoomedScrubber}
          aria-keyshortcuts={canZoom ? 'PageUp PageDown 0' : undefined}
          onChange={(event) => seek(event.currentTarget, Number(event.currentTarget.value))}
          onPointerDown={(event) => {
            if (fitted || event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            seekAtPointer(event);
          }}
          onPointerMove={(event) => {
            if (!fitted && event.currentTarget.hasPointerCapture?.(event.pointerId)) seekAtPointer(event);
          }}
        />
      </div>
  );

  return (
    <section
      className={hasData ? 'timeline timeline-with-data' : 'timeline'}
      aria-labelledby={headingId}
      ref={hostRef}
      onKeyDown={onKeyDown}
    >
      <div className="timeline-header">
        <h2 id={headingId} className="preview-title">
          {t('timelinePanel.timeline')}
        </h2>
        {activeShot ? (
          <span className="timeline-current-shot">{shotLabel(activeShot.type, t)}</span>
        ) : null}
        <div className={styles.viewportControls}>
          <button
            type="button"
            aria-label={t('timelinePanel.zoomIn')}
            title={t('timelinePanel.zoomIn')}
            disabled={!canZoomIn}
            onClick={() => zoomBy(0.5)}
          >
            <ZoomIn size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('timelinePanel.zoomOut')}
            title={t('timelinePanel.zoomOut')}
            disabled={!canZoom || fitted}
            onClick={() => zoomBy(2)}
          >
            <ZoomOut size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('timelinePanel.fitRecording')}
            title={t('timelinePanel.fitRecording')}
            disabled={!canZoom || fitted}
            onClick={fit}
          >
            <Maximize2 size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      {hasData ? (
        <div
          className="timeline-plot"
          onPointerMove={(event) => {
            if (event.pointerType === 'touch') return;
            setHover(timelinePointerFraction(event.currentTarget, event.clientX));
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
                const width = percentAt(shotEndSec) - left;
                if (width <= 0) return null;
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
                    style={{ left: `${left}%`, width: `${width}%` }}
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
              <svg aria-hidden="true" className={styles.telemetry} viewBox={svgViewBox} preserveAspectRatio="none">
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

function timelineViewportTicks(view: TimelineViewport, fps: number): number[] {
  const start = view.start / fps;
  const end = (view.start + view.span) / fps;
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600];
  const step = steps.find((candidate) => (end - start) / candidate <= 6) ?? 600;
  const ticks: number[] = [];
  for (let index = Math.ceil(start / step); index * step <= end; index += 1) {
    ticks.push(Math.round(index * step * 10) / 10);
  }
  return ticks;
}

function TimelinePlayhead({ frame, view }: { frame?: FrameSource; view: TimelineViewport }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const playhead = ref.current;
    if (!playhead) return;
    const update = () => {
      const percent = timelinePercent(view, frame?.get() ?? 0);
      playhead.hidden = percent < 0 || percent > 100;
      playhead.style.left = `${percent}%`;
    };
    update();
    return frame?.subscribe(update);
  }, [frame, view]);
  return <div className="playhead" ref={ref} aria-hidden="true" />;
}
