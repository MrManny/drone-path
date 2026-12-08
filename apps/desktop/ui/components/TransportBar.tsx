'use client';

import { useTranslation } from '../lib/i18n.js';
import type { RefObject } from 'react';

import { PanelRight, Pause, Play, SkipBack, SkipForward } from 'lucide-react';

import { formatTimeReadout } from '../lib/frametime.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { MapCreditState } from '../lib/mapcredits.js';
import { MapCredits } from './MapCredits.js';

export interface TransportMapToggle {
  open: boolean;
  onToggle: () => void;
}

export interface TransportBarProps {
  dispatch?: (action: HotkeyAction) => void;
  disabled?: boolean;
  ready?: boolean;
  playing?: boolean;
  fps?: number;
  durationSec?: number;
  timeRef?: RefObject<HTMLSpanElement | null>;
  mapCredits?: MapCreditState;
  mapToggle?: TransportMapToggle;
}

export function TransportBar({
  dispatch,
  disabled = false,
  ready = false,
  playing = false,
  fps = 0,
  durationSec = 0,
  timeRef,
  mapCredits,
  mapToggle,
}: TransportBarProps) {
  const t = useTranslation();
  const showCredits = !disabled && mapCredits !== undefined;
  const showEnd = !disabled && (mapToggle !== undefined || showCredits);
  return (
    <div className="transport">
      <span className={`readout transport-time${disabled ? ' readout-off' : ''}`} ref={timeRef}>
        {disabled ? '--' : formatTimeReadout(0, fps, durationSec)}
      </span>
      <div className="transport-group transport-cluster">
        <button
          type="button"
          className="transport-step"
          aria-label={t('transportBar.jumpToStart')}
          title={t('transportBar.jumpToStartHome')}
          disabled={disabled}
          onClick={() => dispatch?.({ type: 'seekStart' })}
        >
          <SkipBack size={16} />
        </button>
        <button
          type="button"
          className="transport-play"
          aria-label={ready && playing ? t('transportBar.pause') : t('transportBar.play')}
          title={ready && playing ? t('transportBar.pauseHint') : t('transportBar.playHint')}
          onClick={() => dispatch?.({ type: 'togglePlay' })}
          disabled={disabled || !ready}
        >
          {ready && playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button
          type="button"
          className="transport-step"
          aria-label={t('transportBar.jumpToEnd')}
          title={t('transportBar.jumpToEndEnd')}
          disabled={disabled}
          onClick={() => dispatch?.({ type: 'seekEnd' })}
        >
          <SkipForward size={16} />
        </button>
      </div>
      {showEnd ? (
        <div className="transport-end">
          {mapToggle ? (
            <button
              type="button"
              className="transport-map-toggle"
              aria-pressed={mapToggle.open}
              title={mapToggle.open ? t('transportBar.hideMap') : t('transportBar.showMap')}
              onClick={mapToggle.onToggle}
            >
              <PanelRight size={16} aria-hidden="true" />
              <span>{t('transportBar.map')}</span>
            </button>
          ) : null}
          {showCredits ? <MapCredits {...mapCredits} /> : null}
        </div>
      ) : null}
    </div>
  );
}
