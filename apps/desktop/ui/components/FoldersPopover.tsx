'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, Plus, RefreshCw, Trash2 } from 'lucide-react';

import type { StructuredError } from '../../shared/errors.js';
import { useTranslation } from '../lib/i18n.js';
import { describeWatchedFolders } from '../lib/watchedpath.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import type { NoticeAction } from './Notice.js';

export interface FoldersPopoverProps {
  roots: readonly string[];
  offlineRoots: ReadonlySet<string>;
  folderClipCounts: ReadonlyMap<string, number>;
  offlineCount: number;
  scanning: boolean;
  pruning: boolean;
  lastPrunedCount: number | null;
  error: StructuredError | null;
  errorAction?: NoticeAction;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  onAddFolder: () => void;
  onRemoveFolder: (dir: string) => void;
  onRescan: (targetRoots?: string[]) => void;
  onPruneOffline: () => Promise<number | null>;
  onDismissPruneStatus: () => void;
  onDismissError: () => void;
  onClose: () => void;
}

export function FoldersPopover({
  roots,
  offlineRoots,
  folderClipCounts,
  offlineCount,
  scanning,
  pruning,
  lastPrunedCount,
  error,
  errorAction,
  anchorRef,
  onAddFolder,
  onRemoveFolder,
  onRescan,
  onPruneOffline,
  onDismissPruneStatus,
  onDismissError,
  onClose,
}: FoldersPopoverProps) {
  const t = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  const [confirmPruneOpen, setConfirmPruneOpen] = useState(false);
  const folderEntries = useMemo(() => describeWatchedFolders(roots), [roots]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (pruning) return;
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pruning) return;
      event.stopPropagation();
      if (confirmPruneOpen) setConfirmPruneOpen(false);
      else {
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchorRef, confirmPruneOpen, onClose, pruning]);

  return (
    <div
      ref={panelRef}
      className="popover-surface folders-popover"
      role="dialog"
      aria-label={t('foldersPopover.title')}
    >
      {confirmPruneOpen ? (
        <div className="folders-popover-confirm">
          <h3 className="folders-popover-title">{t('archiveWorkspace.pruneOfflineTitle')}</h3>
          {error ? <ErrorNotice error={error} action={errorAction} onDismiss={onDismissError} /> : null}
          <p className="folders-popover-confirm-body">
            {t('archiveWorkspace.pruneOfflineConfirm', { count: offlineCount })}
          </p>
          <div className="folders-popover-confirm-actions">
            <button
              type="button"
              className="dialog-ghost"
              disabled={pruning}
              onClick={() => setConfirmPruneOpen(false)}
            >
              {t('archiveWorkspace.pruneOfflineCancel')}
            </button>
            <button
              type="button"
              className="dialog-danger"
              disabled={pruning || offlineCount === 0}
              onClick={() =>
                void onPruneOffline().then((removed) => {
                  if (removed !== null) setConfirmPruneOpen(false);
                })
              }
            >
              {pruning
                ? t('archiveWorkspace.pruningOffline')
                : t('archiveWorkspace.pruneOfflineConfirmAction', { count: offlineCount })}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="folders-popover-header">
            <h3 className="folders-popover-title">{t('foldersPopover.title')}</h3>
            <button
              type="button"
              className="primary folders-popover-add"
              onClick={onAddFolder}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{t('foldersPopover.addFolder')}</span>
            </button>
          </div>

          {error ? <ErrorNotice error={error} action={errorAction} onDismiss={onDismissError} /> : null}
          {lastPrunedCount !== null && lastPrunedCount > 0 ? (
            <Notice tone="info" onDismiss={onDismissPruneStatus}>
              {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
            </Notice>
          ) : null}

          {roots.length === 0 ? (
            <p className="folders-popover-empty">{t('archiveWorkspace.noFolders')}</p>
          ) : (
            <ul className="folders-popover-list">
              {folderEntries.map((entry) => {
                const offline = offlineRoots.has(entry.root);
                const clipCount = folderClipCounts.get(entry.root) ?? 0;
                return (
                  <li
                    key={entry.root}
                    className={`folders-popover-row${offline ? ' is-offline' : ''}`}
                  >
                    <div className="folders-popover-row-meta">
                      <span className="folders-popover-row-path" title={entry.root}>
                        <Folder size={14} aria-hidden="true" />
                        <span>{entry.shortPath}</span>
                      </span>
                      <span className={`folders-popover-row-status${offline ? ' is-offline' : ''}`}>
                        {offline
                          ? t('foldersPopover.offlineClips', { count: clipCount })
                          : t('foldersPopover.onlineClips', { count: clipCount })}
                      </span>
                    </div>
                    <div className="folders-popover-row-actions">
                      {offline ? (
                        <span className="atlas-badge atlas-badge-offline">
                          {t('archiveWorkspace.offlineBadge')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="folders-popover-rescan-one"
                          disabled={scanning}
                          aria-label={t('foldersPopover.rescanFolderLabel', { name: entry.accessibleName })}
                          onClick={() => onRescan([entry.root])}
                        >
                          {t('archiveWorkspace.rescan')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="folders-popover-remove"
                        aria-label={t('archiveWorkspace.removeFolderLabel', { name: entry.accessibleName })}
                        title={t('archiveWorkspace.removeFolder')}
                        onClick={() => onRemoveFolder(entry.root)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {roots.length > 0 ? (
            <div className="folders-popover-footer">
              <button
                type="button"
                className="folders-popover-cleanup"
                disabled={offlineCount === 0 || scanning || pruning}
                onClick={() => setConfirmPruneOpen(true)}
              >
                {t('foldersPopover.cleanUpMissing')}
              </button>
              <button
                type="button"
                className="folders-popover-rescan-all"
                disabled={scanning}
                onClick={() => onRescan()}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>{t('foldersPopover.rescanAll')}</span>
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
