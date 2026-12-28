'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { UiSession } from '../../shared/ipc.js';
import type { WorkspaceMode } from '../components/DesktopTopBar.js';
import type { PickState } from '../lib/pickstate.js';
import type { PlayerViewControls } from './usePlayerView.js';
import type { TimelineInitialRange } from './useTimelineViewport.js';

export type OpenClipHandler = (
  path: string,
  seekSec?: number,
  referencePoint?: LatLon,
  highlightRange?: TimelineInitialRange,
) => void;

export interface StudioRequest {
  tab: 'studio';
  nonce: number;
  loadedId: number;
}

export interface UseWorkspaceModeOptions {
  loaded: { id: number; value: Pick<UiSession, 'filePath' | 'offline'> } | null;
  openState: PickState;
  onOpenClip: OpenClipHandler;
  onReturnToMap: () => void;
  playerControlsRef: RefObject<PlayerViewControls | null>;
}

export interface WorkspaceModeState {
  mode: WorkspaceMode;
  setMode: (mode: WorkspaceMode) => void;
  changeMode: (nextMode: WorkspaceMode) => void;
  returnToAtlas: () => void;
  studioRequest: StudioRequest | null;
  stageRef: RefObject<HTMLDivElement | null>;
  listRef: RefObject<HTMLDivElement | null>;
  openFromArchive: OpenClipHandler;
  openMapStudio: () => void;
  openMapStudioForClip: (clipPath: string) => void;
}

interface ReviewOrigin {
  clip: string | undefined;
  result: string | undefined;
  listTop: number;
  landmarkTop: number;
}

export function useWorkspaceMode({
  loaded,
  openState,
  onOpenClip,
  onReturnToMap,
  playerControlsRef,
}: UseWorkspaceModeOptions): WorkspaceModeState {
  const [mode, setMode] = useState<WorkspaceMode>('atlas');
  const [prevLoadedId, setPrevLoadedId] = useState<number | null>(loaded?.id ?? null);
  const [studioRequest, setStudioRequest] = useState<StudioRequest | null>(null);
  const [pendingStudioClipPath, setPendingStudioClipPath] = useState<string | null>(null);
  const currentLoadedId = loaded?.id ?? null;
  if (currentLoadedId !== prevLoadedId) {
    setPrevLoadedId(currentLoadedId);
    if (currentLoadedId !== null) {
      setMode('player');
      if (pendingStudioClipPath !== null && loaded?.value.filePath === pendingStudioClipPath) {
        setPendingStudioClipPath(null);
        setStudioRequest((prev) => ({
          tab: 'studio',
          nonce: (prev?.nonce ?? 0) + 1,
          loadedId: currentLoadedId,
        }));
      } else {
        setPendingStudioClipPath(null);
        setStudioRequest(null);
      }
    } else if (mode === 'player') {
      setMode('atlas');
      setPendingStudioClipPath(null);
      setStudioRequest(null);
    }
  }
  if (
    pendingStudioClipPath !== null &&
    (openState.kind === 'error' || openState.kind === 'canceled')
  ) {
    setPendingStudioClipPath(null);
  }

  const openMapStudio = useCallback(() => {
    if (loaded === null) return;
    setPendingStudioClipPath(null);
    setMode('player');
    setStudioRequest((prev) => ({
      tab: 'studio',
      nonce: (prev?.nonce ?? 0) + 1,
      loadedId: loaded.id,
    }));
  }, [loaded]);

  const stageRef = useRef<HTMLDivElement>(null);
  const reviewOrigin = useRef<ReviewOrigin | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returning = useRef(false);

  const openFromArchive = useCallback<OpenClipHandler>(
    (...args) => {
      const stage = stageRef.current;
      const origin = document.activeElement instanceof HTMLElement ? document.activeElement.dataset : undefined;
      reviewOrigin.current = {
        clip: origin?.archiveClip,
        result: origin?.pointResult,
        listTop: listRef.current?.scrollTop ?? 0,
        landmarkTop: stage?.querySelector('.atlas-landmark-scroll')?.scrollTop ?? 0,
      };
      setPendingStudioClipPath(null);
      onOpenClip(...args);
    },
    [onOpenClip],
  );

  const openMapStudioForClip = useCallback(
    (clipPath: string) => {
      if (loaded?.value.filePath === clipPath && !loaded.value.offline) {
        openMapStudio();
        return;
      }
      openFromArchive(clipPath);
      setPendingStudioClipPath(clipPath);
    },
    [loaded, openFromArchive, openMapStudio],
  );

  // Restore the Atlas scroll position and focus that the user left for the Player.
  useEffect(() => {
    if (mode !== 'atlas' || !returning.current) return;
    returning.current = false;
    const stage = stageRef.current;
    const origin = reviewOrigin.current;
    reviewOrigin.current = null;
    if (!stage) return;
    if (origin && listRef.current) listRef.current.scrollTop = origin.listTop;
    const landmarkBody = stage.querySelector('.atlas-landmark-scroll');
    if (landmarkBody && origin) landmarkBody.scrollTop = origin.landmarkTop;
    const target = Array.from(stage.querySelectorAll<HTMLElement>('[data-point-result], [data-archive-clip]')).find(
      ({ dataset }) =>
        (origin?.result !== undefined && dataset.pointResult === origin.result) ||
        (origin?.clip !== undefined && dataset.archiveClip === origin.clip),
    );
    (target ?? stage.querySelector<HTMLElement>('.archive-map-canvas'))?.focus({ preventScroll: true });
  }, [mode]);

  const changeMode = useCallback(
    (nextMode: WorkspaceMode) => {
      if (nextMode !== 'player' && mode === 'player') {
        playerControlsRef.current?.pause();
        if (nextMode === 'atlas') {
          returning.current = true;
        }
      }
      setMode(nextMode);
    },
    [mode, playerControlsRef],
  );

  const returnToAtlas = useCallback(() => {
    changeMode('atlas');
    onReturnToMap();
  }, [changeMode, onReturnToMap]);

  return {
    mode,
    setMode,
    changeMode,
    returnToAtlas,
    studioRequest,
    stageRef,
    listRef,
    openFromArchive,
    openMapStudio,
    openMapStudioForClip,
  };
}
