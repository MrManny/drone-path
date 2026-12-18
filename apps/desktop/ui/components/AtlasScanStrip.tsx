'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveScanProgress } from '../../shared/ipc.js';
import { useTranslation } from '../lib/i18n.js';

export interface AtlasScanStripProps {
  scanning: boolean;
  scanProgress: ArchiveScanProgress | null;
  onCancel: () => void;
  onDismiss: () => void;
}

export function AtlasScanStrip({
  scanning,
  scanProgress,
  onCancel,
  onDismiss,
}: AtlasScanStripProps) {
  const t = useTranslation();
  const [errorsExpanded, setErrorsExpanded] = useState(false);

  const errorCount = scanProgress?.errorCount ?? 0;
  const errors = scanProgress?.errors ?? [];
  const visible =
    scanning ||
    scanProgress?.phase === 'canceled' ||
    (scanProgress?.phase === 'done' && errorCount > 0);

  if (!visible) return null;

  const okCount = scanProgress?.okCount ?? (scanning ? scanProgress?.scanned ?? 0 : 0);
  const noGpsCount = scanProgress?.noGpsCount ?? 0;
  const progressPct =
    scanning && scanProgress?.total && scanProgress.total > 0
      ? Math.min(100, Math.round((scanProgress.scanned / scanProgress.total) * 100))
      : null;

  const label = scanning
    ? scanProgress?.rootPath
      ? t('scanStrip.indexingFolder', { folder: scanProgress.rootPath })
      : t('scanStrip.indexingLibrary')
    : scanProgress?.phase === 'canceled'
      ? t('archiveWorkspace.scanCanceled')
      : t('archiveWorkspace.scanDone', { count: scanProgress?.scanned ?? 0 });

  return (
    <div
      className="atlas-scan-strip-wrap"
      role="region"
      aria-label={t('scanStrip.regionLabel')}
    >
      <div className="atlas-scan-strip" role="status" aria-live="polite">
        <div className="atlas-scan-strip-lead">
          <span
            className={`atlas-scan-dot${scanning ? ' is-scanning' : errorCount > 0 ? ' has-errors' : ''}`}
            aria-hidden="true"
          />
          <span className="atlas-scan-label" title={scanProgress?.currentPath ?? scanProgress?.rootPath}>
            {label}
          </span>
        </div>

        {scanning ? (
          <div className="atlas-scan-progress-track" aria-hidden="true">
            <div
              className={`atlas-scan-progress-fill${progressPct === null ? ' is-indeterminate' : ''}`}
              style={progressPct !== null ? { width: `${progressPct}%` } : undefined}
            />
          </div>
        ) : null}

        <div className="atlas-scan-counts">
          <span className="atlas-scan-count-ok">{t('scanStrip.okCount', { count: okCount })}</span>
          <span className="atlas-scan-count-nogps">{t('scanStrip.noGpsCount', { count: noGpsCount })}</span>
          {errorCount > 0 ? (
            <button
              type="button"
              className="atlas-scan-error-toggle"
              aria-expanded={errorsExpanded}
              aria-label={t('scanStrip.toggleErrors')}
              onClick={() => setErrorsExpanded((open) => !open)}
            >
              <span>{t('scanStrip.errorCount', { count: errorCount })}</span>
              {errorsExpanded ? (
                <ChevronUp size={13} aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>

        <div className="atlas-scan-actions">
          {scanning ? (
            <button type="button" className="atlas-scan-cancel" onClick={onCancel}>
              {t('scanStrip.cancel')}
            </button>
          ) : (
            <button
              type="button"
              className="atlas-scan-dismiss"
              aria-label={t('notice.dismiss')}
              title={t('notice.dismiss')}
              onClick={onDismiss}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {errorsExpanded && errorCount > 0 ? (
        <div
          className="atlas-scan-errors-drawer"
          role="region"
          aria-label={t('scanStrip.errorsListLabel')}
        >
          <ul className="atlas-scan-errors-list">
            {errors.map((item) => (
              <li key={item.path} className="atlas-scan-error-item">
                <span className="atlas-scan-error-file" title={item.path}>
                  {leafName(item.path)}
                </span>
                <span className="atlas-scan-error-msg">{item.message}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
