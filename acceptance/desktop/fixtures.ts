import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { scanArchive } from 'drone-path-archive/indexed-scan';
import { serializeSharpnessSettings, sharpnessFingerprintKey } from 'drone-path-archive/sharpness';
import { archiveClipKey, withArchiveStore } from 'drone-path-archive/store';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { project } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';
import { SHARPNESS_ANALYZER_METHOD, SHARPNESS_ANALYZER_VERSION } from 'drone-path-core/sharpness';
import { MAP_STYLE_VALUES } from 'drone-path-engine/config';
import { solidPng } from 'drone-path-engine/png';
import { tilePaths } from 'drone-path-engine/tilecache';

import { resolveRoute } from '../shared/locations.js';
import type { RouteWaypoint } from '../shared/locations.js';

const DEFAULT_START_MS = Date.parse('2026-06-15T10:00:00Z');
const CLIP_DURATION_SEC = 2;
export const CLIP_FPS = 30;
const PLACEHOLDER_TILE = solidPng('#1b2430', 256);

export interface DesktopClipFixture {
  recording: string;
  route: string;
  filePath: string;
  waypoints: readonly RouteWaypoint[];
  bbox: Bbox;
  /** Watched folder holding the recording, or null for a standalone file. */
  folder: string | null;
  indexed: boolean;
}

export interface RecordingSpec {
  recording: string;
  route: string;
  waypoints?: readonly RouteWaypoint[];
  startMs?: number;
  mtimeMs?: number;
  durationSec?: number;
  includeAltitude?: boolean;
  /** Stamp the MP4 creation time, which dates the flight in the Archive. */
  cameraTime?: boolean;
}

const ALLOWED_ENV_KEYS = new Set([
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'COMSPEC',
  'WINDIR',
  'TMP',
  'TEMP',
  'TMPDIR',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XAUTHORITY',
  'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS',
  'LANG',
  'LC_ALL',
  'TERM',
  'TZ',
  'CI',
  'NO_COLOR',
  'FORCE_COLOR',
  'COLORTERM',
  'DRONEPATH_FFMPEG',
  'DRONEPATH_FFPROBE',
  'PLAYWRIGHT_BROWSERS_PATH',
]);

/** Playwright's browser cache for the real user, which the isolated HOME would otherwise hide from video export. */
function userPlaywrightBrowsersPath(): string {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(process.env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local'), 'ms-playwright');
  }
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Caches', 'ms-playwright');
  return path.join(process.env['XDG_CACHE_HOME'] ?? path.join(home, '.cache'), 'ms-playwright');
}

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

function buildSrtText(waypoints: readonly RouteWaypoint[], startMs: number, includeAltitude: boolean): string {
  return waypoints
    .map((point, index) => {
      const nextSec = waypoints[index + 1]?.tSec ?? point.tSec + 1;
      const absAlt = point.altAbs ?? 450;
      const relAlt = Math.max(10, absAlt - 400);
      const stamp = new Date(startMs + Math.round(point.tSec * 1000))
        .toISOString()
        .replace('T', ' ')
        .replace('Z', '');
      return [
        String(index + 1),
        `${formatSrtTimestamp(point.tSec)} --> ${formatSrtTimestamp(nextSec)}`,
        `<font size="28">FrameCnt: ${index * 30 + 1}, DiffTime: 33ms`,
        stamp,
        `[iso: 200] [shutter: 1/400.0] [fnum: 2.2] [ev: 0] [ct: 5200] ` +
          `[latitude: ${point.lat.toFixed(6)}] [longitude: ${point.lon.toFixed(6)}]` +
          (includeAltitude ? ` [rel_alt: ${relAlt.toFixed(3)} abs_alt: ${absAlt.toFixed(3)}]` : '') + '</font>',
        '',
      ].join('\n');
    })
    .join('\n');
}

export function computeBbox(points: readonly { lat: number; lon: number }[]): Bbox {
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  return {
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    minLon: Math.min(...lons),
    maxLon: Math.max(...lons),
  };
}

