#!/usr/bin/env node
// Electron shell for the Drone Path desktop app: window, native file
// dialog, the app:// scheme and process lifecycle only. All behavior lives in
// the desktop backend and shared engine.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { app, BrowserWindow, dialog, Menu, net, protocol, session, shell } from 'electron';

import { resolveAppAsset } from '../dist/appassets.js';
import { appStateFile, archivePosterCacheDir, mapPresetsDir, uiExportRoot } from '../dist/apppaths.js';
import { createArchivePosters } from '../dist/archiveposters.js';
import { APP_ORIGIN, isAllowedAppUrl, resolveDevUrl } from '../dist/shared/appurls.js';
import { createArchiveService, readArchiveSharpness } from '../dist/archiveservice.js';
import { createAppSession } from '../dist/appsession.js';
import { loadOfflineArchiveSession } from '../dist/offlinesession.js';
import { DEFAULT_LOCALE, resolveLocale, translator } from '../dist/shared/desktop-i18n/messages.js';
import { archiveDbPath } from 'drone-path-archive/paths';
import { ERROR_PREFIX, errorMessage } from 'drone-path-core/errors';
import { createElectronRenderBrowser } from '../dist/electronbrowser.js';
import { createExportRunner } from '../dist/exportjob.js';
import { createMapPresetsStore } from '../dist/mappresets.js';
import {
  enforceDesktopMcpAllowedRoots,
  parseDesktopMcpArgs,
  resolveBundledMcpLauncher,
  resolveBundledMcpModulePath,
  rewriteDesktopMcpArgsWithAllowedRoots,
} from '../dist/mcplauncher.js';
import { createRenderQueue } from '../dist/renderqueue.js';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import { planByteRange } from 'drone-path-engine/range';
import { registerFallbackBrowserLauncher } from 'drone-path-engine/render';
import {
  applySecurityHeaders,
  buildRendererCsp,
  collectExportScriptHashes,
  shouldApplySecurityHeaders,
  withResponseSecurityHeaders,
} from '../dist/securityheaders.js';
import { createShellController } from '../dist/shellcontroller.js';
import {
  createAppStateStore,
  nodeExportIo,
  nodeRenderQueueIo,
  nodeSessionIo,
  readAppState,
  resolveDesktopConfig,
} from '../dist/shellio.js';
import { createTileTraffic } from 'drone-path-engine/tiles';
import { IPC_EVENT_CHANNELS } from '../dist/shared/ipc.js';
import { registerIpcHandlers } from './ipc.mjs';
import { showDialogWithParent } from './shell.mjs';
import { initUpdates } from './update.mjs';

export { resolveDesktopConfig };

/**
 * @typedef {import('../dist/shellcontroller.js').HeaderSession} HeaderSession
 * @typedef {import('../dist/shellcontroller.js').NavigationWebContents} NavigationWebContents
 * @typedef {import('../dist/shellcontroller.js').ShellController} ShellController
 * @typedef {import('../dist/shellcontroller.js').ShellWindow} ShellWindow
 * @typedef {import('../dist/shared/desktop-i18n/messages.js').Locale} Locale
 * @typedef {import('../dist/shared/desktop-i18n/messages.js').Translate} Translate
 * @typedef {{
 *   isDestroyed(): boolean;
 *   on(event: any, listener: (...args: any[]) => void): unknown;
 *   off?(event: any, listener: (...args: any[]) => void): unknown;
 *   webContents: {
 *     send(channel: string, payload?: unknown): void;
 *     isDestroyed?(): boolean;
 *     isCrashed?(): boolean;
 *     on?(event: any, listener: (...args: any[]) => void): unknown;
 *     off?(event: any, listener: (...args: any[]) => void): unknown;
 *   };
 * }} PromptWindow
 */

const SCHEME = 'app';
/** @param {string} msg */
const log = (msg) => process.stderr.write(`[drone-path] ${msg}\n`);

const mcpArgs = parseDesktopMcpArgs(process.argv);

// Must run before app ready so the scheme gets standard/secure semantics.
if (mcpArgs === null) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ]);
}

// Resolved against this script's directory (works in a checkout and in
// app.asar); app.getAppPath() does not point at the repo root when Electron
// is started with a script path.
const exportRoot = uiExportRoot(import.meta.dirname);

