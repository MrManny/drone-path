import { describe, expect, it, vi } from 'vitest';

import {
  createAppSession,
  frameExactDuration,
  parseOpenArchiveClipRequest,
  parsePickRequest,
  parseSaveNleMarkersRequest,
  parseTrackSaveRequest,
  prepareUiSession,
} from '../src/appsession.js';
import type {
  AppSessionOptions,
  PickRequest,
  PreparedUiSession,
  PrepareUiSessionFn,
  SessionIo,
  UiSession,
} from '../src/appsession.js';
import { nodeSessionIo } from '../src/shellio.js';
import type { RenderConfig } from 'drone-path-engine/config';
import { processRecording } from 'drone-path-engine/pipeline';
import type { PrepareProgress } from 'drone-path-engine/pipeline';
import { ERR_NO_TELEMETRY, codedError } from 'drone-path-core/errors';
import { TelemetryDocumentSchema } from 'drone-path-core/telemetry-json';
import type { TelemetryDocumentInput } from 'drone-path-core/telemetry-json';
import type { PrefetchStats, WarmOptions } from 'drone-path-engine/tiles';
import { stubDeps, testConfig } from '../../../test/fixtures/engine.js';
import {
  cleanupTmpDirs,
  loadedTelemetry,
  probeFixture,
  telemetryFixture,
  tmpDir,
} from '../../../test/fixtures/core.js';
import fs from 'node:fs';
import path from 'node:path';

import { afterEach } from 'vitest';

const CONFIG = {} as RenderConfig;
const SESSION = { scene: {}, video: {} } as unknown as UiSession;
const TELEMETRY = {
  source: 'srt',
  headingMode: 'cog',
  frameCount: 3,
  frames: [],
  headingDeg: [90, 91, 92],
} as unknown as TelemetryDocumentInput;
const PREPARED: PreparedUiSession = {
  session: SESSION,
  telemetry: TELEMETRY,
  track: { records: [], fpsValue: 30, frameCount: 3 },
};

const REQUEST: PickRequest = {
  settings: {
    style: 'satellite',
    view: 'overview',
    zoom: 0,
    zoomOut: 0,
    hud: { heading: true, alt: false, speed: false },
    headingFormat: 'arrow',
    hudScale: 1,
    hudPosition: 'top-left',
    trailColor: null,
  },
};

const PROBE = probeFixture({
  fps: { num: 30000, den: 1001, value: 29.97, str: '30000/1001' },
  frames: 300,
  durationSec: 10.01,
  width: 1920,
  height: 1080,
});

describe('frameExactDuration', () => {
  it('takes the duration from the frame-exact count and rate', () => {
    expect(frameExactDuration(PROBE)).toBe(300 / 29.97);
  });

  it('ignores the container duration the probe reports alongside', () => {
    const probe = {
      ...PROBE,
      fps: { num: 30, den: 1, value: 30, str: '30' },
      frames: 90,
    };
    expect(frameExactDuration(probe)).toBe(3);
    expect(probe.durationSec).not.toBe(3);
  });
});

function mp4(name = 'clip.mp4'): string {
  const file = path.join(tmpDir(), name);
  fs.writeFileSync(file, Buffer.from('video'));
  return file;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  cleanupTmpDirs();
});

function makeSession(options: Omit<AppSessionOptions, 'io'> & { io?: SessionIo }) {
  return createAppSession({ io: nodeSessionIo, ...options });
}

