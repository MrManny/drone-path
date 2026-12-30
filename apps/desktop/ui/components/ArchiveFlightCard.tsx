'use client';

import type { ReactNode } from 'react';
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, FolderOpen, MoreHorizontal, Pencil, Tag, X } from 'lucide-react';

import { MAX_FLIGHT_NAME_LENGTH } from 'drone-path-archive/flight-names';
import { archiveTagKey } from 'drone-path-archive/tags';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { useDropdownMenu } from '../hooks/useDropdownMenu.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { useTranslation } from '../lib/i18n.js';
import { ArchiveThumbnail } from './ArchiveThumbnail.js';

type Clip = ArchiveFlightClipDto;

function splitMiddleName(name: string): { prefix: string; suffix: string } {
  const chars = Array.from(name);
  const suffixLength = Math.min(10, Math.floor(chars.length / 2));
  const suffixStart = chars.length - suffixLength;
  return {
    prefix: chars.slice(0, suffixStart).join(''),
    suffix: chars.slice(suffixStart).join(''),
  };
}

function ClipBadge({ clip }: { clip: Clip }) {
  const t = useTranslation();
  if (clip.availability === 'offline') {
    return <span className="archive-badge archive-badge-offline">{t('archiveWorkspace.offlineBadge')}</span>;
  }
  if (clip.status === 'error') {
    return <span className="archive-badge archive-badge-error">{t('archiveWorkspace.errorBadge')}</span>;
  }
  if (clip.status === 'no-telemetry' || clip.status === 'no-gps') {
    return <span className="archive-badge">{t('archiveWorkspace.noTelemetryBadge')}</span>;
  }
  return null;
}

interface ClipActions {
  opening: boolean;
  selectedClipPath: string | null;
  onSelectClip: (path: string) => void;
  onOpenClip: (path: string) => void;
  onRevealClip: (path: string) => void;
  onEditTags: (path: string) => void;
  tagEditorPath: string | null;
  editor?: ReactNode;
}

function clipButton(clip: Clip, actions: ClipActions, t: ReturnType<typeof useTranslation>) {
  const name = leafName(clip.path);
  const offline = clip.availability === 'offline';
  return {
    type: 'button' as const,
    disabled: actions.opening,
    'aria-label': offline ? t('archiveWorkspace.offlineClipLabel', { name }) : t('archiveWorkspace.openClip', { name }),
    'data-selected': actions.selectedClipPath === clip.path ? 'true' : undefined,
    'data-archive-clip': clip.path,
    title: offline ? t('archiveWorkspace.offlineClipHint', { path: clip.path }) : undefined,
    onFocus: () => actions.onSelectClip(clip.path),
    onMouseEnter: () => actions.onSelectClip(clip.path),
    onClick: () => {
      actions.onSelectClip(clip.path);
      actions.onOpenClip(clip.path);
    },
  };
}

function RevealClip({ clip, onRevealClip }: { clip: Clip; onRevealClip: ClipActions['onRevealClip'] }) {
  const t = useTranslation();
  const offline = clip.availability === 'offline';
  return (
    <button
      type="button"
      className="archive-clip-reveal"
      aria-label={t('archiveWorkspace.revealClipLabel', { name: leafName(clip.path) })}
      title={offline ? t('archiveWorkspace.offlineClipHint', { path: clip.path }) : t('archiveWorkspace.revealClip')}
      disabled={offline}
      onClick={() => onRevealClip(clip.path)}
    >
      <FolderOpen size={13} aria-hidden="true" />
    </button>
  );
}

function EditTags({ clip, actions }: { clip: Clip; actions: ClipActions }) {
  const t = useTranslation();
  const label = t('archiveTags.editClip', { name: leafName(clip.path) });
  return (
    <button
      type="button"
      className="archive-clip-tag"
      aria-label={label}
      title={label}
      aria-expanded={actions.tagEditorPath === clip.path}
      onClick={() => actions.onEditTags(clip.path)}
    >
      <Tag size={13} aria-hidden="true" />
    </button>
  );
}