/**
 * @param {ShellController} controller
 * @returns {Promise<string | null>}
 */
export async function pickRecording(controller) {
  const t = controller.translator();
  /** @type {Electron.OpenDialogOptions} */
  const options = {
    title: t('native.chooseRecording'),
    filters: [{ name: t('native.djiRecordings'), extensions: ['mp4'] }],
    properties: ['openFile'],
    // Back where the last recording came from, when that folder still exists.
    defaultPath: controller.rememberedOpenDir(),
  };
  const result = await showDialogWithParent(
    controller.liveWindow(),
    dialog.showOpenDialog.bind(dialog),
    options,
  );
  const picked = result.canceled ? null : (result.filePaths[0] ?? null);
  if (picked) controller.rememberPickedFile(picked);
  return picked;
}

/**
 * @param {PromptWindow} win
 * @param {Translate} t
 * @returns {Promise<boolean>}
 */
async function nativeConfirmStopExport(win, t) {
  /** @type {Electron.MessageBoxOptions} */
  const box = {
    type: 'warning',
    buttons: [t('native.stopExport'), t('native.keepExporting')],
    defaultId: 1,
    cancelId: 1,
    message: t('native.exportInProgress'),
    detail: t('native.closeExportDetail'),
  };
  const { response } = await showDialogWithParent(
    /** @type {Electron.BrowserWindow} */ (/** @type {unknown} */ (win)),
    dialog.showMessageBox.bind(dialog),
    box,
  );
  return response === 0;
}

/**
 * Coordinates the in-app stop-export close prompt with automatic cleanup and
 * native fallback if the renderer is destroyed, crashed, unresponsive,
 * navigates away, or fails to acknowledge the prompt in time.
 * @param {{
 *   sendPrompt: (win: PromptWindow) => void;
 *   nativeConfirm: (win: PromptWindow, t: Translate) => Promise<boolean>;
 *   ackTimeoutMs?: number;
 * }} deps
 */
export function createStopExportPrompter(deps) {
  const ackTimeoutMs = deps.ackTimeoutMs ?? 1500;
  /** @type {Promise<boolean> | null} */
  let activePromise = null;
  /** @type {((stop: boolean) => void) | null} */
  let settleActive = null;
  /** @type {(() => void) | null} */
  let ackActive = null;

  /** @param {boolean} stop */
  function answer(stop) {
    settleActive?.(stop);
  }

  function acknowledge() {
    ackActive?.();
  }

  /**
   * @param {PromptWindow | null} win
   * @param {Translate} t
   * @returns {Promise<boolean>}
   */
  function confirm(win, t) {
    if (activePromise) return activePromise;
    if (!win || win.isDestroyed()) return Promise.resolve(false);
    const target = win;
    const wc = target.webContents;
    if (wc.isDestroyed?.() || wc.isCrashed?.()) {
      return deps.nativeConfirm(target, t);
    }

    activePromise = new Promise((resolve) => {
      let settled = false;
      let fallbackStarted = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let ackTimer = null;

      const clearAckTimer = () => {
        if (ackTimer !== null) {
          globalThis.clearTimeout(ackTimer);
          ackTimer = null;
        }
      };

      const onClosed = () => finish(false);
      const onWcDestroyed = () => finish(false);
      const onUnresponsive = () => triggerFallback();
      const onGone = () => triggerFallback();
      /** @param {unknown} details @param {unknown} _url @param {unknown} isInPlace @param {unknown} isMainFrame */
      const onNavigation = (details, _url, isInPlace, isMainFrame) => {
        const record = /** @type {{ isMainFrame?: boolean; isInPlace?: boolean } | null} */ (
          details && typeof details === 'object' ? details : null
        );
        const mainFrame =
          typeof record?.isMainFrame === 'boolean' ? record.isMainFrame : Boolean(isMainFrame);
        const inPlace =
          typeof record?.isInPlace === 'boolean' ? record.isInPlace : Boolean(isInPlace);
        if (mainFrame && !inPlace) triggerFallback();
      };

      const detachRendererWatchers = () => {
        clearAckTimer();
        target.off?.('unresponsive', onUnresponsive);
        wc.off?.('render-process-gone', onGone);
        wc.off?.('did-start-navigation', onNavigation);
      };

      const cleanupAll = () => {
        detachRendererWatchers();
        target.off?.('closed', onClosed);
        wc.off?.('destroyed', onWcDestroyed);
      };

      /** @param {boolean} stop */
      function finish(stop) {
        if (settled) return;
        settled = true;
        cleanupAll();
        activePromise = null;
        settleActive = null;
        ackActive = null;
        resolve(stop);
      }

      function triggerFallback() {
        if (settled || fallbackStarted) return;
        fallbackStarted = true;
        detachRendererWatchers();
        void deps.nativeConfirm(target, t).then(
          (stop) => finish(stop),
          () => finish(false),
        );
      }

      settleActive = (stop) => {
        if (fallbackStarted) return;
        finish(stop);
      };

      ackActive = () => {
        clearAckTimer();
      };

      target.on('closed', onClosed);
      target.on('unresponsive', onUnresponsive);
      wc.on?.('render-process-gone', onGone);
      wc.on?.('destroyed', onWcDestroyed);
      wc.on?.('did-start-navigation', onNavigation);

      ackTimer = globalThis.setTimeout(triggerFallback, ackTimeoutMs);
      try {
        deps.sendPrompt(target);
      } catch {
        triggerFallback();
      }
    });

    return activePromise;
  }

  return { confirm, answer, acknowledge };
}

