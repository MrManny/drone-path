'use client';

import { useEffect, useMemo, useRef } from 'react';
import { FolderPlus, RotateCcw } from 'lucide-react';
import type * as Leaflet from 'leaflet';

import type { LatLon } from 'drone-path-core/geo';
import type { MapStyle } from 'drone-path-engine/config';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { readyLeaflet, useLeafletMap } from '../hooks/useLeafletMap.js';
import { toLeafletBounds } from '../lib/archivemapgeometry.js';
import { useTranslation } from '../lib/i18n.js';
import { endpointsAreCoincident } from '../lib/sharetracks.js';
import type { FlightPrivacyEndpoint, PrivacyPreviewData, ShareScopeKind } from '../lib/sharetracks.js';

export interface SharePrivacyMapProps {
  flights: readonly ArchiveFlightDto[];
  preview: PrivacyPreviewData;
  scope: ShareScopeKind;
  scopeSummary: string;
  redactRadiusM: number;
  style: MapStyle;
  hasFolders: boolean;
  onAddFolder: () => void;
  onResetScope: () => void;
}

const PERMANENT_LABEL_FLIGHT_LIMIT = 3;

interface DrawnHalo {
  circle: Leaflet.Circle;
  label: string;
  permanent: boolean;
}

interface DrawnPreview {
  group: Leaflet.LayerGroup;
  omitted: Map<LatLon[], Leaflet.Polyline>;
  kept: Map<LatLon[], Leaflet.Polyline>;
  points: Map<LatLon, Leaflet.CircleMarker>;
  halos: Map<FlightPrivacyEndpoint, DrawnHalo>;
}

function toLeafletPath(segment: readonly LatLon[]): [number, number][] {
  return segment.map(({ lat, lon }) => [lat, lon]);
}

/**
 * Keeps the layer drawn for each geometry the preview still returns by reference, adds the new ones,
 * and removes the rest, so a radius change only redraws clips the redaction actually touches.
 */
function reconcileLayers<K, V extends Leaflet.Path>(
  group: Leaflet.LayerGroup,
  previous: Map<K, V> | undefined,
  keys: readonly K[],
  create: (key: K) => V,
  sendNewToBack = false,
): { layers: Map<K, V>; added: boolean } {
  const stale = new Map(previous);
  const layers = new Map<K, V>();
  let added = false;
  for (const key of keys) {
    if (layers.has(key)) continue;
    const existing = stale.get(key);
    if (existing) {
      stale.delete(key);
      layers.set(key, existing);
      continue;
    }
    const layer = create(key).addTo(group);
    if (sendNewToBack) layer.bringToBack();
    layers.set(key, layer);
    added = true;
  }
  for (const layer of stale.values()) group.removeLayer(layer);
  return { layers, added };
}

export function SharePrivacyMap({
  flights,
  preview,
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

  const scopeFitKey = useMemo(
    () => `${scope}:${flights.map(({ flightId }) => flightId).join(',')}`,
    [flights, scope],
  );
  const lastFitKeyRef = useRef<string | null>(null);
  const drawnRef = useRef<DrawnPreview | null>(null);

  useEffect(() => {
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    const group = vectorGroupRef.current;
    const colors = colorsRef.current;
    const renderer = rendererRef.current;
    if (!ready || !group || !colors || !renderer) return;
    const { L, map } = ready;

    const previous = drawnRef.current?.group === group ? drawnRef.current : null;
    // New dashed omitted edges go beneath everything already drawn, as when they were drawn first.
    const omitted = reconcileLayers(group, previous?.omitted, preview.omittedSegments, (segment) =>
      L.polyline(toLeafletPath(segment), {
        color: colors.danger,
        weight: 2.5,
        opacity: 0.7,
        dashArray: '5 6',
        interactive: false,
        renderer,
      }),
      true,
    );
    const kept = reconcileLayers(group, previous?.kept, preview.keptSegments, (segment) =>
      L.polyline(toLeafletPath(segment), {
        color: colors.selected,
        weight: 3.5,
        opacity: 0.96,
        interactive: false,
        renderer,
      }),
    );
    const points = reconcileLayers(group, previous?.points, preview.keptPoints, (point) =>
      L.circleMarker([point.lat, point.lon], {
        radius: 4,
        color: colors.selected,
        fillColor: colors.selected,
        fillOpacity: 0.96,
        weight: 1.5,
        interactive: false,
        renderer,
      }),
    );

    const halos = new Map<FlightPrivacyEndpoint, DrawnHalo>();
    const previousHalos = previous?.halos ?? new Map<FlightPrivacyEndpoint, DrawnHalo>();
    if (redactRadiusM > 0 && preview.endpoints.length > 0) {
      const permanent = flights.length <= PERMANENT_LABEL_FLIGHT_LIMIT;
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

        const existing = previousHalos.get(endpoint);
        if (existing && existing.label === label && existing.permanent === permanent) {
          // Slider steps only resize halos instead of rebuilding them and their tooltips.
          existing.circle.setRadius(redactRadiusM);
          if (kept.added || points.added) existing.circle.bringToFront();
          previousHalos.delete(endpoint);
          halos.set(endpoint, existing);
          continue;
        }

        const circle = L.circle([endpoint.point.lat, endpoint.point.lon], {
          radius: redactRadiusM,
          color: colors.danger,
          fillColor: colors.danger,
          fillOpacity: 0.16,
          weight: 1.5,
          dashArray: '5 5',
          interactive: !permanent,
          renderer,
        }).addTo(group);

        if (typeof circle.bindTooltip === 'function') {
          circle.bindTooltip(label, {
            permanent,
            direction: 'center',
            className: 'share-privacy-halo-label',
          });
        }
        halos.set(endpoint, { circle, label, permanent });
      }
    }
    for (const { circle } of previousHalos.values()) group.removeLayer(circle);

    drawnRef.current = { group, omitted: omitted.layers, kept: kept.layers, points: points.layers, halos };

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
