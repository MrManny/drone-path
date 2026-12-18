'use client';

import type { ReactNode } from 'react';
import { memo, useId } from 'react';
import { ArrowRight, ChevronDown, FolderOpen, Tag } from 'lucide-react';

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
    disabled: actions.opening || offline,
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
  ...actions
}: ArchiveFlightCardProps) {
  const t = useTranslation();
  const { clips } = flight;
  const tags = [...new Map(clips.flatMap(({ tags: clipTags }) => clipTags ?? []).map((tag) => [archiveTagKey(tag), tag])).values()];
  const primaryTag = tags[0] ?? null;
  const extraTagCount = tags.length > 1 ? tags.length - 1 : 0;
  const candidates = matches ? clips.filter(({ path }) => matches.has(path)) : clips;
  const representative = candidates[0] ?? clips[0];
  const name = leafName(clips[0].path);
  const nameCharacters = Array.from(name);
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

  return (
    <li
      className={`archive-flight${selected ? ' is-selected' : ''}${expanded ? ' is-expanded' : ''}${allOffline ? ' is-offline-flight' : ''}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') onHover(flight.flightId);
      }}
      onPointerLeave={() => onHover(null)}
    >
      <div
        className="archive-flight-summary"
        tabIndex={offlineSummary ? 0 : undefined}
        role={offlineSummary ? 'group' : undefined}
        aria-describedby={offlineSummary ? metaId : undefined}
        aria-label={offlineSummary ? t('archiveWorkspace.offlineClipLabel', { name }) : undefined}
      >
        <button
          className={`archive-flight-button${offlineSummary ? ' is-offline' : ''}`}
          {...(multiple
            ? {
                type: 'button' as const,
                'aria-label': t('archiveWorkspace.flightClips', { flight: name }),
                'aria-expanded': expanded,
                onFocus: () => actions.onSelectClip(representative.path),
                onMouseEnter: () => actions.onSelectClip(representative.path),
                onClick: () => {
                  actions.onSelectClip(representative.path);
                  onToggle(flight.flightId);
                },
              }
            : clipButton(representative, actions, t))}
          aria-describedby={metaId}
        >
          <span className="archive-flight-details">
            <span className="archive-flight-line-1">
              <span className="archive-flight-title" title={name} aria-hidden="true">
                <span className="archive-flight-name-prefix">{namePrefix}</span>
                <span>{nameSuffix}</span>
              </span>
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
          ) : !allOffline ? (
            <span className="archive-flight-open-btn" aria-hidden="true">
              <span>{t('atlasToolbar.openFlight')}</span>
              <ArrowRight size={12} />
            </span>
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
          {!multiple ? <EditTags clip={representative} actions={actions} /> : null}
          {multiple && !allOffline ? (
            <button
              type="button"
              className="archive-flight-open-btn"
              disabled={actions.opening}
              aria-label={t('archiveWorkspace.openClip', { name })}
              onClick={() => {
                actions.onSelectClip(representative.path);
                actions.onOpenClip(representative.path);
              }}
            >
              <span>{t('atlasToolbar.openFlight')}</span>
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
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