const stopExportPrompter = createStopExportPrompter({
  sendPrompt: (win) => win.webContents.send(IPC_EVENT_CHANNELS.onConfirmStopExport),
  nativeConfirm: nativeConfirmStopExport,
});

/**
 * @param {Locale} locale
 * @param {unknown} error
 */
function fail(locale, error) {
  const message = errorMessage(error);
  process.stderr.write(`${ERROR_PREFIX}${message}\n`);
  const t = translator(locale);
  dialog.showErrorBox(
    t('app.title'),
    locale === DEFAULT_LOCALE ? message : t('native.startupFailure', { details: message }),
  );
  app.quit();
}

/**
 * @param {Request} request
 * @param {string} filePath
 * @param {string} csp
 * @returns {Response}
 */
function videoResponse(request, filePath, csp) {
  const size = fs.statSync(filePath).size;
  const plan = planByteRange(request.headers.get('range') ?? undefined, size, 'video/mp4');
  const headers = withResponseSecurityHeaders(plan.headers, csp);
  if (plan.status === 416) {
    return new Response(plan.body, { status: 416, headers });
  }
  const stream =
    plan.status === 206
      ? fs.createReadStream(filePath, { start: plan.span.start, end: plan.span.end })
      : fs.createReadStream(filePath);
  const body = /** @type {BodyInit} */ (/** @type {unknown} */ (Readable.toWeb(stream)));
  return new Response(body, { status: plan.status, headers });
}

// net.fetch only sets request headers; wrapping the body gives the client
// the intended MIME and status.
/**
 * @param {string} filePath
 * @param {string} mime
 * @param {number} [status]
 * @param {string} [csp]
 * @returns {Promise<Response>}
 */
async function fileResponse(filePath, mime, status = 200, csp = '') {
  const fetched = await net.fetch(pathToFileURL(filePath).toString());
  const headers = csp
    ? withResponseSecurityHeaders({ 'Content-Type': mime }, csp)
    : { 'Content-Type': mime };
  return new Response(fetched.body, { status, headers });
}

/**
 * @param {string} csp
 * @param {string} [root]
 * @returns {Promise<Response> | Response}
 */
function notFound(csp, root = exportRoot) {
  const fallback = path.join(root, '404.html');
  return fs.existsSync(fallback)
    ? fileResponse(fallback, 'text/html; charset=utf-8', 404, csp)
    : new Response('not found', {
        status: 404,
        headers: withResponseSecurityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }, csp),
      });
}

/**
 * @param {ShellController} controller
 * @param {Pick<ReturnType<typeof createTileTraffic>, 'ensure'>} tileTraffic
 * @param {Request} request
 * @param {string} csp
 * @param {string} [root]
 * @returns {Promise<Response>}
 */
