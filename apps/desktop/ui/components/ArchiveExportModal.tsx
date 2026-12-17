'use client';

import { useEffect, useId, useState } from 'react';

import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import { ARCHIVE_EXPORT_FORMATS } from '../../shared/ipc.js';
import type { ArchiveExportFormat } from '../lib/backend.js';
import { appBridge } from '../lib/backend.js';
import { useReplaceConfirm } from '../hooks/useReplaceConfirm.js';
import { useTranslation } from '../lib/i18n.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { DialogShell } from './DialogShell.js';
import { ErrorNotice } from './ErrorNotice.js';
import { ExportDoneActions } from './ExportDoneActions.js';
import { ExportRunning } from './ExportRunning.js';

export type ArchiveExportScope = 'all' | 'filtered' | 'flight';

export interface ArchiveExportModalProps {
  flightIds?: string[];
  clipPaths?: string[];
  scope?: ArchiveExportScope;
  scopeLabel?: string;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}

const DEFAULT_REDACT_METERS = 500;

function formatFromPath(filePath: string, fallback: ArchiveExportFormat): ArchiveExportFormat {
  const match = /\.([^.\\/]+)$/.exec(filePath);
  const ext = match ? match[1].toLowerCase() : '';
  return ARCHIVE_EXPORT_FORMATS.find((candidate) => candidate === ext) ?? fallback;
}

