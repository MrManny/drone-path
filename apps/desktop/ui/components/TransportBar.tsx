'use client';

import { useTranslation } from '../lib/i18n.js';
import type { RefObject } from 'react';

import { Camera, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

import { formatTimeReadout } from '../lib/frametime.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { MapCreditState } from '../lib/mapcredits.js';
import { MapCredits } from './MapCredits.js';

const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;

export interface TransportBarProps {
  dispatch?: (action: HotkeyAction) => void;
  disabled?: boolean;
  offline?: boolean;
  ready?: boolean;
  playing?: boolean;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  onSaveStillFrame?: () => void;
  savingStill?: boolean;
  fps?: number;
  durationSec?: number;
  timeRef?: RefObject<HTMLSpanElement | null>;
  mapCredits?: MapCreditState;
}

export function TransportBar({
  dispatch,
  disabled = false,
  offline = false,
  ready = false,
  playing = false,
  playbackRate = 1,
  onPlaybackRateChange,
  onSaveStillFrame,
  savingStill = false,
  fps = 0,
  durationSec = 0,
  timeRef,
  mapCredits,
}: TransportBarProps) {
  const t = useTranslation();
  const showCredits = !disabled && mapCredits !== undefined;
  return (
    <div className="transport">
      <div className="transport-group transport-cluster">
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
        <span className={`readout transport-time${disabled ? ' readout-off' : ''}`} ref={timeRef}>
          {disabled ? '--' : formatTimeReadout(0, fps, durationSec)}
        </span>
      </div>

      <div className="transport-actions">
        {onPlaybackRateChange ? (
          <select
            className="transport-speed"
            aria-label={t('transportBar.playbackSpeed')}
            title={t('transportBar.playbackSpeedHint')}
            value={SPEED_OPTIONS.includes(playbackRate as (typeof SPEED_OPTIONS)[number]) ? playbackRate : 1}
            disabled={disabled || offline}
            onChange={(event) => onPlaybackRateChange(Number(event.currentTarget.value))}
          >
            {SPEED_OPTIONS.map((rate) => (
              <option key={rate} value={rate}>
                {`${rate}×`}
              </option>
            ))}
          </select>
        ) : null}

        {onSaveStillFrame ? (
          <button
            type="button"
            className="transport-still-btn"
            disabled={disabled || offline || savingStill}
            title={
              offline
                ? t('transportBar.saveStillOfflineHint')
                : t('transportBar.saveStillHint')
            }
            onClick={onSaveStillFrame}
          >
            <Camera size={14} aria-hidden="true" />
            <span>{savingStill ? t('transportBar.savingStill') : t('transportBar.saveStill')}</span>
          </button>
        ) : null}

        {showCredits ? (
          <div className="transport-end">
            <MapCredits {...mapCredits} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
