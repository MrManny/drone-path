'use client';

import { useEffect, useId, useState } from 'react';
import { Check, ChevronDown, FolderOpen, LocateFixed, LocateOff, Tag } from 'lucide-react';

import { archiveTagKey } from 'drone-path-archive/tags';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';
import { ArchivePreviewThumbnail, useArchivePreview } from './ArchivePreviewThumbnail.js';
import { ArchiveTagLine } from './ArchiveTagLine.js';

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
  if (clip.telemetry && clip.telemetry.fixCount > 0) {
    return <span className="archive-badge">{t('archiveWorkspace.gpsTrack')}</span>;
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
  return (
    <button type="button" className="archive-clip-reveal"
      aria-label={t('archiveWorkspace.revealClipLabel', { name: leafName(clip.path) })}
      title={t('archiveWorkspace.revealClip')} disabled={clip.availability === 'offline'}
      onClick={() => onRevealClip(clip.path)}>
      <FolderOpen aria-hidden="true" />
    </button>
  );
}

function EditTags({ clip, actions }: { clip: Clip; actions: ClipActions }) {
  const t = useTranslation();
  const label = t('archiveTags.editClip', { name: leafName(clip.path) });
  return (
    <button type="button" className="archive-clip-tag" aria-label={label} title={label}
      aria-expanded={actions.tagEditorPath === clip.path}
      onClick={() => actions.onEditTags(clip.path)}>
      <Tag aria-hidden="true" />
    </button>
  );
}

function ArchiveClipRow({ clip, actions, matching }: { clip: Clip; actions: ClipActions; matching?: boolean }) {
  const t = useTranslation();
  const offline = clip.availability === 'offline';
  const clipName = leafName(clip.path);
  const duration = clip.video?.durationSec ?? null;
  const [failedPoster, setFailedPoster] = useState<string>();
  const preview = useArchivePreview(clip.posterId);

  return (
    <li className={`archive-clip-card${actions.selectedClipPath === clip.path ? ' is-selected' : ''}`}
      tabIndex={offline ? 0 : undefined}
      aria-label={offline ? t('archiveWorkspace.offlineClipLabel', { name: clipName }) : undefined}
      onPointerEnter={(event) => { if (event.pointerType !== 'touch') preview.start(); }}
      onPointerLeave={preview.stop}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible') &&
          (event.target === event.currentTarget || event.target.matches('.archive-clip-row'))) preview.start();
      }}
      onBlur={preview.stop}>
      <button className={`archive-clip-row${offline ? ' archive-clip-row-offline' : ''}`}
        {...clipButton(clip, actions, t)}>
        <ArchivePreviewThumbnail posterId={failedPoster !== clip.posterId ? clip.posterId : undefined}
          onPosterError={() => setFailedPoster(clip.posterId)} {...preview.thumbnail} />
        <span className="archive-clip-main">
          <span className="archive-clip-name" title={clip.path}>{clipName}</span>
          <span className="archive-clip-subline">
            <span className="readout">
              <span>{duration === null ? '--' : formatTime(duration)}</span>
              <span aria-hidden="true">{' · '}</span>
              <span>{clip.telemetry ? formatArchiveDistance(clip.telemetry.trackDistanceM, t) : '--'}</span>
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
    </li>
  );
}

interface ArchiveFlightCardProps extends ClipActions {
  flight: ArchiveFlightDto;
  recordingDate: string;
  showDate?: boolean;
  matches: ReadonlySet<string> | null;
  expanded: boolean;
  onToggle: () => void;
  onHover: (flightId: string | null) => void;
  onFilterTag: (tag: string) => void;
  exactTags: readonly string[];
}

