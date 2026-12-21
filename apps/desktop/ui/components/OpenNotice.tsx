'use client';

import { useTranslation } from '../lib/i18n.js';
import type { PickState } from '../lib/pickstate.js';
import { prepareNoticeText, preparePercent } from '../lib/preparetext.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import { ProgressBar } from './ProgressBar.js';

interface OpenNoticeProps {
  state: PickState;
  onDismiss?: () => void;
}

export function OpenNotice({ state, onDismiss }: OpenNoticeProps) {
  const t = useTranslation();
  switch (state.kind) {
    case 'preparing':
      return (
        <div className="prepare-status">
          <div className="prepare-status-row">
            <span className="prepare-status-dot" aria-hidden="true" />
            <span className="prepare-status-label" role="status" aria-live="polite">
              {prepareNoticeText(state.progress, t)}
            </span>
          </div>
          <ProgressBar label={t('openNotice.preparationProgress')} percent={preparePercent(state.progress)} />
        </div>
      );
    case 'canceled':
      return (
        <Notice tone="info" onDismiss={onDismiss}>
          {t('openNotice.noRecordingPicked')}
        </Notice>
      );
    case 'error':
      return (
        <ErrorNotice
          error={state.error}
          lead={t('openNotice.couldNotOpenTheRecording')}
          onDismiss={onDismiss}
        />
      );
    default:
      return null;
  }
}