export function mergeBboxes(boxes: readonly Bbox[]): Bbox {
  return {
    minLat: Math.min(...boxes.map((b) => b.minLat)),
    maxLat: Math.max(...boxes.map((b) => b.maxLat)),
    minLon: Math.min(...boxes.map((b) => b.minLon)),
    maxLon: Math.max(...boxes.map((b) => b.maxLon)),
  };
}

function generateSampleMp4(ffmpegPath: string, outPath: string, durationSec: number): void {
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=0x1e293b:s=320x180:r=${CLIP_FPS}:d=${durationSec}`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { stdio: 'pipe' },
  );
}

/** Isolated app profile plus on-disk recordings and watched folders for one scenario. */
export class DesktopFixtureWorkspace {
  readonly rootDir: string;
  readonly libraryDir: string;
  readonly exportsDir: string;
  readonly userDataDir: string;
  readonly chromiumUserDataDir: string;
  readonly archiveDbPath: string;
  readonly tileCacheDir: string;
  readonly env: Record<string, string>;
  readonly clips: DesktopClipFixture[] = [];
  private readonly folders = new Map<string, string>();
  private readonly watched: string[] = [];
  private tools: FfmpegToolPaths | null = null;
  private readonly templateMp4 = new Map<number, string>();
  private language: string | null = 'en';
  private pinnedSystemLocale: string | null = null;

  private constructor(rootDir: string) {
    this.rootDir = rootDir;
    this.libraryDir = path.join(rootDir, 'library');
    this.exportsDir = path.join(rootDir, 'exports');
    const localAppData = path.join(rootDir, 'localappdata');
    const xdgDataHome = path.join(rootDir, 'xdg-data');
    const xdgConfigHome = path.join(rootDir, 'xdg-config');
    const xdgCacheHome = path.join(rootDir, 'xdg-cache');
    this.chromiumUserDataDir = path.join(rootDir, 'chromium-user-data');
    this.userDataDir = path.join(localAppData, 'drone-path');
    const archiveDbDir = path.join(process.platform === 'win32' ? localAppData : xdgDataHome, 'drone-path');
    this.archiveDbPath = path.join(archiveDbDir, 'archive.sqlite');
    this.tileCacheDir = path.join(rootDir, 'tiles');

    for (const dir of [
      this.libraryDir,
      this.exportsDir,
      this.userDataDir,
      archiveDbDir,
      xdgConfigHome,
      xdgCacheHome,
      this.chromiumUserDataDir,
      this.tileCacheDir,
    ]) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && ALLOWED_ENV_KEYS.has(key.toUpperCase())) env[key] = value;
    }
    env['HOME'] = rootDir;
    env['USERPROFILE'] = rootDir;
    env['LOCALAPPDATA'] = localAppData;
    env['APPDATA'] = localAppData;
    env['XDG_DATA_HOME'] = xdgDataHome;
    env['XDG_CONFIG_HOME'] = xdgConfigHome;
    env['XDG_CACHE_HOME'] = xdgCacheHome;
    env['DRONEPATH_TILE_CACHE'] = this.tileCacheDir;
    env['PLAYWRIGHT_BROWSERS_PATH'] ??= userPlaywrightBrowsersPath();
    this.env = env;
    this.writeAppState();
  }

  static create(): DesktopFixtureWorkspace {
    const rootDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dronepath-acc-desktop-')));
    return new DesktopFixtureWorkspace(rootDir);
  }

  get appStateFile(): string {
    return path.join(this.userDataDir, 'state.json');
  }

  /** Locale the system language was pinned to, or null when the host's language applies. */
  get systemLocale(): string | null {
    return this.pinnedSystemLocale;
  }

  /** Saves the interface language preference; null follows the system language. */
  setLanguage(locale: string | null): void {
    this.language = locale;
    this.writeAppState();
  }

  /** Pins the language Electron reports for the system (honored on Linux, verified after launch everywhere). */
  pinSystemLanguage(locale: string): void {
    const region = new Intl.Locale(locale).maximize().region;
    const posix = region ? `${locale}_${region}` : locale;
    this.env['LANGUAGE'] = posix;
    this.env['LANG'] = `${posix}.UTF-8`;
    this.env['LC_ALL'] = `${posix}.UTF-8`;
    this.pinnedSystemLocale = locale;
  }

  /** Puts a non-empty directory where the app state file belongs, so every later save fails on any platform. */
  blockAppStateWrites(): void {
    fs.rmSync(this.appStateFile, { force: true });
    fs.mkdirSync(this.appStateFile);
    fs.writeFileSync(path.join(this.appStateFile, 'blocked'), '', 'utf8');
  }

  get watchedRoots(): readonly string[] {
    return this.watched;
  }

  get indexedClips(): DesktopClipFixture[] {
    return this.clips.filter((clip) => clip.indexed);
  }

  get overallBounds(): Bbox {
    const clips = this.indexedClips;
    if (clips.length === 0) throw new Error('no indexed recordings to frame');
    return mergeBboxes(clips.map((clip) => clip.bbox));
  }

  folderDir(name: string): string {
    const existing = this.folders.get(name);
    if (existing) return existing;
    const dir = path.join(this.libraryDir, name);
    fs.mkdirSync(dir, { recursive: true });
    this.folders.set(name, dir);
    return dir;
  }

  findClip(recording: string): DesktopClipFixture {
    const match = this.clips.find((clip) => clip.recording === recording);
    if (!match) throw new Error(`unknown fixture recording '${recording}'`);
    return match;
  }

  exportPath(name: string): string {
    return path.join(this.exportsDir, name);
  }

  async addRecording(folder: string | null, spec: RecordingSpec): Promise<DesktopClipFixture> {
    const dir = folder === null ? path.join(this.rootDir, 'elsewhere') : this.folderDir(folder);
    fs.mkdirSync(dir, { recursive: true });
    const waypoints = spec.waypoints ?? resolveRoute(spec.route);
    const startMs = spec.startMs ?? DEFAULT_START_MS;
    const filePath = path.join(dir, spec.recording);
    const templateMp4 = await this.sampleMp4(spec.durationSec);
    if (spec.cameraTime) {
      execFileSync((await this.requireTools()).ffmpeg, [
        '-y', '-i', templateMp4, '-c', 'copy',
        '-metadata', `creation_time=${new Date(startMs).toISOString()}`, filePath,
      ], { stdio: 'pipe' });
    } else {
      fs.copyFileSync(templateMp4, filePath);
    }
    const srtPath = filePath.replace(/\.mp4$/i, '.srt');
    fs.writeFileSync(srtPath, buildSrtText(waypoints, startMs, spec.includeAltitude ?? true), 'utf8');
    const stamp = new Date(spec.mtimeMs ?? startMs);
    fs.utimesSync(filePath, stamp, stamp);
    fs.utimesSync(srtPath, stamp, stamp);
    const clip: DesktopClipFixture = {
      recording: spec.recording,
      route: spec.route,
      filePath,
      waypoints,
      bbox: computeBbox(waypoints),
      folder,
      indexed: false,
    };
    this.clips.push(clip);
    return clip;
  }

  /** Configures folders as watched and indexes them before the app starts. */
  async watchAndIndex(folderNames: readonly string[]): Promise<void> {
    for (const name of folderNames) this.watch(name);
    await scanArchive([...this.watched], {
      db: this.archiveDbPath,
      recurse: true,
      prune: true,
      getTools: async () => this.requireTools(),
    });
    this.markIndexed();
  }

  watch(folderName: string): void {
    const dir = this.folderDir(folderName);
    if (!this.watched.includes(dir)) this.watched.push(dir);
    this.writeAppState();
  }

  unwatch(folderName: string): void {
    const dir = this.folderDir(folderName);
    const index = this.watched.indexOf(dir);
    if (index >= 0) this.watched.splice(index, 1);
    for (const clip of this.clips) {
      if (clip.folder === folderName) clip.indexed = false;
    }
  }

  /** Records that the app indexed every recording under the watched folders. */
  markIndexed(): void {
    for (const clip of this.clips) {
      if (clip.folder !== null && this.watched.includes(this.folderDir(clip.folder))) clip.indexed = true;
    }
  }

  /**
   * Pre-fills the tile cache around every recording so zooming and panning
   * never wait on the app's rate-limited tile downloader.
   */
  seedMapTiles(paddingPx = 1600, maxZoom = 17): void {
    if (this.clips.length === 0) return;
    const bounds = mergeBboxes(this.clips.map((clip) => clip.bbox));
    for (let z = 0; z <= maxZoom; z += 1) {
      const nw = project(bounds.minLon, bounds.maxLat, z);
      const se = project(bounds.maxLon, bounds.minLat, z);
      const last = 2 ** z - 1;
      const x0 = Math.max(0, Math.floor((nw.x - paddingPx) / 256));
      const x1 = Math.min(last, Math.floor((se.x + paddingPx) / 256));
      const y0 = Math.max(0, Math.floor((nw.y - paddingPx) / 256));
      const y1 = Math.min(last, Math.floor((se.y + paddingPx) / 256));
      for (const style of MAP_STYLE_VALUES) {
        for (let x = x0; x <= x1; x += 1) {
          for (let y = y0; y <= y1; y += 1) {
            const { file } = tilePaths(this.tileCacheDir, style, { z, x, y });
            if (fs.existsSync(file)) continue;
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, PLACEHOLDER_TILE);
          }
        }
      }
    }
  }

  async ffprobePath(): Promise<string> {
    return (await this.requireTools()).ffprobe;
  }

  dispose(): void {
    fs.rmSync(this.rootDir, { recursive: true, force: true });
  }

  private writeAppState(): void {
    fs.writeFileSync(
      this.appStateFile,
      JSON.stringify({ version: 1, language: this.language, archiveRoots: this.watched }, null, 2) + '\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(this.userDataDir, '.dronepath.json'),
      JSON.stringify({ tileCache: this.tileCacheDir }, null, 2) + '\n',
      'utf8',
    );
  }

  private async requireTools(): Promise<FfmpegToolPaths> {
    if (!this.tools) {
      const tools = resolveFfmpegTools({ ffmpeg: null, ffprobe: null });
      await requireFfmpegTools(tools);
      this.tools = tools;
    }
    return this.tools;
  }

  private async sampleMp4(durationSec = CLIP_DURATION_SEC): Promise<string> {
    const existing = this.templateMp4.get(durationSec);
    if (existing) return existing;
    const tools = await this.requireTools();
    const templateMp4 = path.join(this.rootDir, `_template-${durationSec}.mp4`);
    generateSampleMp4(tools.ffmpeg, templateMp4, durationSec);
    this.templateMp4.set(durationSec, templateMp4);
    return templateMp4;
  }
}

export async function addReviewTimelineRecording(
  workspace: DesktopFixtureWorkspace, recording: string, withSharpness: boolean,
): Promise<void> {
  const clip = await workspace.addRecording('recordings', withSharpness ? {
    recording,
    route: 'Ridge pass',
    durationSec: 12,
    waypoints: Array.from({ length: 24 }, (_, i) => ({
      tSec: i / 2,
      lat: 47.07 + Math.max(0, i - 10) * 0.000035,
      lon: 15.44 + Math.max(0, i - 10) * 0.000025,
      altAbs: 420 + Math.min(5, i) * 2.3 + Math.max(0, i - 19) * 1.6,
    })),
  } : { recording, route: 'Harbor Promenade', includeAltitude: false });
  await workspace.watchAndIndex(['recordings']);
  if (!withSharpness) return;
  withArchiveStore(workspace.archiveDbPath, (store) => {
    const clipKey = archiveClipKey(clip.filePath);
    const { size, mtimeMs } = fs.statSync(clip.filePath);
    store.saveSharpnessRun({
      clipKey,
      fingerprintKey: sharpnessFingerprintKey(size, mtimeMs),
      method: SHARPNESS_ANALYZER_METHOD,
      version: SHARPNESS_ANALYZER_VERSION,
      settingsJson: serializeSharpnessSettings({ mode: 'sampled', stride: 30, analysisWidth: 640, minEdgeCoverage: 0.01 }),
      samples: [68, 74, 73, 61, 38, 43, 53, 75, 75, 72, 67, 73].map((sharpnessScore, tSec) => ({
        frameIndex: tSec * 30, tSec, sharpnessScore, edgeCoverage: 0.12,
      })),
    });
  });
}

/** One watched folder whose recordings share a start time but stay separate flights. */
export async function createDesktopFixtureWorkspace(
  entries: ReadonlyArray<{ recording: string; route: string }>,
): Promise<DesktopFixtureWorkspace> {
  if (entries.length === 0) {
    throw new Error('desktop fixture workspace requires at least one recording');
  }
  const workspace = DesktopFixtureWorkspace.create();
  for (const [index, entry] of entries.entries()) {
    await workspace.addRecording('recordings', {
      ...entry,
      startMs: DEFAULT_START_MS,
      mtimeMs: DEFAULT_START_MS + index * 60_000,
    });
  }
  await workspace.watchAndIndex(['recordings']);
  return workspace;
}

/** Recordings dated per row, each in its named watched folder. */
export async function createDatedFlightsWorkspace(
  rows: ReadonlyArray<{ recording: string; route: string; recordedOn: string; folder: string }>,
): Promise<DesktopFixtureWorkspace> {
  const workspace = DesktopFixtureWorkspace.create();
  for (const row of rows) {
    await workspace.addRecording(row.folder, {
      recording: row.recording,
      route: row.route,
      startMs: recordedOnMs(row.recordedOn),
      cameraTime: true,
    });
  }
  await workspace.watchAndIndex([...new Set(rows.map((row) => row.folder))]);
  return workspace;
}

export function recordedOnMs(date: string): number {
  const ms = Date.parse(`${date}T10:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`invalid recording date '${date}'`);
  return ms;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Single-recording GPS flights "<prefix>NN.mp4" from first to last, recorded one day apart. */