describe('createAppSession', () => {
  it('attaches stored sharpness only to the recording it belongs to', async () => {
    const archived = mp4('archived.mp4');
    const standalone = mp4('standalone.mp4');
    const sharpness = [{ tSec: 0, sharpnessScore: 82 }];
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => archived,
      prepare: async () => PREPARED,
      readSharpness: (file) => file === archived ? sharpness : undefined,
    });
    expect(await session.pick(REQUEST)).toEqual({ ok: true });
    expect(session.getSession()?.sharpness).toEqual(sharpness);
    expect(await session.openFile(standalone, REQUEST)).toEqual({ ok: true });
    expect(session.getSession()?.sharpness).toBeUndefined();
  });

  it('prepares a picked recording and holds its session', async () => {
    const file = mp4();
    const prepare = vi.fn(async (): Promise<PreparedUiSession> => PREPARED);
    const session = makeSession({ config: CONFIG, pickFile: async () => file, prepare });

    expect(await session.pick(REQUEST)).toEqual({ ok: true });
    expect(prepare).toHaveBeenCalledWith(
      file,
      { ...CONFIG, ...REQUEST.settings },
      expect.any(Function),
      expect.any(Function),
    );
    expect(session.getSession()).toBe(SESSION);
    expect(session.videoPath()).toBe(file);
  });

  it('uses injected SessionIo without touching the real filesystem', async () => {
    const virtualFile = path.resolve('virtual', 'flight.mp4');
    const writeTrack = vi.fn();
    const writePhotoTrack = vi.fn();
    const io: SessionIo = {
      isFile: (candidate) => candidate === virtualFile,
      writeTrack,
      writePhotoTrack,
    };
    const prepare = vi.fn(async (): Promise<PreparedUiSession> => PREPARED);
    const session = createAppSession({ config: CONFIG, pickFile: async () => virtualFile, io, prepare });

    expect(await session.pick(REQUEST)).toEqual({ ok: true });
    session.saveTrack(path.resolve('virtual', 'out.json'));
    expect(writeTrack).toHaveBeenCalledWith(
      path.resolve('virtual', 'out.json'),
      { document: PREPARED.telemetry, track: PREPARED.track },
    );
  });

  it('reports a canceled dialog', async () => {
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => null,
      prepare: vi.fn(),
    });
    expect(await session.pick(REQUEST)).toEqual({ ok: false, canceled: true });
    expect(session.getSession()).toBeNull();
  });

  it('rejects non-mp4 picks', async () => {
    const file = path.join(tmpDir(), 'clip.mov');
    fs.writeFileSync(file, Buffer.from('video'));
    const prepare = vi.fn();
    const session = makeSession({ config: CONFIG, pickFile: async () => file, prepare });
    const result = await session.pick(REQUEST);
    expect(result).toEqual({
      ok: false,
      code: 'NOT_READABLE_MP4',
      detail: `not a readable .mp4 file: ${file}`,
      params: { name: 'clip.mov' },
    });
    expect(prepare).not.toHaveBeenCalled();
  });

  it('rejects a missing file', async () => {
    const missing = path.join(tmpDir(), 'gone.mp4');
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => missing,
      prepare: vi.fn(),
    });
    expect(await session.pick(REQUEST)).toEqual({
      ok: false,
      code: 'NOT_READABLE_MP4',
      detail: `not a readable .mp4 file: ${missing}`,
      params: { name: 'gone.mp4' },
    });
  });

  it('surfaces preparation failures and keeps no session', async () => {
    const file = mp4();
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => file,
      prepare: vi.fn(async () => {
        throw new Error('probe failed');
      }),
    });
    const result = await session.pick(REQUEST);
    expect(result).toEqual({ ok: false, code: 'BACKEND_ERROR', detail: 'probe failed' });
    expect(session.getSession()).toBeNull();
    expect(session.videoPath()).toBeNull();
  });

  it('keeps the previous session when a new pick fails', async () => {
    const first = mp4('first.mp4');
    const prepare = vi.fn(async (): Promise<PreparedUiSession> => PREPARED);
    let pickFile = async (): Promise<string | null> => first;
    const session = makeSession({ config: CONFIG, pickFile: () => pickFile(), prepare });
    await session.pick(REQUEST);
    pickFile = async (): Promise<string | null> => null;
    await session.pick(REQUEST);
    expect(session.getSession()).toBe(SESSION);
    expect(session.videoPath()).toBe(first);
  });

  it('refuses a pick while another is in progress', async () => {
    const file = mp4();
    let release = null as ((value: PreparedUiSession) => void) | null;
    const prepare = vi.fn(
      () =>
        new Promise<PreparedUiSession>((resolve) => {
          release = resolve;
        }),
    );
    const session = makeSession({ config: CONFIG, pickFile: async () => file, prepare });

    const first = session.pick(REQUEST);
    const second = await session.pick(REQUEST);
    expect(second).toEqual({
      ok: false,
      code: 'PICK_IN_PROGRESS',
      detail: 'a pick is already in progress',
    });
    if (release) release(PREPARED);
    expect(await first).toEqual({ ok: true });
  });

  it('opens a recording directly via openFile sharing validation, preparation, and concurrency guard', async () => {
    const file = mp4('archive-clip.mp4');
    const prepare = vi.fn(async (): Promise<PreparedUiSession> => PREPARED);
    const onPreparing = vi.fn();
    const session = makeSession({ config: CONFIG, pickFile: vi.fn(), prepare, onPreparing });

    expect(await session.openFile(file, REQUEST)).toEqual({ ok: true });
    expect(onPreparing).toHaveBeenCalledWith(file);
    expect(session.getSession()).toBe(SESSION);
    expect(session.videoPath()).toBe(file);

    const missing = path.join(tmpDir(), 'missing.mp4');
    expect(await session.openFile(missing, REQUEST)).toEqual({
      ok: false,
      code: 'NOT_READABLE_MP4',
      detail: `not a readable .mp4 file: ${missing}`,
      params: { name: 'missing.mp4' },
    });
  });
});

