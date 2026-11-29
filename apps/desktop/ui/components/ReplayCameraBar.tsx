'use client';

import { useState } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { ReplayCameraControls, ReplayCameraMode } from '../lib/replaycamera.js';
import { useTranslation } from '../lib/i18n.js';

export function ReplayCameraBar({ camera }: { camera: ReplayCameraControls }) {
  const t = useTranslation();
  const [mode, setMode] = useState<ReplayCameraMode>('overview');
  function select(next: ReplayCameraMode) {
    camera.select(next);
    setMode(next);
  }

  return (
    <>
      <div className="replay-dimensions" role="group" aria-label={t('replay.cameraMode')}>
        <button type="button" aria-pressed={mode === 'overview'} onClick={() => select('overview')}>
          {t('settings.overview')}
        </button>
        <button type="button" aria-pressed={mode === 'follow'} onClick={() => select('follow')}>
          {t('settings.follow')}
        </button>
      </div>
      <details className="replay-camera-adjustments">
        <summary aria-label={t('replay.adjustCamera')} title={t('replay.adjustCamera')}>
          <SlidersHorizontal size={14} aria-hidden="true" />
        </summary>
        <div className="replay-camera-actions">
          <button type="button" onClick={() => camera.adjust('bearing', -1)}>{t('replay.orbitLeft')}</button>
          <button type="button" onClick={() => camera.adjust('bearing', 1)}>{t('replay.orbitRight')}</button>
          <button type="button" onClick={() => camera.adjust('pitch', -1)}>{t('replay.tiltDown')}</button>
          <button type="button" onClick={() => camera.adjust('pitch', 1)}>{t('replay.tiltUp')}</button>
          <button type="button" onClick={() => camera.adjust('zoom', -1)}>{t('replay.zoomOut')}</button>
          <button type="button" onClick={() => camera.adjust('zoom', 1)}>{t('replay.zoomIn')}</button>
        </div>
      </details>
      <div className="replay-dimensions">
        <button type="button" onClick={camera.reset} aria-label={t('replay.resetCamera')} title={t('replay.resetCamera')}>
          <RotateCcw size={14} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}
