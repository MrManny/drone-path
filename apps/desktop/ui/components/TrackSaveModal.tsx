'use client';

import { Check, Folder } from 'lucide-react';

import { useTranslation } from '../lib/i18n.js';

import type { TrackSavePhase } from '../lib/tracksave.js';
import { trackPhaseText } from '../lib/tracksave.js';
import { DialogShell } from './DialogShell.js';
import { ErrorNotice } from './ErrorNotice.js';
import { ProgressBar } from './ProgressBar.js';

export interface TrackSaveModalProps {
  phase: TrackSavePhase;
  dismissible: boolean;
  onReveal: () => void;
  onClose: () => void;
}

export function TrackSaveModal({
  phase,
  dismissible,
  onReveal,
  onClose,
}: TrackSaveModalProps) {
  const t = useTranslation();

  return (
    <DialogShell
      title={t('trackSaveModal.exportTelemetry')}
      onClose={onClose}
      closeOnBackdrop={dismissible}
      blockedReason={dismissible ? undefined : t('trackSaveModal.busyClose')}
      focusKey={phase.kind}
    >
      <div>
        {phase.kind === 'done' && phase.error ? <ErrorNotice error={phase.error} /> : null}

        <div className={phase.kind === 'done' ? 'dialog-status-row' : undefined}>
          {phase.kind === 'done' ? (
            <span className="dialog-status-badge" aria-hidden="true">
              <Check size={18} />
            </span>
          ) : null}
          <div className={phase.kind === 'done' ? 'dialog-status-copy' : undefined}>
            {phase.kind === 'saving' ? (
              <ProgressBar label={t('trackSaveModal.telemetryExportProgress')} percent={null} />
            ) : null}
            <p
              className={phase.kind === 'done' ? 'phase-status dialog-status-heading' : 'phase-status'}
              role="status"
            >
              {trackPhaseText(phase, t)}
            </p>
            {phase.kind === 'done' ? (
              <p className="dialog-status-desc">{t('trackSaveModal.savedToFolder')}</p>
            ) : null}
          </div>
        </div>

        {phase.kind === 'done' ? (
          <p className="export-path dialog-path-box" title={phase.path}>
            {phase.path}
          </p>
        ) : null}

        {phase.kind === 'error' ? <ErrorNotice error={phase.error} /> : null}

        {phase.kind === 'saving' || phase.kind === 'done' ? (
          <div className="dialog-actions">
            {phase.kind === 'done' ? (
              <button type="button" onClick={onClose}>
                {t('dialogClose.close')}
              </button>
            ) : null}
            <button
              type="button"
              className="dialog-primary"
              data-phase-focus
              disabled={phase.kind === 'saving'}
              onClick={onReveal}
            >
              <Folder size={16} aria-hidden="true" />
              {t('trackSaveModal.revealInFolder')}
            </button>
          </div>
        ) : null}
      </div>
    </DialogShell>
  );
}