describe('parseOpenArchiveClipRequest', () => {
  it('accepts path, settings, and optional seekSec', () => {
    expect(
      parseOpenArchiveClipRequest({ path: '/clips/a.mp4', settings: REQUEST.settings, seekSec: 12.5 }),
    ).toEqual({ path: '/clips/a.mp4', settings: REQUEST.settings, seekSec: 12.5 });
    expect(
      parseOpenArchiveClipRequest({ path: '/clips/a.mp4', settings: REQUEST.settings }),
    ).toEqual({ path: '/clips/a.mp4', settings: REQUEST.settings });
  });

  it('rejects empty path, negative seekSec, and unknown keys', () => {
    expect(() => parseOpenArchiveClipRequest({ path: '', settings: REQUEST.settings })).toThrow();
    expect(() =>
      parseOpenArchiveClipRequest({ path: '/clips/a.mp4', settings: REQUEST.settings, seekSec: -1 }),
    ).toThrow();
    expect(() =>
      parseOpenArchiveClipRequest({ path: '/clips/a.mp4', settings: REQUEST.settings, extra: true }),
    ).toThrow();
  });
});

describe('parseSaveNleMarkersRequest', () => {
  it('accepts marker items carrying the shared boundary fields', () => {
    const outPath = path.join(tmpDir(), 'markers.csv');
    expect(
      parseSaveNleMarkersRequest({
        outPath,
        format: 'csv',
        markers: [{ startSec: 1, endSec: 6, label: 'Orbit', note: 'smooth', color: 'Blue' }],
      }),
    ).toEqual({
      outPath,
      format: 'csv',
      markers: [{ startSec: 1, endSec: 6, label: 'Orbit', note: 'smooth', color: 'Blue' }],
    });
  });

  it('rejects marker items violating the shared boundary rules', () => {
    const outPath = path.join(tmpDir(), 'markers.csv');
    expect(() =>
      parseSaveNleMarkersRequest({ outPath, format: 'csv', markers: [{ startSec: -1, endSec: 6, label: 'Orbit' }] }),
    ).toThrow('Too small: expected number to be >=0');
    expect(() =>
      parseSaveNleMarkersRequest({ outPath, format: 'csv', markers: [{ startSec: 1, endSec: 6, label: '' }] }),
    ).toThrow('Too small: expected string to have >=1 characters');
    expect(() =>
      parseSaveNleMarkersRequest({ outPath, format: 'csv', markers: [{ startSec: 1, endSec: 6 }] }),
    ).toThrow('Invalid input: expected string, received undefined');
    expect(() =>
      parseSaveNleMarkersRequest({ outPath, format: 'csv', markers: [{ startSec: 1, endSec: 6, label: 'Orbit', bogus: true }] }),
    ).toThrow('unknown NLE marker item key bogus');
  });
});

