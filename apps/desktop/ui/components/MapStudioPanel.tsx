'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Film,
  FolderOpen,
  Layers,
  Play,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';

import type {
  Codec,
  ConfigOverrides,
  HeadingFormat,
  HudLayout,
  HudPosition,
  MapStyle,
  Quality,
  RenderConfig,
  SettingsPatch,
  ViewMode,
} from 'drone-path-engine/config';
import {
  HEADING_FORMAT_VALUES,
  HUD_POSITION_VALUES,
  hasAltitude,
  SETTINGS_KEYS,
  settingsPatchOf,
} from 'drone-path-engine/config';
import type {
  ArchiveFlightDto,
  BatchRenderRequest,
  MapPresetDto,
  RenderQueueItemDto,
  RenderQueueStateDto,
  SidecarTrackFormat,
  UiSession,
} from '../../shared/ipc.js';
import { SIDECAR_TRACK_FORMATS } from '../../shared/ipc.js';
import { tryAppBridge, tryBridgeMethod } from '../lib/backend.js';
import { chipReadoutsAt, hudReadoutStyle } from '../lib/chipreadouts.js';
import type { HudChipId } from '../lib/chipreadouts.js';
import { describeError } from '../lib/errortext.js';
import { useTranslation } from '../lib/i18n.js';
import { restyleSession } from '../lib/restylemeta.js';
import {
  HUD_SCALE_PRESETS,
  headingFormatLabels,
  hudPositionLabels,
  hudScalePresetLabels,
  patchConfig,
  setHudChip,
  styleLabels,
  viewLabels,
} from '../lib/settings.js';
import { HudChips } from './HudChips.js';
import { NumberField } from './NumberField.js';
import { HudReadoutChip } from './ReviewTelemetryOverlay.js';
import { TrailColorSwatches } from './TrailColorSwatches.js';
import styles from './MapStudioPanel.module.css';

function previewFrame(frames: number): number {
  const maxFrame = Math.max(0, frames - 1);
  return Math.max(0, Math.min(maxFrame, Math.round(maxFrame / 2)));
}

export interface MapStudioPanelProps {
  session: UiSession;
  flight?: ArchiveFlightDto | null;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
}

const SIZE_PRESETS = [
  { id: '1080x1080', width: 1080, height: 1080, label: '1080 × 1080' },
  { id: '768x768', width: 768, height: 768, label: '768 × 768' },
  { id: '1920x1080', width: 1920, height: 1080, label: '1920 × 1080' },
  { id: '1080x1920', width: 1080, height: 1920, label: '1080 × 1920' },
  { id: '720x720', width: 720, height: 720, label: '720 × 720' },
] as const;

const CUSTOM_SIZE_RANGE = { min: 320, max: 3840 } as const;

const MAP_STYLES: readonly MapStyle[] = ['satellite', 'topo'];
const VIEW_MODES: readonly ViewMode[] = ['follow', 'overview'];

const QUALITY_CODEC_OPTIONS: readonly { id: string; quality: Quality; codec: Codec }[] = [
  { id: 'high:h264', quality: 'high', codec: 'h264' },
  { id: 'medium:h264', quality: 'medium', codec: 'h264' },
  { id: 'low:h264', quality: 'low', codec: 'h264' },
  { id: 'high:h265', quality: 'high', codec: 'h265' },
  { id: 'medium:h265', quality: 'medium', codec: 'h265' },
  { id: 'low:h265', quality: 'low', codec: 'h265' },
];

const EMPTY_QUEUE: RenderQueueStateDto = {
  running: false,
  canceling: false,
  outDir: null,
  items: [],
};

function hudLayoutsEqual(a: HudLayout, b: HudLayout): boolean {
  return (Object.keys(a) as (keyof HudLayout)[]).every((chip) => a[chip] === b[chip]);
}

function settingsMatchPreset(current: RenderConfig, preset: SettingsPatch): boolean {
  const patch = settingsPatchOf(current);
  return SETTINGS_KEYS.every((key) =>
    key === 'hud' ? hudLayoutsEqual(patch.hud, preset.hud) : patch[key] === preset[key],
  );
}

