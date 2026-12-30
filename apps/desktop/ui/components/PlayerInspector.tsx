'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import { Download, FileJson, Layers, Map as MapIcon } from 'lucide-react';

import type { KinematicShot } from 'drone-path-core/shot-segmentation';
import type { RenderConfig } from 'drone-path-engine/config';
import type { ArchiveFlightDto, NleMarkerFormat, NleMarkerInput, UiSession } from '../../shared/ipc.js';
import { formatArchiveAltitude, formatArchiveDistance } from '../lib/archivedistance.js';
import type { FrameSource } from '../lib/framestore.js';
import { formatTime } from '../lib/frametime.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import { shotIndexAt, shotLabel, timelineTime } from '../lib/timelinedata.js';
import { MapStudioPanel } from './MapStudioPanel.js';
import { ShotMotionIcon } from './ShotMotionIcon.js';
import styles from './PlayerInspector.module.css';

export type PlayerInspectorTab = 'shots' | 'studio';

export interface PlayerInspectorProps {
  session: UiSession;
  flight?: ArchiveFlightDto | null;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  frame?: FrameSource;
  onSeekToSec: (sec: number) => void;
  onExportNleMarkers?: (format: NleMarkerFormat, markers: NleMarkerInput[]) => void;
  exportingNle?: boolean;
  onExportTelemetry?: () => void;
  activeTab?: PlayerInspectorTab;
  onSelectTab?: (tab: PlayerInspectorTab) => void;
  requestedTab?: PlayerInspectorTab;
  requestedTabNonce?: number;
  /** When true, omits the standalone 2-tab header and fills the Unified Right Rail body. */
  embedded?: boolean;
}

