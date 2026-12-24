'use client';

import type { RefObject } from 'react';

import { formatTimeReadout } from '../lib/frametime.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { MapCreditState } from '../lib/mapcredits.js';
import { MapCredits } from './MapCredits.js';
import { FullscreenButton, SaveStillButton, TransportStepCluster } from './TransportButtons.js';

export interface TransportBarProps {
  dispatch?: (action: HotkeyAction) => void;
  disabled?: boolean;
  offline?: boolean;
  ready?: boolean;
  playing?: boolean;
  fullscreen?: boolean;
  onSaveStillFrame?: () => void;
  savingStill?: boolean;
  onToggleFullscreen?: () => void;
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
  fullscreen = false,
  onSaveStillFrame,
  savingStill = false,
  onToggleFullscreen,
  fps = 0,
  durationSec = 0,
  timeRef,
  mapCredits,
}: TransportBarProps) {
  const showCredits = !disabled && mapCredits !== undefined;
  const handleToggleFullscreen =
    onToggleFullscreen ?? (() => dispatch?.({ type: 'toggleFullscreen' }));
  return (
    <div className="transport">
      <div className="transport-group transport-cluster">
        <TransportStepCluster
          dispatch={dispatch}
          disabled={disabled}
          offline={offline}
          ready={ready}
          playing={playing}
        />
        <span className={`readout transport-time${disabled ? ' readout-off' : ''}`} ref={timeRef}>
          {disabled ? '--' : formatTimeReadout(0, fps, durationSec)}
        </span>
      </div>

      <div className="transport-actions">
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
          fullscreen={fullscreen}
          onToggle={handleToggleFullscreen}
        />

        {showCredits ? (
          <div className="transport-end">
            <MapCredits {...mapCredits} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