export async function createSurveyFlightsWorkspace(
  first: string,
  last: string,
): Promise<DesktopFixtureWorkspace> {
  const firstMatch = /^(.*?)(\d+)\.mp4$/.exec(first);
  const lastMatch = /^(.*?)(\d+)\.mp4$/.exec(last);
  if (!firstMatch || !lastMatch || firstMatch[1] !== lastMatch[1]) {
    throw new Error(`cannot derive a numbered recording series from '${first}' and '${last}'`);
  }
  const prefix = firstMatch[1];
  const width = firstMatch[2].length;
  const from = Number(firstMatch[2]);
  const to = Number(lastMatch[2]);
  const workspace = DesktopFixtureWorkspace.create();
  const baseMs = recordedOnMs('2026-02-01');
  for (let n = from; n <= to; n += 1) {
    const recording = `${prefix}${String(n).padStart(width, '0')}.mp4`;
    const lat = 46.64 + (n - from) * 0.002;
    const waypoints: RouteWaypoint[] = [0, 1, 2].map((tSec) => ({ lat, lon: 14.3 + tSec * 0.0002, tSec, altAbs: 470 }));
    await workspace.addRecording('Survey', {
      recording,
      route: recording,
      waypoints,
      startMs: baseMs + (n - from) * DAY_MS,
      cameraTime: true,
    });
  }
  await workspace.watchAndIndex(['Survey']);
  return workspace;
}
