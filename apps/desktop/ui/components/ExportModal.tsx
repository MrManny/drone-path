'use client';

import { useMemo, useState } from 'react';

import { zonedTimeMs } from 'drone-path-archive/camera-time';
import type { EncodeSettings, RenderConfig } from 'drone-path-engine/config';
import type { ArchiveClipDto, UiSession } from '../../shared/ipc.js';
import type { ExportAck } from '../lib/backend.js';
import { canceledSentence } from '../lib/errortext.js';
import { EXAMPLE_FRAMES } from '../lib/exampleflight.js';
import type { ExportFlowDeps } from '../lib/exportflow.js';
import type { ExportEvent, ExportState } from '../lib/exportstate.js';
import {
  captureFraction,
  exportPhaseText,
  exportStatusText,
  previewFrame,
} from '../lib/exportstate.js';
import { formatTime } from '../lib/frametime.js';
import { useArchiveClipPreview } from '../hooks/useArchiveClipPreview.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import { archivePreviewFrames } from '../lib/restylemeta.js';
import { ConfirmReplaceDialog } from './ConfirmReplaceDialog.js';
import { DialogShell } from './DialogShell.js';
import { ExportDone } from './ExportDone.js';
import { ExportDoneActions } from './ExportDoneActions.js';
import { ExportForm } from './ExportForm.js';
import { ExportPreview } from './ExportPreview.js';
import { ExportRunning } from './ExportRunning.js';

export interface ExportModalProps {
  session?: UiSession | null;
  clip?: ArchiveClipDto | null;
  settings: RenderConfig;
  state: ExportState;
  dismissible: boolean;
  replacePromptPath?: string | null;
  onAnswerReplace?: (confirmed: boolean) => void;
  onDispatch: (event: ExportEvent) => void;
  onStart: () => void;
  onCancel: () => void;
  onRunDone: (call: (deps: ExportFlowDeps) => Promise<ExportAck>) => void;
  onEncoderChange: (patch: Partial<EncodeSettings>) => void;
  onClose: () => void;
}

export function ExportModal({
  session,
  clip,
  settings,
  state,
  dismissible,
  replacePromptPath = null,
  onAnswerReplace,
  onDispatch,
  onStart,
  onCancel,
  onRunDone,
  onEncoderChange,
  onClose,
}: ExportModalProps) {
  const t = useTranslation();
  const locale = useLocale();
  const previewSession = useArchiveClipPreview(clip, settings);
  const frames =
    previewSession?.video.frames ??
    (clip ? archivePreviewFrames(clip) : (session?.video.frames ?? EXAMPLE_FRAMES));
  const { phase, form, result, error, notice, canceling } = state;
  const [invalidDimensions, setInvalidDimensions] = useState({ width: false, height: false });

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }),
    [locale],
  );
  const recordingDate = clip?.cameraCreationTime ?? session?.recordingDate ?? null;
  const durationSec = clip?.video?.durationSec ?? session?.durationSec ?? null;
  const recordingTime = recordingDate ? zonedTimeMs(recordingDate) : NaN;
  const subtitle =
    durationSec !== null && Number.isFinite(durationSec)
      ? Number.isFinite(recordingTime)
        ? t('workspaceHeader.recordingDateDuration', {
            date: dateFormat.format(recordingTime),
            duration: formatTime(durationSec),
          })
        : t('workspaceHeader.recordingDuration', { duration: formatTime(durationSec) })
      : undefined;

  const previewConfig = state.request?.config ?? settings;
  const codecLabel = settings.codec === 'h265' ? 'H.265' : 'H.264';

  const changeEncoder = (patch: Partial<EncodeSettings>): void => {
    onDispatch({ type: 'clearError' });
    onEncoderChange(patch);
  };

  return (
    <>
      <DialogShell
        title={t('exportModal.exportVideo')}
        subtitle={subtitle}
        headerNote={
          phase === 'form' ? (
            <p className="export-header-note">{t('exportPreview.mapOnly')}</p>
          ) : undefined
        }
        panelClass="export-panel"
        onClose={onClose}
        closeOnBackdrop={dismissible}
        blockedReason={dismissible ? undefined : t('exportModal.busyClose')}
        focusKey={phase}
      >
        <div className="export-body">
          <ExportPreview
            session={session}
            previewSession={previewSession}
            clip={clip}
            config={previewConfig}
            size={{ width: form.width, height: form.height }}
            frame={previewFrame(frames)}
            note={false}
            summary={phase !== 'form'}
          />
          <div className="export-phase">
            <p className="phase-status" aria-hidden="true">
              {exportPhaseText(state, t)}
            </p>
            <span className="sr-only" role="status">
              {exportStatusText(state, t)}
            </span>
            {phase === 'form' ? (
              <ExportForm
                form={form}
                encode={{ codec: settings.codec, quality: settings.quality, preset: settings.preset }}
                error={error}
                notice={notice ? canceledSentence(t) : null}
                dispatch={onDispatch}
                onEncoderChange={changeEncoder}
                onDimensionInvalidChange={(dimension, invalid) =>
                  setInvalidDimensions((current) => ({ ...current, [dimension]: invalid }))
                }
              />
            ) : null}

            {phase === 'running' ? (
              <ExportRunning fraction={captureFraction(state.capture)} error={error} />
            ) : null}

            {phase === 'done' && result ? <ExportDone result={result} error={error} /> : null}
          </div>
        </div>
        <div
          className={
            phase === 'form'
              ? 'dialog-actions dialog-actions-split export-dialog-actions'
              : 'dialog-actions'
          }
        >
          {phase === 'form' ? (
            <>
              <div className="export-output-meta export-footer-summary">
                <span className="readout">{`${form.width}×${form.height}`}</span>
                <span className="readout" aria-hidden="true"> · </span>
                <span className="readout">{codecLabel}</span>
              </div>
              <div className="export-footer-buttons">
                <button type="button" className="dialog-ghost" onClick={onClose}>
                  {t('exportModal.cancel')}
                </button>
                <button
                  type="button"
                  className="dialog-primary"
                  data-phase-focus
                  disabled={invalidDimensions.width || invalidDimensions.height}
                  onClick={onStart}
                >
                  {t('exportModal.startExport')}
                </button>
              </div>
            </>
          ) : null}
          {phase === 'running' ? (
            <button
              type="button"
              data-phase-focus
              disabled={canceling}
              onClick={onCancel}
            >
              {t('exportModal.cancelExport')}
            </button>
          ) : null}
          {phase === 'done' && result ? (
            <ExportDoneActions
              onReveal={() => onRunDone((deps) => deps.revealExportOutput({ out: result.out }))}
            >
              <button
                type="button"
                onClick={() => onRunDone((deps) => deps.openExportOutput({ out: result.out }))}
              >
                {t('exportModal.openVideo')}
              </button>
            </ExportDoneActions>
          ) : null}
        </div>
      </DialogShell>
      {replacePromptPath && onAnswerReplace ? (
        <ConfirmReplaceDialog path={replacePromptPath} onAnswer={onAnswerReplace} />
      ) : null}
    </>
  );
}
