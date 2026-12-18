'use client';

import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import 'leaflet/dist/leaflet.css';
import { Crosshair, LocateFixed, Minus, Plus } from 'lucide-react';

import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { MapStyle } from 'drone-path-engine/config';
import { leafName } from '../../shared/errors.js';
import type {
  ArchiveFlightClipDto,
  ArchiveFlightDto,
  ArchiveNearHit,
  ArchivePointShotMatch,
} from '../../shared/ipc.js';
import {
  ARCHIVE_CLUSTER_MAX_ZOOM,
  clusterArchiveClips,
  computeItemsBounds,
  extractClipSpatialItems,
} from '../lib/archivecluster.js';
import type { ArchiveMapClipItem, ArchiveMapCluster } from '../lib/archivecluster.js';
import { latLonOf, queryRadiusForZoom, startClusterCanExpand } from '../lib/archivemapgeometry.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';
import type { ArchiveMapView } from '../hooks/useArchiveWorkspace.js';
import { useClipLayers } from '../hooks/useClipLayers.js';
import { useFlightHoverOverlay } from '../hooks/useFlightHoverOverlay.js';
import { useLeafletMap } from '../hooks/useLeafletMap.js';
import { usePointQueryOverlays } from '../hooks/usePointQueryOverlays.js';
import { useStartMarkers } from '../hooks/useStartMarkers.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { useViewportSync } from '../hooks/useViewportSync.js';
import type { PointShotFilterState, PointTrayTab } from '../lib/pointshots.js';
import { ArchiveExportMenu } from './ArchiveExportMenu.js';
import { ArchiveMapStyleMenu } from './ArchiveMapStyleMenu.js';
import { ArchivePointPopover } from './ArchivePointPopover.js';
import { BusyStatus } from './BusyStatus.js';

export interface ArchiveMapProps {
  flights: readonly ArchiveFlightDto[];
  /** Unsearched flights, so a filename search does not hide recordings from the Export menu. */
  exportFlights?: readonly ArchiveFlightDto[];
  libraryBounds?: Bbox | null;
  hoveredFlightId?: string | null;
  style: MapStyle;
  selectedClipPath: string | null;
  onSelectClip: (clipPath: string) => void;
  onOpenClip?: (
    clipPath: string,
    seekSec?: number,
    referencePoint?: LatLon,
    highlightRange?: TimelineInitialRange,
  ) => void;
  onExportMapVideo?: (clip: ArchiveFlightClipDto) => void;
  onExportFlightTrack?: (flightId: string) => void;
  onBoundsChange?: (bbox: Bbox | null) => void;
  onDetailViewportChange?: (bbox: Bbox | null) => void;
  initialMapView?: ArchiveMapView | null;
  onMapViewChange?: (view: ArchiveMapView) => void;
  onStyleChange?: (style: MapStyle) => void;
  pointQueryActive?: boolean;
  onTogglePointQuery?: () => void;
  pointQueryCoord?: LatLon | null;
  pointHits?: readonly ArchiveNearHit[] | null;
  pointShots?: readonly ArchivePointShotMatch[] | null;
  pointQueryLoading?: boolean;
  pointShotsLoading?: boolean;
  pointTrayTab?: PointTrayTab;
  onPointTrayTabChange?: (tab: PointTrayTab) => void;
  pointShotFilters?: PointShotFilterState;
  onPointShotFiltersChange?: (next: PointShotFilterState) => void;
  onClearPointShotFilters?: () => void;
  onPointQuery?: (point: LatLon, radiusM: number) => void;
  onClearPointQuery?: () => void;
}

