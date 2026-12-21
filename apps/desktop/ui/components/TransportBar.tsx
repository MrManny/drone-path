'use client';

import { useTranslation } from '../lib/i18n.js';
import type { RefObject } from 'react';

import { Camera, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

import { formatTimeReadout } from '../lib/frametime.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { MapCreditState } from '../lib/mapcredits.js';
import { MapCredits } from './MapCredits.js';

export interface TransportBarProps {
  dispatch?: (action: HotkeyAction) => void;
  disabled?: boolean;
  offline?: boolean;
  ready?: boolean;
  playing?: boolean;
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
        {onSaveStillFrame ? (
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
