'use client';

import { useEffect, useRef, useState } from 'react';
import { House } from 'lucide-react';
import { appBridge, tryAppBridge } from '../lib/backend.js';
import { useTranslation } from '../lib/i18n.js';
import type { ReplayBuildingControls } from '../lib/replaybuildings.js';
import { InlineStatus } from './InlineStatus.js';

type BuildingStatus = 'off' | 'loading' | 'visible' | 'empty' | 'area' | 'unavailable';

export function ReplayBuildings({ controls, onCredit }: {
  controls: ReplayBuildingControls;
  onCredit: (controls: ReplayBuildingControls | null) => void;
}) {
  const t = useTranslation();
  const pending = useRef<string | null>(null);
  const [status, setStatus] = useState<BuildingStatus>('off');
  const on = status === 'loading' || status === 'visible' || status === 'empty';

  function cancel() {
    const id = pending.current;
    pending.current = null;
    if (id) void tryAppBridge()?.cancelReplayBuildings(id).catch(() => {});
  }

  useEffect(() => cancel, []);

  async function toggle() {
    if (on) {
      cancel();
      controls.display(null);
      onCredit(null);
      setStatus('off');
      return;
    }
    if (!controls.bounds) {
      setStatus('area');
      return;
    }
    const id = window.crypto.randomUUID();
    pending.current = id;
    setStatus('loading');
    try {
      const result = await appBridge().loadReplayBuildings(id, controls.bounds);
      if (pending.current !== id) return;
      if (!result.ok) setStatus(result.reason);
      else if (result.data.features.length === 0 && result.trees.length === 0) setStatus('empty');
      else {
        controls.display(result.data, result.trees);
        onCredit(controls);
        setStatus('visible');
      }
    } catch {
      if (pending.current === id) setStatus('unavailable');
    } finally {
      if (pending.current === id) pending.current = null;
    }
  }

  return (
    <>
      <button
        type="button"
        className="replay-buildings"
        aria-label={t('replay.buildings')}
        aria-pressed={on}
        title={t('replay.buildingsRequest')}
        onClick={() => void toggle()}
      >
        <House size={15} aria-hidden="true" />
      </button>
      {status === 'loading' ? <InlineStatus label={t('replay.buildingsLoading')} /> : null}
      {status === 'empty' ? <span role="status">{t('replay.buildingsEmpty')}</span> : null}
      {status === 'area' ? <span role="status">{t('replay.buildingsArea')}</span> : null}
      {status === 'unavailable' ? <span role="status">{t('replay.buildingsUnavailable')}</span> : null}
    </>
  );
}
