'use client';

import { useEffect, useMemo, useRef } from 'react';
import { FolderPlus, RotateCcw } from 'lucide-react';

import type { MapStyle } from 'drone-path-engine/config';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { useLeafletMap } from '../hooks/useLeafletMap.js';
import { toLeafletBounds } from '../lib/archivemapgeometry.js';
import { useTranslation } from '../lib/i18n.js';
import { buildPrivacyPreview, endpointsAreCoincident } from '../lib/sharetracks.js';
import type { PrivacyPreviewData, ShareScopeKind } from '../lib/sharetracks.js';

export interface SharePrivacyMapProps {
  flights: readonly ArchiveFlightDto[];
  allFlights?: readonly ArchiveFlightDto[];
  preview?: PrivacyPreviewData;
  scope: ShareScopeKind;
  scopeSummary: string;
  redactRadiusM: number;
  style: MapStyle;
  hasFolders: boolean;
  onAddFolder: () => void;
  onResetScope: () => void;
}

const PERMANENT_LABEL_FLIGHT_LIMIT = 3;

export function SharePrivacyMap({
  flights,
  allFlights,
  preview: providedPreview,
  scope,
  scopeSummary,
  redactRadiusM,
  style,
  hasFolders,
  onAddFolder,
  onResetScope,
}: SharePrivacyMapProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const { leafletRef, mapRef, colorsRef, rendererRef, vectorGroupRef, mapReady } =
    useLeafletMap(hostRef, style);

  const endpointFlights = useMemo(() => {
    if (providedPreview || !allFlights) return flights;
    const byId = new Map(allFlights.map((flight) => [flight.flightId, flight]));
    return flights.map((flight) => byId.get(flight.flightId) ?? flight);
  }, [allFlights, flights, providedPreview]);

  const preview = useMemo(
    () => providedPreview ?? buildPrivacyPreview(flights, redactRadiusM, endpointFlights),
    [endpointFlights, flights, providedPreview, redactRadiusM],
  );

  const scopeFitKey = useMemo(
    () => `${scope}:${flights.map(({ flightId }) => flightId).join(',')}`,
    [flights, scope],
  );
  const lastFitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const group = vectorGroupRef.current;
    const colors = colorsRef.current;
    const renderer = rendererRef.current;
    if (!mapReady || !L || !map || !group || !colors || !renderer) return;

    group.clearLayers();

    for (const segment of preview.omittedSegments) {
      L.polyline(
        segment.map(({ lat, lon }) => [lat, lon] as [number, number]),
        {
          color: colors.danger,
          weight: 2.5,
          opacity: 0.7,
          dashArray: '5 6',
          interactive: false,
          renderer,
        },
      ).addTo(group);
    }

    for (const segment of preview.keptSegments) {
      L.polyline(
        segment.map(({ lat, lon }) => [lat, lon] as [number, number]),
        {
          color: colors.selected,
          weight: 3.5,
          opacity: 0.96,
          interactive: false,
          renderer,
        },
      ).addTo(group);
    }

    for (const point of preview.keptPoints) {
      L.circleMarker([point.lat, point.lon], {
        radius: 4,
        color: colors.selected,
        fillColor: colors.selected,
        fillOpacity: 0.96,
        weight: 1.5,
        interactive: false,
        renderer,
      }).addTo(group);
    }

    if (redactRadiusM > 0 && preview.endpoints.length > 0) {
      const permanentLabels = flights.length <= PERMANENT_LABEL_FLIGHT_LIMIT;
      // Only merge takeoff & landing halos when their circles substantially overlap at the active radius.
      const coincidentThresholdM = Math.min(25, redactRadiusM * 0.5);
      const takeoffByFlight = new Map<string, { lat: number; lon: number }>();
      for (const endpoint of preview.endpoints) {
        if (endpoint.kind === 'takeoff') {
          takeoffByFlight.set(endpoint.flightId, endpoint.point);
        }
      }

      const drawnCoincident = new Set<string>();
      for (const endpoint of preview.endpoints) {
        const takeoff = takeoffByFlight.get(endpoint.flightId);
        const coincident =
          endpoint.kind === 'landing' &&
          takeoff !== undefined &&
          endpointsAreCoincident(takeoff, endpoint.point, coincidentThresholdM);

        if (coincident) {
          // Avoid stacking a second identical circle and colliding tooltip at the same spot.
          continue;
        }

        const landingMatchesTakeoff =
          endpoint.kind === 'takeoff' &&
          preview.endpoints.some(
            (other) =>
              other.flightId === endpoint.flightId &&
              other.kind === 'landing' &&
              endpointsAreCoincident(endpoint.point, other.point, coincidentThresholdM),
          );
        if (landingMatchesTakeoff) {
          drawnCoincident.add(endpoint.flightId);
        }

        const label =
          landingMatchesTakeoff || drawnCoincident.has(endpoint.flightId)
            ? t('shareConnect.takeoffAndLandingHidden')
            : endpoint.kind === 'takeoff'
              ? t('shareConnect.takeoffHidden')
              : t('shareConnect.landingHidden');

        const circle = L.circle([endpoint.point.lat, endpoint.point.lon], {
          radius: redactRadiusM,
          color: colors.danger,
          fillColor: colors.danger,
          fillOpacity: 0.16,
          weight: 1.5,
          dashArray: '5 5',
          interactive: !permanentLabels,
          renderer,
        }).addTo(group);

        if (typeof circle.bindTooltip === 'function') {
          circle.bindTooltip(label, {
            permanent: permanentLabels,
            direction: 'center',
            className: 'share-privacy-halo-label',
          });
        }
      }
    }

    if (preview.bounds && lastFitKeyRef.current !== scopeFitKey) {
      lastFitKeyRef.current = scopeFitKey;
      map.fitBounds(toLeafletBounds(L, preview.bounds), {
        padding: [40, 40],
        maxZoom: 16,
        animate: false,
      });
    } else if (!preview.bounds && lastFitKeyRef.current !== scopeFitKey) {
      lastFitKeyRef.current = scopeFitKey;
      map.setView([20, 0], 2, { animate: false });
    }
  }, [
    colorsRef,
    flights.length,
    leafletRef,
    mapReady,
    mapRef,
    preview,
    redactRadiusM,
    rendererRef,
    scopeFitKey,
    t,
    vectorGroupRef,
  ]);

  const hasPreviewGeometry =
    preview.keptSegments.length > 0 ||
    preview.keptPoints.length > 0 ||
    preview.omittedSegments.length > 0 ||
    preview.endpoints.length > 0;

  return (
    <div className="share-preview-map-shell">
      <div
        ref={hostRef}
        className="share-preview-map-canvas"
        aria-label={t('shareConnect.previewMapLabel')}
      />

      <div className="share-preview-badges" aria-live="polite">
        <span className="share-preview-badge share-preview-badge-scope">
          {t('shareConnect.previewBadge', { scope: scopeSummary })}
        </span>
        <span
          className={`share-preview-badge ${
            redactRadiusM > 0 ? 'share-preview-badge-redacted' : 'share-preview-badge-unredacted'
          }`}
        >
          {redactRadiusM > 0
            ? t('shareConnect.hidingZonesBadge', { radius: redactRadiusM })
            : t('shareConnect.redactionOffBadge')}
        </span>
      </div>

      <p className="share-preview-reassurance">{t('shareConnect.localLibraryUntouched')}</p>

      {!hasPreviewGeometry ? (
        <div className="share-preview-empty" role="status">
          <p className="share-preview-empty-text">
            {!hasFolders
              ? t('shareConnect.emptyNoFolders')
              : flights.length === 0
                ? t('shareConnect.emptyScopeNoFlights')
                : t('shareConnect.emptyScopeNoGps')}
          </p>
          {!hasFolders ? (
            <button type="button" className="primary" onClick={onAddFolder}>
              <FolderPlus size={14} aria-hidden="true" />
              <span>{t('archiveWorkspace.addFolder')}</span>
            </button>
          ) : scope !== 'all' ? (
            <button type="button" onClick={onResetScope}>
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t('shareConnect.showAllFlights')}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
