'use client';

import { useEffect, useId, useState } from 'react';
import { ChevronDown, Download, Film, FolderOpen, LocateFixed, LocateOff, Video } from 'lucide-react';

import { archivePosterUrlFor } from '../../shared/appurls.js';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

type Clip = ArchiveFlightClipDto;

function Poster({ posterId, onError }: { posterId?: string; onError: () => void }) {
  return (
    <span className="archive-clip-poster" aria-hidden="true">
      {posterId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="archive-clip-poster-img" src={archivePosterUrlFor(posterId)} alt="" loading="lazy" onError={onError} />
      ) : <Film aria-hidden="true" />}
    </span>
  );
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
  onExportClipVideo?: (clip: Clip) => void;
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

function canExportClipVideo(clip: Clip): boolean {
  return (
    clip.availability !== 'offline' &&
    clip.status !== 'error' &&
    (clip.telemetry?.fixCount ?? 0) > 0
  );
}

function clipVideoExportHint(clip: Clip, t: ReturnType<typeof useTranslation>): string {
  if (clip.availability === 'offline') return t('archiveWorkspace.exportVideoOfflineHint');
  if (clip.status === 'error') return t('archiveWorkspace.exportVideoErrorHint');
  if ((clip.telemetry?.fixCount ?? 0) === 0) return t('archiveWorkspace.exportVideoNoGpsHint');
  return t('archiveWorkspace.exportClipVideo');
}

function ExportClipVideo({
  clip,
  onSelectClip,
  onExportClipVideo,
}: {
  clip: Clip;
  onSelectClip: ClipActions['onSelectClip'];
  onExportClipVideo: NonNullable<ClipActions['onExportClipVideo']>;
}) {
  const t = useTranslation();
  const name = leafName(clip.path);
  return (
    <button
      type="button"
      className="archive-clip-export"
      aria-label={t('archiveWorkspace.exportClipVideoLabel', { name })}
      title={clipVideoExportHint(clip, t)}
      disabled={!canExportClipVideo(clip)}
      onClick={() => {
        onSelectClip(clip.path);
        onExportClipVideo(clip);
      }}
    >
      <Video aria-hidden="true" />
    </button>
  );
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

interface ArchiveFlightCardProps extends ClipActions {
  flight: ArchiveFlightDto;
  recordingDate: string;
  matches: ReadonlySet<string> | null;
  expanded: boolean;
  onToggle: () => void;
  onHover: (flightId: string | null) => void;
  onExportFlightTrack?: (flight: ArchiveFlightDto) => void;
}

export function ArchiveFlightCard({ flight, recordingDate, matches, expanded, onToggle, onHover, onExportFlightTrack, ...actions }: ArchiveFlightCardProps) {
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
  const candidates = matches ? clips.filter(({ path }) => matches.has(path)) : clips;
  const representative = candidates.find(({ posterId }) => posterId && !failedPosters.has(posterId)) ?? candidates[0];
  const { posterId } = representative;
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
  const descriptionIds = [dateId, totalsId, gpsLabelId].join(' ');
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
        onPointerLeave={() => setFilenameHovered(false)}
        onFocus={(event) => {
          if (!event.target.matches(':focus-visible')) return;
          setFilenameFocused(true);
          setFilenameDismissed(false);
        }}
        onBlur={() => setFilenameFocused(false)}>
        <button className={`archive-flight-button${offlineSummary ? ' is-offline' : ''}`}
          {...(multiple ? {
            type: 'button' as const,
            'aria-label': t('archiveWorkspace.flightClips', { flight: name }),
            'aria-expanded': expanded,
            onClick: onToggle,
          } : clipButton(representative, actions, t))} aria-describedby={descriptionIds}>
          <Poster posterId={posterId && !failedPosters.has(posterId) ? posterId : undefined}
            onError={() => posterId && setFailedPosters((previous) => new Set([...previous, posterId]))} />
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
            <span className="archive-flight-date" id={dateId}>{recordingDate}</span>
            <span className="archive-flight-meta readout" id={totalsId}>
              <span>{durations.length > 0 ? formatTime(totalDuration) : '--'}</span>
              {gpsClips.length > 0 ? (
                <>
                  <span aria-hidden="true">{' · '}</span>
                  <span>{formatArchiveDistance(totalDistance, t)}</span>
                </>
              ) : null}
            </span>
            <GpsIcon className="archive-flight-gps" aria-hidden="true" />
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
          {multiple ? <ChevronDown className="archive-flight-chevron" aria-hidden="true" /> : null}
          <span className="archive-flight-filename-tooltip" aria-hidden="true" hidden={!filenameVisible}>{name}</span>
        </button>
        {((!multiple && actions.onExportClipVideo) || (onExportFlightTrack && gpsClips.length > 0)) ? (
          <div className="archive-flight-actions">
            {!multiple && actions.onExportClipVideo ? (
              <ExportClipVideo
                clip={representative}
                onSelectClip={actions.onSelectClip}
                onExportClipVideo={actions.onExportClipVideo}
              />
            ) : null}
            {onExportFlightTrack && gpsClips.length > 0 ? (
              <button
                type="button"
                className="archive-flight-export"
                aria-label={t('archiveWorkspace.exportFlightTrackLabel', { name })}
                title={t('archiveWorkspace.exportFlightTrack')}
                onClick={() => onExportFlightTrack(flight)}
              >
                <Download aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
        <span id={gpsLabelId} className="sr-only">{gpsLabel}</span>
      </div>
      {multiple && expanded ? (
        <ul className="archive-clip-list">
          {clips.map((clip) => {
            const clipName = leafName(clip.path);
            const matching = matches?.has(clip.path);
            const duration = clip.video?.durationSec ?? null;
            return (
              <li key={clip.path} className={`archive-clip-card${actions.selectedClipPath === clip.path ? ' is-selected' : ''}`}>
                <button className={`archive-clip-row${clip.availability === 'offline' ? ' archive-clip-row-offline' : ''}`}
                  {...clipButton(clip, actions, t)}>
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
                  {actions.onExportClipVideo ? (
                    <ExportClipVideo
                      clip={clip}
                      onSelectClip={actions.onSelectClip}
                      onExportClipVideo={actions.onExportClipVideo}
                    />
                  ) : null}
                  <RevealClip clip={clip} onRevealClip={actions.onRevealClip} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}