function folderLabel(dirPath: string): string {
  const normalized = dirPath.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] || dirPath;
}

export function MapStudioPanel({
  session,
  flight = null,
  settings,
  onSettingsChange,
}: MapStudioPanelProps) {
  const t = useTranslation();
  const [presets, setPresets] = useState<MapPresetDto[]>([]);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetError, setPresetError] = useState<string | null>(null);

  const [outDir, setOutDir] = useState<string | null>(null);
  const [sidecarFormat, setSidecarFormat] = useState<SidecarTrackFormat>('none');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [customSizeMode, setCustomSizeMode] = useState(false);
  const [queue, setQueue] = useState<RenderQueueStateDto>(EMPTY_QUEUE);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    request: BatchRenderRequest;
    existingCount: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const listPresets = tryBridgeMethod('listMapPresets');
    if (listPresets) {
      void listPresets()
        .then((items) => {
          if (active) setPresets(items);
        })
        .catch(() => {});
    }
    const getQueue = tryBridgeMethod('getRenderQueue');
    if (getQueue) {
      void getQueue()
        .then((state) => {
          if (active) setQueue(state);
        })
        .catch(() => {});
    }
    const bridge = tryAppBridge();
    const unsubscribe = bridge?.onRenderQueueUpdate
      ? bridge.onRenderQueueUpdate((state) => {
          if (active) setQueue(state);
        })
      : undefined;
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const updateSettings = useCallback(
    (patch: ConfigOverrides): boolean => {
      const next = patchConfig(settings, patch);
      if (!next) return false;
      setPendingOverwrite(null);
      onSettingsChange(next);
      return true;
    },
    [onSettingsChange, settings],
  );

  const activePreset = useMemo(() => {
    if (selectedPresetId) {
      const chosen = presets.find(
        (preset) => preset.id === selectedPresetId && settingsMatchPreset(settings, preset.settings),
      );
      if (chosen) return chosen;
    }
    return presets.find((preset) => settingsMatchPreset(settings, preset.settings)) ?? null;
  }, [presets, selectedPresetId, settings]);

  const matchedSizePreset = SIZE_PRESETS.find(
    (p) => p.width === settings.width && p.height === settings.height,
  );
  const showCustomSize = customSizeMode || !matchedSizePreset;
  const customSizeRule = t('mapStudio.sizeRule', {
    min: CUSTOM_SIZE_RANGE.min,
    max: CUSTOM_SIZE_RANGE.max,
  });

  const onlineFlightClips = useMemo(
    () => (flight ? flight.clips.filter((clip) => clip.availability === 'online') : []),
    [flight],
  );

  const qualityCodecValue = `${settings.quality}:${settings.codec}`;

  const handleSelectPreset = (id: string) => {
    setPresetError(null);
    const chosen = presets.find((preset) => preset.id === id);
    if (!chosen) return;
    setSelectedPresetId(chosen.id);
    updateSettings(chosen.settings);
  };

  const handleSavePreset = async () => {
    const trimmed = presetName.trim();
    if (!trimmed) {
      setPresetError(t('mapStudio.presetNameRequired'));
      return;
    }
    const save = tryBridgeMethod('saveMapPreset');
    if (!save) return;
    setPresetError(null);
    const result = await save({ name: trimmed, settings: settingsPatchOf(settings) });
    if (!result.ok) {
      setPresetError(describeError(result, t).text);
      return;
    }
    setPresets(result.presets);
    setSelectedPresetId(result.preset.id);
    setPresetName('');
    setSavingPreset(false);
  };

  const handleDeletePreset = async () => {
    if (!activePreset || activePreset.builtIn) return;
    const remove = tryBridgeMethod('deleteMapPreset');
    if (!remove) return;
    setPresetError(null);
    const result = await remove(activePreset.id);
    if (!result.ok) {
      setPresetError(describeError(result, t).text);
      return;
    }
    setSelectedPresetId(null);
    setPresets(result.presets);
  };

  const handlePickOutDir = async () => {
    const pick = tryBridgeMethod('pickRenderOutputDir');
    if (!pick) return;
    setRenderError(null);
    const result = await pick(outDir);
    if (!result.ok) {
      if (!result.canceled) setRenderError(describeError(result, t).text);
      return;
    }
    setPendingOverwrite(null);
    setOutDir(result.dir);
  };

  const executeBatch = async (request: BatchRenderRequest) => {
    const start = tryBridgeMethod('startBatchRender');
    if (!start) return;
    setPendingOverwrite(null);
    setRenderError(null);
    const result = await start(request);
    if (!result.ok) {
      setRenderError(describeError(result, t).text);
    }
  };

  const handleStartRender = async (clipPaths: string[]) => {
    if (clipPaths.length === 0) return;
    setRenderError(null);
    setPendingOverwrite(null);
    const request: BatchRenderRequest = {
      clipPaths,
      outDir,
      sidecarTrackFormat: sidecarFormat,
      config: settings,
    };
    const plan = tryBridgeMethod('planBatchRender');
    if (plan) {
      const planned = await plan(request);
      if (!planned.ok) {
        setRenderError(describeError(planned, t).text);
        return;
      }
      if (planned.existingPaths.length > 0) {
        setPendingOverwrite({ request, existingCount: planned.existingPaths.length });
        return;
      }
    }
    await executeBatch(request);
  };

  const handleCancelQueue = async () => {
    const cancel = tryBridgeMethod('cancelBatchRender');
    if (!cancel) return;
    await cancel();
  };

  const handleRetryItem = async (itemId: string) => {
    const retry = tryBridgeMethod('retryBatchRenderItem');
    if (!retry) return;
    setRenderError(null);
    const result = await retry(itemId);
    if (!result.ok) setRenderError(describeError(result, t).text);
  };

  const handleClearQueue = async () => {
    const clear = tryBridgeMethod('clearBatchRenderQueue');
    if (!clear) return;
    await clear();
  };

  const handleRevealOutput = async (outPath: string) => {
    const reveal = tryBridgeMethod('revealExportOutput');
    if (!reveal) return;
    await reveal({ out: outPath });
  };

  const handleOpenOutput = async (outPath: string) => {
    const open = tryBridgeMethod('openExportOutput');
    if (!open) return;
    await open({ out: outPath });
  };

  const autoZoom = settings.zoom === 0;
  const effectiveZoom = settings.zoom || (session.scene?.zoom ?? 15);
  const hasTelemetry = session.scene !== null;
  const canRenderSingle = !session.offline && hasTelemetry && !queue.running;
  const canRenderFlight = onlineFlightClips.length > 0 && !queue.running;

  const doneCount = queue.items.filter((item) => item.status === 'done').length;
  const activeIndex = queue.items.findIndex((item) => item.status === 'rendering');

  const qualityCodecLabel = (quality: Quality, codec: Codec): string => {
    const qLabel =
      quality === 'high'
        ? t('exportForm.highQuality')
        : quality === 'medium'
          ? t('exportForm.mediumQuality')
          : t('exportForm.lowQuality');
    const cLabel = codec === 'h265' ? 'HEVC' : 'H.264';
    return `${qLabel} · ${cLabel}`;
  };

  const stylesMap = styleLabels(t);
  const viewsMap = viewLabels(t);
  const headingsMap = headingFormatLabels(t);
  const hudScalesMap = hudScalePresetLabels(t);
  const hudPositionsMap = hudPositionLabels(t);
  const altUnavailable = session.scene !== null && !hasAltitude(session.scene.alt);
  const altEnabled = settings.hud.alt && !altUnavailable;
  const enabledHudChips: HudChipId[] = (['heading', 'alt', 'speed'] as const).filter((chip) =>
    chip === 'alt' ? altEnabled : settings.hud[chip],
  );
  const anyHudEnabled = enabledHudChips.length > 0;
  const hudReadouts = useMemo(() => {
    if (!session.scene) return { headingDeg: null, alt: null, speed: null };
    const data = restyleSession(session, settings);
    return chipReadoutsAt(data, previewFrame(session.video.frames));
  }, [session, settings]);

  const handleToggleHudChip = (chip: HudChipId) => {
    updateSettings({ hud: setHudChip(settings.hud, chip, !settings.hud[chip]) });
  };

  const sidecarLabel = (format: SidecarTrackFormat): string => {
    switch (format) {
      case 'none':
        return t('mapStudio.sidecarNone');
      case 'gpx':
        return '.gpx';
      case 'kml':
        return '.kml';
      case 'kmz':
        return '.kmz';
      case 'geojson':
        return '.geojson';
    }
  };

  const itemStatusLabel = (item: RenderQueueItemDto): string => {
    switch (item.status) {
      case 'queued':
        return t('mapStudio.queueQueued');
      case 'rendering':
        return `${Math.round(item.fraction * 100)}%`;
      case 'done':
        return t('mapStudio.queueDone');
      case 'canceled':
        return t('mapStudio.queueCanceled');
      case 'error':
        return t('mapStudio.queueFailed');
    }
  };

  return (
    <div className={styles.studio}>
      <section className={styles.section} aria-label={t('mapStudio.presetsHeading')}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>{t('mapStudio.presetsHeading')}</h3>
          <div className={styles.inlineActions}>
            {activePreset && !activePreset.builtIn ? (
              <button
                type="button"
                className={styles.iconBtn}
                title={t('mapStudio.deletePreset')}
                aria-label={t('mapStudio.deletePreset')}
                onClick={() => void handleDeletePreset()}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className={styles.textBtn}
              onClick={() => {
                setSavingPreset((open) => !open);
                setPresetError(null);
              }}
            >
              <BookmarkPlus size={13} aria-hidden="true" />
              <span>{t('mapStudio.savePreset')}</span>
            </button>
          </div>
        </div>

        <select
          className={styles.select}
          aria-label={t('mapStudio.presetSelectLabel')}
          value={activePreset ? activePreset.id : 'custom'}
          onChange={(e) => handleSelectPreset(e.target.value)}
        >
          {!activePreset ? (
            <option value="custom">{t('mapStudio.customPreset')}</option>
          ) : null}
          {presets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
        </select>

        {savingPreset ? (
          <div className={styles.savePresetRow}>
            <input
              type="text"
              className={styles.input}
              placeholder={t('mapStudio.presetNamePlaceholder')}
              aria-label={t('mapStudio.presetNamePlaceholder')}
              value={presetName}
              maxLength={64}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSavePreset();
                if (e.key === 'Escape') setSavingPreset(false);
              }}
            />
            <button
              type="button"
              className={styles.smallPrimaryBtn}
              onClick={() => void handleSavePreset()}
            >
              {t('mapStudio.savePresetConfirm')}
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              title={t('exportModal.cancel')}
              aria-label={t('exportModal.cancel')}
              onClick={() => setSavingPreset(false)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {presetError ? (
          <p className={styles.errorText} role="alert">
            {presetError}
          </p>
        ) : null}
      </section>

      <section className={styles.section} aria-label={t('mapStudio.appearanceHeading')}>
        <h3 className={styles.sectionTitle}>{t('mapStudio.appearanceHeading')}</h3>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.basemapLabel')}</span>
          <div className={styles.segmented} role="radiogroup" aria-label={t('mapStudio.basemapLabel')}>
            {MAP_STYLES.map((style: MapStyle) => (
              <button
                key={style}
                type="button"
                role="radio"
                aria-checked={settings.style === style}
                className={styles.segmentBtn}
                onClick={() => updateSettings({ style })}
              >
                {stylesMap[style]}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.cameraLabel')}</span>
          <div className={styles.segmented} role="radiogroup" aria-label={t('mapStudio.cameraLabel')}>
            {VIEW_MODES.map((view: ViewMode) => (
              <button
                key={view}
                type="button"
                role="radio"
                aria-checked={settings.view === view}
                className={styles.segmentBtn}
                onClick={() => updateSettings({ view })}
              >
                {viewsMap[view]}
              </button>
            ))}
          </div>
        </div>

        {settings.view === 'follow' ? (
          <div className={styles.field}>
            <div className={styles.fieldHeader}>
              <span className={styles.fieldLabel}>{t('mapStudio.zoomLabel')}</span>
              <label className={styles.autoCheck}>
                <input
                  type="checkbox"
                  checked={autoZoom}
                  onChange={(e) =>
                    updateSettings({ zoom: e.target.checked ? 0 : effectiveZoom })
                  }
                />
                <span>{t('cameraControls.autoFitZoom')}</span>
              </label>
            </div>
            <div className={styles.sliderRow}>
              <input
                type="range"
                min={10}
                max={18}
                step={1}
                disabled={autoZoom}
                aria-label={t('mapStudio.zoomLabel')}
                value={effectiveZoom}
                onChange={(e) => updateSettings({ zoom: Number(e.target.value) })}
              />
              <span className={styles.sliderValue}>
                {autoZoom ? t('mapStudio.zoomAuto') : String(effectiveZoom)}
              </span>
            </div>
          </div>
        ) : (
          <div className={styles.field}>
            <div className={styles.fieldHeader}>
              <span className={styles.fieldLabel}>{t('cameraControls.framePadding')}</span>
              <span className={styles.sliderValue}>{settings.zoomOut}</span>
            </div>
            <div className={styles.sliderRow}>
              <input
                type="range"
                min={0}
                max={4}
                step={1}
                aria-label={t('cameraControls.framePadding')}
                value={settings.zoomOut}
                onChange={(e) => updateSettings({ zoomOut: Number(e.target.value) })}
              />
            </div>
          </div>
        )}

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.trailColorLabel')}</span>
          <TrailColorSwatches
            value={settings.trailColor}
            onChange={(trailColor) => updateSettings({ trailColor })}
          />
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.hudLabel')}</span>
          <HudChips
            hud={settings.hud}
            headingFormat={settings.headingFormat}
            readouts={hudReadouts}
            altUnavailable={altUnavailable}
            onToggle={handleToggleHudChip}
          />
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.headingFormatLabel')}</span>
          <div
            className={styles.segmented}
            role="radiogroup"
            aria-label={t('mapStudio.headingFormatLabel')}
          >
            {HEADING_FORMAT_VALUES.map((format: HeadingFormat) => (
              <button
                key={format}
                type="button"
                role="radio"
                aria-checked={settings.headingFormat === format}
                disabled={!settings.hud.heading}
                className={styles.segmentBtn}
                onClick={() => updateSettings({ headingFormat: format })}
              >
                {headingsMap[format]}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.hudScaleLabel')}</span>
          <div
            className={`${styles.segmented} ${styles.segmentedThree}`}
            role="radiogroup"
            aria-label={t('mapStudio.hudScaleLabel')}
          >
            {HUD_SCALE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={Math.abs(settings.hudScale - preset.scale) < 1e-6}
                disabled={!anyHudEnabled}
                className={styles.segmentBtn}
                onClick={() => updateSettings({ hudScale: preset.scale })}
              >
                {hudScalesMap[preset.id]}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.hudPositionLabel')}</span>
          <div
            className={styles.positionGrid}
            role="radiogroup"
            aria-label={t('mapStudio.hudPositionLabel')}
          >
            {HUD_POSITION_VALUES.map((position: HudPosition) => (
              <button
                key={position}
                type="button"
                role="radio"
                aria-checked={settings.hudPosition === position}
                aria-label={hudPositionsMap[position]}
                title={hudPositionsMap[position]}
                disabled={!anyHudEnabled}
                className={styles.positionBtn}
                onClick={() => updateSettings({ hudPosition: position })}
              >
                <span className={styles.positionGlyph} data-pos={position} aria-hidden="true">
                  <span className={styles.positionDot} />
                </span>
              </button>
            ))}
          </div>
        </div>

        {anyHudEnabled ? (
          <div className={styles.hudPreviewFrame} data-hud-position={settings.hudPosition}>
            <div
              className="hud-readout-stack"
              role="group"
              aria-label={t('mapStudio.hudPreviewLabel')}
              data-hud-position={settings.hudPosition}
              style={hudReadoutStyle(settings.style, settings.trailColor, settings.hudScale)}
            >
              {enabledHudChips.map((chip) => (
                <HudReadoutChip
                  key={chip}
                  chip={chip}
                  readouts={hudReadouts}
                  headingFormat={settings.headingFormat}
                  t={t}
                />
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className={styles.section} aria-label={t('mapStudio.exportHeading')}>
        <h3 className={styles.sectionTitle}>{t('mapStudio.exportHeading')}</h3>

        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor="map-studio-size">
            {t('mapStudio.sizeLabel')}
          </label>
          <select
            id="map-studio-size"
            className={styles.select}
            value={showCustomSize ? 'custom' : matchedSizePreset.id}
            onChange={(e) => {
              const value = e.target.value;
              if (value === 'custom') {
                setCustomSizeMode(true);
                return;
              }
              setCustomSizeMode(false);
              const found = SIZE_PRESETS.find((p) => p.id === value);
              if (found) updateSettings({ width: found.width, height: found.height });
            }}
          >
            {SIZE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
            <option value="custom">{t('mapStudio.sizeCustom')}</option>
          </select>
          {showCustomSize ? (
            <div className={styles.customSizeRow}>
              <NumberField
                label={t('exportForm.width')}
                value={settings.width}
                min={CUSTOM_SIZE_RANGE.min}
                max={CUSTOM_SIZE_RANGE.max}
                step={2}
                rule={customSizeRule}
                commitOnBlur
                onValue={(width) => updateSettings({ width: Math.round(width) })}
              />
              <NumberField
                label={t('exportForm.height')}
                value={settings.height}
                min={CUSTOM_SIZE_RANGE.min}
                max={CUSTOM_SIZE_RANGE.max}
                step={2}
                rule={customSizeRule}
                commitOnBlur
                onValue={(height) => updateSettings({ height: Math.round(height) })}
              />
            </div>
          ) : null}
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor="map-studio-quality">
            {t('mapStudio.qualityCodecLabel')}
          </label>
          <select
            id="map-studio-quality"
            className={styles.select}
            value={qualityCodecValue}
            onChange={(e) => {
              const [quality, codec] = e.target.value.split(':') as [Quality, Codec];
              updateSettings({ quality, codec });
            }}
          >
            {QUALITY_CODEC_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {qualityCodecLabel(option.quality, option.codec)}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{t('mapStudio.outputFolderLabel')}</span>
          <div className={styles.folderRow}>
            <span
              className={styles.folderPath}
              title={outDir ?? t('mapStudio.outputFolderDefault')}
            >
              {outDir ? folderLabel(outDir) : t('mapStudio.outputFolderDefault')}
            </span>
            {outDir ? (
              <button
                type="button"
                className={styles.iconBtn}
                title={t('mapStudio.outputFolderReset')}
                aria-label={t('mapStudio.outputFolderReset')}
                onClick={() => {
                  setPendingOverwrite(null);
                  setOutDir(null);
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className={styles.smallBtn}
              onClick={() => void handlePickOutDir()}
            >
              {t('mapStudio.chooseFolder')}
            </button>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor="map-studio-sidecar">
            {t('mapStudio.sidecarTrackLabel')}
          </label>
          <select
            id="map-studio-sidecar"
            className={styles.select}
            value={sidecarFormat}
            onChange={(e) => {
              setPendingOverwrite(null);
              setSidecarFormat(e.target.value as SidecarTrackFormat);
            }}
          >
            {SIDECAR_TRACK_FORMATS.map((format) => (
              <option key={format} value={format}>
                {sidecarLabel(format)}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.renderActions}>
          <button
            type="button"
            className={styles.primaryActionBtn}
            disabled={!canRenderSingle}
            title={session.offline ? t('mapStudio.offlineRenderHint') : undefined}
            onClick={() => void handleStartRender([session.filePath])}
          >
            <Film size={14} aria-hidden="true" />
            <span>{t('mapStudio.renderMapVideo')}</span>
          </button>
          {flight && flight.clips.length > 1 ? (
            <button
              type="button"
              className={styles.secondaryActionBtn}
              disabled={!canRenderFlight}
              title={
                onlineFlightClips.length === 0 ? t('mapStudio.offlineRenderHint') : undefined
              }
              onClick={() =>
                void handleStartRender(onlineFlightClips.map((clip) => clip.path))
              }
            >
              <Layers size={14} aria-hidden="true" />
              <span>
                {t('mapStudio.renderWholeFlight', { count: onlineFlightClips.length })}
              </span>
            </button>
          ) : null}
        </div>

        {pendingOverwrite ? (
          <div className={styles.confirmBanner} role="alert">
            <p className={styles.confirmText}>
              {t('mapStudio.overwriteWarning', { count: pendingOverwrite.existingCount })}
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.smallPrimaryBtn}
                onClick={() => void executeBatch(pendingOverwrite.request)}
              >
                {t('mapStudio.overwriteConfirm')}
              </button>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => setPendingOverwrite(null)}
              >
                {t('exportModal.cancel')}
              </button>
            </div>
          </div>
        ) : null}

        {renderError ? (
          <p className={styles.errorText} role="alert">
            {renderError}
          </p>
        ) : null}
      </section>

      {queue.items.length > 0 ? (
        <section className={styles.section} aria-label={t('mapStudio.queueHeading')}>
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>
              {queue.running
                ? t('mapStudio.queueProgressHeading', {
                    current: Math.max(1, activeIndex + 1),
                    total: queue.items.length,
                  })
                : t('mapStudio.queueDoneHeading', {
                    done: doneCount,
                    total: queue.items.length,
                  })}
            </h3>
            {queue.running ? (
              <button
                type="button"
                className={styles.cancelQueueBtn}
                disabled={queue.canceling}
                onClick={() => void handleCancelQueue()}
              >
                {queue.canceling ? t('mapStudio.queueCanceling') : t('exportModal.cancel')}
              </button>
            ) : (
              <button
                type="button"
                className={styles.textBtn}
                onClick={() => void handleClearQueue()}
              >
                {t('mapStudio.queueClear')}
              </button>
            )}
          </div>

          <ul className={styles.queueList}>
            {queue.items.map((item) => (
              <li
                key={item.id}
                className={styles.queueItem}
                data-status={item.status}
              >
                <div className={styles.queueItemTop}>
                  <span className={styles.queueFileName} title={item.outPath}>
                    {item.fileName}
                  </span>
                  <span className={styles.queueStatus}>{itemStatusLabel(item)}</span>
                </div>
                <div className={styles.progressTrack} aria-hidden="true">
                  <div
                    className={styles.progressFill}
                    data-status={item.status}
                    style={{
                      width: `${Math.round(
                        (item.status === 'done' ? 1 : item.fraction) * 100,
                      )}%`,
                    }}
                  />
                </div>
                {item.status === 'done' ? (
                  <div className={styles.queueItemActions}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      title={t('mapStudio.revealOutput')}
                      aria-label={t('mapStudio.revealOutput')}
                      onClick={() => void handleRevealOutput(item.outPath)}
                    >
                      <FolderOpen size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      title={t('mapStudio.openOutput')}
                      aria-label={t('mapStudio.openOutput')}
                      onClick={() => void handleOpenOutput(item.outPath)}
                    >
                      <Play size={13} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
                {item.status === 'error' || item.status === 'canceled' ? (
                  <div className={styles.queueErrorRow}>
                    {item.error ? (
                      <span className={styles.queueErrorMsg}>{describeError(item.error, t).text}</span>
                    ) : null}
                    <button
                      type="button"
                      className={styles.textBtn}
                      disabled={queue.running}
                      onClick={() => void handleRetryItem(item.id)}
                    >
                      <RotateCw size={12} aria-hidden="true" />
                      <span>{t('mapStudio.queueRetry')}</span>
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
