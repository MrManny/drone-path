'use client';

import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, X } from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveScanProgress } from '../../shared/ipc.js';
import { useTranslation } from '../lib/i18n.js';

export interface FormattedScanWarning {
  summary: string;
  technical: string | null;
}

const RAW_COMMAND_PATTERN = /^Command failed:|(?:^|[\s\\/])ff(?:probe|mpeg)(?:\.exe)?\b/i;

export function formatScanWarning(
  rawMessage: string,
  fallbackSummary: string,
): FormattedScanWarning {
  const trimmed = rawMessage.trim();
  if (!trimmed) {
    return { summary: fallbackSummary, technical: null };
  }
  if (RAW_COMMAND_PATTERN.test(trimmed)) {
    return { summary: fallbackSummary, technical: trimmed };
  }
  return { summary: trimmed, technical: null };
}

function parentDirPath(filePath: string): string | null {
  const normalized = filePath.replace(/[\\/]+$/, '');
  const splitIdx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (splitIdx <= 0) return null;
  return normalized.slice(0, splitIdx);
}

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
  const [warningsExpanded, setWarningsExpanded] = useState(false);

  const warningCount = scanProgress?.errorCount ?? 0;
  const warnings = scanProgress?.errors ?? [];
  const visible =
    scanning ||
    scanProgress?.phase === 'canceled' ||
    (scanProgress?.phase === 'done' && warningCount > 0);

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
            className={`atlas-scan-dot${scanning ? ' is-scanning' : warningCount > 0 ? ' has-warnings' : ''}`}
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
          {warningCount > 0 ? (
            <button
              type="button"
              className="atlas-scan-warning-toggle"
              aria-expanded={warningsExpanded}
              aria-label={t('scanStrip.toggleWarnings')}
              onClick={() => setWarningsExpanded((open) => !open)}
            >
              <AlertTriangle size={13} aria-hidden="true" />
              <span>{t('scanStrip.warningCount', { count: warningCount })}</span>
              {warningsExpanded ? (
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

      {warningsExpanded && warningCount > 0 ? (
        <div
          className="atlas-scan-warnings-drawer"
          role="region"
          aria-label={t('scanStrip.warningsListLabel')}
        >
          <ul className="atlas-scan-warnings-list">
            {warnings.map((item) => {
              const { summary, technical } = formatScanWarning(
                item.message,
                t('scanStrip.unreadableSummary'),
              );
              const dir = parentDirPath(item.path);
              return (
                <li key={item.path} className="atlas-scan-warning-item">
                  <div className="atlas-scan-warning-header">
                    <AlertTriangle
                      size={13}
                      className="atlas-scan-warning-icon"
                      aria-hidden="true"
                    />
                    <span className="atlas-scan-warning-file" title={item.path}>
                      {leafName(item.path)}
                    </span>
                    {dir ? (
                      <span className="atlas-scan-warning-path" title={item.path}>
                        {dir}
                      </span>
                    ) : null}
                  </div>
                  <p className="atlas-scan-warning-msg">{summary}</p>
                  {technical ? (
                    <details className="atlas-scan-warning-details">
                      <summary>{t('notice.technicalDetails')}</summary>
                      <pre lang="en">{technical}</pre>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
