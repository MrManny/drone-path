'use client';

import { useTranslation } from '../lib/i18n.js';
import { useMemo } from 'react';

import type { UiSession } from '../../shared/ipc.js';
import { HEADING_FORMAT_VALUES, appearanceOf, hasAltitude } from 'drone-path-engine/config';
import type { ConfigOverrides, RenderConfig } from 'drone-path-engine/config';
import { restyleSceneData } from 'drone-path-engine/restyle';
import type { HudChipId } from '../lib/chipreadouts.js';
import { chipReadoutsAt } from '../lib/chipreadouts.js';
import { previewFrame } from '../lib/exportstate.js';
import { getExampleFlight } from '../lib/exampleflight.js';
import { defaultAppearance, headingFormatLabels, patchConfig, setHudChip } from '../lib/settings.js';
import { restyleSession } from '../lib/restylemeta.js';
import { CameraControls } from './CameraControls.js';
import { DialogShell } from './DialogShell.js';
import { HudChips } from './HudChips.js';
import { MapAppearancePreview } from './MapAppearancePreview.js';
import { MapStyleTiles } from './MapStyleTiles.js';
import { Notice } from './Notice.js';
import { TrailColorSwatches } from './TrailColorSwatches.js';

const PREVIEW_SIZE = { width: 1280, height: 720 };

interface MapAppearanceModalProps {
  /** Without a recording the preview draws the bundled example flight. */
  session: UiSession | null;
  config: RenderConfig;
  onChange: (config: RenderConfig) => void;
  onClose: () => void;
}

/** Map appearance as a modal around a live preview: every change shows in
    the preview at once and applies to the map and future exports. */
export function MapAppearanceModal({ session, config, onChange, onClose }: MapAppearanceModalProps) {
  const t = useTranslation();
  const hasSessionScene = session !== null && session.scene !== null;
  const example = hasSessionScene ? null : getExampleFlight();

  const appearance = useMemo(() => appearanceOf(config), [config]);

  const preview = useMemo(() => {
    const data = example
      ? restyleSceneData(example.baseScene, appearance, example.meta, PREVIEW_SIZE)
      : restyleSession(session!, config, PREVIEW_SIZE);
    // The chips over the preview stand in for the export frame's HUD pills,
    // so the renderer draws none of its own; the real HUD flags stay on the
    // data because the marker arrow follows the heading setting (#283).
    return { ...data, hudPills: false };
  }, [session, example, appearance, config]);

  const frames = example ? example.frames : session!.video.frames;
  const frame = previewFrame(frames);
  const readouts = chipReadoutsAt(preview, frame);
  const altUnavailable = hasSessionScene && !hasAltitude(session.scene!.alt);
  const formatLabels = headingFormatLabels(t);

  const apply = (patch: ConfigOverrides): boolean => {
    const next = patchConfig(config, patch);
    if (!next) return false;
    onChange(next);
    return true;
  };
  const toggleChip = (chip: HudChipId): void => {
    apply({ hud: setHudChip(config.hud, chip, !config.hud[chip]) });
  };

  return (
    <DialogShell
      title={t('mapAppearanceModal.mapAppearance')}
      subtitle={t('mapAppearanceModal.livePreviewHint')}
      onClose={onClose}
      panelClass="map-appearance-panel"
    >
      <div className="map-appearance-body">
        <div className="map-appearance-main">
          <MapAppearancePreview
            data={preview}
            frame={frame}
            isExample={!hasSessionScene}
            hud={config.hud}
            headingFormat={config.headingFormat}
            readouts={readouts}
            altUnavailable={altUnavailable}
            onToggleChip={toggleChip}
          />
        </div>
        <section className="map-appearance-cards" aria-label={t('mapAppearanceModal.mapAppearance')}>
          <fieldset className="settings-group">
            <legend>{t('mapAppearanceModal.mapLook')}</legend>
            <span className="group-label">{t('mapAppearanceModal.mapStyle')}</span>
            <MapStyleTiles value={config.style} onChange={(style) => apply({ style })} />
            <span className="group-label">{t('mapAppearanceModal.trailColor')}</span>
            <TrailColorSwatches
              value={config.trailColor}
              onChange={(trailColor) => apply({ trailColor })}
            />
          </fieldset>
          <fieldset className="settings-group">
            <legend>{t('mapAppearanceModal.camera')}</legend>
            <CameraControls
              view={config.view}
              zoom={config.zoom}
              framePadding={config.zoomOut}
              resolvedZoom={preview.zoom}
              style={config.style}
              onChange={apply}
            />
          </fieldset>
          <fieldset className="settings-group">
            <legend>{t('mapAppearanceModal.onFrameReadouts')}</legend>
            <HudChips
              hud={config.hud}
              headingFormat={config.headingFormat}
              readouts={readouts}
              altUnavailable={altUnavailable}
              onToggle={toggleChip}
            />
            {config.hud.heading ? (
              <div className="heading-format-row">
                <span className="group-label">{t('mapAppearanceModal.headingFormat')}</span>
                <div className="segmented" role="group" aria-label={t('mapAppearanceModal.headingFormat')}>
                  {HEADING_FORMAT_VALUES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="segment"
                      aria-pressed={config.headingFormat === value}
                      onClick={() => apply({ headingFormat: value })}
                    >
                      {formatLabels[value]}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {altUnavailable ? (
              <Notice tone="warning">
                {t('mapAppearanceModal.altitudeUnavailable')}
              </Notice>
            ) : null}
          </fieldset>
        </section>
      </div>
      <div className="dialog-actions">
        <button
          type="button"
          className="dialog-ghost"
          onClick={() => {
            onChange({ ...config, ...defaultAppearance() });
          }}
        >
          {t('mapAppearanceModal.restoreDefaults')}
        </button>
        <button type="button" className="dialog-primary" onClick={onClose}>
          {t('mapAppearanceModal.done')}
        </button>
      </div>
    </DialogShell>
  );
}
