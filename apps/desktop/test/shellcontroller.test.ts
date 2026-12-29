import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG, settingsPatchOf } from 'drone-path-engine/config';
import { parsePickRequest } from '../src/appsession.js';
import type { AppSession, PickResult } from '../src/appsession.js';
import { emptyAppState } from '../src/appstate.js';
import type { AppState } from '../src/appstate.js';
import { createShellController } from '../src/shellcontroller.js';
import type { AppStateStore, ExportRunnerPort, ShellWindow } from '../src/shellcontroller.js';

function makeStore(initial: AppState = emptyAppState()): {
  store: AppStateStore;
  readSpy: ReturnType<typeof vi.fn>;
  writeSpy: ReturnType<typeof vi.fn>;
  saveSafelySpy: ReturnType<typeof vi.fn>;
  current: () => AppState;
} {
  let state = initial;
  const readSpy = vi.fn(() => state);
  const writeSpy = vi.fn((next: AppState) => {
    state = next;
  });
  const saveSafelySpy = vi.fn((next: AppState) => {
    state = next;
  });
  return {
    store: { read: readSpy, write: writeSpy, saveSafely: saveSafelySpy },
    readSpy,
    writeSpy,
    saveSafelySpy,
    current: () => state,
  };
}

function makeController(overrides: {
  appState?: AppState;
  stateStore?: AppStateStore;
  dirExists?: (dir: string) => boolean;
  systemLanguages?: string[];
} = {}) {
  const { store } = makeStore(overrides.appState);
  const log = vi.fn();
  const quitApp = vi.fn();
  const controller = createShellController({
    config: DEFAULT_CONFIG,
    appState: overrides.appState,
    stateStore: overrides.stateStore ?? store,
    systemLanguages: overrides.systemLanguages ?? ['en-US'],
    dirExists: overrides.dirExists ?? (() => true),
    confirmStopExport: async () => false,
    quitApp,
    log,
  });
  return { controller, log, quitApp };
}

