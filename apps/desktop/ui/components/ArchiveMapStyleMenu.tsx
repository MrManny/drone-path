'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Globe, Layers, Mountain } from 'lucide-react';

import { MAP_STYLE_VALUES } from 'drone-path-engine/config';
import type { MapStyle } from 'drone-path-engine/config';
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
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const currentIndex = Math.max(0, MAP_STYLE_VALUES.indexOf(style));

  function close(restoreFocus: boolean) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function openAt(index: number) {
    setActive(index);
    setOpen(true);
  }

  function selectStyle(next: MapStyle) {
    onStyleChange(next);
    close(true);
  }

  useEffect(() => {
    if (open) rowRefs.current[active]?.focus();
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') openAt(currentIndex);
    else if (event.key === 'ArrowUp') openAt(MAP_STYLE_VALUES.length - 1);
    else return;
    event.preventDefault();
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = MAP_STYLE_VALUES.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        setActive((index) => (index >= last ? 0 : index + 1));
        break;
      case 'ArrowUp':
        setActive((index) => (index <= 0 ? last : index - 1));
        break;
      case 'Home':
        setActive(0);
        break;
      case 'End':
        setActive(last);
        break;
      case 'Escape':
        close(true);
        break;
      case 'Enter':
      case ' ': {
        const chosen = MAP_STYLE_VALUES[active];
        if (chosen) selectStyle(chosen);
        break;
      }
      case 'Tab':
        close(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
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
        onKeyDown={onTriggerKeyDown}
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
                buttonRef={(node) => {
                  rowRefs.current[index] = node;
                }}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