export function ArchiveFlightCard({
  flight, recordingDate, showDate = true, matches, expanded, onToggle, onHover, onFilterTag, exactTags, ...actions
}: ArchiveFlightCardProps) {
  const t = useTranslation();
  const [failedPosters, setFailedPosters] = useState<ReadonlySet<string>>(() => new Set());
  const [filenameHovered, setFilenameHovered] = useState(false);
  const [filenameFocused, setFilenameFocused] = useState(false);
  const [filenameDismissed, setFilenameDismissed] = useState(false);
  const filenameVisible = (filenameHovered || filenameFocused) && !filenameDismissed;

  useEffect(() => {
    if (!filenameVisible) return;
    const dismissFilename = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setFilenameDismissed(true);
    };
    window.addEventListener('keydown', dismissFilename, { capture: true });
    return () => window.removeEventListener('keydown', dismissFilename, { capture: true });
  }, [filenameVisible]);

  const { clips } = flight;
  const tags = [...new Map(clips.flatMap(({ tags }) => tags ?? []).map((tag) => [archiveTagKey(tag), tag])).values()];
  const candidates = matches ? clips.filter(({ path }) => matches.has(path)) : clips;
  const representative = candidates.find(({ posterId }) => posterId && !failedPosters.has(posterId)) ?? candidates[0];
  const { posterId } = representative;
  const preview = useArchivePreview(posterId);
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
  const GpsIcon = gpsClips.length > 0 ? LocateFixed : LocateOff;
  const gpsLabel = gpsClips.length > 0 ? t('archiveWorkspace.gpsTrack') : t('archiveWorkspace.noTelemetryBadge');
  const detailsId = useId();
  const dateId = detailsId + '-date';
  const totalsId = detailsId + '-totals';
  const gpsLabelId = detailsId + '-gps';
  const descriptionIds = [
    showDate ? dateId : null,
    totalsId,
    gpsClips.length > 0 ? gpsLabelId : null,
  ].filter(Boolean).join(' ');
  const offlineSummary = !multiple && allOffline;

  return (
    <li className={`archive-flight${selected ? ' is-selected' : ''}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') onHover(flight.flightId);
      }}
      onPointerLeave={() => onHover(null)}>
      <div className="archive-flight-summary" tabIndex={offlineSummary ? 0 : undefined}
        role={offlineSummary ? 'group' : undefined}
        aria-describedby={offlineSummary ? descriptionIds : undefined}
        aria-label={offlineSummary ? t('archiveWorkspace.offlineClipLabel', { name }) : undefined}
        onPointerEnter={(event) => { if (event.pointerType !== 'touch') preview.start(); }}
        onPointerLeave={() => {
          setFilenameHovered(false);
          preview.stop();
        }}
        onFocus={(event) => {
          if (event.target.closest('.archive-clip-tag') || !event.target.matches(':focus-visible')) return;
          preview.start();
          setFilenameFocused(true);
          setFilenameDismissed(false);
        }}
        onBlur={() => {
          setFilenameFocused(false);
          preview.stop();
        }}>
        <button className={`archive-flight-button${offlineSummary ? ' is-offline' : ''}`}
          {...(multiple ? {
            type: 'button' as const,
            'aria-label': t('archiveWorkspace.flightClips', { flight: name }),
            'aria-expanded': expanded,
            onClick: onToggle,
          } : clipButton(representative, actions, t))} aria-describedby={descriptionIds}>
          <ArchivePreviewThumbnail posterId={posterId && !failedPosters.has(posterId) ? posterId : undefined}
            onPosterError={() => posterId && setFailedPosters((previous) => new Set([...previous, posterId]))}
            {...preview.thumbnail} />
          <span className="archive-flight-details">
            <span className="archive-flight-title" aria-hidden="true"
              onPointerEnter={(event) => {
                if (event.pointerType === 'touch' || filenameHovered) return;
                setFilenameHovered(true);
                setFilenameDismissed(false);
              }}>
              <span className="archive-flight-name-prefix">{namePrefix}</span>
              <span>{nameSuffix}</span>
            </span>
            <span className="archive-flight-meta-row">
              <GpsIcon className="archive-flight-gps" aria-hidden="true" />
              <span className="archive-flight-meta readout" id={totalsId}>
                <span>{durations.length > 0 ? formatTime(totalDuration) : '--'}</span>
                {gpsClips.length > 0 ? (
                  <>
                    <span aria-hidden="true">{' · '}</span>
                    <span>{formatArchiveDistance(totalDistance, t)}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">{' · '}</span>
                    <span>{t('archiveWorkspace.noTelemetryBadge')}</span>
                  </>
                )}
              </span>
              {showDate ? (
                <>
                  <span className="archive-flight-meta-sep" aria-hidden="true">{' · '}</span>
                  <span className="archive-flight-date" id={dateId}>{recordingDate}</span>
                </>
              ) : null}
              {allOffline ? (
                <span className="archive-badge archive-badge-offline">{t('archiveWorkspace.offlineBadge')}</span>
              ) : null}
              {!multiple && !allOffline && representative.status === 'error' ? (
                <span className="archive-badge archive-badge-error">{t('archiveWorkspace.errorBadge')}</span>
              ) : null}
              {multiple && matches ? (
                <span className="archive-flight-match">{t('archiveWorkspace.filenameMatches', { count: matches.size })}</span>
              ) : null}
            </span>
          </span>
          {multiple ? (
            <ChevronDown className="archive-flight-chevron" aria-hidden="true" />
          ) : selected ? (
            <Check className="archive-flight-selected-check" aria-hidden="true" />
          ) : null}
          <span className="archive-flight-filename-tooltip" aria-hidden="true" hidden={!filenameVisible}>{name}</span>
        </button>
        {!multiple ? <EditTags clip={representative} actions={actions} /> : null}
        {gpsClips.length > 0 ? <span id={gpsLabelId} className="sr-only">{gpsLabel}</span> : null}
      </div>
      {tags.length > 0 ? (
        <div className="archive-flight-tags">
          <ArchiveTagLine label={t('archiveTags.tags')}>
            {tags.map((tag) => (
              <button key={archiveTagKey(tag)} type="button" className="archive-tag-chip"
                aria-label={t('archiveTags.filterTag', { tag })} title={tag}
                aria-pressed={exactTags.some((exactTag) => archiveTagKey(exactTag) === archiveTagKey(tag))}
                onClick={() => onFilterTag(tag)}>
                <span>{tag}</span>
              </button>
            ))}
          </ArchiveTagLine>
        </div>
      ) : null}
      {multiple && expanded ? (
        <ul className="archive-clip-list">
          {clips.map((clip) => <ArchiveClipRow key={clip.path} clip={clip} actions={actions} matching={matches?.has(clip.path)} />)}
        </ul>
      ) : null}
    </li>
  );
}