describe('createAppSession onPreparing hook', () => {
  it('fires once with the picked path, before preparation starts', async () => {
    const file = mp4();
    const order: string[] = [];
    const onPreparing = vi.fn((videoPath: string) => {
      order.push(`preparing ${videoPath}`);
    });
    const prepare = vi.fn(async (): Promise<PreparedUiSession> => {
      order.push('prepare');
      return PREPARED;
    });
    const session = makeSession({ config: CONFIG, pickFile: async () => file, prepare, onPreparing });

    expect(await session.pick(REQUEST)).toEqual({ ok: true });
    expect(onPreparing).toHaveBeenCalledTimes(1);
    expect(order).toEqual([`preparing ${file}`, 'prepare']);
  });

  it('stays silent when the dialog is canceled', async () => {
    const onPreparing = vi.fn();
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => null,
      prepare: vi.fn(),
      onPreparing,
    });
    expect(await session.pick(REQUEST)).toEqual({ ok: false, canceled: true });
    expect(onPreparing).not.toHaveBeenCalled();
  });

  it('stays silent when the dialog itself fails', async () => {
    const onPreparing = vi.fn();
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => {
        throw new Error('dialog unavailable');
      },
      prepare: vi.fn(),
      onPreparing,
    });
    expect(await session.pick(REQUEST)).toEqual({
      ok: false,
      code: 'BACKEND_ERROR',
      detail: 'dialog unavailable',
    });
    expect(onPreparing).not.toHaveBeenCalled();
  });

  it('stays silent for a file that is not a readable recording', async () => {
    const file = path.join(tmpDir(), 'clip.mov');
    fs.writeFileSync(file, Buffer.from('video'));
    const onPreparing = vi.fn();
    const prepare = vi.fn();
    const session = makeSession({ config: CONFIG, pickFile: async () => file, prepare, onPreparing });
    expect((await session.pick(REQUEST)).ok).toBe(false);
    expect(onPreparing).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe('createAppSession onPrepareProgress hook', () => {
  const reported: PrepareProgress = {
    stage: 'plan',
    done: 2,
    total: 3,
  };

  it('hands the hook to preparation and forwards its reports', async () => {
    const file = mp4();
    const onPrepareProgress = vi.fn();
    const prepare = vi.fn<PrepareUiSessionFn>(async (_file, _config, _log, onProgress) => {
      onProgress?.(reported);
      return PREPARED;
    });
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => file,
      prepare,
      onPrepareProgress,
    });

    expect(await session.pick(REQUEST)).toEqual({ ok: true });
    expect(prepare).toHaveBeenCalledWith(
      file,
      { ...CONFIG, ...REQUEST.settings },
      expect.any(Function),
      onPrepareProgress,
    );
    expect(onPrepareProgress).toHaveBeenCalledTimes(1);
    expect(onPrepareProgress).toHaveBeenCalledWith(reported);
  });

  it('stays silent when the pick is rejected before preparation', async () => {
    const onPrepareProgress = vi.fn();
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => null,
      prepare: vi.fn(),
      onPrepareProgress,
    });
    expect(await session.pick(REQUEST)).toEqual({ ok: false, canceled: true });
    expect(onPrepareProgress).not.toHaveBeenCalled();
  });
});

describe('parsePickRequest', () => {
  const settings = {
    style: 'topo',
    view: 'follow',
    zoom: 12,
    zoomOut: 2,
    hud: { heading: false, alt: true, speed: true },
    headingFormat: 'arrow',
    hudScale: 1,
    hudPosition: 'top-left',
    trailColor: null,
  };

  it('takes the look settings off the renderer request', () => {
    expect(parsePickRequest({ settings })).toEqual({ settings });
  });

  it('takes the trail color along', () => {
    const withColor = { ...settings, trailColor: '#41f0ff' };
    expect(parsePickRequest({ settings: withColor })).toEqual({ settings: withColor });
  });

  it('takes headingFormat along and rejects unknown values', () => {
    const withDegrees = { ...settings, headingFormat: 'degrees' };
    expect(parsePickRequest({ settings: withDegrees })).toEqual({ settings: withDegrees });
    expect(() => parsePickRequest({ settings: { ...settings, headingFormat: 'compass' } })).toThrow(
      'unknown heading format: compass',
    );
  });

  it('defaults omitted hudScale to 1, forwards valid values, and rejects invalid values', () => {
    const { hudScale: _omitted, ...legacy } = settings;
    expect(parsePickRequest({ settings: legacy }).settings.hudScale).toBe(1);
    expect(parsePickRequest({ settings: { ...settings, hudScale: 1.5 } }).settings.hudScale).toBe(1.5);
    for (const bad of [0, 0.49, 2.51, 'large', null]) {
      expect(() => parsePickRequest({ settings: { ...settings, hudScale: bad } })).toThrow(
        /invalid value for hud-scale:.*between 0\.5 and 2\.5/,
      );
    }
  });

  it('defaults omitted hudPosition to top-left, forwards valid values, and rejects invalid values', () => {
    const { hudPosition: _omitted, ...legacy } = settings;
    expect(parsePickRequest({ settings: legacy }).settings.hudPosition).toBe('top-left');
    expect(
      parsePickRequest({ settings: { ...settings, hudPosition: 'bottom-right' } }).settings
        .hudPosition,
    ).toBe('bottom-right');
    for (const bad of ['center', 'middle', 123, null]) {
      expect(() => parsePickRequest({ settings: { ...settings, hudPosition: bad } })).toThrow(
        /unknown hud position:/,
      );
    }
  });

  it('rejects an unreadable trail color', () => {
    expect(() => parsePickRequest({ settings: { ...settings, trailColor: 'neon' } })).toThrow(
      'invalid value for trail color',
    );
  });

  it('rejects an unknown map style', () => {
    expect(() => parsePickRequest({ settings: { ...settings, style: 'paper' } })).toThrow(
      'unknown map style: paper',
    );
  });

  it('rejects an unknown view', () => {
    expect(() => parsePickRequest({ settings: { ...settings, view: 'chase' } })).toThrow(
      'unknown view: chase',
    );
  });

  it('rejects non-numeric and negative values', () => {
    expect(() => parsePickRequest({ settings: { ...settings, zoom: 'high' } })).toThrow();
    expect(() => parsePickRequest({ settings: { ...settings, zoom: -1 } })).toThrow(
      'zoom must be >= 0',
    );
    expect(() => parsePickRequest({ settings: { ...settings, zoomOut: -1 } })).toThrow(
      'zoom-out must be >= 0',
    );
  });

  it('rejects junk payloads', () => {
    expect(() => parsePickRequest(null)).toThrow('unknown map style');
    expect(() => parsePickRequest({})).toThrow('unknown map style');
  });
});

