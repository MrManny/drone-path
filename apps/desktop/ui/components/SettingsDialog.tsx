'use client';

import { isLocale, languageName, locales } from '../../shared/desktop-i18n/loader.js';
import type { Locale } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import { DialogShell } from './DialogShell.js';
import { Notice } from './Notice.js';

interface SettingsDialogProps {
  preference: string | null;
  saving: boolean;
  error: boolean;
  onSelect: (locale: Locale | null) => void;
  onClose: () => void;
}

export function SettingsDialog({ preference, saving, error, onSelect, onClose }: SettingsDialogProps) {
  const t = useTranslation();
  return (
    <DialogShell
      title={t('settings.title')}
      panelClass="settings-dialog-panel"
      onClose={onClose}
    >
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
      <div className="dialog-actions">
        <button type="button" className="dialog-primary" onClick={onClose}>
          {t('dialogClose.close')}
        </button>
      </div>
    </DialogShell>
  );
}
