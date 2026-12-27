'use client';

import { Film, FolderPlus, RefreshCw } from 'lucide-react';

import { useTranslation } from '../lib/i18n.js';

interface ArchiveEmptyStateProps {
  hasFolders: boolean;
  isFiltered: boolean;
  hasSearch: boolean;
  hasTagHints: boolean;
  scanning: boolean;
  opening: boolean;
  onOpen: () => void;
  onOpenFolder: () => void;
  onRescan: () => void;
  onResetFilters: () => void;
}

export function ArchiveEmptyState({
  hasFolders,
  isFiltered,
  hasSearch,
  hasTagHints,
  scanning,
  opening,
  onOpen,
  onOpenFolder,
  onRescan,
  onResetFilters,
}: ArchiveEmptyStateProps) {
  const t = useTranslation();
  if (hasFolders && !isFiltered && scanning) return null;
  return (
    <div className="archive-empty">
      {!hasFolders ? (
        <div className="archive-onboarding">
          <h3 className="archive-onboarding-title">{t('archiveWorkspace.emptyOnboardingTitle')}</h3>
          <p>{t('archiveWorkspace.emptyPrompt')}</p>
          <div className="archive-onboarding-actions">
            <p className="hint">{t('archiveWorkspace.emptyIndexHint')}</p>
            <button
              type="button"
              className="primary"
              onClick={(event) => {
                event.currentTarget.focus();
                onOpenFolder();
              }}
              disabled={opening}
            >
              <FolderPlus size={15} aria-hidden="true" />
              {t('archiveWorkspace.addFolder')}
            </button>
            <p className="hint">{t('archiveWorkspace.emptyOpenPrompt')}</p>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus();
                onOpen();
              }}
              disabled={opening}
            >
              <Film size={15} aria-hidden="true" />
              {opening ? t('archiveWorkspace.preparing') : t('archiveWorkspace.openSingleFile')}
            </button>
          </div>
        </div>
      ) : isFiltered ? (
        <div className="archive-onboarding">
          <p className="hint">
            {hasSearch
              ? hasTagHints
                ? t('archiveTags.noMatches')
                : t('archiveWorkspace.noFilenameMatches')
              : t('archiveFilters.noMatches')}
          </p>
          <button type="button" onClick={onResetFilters}>
            {t('archiveFilters.clearAll')}
          </button>
        </div>
      ) : (
        <div className="archive-onboarding">
          <p>{t('archiveWorkspace.noRecordings')}</p>
          <div className="archive-onboarding-actions">
            <button type="button" className="primary" onClick={onOpenFolder} disabled={opening}>
              <FolderPlus size={15} aria-hidden="true" />
              {t('archiveWorkspace.addFolder')}
            </button>
            <button type="button" onClick={onRescan}>
              <RefreshCw size={15} aria-hidden="true" />
              {t('archiveWorkspace.rescan')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
