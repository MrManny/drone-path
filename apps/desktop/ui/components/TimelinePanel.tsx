'use client';

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent, RefObject } from 'react';
import { Activity, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { SharpnessProgress } from '../../shared/ipc.js';

import { timelinePointerFraction, useTimelineViewport } from '../hooks/useTimelineViewport.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import type { FrameSource } from '../lib/framestore.js';
import { formatTime, formatTimeReadout, timelineTicks, timelineViewportTicks } from '../lib/frametime.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import {
  laneLabel,
  lanePlot,
  shotAt,
  shotIndexAt,
  shotLabel,
  shotMetadataReadouts,
  timelineReadouts,
  timelineTime,
} from '../lib/timelinedata.js';
import type { Metric, TimelineData } from '../lib/timelinedata.js';
import { shotSegmentLayout } from '../lib/shotmotion.js';
import { timelineFrame, timelinePercent } from '../lib/timelineviewport.js';
import type { TimelineViewport } from '../lib/timelineviewport.js';
import { Filmstrip } from './Filmstrip.js';
import { ShotMotionIcon } from './ShotMotionIcon.js';
import styles from './TimelinePanel.module.css';

export interface TimelinePanelProps {
  disabled?: boolean;
  offline?: boolean;
  fps?: number;
  frames?: number;
  durationSec?: number;
  maxFrame?: number;
  scrubTo?: (i: number) => void;
  scrubRef?: RefObject<HTMLInputElement | null>;
  frame?: FrameSource;
  src?: string;
  data?: TimelineData;
  highlightRange?: TimelineInitialRange | null;
  scrubReadout?: (index: number) => string;
  sharpnessProgress?: SharpnessProgress | null;
  onAnalyzeSharpness?: () => void;
  onCancelSharpness?: () => void;
}

