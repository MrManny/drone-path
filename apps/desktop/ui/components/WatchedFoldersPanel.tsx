'use client';

import { useState } from 'react';
import { FolderPlus, RefreshCw, Trash2, X } from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveScanProgress } from '../../shared/ipc.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import type { NoticeAction } from './Notice.js';

export function formatArchiveScanStatus(
  scanning: boolean,
  scanProgress: ArchiveScanProgress | null,
  t: Translate,
): string | null {
  if (scanning) {
    return scanProgress?.currentPath
      ? t('archiveWorkspace.scanningFile', {
          count: scanProgress.scanned,
          name: leafName(scanProgress.currentPath),
        })
      : t('archiveWorkspace.scanning', { count: scanProgress?.scanned ?? 0 });
  }
  if (scanProgress?.phase === 'done') {
    return t('archiveWorkspace.scanDone', { count: scanProgress.scanned });
  }
  if (scanProgress?.phase === 'canceled') {
    return t('archiveWorkspace.scanCanceled');
  }
  return null;
}

export interface WatchedFoldersPanelProps {
  roots: readonly string[];
  offlineRoots: ReadonlySet<string>;
  offlineCount: number;
  scanning: boolean;
  pruning: boolean;
  lastPrunedCount: number | null;
  scanProgress: ArchiveScanProgress | null;
  error: StructuredError | null;
  errorAction?: NoticeAction;
  confirmPruneOpen?: boolean;
  onConfirmPruneChange?: (open: boolean) => void;
  onAddFolder: () => void;
  onRemoveFolder: (dir: string) => void;
  onRescan: () => void;
  onCancelScan: () => void;
  onPruneOffline: () => Promise<number | null>;
  onDismissPruneStatus: () => void;
  onDismissError: () => void;
  primaryAdd?: boolean;
}

export function WatchedFoldersPanel({
  roots,
  offlineRoots,
  offlineCount,
  scanning,
  pruning,
  lastPrunedCount,
  scanProgress,
  error,
  errorAction,
  confirmPruneOpen: controlledConfirmPrune,
  onConfirmPruneChange,
  onAddFolder,
  onRemoveFolder,
  onRescan,
  onCancelScan,
  onPruneOffline,
  onDismissPruneStatus,
  onDismissError,
  primaryAdd = true,
}: WatchedFoldersPanelProps) {
  const t = useTranslation();
  const [internalConfirmPrune, setInternalConfirmPrune] = useState(false);
  const confirmPruneOpen = controlledConfirmPrune ?? internalConfirmPrune;
  const setConfirmPruneOpen = onConfirmPruneChange ?? setInternalConfirmPrune;
  const scanStatusText = formatArchiveScanStatus(scanning, scanProgress, t);

  if (confirmPruneOpen) {
    return (
      <>
        {error ? <ErrorNotice error={error} action={errorAction} onDismiss={onDismissError} /> : null}
        <Notice tone="warning">
          {t('archiveWorkspace.pruneOfflineConfirm', { count: offlineCount })}
        </Notice>
        <div className="dialog-actions">
          <button type="button" data-phase-focus disabled={pruning} onClick={() => setConfirmPruneOpen(false)}>
            {t('archiveWorkspace.pruneOfflineCancel')}
          </button>
          <button
            type="button"
            className="dialog-primary"
            disabled={pruning || offlineCount === 0}
            onClick={() =>
              void onPruneOffline().then((removed) => {
                if (removed !== null) setConfirmPruneOpen(false);
              })
            }
          >
            {pruning ? t('archiveWorkspace.pruningOffline') : t('archiveWorkspace.pruneOfflineConfirmAction')}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      {error ? <ErrorNotice error={error} action={errorAction} onDismiss={onDismissError} /> : null}
      {lastPrunedCount !== null && lastPrunedCount > 0 ? (
        <Notice tone="info" onDismiss={onDismissPruneStatus}>
          {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
        </Notice>
      ) : null}
      {roots.length === 0 ? (
        <p className="hint">{t('archiveWorkspace.noFolders')}</p>
      ) : (
        <ul className="archive-folder-list">
          {roots.map((root) => {
            const name = leafName(root) || root;
            const offline = offlineRoots.has(root);
            return (
              <li key={root} className={`archive-folder-row${offline ? ' archive-folder-row-offline' : ''}`}>
                <div className="archive-folder-meta">
                  <div className="archive-folder-heading">
                    <span className="archive-folder-name">{name}</span>
                    {offline ? (
                      <span className="archive-badge archive-badge-offline">
                        {t('archiveWorkspace.offlineBadge')}
                      </span>
                    ) : null}
                  </div>
                  <span className="archive-folder-path hint" title={root}>{root}</span>
                </div>
                <button
                  type="button"
                  className="archive-folder-remove"
                  aria-label={t('archiveWorkspace.removeFolderLabel', { name })}
                  onClick={() => onRemoveFolder(root)}
                >
                  <Trash2 aria-hidden="true" />
                  {t('archiveWorkspace.removeFolder')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {scanStatusText ? <p className="hint" role="status">{scanStatusText}</p> : null}
      <div className="dialog-actions archive-folder-actions">
        {roots.length > 0 ? (
          <button
            type="button"
            data-phase-focus
            disabled={offlineCount === 0 || scanning || pruning}
            onClick={() => setConfirmPruneOpen(true)}
          >
            <Trash2 aria-hidden="true" />
            {t('archiveWorkspace.pruneOffline')}
          </button>
        ) : null}
        {roots.length > 0 ? (
          <button type="button" onClick={() => (scanning ? onCancelScan() : onRescan())}>
            {scanning ? <X aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            {scanning ? t('archiveWorkspace.cancelScan') : t('archiveWorkspace.rescan')}
          </button>
        ) : null}
        <button type="button" className={primaryAdd ? 'dialog-primary' : undefined} onClick={onAddFolder}>
          <FolderPlus aria-hidden="true" />
          {t('archiveWorkspace.addFolder')}
        </button>
      </div>
    </>
  );
}
