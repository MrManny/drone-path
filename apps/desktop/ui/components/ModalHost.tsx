'use client';

import { useCallback } from 'react';

import type { RenderConfig } from 'drone-path-engine/config';
import type { UiSession } from '../../shared/ipc.js';
import type { Locale } from '../../shared/desktop-i18n/loader.js';
import type { AppModals } from '../hooks/useAppModals.js';
import { BUILD_GIT, BUILD_VERSION } from '../lib/buildinfo/generated/buildinfo.js';
import { MANUAL } from '../lib/manual/generated/manual.js';
import { AboutDialog } from './AboutDialog.js';
import { ExportModal } from './ExportModal.js';
import { HelpOverlay } from './HelpOverlay.js';
import { MapAppearanceModal } from './MapAppearanceModal.js';
import { SettingsDialog } from './SettingsDialog.js';
import { TrackSaveModal } from './TrackSaveModal.js';
import { UpdatePrompt } from './UpdatePrompt.js';
import type { WatchedFoldersPanelProps } from './WatchedFoldersPanel.js';

export interface ModalHostProps {
  modals: AppModals;
  session: UiSession | null;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  language: {
    locale: Locale;
    preference: string | null;
    saving: boolean;
    error: boolean;
    selectLanguage: (locale: Locale | null) => void;
  };
  folders?: WatchedFoldersPanelProps;
}

export function ModalHost({
  modals,
  session,
  settings,
  onSettingsChange,
  language,
  folders,
}: ModalHostProps) {
  const { dialogs, exportFlow, trackSave, update, restartUpdate } = modals;
  const { active, dismissible, dispatchDialog } = dialogs;
  const closeOverlay = useCallback(() => dispatchDialog({ type: 'close' }), [dispatchDialog]);

  switch (active) {
    case 'closed':
      return null;
    case 'map-appearance':
      return (
        <MapAppearanceModal
          session={session}
          config={settings}
          onChange={onSettingsChange}
          onClose={closeOverlay}
        />
      );
    case 'settings':
      return (
        <SettingsDialog
          preference={language.preference}
          saving={language.saving}
          error={language.error}
          onSelect={language.selectLanguage}
          folders={folders}
          onClose={closeOverlay}
        />
      );
    case 'update':
      return (
        <UpdatePrompt
          restarting={update.phase === 'restarting'}
          failure={update.failure}
          onRestart={restartUpdate}
          onLater={closeOverlay}
        />
      );
    case 'help':
      return <HelpOverlay bundle={MANUAL} onClose={closeOverlay} />;
    case 'about':
      return <AboutDialog version={BUILD_VERSION} git={BUILD_GIT} onClose={closeOverlay} />;
    case 'export':
      return (exportFlow.targetClip || session) && exportFlow.state ? (
        <ExportModal
          session={exportFlow.targetClip ? null : session}
          clip={exportFlow.targetClip}
          settings={settings}
          state={exportFlow.state}
          dismissible={dismissible}
          onDispatch={exportFlow.dispatch}
          onStart={() => exportFlow.start(settings)}
          onCancel={exportFlow.cancel}
          onRunDone={exportFlow.runDone}
          onEncoderChange={(encode) => onSettingsChange({ ...settings, ...encode })}
          onClose={closeOverlay}
        />
      ) : null;
    case 'track-save':
      return trackSave.phase ? (
        <TrackSaveModal
          phase={trackSave.phase}
          dismissible={dismissible}
          onReveal={trackSave.reveal}
          onClose={closeOverlay}
        />
      ) : null;
  }
}
