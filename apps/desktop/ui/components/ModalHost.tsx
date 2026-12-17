'use client';

import { useCallback } from 'react';
import type { ReactElement } from 'react';

import type { RenderConfig } from 'drone-path-engine/config';
import type { UiSession } from '../../shared/ipc.js';
import type { Locale } from '../../shared/desktop-i18n/loader.js';
import type { AppModals } from '../hooks/useAppModals.js';
import { BUILD_GIT, BUILD_VERSION } from '../lib/buildinfo/generated/buildinfo.js';
import { MANUAL } from '../lib/manual/generated/manual.js';
import { useTranslation } from '../lib/i18n.js';
import { AboutDialog } from './AboutDialog.js';
import { ConfirmDialog } from './ConfirmDialog.js';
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
  const t = useTranslation();
  const { dialogs, exportFlow, trackSave, update, restartUpdate, stopExportPrompt, answerStopExport } = modals;
  const { active, dismissible, dispatchDialog } = dialogs;
  const closeOverlay = useCallback(() => dispatchDialog({ type: 'close' }), [dispatchDialog]);

  const stopExportOverlay = stopExportPrompt ? (
    <ConfirmDialog
      title={t('native.exportInProgress')}
      message={t('native.closeExportDetail')}
      confirmLabel={t('native.stopExport')}
      cancelLabel={t('native.keepExporting')}
      confirmTone="danger"
      cancelTone="primary"
      confirmFirst
      onConfirm={() => answerStopExport(true)}
      onCancel={() => answerStopExport(false)}
    />
  ) : null;

  const replaceTrackOverlay = trackSave.replacePromptPath ? (
    <ConfirmDialog
      title={t('confirmReplace.title')}
      message={t('confirmReplace.message')}
      detailPath={trackSave.replacePromptPath}
      confirmLabel={t('confirmReplace.action')}
      cancelLabel={t('archiveExportModal.cancel')}
      confirmTone="danger"
      onConfirm={() => trackSave.answerReplace(true)}
      onCancel={() => trackSave.answerReplace(false)}
    />
  ) : null;

  let modal: ReactElement | null = null;
  switch (active) {
    case 'closed':
      modal = null;
      break;
    case 'map-appearance':
      modal = (
        <MapAppearanceModal
          session={session}
          config={settings}
          onChange={onSettingsChange}
          onClose={closeOverlay}
        />
      );
      break;
    case 'settings':
      modal = (
        <SettingsDialog
          preference={language.preference}
          saving={language.saving}
          error={language.error}
          onSelect={language.selectLanguage}
          folders={folders}
          onClose={closeOverlay}
        />
      );
      break;
    case 'update':
      modal = (
        <UpdatePrompt
          restarting={update.phase === 'restarting'}
          failure={update.failure}
          onRestart={restartUpdate}
          onLater={closeOverlay}
        />
      );
      break;
    case 'help':
      modal = <HelpOverlay bundle={MANUAL} onClose={closeOverlay} />;
      break;
    case 'about':
      modal = <AboutDialog version={BUILD_VERSION} git={BUILD_GIT} onClose={closeOverlay} />;
      break;
    case 'export':
      modal = (exportFlow.targetClip || session) && exportFlow.state ? (
        <ExportModal
          session={exportFlow.targetClip ? null : session}
          clip={exportFlow.targetClip}
          settings={settings}
          state={exportFlow.state}
          dismissible={dismissible}
          replacePromptPath={exportFlow.replacePromptPath}
          onAnswerReplace={exportFlow.answerReplace}
          onDispatch={exportFlow.dispatch}
          onStart={() => exportFlow.start(settings)}
          onCancel={exportFlow.cancel}
          onRunDone={exportFlow.runDone}
          onEncoderChange={(encode) => onSettingsChange({ ...settings, ...encode })}
          onClose={closeOverlay}
        />
      ) : null;
      break;
    case 'track-save':
      modal = trackSave.phase ? (
        <TrackSaveModal
          phase={trackSave.phase}
          dismissible={dismissible}
          onReveal={trackSave.reveal}
          onRetry={trackSave.save}
          onClose={closeOverlay}
        />
      ) : null;
      break;
  }

  return (
    <>
      {modal}
      {replaceTrackOverlay}
      {stopExportOverlay}
    </>
  );
}
