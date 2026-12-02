'use client';

import { useTranslation } from '../lib/i18n.js';
import type { CSSProperties } from 'react';
import { useMemo } from 'react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveClipDto, UiSession } from '../../shared/ipc.js';
import type { RenderConfig } from 'drone-path-engine/config';
import { useArchiveClipPreview } from '../hooks/useArchiveClipPreview.js';
import { useSceneIsland } from '../hooks/useSceneIsland.js';
import { archiveClipScene, examplePreviewScene, restyleSession } from '../lib/restylemeta.js';
import 'leaflet/dist/leaflet.css';

interface ExportPreviewProps {
  session?: UiSession | null;
  previewSession?: UiSession | null;
  clip?: ArchiveClipDto | null;
  config: RenderConfig;
  size: { width: number; height: number };
  frame: number;
  /** Shows the map-only rule at the decision point (the form phase), once per flow. */
  note?: boolean;
}

export function ExportPreview({
  session,
  previewSession,
  clip,
  config,
  size,
  frame,
  note = false,
}: ExportPreviewProps) {
  const t = useTranslation();
  const { width, height } = size;
  const ownPreviewSession = useArchiveClipPreview(
    clip,
    config,
    previewSession === undefined && !session,
  );
  const activeSession = session ?? (previewSession !== undefined ? previewSession : ownPreviewSession);
  const data = useMemo(() => {
    if (activeSession) return restyleSession(activeSession, config, { width, height });
    if (clip) return archiveClipScene(clip, config, { width, height });
    return examplePreviewScene(config, { width, height });
  }, [activeSession, clip, config, width, height]);
  const hostRef = useSceneIsland({ data, frame });

  return (
    <div className="export-preview">
      <div className="export-preview-head">
        <h3 className="preview-title">{t('exportPreview.outputPreview')}</h3>
        <span className="readout">{`${width}×${height}`}</span>
      </div>
      {clip ? (
        <p className="export-preview-target hint" title={clip.path}>
          {leafName(clip.path)}
        </p>
      ) : null}
      <div
        className="export-preview-frame"
        style={
          {
            aspectRatio: `${width} / ${height}`,
            '--export-preview-cap': `calc(300px * ${width} / ${height})`,
          } as CSSProperties
        }
      >
        <div className="scene-host" style={{ isolation: 'isolate' }} ref={hostRef} />
      </div>
      {note ? (
        <p className="export-preview-note">{t('exportPreview.mapOnly')}</p>
      ) : null}
    </div>
  );
}
