'use client';

import type { ReactNode, RefObject } from 'react';
import { useLayoutEffect } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import type { ReviewTelemetryPlacement, UiSession } from '../../shared/ipc.js';
import type { PlayerViewControls } from '../hooks/usePlayerView.js';
import { usePlayerView } from '../hooks/usePlayerView.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { ReviewMapMode } from '../lib/layout.js';
import { PlayerStage } from './PlayerStage.js';
import { TimelinePanel } from './TimelinePanel.js';
import { TransportBar } from './TransportBar.js';

export interface PlayerPaneProps {
  session: UiSession;
  mapMode: ReviewMapMode;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  initialSeekSec?: number;
  referencePoint?: LatLon | null;
  highlightRange?: TimelineInitialRange | null;
  showTelemetry?: boolean;
  telemetryPlacement?: ReviewTelemetryPlacement;
  cameraViewEnabled?: boolean;
  onToggleCameraView?: () => void;
  notice: ReactNode;
  dispatch: (action: HotkeyAction) => void;
  controlsRef: RefObject<PlayerViewControls | null>;
}

export function PlayerPane({
  session,
  mapMode,
  settings,
  onSettingsChange,
  initialSeekSec,
  referencePoint,
  highlightRange,
  showTelemetry,
  telemetryPlacement,
  cameraViewEnabled,
  onToggleCameraView,
  notice,
  dispatch,
  controlsRef,
}: PlayerPaneProps) {
  const view = usePlayerView({
    session,
    mapMode,
    settings,
    onSettingsChange,
    initialSeekSec,
    referencePoint,
    highlightRange,
    showTelemetry,
    telemetryPlacement,
    cameraViewEnabled,
    onToggleCameraView,
  });

  useLayoutEffect(() => {
    controlsRef.current = view.controls;
    return () => {
      if (controlsRef.current === view.controls) {
        controlsRef.current = null;
      }
    };
  });

  return (
    <div className="explorer-player" style={view.mainStyle}>
      <PlayerStage {...view.stageProps} notice={notice} />
      <TransportBar dispatch={dispatch} {...view.transport} />
      <TimelinePanel {...view.timeline} />
    </div>
  );
}