export function TimelinePanel({
  disabled = false,
  offline = false,
  fps = 0,
  frames = 0,
  durationSec = 0,
  maxFrame = 0,
  scrubTo,
  scrubRef,
  frame,
  src = '',
  data,
  highlightRange = null,
  scrubReadout = (index) => formatTimeReadout(index, fps, durationSec),
  sharpnessProgress = null,
  onAnalyzeSharpness,
  onCancelSharpness,
}: TimelinePanelProps) {
  const t = useTranslation();
  const locale = useLocale();
  const headingId = useId();
  const shotIdPrefix = useId();
  const [hover, setHover] = useState<number | null>(null);
  const [hoveredShotIndex, setHoveredShotIndex] = useState<number | null>(null);
  const [focusedShotIndex, setFocusedShotIndex] = useState<number | null>(null);
  const [focusedMetric, setFocusedMetric] = useState<Metric | null>(null);
  const shotsLaneRef = useRef<HTMLDivElement>(null);
  const [shotsLaneWidth, setShotsLaneWidth] = useState(0);
  const { hostRef, rulerRef, view, fitted, canZoom, canZoomIn, zoomBy, fit, onKeyDown } =
    useTimelineViewport(src, maxFrame, fps, disabled, highlightRange);
  const hasData = !disabled && data !== undefined && (data.lanes.length > 0 || data.shots.length > 0);
  const hasSharpnessLane = Boolean(data?.lanes.some((lane) => lane.metric === 'sharpness'));
  const showSharpnessOptIn = !disabled && !hasSharpnessLane && Boolean(onAnalyzeSharpness);
  const hasPlot = hasData || showSharpnessOptIn;
  const sharpnessRunning = sharpnessProgress?.phase === 'running';
  const sharpnessPct =
    sharpnessRunning &&
    sharpnessProgress?.currentSec !== undefined &&
    sharpnessProgress?.durationSec &&
    sharpnessProgress.durationSec > 0
      ? Math.max(0, Math.min(100, Math.round((sharpnessProgress.currentSec / sharpnessProgress.durationSec) * 100)))
      : null;
  const hasCenterDistance = Boolean(data?.lanes.some((lane) => lane.metric === 'centerDistance'));
  const shotCount = data?.shots.length ?? 0;
  useLayoutEffect(() => {
    if (!hasData || shotCount === 0) return;
    const lane = shotsLaneRef.current;
    if (!lane) return;
    const syncWidth = (entries?: ResizeObserverEntry[]) => {
      const rectWidth = lane.getBoundingClientRect().width;
      const next = rectWidth > 0 ? rectWidth : (entries?.[0]?.contentRect?.width ?? 0);
      setShotsLaneWidth((prev) => (prev === next ? prev : next));
    };
    syncWidth();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver((entries) => syncWidth(entries));
    observer.observe(lane);
    return () => observer.disconnect();
  }, [hasData, shotCount, hasCenterDistance]);
  const subscribe = useCallback(
    (onStoreChange: () => void) => (frame ? frame.subscribe(onStoreChange) : () => {}),
    [frame],
  );
  const activeShotIndex = useSyncExternalStore(
    subscribe,
    () => {
      if (!hasData || !data || data.shots.length === 0 || !(fps > 0) || !frame) return -1;
      return shotIndexAt(data.shots, frame.get() / fps);
    },
    () => -1,
  );
  const currentFrame = useSyncExternalStore(
    subscribe,
    () => (focusedMetric === 'centerDistance' ? frame?.get() ?? 0 : 0),
    () => 0,
  );
  const activeShot = activeShotIndex >= 0 ? data?.shots[activeShotIndex] : undefined;
  const endSec = fps > 0 ? maxFrame / fps : 0;
  const percentAt = (valueTime: number) => Math.max(0, Math.min(100, timelinePercent(view, valueTime * fps)));
  const pointerTime = hover === null || fps <= 0 ? null : timelineFrame(view, hover) / fps;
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
  // Hover moves re-render the panel at pointer rate; keep hover-independent subtrees stable.
  const ruler = useMemo(() => {
    const ticks = fitted ? timelineTicks(durationSec) : timelineViewportTicks(view, fps);
    return (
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
  }, [fitted, durationSec, view, fps, rulerRef, locale]);
  const filmstrip = useMemo(
    () => (disabled || offline || !src ? null : <Filmstrip src={src} frames={frames} fps={fps} view={fitted ? undefined : view} />),
    [disabled, offline, src, frames, fps, fitted, view],
  );
  const track = (
      <div className="track">
        {filmstrip}
        {!hasPlot && playhead}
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

  const shots = data?.shots;
  const shotsLane = useMemo(() => {
    if (!shots || shots.length === 0) return null;
    const percentAt = (valueTime: number) => Math.max(0, Math.min(100, timelinePercent(view, valueTime * fps)));
    return (
      <div
        ref={shotsLaneRef}
        className="timeline-lane timeline-shots"
        role="group"
        aria-label={t('timelinePanel.shots')}
      >
        <span className="timeline-lane-label" aria-hidden="true">{t('timelinePanel.shots')}</span>
        {shots.map((shot, index) => {
          const { type, startSec, endSec: shotEndSec } = shot;
          const label = shotLabel(type, t);
          const left = percentAt(startSec);
          const width = percentAt(shotEndSec) - left;
          if (width <= 0) return null;
          const { mode, borderInlineEndWidthPx } = shotSegmentLayout(width, shotsLaneWidth, label);
          const precedingFrame = Math.floor(startSec * fps);
          const startFrame = precedingFrame / fps < startSec ? precedingFrame + 1 : precedingFrame;
          const meta = shotMetadataReadouts(shot, t, locale);
          const descId = `${shotIdPrefix}-shot-desc-${index}`;
          const modeClass =
            mode === 'full' ? styles.shotFull : mode === 'icon' ? styles.shotIcon : styles.shotCompact;
          return (
            <span key={index} className="timeline-shot-wrap">
              <button
                type="button"
                className={`timeline-shot ${styles.shotButton} ${modeClass}`}
                data-shot={type}
                data-mode={mode}
                data-active={index === activeShotIndex ? 'true' : undefined}
                aria-label={t('timelinePanel.seekShot', { label, time: timelineTime(startSec, locale) })}
                aria-describedby={descId}
                style={{
                  left: `${left}%`,
                  width: `${width}%`,
                  borderInlineEndWidth:
                    borderInlineEndWidthPx !== undefined ? `${borderInlineEndWidthPx}px` : undefined,
                }}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'touch') return;
                  setHoveredShotIndex(index);
                }}
                onPointerLeave={() => setHoveredShotIndex((prev) => (prev === index ? null : prev))}
                onFocus={() => setFocusedShotIndex(index)}
                onBlur={() => setFocusedShotIndex((prev) => (prev === index ? null : prev))}
                onClick={() => scrubTo?.(startFrame)}
              >
                {mode !== 'compact' ? (
                  <ShotMotionIcon type={type} className={styles.motionIcon} />
                ) : null}
                {mode === 'full' ? <span className={styles.shotLabel}>{label}</span> : null}
              </button>
              <span id={descId} className="sr-only">
                {t('timelinePanel.shotAccessibleDetails', {
                  type: meta.type,
                  range: meta.range,
                  smoothness: meta.smoothness,
                  exposure: meta.exposure,
                })}
              </span>
            </span>
          );
        })}
      </div>
    );
  }, [shots, view, fps, shotsLaneWidth, activeShotIndex, t, locale, shotIdPrefix, scrubTo]);

  const highlightLeft = highlightRange && fps > 0 ? percentAt(highlightRange.startSec) : 0;
  const highlightRight = highlightRange && fps > 0 ? percentAt(highlightRange.endSec) : 0;
  const highlightWidth = highlightRight - highlightLeft;

  const focusedShot = hasData && focusedShotIndex !== null ? data?.shots[focusedShotIndex] : undefined;
  const hoveredShot = hasData && hoveredShotIndex !== null ? data?.shots[hoveredShotIndex] : undefined;
  const inspectedShot = hoveredShot ?? focusedShot;
  const headerShot = inspectedShot ?? activeShot;

  let tooltipFraction: number | null = null;
  let tooltipTime: number | null = null;
  let tooltipShot = undefined;
  if (hover !== null && pointerTime !== null) {
    tooltipFraction = hover;
    tooltipTime = pointerTime;
    tooltipShot = hoveredShot ?? (data ? shotAt(data.shots, pointerTime) : undefined);
  } else if (focusedShot && fps > 0) {
    const viewStartSec = view.start / fps;
    const viewEndSec = (view.start + view.span) / fps;
    const clampedMidSec =
      (Math.max(focusedShot.startSec, viewStartSec) + Math.min(focusedShot.endSec, viewEndSec)) / 2;
    tooltipFraction = Math.max(0, Math.min(1, timelinePercent(view, clampedMidSec * fps) / 100));
    tooltipTime = focusedShot.startSec;
    tooltipShot = focusedShot;
  } else if (focusedMetric === 'centerDistance' && fps > 0) {
    const playheadSec = currentFrame / fps;
    tooltipFraction = Math.max(0, Math.min(1, timelinePercent(view, currentFrame) / 100));
    tooltipTime = playheadSec;
    tooltipShot = data ? shotAt(data.shots, playheadSec) : undefined;
  }

  const tooltipReadouts =
    data && tooltipTime !== null
      ? timelineReadouts(data, tooltipTime, t, locale).filter(
          ({ label }) => !(tooltipShot && label === t('timelinePanel.shots')),
        )
      : [];
  const tooltipShotMeta = tooltipShot ? shotMetadataReadouts(tooltipShot, t, locale) : null;

  const timelineClasses = [
    'timeline',
    hasPlot ? 'timeline-with-data' : '',
    hasCenterDistance ? 'timeline-has-center-distance' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      className={timelineClasses}
      aria-labelledby={headingId}
      ref={hostRef}
      onKeyDown={onKeyDown}
    >
      <div className="timeline-header">
        <h2 id={headingId} className={`preview-title ${styles.timelineTitle}`}>
          {t('timelinePanel.timeline')}
        </h2>
        {headerShot ? (
          <span
            className={`timeline-current-shot ${styles.currentShot}`}
            data-inspected={inspectedShot ? 'true' : undefined}
          >
            <ShotMotionIcon type={headerShot.type} className={styles.motionIcon} />
            <span className={styles.currentShotText}>
              {inspectedShot
                ? `${shotLabel(inspectedShot.type, t)} · ${t('timelinePanel.shotRange', {
                    start: timelineTime(inspectedShot.startSec, locale),
                    end: timelineTime(inspectedShot.endSec, locale),
                  })}`
                : shotLabel(headerShot.type, t)}
            </span>
          </span>
        ) : null}
        <div className={styles.viewportControls}>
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
            aria-label={t('timelinePanel.zoomIn')}
            title={t('timelinePanel.zoomIn')}
            disabled={!canZoomIn}
            onClick={() => zoomBy(0.5)}
          >
            <ZoomIn size={15} aria-hidden="true" />
          </button>
          {canZoom && !fitted ? (
            <button
              type="button"
              aria-label={t('timelinePanel.fitRecording')}
              title={t('timelinePanel.fitRecording')}
              onClick={fit}
            >
              <Maximize2 size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      {hasPlot ? (
        <div
          className="timeline-plot"
          onPointerMove={(event) => {
            if (event.pointerType === 'touch') return;
            setHover(timelinePointerFraction(event.currentTarget, event.clientX));
          }}
          onPointerLeave={() => {
            setHover(null);
            setHoveredShotIndex(null);
          }}
        >
          {highlightRange && highlightWidth > 0 ? (
            <div
              className="timeline-range-highlight"
              data-highlighted="true"
              style={{ left: `${highlightLeft}%`, width: `${highlightWidth}%` }}
              aria-hidden="true"
            />
          ) : null}
          {ruler}
          {track}
          {shotsLane}
          {(data?.lanes ?? []).map(({ metric }, index) => {
            const isCenterDistance = metric === 'centerDistance';
            return (
              <div
                key={metric}
                className="timeline-lane"
                data-metric={metric}
                tabIndex={isCenterDistance ? 0 : undefined}
                role={isCenterDistance ? 'group' : undefined}
                aria-label={isCenterDistance ? t('timelinePanel.centerDistanceFocusLabel') : undefined}
                onFocus={isCenterDistance ? () => setFocusedMetric('centerDistance') : undefined}
                onBlur={
                  isCenterDistance
                    ? () => setFocusedMetric((prev) => (prev === 'centerDistance' ? null : prev))
                    : undefined
                }
              >
                <span className="timeline-lane-label">{laneLabel(metric, t)}</span>
                <svg aria-hidden="true" className={styles.telemetry} viewBox={svgViewBox} preserveAspectRatio="none">
                  <path d={paths?.[index]} vectorEffect="non-scaling-stroke" />
                </svg>
              </div>
            );
          })}
          {showSharpnessOptIn ? (
            <div className={`timeline-lane ${styles.sharpnessOptInLane}`} data-metric="sharpness-opt-in">
              <span className="timeline-lane-label">{t('timelinePanel.sharpness')}</span>
              <div className={styles.sharpnessOptInBody}>
                {sharpnessRunning ? (
                  <>
                    <div className={styles.sharpnessProgressTrack} aria-hidden="true">
                      <div
                        className={styles.sharpnessProgressFill}
                        style={{ width: sharpnessPct !== null ? `${sharpnessPct}%` : '35%' }}
                      />
                    </div>
                    <span className={styles.sharpnessStatus} role="status">
                      {sharpnessPct !== null
                        ? t('timelinePanel.sharpnessProgressPct', {
                            percent: sharpnessPct,
                            samples: sharpnessProgress?.samples ?? 0,
                          })
                        : t('timelinePanel.sharpnessProgress', {
                            samples: sharpnessProgress?.samples ?? 0,
                          })}
                    </span>
                    {onCancelSharpness ? (
                      <button
                        type="button"
                        className={styles.sharpnessCancelBtn}
                        onClick={onCancelSharpness}
                      >
                        <X size={12} aria-hidden="true" />
                        <span>{t('scanStrip.cancel')}</span>
                      </button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={styles.sharpnessAnalyzeBtn}
                      disabled={offline}
                      title={
                        offline
                          ? t('timelinePanel.sharpnessOfflineHint')
                          : t('timelinePanel.analyzeSharpnessHint')
                      }
                      onClick={onAnalyzeSharpness}
                    >
                      <Activity size={13} aria-hidden="true" />
                      <span>{t('timelinePanel.analyzeSharpness')}</span>
                    </button>
                    <span className={styles.sharpnessHint}>
                      {offline
                        ? t('timelinePanel.sharpnessOfflineHint')
                        : t('timelinePanel.analyzeSharpnessHint')}
                    </span>
                  </>
                )}
              </div>
            </div>
          ) : null}
          {playhead}
          {tooltipFraction !== null && tooltipTime !== null && (
            <>
              {hover !== null ? (
                <div className="timeline-hover-line" style={{ left: `${tooltipFraction * 100}%` }} aria-hidden="true" />
              ) : null}
              <div
                className="timeline-tooltip"
                role="tooltip"
                style={{ left: `clamp(0px, ${tooltipFraction * 100}% - 100px, 100% - 200px)` }}
              >
                <strong>{timelineTime(tooltipTime, locale)}</strong>
                <dl>
                  {tooltipReadouts.map(({ label, reading }) => (
                    <div key={label}><dt>{label}</dt><dd>{reading}</dd></div>
                  ))}
                  {tooltipShotMeta ? (
                    <>
                      <div>
                        <dt>{t('timelinePanel.shots')}</dt>
                        <dd>{tooltipShotMeta.type}</dd>
                      </div>
                      <div>
                        <dt>{t('timelinePanel.range')}</dt>
                        <dd>{tooltipShotMeta.range}</dd>
                      </div>
                      <div>
                        <dt>{t('timelinePanel.smoothness')}</dt>
                        <dd>{tooltipShotMeta.smoothness}</dd>
                      </div>
                      <div>
                        <dt>{t('timelinePanel.exposure')}</dt>
                        <dd>{tooltipShotMeta.exposure}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>
              </div>
            </>
          )}
        </div>
      ) : <>{ruler}{track}</>}
    </section>
  );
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