export async function handleRequest(controller, tileTraffic, request, csp, root = exportRoot) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return new Response('bad request', {
      status: 400,
      headers: withResponseSecurityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }, csp),
    });
  }
  const plan = resolveAppAsset(pathname, {
    exportRoot: root,
    videoPath: controller.videoPath(),
  });
  switch (plan.kind) {
    case 'video':
      return videoResponse(request, plan.filePath, csp);
    case 'poster':
    case 'preview': {
      const file = await (plan.kind === 'poster'
        ? controller.resolveArchivePoster(plan.id)
        : controller.resolveArchivePreview(plan.id));
      if (!file) return notFound(csp, root);
      try {
        return await fileResponse(file, 'image/jpeg', 200, csp);
      } catch {
        return notFound(csp, root);
      }
    }
    case 'tile': {
      // Always through the tile traffic: it serves cached tiles immediately,
      // retries tiles whose earlier download failed (so they recover once
      // connectivity returns) and falls back to the placeholder.
      const file = await tileTraffic.ensure(plan.style, plan.tile);
      return fileResponse(file, 'image/png', 200, csp);
    }
    case 'export':
      if (fs.existsSync(plan.filePath)) return fileResponse(plan.filePath, plan.mime, 200, csp);
      return notFound(csp, root);
    case 'not-found':
      return notFound(csp, root);
  }
}

// The backing services behind the window: tool check, config, tile cache and
// the recording session.
/**
 * @param {ShellController} controller
 * @returns {Promise<ReturnType<typeof createTileTraffic>>}
 */
async function initServices(controller) {
  const config = controller.getConfig();
  const tools = resolveFfmpegTools(config);
  await requireFfmpegTools(tools);
  // One polite tile queue for the whole app: on-demand tiles and the export
  // prefetch share its request budget, and on-demand tiles the player needs
  // right now jump the queue.
  const tileTraffic = createTileTraffic(config.tileCache, app.isPackaged ? app.getVersion() : undefined);
  /** @type {(options: import('drone-path-engine/tiles').WarmOptions) => Promise<import('drone-path-engine/tiles').PrefetchStats>} */
  const tilePrefetch = (options) => tileTraffic.stream(options);
  const execFileAsync = promisify(execFile);
  controller.attachSession(
    createAppSession({
      config,
      pickFile: () => pickRecording(controller),
      io: nodeSessionIo,
      log,
      onPreparing: () => controller.sendToWindow(IPC_EVENT_CHANNELS.onPreparing),
      onPrepareProgress: (progress) =>
        controller.sendToWindow(IPC_EVENT_CHANNELS.onPrepareProgress, progress),
      readSharpness: readArchiveSharpness,
      loadOfflineSession: loadOfflineArchiveSession,
      extractStillFrame: async (videoPath, outPath, tSec) => {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        await execFileAsync(
          tools.ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-ss', String(tSec), '-i', videoPath, '-frames:v', '1', '-y', outPath],
          { windowsHide: true },
        );
      },
    }),
  );
  const posters = createArchivePosters({
    cacheDir: archivePosterCacheDir(),
    getTools: async () => tools,
    log,
  });
  controller.attachArchivePosters(posters);
  controller.attachArchiveService(
    createArchiveService({
      getRoots: () => controller.getArchiveRoots(),
      addRootState: (dir) => controller.addArchiveRootState(dir),
      removeRootState: (dir) => controller.removeArchiveRootState(dir),
      onScanProgress: (progress) =>
        controller.sendToWindow(IPC_EVENT_CHANNELS.onArchiveScanProgress, progress),
      onSharpnessProgress: (progress) =>
        controller.sendToWindow(IPC_EVENT_CHANNELS.onSharpnessProgress, progress),
      log,
      deps: {
        getTools: async () => tools,
        registerPoster: (clip) => posters.register(clip),
      },
    }),
  );
  controller.attachExportRunner(
    createExportRunner({
      io: nodeExportIo,
      log,
      onCapture: (progress) =>
        controller.sendToWindow(IPC_EVENT_CHANNELS.onExportCapture, progress),
      onDone: (outcome) => controller.handleExportDone(outcome),
      // An export warms tiles next to the live app: same queue, same budget.
      deps: { prefetchTiles: tilePrefetch },
    }),
  );
  controller.attachPresetsStore(createMapPresetsStore(mapPresetsDir(), log));
  controller.attachRenderQueue(
    createRenderQueue({
      io: nodeRenderQueueIo,
      log,
      onUpdate: (state) => controller.handleRenderQueueUpdate(state),
      onItemDone: (outPath, sidecarPath) =>
        controller.handleRenderQueueItemDone(outPath, sidecarPath),
      deps: { prefetchTiles: tilePrefetch },
    }),
  );
  return tileTraffic;

}

