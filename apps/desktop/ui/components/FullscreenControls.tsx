'use client';

import { useLayoutEffect, useRef } from 'react';

import { formatTimeReadout } from '../lib/frametime.js';
import type { FrameSource } from '../lib/framestore.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import { useTranslation } from '../lib/i18n.js';
import { FullscreenButton, SaveStillButton, TransportStepCluster } from './TransportButtons.js';

export interface FullscreenControlsProps {
  dispatch?: (action: HotkeyAction) => void;
  disabled?: boolean;
  offline?: boolean;
  ready?: boolean;
  playing?: boolean;
  fps?: number;
  frames?: number;
  durationSec?: number;
  frame?: FrameSource;
  onScrubTo?: (frameIndex: number) => void;
  onSaveStillFrame?: () => void;
  savingStill?: boolean;
  onExitFullscreen: () => void;
  hidden?: boolean;
  onActivity?: () => void;
  onFocusWithinChange?: (focused: boolean) => void;
}

/** Floating translucent playback bar rendered inside `.review-video-frame` while fullscreen. */
export function FullscreenControls({
  dispatch,
  disabled = false,
  offline = false,
  ready = false,
  playing = false,
  fps = 0,
  frames = 0,
  durationSec = 0,
  frame,
  onScrubTo,
  onSaveStillFrame,
  savingStill = false,
  onExitFullscreen,
  hidden = false,
  onActivity,
  onFocusWithinChange,
}: FullscreenControlsProps) {
  const t = useTranslation();
  const timeRef = useRef<HTMLSpanElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const maxFrame = Math.max(0, frames - 1);
  const initialIndex = frame?.get() ?? 0;

  useLayoutEffect(() => {
    const syncFrame = () => {
      const index = frame?.get() ?? 0;
      const readout = formatTimeReadout(index, fps, durationSec);
      if (timeRef.current) {
        timeRef.current.textContent = readout;
      }
      const input = scrubRef.current;
      if (input) {
        input.value = String(index);
        input.setAttribute('aria-valuetext', readout);
        const pct = maxFrame > 0 ? Math.max(0, Math.min(100, (index / maxFrame) * 100)) : 0;
        input.style.setProperty('--scrub-pct', `${pct}%`);
      }
    };
    syncFrame();
    return frame?.subscribe(syncFrame);
  }, [durationSec, fps, frame, maxFrame]);

  return (
    <div
      className="fullscreen-controls"
      role="region"
      aria-label={t('fullscreenControls.label')}
      data-hidden={hidden ? 'true' : 'false'}
      onFocus={() => onFocusWithinChange?.(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          onFocusWithinChange?.(false);
        }
      }}
      onPointerDown={() => onActivity?.()}
    >
      <div className="fullscreen-controls-cluster">
        <TransportStepCluster
          dispatch={dispatch}
          disabled={disabled}
          offline={offline}
          ready={ready}
          playing={playing}
        />
      </div>
      <span ref={timeRef} className="readout fullscreen-controls-time">
        {disabled ? '--' : formatTimeReadout(initialIndex, fps, durationSec)}
      </span>
      <input
        ref={scrubRef}
        type="range"
        className="fullscreen-controls-scrub"
        aria-label={t('timelinePanel.playbackPosition')}
        min={0}
        max={maxFrame}
        step={1}
        defaultValue={initialIndex}
        disabled={disabled || offline || maxFrame <= 0}
        onChange={(event) => {
          onActivity?.();
          onScrubTo?.(Number(event.currentTarget.value));
        }}
      />
      <div className="fullscreen-controls-actions">
        {onSaveStillFrame ? (
          <SaveStillButton
            disabled={disabled}
            offline={offline}
            savingStill={savingStill}
            onSaveStillFrame={onSaveStillFrame}
          />
        ) : null}
        <FullscreenButton
          disabled={disabled}
          offline={offline}
          fullscreen
          onToggle={onExitFullscreen}
        />
      </div>
    </div>
  );
}
