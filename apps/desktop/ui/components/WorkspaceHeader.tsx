'use client';

import { ArrowLeft, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

interface WorkspaceHeaderProps {
  /** Recording length in seconds; null while no recording is loaded. */
  durationSec: number | null;
  sidebarCollapsed?: boolean;
  sidebarId?: string;
  onToggleSidebar?: () => void;
  onBackToMap?: () => void;
}

export function WorkspaceHeader({
  durationSec,
  sidebarCollapsed = false,
  sidebarId,
  onToggleSidebar,
  onBackToMap,
}: WorkspaceHeaderProps) {
  const t = useTranslation();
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
      <div className="header-divider" />
      <div className="header-project">
        <h1 className="preview-title">{t('workspaceHeader.flightWorkspace')}</h1>
        {durationSec === null ? null : (
          <small>{t('workspaceHeader.recordingDuration', { duration: formatTime(durationSec) })}</small>
        )}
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
    </header>
  );
}