export function ArchiveExportModal({
  flightIds,
  clipPaths,
  scope,
  scopeLabel,
  onClose,
  onBusyChange,
}: ArchiveExportModalProps) {
  const effectiveScope: ArchiveExportScope =
    scope ?? (flightIds !== undefined || clipPaths !== undefined ? 'filtered' : 'all');
  const t = useTranslation();
  const baseId = useId();
  const formatId = `${baseId}-format`;
  const redactInputId = `${baseId}-redact-m`;
  const redactHelpId = `${baseId}-redact-help`;
  const gazeHelpId = `${baseId}-gaze-help`;

  const [format, setFormat] = useState<ArchiveExportFormat>('gpx');
  const [redactEnabled, setRedactEnabled] = useState(false);
  const [redactInput, setRedactInput] = useState(String(DEFAULT_REDACT_METERS));
  const [includeGaze, setIncludeGaze] = useState(true);
  const [offline, setOffline] = useState(false);
  const [phase, setPhase] = useState<'form' | 'exporting' | 'done'>('form');
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [error, setError] = useState<StructuredError | null>(null);
  const { promptPath: replacePromptPath, confirmReplace, answerReplace } = useReplaceConfirm();

  const parsedRedact = Number(redactInput);
  const redactValid =
    !redactEnabled || (Number.isFinite(parsedRedact) && parsedRedact > 0);

  const formatLabels: Record<ArchiveExportFormat, string> = {
    gpx: t('archiveExportModal.formatGpx'),
    geojson: t('archiveExportModal.formatGeojson'),
    kml: t('archiveExportModal.formatKml'),
    kmz: t('archiveExportModal.formatKmz'),
    html: t('archiveExportModal.formatHtml'),
  };

  async function handleStartExport(): Promise<void> {
    if (!redactValid || phase === 'exporting') return;
    setError(null);
    try {
      const bridge = appBridge();
      const pick = await bridge.pickArchiveExportOutput(format);
      if (!pick.ok) {
        if (!pick.canceled) setError(fromIpcFailure(pick));
        return;
      }
      if (pick.exists && !(await confirmReplace(pick.path))) {
        return;
      }

      const targetFormat = formatFromPath(pick.path, format);
      setPhase('exporting');
      const result = await bridge.exportArchive({
        outPath: pick.path,
        format: targetFormat,
        ...(flightIds !== undefined ? { flightIds } : {}),
        ...(clipPaths !== undefined ? { clipPaths } : {}),
        ...(redactEnabled ? { redactLaunchM: parsedRedact } : {}),
        ...(targetFormat === 'html'
          ? { includeGaze: includeGaze && !redactEnabled, offline }
          : {}),
      });
      if (!result.ok) {
        setError(fromIpcFailure(result));
        setPhase('form');
        return;
      }
      setExportedPath(pick.path);
      setPhase('done');
    } catch (e) {
      setError(classifyError(e));
      setPhase('form');
    }
  }

  async function handleReveal(): Promise<void> {
    if (!exportedPath) return;
    setError(null);
    try {
      const result = await appBridge().revealExportOutput({ out: exportedPath });
      if (!result.ok) setError(fromIpcFailure(result));
    } catch (e) {
      setError(classifyError(e));
    }
  }

  const busy = phase === 'exporting';
  const phaseText =
    phase === 'exporting'
      ? t('archiveExportModal.exporting')
      : phase === 'done'
        ? t('archiveExportModal.finished')
        : '';

  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  const scopeSubtitle =
    effectiveScope === 'flight'
      ? scopeLabel
        ? t('archiveExportModal.selectedFlightNamedNote', { name: scopeLabel })
        : t('archiveExportModal.selectedFlightNote')
      : effectiveScope === 'filtered'
        ? t('archiveExportModal.filteredNote')
        : t('archiveExportModal.allArchiveNote');

  return (
    <>
      <DialogShell
        title={
          effectiveScope === 'flight'
            ? t('archiveExportModal.flightTitle')
            : t('archiveExportModal.title')
        }
        subtitle={scopeSubtitle}
        panelClass="archive-export-panel"
        onClose={onClose}
        closeOnBackdrop={!busy}
        blockedReason={busy ? t('archiveExportModal.busyClose') : undefined}
        focusKey={phase}
      >
        <div>
          <p className="phase-status" role="status">
            {phaseText}
          </p>
          {phase === 'form' ? (
            <div className="archive-export-options">
              <div className="settings-field-stack">
                <label className="settings-sublabel" htmlFor={formatId}>
                  {t('archiveExportModal.format')}
                </label>
                <select
                  id={formatId}
                  className="settings-full-select"
                  value={format}
                  onChange={(event) => setFormat(event.target.value as ArchiveExportFormat)}
                >
                  {ARCHIVE_EXPORT_FORMATS.map((value) => (
                    <option key={value} value={value}>
                      {formatLabels[value]}
                    </option>
                  ))}
                </select>
              </div>

              <fieldset className="settings-group">
                <legend>{t('archiveExportModal.privacyAndMap')}</legend>
                <div className="export-option-block">
                  <label className="settings-row toggle-row export-option-check">
                    <input
                      type="checkbox"
                      checked={redactEnabled}
                      aria-describedby={redactHelpId}
                      onChange={(event) => setRedactEnabled(event.target.checked)}
                    />
                    <span className="export-option-label">{t('archiveExportModal.redactLaunch')}</span>
                  </label>
                  <p id={redactHelpId} className="export-option-desc">
                    {format === 'html'
                      ? t('archiveExportModal.redactLaunchHelpHtml')
                      : t('archiveExportModal.redactLaunchHelp')}
                  </p>
                  {redactEnabled ? (
                    <div className="export-option-nested">
                      <label className="export-nested-label" htmlFor={redactInputId}>
                        {t('archiveExportModal.redactRadius')}
                      </label>
                      <div className="export-nested-input-row">
                        <div className="export-nested-input-inline">
                          <input
                            id={redactInputId}
                            type="number"
                            min={1}
                            step={50}
                            aria-invalid={!redactValid}
                            value={redactInput}
                            onChange={(event) => setRedactInput(event.target.value)}
                          />
                          <span className="field-unit">{t('archiveExportModal.metersUnit')}</span>
                        </div>
                        {!redactValid ? (
                          <span className="field-message">
                            {t('field.mustBe', { rule: t('archiveExportModal.positiveMeters') })}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>

                {format === 'html' ? (
                  <>
                    <div className="export-option-block">
                      <label className="settings-row toggle-row export-option-check">
                        <input
                          type="checkbox"
                          disabled={redactEnabled}
                          checked={includeGaze && !redactEnabled}
                          aria-describedby={gazeHelpId}
                          onChange={(event) => setIncludeGaze(event.target.checked)}
                        />
                        <span className="export-option-label">{t('archiveExportModal.includeGaze')}</span>
                      </label>
                      <p id={gazeHelpId} className="export-option-desc">
                        {redactEnabled
                          ? t('archiveExportModal.includeGazeRedactedReason')
                          : t('archiveExportModal.includeGazeHelp')}
                      </p>
                    </div>
                    <div className="export-option-block">
                      <label className="settings-row toggle-row export-option-check">
                        <input
                          type="checkbox"
                          checked={offline}
                          onChange={(event) => setOffline(event.target.checked)}
                        />
                        <span className="export-option-label">{t('archiveExportModal.offlineMap')}</span>
                      </label>
                      <p className="export-option-desc">{t('archiveExportModal.offlineMapHelp')}</p>
                    </div>
                  </>
                ) : null}
              </fieldset>
            </div>
          ) : null}
          {phase === 'exporting' ? <ExportRunning fraction={null} error={error} /> : null}
          {phase !== 'exporting' && error ? <ErrorNotice error={error} /> : null}
          {phase === 'done' && exportedPath ? (
            <p className="export-path dialog-path-box" title={exportedPath}>
              {exportedPath}
            </p>
          ) : null}
        </div>
        <div className="dialog-actions">
          {phase === 'form' ? (
            <>
              <button type="button" className="dialog-ghost" onClick={onClose}>
                {t('archiveExportModal.cancel')}
              </button>
              <button
                type="button"
                className="dialog-primary"
                data-phase-focus
                disabled={!redactValid}
                onClick={() => void handleStartExport()}
              >
                {t('archiveExportModal.startExport')}
              </button>
            </>
          ) : null}
          {phase === 'done' && exportedPath ? (
            <ExportDoneActions onReveal={() => void handleReveal()} />
          ) : null}
        </div>
      </DialogShell>
      {replacePromptPath ? (
        <ConfirmDialog
          title={t('confirmReplace.title')}
          message={t('confirmReplace.message')}
          detailPath={replacePromptPath}
          confirmLabel={t('confirmReplace.action')}
          cancelLabel={t('archiveExportModal.cancel')}
          confirmTone="danger"
          onConfirm={() => answerReplace(true)}
          onCancel={() => answerReplace(false)}
        />
      ) : null}
    </>
  );
}
