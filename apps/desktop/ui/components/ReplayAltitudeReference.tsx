'use client';

import { useRef } from 'react';
import { useTranslation } from '../lib/i18n.js';

const MAX_STARTING_HEIGHT_M = 10_000;

export type ReplayHeightControl = [height: number | null, onChange: (height: number | null) => void];

interface ReplayAltitudeReferenceProps {
  height: number | null;
  onChange: (height: number | null) => void;
}

export function ReplayAltitudeReference({ height, onChange }: ReplayAltitudeReferenceProps) {
  const t = useTranslation();
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);

  function choose(value: number | null) {
    onChange(value);
    if (details.current) details.current.open = false;
    summary.current?.focus();
  }

  return (
    <details ref={details} className="replay-altitude-reference">
      <summary ref={summary}>
        {height === null ? t('replay.estimate') : t('replay.startingHeightSet', { height })}
      </summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem('startingHeight') as HTMLInputElement;
        const value = input.valueAsNumber;
        if (value >= 0 && value <= MAX_STARTING_HEIGHT_M) choose(value);
      }}>
        <label>
          {t('replay.startingHeightInput')}
          <input
            key={height}
            name="startingHeight"
            type="number"
            min="0"
            max={MAX_STARTING_HEIGHT_M}
            step="any"
            defaultValue={height ?? ''}
            required
          />
        </label>
        <div className="replay-altitude-actions">
          <button type="submit">{t('replay.applyStartingHeight')}</button>
          <button type="button" disabled={height === null} onClick={() => choose(null)}>
            {t('replay.useEstimatedHeight')}
          </button>
        </div>
      </form>
    </details>
  );
}