export function ArchiveMap({
  flights,
  exportFlights,
  libraryBounds,
  hoveredFlightId = null,
  style,
  selectedClipPath,
  onSelectClip,
  onOpenClip,
  onExportMapVideo,
  onExportFlightTrack,
  onBoundsChange,
  onDetailViewportChange,
  initialMapView = null,
  onMapViewChange,
  onStyleChange,
  pointQueryActive = false,
  onTogglePointQuery,
  pointQueryCoord = null,
  pointHits = null,
  pointShots,
  pointQueryLoading = false,
  pointShotsLoading = false,
  pointTrayTab,
  onPointTrayTabChange,
  pointShotFilters,
  onPointShotFiltersChange,
  onClearPointShotFilters,
  onPointQuery,
  onClearPointQuery,
}: ArchiveMapProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const pointToggleRef = useRef<HTMLButtonElement>(null);
  const pointPromptId = useId();
  const [changingFrom, setChangingFrom] = useState<LatLon | null>(null);
  const changingPoint = changingFrom !== null && changingFrom === pointQueryCoord;
  const choosingPoint = changingPoint || (pointQueryActive && !pointQueryCoord);
  const [keyboardPointing, setKeyboardPointing] = useState(false);
  const [hoveredClipPath, setHoveredClipPath] = useState<string | null>(null);
  const [hoveredCluster, setHoveredCluster] = useState<ArchiveMapCluster | null>(null);

  const spatialItems = useMemo(() => extractClipSpatialItems(flights), [flights]);
  const spatialBounds = useMemo(() => computeItemsBounds(spatialItems), [spatialItems]);
  const itemByPath = useMemo(() => {
    const byPath = new Map<string, ArchiveMapClipItem>();
    for (const item of spatialItems) byPath.set(item.clip.path, item);
    return byPath;
  }, [spatialItems]);

  const leaflet = useLeafletMap(hostRef, style);
  const { mapRef, mapReady, tilesLoading } = leaflet;
  const { zoom, canFitAll, handleFitAll } = useViewportSync(leaflet, {
    spatialItems,
    spatialBounds,
    libraryBounds,
    initialMapView,
    onBoundsChange,
    onDetailViewportChange,
    onMapViewChange,
  });

  // Above the cluster threshold every zoom level yields the same flat item list.
  const clusterZoom = zoom > ARCHIVE_CLUSTER_MAX_ZOOM ? 'flat' : zoom;
  const clusterResult = useMemo(
    () =>
      clusterArchiveClips(
        spatialItems,
        clusterZoom === 'flat' ? ARCHIVE_CLUSTER_MAX_ZOOM + 1 : clusterZoom,
      ),
    [clusterZoom, spatialItems],
  );

  const { startResult, sharedStartId, setSharedStartId, selectStart } = useStartMarkers(leaflet, {
    clusterResult,
    zoom,
    itemByPath,
    selectedClipPath,
    hoveredClipPath,
    setHoveredClipPath,
    setHoveredCluster,
    onSelectClip,
    onPointQuery,
    t,
  });
  useClipLayers(leaflet, {
    clusterResult,
    selectedClipPath,
    hoveredClipPath,
    setHoveredClipPath,
    setHoveredCluster,
    onSelectClip,
    onPointQuery,
  });
  useFlightHoverOverlay(leaflet, spatialItems, hoveredFlightId);
  const { setPreviewFootprint, setPreviewTrackSection } = usePointQueryOverlays(leaflet, {
    pointQueryActive: pointQueryActive || changingPoint,
    pointQueryCoord,
    sharedStartId,
    onPointQuery,
  });

  const handleZoomIn = useCallback(() => {
    mapRef.current?.zoomIn();
  }, [mapRef]);

  const handleZoomOut = useCallback(() => {
    mapRef.current?.zoomOut();
  }, [mapRef]);

  const activeClipItem =
    (hoveredClipPath ? itemByPath.get(hoveredClipPath) : undefined) ??
    (selectedClipPath ? itemByPath.get(selectedClipPath) : undefined) ??
    null;
  const activeFlight =
    activeClipItem && (onExportFlightTrack || onExportMapVideo)
      ? (exportFlights ?? flights).find(({ flightId }) => flightId === activeClipItem.flightId)
      : undefined;

  const sharedStart = startResult.clusters.find((cluster) => cluster.id === sharedStartId);
  const hoveredStart = startResult.clusters.find((cluster) => cluster.id === hoveredCluster?.id);

  const togglePointQuery = () => {
    if (!onTogglePointQuery) return;
    const starting = !pointQueryActive;
    onTogglePointQuery();
    if (!starting) return;
    // Close existing map results so the reticle stays visible and Escape cancels the new search.
    setSharedStartId(null);
    if (pointQueryCoord) onClearPointQuery?.();
    hostRef.current?.focus({ preventScroll: true });
  };

  // Returning from Review can leave restored results with focus on the page body.
  // Move focus from the body or closing results to the map so Escape can still end the search.
  const closePointResults = () => {
    const active = document.activeElement;
    const focusInResults = !active || active === document.body || Boolean(active.closest('.archive-point-popover'));
    onClearPointQuery?.();
    if (pointQueryActive && focusInResults) hostRef.current?.focus({ preventScroll: true });
  };

  const cancelPointQuery = () => {
    if (changingPoint) {
      setChangingFrom(null);
      return;
    }
    onTogglePointQuery?.();
    pointToggleRef.current?.focus();
  };

  // Keyboard users aim with the map center: arrow keys pan under a fixed reticle.
  const queryMapCenter = () => {
    const map = mapRef.current;
    if (!map || !onPointQuery) return;
    onPointQuery(latLonOf(map.getCenter()), queryRadiusForZoom(map.getZoom()));
  };

  const handleCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!choosingPoint || event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    queryMapCenter();
  };

  const handleContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!choosingPoint || sharedStart) return;
    event.stopPropagation();
    event.preventDefault();
    cancelPointQuery();
  };

  return (
    <div className={`archive-map-container${choosingPoint ? ' is-searching' : ''}`} role="region"
      aria-label={t('archiveMap.regionLabel')} onKeyDown={handleContainerKeyDown}>
      <div className="archive-map-stage">
        <div
          ref={hostRef}
          className={`archive-map-canvas${choosingPoint ? ' is-point-query' : ''}`}
          data-testid="archive-map-canvas"
          tabIndex={0}
          aria-describedby={choosingPoint ? pointPromptId : undefined}
          onKeyDown={handleCanvasKeyDown}
          onFocus={(event) => {
            if (event.target === event.currentTarget) setKeyboardPointing(event.currentTarget.matches(':focus-visible'));
          }}
          onBlur={(event) => {
            if (event.target === event.currentTarget) setKeyboardPointing(false);
          }}
        />
        {choosingPoint && keyboardPointing ? (
          <span className="archive-map-reticle" aria-hidden="true" />
        ) : null}

        {sharedStart ? (
          <section className="archive-point-popover archive-start-chooser" aria-label={t('archiveMap.sharedStart')}
            onKeyDown={(event) => { if (event.key === 'Escape') setSharedStartId(null); }}>
            <header>
              <strong>{t('archiveMap.sharedStart')}</strong>
              <button type="button" onClick={() => setSharedStartId(null)}>{t('archivePointPopover.close')}</button>
            </header>
            {sharedStart.clipPaths.map((path) => {
              const item = itemByPath.get(path);
              return item ? <button key={path} type="button" aria-pressed={selectedClipPath === path}
                onClick={() => selectStart(item)}>{leafName(path)}</button> : null;
            })}
          </section>
        ) : null}

        <div className="archive-map-toolbar">
          {onStyleChange ? (
            <ArchiveMapStyleMenu style={style} onStyleChange={onStyleChange} />
          ) : null}

            {onTogglePointQuery ? (
              <button
                type="button"
                ref={pointToggleRef}
                className="archive-map-btn archive-map-point-toggle"
                aria-pressed={Boolean(pointQueryActive)}
                title={t('archiveMap.whatFilmedHereHint')}
                onClick={togglePointQuery}
              >
                <Crosshair aria-hidden="true" />
                <span>{t('archiveMap.whatFilmedHere')}</span>
              </button>
            ) : null}
          {choosingPoint && onTogglePointQuery ? (
            <div className="archive-map-point-prompt">
              <span role="status" id={pointPromptId}>
                {keyboardPointing ? t('archiveMap.selectPointKeyboard') : t('archiveMap.selectPoint')}
              </span>
              <button type="button" className="archive-map-btn" onClick={cancelPointQuery}>{t('native.cancel')}</button>
            </div>
          ) : null}
        </div>
        <div className="archive-map-bottom">
          <div className="archive-map-nav" role="group" aria-label={t('archiveMap.controls')}>
            <button
              type="button"
              className="archive-map-icon-btn"
              aria-label={t('zoomStepper.zoomIn')}
              title={t('zoomStepper.zoomIn')}
              onClick={handleZoomIn}
            >
              <Plus aria-hidden="true" />
            </button>
            <button
              type="button"
              className="archive-map-icon-btn"
              aria-label={t('zoomStepper.zoomOut')}
              title={t('zoomStepper.zoomOut')}
              onClick={handleZoomOut}
            >
              <Minus aria-hidden="true" />
            </button>
            <button
              type="button"
              className="archive-map-icon-btn"
              aria-label={t('archiveMap.fitAll')}
              title={t('archiveMap.fitAll')}
              disabled={!canFitAll}
              onClick={handleFitAll}
            >
              <LocateFixed aria-hidden="true" />
            </button>
          </div>
          {!pointQueryCoord && hoveredCluster ? (
            <div className="archive-map-readout" role="status" aria-live="polite">
              <span className="archive-map-readout-title">
                {t('archiveWorkspace.recordingCount', { count: hoveredCluster.count })}
              </span>
              <span className="hint">{hoveredStart && !startClusterCanExpand(hoveredStart, zoom)
                ? t('archiveMap.chooseRecordingHint') : t('archiveMap.clusterZoomHint')}</span>
            </div>
          ) : !pointQueryCoord && activeClipItem ? (
            <div className="archive-map-readout" role="status" aria-live="polite">
              <div className="archive-map-readout-info">
                <span className="archive-map-readout-title">
                  {leafName(activeClipItem.clip.path)}
                </span>
                <span className="archive-map-readout-meta readout">
                  {t('archiveWorkspace.flightHeading', { index: activeClipItem.flightIndex + 1 })}
                  {' · '}
                  {formatArchiveDistance(activeClipItem.clip.telemetry?.trackDistanceM, t)}
                  {' · '}
                  {activeClipItem.clip.video?.durationSec !== null &&
                  activeClipItem.clip.video?.durationSec !== undefined
                    ? formatTime(activeClipItem.clip.video.durationSec)
                    : '--'}
                </span>
                {activeClipItem.clip.availability === 'offline' ? (
                  <span className="archive-badge archive-badge-offline">
                    {t('archiveWorkspace.offlineBadge')}
                  </span>
                ) : null}
              </div>
              {selectedClipPath === activeClipItem.clip.path &&
              (activeFlight ||
                (onOpenClip && activeClipItem.clip.availability !== 'offline')) ? (
                <div className="archive-map-readout-actions">
                  {activeFlight ? (
                    <ArchiveExportMenu
                      flight={activeFlight}
                      onExportFlightTrack={onExportFlightTrack}
                      onExportMapVideo={onExportMapVideo}
                    />
                  ) : null}
                  {onOpenClip && activeClipItem.clip.availability !== 'offline' ? (
                    <button
                      type="button"
                      className="archive-map-open-btn"
                      onClick={() => onOpenClip(activeClipItem.clip.path)}
                    >
                      {t('archiveMap.openSelected')}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : !pointQueryCoord && flights.length > 0 && spatialItems.length === 0 ? (
            <div className="archive-map-readout" role="status">
              <span className="hint">{t('archiveMap.noGpsInView')}</span>
            </div>
          ) : null}
        </div>

        {!mapReady || tilesLoading ? <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus> : null}
      </div>

      {pointQueryCoord && !sharedStart ? (
        <ArchivePointPopover
          changingPoint={changingPoint}
          coord={pointQueryCoord}
          hits={pointHits}
          loading={pointQueryLoading}
          shots={pointShots}
          shotsLoading={pointShotsLoading}
          activeTab={pointTrayTab}
          onTabChange={onPointTrayTabChange}
          shotFilters={pointShotFilters}
          onShotFiltersChange={onPointShotFiltersChange}
          onClearShotFilters={onClearPointShotFilters}
          onOpenClip={onOpenClip}
          onPreviewFootprint={setPreviewFootprint}
          onPreviewTrackSection={setPreviewTrackSection}
          onChangePoint={onPointQuery && onTogglePointQuery ? () => {
            setChangingFrom(pointQueryCoord);
            hostRef.current?.focus({ preventScroll: true });
          } : undefined}
          onClose={closePointResults}
        />
      ) : null}
    </div>
  );
}
