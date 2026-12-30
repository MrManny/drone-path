'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import 'leaflet/dist/leaflet.css';
import { ChevronDown, ChevronUp, Image as ImageIcon, Minus, Plus } from 'lucide-react';

import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { MapStyle } from 'drone-path-engine/config';
import { leafName } from '../../shared/errors.js';
import type {
  ArchiveFlightClipDto,
  ArchiveFlightDto,
} from '../../shared/ipc.js';
import {
  ARCHIVE_CLUSTER_MAX_ZOOM,
  clusterArchiveClips,
  computeItemsBounds,
  extractClipSpatialItems,
} from '../lib/archivecluster.js';
import type { ArchiveMapClipItem, ArchiveMapCluster } from '../lib/archivecluster.js';
import { latLonOf, startClusterCanExpand } from '../lib/archivemapgeometry.js';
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
import { formatLandmarkCoords, LANDMARK_PROXIMITY_RADIUS_M } from '../lib/pointshots.js';
import type { LandmarkGazeCone, PreviewTrackSection } from '../lib/pointshots.js';
import { ArchiveExportMenu } from './ArchiveExportMenu.js';
import { ArchiveMapPreview } from './ArchiveMapPreview.js';
import { ArchiveMapStyleMenu } from './ArchiveMapStyleMenu.js';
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
  pointQueryCoord?: LatLon | null;
  gazeCones?: readonly LandmarkGazeCone[];
  showCameraCones?: boolean;
  onToggleCameraCones?: () => void;
  hoveredShotKey?: string | null;
  previewTrackSection?: PreviewTrackSection | null;
  onPointQuery?: (point: LatLon, radiusM: number) => void;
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
  pointQueryCoord = null,
  gazeCones = [],
  showCameraCones = true,
  onToggleCameraCones,
  hoveredShotKey = null,
  previewTrackSection = null,
  onPointQuery,
}: ArchiveMapProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const [hoveredClipPath, setHoveredClipPath] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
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
  const { zoom } = useViewportSync(leaflet, {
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
    t,
  });
  useClipLayers(leaflet, {
    clusterResult,
    selectedClipPath,
    hoveredClipPath,
    setHoveredClipPath,
    setHoveredCluster,
    onSelectClip,
  });
  useFlightHoverOverlay(leaflet, spatialItems, hoveredFlightId);

  const sharedStart = startResult.clusters.find((cluster) => cluster.id === sharedStartId);
  const hoveredStart = startResult.clusters.find((cluster) => cluster.id === hoveredCluster?.id);

  const formattedPinCoord = useMemo(
    () => (pointQueryCoord ? formatLandmarkCoords(pointQueryCoord, t) : null),
    [pointQueryCoord, t],
  );

  usePointQueryOverlays(leaflet, {
    pointQueryCoord,
    pointCoordLabel: formattedPinCoord,
    gazeCones,
    showCameraCones,
    hoveredShotKey,
    previewTrackSection,
    sharedStartId: sharedStart?.id ?? null,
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

  // Keyboard users aim with the map center and press Enter/Space to drop a landmark pin.
  const handleCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!onPointQuery || event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const map = mapRef.current;
    if (!map) return;
    event.preventDefault();
    onPointQuery(latLonOf(map.getCenter()), LANDMARK_PROXIMITY_RADIUS_M);
  };

  return (
    <div
      className="archive-map-container"
      role="region"
      aria-label={t('archiveMap.regionLabel')}
    >
      <div className="archive-map-stage">
        <div
          ref={hostRef}
          className="archive-map-canvas"
          data-testid="archive-map-canvas"
          tabIndex={0}
          onKeyDown={handleCanvasKeyDown}
        />

        {sharedStart ? (
          <section
            className="archive-point-popover archive-start-chooser"
            aria-label={t('archiveMap.sharedStart')}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setSharedStartId(null);
            }}
          >
            <header>
              <strong>{t('archiveMap.sharedStart')}</strong>
              <button type="button" onClick={() => setSharedStartId(null)}>
                {t('archivePointPopover.close')}
              </button>
            </header>
            {sharedStart.clipPaths.map((path) => {
              const item = itemByPath.get(path);
              return item ? (
                <button
                  key={path}
                  type="button"
                  aria-pressed={selectedClipPath === path}
                  onClick={() => selectStart(item)}
                >
                  {leafName(path)}
                </button>
              ) : null;
            })}
          </section>
        ) : null}

        <div className="archive-map-toolbar">
          {pointQueryCoord && onToggleCameraCones ? (
            <button
              type="button"
              className={`archive-map-btn atlas-cones-toggle${showCameraCones ? ' is-active' : ''}`}
              aria-pressed={showCameraCones}
              onClick={onToggleCameraCones}
            >
              {t('atlasLandmark.cameraViewCones')}
            </button>
          ) : null}
          {onStyleChange ? (
            <ArchiveMapStyleMenu style={style} onStyleChange={onStyleChange} />
          ) : null}
        </div>
        <div className="archive-map-bottom">
          {formattedPinCoord ? (
            <div className="atlas-map-coord-pill readout" role="status">
              {formattedPinCoord}
            </div>
          ) : null}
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
          </div>
          {!pointQueryCoord && hoveredCluster ? (
            <div className="archive-map-readout" role="status" aria-live="polite">
              <span className="archive-map-readout-title">
                {t('archiveWorkspace.recordingCount', { count: hoveredCluster.count })}
              </span>
              <span className="hint">
                {hoveredStart && !startClusterCanExpand(hoveredStart, zoom)
                  ? t('archiveMap.chooseRecordingHint')
                  : t('archiveMap.clusterZoomHint')}
              </span>
            </div>
          ) : !pointQueryCoord && activeClipItem ? (
            <div className="archive-map-dock">
              {previewOpen ? (
                <ArchiveMapPreview
                  key={activeClipItem.clip.path}
                  clip={activeClipItem.clip}
                  onOpenClip={onOpenClip}
                  onHide={() => setPreviewOpen(false)}
                />
              ) : null}
              <div className="archive-map-readout" role="status" aria-live="polite">
                <button
                  type="button"
                  className={`archive-map-preview-toggle${previewOpen ? ' is-active' : ''}`}
                  aria-pressed={previewOpen}
                  aria-label={previewOpen ? t('archiveMap.hidePreview') : t('archiveMap.showPreview')}
                  title={previewOpen ? t('archiveMap.hidePreview') : t('archiveMap.showPreview')}
                  onClick={() => setPreviewOpen((open) => !open)}
                >
                  <ImageIcon size={14} aria-hidden="true" />
                  {previewOpen ? (
                    <ChevronDown size={12} aria-hidden="true" />
                  ) : (
                    <ChevronUp size={12} aria-hidden="true" />
                  )}
                </button>
                <div className="archive-map-readout-info">
                  <span className="archive-map-readout-title">
                    {leafName(activeClipItem.clip.path)}
                  </span>
                  <span className="archive-map-readout-meta readout">
                    {activeFlight?.name ?? t('archiveWorkspace.flightHeading', { index: activeClipItem.flightIndex + 1 })}
                    {' · '}
                    {activeClipItem.clip.mediaType === 'photo' ? (
                      t('archiveWorkspace.photoLabel')
                    ) : (
                      <>
                        {formatArchiveDistance(activeClipItem.clip.telemetry?.trackDistanceM, t)}
                        {' · '}
                        {activeClipItem.clip.video?.durationSec !== null &&
                        activeClipItem.clip.video?.durationSec !== undefined
                          ? formatTime(activeClipItem.clip.video.durationSec)
                          : '--'}
                      </>
                    )}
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
                    {(() => {
                      const canOpenSelected = Boolean(
                        onOpenClip && activeClipItem.clip.availability !== 'offline',
                      );
                      if (activeFlight) {
                        return (
                          <ArchiveExportMenu
                            key={activeClipItem.clip.path}
                            flight={activeFlight}
                            onExportFlightTrack={onExportFlightTrack}
                            onExportMapVideo={onExportMapVideo}
                            primaryAction={
                              canOpenSelected && onOpenClip
                                ? {
                                    label: t('archiveMap.openSelected'),
                                    onClick: () => onOpenClip(activeClipItem.clip.path),
                                  }
                                : undefined
                            }
                          />
                        );
                      }
                      if (canOpenSelected && onOpenClip) {
                        return (
                          <button
                            type="button"
                            className="archive-map-open-btn"
                            onClick={() => onOpenClip(activeClipItem.clip.path)}
                          >
                            {t('archiveMap.openSelected')}
                          </button>
                        );
                      }
                      return null;
                    })()}
                  </div>
                ) : null}
              </div>
            </div>
          ) : !pointQueryCoord && flights.length > 0 && spatialItems.length === 0 ? (
            <div className="archive-map-readout" role="status">
              <span className="hint">{t('archiveMap.noGpsInView')}</span>
            </div>
          ) : null}
        </div>

        {!mapReady || tilesLoading ? <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus> : null}
      </div>
    </div>
  );
}