describe('createShellController settings and language persistence', () => {
  it('applies valid settings immediately and persists best-effort', () => {
    const { store, saveSafelySpy } = makeStore();
    saveSafelySpy.mockImplementation(() => {
      // Simulate best-effort persistence absorbing a disk failure internally.
    });
    const { controller } = makeController({ stateStore: store });
    const patch = { ...settingsPatchOf(DEFAULT_CONFIG), style: 'topo' as const, zoom: 15 };

    controller.ipc.saveSettings(patch);

    expect(controller.getConfig().style).toBe('topo');
    expect(controller.ipc.getSettings().zoom).toBe(15);
    expect(saveSafelySpy).toHaveBeenCalledWith(expect.objectContaining({ settings: patch }));
  });

  it('rejects invalid settings without modifying config or persisting', () => {
    const { store, saveSafelySpy } = makeStore();
    const { controller } = makeController({ stateStore: store });

    expect(() => controller.ipc.saveSettings({ style: 'bogus' })).toThrow();
    expect(controller.getConfig()).toEqual(DEFAULT_CONFIG);
    expect(saveSafelySpy).not.toHaveBeenCalled();
  });

  it('keeps the previous language preference when strict persistence fails', () => {
    const { store, writeSpy } = makeStore({ ...emptyAppState(), language: 'de' });
    writeSpy.mockImplementationOnce(() => {
      throw new Error('cannot write app state');
    });
    const { controller } = makeController({
      appState: { ...emptyAppState(), language: 'de' },
      stateStore: store,
    });

    expect(() => controller.ipc.saveLanguage('es')).toThrow('cannot write app state');
    expect(controller.ipc.getLanguage()).toEqual({ preference: 'de', locale: 'de' });
  });

  it('rejects unsupported and retired locales before writing state', () => {
    const { store, writeSpy } = makeStore();
    const { controller } = makeController({ stateStore: store });

    for (const invalid of ['und', 'ja', 'fr']) {
      expect(() => controller.ipc.saveLanguage(invalid)).toThrow('invalid app language');
    }
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it('persists remembered open dir only when the directory still exists', () => {
    const { store, saveSafelySpy } = makeStore();
    let exists = true;
    const { controller } = makeController({ stateStore: store, dirExists: () => exists });
    const video = path.resolve('clips', 'flight.mp4');

    controller.rememberPickedFile(video);
    expect(saveSafelySpy).toHaveBeenCalledWith(
      expect.objectContaining({ lastOpenDir: path.dirname(video) }),
    );
    expect(controller.rememberedOpenDir()).toBe(path.dirname(video));

    exists = false;
    expect(controller.rememberedOpenDir()).toBeUndefined();
  });

  it('defaults reviewTelemetry to true and persists toggles independently of export HUD', () => {
    const { store, saveSafelySpy } = makeStore();
    const { controller } = makeController({ stateStore: store });

    expect(controller.ipc.getReviewTelemetry()).toBe(true);
    const initialHud = { ...controller.getConfig().hud };

    controller.ipc.saveReviewTelemetry(false);
    expect(controller.ipc.getReviewTelemetry()).toBe(false);
    expect(controller.getConfig().hud).toEqual(initialHud);
    expect(saveSafelySpy).toHaveBeenCalledWith(expect.objectContaining({ reviewTelemetry: false }));

    controller.ipc.saveReviewTelemetry(true);
    expect(controller.ipc.getReviewTelemetry()).toBe(true);
  });

  it('rejects non-boolean reviewTelemetry values without persisting', () => {
    const { store, saveSafelySpy } = makeStore();
    const { controller } = makeController({ stateStore: store });

    expect(() => controller.ipc.saveReviewTelemetry('off')).toThrow('invalid review telemetry');
    expect(controller.ipc.getReviewTelemetry()).toBe(true);
    expect(saveSafelySpy).not.toHaveBeenCalled();
  });

  it('defaults reviewTelemetryPlacement to outside and persists changes independently of export HUD', () => {
    const { store, saveSafelySpy } = makeStore();
    const { controller } = makeController({ stateStore: store });

    expect(controller.ipc.getReviewTelemetryPlacement()).toBe('outside');
    const initialHud = { ...controller.getConfig().hud };

    controller.ipc.saveReviewTelemetryPlacement('footage');
    expect(controller.ipc.getReviewTelemetryPlacement()).toBe('footage');
    expect(controller.getConfig().hud).toEqual(initialHud);
    expect(saveSafelySpy).toHaveBeenCalledWith(
      expect.objectContaining({ reviewTelemetryPlacement: 'footage' }),
    );

    controller.ipc.saveReviewTelemetryPlacement('map');
    expect(controller.ipc.getReviewTelemetryPlacement()).toBe('map');
    expect(controller.getConfig().hud).toEqual(initialHud);

    controller.ipc.saveReviewTelemetryPlacement('outside');
    expect(controller.ipc.getReviewTelemetryPlacement()).toBe('outside');
  });

  it('rejects invalid reviewTelemetryPlacement values without persisting', () => {
    const { store, saveSafelySpy } = makeStore();
    const { controller } = makeController({ stateStore: store });

    expect(() => controller.ipc.saveReviewTelemetryPlacement('corner')).toThrow(
      'invalid review telemetry placement',
    );
    expect(controller.ipc.getReviewTelemetryPlacement()).toBe('outside');
    expect(saveSafelySpy).not.toHaveBeenCalled();
  });
});

describe('createShellController IPC coordination and update state', () => {
  it('clears pending output approvals after a successful recording pick', async () => {
    const { controller } = makeController();
    const video = path.resolve('clips', 'flight.mp4');
    const out = path.resolve('clips', 'out', 'flight_map.mp4');
    const session: AppSession = {
      pick: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
      openFile: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
      getSession: () => null,
      videoPath: () => video,
      saveTrack: vi.fn(),
    };
    const runner: ExportRunnerPort = {
      start: vi.fn(),
      cancel: vi.fn(),
      running: () => false,
    };
    controller.attachSession(session);
    controller.attachExportRunner(runner);

    controller.ipc.approveExportOut(out);
    await controller.ipc.pickRecording({ settings: settingsPatchOf(DEFAULT_CONFIG) });

    expect(() => controller.ipc.startExport({ outPath: out, config: {} })).toThrow(
      'output path was not approved by save dialog',
    );
    expect(runner.start).not.toHaveBeenCalled();
  });

  it('tracks update readiness and forwards restart failures to the live window', () => {
    const { controller } = makeController();
    expect(controller.ipc.getUpdateState()).toEqual({ ready: false });
    expect(controller.ipc.restartUpdate()).toEqual({
      ok: false,
      code: 'UPDATES_UNAVAILABLE',
      detail: 'this build does not self-update',
    });

    const sent: Array<{ channel: string; payload: unknown }> = [];
    const win: ShellWindow = {
      on: vi.fn(),
      isDestroyed: () => false,
      close: vi.fn(),
      webContents: {
        send: (channel, payload) => sent.push({ channel, payload }),
      },
    };
    controller.setWindow(win);
    controller.markUpdateReady();
    expect(controller.ipc.getUpdateState()).toEqual({ ready: true });

    controller.attachUpdates({
      restart: ({ onError }) => {
        onError({ code: 'UPDATE_RESTART_FAILED', detail: 'installer failed' });
        return { ok: true };
      },
    });
    expect(controller.ipc.restartUpdate()).toEqual({ ok: true });
    expect(sent).toEqual([
      {
        channel: 'dronepath:update:restart-failed',
        payload: { code: 'UPDATE_RESTART_FAILED', detail: 'installer failed' },
      },
    ]);
  });

  it('opens archive clips via session.openFile, clears pending outputs, and reports offline clips', async () => {
    const { controller } = makeController();
    const video = path.resolve('clips', 'flight.mp4');
    const out = path.resolve('clips', 'out', 'flight_map.mp4');
    const session: AppSession = {
      pick: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
      openFile: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
      getSession: () => null,
      videoPath: () => video,
      saveTrack: vi.fn(),
    };
    const runner: ExportRunnerPort = {
      start: vi.fn(),
      cancel: vi.fn(),
      running: () => false,
    };
    let exists = true;
    let availability: 'online' | 'offline' | null = 'online';
    const pruneOffline = vi.fn(() => 3);
    const exportArchive = vi.fn();
    controller.attachSession(session);
    controller.attachExportRunner(runner);
    controller.attachArchiveService({
      listRoots: () => [],
      addRoot: () => [],
      removeRoot: () => [],
      scan: async () => ({ scanned: 0 }),
      cancelScan: () => {},
      query: () => ({ flights: [], totalCount: 0, offlineCount: 0 }),
      queryClipPaths: () => [],
      tagState: () => ({ revision: 0 }),
      editTag: vi.fn(),
      setFlightName: vi.fn(),
      findAtPoint: () => [],
      findShotsAtPoint: () => [],
      readPointFraming: () => [],
      exportArchive,
      pruneOffline,
      resetIndex: () => {},
      clipAvailability: () => availability,
      fileExists: () => exists,
    });

    controller.ipc.approveExportOut(out);
    await expect(
      controller.ipc.openArchiveClip({
        path: video,
        settings: settingsPatchOf(DEFAULT_CONFIG),
        seekSec: 5,
      }),
    ).resolves.toEqual({ ok: true });
    expect(session.openFile).toHaveBeenCalledWith(
      video,
      parsePickRequest({ settings: settingsPatchOf(DEFAULT_CONFIG) }),
    );
    expect(() => controller.ipc.startExport({ outPath: out, config: {} })).toThrow(
      'output path was not approved by save dialog',
    );

    exists = false;
    await expect(
      controller.ipc.openArchiveClip({
        path: video,
        settings: settingsPatchOf(DEFAULT_CONFIG),
      }),
    ).rejects.toMatchObject({
      code: 'ARCHIVE_CLIP_OFFLINE',
      params: { name: 'flight.mp4', path: video },
    });

    exists = true;
    availability = 'offline';
    await expect(
      controller.ipc.openArchiveClip({
        path: video,
        settings: settingsPatchOf(DEFAULT_CONFIG),
      }),
    ).rejects.toMatchObject({
      code: 'ARCHIVE_CLIP_OFFLINE',
      params: { name: 'flight.mp4', path: video },
    });

    expect(controller.ipc.pruneArchiveOffline()).toBe(3);
    expect(pruneOffline).toHaveBeenCalledTimes(1);
  });

  it('reports a missing archive photo as an offline clip', async () => {
    const { controller } = makeController();
    const photo = path.resolve('clips', 'DJI_0001.JPG');
    const session: AppSession = {
      pick: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
      openFile: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
      getSession: () => null,
      videoPath: () => photo,
      saveTrack: vi.fn(),
    };
    controller.attachSession(session);
    controller.attachArchiveService({
      listRoots: () => [],
      addRoot: () => [],
      removeRoot: () => [],
      scan: async () => ({ scanned: 0 }),
      cancelScan: () => {},
      query: () => ({ flights: [], totalCount: 0, offlineCount: 0 }),
      queryClipPaths: () => [],
      tagState: () => ({ revision: 0 }),
      editTag: vi.fn(),
      setFlightName: vi.fn(),
      findAtPoint: () => [],
      findShotsAtPoint: () => [],
      readPointFraming: () => [],
      exportArchive: vi.fn(),
      pruneOffline: () => 0,
      resetIndex: () => {},
      clipAvailability: () => 'online',
      fileExists: () => false,
    });

    await expect(
      controller.ipc.openArchiveClip({ path: photo, settings: settingsPatchOf(DEFAULT_CONFIG) }),
    ).rejects.toMatchObject({
      code: 'ARCHIVE_CLIP_OFFLINE',
      params: { name: 'DJI_0001.JPG', path: photo },
    });
    expect(session.openFile).toHaveBeenCalledWith(
      photo,
      expect.objectContaining({ offlineOnly: true }),
    );
  });

  it('validates revealArchiveClip, archive export approvals, and poster resolution', async () => {
    const { controller } = makeController();
    const video = path.resolve('clips', 'flight.mp4');
    const archiveOut = path.resolve('clips', 'archive.gpx');
    let availability: 'online' | 'offline' | null = 'online';
    let exists = true;
    const exportArchive = vi.fn();

    controller.attachArchiveService({
      listRoots: () => [],
      addRoot: () => [],
      removeRoot: () => [],
      scan: async () => ({ scanned: 0 }),
      cancelScan: () => {},
      query: () => ({ flights: [], totalCount: 0, offlineCount: 0 }),
      queryClipPaths: () => [],
      tagState: () => ({ revision: 0 }),
      editTag: vi.fn(),
      setFlightName: vi.fn(),
      findAtPoint: () => [],
      findShotsAtPoint: () => [],
      readPointFraming: () => [],
      exportArchive,
      pruneOffline: () => 0,
      resetIndex: () => {},
      clipAvailability: () => availability,
      fileExists: () => exists,
    });

    expect(() => controller.ipc.resolveArchiveClipForReveal('')).toThrow(
      expect.objectContaining({ code: 'INVALID_REQUEST' }),
    );
    expect(controller.ipc.resolveArchiveClipForReveal(video)).toBe(video);

    availability = null;
    expect(() => controller.ipc.resolveArchiveClipForReveal(video)).toThrow(
      expect.objectContaining({ code: 'FS_NOT_FOUND' }),
    );

    availability = 'offline';
    expect(() => controller.ipc.resolveArchiveClipForReveal(video)).toThrow(
      expect.objectContaining({ code: 'ARCHIVE_CLIP_OFFLINE' }),
    );

    availability = 'online';
    exists = false;
    expect(() => controller.ipc.resolveArchiveClipForReveal(video)).toThrow(
      expect.objectContaining({ code: 'ARCHIVE_CLIP_OFFLINE' }),
    );

    expect(controller.ipc.beginArchiveExportPick('html')).toMatchObject({
      format: 'html',
      defaultPath: expect.stringMatching(/archive\.html$/),
    });
    expect(() => controller.ipc.beginArchiveExportPick('exe')).toThrow(
      expect.objectContaining({ code: 'INVALID_REQUEST' }),
    );

    controller.ipc.approveArchiveExportOut(archiveOut);
    expect(() => controller.ipc.exportArchive({ outPath: archiveOut, format: 'html' })).toThrow(
      expect.objectContaining({ code: 'INVALID_REQUEST' }),
    );
    // Validation failure did not consume the pending approval.
    expect(controller.ipc.exportArchive({ outPath: archiveOut, format: 'gpx' })).toBe(archiveOut);
    expect(exportArchive).toHaveBeenCalledWith({ outPath: archiveOut, format: 'gpx' });
    expect(controller.ipc.resolveKnownOutput({ out: archiveOut })).toBe(archiveOut);

    await expect(controller.resolveArchivePoster('0123456789abcdef')).resolves.toBeNull();
    await expect(controller.resolveArchivePreview('0123456789abcdef')).resolves.toBeNull();
    const resolvePoster = vi.fn(async () => '/cache/poster.jpg');
    const resolvePreview = vi.fn(async () => '/cache/preview.jpg');
    controller.attachArchivePosters({ register: vi.fn(), resolvePoster, resolvePreview });
    await expect(controller.resolveArchivePoster('0123456789abcdef')).resolves.toBe('/cache/poster.jpg');
    await expect(controller.resolveArchivePreview('0123456789abcdef')).resolves.toBe('/cache/preview.jpg');
    expect(resolvePreview).toHaveBeenCalledWith('0123456789abcdef');
  });
});
