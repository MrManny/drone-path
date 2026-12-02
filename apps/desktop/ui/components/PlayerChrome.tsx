'use client';

import { useCallback } from 'react';

import type { RenderConfig } from 'drone-path-engine/config';
import type { UiSession } from '../../shared/ipc.js';
import type { Dialogs } from '../hooks/useDialogs.js';
import { usePlayerView } from '../hooks/usePlayerView.js';
import type { PickState } from '../lib/pickstate.js';
import { OpenNotice } from './OpenNotice.js';
import { PlayerStage } from './PlayerStage.js';
import { WorkspaceShell } from './WorkspaceShell.js';

export interface PlayerChromeProps {
  session: UiSession;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  onOpen: () => void;
  onOpenFolder?: () => void;
  onHelp: () => void;
  onExit: () => void;
  dialogs: Dialogs;
  openState?: PickState;
  onDismissOpenState?: () => void;
  initialSeekSec?: number;
  onExportVideo?: () => void;
  onExportTelemetry?: () => void;
}

const IDLE_OPEN: PickState = { kind: 'idle' };

export function PlayerChrome({
  session,
  settings,
  onSettingsChange,
  onOpen,
  onOpenFolder,
  onHelp,
  onExit,
  dialogs,
  openState = IDLE_OPEN,
  onDismissOpenState,
  initialSeekSec,
  onExportVideo,
  onExportTelemetry,
}: PlayerChromeProps) {
  const { dispatchDialog } = dialogs;
  const openMapAppearance = useCallback(() => {
    dispatchDialog({ type: 'openMapAppearance' });
  }, [dispatchDialog]);

  const view = usePlayerView({
    session,
    settings,
    onSettingsChange,
    initialSeekSec,
    onOpenMapAppearance: openMapAppearance,
  });

  const opening = openState.kind === 'preparing';
  const openNotice =
    openState.kind === 'preparing' || openState.kind === 'error' ? (
      <OpenNotice state={openState} onDismiss={onDismissOpenState} />
    ) : null;

  return (
    <WorkspaceShell
      hasRecording
      opening={opening}
      durationSec={session.durationSec}
      dialogs={dialogs}
      onOpen={onOpen}
      onOpenFolder={onOpenFolder}
      onHelp={onHelp}
      onExit={onExit}
      extraActions={{
        exportVideo: onExportVideo ?? (() => dispatchDialog({ type: 'openExport' })),
        exportTelemetry: () => onExportTelemetry?.(),
        swap: view.controls.swap,
      }}
      hotkeyHandlers={view.hotkeyHandlers}
      hotkeyTiming={view.hotkeyTiming}
      mainStyle={view.mainStyle}
      stage={<PlayerStage {...view.stageProps} notice={openNotice} />}
      transport={view.transport}
      timeline={view.timeline}
    />
  );
}