describe('prepareUiSession', () => {
  it('runs probe, telemetry and the view plan without waiting for tiles', async () => {
    const prefetchTiles = vi.fn(
      async ({ tiles }: WarmOptions): Promise<PrefetchStats> => ({
        downloaded: tiles.length,
        failed: 0,
        total: tiles.length,
      }),
    );
    const events: PrepareProgress[] = [];
    const config = testConfig();

    const ui = await prepareUiSession(
      'clips/flight.mp4',
      config,
      () => {},
      (progress) => events.push(progress),
      stubDeps({ prefetchTiles }),
    );

    expect(prefetchTiles).not.toHaveBeenCalled();
    expect(events.map((e) => e.stage)).toEqual(['probe', 'telemetry', 'plan']);
    expect(ui.session.bbox).toEqual(telemetryFixture().bbox);
    expect(ui.session.video.frames).toBe(probeFixture().frames);
    expect(ui.session.video.src).toContain('video');
    expect(ui.session.recordingDate).toBeUndefined();
    expect(ui.telemetry?.frameCount).toBe(probeFixture().frames);
    expect(ui.telemetry?.headingDeg).toEqual([90, 91, 92]);
  });

  it('includes the recording file name, absolute path, and MP4 creation time', async () => {
    const creationTime = '2026-06-15T10:00:00Z';
    const videoPath = 'clips/flight.mp4';
    const ui = await prepareUiSession(
      videoPath,
      testConfig(),
      () => {},
      undefined,
      stubDeps({ probe: probeFixture({ creationTime }) }),
    );

    expect(ui.session).toMatchObject({
      fileName: 'flight.mp4',
      filePath: path.resolve(videoPath),
      recordingDate: creationTime,
    });
  });

  it('fails the preparation when a stage fails', async () => {
    await expect(
      prepareUiSession(
        'clips/flight.mp4',
        testConfig(),
        () => {},
        undefined,
        stubDeps({
          loadTelemetry: async () => {
            throw new Error('telemetry unreadable');
          },
        }),
      ),
    ).rejects.toThrow('telemetry unreadable');
  });

  it('gives every loaded recording its own media URL (#160)', async () => {
    const uiA = await prepareUiSession('clips/flight-a.mp4', testConfig(), () => {}, undefined, stubDeps());
    const uiB = await prepareUiSession('clips/flight-b.mp4', testConfig(), () => {}, undefined, stubDeps());

    expect(uiA.session.video.src).not.toBe(uiB.session.video.src);
    expect(new URL(uiA.session.video.src).pathname).toBe('/media/video');
    expect(new URL(uiB.session.video.src).pathname).toBe('/media/video');
  });

  it('opens a recording without any telemetry source cleanly in no-map mode (#684)', async () => {
    const events: PrepareProgress[] = [];
    const logs: string[] = [];
    const probe = probeFixture({ frames: 60, creationTime: '2026-08-01T12:00:00Z' });
    const ui = await prepareUiSession(
      'clips/no-telemetry.mp4',
      testConfig(),
      (msg) => logs.push(msg),
      (progress) => events.push(progress),
      {
        ...stubDeps({ probe }),
        loadTelemetrySamples: async () => null,
      },
    );

    expect(events.map((e) => e.stage)).toEqual(['probe', 'telemetry']);
    expect(ui.session).toMatchObject({
      fileName: 'no-telemetry.mp4',
      filePath: path.resolve('clips/no-telemetry.mp4'),
      recordingDate: '2026-08-01T12:00:00Z',
      scene: null,
      bbox: null,
      video: { frames: 60, fps: probe.fps.value, width: probe.width, height: probe.height },
    });
    expect(ui.session.altitude).toBeUndefined();
    expect(ui.session.shots).toBeUndefined();
    expect(ui.telemetry).toBeNull();
    expect(ui.track).toBeNull();
    expect(logs.some((line) => line.includes('opening recording without map'))).toBe(true);
  });

  it('opens a CAM-meta recording without GPS fixes and preserves frame altitudes (#684)', async () => {
    const probe = probeFixture({
      frames: 4,
      fps: { num: 1, den: 1, value: 1, str: '1' },
      durationSec: 4,
    });
    const ui = await prepareUiSession(
      'clips/indoor-dvtm.mp4',
      testConfig(),
      () => {},
      undefined,
      {
        ...stubDeps({ probe }),
        loadTelemetrySamples: async () => ({
          samples: [],
          source: 'cammeta',
          method: 'dvtm-packets',
          noLock: 3,
          frameValues: [{ altRel: 1.5 }, { altRel: 2.5 }, { altRel: 3.5 }],
          trackValues: [
            { tSec: 0, lat: null, lng: null, altRel: 1.5 },
            { tSec: 1, lat: null, lng: null, altRel: 2.5 },
            { tSec: 3, lat: null, lng: null, altRel: 3.5 },
          ],
          protoFile: 'dvtm_NEO2.proto v02.00.07',
          gimbalDevice: null,
        }),
      },
    );

    expect(ui.session.scene).toBeNull();
    expect(ui.session.bbox).toBeNull();
    expect(ui.session.altitude).toEqual([1.5, 2.5, 3, 3.5]);
    expect(ui.session.shots).toBeUndefined();
    expect(ui.telemetry).toBeNull();
    expect(ui.track).toBeNull();
  });

  it('opens cleanly when loadTelemetry fails with NO_TELEMETRY (#684)', async () => {
    const ui = await prepareUiSession(
      'clips/no-gps.mp4',
      testConfig(),
      () => {},
      undefined,
      stubDeps({
        loadTelemetry: async () => {
          throw codedError(
            `${ERR_NO_TELEMETRY}the CAM meta (DVTM) stream has no GPS fix pairs`,
            { code: 'NO_TELEMETRY' },
          );
        },
      }),
    );

    expect(ui.session.scene).toBeNull();
    expect(ui.session.bbox).toBeNull();
    expect(ui.telemetry).toBeNull();
    expect(ui.track).toBeNull();
  });
});

