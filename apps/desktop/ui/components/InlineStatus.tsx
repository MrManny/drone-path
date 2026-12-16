'use client';

import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { X } from 'lucide-react';

export interface InlineStatusAction {
  label?: string;
  ariaLabel?: string;
  onClick: () => void;
}

export interface InlineStatusProps {
  label: ReactNode;
  count?: string;
  detail?: string;
  busy?: boolean;
  divider?: boolean;
  className?: string;
  action?: InlineStatusAction;
}

export function StatusSpinner() {
  return (
    <svg className="inline-status-spinner" viewBox="0 0 16 16" aria-hidden="true">
      <circle className="inline-status-spinner-track" cx="8" cy="8" r="6" />
      <circle className="inline-status-spinner-arc" cx="8" cy="8" r="6" />
    </svg>
  );
}

export function InlineStatus({
  label,
  count,
  detail,
  busy = true,
  divider = false,
  className,
  action,
}: InlineStatusProps) {
  const detailId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const hasDetail = Boolean(detail);
  const detailOpen = hasDetail && (hovered || focused) && !dismissed;

  useEffect(() => {
    if (!detailOpen) return;
    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDismissed(true);
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [detailOpen]);

  const classes = [
    'inline-status',
    divider ? 'inline-status-divided' : '',
    className ?? '',
  ].filter(Boolean).join(' ');

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (detailOpen && event.key === 'Escape') {
      event.stopPropagation();
      setDismissed(true);
    }
  }

  return (
    <div className={classes}>
      <div
        className={`inline-status-lead${hasDetail ? ' has-detail' : ''}`}
        tabIndex={hasDetail ? 0 : undefined}
        aria-describedby={detailOpen ? detailId : undefined}
        onMouseEnter={hasDetail ? () => {
          setHovered(true);
          setDismissed(false);
        } : undefined}
        onMouseLeave={hasDetail ? () => setHovered(false) : undefined}
        onFocus={hasDetail ? () => {
          setFocused(true);
          setDismissed(false);
        } : undefined}
        onBlur={hasDetail ? (event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setFocused(false);
          }
        } : undefined}
        onKeyDown={hasDetail ? handleKeyDown : undefined}
      >
        {busy ? <StatusSpinner /> : null}
        <span className="inline-status-text" role="status">
          <span className="inline-status-label">{label}</span>
          {count ? (
            <>
              {' '}
              <span className="inline-status-count">{count}</span>
            </>
          ) : null}
        </span>
        {detailOpen ? (
          <span id={detailId} role="tooltip" className="inline-status-detail">
            {detail}
          </span>
        ) : null}
      </div>
      {action ? (
        <button
          type="button"
          className="inline-status-action"
          aria-label={action.ariaLabel}
          title={action.ariaLabel}
          onClick={action.onClick}
        >
          <X size={13} aria-hidden="true" />
          {action.label ? <span>{action.label}</span> : null}
        </button>
      ) : null}
    </div>
  );
}
