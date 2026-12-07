'use client';

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Info, X } from 'lucide-react';

import { buildMapCredits } from '../lib/mapcredits.js';
import type { MapCreditState } from '../lib/mapcredits.js';
import { useTranslation } from '../lib/i18n.js';

export type MapCreditsProps = MapCreditState;

/** Compact persistent credits and a keyboard-accessible Map credits popover
    button in the playback bar, matching the currently displayed map layers. */
export function MapCredits({ mode, style, buildings }: MapCreditsProps) {
  const t = useTranslation();
  const popoverId = useId();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const credits = useMemo(
    () => buildMapCredits({ mode, style, buildings }, t),
    [mode, style, buildings, t],
  );

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      queueMicrotask(() => {
        if (triggerRef.current?.isConnected) {
          triggerRef.current.focus({ preventScroll: true });
        }
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      const active = document.activeElement;
      const focusInside = !active || active === document.body || (rootRef.current?.contains(active) ?? false);
      close(focusInside);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onDocumentKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
    };
  }, [open, close]);

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };

  const handleBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && !rootRef.current?.contains(next)) {
      setOpen(false);
    }
  };

  return (
    <div className="transport-credits" ref={rootRef} onBlur={handleBlur}>
      <span className="map-credits-persistent">
        {credits.persistent.map((item, index) => (
          <Fragment key={item.key}>
            {index > 0 ? <span className="map-credits-sep" aria-hidden="true">{' · '}</span> : null}
            <a href={item.href} target="_blank" rel="noreferrer">{item.label}</a>
          </Fragment>
        ))}
      </span>
      <button
        type="button"
        ref={triggerRef}
        className="transport-step map-credits-trigger"
        aria-label={t('mapCredits.button')}
        title={t('mapCredits.button')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Info size={16} aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={popoverId}
          ref={panelRef}
          className="map-credits-popover"
          role="region"
          aria-labelledby={titleId}
          tabIndex={-1}
          onKeyDown={handlePanelKeyDown}
        >
          <div className="map-credits-popover-head">
            <h3 id={titleId} className="map-credits-popover-title">{t('mapCredits.title')}</h3>
            <button
              type="button"
              className="map-credits-popover-close"
              aria-label={t('dialogClose.close')}
              title={t('dialogClose.close')}
              onClick={() => close(true)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <dl className="map-credits-list">
            {credits.entries.map((entry) => (
              <div key={entry.key} className="map-credits-row">
                <dt>{entry.layer}</dt>
                <dd>
                  {entry.segments.map((segment, index) =>
                    segment.href ? (
                      <a key={index} href={segment.href} target="_blank" rel="noreferrer">
                        {segment.text}
                      </a>
                    ) : (
                      <Fragment key={index}>{segment.text}</Fragment>
                    ),
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </div>
  );
}
