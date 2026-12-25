'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import { memo, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, FolderOpen, MoreHorizontal, Pencil, Tag, X } from 'lucide-react';

import { MAX_FLIGHT_NAME_LENGTH } from 'drone-path-archive/flight-names';
import { archiveTagKey } from 'drone-path-archive/tags';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

type Clip = ArchiveFlightClipDto;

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
        <span className="archive-clip-main">
          <span className="archive-clip-name" title={clip.path}>{clipName}</span>
          <span className="archive-clip-subline">
            <span className="readout">
              <span>{duration === null ? '--' : formatTime(duration)}</span>
              {clip.telemetry ? (
                <>
                  <span aria-hidden="true">{' · '}</span>
                  <span>{formatArchiveDistance(clip.telemetry.trackDistanceM, t)}</span>
                </>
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuReturnRef = useRef<HTMLElement | null>(null);
  const { clips } = flight;
  const tags = [...new Map(clips.flatMap(({ tags: clipTags }) => clipTags ?? []).map((tag) => [archiveTagKey(tag), tag])).values()];
  const primaryTag = tags[0] ?? null;
  const extraTagCount = tags.length > 1 ? tags.length - 1 : 0;
  const candidates = matches ? clips.filter(({ path }) => matches.has(path)) : clips;
  const representative = candidates[0] ?? clips[0];
  const fallbackName = leafName(clips[0].path);
  const customName = flight.name;
  const displayName = customName ?? fallbackName;
  const nameCharacters = Array.from(fallbackName);
  const suffixLength = Math.min(8, Math.floor(nameCharacters.length / 2));
  const suffixStart = nameCharacters.length - suffixLength;
  const namePrefix = nameCharacters.slice(0, suffixStart).join('');
  const nameSuffix = nameCharacters.slice(suffixStart).join('');
  const multiple = clips.length > 1;
  const selected = clips.some(({ path }) => path === actions.selectedClipPath);
  const durations = clips.map(({ video }) => video?.durationSec).filter((duration) => typeof duration === 'number');
  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);
  const allOffline = clips.every(({ availability }) => availability === 'offline');
  const gpsClips = clips.filter(({ telemetry }) => (telemetry?.fixCount ?? 0) > 0);
  const totalDistance = gpsClips.reduce((sum, clip) => sum + (clip.telemetry?.trackDistanceM ?? 0), 0);
  const detailsId = useId();
  const metaId = `${detailsId}-meta`;
  const offlineSummary = !multiple && allOffline;
  const primaryTagActive = primaryTag
    ? exactTags.some((exactTag) => archiveTagKey(exactTag) === archiveTagKey(primaryTag))
    : false;
  const canRename = onStartRename !== undefined && onRenameFlight !== undefined;
  const hasMenu = canRename || !multiple;

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.scrollIntoView?.({ block: 'nearest' });
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    function onPointerDown(event: PointerEvent) {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMenuOpen(false);
        menuReturnRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') {
      setMenuOpen(false);
      return;
    }
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const current = items.findIndex((item) => item === document.activeElement);
    let next: number;
    if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = current <= 0 ? items.length - 1 : current - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  }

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
          menuReturnRef.current =
            focused instanceof HTMLElement && event.currentTarget.contains(focused) ? focused : menuTriggerRef.current;
          setMenuOpen(true);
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
                    {showDate && recordingDate ? (
                      <>
                        <span className="archive-flight-date">{recordingDate}</span>
                        <span aria-hidden="true">{' · '}</span>
                      </>
                    ) : null}
                    {multiple ? (
                      <>
                        <span>{t('shell.clipCount', { count: clips.length })}</span>
                        <span aria-hidden="true">{' · '}</span>
                      </>
                    ) : null}
                    {gpsClips.length > 0 ? (
                      <>
                        <span>{formatArchiveDistance(totalDistance, t)}</span>
                        <span aria-hidden="true">{' · '}</span>
                      </>
                    ) : null}
                    <span>{durations.length > 0 ? formatTime(totalDuration) : '--'}</span>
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
                <div className="archive-flight-menu-wrap" ref={menuWrapRef}>
                  <button
                    type="button"
                    ref={menuTriggerRef}
                    className="archive-flight-action"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={t('archiveWorkspace.flightActionsLabel', { flight: displayName })}
                    title={t('archiveWorkspace.flightActions')}
                    onClick={() => {
                      menuReturnRef.current = menuTriggerRef.current;
                      setMenuOpen((open) => !open);
                    }}
                  >
                    <MoreHorizontal size={14} aria-hidden="true" />
                  </button>
                  {menuOpen ? (
                    <div className="archive-flight-menu" role="menu" ref={menuRef} onKeyDown={onMenuKeyDown}>
                      {!multiple ? (
                        <button
                          type="button"
                          role="menuitem"
                          className="archive-flight-menu-item"
                          onClick={() => {
                            setMenuOpen(false);
                            actions.onEditTags(representative.path);
                          }}
                        >
                          <Tag size={13} aria-hidden="true" />
                          <span>{t('archiveTags.edit')}</span>
                        </button>
                      ) : null}
                      {canRename ? (
                        <button
                          type="button"
                          role="menuitem"
                          className="archive-flight-menu-item"
                          onClick={() => {
                            setMenuOpen(false);
                            onStartRename(flight.flightId);
                          }}
                        >
                          <Pencil size={13} aria-hidden="true" />
                          <span>{t('archiveWorkspace.renameFlight')}</span>
                        </button>
                      ) : null}
                      {canRename && customName ? (
                        <button
                          type="button"
                          role="menuitem"
                          className="archive-flight-menu-item"
                          onClick={() => {
                            setMenuOpen(false);
                            menuTriggerRef.current?.focus();
                            void onRenameFlight(flight.flightId, null);
                          }}
                        >
                          <X size={13} aria-hidden="true" />
                          <span>{t('archiveWorkspace.clearFlightName')}</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {!allOffline ? (
                // A single recording's row already opens it, so only pointer users need this second target.
                <button
                  type="button"
                  className="archive-flight-open-btn"
                  data-archive-clip={multiple ? undefined : representative.path}
                  disabled={actions.opening}
                  aria-hidden={multiple ? undefined : true}
                  tabIndex={multiple ? undefined : -1}
                  aria-label={t('archiveWorkspace.openClip', { name: displayName })}
                  title={t('atlasToolbar.openFlight')}
                  onClick={() => {
                    actions.onSelectClip(representative.path);
                    actions.onOpenClip(representative.path);
                  }}
                >
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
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
