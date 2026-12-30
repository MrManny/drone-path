'use client';

import { Camera, ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause, Play } from 'lucide-react';

import type { HotkeyAction } from '../lib/hotkeys.js';
import { useTranslation } from '../lib/i18n.js';

/** Props shared by the transport bar, the fullscreen controls, and the step-button cluster. */
export interface TransportControlProps {
  dispatch?: (action: HotkeyAction) => void;
  disabled?: boolean;
  offline?: boolean;
  ready?: boolean;
  playing?: boolean;
}

/** Shared step-back, play/pause, and step-forward buttons for transport and fullscreen bars. */
export function TransportStepCluster({
  dispatch,
  disabled = false,
  offline = false,
  ready = false,
  playing = false,
}: TransportControlProps) {
  const t = useTranslation();
  return (
    <>
      <button
        type="button"
        className="transport-step"
        aria-label={t('transportBar.stepBack')}
        title={t('transportBar.stepBackHint')}
        disabled={disabled}
        onClick={() => dispatch?.({ type: 'step', frames: -1 })}
      >
        <ChevronLeft size={16} />
      </button>
      <button
        type="button"
        className="transport-play"
        aria-label={ready && playing ? t('transportBar.pause') : t('transportBar.play')}
        title={
          offline
            ? t('transportBar.offlinePlayHint')
            : ready && playing
              ? t('transportBar.pauseHint')
              : t('transportBar.playHint')
        }
        onClick={() => dispatch?.({ type: 'togglePlay' })}
        disabled={disabled || offline || !ready}
      >
        {ready && playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button
        type="button"
        className="transport-step"
        aria-label={t('transportBar.stepForward')}
        title={t('transportBar.stepForwardHint')}
        disabled={disabled}
        onClick={() => dispatch?.({ type: 'step', frames: 1 })}
      >
        <ChevronRight size={16} />
      </button>
    </>
  );
}

export interface SaveStillButtonProps {
  disabled?: boolean;
  offline?: boolean;
  savingStill?: boolean;
  onSaveStillFrame: () => void;
}

/** Icon-only still frame export button shared between TransportBar and FullscreenControls. */
export function SaveStillButton({
  disabled = false,
  offline = false,
  savingStill = false,
  onSaveStillFrame,
}: SaveStillButtonProps) {
  const t = useTranslation();
  return (
    <button
      type="button"
      className="transport-still-btn"
      disabled={disabled || offline || savingStill}
      aria-label={savingStill ? t('transportBar.savingStill') : t('transportBar.saveStill')}
      title={
        offline
          ? t('transportBar.saveStillOfflineHint')
          : t('transportBar.saveStillHint')
      }
      onClick={onSaveStillFrame}
    >
      <Camera size={15} aria-hidden="true" />
    </button>
  );
}

export interface FullscreenButtonProps {
  disabled?: boolean;
  offline?: boolean;
  fullscreen?: boolean;
  onToggle?: () => void;
}

/** Icon-only Enter/Exit fullscreen button synced with fullscreen state. */
export function FullscreenButton({
  disabled = false,
  offline = false,
  fullscreen = false,
  onToggle,
}: FullscreenButtonProps) {
  const t = useTranslation();
  return (
    <button
      type="button"
      className="transport-fullscreen-btn"
      disabled={disabled || offline}
      aria-label={fullscreen ? t('transportBar.exitFullscreen') : t('transportBar.enterFullscreen')}
      title={
        offline
          ? t('transportBar.fullscreenOfflineHint')
          : fullscreen
            ? t('transportBar.exitFullscreenHint')
            : t('transportBar.enterFullscreenHint')
      }
      onClick={onToggle}
    >
      {fullscreen ? (
        <Minimize2 size={15} aria-hidden="true" />
      ) : (
        <Maximize2 size={15} aria-hidden="true" />
      )}
    </button>
  );
}
