'use client';

import { useId } from 'react';
import { Globe, Layers, Mountain } from 'lucide-react';

import { MAP_STYLE_VALUES } from 'drone-path-engine/config';
import type { MapStyle } from 'drone-path-engine/config';
import { useDropdownMenu } from '../hooks/useDropdownMenu.js';
import { useTranslation } from '../lib/i18n.js';
import { styleLabels } from '../lib/settings.js';
import { MenuRow } from './MenuRow.js';

export interface ArchiveMapStyleMenuProps {
  style: MapStyle;
  onStyleChange: (style: MapStyle) => void;
}

const STYLE_ICONS = {
  satellite: Globe,
  topo: Mountain,
} as const satisfies Record<MapStyle, typeof Globe>;

export function ArchiveMapStyleMenu({ style, onStyleChange }: ArchiveMapStyleMenuProps) {
  const t = useTranslation();
  const labels = styleLabels(t);
  const menuId = useId();
  const currentIndex = Math.max(0, MAP_STYLE_VALUES.indexOf(style));
  const {
    open, active, setActive, openAt, close, rootRef, triggerRef, rowRef, onTriggerKeyDown, onMenuKeyDown,
  } = useDropdownMenu({
    rowCount: MAP_STYLE_VALUES.length,
    onActivate: (index) => {
      const chosen = MAP_STYLE_VALUES[index];
      if (chosen) selectStyle(chosen);
    },
  });

  function selectStyle(next: MapStyle) {
    onStyleChange(next);
    close(true);
  }

  const label = t('mapStyleTiles.mapStyle');

  return (
    <div className="archive-map-style-menu" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`archive-map-icon-btn archive-map-style-trigger${open ? ' is-open' : ''}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(true) : openAt(currentIndex))}
        onKeyDown={(event) => onTriggerKeyDown(event, currentIndex)}
      >
        <Layers aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={menuId}
          className="menu-panel archive-map-style-panel"
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
        >
          {MAP_STYLE_VALUES.map((option, index) => {
            const Icon = STYLE_ICONS[option];
            return (
              <MenuRow
                key={option}
                role="menuitemradio"
                label={labels[option]}
                icon={<Icon size={16} aria-hidden="true" />}
                active={index === active}
                disabled={false}
                checked={style === option}
                onHover={() => setActive(index)}
                onActivate={() => selectStyle(option)}
                buttonRef={rowRef(index)}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
