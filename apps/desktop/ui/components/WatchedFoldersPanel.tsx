'use client';

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Folder, RefreshCw } from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveScanProgress } from '../../shared/ipc.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import { describeWatchedFolders } from '../lib/watchedpath.js';
import { ErrorNotice } from './ErrorNotice.js';
import { InlineStatus } from './InlineStatus.js';
import { Notice } from './Notice.js';
import type { NoticeAction } from './Notice.js';
import styles from './WatchedFoldersPanel.module.css';

export interface ArchiveScanDisplay {
  kind: 'scanning' | 'done' | 'canceled';
  label: string;
  count?: string;
  detail?: string;
}

export function describeArchiveScan(
  scanning: boolean,
  scanProgress: ArchiveScanProgress | null,
  t: Translate,
): ArchiveScanDisplay | null {
  if (scanning) {
    const active = scanProgress?.phase === 'scanning' ? scanProgress : null;
    return {
      kind: 'scanning',
      label: t('archiveWorkspace.scanning'),
      count: active ? t('archiveWorkspace.scanFiles', { count: active.scanned }) : undefined,
      detail: active?.currentPath ? leafName(active.currentPath) : undefined,
    };
  }
  if (scanProgress?.phase === 'done') {
    return {
      kind: 'done',
      label: t('archiveWorkspace.scanDone', { count: scanProgress.scanned }),
    };
  }
  if (scanProgress?.phase === 'canceled') {
    return {
      kind: 'canceled',
      label: t('archiveWorkspace.scanCanceled'),
    };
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
  onClose?: () => void;
  footerActions?: ReactNode;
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
  onClose,
  footerActions,
}: WatchedFoldersPanelProps) {
  const t = useTranslation();
  const [internalConfirmPrune, setInternalConfirmPrune] = useState(false);
  const confirmPruneOpen = controlledConfirmPrune ?? internalConfirmPrune;
  const setConfirmPruneOpen = onConfirmPruneChange ?? setInternalConfirmPrune;
  const scanDisplay = describeArchiveScan(scanning, scanProgress, t);
  const folderEntries = useMemo(() => describeWatchedFolders(roots), [roots]);

  if (confirmPruneOpen) {
    return (
      <>
        {error ? <ErrorNotice error={error} action={errorAction} onDismiss={onDismissError} /> : null}
        <p className="confirm-body">
          {t('archiveWorkspace.pruneOfflineConfirm', { count: offlineCount })}
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="dialog-ghost"
            data-phase-focus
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
          {folderEntries.map((entry) => (
            <WatchedFolderRow
              key={entry.root}
              root={entry.root}
              name={entry.name}
              shortPath={entry.shortPath}
              accessibleName={entry.accessibleName}
              offline={offlineRoots.has(entry.root)}
              onRemoveFolder={onRemoveFolder}
            />
          ))}
        </ul>
      )}
      {scanDisplay?.kind === 'scanning' ? (
        <InlineStatus
          divider
          className="archive-folder-scan-status"
          label={scanDisplay.label}
          count={scanDisplay.count}
          detail={scanDisplay.detail}
          action={{
            label: t('archiveWorkspace.cancelScan'),
            onClick: onCancelScan,
          }}
        />
      ) : scanDisplay ? (
        <InlineStatus
          busy={false}
          divider
          className="archive-folder-scan-status"
          label={scanDisplay.label}
        />
      ) : null}
      {roots.length > 0 ? (
        <div className="archive-folder-utility">
          <button
            type="button"
            className="dialog-link-danger"
            data-phase-focus
            disabled={offlineCount === 0 || scanning || pruning}
            onClick={() => setConfirmPruneOpen(true)}
          >
            {t('archiveWorkspace.pruneOffline')}
          </button>
          <button
            type="button"
            className="dialog-ghost archive-folder-rescan"
            disabled={scanning}
            onClick={onRescan}
          >
            <RefreshCw aria-hidden="true" />
            {t('archiveWorkspace.rescan')}
          </button>
        </div>
      ) : null}
      <div className={`dialog-actions${footerActions ? ' dialog-actions-split' : ''}`}>
        {onClose ? (
          <button type="button" onClick={onClose}>
            {t('dialogClose.close')}
          </button>
        ) : null}
        <button type="button" className={primaryAdd ? 'dialog-primary' : undefined} onClick={onAddFolder}>
          <Folder aria-hidden="true" />
          {t('archiveWorkspace.addFolder')}
        </button>
        {footerActions}
      </div>
    </>
  );
}

interface WatchedFolderRowProps {
  root: string;
  name: string;
  shortPath: string;
  accessibleName: string;
  offline: boolean;
  onRemoveFolder: (dir: string) => void;
}

function WatchedFolderRow({
  root,
  name,
  shortPath,
  accessibleName,
  offline,
  onRemoveFolder,
}: WatchedFolderRowProps) {
  const t = useTranslation();
  const nameId = useId();
  const statusId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const selectOnMouseUpRef = useRef(false);
  const [focused, setFocused] = useState(false);

  useLayoutEffect(() => {
    if (!focused) return;
    const input = inputRef.current;
    if (input && document.activeElement === input) {
      input.select();
    }
  }, [focused, root]);

  return (
    <li className={`archive-folder-row${offline ? ' archive-folder-row-offline' : ''}`}>
      <Folder size={16} className="archive-folder-icon" aria-hidden="true" />
      <div className="archive-folder-meta">
        <span id={nameId} className="archive-folder-name">{name}</span>
        <input
          ref={inputRef}
          type="text"
          readOnly
          className={styles.pathInput}
          value={focused ? root : shortPath}
          title={root}
          aria-labelledby={nameId}
          aria-describedby={statusId}
          onFocus={() => {
            selectOnMouseUpRef.current = true;
            setFocused(true);
          }}
          onMouseUp={(event) => {
            if (!selectOnMouseUpRef.current) return;
            selectOnMouseUpRef.current = false;
            if (event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === root.length) {
              event.preventDefault();
            }
          }}
          onBlur={(event) => {
            selectOnMouseUpRef.current = false;
            setFocused(false);
            event.currentTarget.scrollLeft = 0;
          }}
        />
      </div>
      <div className="archive-folder-side">
        <span id={statusId} className={`archive-folder-status${offline ? ' is-offline' : ''}`}>
          {offline ? t('archiveWorkspace.offlineBadge') : t('archiveWorkspace.availableStatus')}
        </span>
        <button
          type="button"
          className="archive-folder-remove dialog-ghost"
          aria-label={t('archiveWorkspace.removeFolderLabel', { name: accessibleName })}
          aria-describedby={statusId}
          onClick={() => onRemoveFolder(root)}
        >
          {t('archiveWorkspace.removeFolder')}
        </button>
      </div>
    </li>
  );
}