function saveDeps() {
  const telemetry = telemetryFixture({
    frames: [
      { fix: { lat: 46.6, lon: 14.2 }, alt: 3.3, speed: 1.2, headingDeg: 90 },
      { fix: { lat: 46.61, lon: 14.21 }, alt: 3.4, speed: 1.3, headingDeg: 91 },
      { fix: { lat: 46.62, lon: 14.22 }, alt: 3.5, speed: 1.4, headingDeg: 92 },
      { fix: { lat: 46.63, lon: 14.23 }, alt: 3.6, speed: 1.5, headingDeg: 93 },
      { fix: { lat: 46.64, lon: 14.24 }, alt: 3.7, speed: 1.6, headingDeg: 94 },
    ],
  });
  return stubDeps({
    probe: probeFixture({ frames: 5 }),
    telemetry,
    loaded: loadedTelemetry({
      telemetry,
      frameValues: [
        { lat: 46.6, lng: 14.2, altRel: 3.3, iso: 340 },
        { altRel: 3.4 },
        { lat: null, lng: null, altRel: 3.5 },
        {},
        { lat: 46.64, lng: 14.24, altRel: 3.7 },
      ],
      trackValues: [
        { lat: 46.6, lng: 14.2, altRel: 3.3, iso: 340, tSec: 0 },
        { altRel: 3.4, tSec: 1 / 30 },
        { lat: null, lng: null, altRel: 3.5, tSec: 2 / 30 },
        { tSec: 3 / 30 },
        { lat: 46.64, lng: 14.24, altRel: 3.7, tSec: 4 / 30 },
      ],
      protoFile: 'dvtm_NEO2.proto v02.00.07',
      gimbalDevice: { id: 0, type: 1, subType: 3, name: 'gimbal', frequency: 200 },
    }),
  });
}

