'use client';

import { useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronDown, Film, Route, Video } from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { useDropdownMenu } from '../hooks/useDropdownMenu.js';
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
  /** When set, renders a split button with this primary action beside the dropdown trigger. */
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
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

export function ArchiveExportMenu({
  flight,
  onExportFlightTrack,
  onExportMapVideo,
  primaryAction,
}: ArchiveExportMenuProps) {
  const t = useTranslation();
  const menuId = useId();
  const [choosing, setChoosing] = useState(false);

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

  function showItems() {
    setChoosing(false);
    setActive(itemRows.findIndex(({ key }) => key === 'mapVideo'));
  }

  const rows = choosing ? recordingRows : itemRows;
  const {
    open, active, setActive, openAt, close, rootRef, triggerRef, rowRef, onTriggerKeyDown: openFromTrigger,
    onMenuKeyDown: navigateMenu,
  } = useDropdownMenu({
    rowCount: rows.length,
    rowsKey: choosing,
    onActivate: (index) => {
      const row = rows[index];
      if (row) activate(row);
    },
    onEscape: choosing ? showItems : undefined,
    onClose: () => setChoosing(false),
  });

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (triggerReason === undefined) openFromTrigger(event);
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft' && choosing) {
      showItems();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    navigateMenu(event);
  }

  const exportLabel = t('archiveExportMenu.export');
  const menuLabel = choosing ? t('archiveExportMenu.chooseRecording') : exportLabel;
  const isSplit = primaryAction !== undefined;

  return (
    <div className={`archive-export-menu${isSplit ? ' archive-map-split' : ''}`} ref={rootRef}>
      {primaryAction ? (
        <button
          type="button"
          className="archive-map-open-btn"
          onClick={() => {
            if (open) close(false);
            primaryAction.onClick();
          }}
        >
          {primaryAction.label}
        </button>
      ) : null}
      <button
        type="button"
        ref={triggerRef}
        className={
          isSplit
            ? `archive-map-open-btn archive-map-split-trigger archive-export-trigger${open ? ' is-open' : ''}`
            : `archive-map-btn archive-export-trigger${open ? ' is-open' : ''}`
        }
        aria-label={isSplit ? exportLabel : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={triggerReason !== undefined || undefined}
        title={triggerReason ?? (isSplit ? exportLabel : undefined)}
        onClick={() => {
          if (triggerReason !== undefined) return;
          if (open) close(true);
          else openAt(0);
        }}
        onKeyDown={onTriggerKeyDown}
      >
        {isSplit ? null : <span>{exportLabel}</span>}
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
              buttonRef={rowRef(index)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