export function PlayerInspector({
  session,
  flight = null,
  settings,
  onSettingsChange,
  frame,
  onSeekToSec,
  onExportNleMarkers,
  exportingNle = false,
  onExportTelemetry,
  activeTab,
  onSelectTab,
  requestedTab,
  requestedTabNonce = 0,
  embedded = false,
}: PlayerInspectorProps) {
  const t = useTranslation();
  const locale = useLocale();
  const [uncontrolledTab, setUncontrolledTab] = useState<PlayerInspectorTab>(
    activeTab ?? requestedTab ?? 'shots',
  );
  const [appliedTabNonce, setAppliedTabNonce] = useState(requestedTabNonce);
  if (requestedTabNonce !== appliedTabNonce) {
    setAppliedTabNonce(requestedTabNonce);
    if (requestedTab) setUncontrolledTab(requestedTab);
  }
  const tab = activeTab ?? uncontrolledTab;
  const selectTab = (next: PlayerInspectorTab) => {
    setUncontrolledTab(next);
    onSelectTab?.(next);
  };
  const shots: readonly KinematicShot[] = session.shots ?? [];
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
    () => new Set(shots.map((_, i) => i)),
  );

  const subscribe = useCallback(
    (onStoreChange: () => void) => (frame ? frame.subscribe(onStoreChange) : () => {}),
    [frame],
  );
  const activeShotIndex = useSyncExternalStore(
    subscribe,
    () => {
      if (!frame || shots.length === 0 || !(session.video.fps > 0)) return -1;
      return shotIndexAt(shots, frame.get() / session.video.fps);
    },
    () => -1,
  );

  const toggleIndex = (index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const allSelected = shots.length > 0 && selectedIndices.size === shots.length;
  const toggleAll = () => {
    if (allSelected) setSelectedIndices(new Set());
    else setSelectedIndices(new Set(shots.map((_, i) => i)));
  };

  const selectedMarkers: NleMarkerInput[] = shots
    .map((shot, index) => ({ shot, index }))
    .filter(({ index }) => selectedIndices.has(index))
    .map(({ shot }) => ({
      startSec: shot.startSec,
      endSec: shot.endSec,
      label: shotLabel(shot.type, t),
    }));

  const isPhoto = session.mediaType === 'photo';
  const hasTelemetry = session.scene !== null;
  const photoDimensionsDisplay =
    session.video.width > 0 && session.video.height > 0
      ? `${session.video.width}×${session.video.height}`
      : '—';
  const fpsDisplay =
    session.video.fps > 0
      ? Number.isInteger(session.video.fps)
        ? String(session.video.fps)
        : session.video.fps.toFixed(2)
      : '—';

  return (
    <aside
      className={embedded ? `${styles.inspector} ${styles.embedded}` : styles.inspector}
      aria-label={t('playerInspector.regionLabel')}
    >
      {!embedded ? (
        <div className={styles.tabBar} role="tablist" aria-label={t('playerInspector.tabsLabel')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'shots'}
            className={styles.tab}
            onClick={() => selectTab('shots')}
          >
            <Layers size={14} aria-hidden="true" />
            <span>{t('playerInspector.shotsTab')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'studio'}
            className={styles.tab}
            onClick={() => selectTab('studio')}
          >
            <MapIcon size={14} aria-hidden="true" />
            <span>{t('playerInspector.mapStudioTab')}</span>
          </button>
        </div>
      ) : null}

      <div className={styles.body} role="tabpanel">
        {isPhoto ? (
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>{t('playerInspector.photoTelemetryTitle')}</h3>
            </div>
            <div className={styles.telemetryGrid}>
              <div className={styles.statCard}>
                <span className={styles.statLabel}>{t('playerInspector.altitude')}</span>
                <span className={styles.statValue}>
                  {formatArchiveAltitude(session.maxAltitudeM, t)}
                </span>
              </div>
              <div className={styles.statCard}>
                <span className={styles.statLabel}>{t('playerInspector.photoDimensions')}</span>
                <span className={styles.statValue}>{photoDimensionsDisplay}</span>
              </div>
            </div>
            {onExportTelemetry ? (
              <button
                type="button"
                className={styles.exportCard}
                disabled={!hasTelemetry}
                onClick={onExportTelemetry}
              >
                <span className={styles.exportCardText}>
                  <span className={styles.exportCardTitle}>{t('playerInspector.exportPhotoTrack')}</span>
                  <span className={styles.exportCardSub}>{t('playerInspector.exportPhotoTrackSub')}</span>
                </span>
                <Download size={15} aria-hidden="true" />
              </button>
            ) : null}
          </section>
        ) : tab === 'shots' ? (
          <>
            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <h3 className={styles.sectionTitle}>
                  {t('playerInspector.detectedShots', { count: shots.length })}
                </h3>
                {shots.length > 0 ? (
                  <button type="button" className={styles.textBtn} onClick={toggleAll}>
                    {allSelected ? t('playerInspector.clearSelection') : t('playerInspector.selectAll')}
                  </button>
                ) : null}
              </div>

              {shots.length > 0 ? (
                <div className={styles.shotList}>
                  {shots.map((shot, index) => {
                    const label = shotLabel(shot.type, t);
                    const range = `${timelineTime(shot.startSec, locale)} – ${timelineTime(shot.endSec, locale)}`;
                    const checked = selectedIndices.has(index);
                    return (
                      <div
                        key={`${shot.type}-${shot.startSec}-${index}`}
                        className={styles.shotRow}
                        data-active={index === activeShotIndex ? 'true' : undefined}
                      >
                        <input
                          type="checkbox"
                          className={styles.shotCheck}
                          checked={checked}
                          aria-label={t('playerInspector.selectShot', { label, range })}
                          onChange={() => toggleIndex(index)}
                        />
                        <button
                          type="button"
                          className={styles.shotSeekBtn}
                          onClick={() => onSeekToSec(shot.startSec)}
                        >
                          <ShotMotionIcon type={shot.type} className={styles.shotIcon} />
                          <span className={styles.shotInfo}>
                            <span className={styles.shotName}>{label}</span>
                            <span className={styles.shotRange}>{range}</span>
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className={styles.emptyNote}>{t('playerInspector.noShots')}</p>
              )}
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <h3 className={styles.sectionTitle}>{t('playerInspector.nleExportTitle')}</h3>
              </div>
              <div className={styles.exportGrid}>
                <button
                  type="button"
                  className={styles.exportCard}
                  disabled={!onExportNleMarkers || selectedMarkers.length === 0 || exportingNle}
                  onClick={() => onExportNleMarkers?.('csv', selectedMarkers)}
                >
                  <span className={styles.exportCardText}>
                    <span className={styles.exportCardTitle}>{t('playerInspector.davinciResolve')}</span>
                    <span className={styles.exportCardSub}>
                      {t('playerInspector.davinciResolveSub', { count: selectedMarkers.length })}
                    </span>
                  </span>
                  <Download size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.exportCard}
                  disabled={!onExportNleMarkers || selectedMarkers.length === 0 || exportingNle}
                  onClick={() => onExportNleMarkers?.('fcpxml', selectedMarkers)}
                >
                  <span className={styles.exportCardText}>
                    <span className={styles.exportCardTitle}>{t('playerInspector.finalCutPro')}</span>
                    <span className={styles.exportCardSub}>
                      {t('playerInspector.finalCutProSub', { count: selectedMarkers.length })}
                    </span>
                  </span>
                  <Download size={15} aria-hidden="true" />
                </button>
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <h3 className={styles.sectionTitle}>{t('playerInspector.telemetryTitle')}</h3>
              </div>
              <div className={styles.telemetryGrid}>
                <div className={styles.statCard}>
                  <span className={styles.statLabel}>{t('playerInspector.duration')}</span>
                  <span className={styles.statValue}>{formatTime(session.durationSec)}</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statLabel}>{t('playerInspector.distance')}</span>
                  <span className={styles.statValue}>
                    {formatArchiveDistance(session.trackDistanceM, t)}
                  </span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statLabel}>{t('playerInspector.maxAltitude')}</span>
                  <span className={styles.statValue}>
                    {formatArchiveAltitude(session.maxAltitudeM, t)}
                  </span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statLabel}>{t('playerInspector.videoFormat')}</span>
                  <span className={styles.statValue}>
                    {`${session.video.width}×${session.video.height} · ${fpsDisplay}`}
                  </span>
                </div>
              </div>
              {onExportTelemetry ? (
                <button
                  type="button"
                  className={styles.exportCard}
                  disabled={!hasTelemetry}
                  onClick={onExportTelemetry}
                >
                  <span className={styles.exportCardText}>
                    <span className={styles.exportCardTitle}>{t('playerInspector.exportTelemetryJson')}</span>
                    <span className={styles.exportCardSub}>{t('playerInspector.exportTelemetryJsonSub')}</span>
                  </span>
                  <FileJson size={15} aria-hidden="true" />
                </button>
              ) : null}
            </section>
          </>
        ) : (
          <MapStudioPanel
            session={session}
            flight={flight}
            settings={settings}
            onSettingsChange={onSettingsChange}
          />
        )}
      </div>
    </aside>
  );
}
