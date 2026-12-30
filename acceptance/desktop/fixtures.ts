import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { scanArchive } from 'drone-path-archive/indexed-scan';
import { serializeSharpnessSettings, sharpnessFingerprintKey } from 'drone-path-archive/sharpness';
import { ARCHIVE_SCHEMA_VERSION, archiveClipKey, withArchiveStore } from 'drone-path-archive/store';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { project } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';
import { SHARPNESS_ANALYZER_METHOD, SHARPNESS_ANALYZER_VERSION } from 'drone-path-core/sharpness';
import { MAP_STYLE_VALUES } from 'drone-path-engine/config';
import { solidPng } from 'drone-path-engine/png';
import { tilePaths } from 'drone-path-engine/tilecache';

import { dvtmCameraPacket, withCamMetaTrack } from '../shared/cammeta-mp4.js';
import type { CamMetaPacketSpec } from '../shared/cammeta-mp4.js';
import { resolveLocation, resolveRoute } from '../shared/locations.js';
import type { RouteWaypoint } from '../shared/locations.js';
import {
  buildFlybySamples,
  buildPierSamples,
  FLYBY_CLIP_DURATION_SEC,
  PIER_CLIP_DURATION_SEC,
  samplesToCamMetaPackets,
  samplesToWaypoints,
} from '../shared/pier-shots.js';
import { SEEDED_BASE_TIME_MS, SEEDED_FPS, seededClipTimeMs } from '../shared/seeded-timeline.js';
import { buildSrtText } from '../shared/srt.js';

const CLIP_DURATION_SEC = 2;
export const CLIP_FPS = SEEDED_FPS;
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
  /** Embed a DJI CAM meta (DVTM) track instead of writing an SRT sidecar. */
  camMetaPackets?: readonly CamMetaPacketSpec[];
}

export interface PhotoFixtureSpec {
  recording: string;
  route: string;
  altitudeM: number;
  headingDeg: number;
  pitchDeg?: number;
}

// Minimal 1x1 baseline JPEG after the SOI marker (0xFFD8), so Chromium renders <img> cleanly.
const MINIMAL_JPEG_BODY = Buffer.from(
  'ffdb0043000302020302020303030304030304050805050404050a070706080c0a0c0c0b0a0b0b0d0e12100d0e110e0b0b1016101113141515150c0f171816141812141514' +
    'ffc0000b080001000101011100' +
    'ffc40014000100000000000000000000000000000009' +
    'ffc40014100100000000000000000000000000000000' +
    'ffda0008010100003f00d2cf20ffd9',
  'hex',
);

function buildXmpJpeg(options: {
  lat: number;
  lon: number;
  altAbs: number;
  altRel: number;
  gimbalYawDeg: number;
  gimbalPitchDeg: number;
  createdAt: string;
}): Buffer {
  const xml = [
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
    ` drone-dji:GpsLatitude="${options.lat}"`,
    ` drone-dji:GpsLongitude="${options.lon}"`,
    ` drone-dji:AbsoluteAltitude="${options.altAbs}"`,
    ` drone-dji:RelativeAltitude="${options.altRel}"`,
    ` drone-dji:GimbalYawDegree="${options.gimbalYawDeg}"`,
    ` drone-dji:GimbalPitchDegree="${options.gimbalPitchDeg}"`,
    ` xmp:CreateDate="${options.createdAt}"`,
    '/></rdf:RDF></x:xmpmeta>',
  ].join('');
  const payload = Buffer.concat([
    Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii'),
    Buffer.from(xml, 'utf8'),
  ]);
  const app1Header = Buffer.alloc(4);
  app1Header.writeUInt16BE(0xffe1, 0);
  app1Header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1Header, payload, MINIMAL_JPEG_BODY]);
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
]);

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