function ArchiveClipRow({ clip, actions, matching }: { clip: Clip; actions: ClipActions; matching?: boolean }) {
  const t = useTranslation();
  const offline = clip.availability === 'offline';
  const clipName = leafName(clip.path);
  const clipNameParts = splitMiddleName(clipName);
  const isPhoto = clip.mediaType === 'photo';
  const duration = clip.video?.durationSec ?? null;

  return (
    <li
      className={`archive-clip-card${actions.selectedClipPath === clip.path ? ' is-selected' : ''}`}
      tabIndex={offline ? 0 : undefined}
      aria-label={offline ? t('archiveWorkspace.offlineClipLabel', { name: clipName }) : undefined}
    >
      <button
        className={`archive-clip-row${offline ? ' archive-clip-row-offline' : ''}`}
        {...clipButton(clip, actions, t)}
      >
        <ArchiveThumbnail
          posterId={clip.posterId}
          mediaType={clip.mediaType}
          isOffline={offline}
          durationSec={duration}
          size="clip"
          showPlayOverlay={!offline}
        />
        <span className="archive-clip-main">
          <span className="archive-clip-name archive-flight-title" title={clip.path}>
            <span className="archive-flight-name-prefix">{clipNameParts.prefix}</span>
            <span>{clipNameParts.suffix}</span>
          </span>
          <span className="archive-clip-subline">
            <span className="readout">
              {isPhoto ? (
                <span>{t('archiveWorkspace.photoLabel')}</span>
              ) : clip.telemetry ? (
                <span>{formatArchiveDistance(clip.telemetry.trackDistanceM, t)}</span>
              ) : duration === null ? (
                <span>--</span>
              ) : null}
            </span>
            <ClipBadge clip={clip} />
            {matching ? <span className="archive-flight-match">{t('archiveWorkspace.filenameMatch')}</span> : null}
          </span>
        </span>
      </button>
      <div className="archive-clip-actions">
        <EditTags clip={clip} actions={actions} />
        <RevealClip clip={clip} onRevealClip={actions.onRevealClip} />
      </div>
      {actions.tagEditorPath === clip.path ? actions.editor : null}
    </li>
  );
}

interface FlightMenuItem {
  key: string;
  icon: ReactNode;
  label: string;
  onSelect: () => void;
}

interface ArchiveFlightCardProps extends ClipActions {
  flight: ArchiveFlightDto;
  recordingDate: string;
  showDate?: boolean;
  matches: ReadonlySet<string> | null;
  expanded: boolean;
  onToggle: (flightId: string) => void;
  onHover: (flightId: string | null) => void;
  onFilterTag: (tag: string) => void;
  exactTags: readonly string[];
  renaming?: boolean;
  onStartRename?: (flightId: string) => void;
  onCancelRename?: () => void;
  onRenameFlight?: (flightId: string, name: string | null) => Promise<boolean>;
}

function FlightRenameForm({
  flightId,
  initialName,
  fallbackName,
  onSave,
  onCancel,
}: {
  flightId: string;
  initialName: string | undefined;
  fallbackName: string;
  onSave: (flightId: string, name: string | null) => Promise<boolean>;
  onCancel: () => void;
}) {
  const t = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(initialName ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  async function submit() {
    if (saving) return;
    const trimmed = draft.trim();
    const next = trimmed.length > 0 ? trimmed : null;
    if (next === (initialName ?? null)) {
      onCancel();
      return;
    }
    setSaving(true);
    try {
      if (await onSave(flightId, next)) onCancel();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="archive-flight-rename-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.stopPropagation();
        }
      }}
    >
      <input
        ref={inputRef}
        type="text"
        className="archive-flight-rename-input"
        value={draft}
        maxLength={MAX_FLIGHT_NAME_LENGTH}
        disabled={saving}
        placeholder={fallbackName}
        aria-label={t('archiveWorkspace.flightNameInputLabel', { flight: fallbackName })}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      <button
        type="submit"
        className="archive-flight-rename-btn is-save"
        disabled={saving}
        aria-label={t('archiveWorkspace.saveFlightName')}
        title={t('archiveWorkspace.saveFlightName')}
      >
        <Check size={13} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="archive-flight-rename-btn"
        disabled={saving}
        aria-label={t('archiveWorkspace.cancelFlightRename')}
        title={t('archiveWorkspace.cancelFlightRename')}
        onClick={onCancel}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </form>
  );
}

