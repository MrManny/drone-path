'use client';

import { useState } from 'react';

import { isLocale, languageName, locales } from '../../shared/desktop-i18n/loader.js';
import type { Locale } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import { DialogShell } from './DialogShell.js';
import { Notice } from './Notice.js';
import { SelectField } from './SelectField.js';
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
      title={t('settings.title')}
      focusKey={confirmPruneOpen ? 'prune' : 'settings'}
      closeOnBackdrop={!pruning}
      blockedReason={pruning ? t('archiveWorkspace.pruningOffline') : undefined}
      onClose={() => {
        if (!pruning) onClose();
      }}
    >
      <SelectField
        label={t('settings.language')}
        value={preference ?? ''}
        disabled={saving}
        options={[
          { value: '', label: t('settings.system') },
          ...locales.map((locale) => ({ value: locale, label: languageName(locale) })),
        ]}
        onValue={(value) => onSelect(isLocale(value) ? value : null)}
      />
      {error ? <Notice tone="danger">{t('settings.saveError')}</Notice> : null}
      {folders ? (
        <fieldset className="settings-group">
          <legend>{t('archiveWorkspace.watchedFolders')}</legend>
          <WatchedFoldersPanel
            {...folders}
            confirmPruneOpen={confirmPruneOpen}
            onConfirmPruneChange={setConfirmPruneOpen}
            primaryAdd={false}
          />
        </fieldset>
      ) : null}
    </DialogShell>
  );
}
