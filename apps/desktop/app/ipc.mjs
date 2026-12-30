// IPC for the app window: handlers throw plain Errors (coded where known) and
// the handle() envelope answers the renderer with { ok: false, code, detail?, params? }.

import fs from 'node:fs';

import { dialog, ipcMain, shell } from 'electron';

import { isAllowedAppUrl } from '../dist/shared/appurls.js';
import { resolveSavePath } from '../dist/outputguard.js';
import { replayBuildingCacheDir } from '../dist/apppaths.js';
import { createBuildingLookup } from '../dist/overpassbuildings.js';
import { classifyError } from '../dist/shared/errors.js';
import { ARCHIVE_EXPORT_FORMATS, IPC_INVOKE_CHANNELS } from '../dist/shared/ipc.js';
import { TRACK_FORMAT_VALUES } from 'drone-path-core/track-format';
import { showDialogWithParent } from './shell.mjs';

/**
 * @typedef {import('../dist/shellcontroller.js').IpcController} IpcController
 * @typedef {import('../dist/shared/desktop-i18n/messages.js').Translate} Translate
 * @typedef {{
 *   devUrl: string | null;
 *   log: (message: string) => void;
 *   onStopExportResponse?: (stop: boolean) => void;
 *   onStopExportAck?: () => void;
 * }} IpcHandlersOptions
 */

// Only this app's window may drive the session state machine.
/**
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string | null} devUrl
 */
function assertTrusted(event, devUrl) {
  const url = event.senderFrame?.url ?? '';
  if (!isAllowedAppUrl(url, devUrl)) {
    throw new Error('untrusted ipc sender');
  }
}

/**
 * @param {string | null} devUrl
 * @param {string} channel
 * @param {(...args: any[]) => unknown} fn
 */
function handle(devUrl, channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    // Outside the envelope: an untrusted sender must see a rejected promise,
    // never a well-formed reply.
    assertTrusted(event, devUrl);
    try {
      return await fn(...args);
    } catch (e) {
      return { ok: false, ...classifyError(e) };
    }
  });
}

// Query/void channels return raw payloads rather than { ok } envelopes, so
// unexpected throws reject the IPC promise instead of leaking { ok: false }.
/**
 * @param {string | null} devUrl
 * @param {string} channel
 * @param {(...args: any[]) => unknown} fn
 */
function handleQuery(devUrl, channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    assertTrusted(event, devUrl);
    return await fn(...args);
  });
}

/**
 * Registers a save handler: write through the controller, log the approved
 * path, and answer the renderer with { ok: true }.
 * @param {string | null} devUrl
 * @param {string} channel
 * @param {string} label
 * @param {(message: string) => void} log
 * @param {(raw: any) => unknown} save
 */
function handleSave(devUrl, channel, label, log, save) {
  handle(devUrl, channel, async (raw) => {
    const approved = await save(raw);
    log(`${label}: wrote ${approved}`);
    return { ok: true };
  });
}

// The native dialog confirmed the name as typed, but the extension may have
// been appended after it: report whether the final path already exists so
// the UI can present the app-styled replacement confirmation.
/**
 * @param {IpcController} controller
 * @param {{
 *   title: string;
 *   defaultPath: string;
 *   filters: Electron.FileFilter[];
 *   extensions: readonly string[];
 *   defaultExtension: string;
 * }} params
 * @returns {Promise<{ ok: true; path: string; exists?: boolean } | { ok: false; canceled: true }>}
 */