async function loadedSession(file: string, deps = saveDeps()) {
  const session = makeSession({
    config: testConfig(),
    pickFile: async () => file,
    prepare: (video, config, log, onProgress) =>
      prepareUiSession(video, config, log, onProgress, deps),
  });
  expect((await session.pick(REQUEST)).ok).toBe(true);
  return session;
}

describe('parseTrackSaveRequest', () => {
  it('takes the destination off the renderer request', () => {
    expect(
      parseTrackSaveRequest({
        outPath: '/exports/flight.telemetry.json',
      }),
    ).toEqual({ outPath: '/exports/flight.telemetry.json' });
  });

  it('rejects junk payloads, unknown keys (including legacy range) and empty or relative paths', () => {
    expect(() => parseTrackSaveRequest(null)).toThrow('invalid track save request');
    expect(() => parseTrackSaveRequest([])).toThrow('invalid track save request');
    expect(() => parseTrackSaveRequest({})).toThrow('outPath');
    expect(() => parseTrackSaveRequest({ outPath: '' })).toThrow('outPath');
    expect(() => parseTrackSaveRequest({ outPath: 7 })).toThrow('outPath');
    expect(() => parseTrackSaveRequest({ outPath: 'flight.json' })).toThrow(
      'output path must be absolute',
    );
    expect(() => parseTrackSaveRequest({ outPath: '../escape.json' })).toThrow(
      'output path must be absolute',
    );
    expect(() =>
      parseTrackSaveRequest({ outPath: '/a.json', surprise: 1 }),
    ).toThrow('unknown track save request key surprise');
    expect(() =>
      parseTrackSaveRequest({ outPath: '/a.json', range: { start: 1, end: 3 } }),
    ).toThrow('unknown track save request key range');
  });

  it('rejects an unsupported destination extension, like the export request rejects non-.mp4', () => {
    expect(() => parseTrackSaveRequest({ outPath: '/exports/flight.txt' })).toThrow(
      'outPath must be a .gpx, .geojson, .kml, .kmz or .json file',
    );
    expect(() => parseTrackSaveRequest({ outPath: '/exports/flight' })).toThrow(
      'outPath must be a .gpx, .geojson, .kml, .kmz or .json file',
    );
  });

  it.for([
    'flight.gpx',
    'flight.geojson',
    'flight.kml',
    'flight.kmz',
    'flight.json',
    'flight.GPX',
    'flight.telemetry.json',
  ])('accepts the %s destination', (name) => {
    expect(parseTrackSaveRequest({ outPath: `/exports/${name}` }).outPath).toBe(
      `/exports/${name}`,
    );
  });
});

