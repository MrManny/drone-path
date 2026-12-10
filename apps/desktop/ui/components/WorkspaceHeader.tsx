'use client';

import { ArrowLeft, PanelLeftClose, PanelLeftOpen, PanelRight } from 'lucide-react';

import { zonedTimeMs } from 'drone-path-archive/camera-time';
import type { UiSession } from '../../shared/ipc.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

interface WorkspaceHeaderProps {
  recording: Pick<UiSession, 'fileName' | 'filePath' | 'recordingDate' | 'durationSec'> | null;
  dateFormat: Intl.DateTimeFormat;
  sidebarCollapsed?: boolean;
  sidebarId?: string;
  onToggleSidebar?: () => void;
  onBackToMap?: () => void;
  mapToggle?: { open: boolean; onToggle: () => void };
}

export function WorkspaceHeader({
  recording,
  dateFormat,
  sidebarCollapsed = false,
  sidebarId,
  onToggleSidebar,
  onBackToMap,
  mapToggle,
}: WorkspaceHeaderProps) {
  const t = useTranslation();
  const recordingTime = recording?.recordingDate ? zonedTimeMs(recording.recordingDate) : NaN;
  const sidebarToggleLabel = sidebarCollapsed
    ? t('workspaceHeader.expandSidebar')
    : t('workspaceHeader.collapseSidebar');

  return (
    <header className="workspace-header">
      {onToggleSidebar ? (
        <button
          type="button"
          className="header-sidebar-toggle"
          aria-expanded={!sidebarCollapsed}
          aria-controls={sidebarId}
          aria-label={sidebarToggleLabel}
          title={sidebarToggleLabel}
          onClick={onToggleSidebar}
        >
          {sidebarCollapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </button>
      ) : null}
      <div className="brand">
        <span>drone</span>
        <span className="brand-light"> / path</span>
      </div>
      {onBackToMap ? (
        <button
          type="button"
          className="header-back-to-map"
          onClick={onBackToMap}
        >
          <ArrowLeft aria-hidden="true" />
          <span>{t('workspaceHeader.backToMap')}</span>
        </button>
      ) : null}
      <div className="header-divider" />
      <div className="header-project">
        <h1 className="preview-title" title={recording?.filePath}>
          {recording?.fileName ?? t('workspaceHeader.flightWorkspace')}
        </h1>
        {recording && (
          <small>
            {Number.isFinite(recordingTime)
              ? t('workspaceHeader.recordingDateDuration', {
                  date: dateFormat.format(recordingTime),
                  duration: formatTime(recording.durationSec),
                })
              : t('workspaceHeader.recordingDuration', { duration: formatTime(recording.durationSec) })}
          </small>
        )}
      </div>
      {mapToggle ? (
        <button
          type="button"
          className="header-map-toggle"
          aria-pressed={mapToggle.open}
          title={mapToggle.open ? t('transportBar.hideMap') : t('transportBar.showMap')}
          onClick={mapToggle.onToggle}
        >
          <PanelRight size={16} aria-hidden="true" />
          <span>{t('transportBar.map')}</span>
        </button>
      ) : null}
    </header>
  );
}
