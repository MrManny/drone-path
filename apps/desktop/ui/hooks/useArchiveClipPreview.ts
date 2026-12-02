'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { settingsPatchOf } from 'drone-path-engine/config';
import type { RenderConfig } from 'drone-path-engine/config';
import type { ArchiveClipDto, UiSession } from '../../shared/ipc.js';
import { tryAppBridge } from '../lib/backend.js';
import { useMountedRef } from './useMountedRef.js';

interface ClipPreviewEntry {
  path: string;
  session: UiSession;
}

/** Loads telemetry-backed preview session data for an archive clip without replacing the active player session. */
export function useArchiveClipPreview(
  clip: ArchiveClipDto | null | undefined,
  config: RenderConfig,
  enabled = true,
): UiSession | null {
  const mountedRef = useMountedRef();
  const [loaded, setLoaded] = useState<ClipPreviewEntry | null>(null);
  const configRef = useRef(config);
  useLayoutEffect(() => {
    configRef.current = config;
  });

  const clipPath = enabled && clip ? clip.path : null;

  useEffect(() => {
    if (!clipPath) return;
    const bridge = tryAppBridge();
    if (!bridge || typeof bridge.previewArchiveClip !== 'function') return;
    let cancelled = false;
    void bridge
      .previewArchiveClip({
        path: clipPath,
        settings: settingsPatchOf(configRef.current),
      })
      .then((session) => {
        if (!cancelled && mountedRef.current && session) {
          setLoaded({ path: clipPath, session });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [clipPath, mountedRef]);

  return clipPath && loaded?.path === clipPath ? loaded.session : null;
}
