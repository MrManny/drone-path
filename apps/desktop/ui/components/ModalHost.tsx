'use client';

import { useCallback } from 'react';
import type { ReactElement } from 'react';

import type { Locale } from '../../shared/desktop-i18n/loader.js';
import type { AppModals } from '../hooks/useAppModals.js';
import { BUILD_GIT, BUILD_VERSION } from '../lib/buildinfo/generated/buildinfo.js';
import { MANUALS } from '../lib/manual/generated/manual.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import { AboutDialog } from './AboutDialog.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { ConfirmReplaceDialog } from './ConfirmReplaceDialog.js';
import { HelpOverlay } from './HelpOverlay.js';
import { SettingsDialog } from './SettingsDialog.js';
import { TrackSaveModal } from './TrackSaveModal.js';
import { UpdatePrompt } from './UpdatePrompt.js';

export interface ModalHostProps {
  modals: AppModals;
  language: {
    locale: Locale;
    preference: string | null;
    saving: boolean;
    error: boolean;
    selectLanguage: (locale: Locale | null) => void;
  };
}

export function ModalHost({
  modals,
  language,
}: ModalHostProps) {
  const t = useTranslation();
  const locale = useLocale();
  const { dialogs, trackSave, update, restartUpdate, stopExportPrompt, answerStopExport } = modals;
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
    <ConfirmReplaceDialog path={trackSave.replacePromptPath} onAnswer={trackSave.answerReplace} />
  ) : null;

  let modal: ReactElement | null = null;
  switch (active) {
    case 'closed':
      modal = null;
      break;
    case 'settings':
      modal = (
        <SettingsDialog
          preference={language.preference}
          saving={language.saving}
          error={language.error}
          onSelect={language.selectLanguage}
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
      modal = <HelpOverlay key={locale} bundle={MANUALS[locale]} onClose={closeOverlay} />;
      break;
    case 'about':
      modal = <AboutDialog version={BUILD_VERSION} git={BUILD_GIT} onClose={closeOverlay} />;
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