/**
 * @param {HeaderSession} targetSession
 * @param {string} csp
 * @param {string | null} [devUrl]
 */
export function installSecurityHeaders(targetSession, csp, devUrl = null) {
  targetSession.webRequest.onHeadersReceived((details, callback) => {
    if (!shouldApplySecurityHeaders(details.url, devUrl)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({ responseHeaders: applySecurityHeaders(details.responseHeaders ?? {}, csp) });
  });
}

/**
 * @param {ShellController} controller
 * @param {ReturnType<typeof createTileTraffic>} tileTraffic
 * @param {string} csp
 */
function installProtocolHandler(controller, tileTraffic, csp) {
  protocol.handle(SCHEME, (request) =>
    handleRequest(controller, tileTraffic, request, csp).catch((e) => {
      log(`scheme error: ${errorMessage(e)}`);
      return new Response('internal error', {
        status: 500,
        headers: withResponseSecurityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }, csp),
      });
    }),
  );
}

/** @param {string | null} devUrl */
function ensureUiExport(devUrl) {
  if (devUrl === null && !fs.existsSync(path.join(exportRoot, 'index.html'))) {
    throw new Error('ui export missing; run "npm run build" first');
  }
}

/**
 * @param {NavigationWebContents} webContents
 * @param {string | null} devUrl
 */
export function installNavigationGuards(webContents, devUrl) {
  /**
   * @param {{ preventDefault(): void }} event
   * @param {string} url
   */
  const guard = (event, url) => {
    if (!isAllowedAppUrl(url, devUrl)) event.preventDefault();
  };
  webContents.on('will-navigate', guard);
  webContents.on('will-redirect', guard);
}

/**
 * @param {ShellController} controller
 * @param {string | null} devUrl
 * @returns {BrowserWindow}
 */