function generateSampleMp4(ffmpegPath: string, outPath: string, durationSec: number, faststart = true): void {
  const args = [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=0x1e293b:s=320x180:r=${CLIP_FPS}:d=${durationSec}`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    ...(faststart ? ['-movflags', '+faststart'] : []),
    outPath,
  ];
  execFileSync(ffmpegPath, args, { stdio: 'pipe' });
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
  private readonly templateMp4 = new Map<string, string>();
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
  /** A plain file at `name` makes any export saved inside it fail. */
  blockExportFolder(name: string): void {
    fs.writeFileSync(this.exportPath(name), '', 'utf8');
  }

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
    const startMs = spec.startMs ?? SEEDED_BASE_TIME_MS;
    const filePath = path.join(dir, spec.recording);
    const durationSec = spec.durationSec ?? CLIP_DURATION_SEC;
    if (spec.camMetaPackets) {
      const templateMp4 = await this.sampleMp4(durationSec, false);
      const mp4WithMeta = withCamMetaTrack(fs.readFileSync(templateMp4), spec.camMetaPackets, durationSec);
      fs.writeFileSync(filePath, mp4WithMeta);
      const stamp = new Date(spec.mtimeMs ?? startMs);
      fs.utimesSync(filePath, stamp, stamp);
    } else {
      const templateMp4 = await this.sampleMp4(durationSec, true);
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
    }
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

  addPhoto(folder: string | null, spec: PhotoFixtureSpec): DesktopClipFixture {
    const dir = folder === null ? path.join(this.rootDir, 'elsewhere') : this.folderDir(folder);
    fs.mkdirSync(dir, { recursive: true });
    const origin = resolveRoute(spec.route)[0];
    const point: RouteWaypoint = { ...origin, tSec: 0 };
    const filePath = path.join(dir, spec.recording);
    fs.writeFileSync(
      filePath,
      buildXmpJpeg({
        lat: point.lat,
        lon: point.lon,
        altAbs: spec.altitudeM,
        altRel: spec.altitudeM,
        gimbalYawDeg: spec.headingDeg,
        gimbalPitchDeg: spec.pitchDeg ?? -30,
        createdAt: new Date(SEEDED_BASE_TIME_MS).toISOString(),
      }),
    );
    const clip: DesktopClipFixture = {
      recording: spec.recording,
      route: spec.route,
      filePath,
      waypoints: [point],
      bbox: computeBbox([point]),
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

  /** Writes an archive database with a schema version newer than this build supports. */
  writeUnsupportedArchiveSchema(): void {
    const db = new DatabaseSync(this.archiveDbPath);
    try {
      db.exec(`PRAGMA user_version = ${ARCHIVE_SCHEMA_VERSION + 1}`);
    } finally {
      db.close();
    }
  }

  unwatch(folderName: string): void {
    const dir = this.folderDir(folderName);
    const index = this.watched.indexOf(dir);
    if (index >= 0) this.watched.splice(index, 1);
    for (const clip of this.clips) {
      if (clip.folder === folderName) clip.indexed = false;
    }
  }

  /** Removes a watched folder from disk while keeping it watched so startup scan marks its indexed clips offline. */
  disconnectFolder(folderName: string): void {
    fs.rmSync(this.folderDir(folderName), { recursive: true, force: true });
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

  private async sampleMp4(durationSec = CLIP_DURATION_SEC, faststart = true): Promise<string> {
    const key = `${durationSec}:${faststart ? 'fs' : 'moov-end'}`;
    const existing = this.templateMp4.get(key);
    if (existing) return existing;
    const tools = await this.requireTools();
    const templateMp4 = path.join(this.rootDir, `_template-${durationSec}-${faststart ? 'fs' : 'end'}.mp4`);
    generateSampleMp4(tools.ffmpeg, templateMp4, durationSec, faststart);
    this.templateMp4.set(key, templateMp4);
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
    // At this latitude, the half-second waypoint spacing gives a glide speed of 8.3 m/s.
    waypoints: Array.from({ length: 24 }, (_, i) => ({
      tSec: i / 2,
      lat: 47.07 + Math.max(0, i - 10) * 0.000033,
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
      startMs: SEEDED_BASE_TIME_MS,
      mtimeMs: seededClipTimeMs(index),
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

/** Recording with embedded DVTM camera telemetry for 2D Review Camera view scenarios. */
export async function createCameraReviewWorkspace(
  recording: string,
  mode: 'north-south' | 'missing-late',
): Promise<DesktopFixtureWorkspace> {
  const workspace = DesktopFixtureWorkspace.create();
  const waypoints: RouteWaypoint[] = [0, 1, 2, 3, 4, 5, 6].map((tSec) => ({
    lat: 46.61966,
    lon: 14.2615 + (tSec / 6) * 0.004,
    tSec,
    altAbs: 455,
  }));
  const packets: CamMetaPacketSpec[] =
    mode === 'north-south'
      ? waypoints.map((wp) => ({
          tSec: wp.tSec,
          payload: dvtmCameraPacket({
            lat: wp.lat,
            lon: wp.lon,
            relAltM: 50,
            absAltM: 455,
            faiDeg: 0,
            gimbal: { pitchDeg: -45, yawDeg: wp.tSec <= 2 ? 0 : 180 },
          }),
        }))
      : [
          ...[0, 1, 1.5].map((tSec) => ({
            tSec,
            payload: dvtmCameraPacket({
              lat: 46.61966,
              lon: 14.2615 + (tSec / 6) * 0.004,
              relAltM: 50,
              absAltM: 455,
              faiDeg: 0,
              gimbal: { pitchDeg: -45, yawDeg: 0 },
            }),
          })),
          ...[2, 3, 4, 5, 6].map((tSec) => ({
            tSec,
            payload: dvtmCameraPacket({
              lat: 46.61966,
              lon: 14.2615 + (tSec / 6) * 0.004,
              relAltM: 50,
              absAltM: 455,
            }),
          })),
        ];
  await workspace.addRecording('recordings', {
    recording,
    route: 'Harbor Promenade',
    waypoints,
    durationSec: 6,
    camMetaPackets: packets,
  });
  await workspace.watchAndIndex(['recordings']);
  return workspace;
}

/** Archive workspace with one DVTM clip filming a named location and one SRT track-only clip. */
export async function createCameraPointSearchWorkspace(
  gazeRecording: string,
  locationName: string,
  trackRecording: string,
  trackRoute: string,
): Promise<DesktopFixtureWorkspace> {
  const target = resolveLocation(locationName);
  const workspace = DesktopFixtureWorkspace.create();
  // Fly ~104 m south of target at 60 m AGL, pitched -30° north (with non-zero FaiDegree to exercise compass conversion).
  const droneLat = target.lat - 0.00094;
  const gazeWaypoints: RouteWaypoint[] = [0, 1, 2].map((tSec) => ({
    lat: droneLat,
    lon: target.lon + (tSec - 1) * 0.001,
    tSec,
    altAbs: 460,
  }));
  const gazePackets: CamMetaPacketSpec[] = gazeWaypoints.map((wp) => ({
    tSec: wp.tSec,
    payload: dvtmCameraPacket({
      lat: wp.lat,
      lon: wp.lon,
      relAltM: 60,
      absAltM: 460,
      faiDeg: 20,
      // Point east at 0 s so Lakeside Pier is first filmed at 1 s when the camera points compass north (-20 + 20 = 0).
      gimbal: { pitchDeg: -40, yawDeg: wp.tSec < 1 ? 70 : -20 },
    }),
  }));
  await workspace.addRecording('recordings', {
    recording: gazeRecording,
    route: `${locationName} gaze`,
    waypoints: gazeWaypoints,
    durationSec: 2,
    startMs: SEEDED_BASE_TIME_MS,
    mtimeMs: SEEDED_BASE_TIME_MS,
    camMetaPackets: gazePackets,
  });
  await workspace.addRecording('recordings', {
    recording: trackRecording,
    route: trackRoute,
    startMs: SEEDED_BASE_TIME_MS,
    mtimeMs: seededClipTimeMs(1),
  });
  await workspace.watchAndIndex(['recordings']);
  return workspace;
}

/**
 * Archive workspace with a DVTM clip (`pier.mp4`) having two smooth-glide passes over `locationName`
 * (10–13 s at ~40%, 30–36 s at ~10%) and a `flyby.mp4` passing over with camera facing away.
 */
export async function createPierShotsWorkspace(
  locationName: string,
  options: { missingCameraAtSec?: readonly number[]; disconnected?: boolean } = {},
): Promise<DesktopFixtureWorkspace> {
  const target = resolveLocation(locationName);
  const workspace = DesktopFixtureWorkspace.create();
  const pierSamples = buildPierSamples(target, { missingCameraAtSec: options.missingCameraAtSec });
  const flybySamples = buildFlybySamples(target);

  await workspace.addRecording('drive', {
    recording: 'pier.mp4',
    route: `${locationName} passes`,
    waypoints: samplesToWaypoints(pierSamples),
    durationSec: PIER_CLIP_DURATION_SEC,
    startMs: SEEDED_BASE_TIME_MS,
    mtimeMs: SEEDED_BASE_TIME_MS,
    camMetaPackets: samplesToCamMetaPackets(pierSamples),
  });
  await workspace.addRecording('recordings', {
    recording: 'flyby.mp4',
    route: `${locationName} flyby`,
    waypoints: samplesToWaypoints(flybySamples),
    durationSec: FLYBY_CLIP_DURATION_SEC,
    startMs: SEEDED_BASE_TIME_MS,
    mtimeMs: seededClipTimeMs(1),
    camMetaPackets: samplesToCamMetaPackets(flybySamples),
  });
  await workspace.watchAndIndex(['drive', 'recordings']);
  if (options.disconnected) {
    workspace.disconnectFolder('drive');
  }
  return workspace;
}