describe('AppSession.saveTrack', () => {
  it('writes the versioned document for the full recording', async () => {
    const session = await loadedSession(mp4());
    const out = path.join(tmpDir(), 'flight.telemetry.json');
    session.saveTrack(out);

    const doc = JSON.parse(fs.readFileSync(out, 'utf8')) as Record<string, unknown>;
    expect(doc.schemaVersion).toBe(1);
    expect(doc.frameCount).toBe(5);
    expect((doc.frames as { frame: number }[]).map((f) => f.frame)).toEqual([0, 1, 2, 3, 4]);
    expect(doc.protoFile).toBe('dvtm_NEO2.proto v02.00.07');
    expect(TelemetryDocumentSchema.safeParse(doc).success).toBe(true);
  });

  it('omits missing values as absent keys and never writes nulls', async () => {
    const session = await loadedSession(mp4());
    const out = path.join(tmpDir(), 'fields.telemetry.json');
    session.saveTrack(out);

    const raw = fs.readFileSync(out, 'utf8');
    expect(raw).not.toContain('null');
    const doc = JSON.parse(raw);
    expect(doc.frames[1]).toEqual({ frame: 1, altRel: 3.4, headingDeg: 91, headingSource: 'cog' });
    expect(doc.frames[2]).not.toHaveProperty('lat');
    expect(doc.frames[2]).not.toHaveProperty('lng');
    expect(doc.frames[0].iso).toBe(340);
    expect(doc.frames[1]).not.toHaveProperty('iso');
  });

  it('writes every GPS fix in the full recording for track formats', async () => {
    const session = await loadedSession(mp4());
    const out = path.join(tmpDir(), 'full.gpx');
    session.saveTrack(out);

    const gpx = fs.readFileSync(out, 'utf8');
    expect(gpx.match(/<trkpt /g)).toHaveLength(2);
    expect(gpx).toContain('<trkpt lat="46.6" lon="14.2"/>');
    expect(gpx).toContain('<trkpt lat="46.64" lon="14.24"/>');
  });

  it('exports all sample-indexed track records (cammeta-scan) across the recording', async () => {
    const telemetry = telemetryFixture();
    const deps = stubDeps({
      probe: probeFixture({ frames: 5 }),
      telemetry,
      loaded: loadedTelemetry({
        telemetry,
        frameValues: [],
        trackValues: [
          { lat: 46.6, lng: 14.2, tSec: 0 },
          { lat: 46.62, lng: 14.22, tSec: 0.1 },
          { lat: 46.64, lng: 14.24, tSec: 0.133333 },
        ],
      }),
    });
    const session = await loadedSession(mp4(), deps);

    const full = path.join(tmpDir(), 'scan-full.gpx');
    session.saveTrack(full);
    expect((fs.readFileSync(full, 'utf8').match(/<trkpt /g) ?? []).length).toBe(3);
  });

  it('refuses to save when no recording is loaded', () => {
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => null,
      prepare: vi.fn(),
    });
    expect(() => session.saveTrack(path.join(tmpDir(), 'x.json'))).toThrow(
      'no recording loaded',
    );
  });

  it('refuses to save a track for a loaded no-GPS recording (#684)', async () => {
    const file = mp4('no-gps.mp4');
    const session = await loadedSession(
      file,
      stubDeps({
        loadTelemetry: async () => {
          throw codedError(`${ERR_NO_TELEMETRY}no GPS fix pairs`, { code: 'NO_TELEMETRY' });
        },
      }),
    );
    expect(session.getSession()?.scene).toBeNull();
    expect(() => session.saveTrack(path.join(tmpDir(), 'x.gpx'))).toThrow(
      /recording has no GPS flight data/,
    );
  });
});

describe('saveTrack byte parity', () => {
  it.for(['json', 'gpx', 'geojson', 'kml', 'kmz'])(
    'writes the same .%s bytes as processRecording with trackOut',
    async (extension) => {
      const file = mp4('flight.mp4');
      const dir = tmpDir();
      const cliFile = path.join(dir, `cli.telemetry.${extension}`);
      const desktopFile = path.join(dir, `desktop.telemetry.${extension}`);
      const deps = saveDeps();

      await processRecording(
        file,
        testConfig({ trackOut: cliFile }),
        () => {},
        path.join(dir, 'out.mp4'),
        { deps },
      );
      const session = await loadedSession(file, deps);
      session.saveTrack(desktopFile);

      expect(fs.readFileSync(desktopFile)).toEqual(fs.readFileSync(cliFile));
    },
  );
});

describe('AppSession.previewFile', () => {
  it('loads target clip telemetry without replacing the active player session or firing onPreparing', async () => {
    const active = mp4('active.mp4');
    const preview = mp4('preview.mp4');
    const onPreparing = vi.fn();
    const prepare: PrepareUiSessionFn = vi.fn(async (videoPath: string): Promise<PreparedUiSession> => ({
      ...PREPARED,
      session: {
        ...SESSION,
        scene: {
          ...SESSION.scene!,
          alt: videoPath === preview ? [42, 43] : [1, 2],
          speed: videoPath === preview ? [6.5, 7.0] : [1.0, 1.5],
        },
        video: { src: videoPath, fps: 30, frames: 2, width: 1280, height: 720 },
        tileBase: 'app://bundle/tiles',
        bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
        durationSec: 1,
      },
    }));
    const session = makeSession({
      config: CONFIG,
      pickFile: async () => active,
      prepare,
      onPreparing,
    });

    await session.pick(REQUEST);
    expect(onPreparing).toHaveBeenCalledTimes(1);
    const activeBefore = session.getSession();

    const previewSession = await session.previewFile!(preview, REQUEST);
    expect(previewSession.scene?.alt).toEqual([42, 43]);
    expect(previewSession.scene?.speed).toEqual([6.5, 7.0]);
    expect(session.getSession()).toBe(activeBefore);
    expect(session.videoPath()).toBe(path.resolve(active));
    expect(onPreparing).toHaveBeenCalledTimes(1);
  });
});
