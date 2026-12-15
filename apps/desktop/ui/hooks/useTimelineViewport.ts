'use client';

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import {
  fitTimeline,
  minimumTimelineSpan,
  panTimeline,
  zoomTimeline,
  zoomTimelineToRange,
} from '../lib/timelineviewport.js';

export interface TimelineInitialRange {
  startSec: number;
  endSec: number;
}

export function timelinePointerFraction(target: HTMLElement, clientX: number): number {
  const { left, width } = target.getBoundingClientRect();
  return width > 0 ? Math.max(0, Math.min(1, (clientX - left) / width)) : 0;
}

function initialViewportFor(
  lastFrame: number,
  fps: number,
  minSpan: number,
  canZoom: boolean,
  initialRange?: TimelineInitialRange | null,
) {
  if (canZoom && initialRange) {
    return zoomTimelineToRange(lastFrame, fps, minSpan, initialRange.startSec, initialRange.endSec);
  }
  return fitTimeline(lastFrame);
}

export function useTimelineViewport(
  src: string,
  lastFrame: number,
  fps: number,
  disabled: boolean,
  initialRange?: TimelineInitialRange | null,
) {
  const hostRef = useRef<HTMLElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const minSpan = minimumTimelineSpan(lastFrame, fps);
  const canZoom = !disabled && lastFrame > minSpan;
  const rangeStart = initialRange?.startSec;
  const rangeEnd = initialRange?.endSec;
  const [recording, setRecording] = useState({ src, lastFrame, rangeStart, rangeEnd });
  const [view, setView] = useState(() =>
    initialViewportFor(lastFrame, fps, minSpan, canZoom, initialRange),
  );

  if (
    recording.src !== src ||
    recording.lastFrame !== lastFrame ||
    recording.rangeStart !== rangeStart ||
    recording.rangeEnd !== rangeEnd
  ) {
    setRecording({ src, lastFrame, rangeStart, rangeEnd });
    setView(initialViewportFor(lastFrame, fps, minSpan, canZoom, initialRange));
  }

  const fitted = view.span === lastFrame;
  const zoomBy = (factor: number) => {
    setView((current) => zoomTimeline(current, lastFrame, minSpan, factor, 0.5));
  };
  const fit = () => setView(fitTimeline(lastFrame));
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (disabled || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key !== '0' && event.key !== 'PageUp' && event.key !== 'PageDown') return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key === '0') fit();
    else {
      const direction = event.key === 'PageDown' ? 1 : -1;
      setView((current) => panTimeline(current, lastFrame, direction * current.span));
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !canZoom) return;
    const onWheel = (event: WheelEvent) => {
      const ruler = rulerRef.current;
      if (!ruler) return;
      const { width } = ruler.getBoundingClientRect();
      if (width <= 0) return;
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? width : 1;
      if (event.ctrlKey && event.deltaY !== 0) {
        event.preventDefault();
        const anchor = timelinePointerFraction(ruler, event.clientX);
        const factor = 2 ** (event.deltaY * scale / 180);
        setView((current) => zoomTimeline(current, lastFrame, minSpan, factor, anchor));
        return;
      }
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (delta === 0) return;
      event.preventDefault();
      setView((current) => panTimeline(current, lastFrame, delta * scale * current.span / width));
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, [canZoom, lastFrame, minSpan]);

  return { hostRef, rulerRef, view, fitted, canZoom, canZoomIn: canZoom && view.span > minSpan, zoomBy, fit, onKeyDown };
}