function createWindow(controller, devUrl) {
  // The in-app menu bar owns all workspace commands; a native Alt/F10 menu
  // would compete with it, so none is installed (Windows and Linux).
  Menu.setApplicationMenu(null);
  const t = controller.translator();
  const win = new BrowserWindow({
    width: 1620,
    height: 960,
    minWidth: 1000,
    minHeight: 700,
    // Match --page in ui/app/globals.css so startup shows one background.
    backgroundColor: '#232323',
    // The loaded page's <title> takes over after load (ui/app/layout.tsx).
    title: t('app.title'),
    // Windows renders an ICO best, Linux a PNG (Electron docs); both are
    // derived from build/icon-master.png (see build/README.md).
    icon:
      process.platform === 'win32'
        ? path.join(import.meta.dirname, '..', 'build', 'icon.ico')
        : path.join(import.meta.dirname, '..', 'build', 'icons', '256x256.png'),
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  controller.setWindow(win);
  win.on('closed', () => {
    stopExportPrompter.answer(false);
    controller.setWindow(null);
  });
  // Web links (e.g. in the user manual) open in the system browser, never in
  // a second app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  installNavigationGuards(win.webContents, devUrl);
  return win;
}

// Closing the window must not silently kill a running export and strand
// minutes of work; the user chooses between stopping and keeping it.
/**
 * @param {ShellWindow} win
 * @param {ShellController} controller
 */
export function installCloseGuard(win, controller) {
  win.on('close', (e) => controller.closeGuard.onWindowClose(e));
}

async function startup() {
  const systemLanguages = app.getPreferredSystemLanguages();
  const stateStore = createAppStateStore(appStateFile(), log);
  const initialAppState = stateStore.read();
  /** @type {ShellController | null} */
  let controller = null;
  // The window is the app: closing it quits. A still-running export delays the
  // quit until its job has settled and cleaned up after itself.
  app.on('window-all-closed', () => {
    if (controller) controller.closeGuard.onWindowAllClosed();
    else app.quit();
  });
  app.on('will-quit', () => {
    controller?.attachArchiveService(null);
  });
  try {
    const devUrl = resolveDevUrl(process.argv, app.isPackaged);
    const resolved = resolveDesktopConfig();
    controller = createShellController({
      config: resolved.config,
      appState: initialAppState,
      stateStore,
      systemLanguages,
      dirExists: (dirPath) => fs.existsSync(dirPath),
      confirmStopExport: stopExportPrompter.confirm,
      dismissStopExportPrompt: () => stopExportPrompter.answer(false),
      quitApp: () => app.quit(),
      log,
      aiLauncher: resolveBundledMcpLauncher({
        execPath: process.execPath,
        isPackaged: app.isPackaged,
        mainScriptPath: path.join(import.meta.dirname, 'main.mjs'),
        platform: process.platform,
        appImagePath: process.env.APPIMAGE,
        portableExecutablePath: process.env.PORTABLE_EXECUTABLE_FILE,
        defaultArchiveDbPath: archiveDbPath(),
      }),
    });
    const tileTraffic = await initServices(controller);
    controller.attachUpdates(
      initUpdates({
        log,
        onReady: () => {
          // Buffered: the cache fast path can announce before the renderer
          // subscribes, and the state handler replays it on mount.
          controller?.markUpdateReady();
          controller?.sendToWindow(IPC_EVENT_CHANNELS.onUpdateReady);
        },
      }),
    );
    registerIpcHandlers(controller.ipc, {
      devUrl,
      log,
      onStopExportResponse: stopExportPrompter.answer,
      onStopExportAck: stopExportPrompter.acknowledge,
    });
    ensureUiExport(devUrl);
    const csp = buildRendererCsp({
      devUrl,
      scriptHashes: devUrl !== null ? [] : collectExportScriptHashes(exportRoot),
    });
    installSecurityHeaders(session.defaultSession, csp, devUrl);
    installProtocolHandler(controller, tileTraffic, csp);
    const win = createWindow(controller, devUrl);
    installCloseGuard(win, controller);
    await win.loadURL(devUrl ?? `${APP_ORIGIN}/`);
  } catch (e) {
    const locale = controller
      ? controller.locale()
      : resolveLocale(initialAppState.language, systemLanguages);
    fail(locale, e);
  }
}

function installElectronFallbackBrowser() {
  registerFallbackBrowserLauncher({
    label: 'electron-bundled',
    launch: () =>
      createElectronRenderBrowser({
        whenReady: () => app.whenReady(),
        createWindow: ({ width, height }) =>
          new BrowserWindow({
            width,
            height,
            useContentSize: true,
            show: false,
            frame: false,
            webPreferences: {
              offscreen: true,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          }),
      }),
  });
}

/**
 * Runs the bundled headless stdio MCP server without creating any window.
 * @param {string[]} args
 */
async function runDesktopMcp(args) {
  // Closing a hidden offscreen fallback render window must not trigger
  // Electron's default quit-on-last-window-closed behavior while stdio MCP is active.
  app.on('window-all-closed', () => {});
  try {
    const appState = readAppState(appStateFile(), log);
    const verifiedRoots = enforceDesktopMcpAllowedRoots(args, appState.aiAllowedFolders);
    const canonicalArgs = rewriteDesktopMcpArgsWithAllowedRoots(args, verifiedRoots);
    installElectronFallbackBrowser();
    const mcpModulePath = resolveBundledMcpModulePath(import.meta.dirname);
    const { runMcp } = await import(pathToFileURL(mcpModulePath).href);
    await runMcp(canonicalArgs);
    app.exit(0);
  } catch (e) {
    process.stderr.write(`${ERROR_PREFIX}${errorMessage(e)}\n`);
    app.exit(1);
  }
}

if (mcpArgs !== null) {
  app.dock?.hide?.();
  void runDesktopMcp(mcpArgs);
} else {
  installElectronFallbackBrowser();
  app.whenReady().then(startup);
}