async function pickSavePath(controller, { title, defaultPath, filters, extensions, defaultExtension }) {
  /** @type {Electron.SaveDialogOptions} */
  const options = { title, defaultPath, filters };
  const result = await showDialogWithParent(
    controller.liveWindow(),
    dialog.showSaveDialog.bind(dialog),
    options,
  );
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  const chosen = resolveSavePath(result.filePath, extensions, defaultExtension);
  return fs.existsSync(chosen)
    ? { ok: true, path: chosen, exists: true }
    : { ok: true, path: chosen };
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 */
function registerSessionHandlers(controller, devUrl) {
  handle(devUrl, IPC_INVOKE_CHANNELS.pickRecording, (raw) => controller.pickRecording(raw));
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getSession, () => controller.getSession());
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 */
function registerSettingsHandlers(controller, devUrl) {
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getSettings, () => controller.getSettings());
  handle(devUrl, IPC_INVOKE_CHANNELS.saveSettings, (raw) => {
    controller.saveSettings(raw);
    return { ok: true };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getReviewTelemetry, () => controller.getReviewTelemetry());
  handle(devUrl, IPC_INVOKE_CHANNELS.saveReviewTelemetry, (raw) => {
    controller.saveReviewTelemetry(raw);
    return { ok: true };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getReviewTelemetryPlacement, () =>
    controller.getReviewTelemetryPlacement(),
  );
  handle(devUrl, IPC_INVOKE_CHANNELS.saveReviewTelemetryPlacement, (raw) => {
    controller.saveReviewTelemetryPlacement(raw);
    return { ok: true };
  });
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 */
function registerLanguageHandlers(controller, devUrl) {
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getLanguage, () => controller.getLanguage());
  handle(devUrl, IPC_INVOKE_CHANNELS.saveLanguage, (preference) => ({
    ok: true,
    ...controller.saveLanguage(preference),
  }));
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 */
function registerExportHandlers(controller, devUrl) {
  handle(devUrl, IPC_INVOKE_CHANNELS.pickExportOutput, async (clipPath) => {
    const { defaultPath, t } = controller.beginExportPick(clipPath);
    const result = await pickSavePath(controller, {
      title: t('native.exportVideo'),
      defaultPath,
      filters: [{ name: t('native.mp4Video'), extensions: ['mp4'] }],
      extensions: ['mp4'],
      defaultExtension: 'mp4',
    });
    if (result.ok) controller.approveExportOut(result.path);
    return result;
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.startExport, (raw, clipPath) => {
    controller.startExport(raw, clipPath);
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.cancelExport, () => {
    controller.cancelExport();
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.revealExportOutput, (payload) => {
    shell.showItemInFolder(controller.resolveKnownOutput(payload));
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.openExportOutput, async (payload) => {
    const error = await shell.openPath(controller.resolveKnownOutput(payload));
    return error ? { ok: false, code: 'OPEN_FAILED', detail: error } : { ok: true };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.listMapPresets, () => controller.listMapPresets());
  handle(devUrl, IPC_INVOKE_CHANNELS.saveMapPreset, (raw) => ({
    ok: true,
    ...controller.saveMapPreset(raw),
  }));
  handle(devUrl, IPC_INVOKE_CHANNELS.deleteMapPreset, (id) => ({
    ok: true,
    presets: controller.deleteMapPreset(id),
  }));
  handle(devUrl, IPC_INVOKE_CHANNELS.pickRenderOutputDir, async (currentDir) => {
    const { defaultPath, t } = controller.beginRenderOutputDirPick(currentDir);
    /** @type {Electron.OpenDialogOptions} */
    const dialogOptions = {
      title: t('native.pickRenderOutputDir'),
      properties: ['openDirectory', 'createDirectory'],
      ...(defaultPath ? { defaultPath } : {}),
    };
    const { canceled, filePaths } = await showDialogWithParent(
      controller.liveWindow(),
      dialog.showOpenDialog.bind(dialog),
      dialogOptions,
    );
    if (canceled || !filePaths[0]) return { ok: false, canceled: true };
    controller.approveRenderOutputDir(filePaths[0]);
    return { ok: true, dir: filePaths[0] };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.planBatchRender, (raw) => ({
    ok: true,
    ...controller.planBatchRender(raw),
  }));
  handle(devUrl, IPC_INVOKE_CHANNELS.startBatchRender, (raw) => {
    controller.startBatchRender(raw);
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.cancelBatchRender, () => {
    controller.cancelBatchRender();
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.retryBatchRenderItem, (itemId) => {
    controller.retryBatchRenderItem(itemId);
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.clearBatchRenderQueue, () => {
    controller.clearBatchRenderQueue();
    return { ok: true };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getRenderQueue, () => controller.getRenderQueue());
}

// Labels stay literal t() calls so the catalog test can see every key.
/** @type {Record<string, (t: Translate) => string>} */
const FORMAT_FILTER_LABELS = {
  json: (t) => t('native.telemetryJson'),
  gpx: (t) => t('native.gpx'),
  geojson: (t) => t('native.geojson'),
  kml: (t) => t('native.kml'),
  kmz: (t) => t('native.kmz'),
  html: (t) => t('native.htmlMap'),
};

// Save-dialog filters for each format, the target format first.
/**
 * @param {readonly string[]} formats
 * @param {string} targetFormat
 * @param {Translate} t
 * @returns {Electron.FileFilter[]}
 */
function formatFilters(formats, targetFormat, t) {
  const ordered = [
    ...formats.filter((format) => format === targetFormat),
    ...formats.filter((format) => format !== targetFormat),
  ];
  return ordered.map((format) => {
    const label = FORMAT_FILTER_LABELS[format];
    if (!label) throw new Error(`no save-dialog label for format ${format}`);
    return { name: label(t), extensions: [format] };
  });
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 * @param {(message: string) => void} log
 */
function registerTrackHandlers(controller, devUrl, log) {
  handle(devUrl, IPC_INVOKE_CHANNELS.pickTrackOutput, async () => {
    const {
      defaultPath,
      formats = TRACK_FORMAT_VALUES,
      defaultFormat = 'json',
      t,
    } = controller.beginTrackPick();
    const result = await pickSavePath(controller, {
      title: t('native.exportTelemetry'),
      defaultPath,
      filters: formatFilters(formats, defaultFormat, t),
      extensions: [...formats],
      defaultExtension: defaultFormat,
    });
    if (result.ok) controller.approveTrackOut(result.path);
    return result;
  });
  handleSave(devUrl, IPC_INVOKE_CHANNELS.saveTrack, 'track', log, (raw) => controller.saveTrack(raw));
  handle(devUrl, IPC_INVOKE_CHANNELS.pickStillFrameOutput, async () => {
    const { defaultPath, t } = controller.beginStillFramePick();
    const result = await pickSavePath(controller, {
      title: t('native.saveStillFrame'),
      defaultPath,
      filters: [
        { name: 'PNG Image (*.png)', extensions: ['png'] },
        { name: 'JPEG Image (*.jpg)', extensions: ['jpg', 'jpeg'] },
      ],
      extensions: ['png', 'jpg', 'jpeg'],
      defaultExtension: 'png',
    });
    if (result.ok) controller.approveStillOut(result.path);
    return result;
  });
  handleSave(devUrl, IPC_INVOKE_CHANNELS.saveStillFrame, 'still', log, (raw) => controller.saveStillFrame(raw));
  handle(devUrl, IPC_INVOKE_CHANNELS.pickNleMarkersOutput, async (format) => {
    const { defaultPath, format: targetFormat, t } = controller.beginNleMarkersPick(format);
    const filters =
      targetFormat === 'fcpxml'
        ? [{ name: 'Final Cut Pro XML (*.fcpxml)', extensions: ['fcpxml'] }]
        : [{ name: 'DaVinci Resolve CSV (*.csv)', extensions: ['csv'] }];
    const result = await pickSavePath(controller, {
      title: t('native.exportNleMarkers'),
      defaultPath,
      filters,
      extensions: [targetFormat],
      defaultExtension: targetFormat,
    });
    if (result.ok) controller.approveNleOut(result.path);
    return result;
  });
  handleSave(devUrl, IPC_INVOKE_CHANNELS.saveNleMarkers, 'nle', log, (raw) => controller.saveNleMarkers(raw));
  handle(devUrl, IPC_INVOKE_CHANNELS.analyzeClipSharpness, (clipPath) =>
    controller.analyzeClipSharpness(clipPath),
  );
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.cancelSharpnessAnalysis, () => {
    controller.cancelSharpnessAnalysis();
  });
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 */
function registerUpdateHandlers(controller, devUrl) {
  handle(devUrl, IPC_INVOKE_CHANNELS.restartToUpdate, () => controller.restartUpdate());
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getUpdateState, () => controller.getUpdateState());
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 * @param {(stop: boolean) => void} [onStopExportResponse]
 * @param {() => void} [onStopExportAck]
 */
function registerWindowHandlers(controller, devUrl, onStopExportResponse, onStopExportAck) {
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.closeWindow, () => {
    // The window's close handler runs the running-export guard.
    controller.closeWindow();
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.respondStopExport, (stop) => {
    onStopExportResponse?.(Boolean(stop));
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.ackStopExport, () => {
    onStopExportAck?.();
  });
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 * @param {(message: string) => void} log
 */
function registerArchiveHandlers(controller, devUrl, log) {
  handle(devUrl, IPC_INVOKE_CHANNELS.pickArchiveFolder, async () => {
    const t = controller.translator();
    /** @type {Electron.OpenDialogOptions} */
    const options = {
      title: t('native.chooseArchiveFolder'),
      properties: ['openDirectory'],
    };
    const result = await showDialogWithParent(
      controller.liveWindow(),
      dialog.showOpenDialog.bind(dialog),
      options,
    );
    const chosen = result.canceled ? null : (result.filePaths?.[0] ?? null);
    if (!chosen) return { ok: false, canceled: true };
    return { ok: true, ...controller.addArchiveRoot(chosen) };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.listArchiveRoots, () => controller.listArchiveRoots());
  handle(devUrl, IPC_INVOKE_CHANNELS.removeArchiveRoot, (dir) => ({
    ok: true,
    roots: controller.removeArchiveRoot(dir),
  }));
  handle(devUrl, IPC_INVOKE_CHANNELS.scanArchive, async (roots) => ({
    ok: true,
    ...(await controller.scanArchive(roots)),
  }));
  handle(devUrl, IPC_INVOKE_CHANNELS.cancelArchiveScan, () => {
    controller.cancelArchiveScan();
    return { ok: true };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.queryArchive, (filters) =>
    controller.queryArchive(filters),
  );
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.queryArchiveClipPaths, (filters) =>
    controller.queryArchiveClipPaths(filters),
  );
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.archiveTagState, (revision) =>
    controller.archiveTagState(revision),
  );
  handle(devUrl, IPC_INVOKE_CHANNELS.editArchiveTag, (edit) => {
    controller.editArchiveTag(edit);
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.setArchiveFlightName, (edit) => {
    controller.setArchiveFlightName(edit);
    return { ok: true };
  });
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.findArchiveAtPoint, (point, radiusM, includeGaze) =>
    controller.findArchiveAtPoint(point, radiusM, includeGaze),
  );
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.findArchiveShotsAtPoint, (point, options) =>
    controller.findArchiveShotsAtPoint(point, options),
  );
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.readArchivePointFraming, (clipPath, point, options) =>
    controller.readArchivePointFraming(clipPath, point, options),
  );
  handle(devUrl, IPC_INVOKE_CHANNELS.openArchiveClip, (raw) => controller.openArchiveClip(raw));
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.previewArchiveClip, (raw) =>
    controller.previewArchiveClip(raw),
  );
  handle(devUrl, IPC_INVOKE_CHANNELS.revealArchiveClip, (clipPath) => {
    shell.showItemInFolder(controller.resolveArchiveClipForReveal(clipPath));
    return { ok: true };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.pickArchiveExportOutput, async (format) => {
    const { defaultPath, format: targetFormat, t } = controller.beginArchiveExportPick(format);
    const result = await pickSavePath(controller, {
      title: t('native.exportArchive'),
      defaultPath,
      filters: formatFilters(ARCHIVE_EXPORT_FORMATS, targetFormat, t),
      extensions: [...ARCHIVE_EXPORT_FORMATS],
      defaultExtension: targetFormat,
    });
    if (result.ok) controller.approveArchiveExportOut(result.path);
    return result;
  });
  handleSave(devUrl, IPC_INVOKE_CHANNELS.exportArchive, 'archive', log, (raw) => controller.exportArchive(raw));
  handle(devUrl, IPC_INVOKE_CHANNELS.pruneArchiveOffline, () => ({
    ok: true,
    removed: controller.pruneArchiveOffline(),
  }));
  handle(devUrl, IPC_INVOKE_CHANNELS.resetArchiveIndex, () => {
    controller.resetArchiveIndex();
    return { ok: true };
  });
}

/**
 * @param {IpcController} controller
 * @param {string | null} devUrl
 */
function registerAiAssistantHandlers(controller, devUrl) {
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.getAiAssistantConfig, () =>
    controller.getAiAssistantConfig(),
  );
  handle(devUrl, IPC_INVOKE_CHANNELS.pickAiAllowedFolder, async () => {
    const t = controller.translator();
    /** @type {Electron.OpenDialogOptions} */
    const options = {
      title: t('native.chooseAiAllowedFolder'),
      properties: ['openDirectory'],
    };
    const result = await showDialogWithParent(
      controller.liveWindow(),
      dialog.showOpenDialog.bind(dialog),
      options,
    );
    const chosen = result.canceled ? null : (result.filePaths?.[0] ?? null);
    if (!chosen) return { ok: false, canceled: true };
    return { ok: true, ...controller.addAiAllowedFolder(chosen) };
  });
  handle(devUrl, IPC_INVOKE_CHANNELS.removeAiAllowedFolder, (dir) => ({
    ok: true,
    allowedFolders: controller.removeAiAllowedFolder(dir),
  }));
}

/**
 * @param {IpcController} controller
 * @param {IpcHandlersOptions} options
 */
export function registerIpcHandlers(
  controller,
  { devUrl, log, onStopExportResponse, onStopExportAck },
) {
  registerSessionHandlers(controller, devUrl);
  const buildings = createBuildingLookup(replayBuildingCacheDir(), log);
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.loadReplayBuildings, buildings.load);
  handleQuery(devUrl, IPC_INVOKE_CHANNELS.cancelReplayBuildings, buildings.cancel);
  registerSettingsHandlers(controller, devUrl);
  registerLanguageHandlers(controller, devUrl);
  registerExportHandlers(controller, devUrl);
  registerTrackHandlers(controller, devUrl, log);
  registerUpdateHandlers(controller, devUrl);
  registerWindowHandlers(controller, devUrl, onStopExportResponse, onStopExportAck);
  registerArchiveHandlers(controller, devUrl, log);
  registerAiAssistantHandlers(controller, devUrl);
}
