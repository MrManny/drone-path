'use client';

import { useState } from 'react';

import { isLocale, languageName, locales } from '../../shared/desktop-i18n/loader.js';
import type { Locale } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import { DialogShell } from './DialogShell.js';
import { Notice } from './Notice.js';
import { WatchedFoldersPanel } from './WatchedFoldersPanel.js';
import type { WatchedFoldersPanelProps } from './WatchedFoldersPanel.js';

interface SettingsDialogProps {
  preference: string | null;
  saving: boolean;
  error: boolean;
  onSelect: (locale: Locale | null) => void;
  folders?: WatchedFoldersPanelProps;
  onClose: () => void;
}

export function SettingsDialog({ preference, saving, error, onSelect, folders, onClose }: SettingsDialogProps) {
  const t = useTranslation();
  const [confirmPruneOpen, setConfirmPruneOpen] = useState(false);
  const pruning = folders?.pruning ?? false;
  return (
    <DialogShell
      title={confirmPruneOpen ? t('archiveWorkspace.pruneOfflineTitle') : t('settings.title')}
      panelClass={confirmPruneOpen ? 'confirm-panel' : 'settings-dialog-panel'}
      focusKey={confirmPruneOpen ? 'prune' : 'settings'}
      closeOnBackdrop={!pruning}
      blockedReason={pruning ? t('archiveWorkspace.pruningOffline') : undefined}
      onClose={() => {
        if (!pruning) onClose();
      }}
    >
      {confirmPruneOpen && folders ? (
        <WatchedFoldersPanel
          {...folders}
          confirmPruneOpen={confirmPruneOpen}
          onConfirmPruneChange={setConfirmPruneOpen}
          primaryAdd={false}
        />
      ) : (
        <>
          <fieldset className="settings-group settings-section-first">
            <legend>{t('settings.language')}</legend>
            <div className="settings-field-stack">
              <span className="settings-sublabel" aria-hidden="true">
                {t('settings.displayLanguage')}
              </span>
              <select
                className="settings-full-select"
                aria-label={t('settings.language')}
                value={preference ?? ''}
                disabled={saving}
                onChange={(e) => onSelect(isLocale(e.target.value) ? e.target.value : null)}
              >
                <option value="">{t('settings.system')}</option>
                {locales.map((locale) => (
                  <option key={locale} value={locale}>
                    {languageName(locale)}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
          {error ? <Notice tone="danger">{t('settings.saveError')}</Notice> : null}
          {folders ? (
            <fieldset className="settings-group settings-section-divided">
              <legend>{t('archiveWorkspace.watchedFolders')}</legend>
              <WatchedFoldersPanel
                {...folders}
                confirmPruneOpen={confirmPruneOpen}
                onConfirmPruneChange={setConfirmPruneOpen}
                primaryAdd={false}
                footerActions={
                  <button type="button" className="dialog-primary" onClick={onClose}>
                    {t('mapAppearanceModal.done')}
                  </button>
                }
              />
            </fieldset>
          ) : (
            <div className="dialog-actions">
              <button type="button" className="dialog-primary" onClick={onClose}>
                {t('mapAppearanceModal.done')}
              </button>
            </div>
          )}
        </>
      )}
    </DialogShell>
  );
}
