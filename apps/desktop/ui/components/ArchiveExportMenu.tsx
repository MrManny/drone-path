'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronDown, Film, Route, Video } from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { useTranslation } from '../lib/i18n.js';
import { MenuRow } from './MenuRow.js';

type Translate = ReturnType<typeof useTranslation>;

interface ExportRow {
  key: string;
  label: string;
  icon: ReactNode;
  disabledReason?: string;
  clip?: ArchiveFlightClipDto;
}

export interface ArchiveExportMenuProps {
  flight: ArchiveFlightDto;
  onExportFlightTrack?: (flightId: string) => void;
  onExportMapVideo?: (clip: ArchiveFlightClipDto) => void;
}

function hasGps(clip: ArchiveFlightClipDto): boolean {
  return (clip.telemetry?.fixCount ?? 0) > 0;
}

/** Why a recording cannot be rendered as a map video, or undefined when it can. */
export function mapVideoBlocker(clip: ArchiveFlightClipDto, t: Translate): string | undefined {
  if (!hasGps(clip)) return t('archiveExportMenu.noGps');
  if (clip.availability === 'offline') return t('archiveExportMenu.offlineHint');
  if (clip.status === 'error') return t('archiveExportMenu.unreadableHint');
  return undefined;
}

export function ArchiveExportMenu({ flight, onExportFlightTrack, onExportMapVideo }: ArchiveExportMenuProps) {
  const t = useTranslation();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const { clips } = flight;
  const flightHasGps = clips.some(hasGps);
  const noGps = t('archiveExportMenu.noGps');
  const clipBlockers = clips.map((clip) => mapVideoBlocker(clip, t));
  const renderable = clips.filter((_, index) => clipBlockers[index] === undefined);
  const mapVideoReason = renderable.length > 0
    ? undefined
    : clipBlockers.find((reason) => reason !== noGps) ?? noGps;
  const trackReason = flightHasGps ? undefined : noGps;
  const triggerReason = trackReason !== undefined && mapVideoReason !== undefined ? trackReason : undefined;

  function close(restoreFocus: boolean) {
    setOpen(false);
    setChoosing(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function exportMapVideo(clip: ArchiveFlightClipDto) {
    close(true);
    onExportMapVideo?.(clip);
  }

  const itemRows: ExportRow[] = [
    ...(onExportFlightTrack
      ? [{ key: 'track', label: t('archiveExportMenu.flightTrack'), icon: <Route size={16} />, disabledReason: trackReason }]
      : []),
    ...(onExportMapVideo
      ? [{ key: 'mapVideo', label: t('archiveExportMenu.mapVideo'), icon: <Video size={16} />, disabledReason: mapVideoReason }]
      : []),
  ];

  const recordingRows: ExportRow[] = clips.map((clip, index) => ({
    key: clip.path,
    label: leafName(clip.path),
    icon: <Film size={16} />,
    disabledReason: clipBlockers[index],
    clip,
  }));

  function activate(row: ExportRow) {
    if (row.disabledReason !== undefined) return;
    if (row.clip) {
      exportMapVideo(row.clip);
    } else if (row.key === 'track') {
      close(true);
      onExportFlightTrack?.(flight.flightId);
    } else if (clips.length === 1) {
      exportMapVideo(clips[0]);
    } else {
      setChoosing(true);
      setActive(Math.max(0, clipBlockers.indexOf(undefined)));
    }
  }

  const rows = choosing ? recordingRows : itemRows;

  useEffect(() => {
    if (open) rowRefs.current[active]?.focus();
  }, [open, choosing, active]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  function openAt(index: number) {
    setChoosing(false);
    setActive(index);
    setOpen(true);
  }

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (triggerReason !== undefined) return;
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') openAt(0);
    else if (event.key === 'ArrowUp') openAt(itemRows.length - 1);
    else return;
    event.preventDefault();
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = rows.length - 1;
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
      case 'ArrowLeft':
        if (choosing) {
          setChoosing(false);
          setActive(itemRows.findIndex(({ key }) => key === 'mapVideo'));
        } else if (event.key === 'Escape') {
          close(true);
        } else {
          return;
        }
        break;
      case 'Enter':
      case ' ': {
        const row = rows[active];
        if (row) activate(row);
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

  const menuLabel = choosing ? t('archiveExportMenu.chooseRecording') : t('archiveExportMenu.export');

  return (
    <div className="archive-export-menu" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`archive-map-btn archive-export-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={triggerReason !== undefined || undefined}
        title={triggerReason}
        onClick={() => {
          if (triggerReason !== undefined) return;
          if (open) close(true);
          else openAt(0);
        }}
        onKeyDown={onTriggerKeyDown}
      >
        <span>{t('archiveExportMenu.export')}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open ? (
        <div id={menuId} className="menu-panel archive-export-menu-panel" role="menu" aria-label={menuLabel}
          onKeyDown={onMenuKeyDown}>
          {choosing ? (
            <div className="archive-export-menu-heading" aria-hidden="true">{menuLabel}</div>
          ) : null}
          {rows.map((row, index) => (
            <MenuRow
              key={row.key}
              label={row.label}
              title={row.disabledReason ?? (choosing ? row.label : undefined)}
              icon={row.icon}
              active={index === active}
              disabled={row.disabledReason !== undefined}
              onHover={() => setActive(index)}
              onActivate={() => activate(row)}
              buttonRef={(node) => {
                rowRefs.current[index] = node;
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
