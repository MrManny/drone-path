'use client';

import { useLocale, useTranslation } from '../lib/i18n.js';
import type { HeadingFormat, HudLayout, MapStyle } from 'drone-path-engine/config';
import { EXPORT_HUD_LABELS, HEADING_ARROW_PATH } from 'drone-path-engine/renderer/dom';
import { DEFAULT_LOCALE, tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { ChipReadouts, HudChipId } from '../lib/chipreadouts.js';
import {
  chipNames,
  chipAriaLabel,
  chipUnits,
  formatChipValue,
  hudReadoutStyle,
} from '../lib/chipreadouts.js';

export interface HudChipsProps {
  hud: HudLayout;
  headingFormat?: HeadingFormat;
  /** The preview mirrors the abbreviations used in the rendered HUD. */
  abbreviated?: boolean;
  style?: MapStyle;
  trailColor?: string | null;
  hudScale?: number;
  /** Values at the preview frame; a missing value shows "--". */
  readouts: ChipReadouts;
  /** The ALT chip cannot render without altitude telemetry and stays off. */
  altUnavailable: boolean;
  onToggle: (chip: HudChipId) => void;
}

/** The on-frame readouts as the chips themselves; clicking one toggles it. */
export function HudChips({
  hud,
  headingFormat = 'arrow',
  abbreviated = false,
  style,
  trailColor = null,
  hudScale,
  readouts,
  altUnavailable,
  onToggle,
}: HudChipsProps) {
  const t = useTranslation();
  const locale = useLocale();
  const names = chipNames(t);
  // The abbreviated preview mirrors the English export HUD; the aria-label stays localized.
  const valueLocale = abbreviated ? DEFAULT_LOCALE : locale;
  const units = chipUnits(abbreviated ? tEnglish : t);
  const chipStyle = abbreviated ? hudReadoutStyle(style, trailColor, hudScale) : undefined;
  return (
    <div
      className={abbreviated ? 'hud-readout-stack' : 'hud-chips'}
      role="group"
      aria-label={t('hudChips.onFrameReadouts')}
      style={chipStyle}
    >
      {(['heading', 'alt', 'speed'] as const).map((chip) => {
        const disabled = chip === 'alt' && altUnavailable;
        const on = hud[chip] && !disabled;
        const text = on ? formatChipValue(chip, readouts, valueLocale, headingFormat) : '--';
        // On-video pills abbreviate (HDG/ALT/SPD), so the aria-label carries
        // the full readout name and its value; the heading arrow encodes the
        // heading as rotation only (WCAG 1.1.1).
        const ariaLabel = chipAriaLabel(chip, readouts, on, t);
        return (
          <button
            key={chip}
            type="button"
            className={abbreviated ? 'hud-readout' : 'hud-chip'}
            aria-label={ariaLabel}
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onToggle(chip)}
          >
            {abbreviated ? null : <span className="hud-chip-check" aria-hidden="true" />}
            <span className="label">{abbreviated ? EXPORT_HUD_LABELS[chip] : names[chip]}</span>
            {chip === 'heading' && on && readouts.headingDeg !== null && headingFormat === 'arrow' ? (
              <span
                className="chip-arrow"
                aria-hidden="true"
                style={{ transform: `rotate(${readouts.headingDeg}deg)` }}
              >
                <svg viewBox="0 0 24 24">
                  <path d={HEADING_ARROW_PATH} fill="currentColor" />
                </svg>
              </span>
            ) : (
              <span className="num">{text}</span>
            )}
            {units[chip] ? <span className="unit">{units[chip]}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