export const ArchiveFlightCard = memo(function ArchiveFlightCard({
  flight,
  recordingDate,
  showDate = true,
  matches,
  expanded,
  onToggle,
  onHover,
  onFilterTag,
  exactTags,
  renaming = false,
  onStartRename,
  onCancelRename,
  onRenameFlight,
  ...actions
}: ArchiveFlightCardProps) {
  const t = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const { clips } = flight;
  const tags = [...new Map(clips.flatMap(({ tags: clipTags }) => clipTags ?? []).map((tag) => [archiveTagKey(tag), tag])).values()];
  const primaryTag = tags[0] ?? null;
  const extraTagCount = tags.length > 1 ? tags.length - 1 : 0;
  const candidates = matches ? clips.filter(({ path }) => matches.has(path)) : clips;
  const representative = candidates[0] ?? clips[0];
  const fallbackName = leafName(clips[0].path);
  const customName = flight.name;
  const displayName = customName ?? fallbackName;
  const { prefix: namePrefix, suffix: nameSuffix } = splitMiddleName(fallbackName);
  const multiple = clips.length > 1;
  const selected = clips.some(({ path }) => path === actions.selectedClipPath);
  const durations = clips.map(({ video }) => video?.durationSec).filter((duration) => typeof duration === 'number');
  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);
  const allOffline = clips.every(({ availability }) => availability === 'offline');
  const gpsClips = clips.filter(({ telemetry }) => (telemetry?.fixCount ?? 0) > 0);
  const totalDistance = gpsClips.reduce((sum, clip) => sum + (clip.telemetry?.trackDistanceM ?? 0), 0);
  const isSinglePhoto = !multiple && representative.mediaType === 'photo';
  const thumbDuration = multiple
    ? (durations.length > 0 ? totalDuration : null)
    : (representative.video?.durationSec ?? null);
  const metaItems: ReactNode[] = [];
  if (showDate && recordingDate) {
    metaItems.push(<span key="date" className="archive-flight-date">{recordingDate}</span>);
  }
  if (multiple) {
    metaItems.push(<span key="clips">{t('shell.clipCount', { count: clips.length })}</span>);
  }
  if (isSinglePhoto) {
    metaItems.push(<span key="photo">{t('archiveWorkspace.photoLabel')}</span>);
  } else {
    if (gpsClips.length > 0) {
      metaItems.push(<span key="distance">{formatArchiveDistance(totalDistance, t)}</span>);
    }
    if (durations.length === 0) {
      metaItems.push(<span key="duration">--</span>);
    }
  }
  const detailsId = useId();
  const metaId = `${detailsId}-meta`;
  const offlineSummary = !multiple && allOffline;
  const primaryTagActive = primaryTag
    ? exactTags.some((exactTag) => archiveTagKey(exactTag) === archiveTagKey(primaryTag))
    : false;
  const canRename = onStartRename !== undefined && onRenameFlight !== undefined;
  const hasMenu = canRename || !multiple;

  const menuItems: FlightMenuItem[] = [
    ...(!multiple
      ? [{
        key: 'tags',
        icon: <Tag size={13} aria-hidden="true" />,
        label: t('archiveTags.edit'),
        onSelect: () => {
          close(false);
          actions.onEditTags(representative.path);
        },
      }]
      : []),
    ...(canRename
      ? [{
        key: 'rename',
        icon: <Pencil size={13} aria-hidden="true" />,
        label: t('archiveWorkspace.renameFlight'),
        onSelect: () => {
          close(false);
          onStartRename(flight.flightId);
        },
      }]
      : []),
    ...(canRename && customName
      ? [{
        key: 'clearName',
        icon: <X size={13} aria-hidden="true" />,
        label: t('archiveWorkspace.clearFlightName'),
        onSelect: () => {
          close(false);
          triggerRef.current?.focus();
          void onRenameFlight(flight.flightId, null);
        },
      }]
      : []),
  ];
  const { open: menuOpen, openAt, close, rootRef, triggerRef, rowRef, onMenuKeyDown } = useDropdownMenu({ rowCount: menuItems.length });

  // Layout effect: reveal the whole menu before the hook focuses its first row.
  useLayoutEffect(() => {
    if (menuOpen) menuRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [menuOpen]);

  return (
    <li
      className={`archive-flight${selected ? ' is-selected' : ''}${expanded ? ' is-expanded' : ''}${allOffline ? ' is-offline-flight' : ''}${menuOpen ? ' has-menu-open' : ''}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') onHover(flight.flightId);
      }}
      onPointerLeave={() => onHover(null)}
    >
      <div
        className="archive-flight-summary"
        tabIndex={offlineSummary && !renaming ? 0 : undefined}
        role={offlineSummary && !renaming ? 'group' : undefined}
        aria-describedby={offlineSummary && !renaming ? metaId : undefined}
        aria-label={offlineSummary && !renaming ? t('archiveWorkspace.offlineClipLabel', { name: displayName }) : undefined}
        onContextMenu={(event) => {
          if (!hasMenu || renaming) return;
          event.preventDefault();
          if (menuOpen) return;
          const focused = document.activeElement;
          openAt(0, focused instanceof HTMLElement && event.currentTarget.contains(focused) ? focused : null);
        }}
      >
        {renaming && onRenameFlight && onCancelRename ? (
          <FlightRenameForm
            key={flight.flightId}
            flightId={flight.flightId}
            initialName={customName}
            fallbackName={fallbackName}
            onSave={onRenameFlight}
            onCancel={onCancelRename}
          />
        ) : (
          <>
            {multiple && !allOffline ? (
              <button
                type="button"
                className="archive-flight-thumb-btn"
                data-archive-clip={representative.path}
                disabled={actions.opening}
                aria-label={t('archiveWorkspace.openClip', { name: displayName })}
                title={t('atlasToolbar.openFlight')}
                onFocus={() => actions.onSelectClip(representative.path)}
                onMouseEnter={() => actions.onSelectClip(representative.path)}
                onClick={() => {
                  actions.onSelectClip(representative.path);
                  actions.onOpenClip(representative.path);
                }}
              >
                <ArchiveThumbnail
                  posterId={representative.posterId}
                  mediaType={representative.mediaType}
                  isOffline={false}
                  durationSec={thumbDuration}
                  stacked
                  showPlayOverlay
                />
              </button>
            ) : null}
            <button
              className={`archive-flight-button${offlineSummary ? ' is-offline' : ''}`}
              {...(multiple
                ? {
                    type: 'button' as const,
                    'aria-label': t('archiveWorkspace.flightClips', { flight: displayName }),
                    'aria-expanded': expanded,
                    onFocus: () => actions.onSelectClip(representative.path),
                    onMouseEnter: () => actions.onSelectClip(representative.path),
                    onClick: () => {
                      actions.onSelectClip(representative.path);
                      onToggle(flight.flightId);
                    },
                  }
                : {
                    ...clipButton(representative, actions, t),
                    'aria-label': allOffline
                      ? t('archiveWorkspace.offlineClipLabel', { name: displayName })
                      : t('archiveWorkspace.openClip', { name: displayName }),
                  })}
              aria-describedby={metaId}
            >
              {!multiple || allOffline ? (
                <ArchiveThumbnail
                  posterId={representative.posterId}
                  mediaType={representative.mediaType}
                  isOffline={allOffline}
                  durationSec={thumbDuration}
                  stacked={multiple}
                  showPlayOverlay={!allOffline}
                />
              ) : null}
              <span className="archive-flight-details">
                <span className="archive-flight-line-1">
                  {customName ? (
                    <span className="archive-flight-title is-custom-name" title={customName} aria-hidden="true">
                      {customName}
                    </span>
                  ) : (
                    <span className="archive-flight-title" title={fallbackName} aria-hidden="true">
                      <span className="archive-flight-name-prefix">{namePrefix}</span>
                      <span>{nameSuffix}</span>
                    </span>
                  )}
                  {allOffline ? (
                    <span className="archive-badge archive-badge-offline">
                      {t('archiveWorkspace.offlineBadge')}
                    </span>
                  ) : null}
                  {!multiple && !allOffline && representative.status === 'error' ? (
                    <span className="archive-badge archive-badge-error">
                      {t('archiveWorkspace.errorBadge')}
                    </span>
                  ) : null}
                  {multiple && matches ? (
                    <span className="archive-flight-match">
                      {t('archiveWorkspace.filenameMatches', { count: matches.size })}
                    </span>
                  ) : null}
                </span>

                <span className="archive-flight-line-2" id={metaId}>
                  <span className="archive-flight-meta readout">
                    {metaItems.map((item, index) => (
                      <span key={index}>
                        {index > 0 ? <span aria-hidden="true">{' · '}</span> : null}
                        {item}
                      </span>
                    ))}
                  </span>
                </span>
              </span>
              {multiple ? (
                <ChevronDown size={14} className="archive-flight-chevron" aria-hidden="true" />
              ) : null}
            </button>

            <div className="archive-flight-row-trailing">
              {primaryTag ? (
                <button
                  type="button"
                  className={`archive-tag-chip${primaryTagActive ? ' is-active' : ''}`}
                  aria-label={t('archiveTags.filterTag', { tag: primaryTag })}
                  title={tags.join(', ')}
                  aria-pressed={primaryTagActive}
                  onClick={() => onFilterTag(primaryTag)}
                >
                  <span>{primaryTag}</span>
                  {extraTagCount > 0 ? <span className="archive-tag-more">+{extraTagCount}</span> : null}
                </button>
              ) : null}
              {hasMenu ? (
                <div className="archive-flight-menu-wrap" ref={rootRef}>
                  <button
                    type="button"
                    ref={triggerRef}
                    className="archive-flight-action"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={t('archiveWorkspace.flightActionsLabel', { flight: displayName })}
                    title={t('archiveWorkspace.flightActions')}
                    onClick={() => (menuOpen ? close(false) : openAt(0))}
                  >
                    <MoreHorizontal size={14} aria-hidden="true" />
                  </button>
                  {menuOpen ? (
                    // A focusable panel keeps keyboard handling alive after a press between items blurs the row.
                    <div className="archive-flight-menu" role="menu" tabIndex={-1} ref={menuRef} onKeyDown={onMenuKeyDown}>
                      {menuItems.map((item, index) => (
                        <button
                          key={item.key}
                          type="button"
                          role="menuitem"
                          className="archive-flight-menu-item"
                          ref={rowRef(index)}
                          onClick={item.onSelect}
                        >
                          {item.icon}
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>

      {!multiple ? actions.editor : null}

      {multiple && expanded ? (
        <ul className="archive-clip-list">
          {clips.map((clip) => (
            <ArchiveClipRow
              key={clip.path}
              clip={clip}
              actions={actions}
              matching={matches?.has(clip.path)}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
});
