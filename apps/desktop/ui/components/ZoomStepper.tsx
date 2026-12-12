'use client';

import { Minus, Plus } from 'lucide-react';
import { useTranslation } from '../lib/i18n.js';
import type { MapStyle } from 'drone-path-engine/config';
import { zoomLimits } from 'drone-path-engine/plan';

export interface ZoomStepperProps {
  /** The level the map currently shows, as planned for the preview. */
  visibleZoom: number;
  style: MapStyle;
  onStep: (delta: 1 | -1) => void;
}

export function ZoomStepper({ visibleZoom, style, onStep }: ZoomStepperProps) {
  const t = useTranslation();
  const { min, max } = zoomLimits(style);
  const canOut = visibleZoom > min;
  const canIn = visibleZoom < max;
  // Keep the buttons focusable at the limits. Only the minimum reports a refused step.
  return (
    <div className="map-zoom-stepper" role="group" aria-label={t('zoomStepper.zoomLevel')}>
      <button
        type="button"
        aria-label={t('zoomStepper.zoomOut')}
        aria-disabled={canOut ? undefined : 'true'}
        title={canOut ? t('zoomStepper.zoomOutHint') : t('zoomStepper.alreadyAtMinimum')}
        onClick={() => onStep(-1)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('zoomStepper.zoomIn')}
        aria-disabled={canIn ? undefined : 'true'}
        title={t('zoomStepper.zoomInHint')}
        onClick={() => { if (canIn) onStep(1); }}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
