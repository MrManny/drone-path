'use client';

import { useEffect, useMemo, useRef } from 'react';
import { FolderPlus, RotateCcw } from 'lucide-react';

import type { LatLon } from 'drone-path-core/geo';
import type { MapStyle } from 'drone-path-engine/config';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { readyLeaflet, useLeafletMap } from '../hooks/useLeafletMap.js';
import { toLeafletBounds } from '../lib/archivemapgeometry.js';
import { useTranslation } from '../lib/i18n.js';
import type { SharePreviewData, ShareScopeKind } from '../lib/sharetracks.js';

export interface SharePreviewMapProps {
  flights: readonly ArchiveFlightDto[];
  preview: SharePreviewData;
  scope: ShareScopeKind;
  scopeSummary: string;
  style: MapStyle;
  hasFolders: boolean;
  onAddFolder: () => void;
  onResetScope: () => void;
}

function toLeafletPath(segment: readonly LatLon[]): [number, number][] {
  return segment.map(({ lat, lon }) => [lat, lon]);
}

export function SharePreviewMap({
  flights,
  preview,
  scope,
  scopeSummary,
  style,
  hasFolders,
  onAddFolder,
  onResetScope,
}: SharePreviewMapProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const { leafletRef, mapRef, colorsRef, rendererRef, vectorGroupRef, mapReady } =
    useLeafletMap(hostRef, style);

  const scopeFitKey = useMemo(
    () => `${scope}:${flights.map(({ flightId }) => flightId).join(',')}`,
    [flights, scope],
  );
  const lastFitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    const group = vectorGroupRef.current;
    const colors = colorsRef.current;
    const renderer = rendererRef.current;
    if (!ready || !group || !colors || !renderer) return;
    const { L, map } = ready;

    group.clearLayers();
    for (const segment of preview.segments) {
      L.polyline(toLeafletPath(segment), {
        color: colors.selected,
        weight: 3.5,
        opacity: 0.96,
        interactive: false,
        renderer,
      }).addTo(group);
    }
    for (const point of preview.points) {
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
    leafletRef,
    mapReady,
    mapRef,
    preview,
    rendererRef,
    scopeFitKey,
    vectorGroupRef,
  ]);

  const hasPreviewGeometry = preview.segments.length > 0 || preview.points.length > 0;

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
      </div>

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
