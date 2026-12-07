import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';

import { probeVideo, requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { Bbox } from 'drone-path-core/geo';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import { planView } from 'drone-path-engine/plan';
import { solidPng } from 'drone-path-engine/png';
import { tilePaths } from 'drone-path-engine/tilecache';

import { dvtmPositionPacket, withCamMetaTrack } from '../shared/cammeta-mp4.js';
import { resolveRoute } from '../shared/locations.js';
import type { RouteWaypoint } from '../shared/locations.js';

import { CLI_ENTRY, splitCommandLine } from './driver.js';
import type { ArchiveWorld } from './world.js';

const SHORT_CLIP_DURATION_SEC = 3;
const SHORT_CLIP_FPS = 2;
const CLIP_CREATION_TIME = '2026-06-15T10:00:00.000Z';
const RENDER_TIMEOUT_MS = 120_000;
const TILE_COLOR = '#1e293b';
const COORD_TOLERANCE_DEG = 1e-5;

interface GpxTrackPoint {
  lat: number;
  lon: number;
  ele: number | null;
}

async function ffmpegTools(): Promise<FfmpegToolPaths> {
  const tools = resolveFfmpegTools({ ffmpeg: null, ffprobe: null });
  await requireFfmpegTools(tools);
  return tools;
}

function tileCacheDirFor(dbPath: string): string {
  return path.join(path.dirname(dbPath), 'tile-cache');
}

function userPlaywrightBrowsersPath(): string {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(process.env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local'), 'ms-playwright');
  }
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Caches', 'ms-playwright');
  return path.join(process.env['XDG_CACHE_HOME'] ?? path.join(home, '.cache'), 'ms-playwright');
}

function routeBbox(route: readonly RouteWaypoint[]): Bbox {
  return {
    minLat: Math.min(...route.map((point) => point.lat)),
    maxLat: Math.max(...route.map((point) => point.lat)),
    minLon: Math.min(...route.map((point) => point.lon)),
    maxLon: Math.max(...route.map((point) => point.lon)),
  };
}

function seedOfflineTiles(tileCacheDir: string, route: readonly RouteWaypoint[]): void {
  const overview = planView(routeBbox(route), DEFAULT_CONFIG.width, DEFAULT_CONFIG.height, DEFAULT_CONFIG);
  const png = solidPng(TILE_COLOR);
  const written = new Set<string>();

  for (const planned of overview.tiles) {
    const maxIndex = 2 ** planned.z - 1;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const x = planned.x + dx;
        const y = planned.y + dy;
        if (x < 0 || x > maxIndex || y < 0 || y > maxIndex) continue;
        const { file } = tilePaths(tileCacheDir, DEFAULT_CONFIG.style, { z: planned.z, x, y });
        if (written.has(file)) continue;
        written.add(file);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, png);
      }
    }
  }
}

function createShortCamMetaRecording(
  tools: FfmpegToolPaths,
  outPath: string,
  scratchDir: string,
  route: readonly RouteWaypoint[],
): void {
  fs.mkdirSync(scratchDir, { recursive: true });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const templatePath = path.join(scratchDir, '_short-render-template.mp4');
  // Without +faststart FFmpeg writes moov last, which withCamMetaTrack requires.
  execFileSync(
    tools.ffmpeg,
    [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `color=c=0x1e293b:s=64x64:r=${SHORT_CLIP_FPS}:d=${SHORT_CLIP_DURATION_SEC}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-metadata', `creation_time=${CLIP_CREATION_TIME}`,
      templatePath,
    ],
    { stdio: 'pipe' },
  );
  const packets = route.map((point) => ({ tSec: point.tSec, payload: dvtmPositionPacket(point) }));
  const mp4WithTelemetry = withCamMetaTrack(fs.readFileSync(templatePath), packets, SHORT_CLIP_DURATION_SEC);
  fs.writeFileSync(outPath, mp4WithTelemetry);
}

function renderedVideoPath(world: ArchiveWorld, outVideoName: string): string {
  const relativePath = DEFAULT_CONFIG.outDir
    ? path.join(DEFAULT_CONFIG.outDir, outVideoName)
    : outVideoName;
  return world.driver.outputPath(relativePath);
}

function decodeAllFrames(tools: FfmpegToolPaths, videoPath: string): void {
  const result = spawnSync(tools.ffmpeg, ['-v', 'error', '-i', videoPath, '-f', 'null', '-'], {
    encoding: 'utf8',
  });
  if (result.error) {
    throw new Error(`failed to run ffmpeg decode verification: ${result.error.message}`, {
      cause: result.error,
    });
  }
  assert.equal(
    result.status,
    0,
    `expected ffmpeg decode exit 0 for ${videoPath}, got ${result.status}: ${result.stderr}`,
  );
  assert.equal(result.stderr, '', `expected empty stderr when decoding ${videoPath}, got: ${result.stderr}`);
}

function parseGpxTrackPoints(xml: string): GpxTrackPoint[] {
  assert.ok(xml.includes('<gpx version="1.1"'), 'expected GPX 1.1 root element');
  const segments = [...xml.matchAll(/<trk>\s*<trkseg>([\s\S]*?)<\/trkseg>\s*<\/trk>/gu)];
  assert.equal(segments.length, 1, `expected a single <trk><trkseg> in GPX output, got ${segments.length}`);
  const points: GpxTrackPoint[] = [];
  for (const match of segments[0][1].matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/gu)) {
    const attrs = match[1];
    const body = match[2] ?? '';
    const latMatch = /\blat="([^"]+)"/u.exec(attrs);
    const lonMatch = /\blon="([^"]+)"/u.exec(attrs);
    assert.ok(latMatch && lonMatch, `expected lat and lon attributes on GPX <trkpt>: ${match[0]}`);
    const eleMatch = /<ele>([^<]+)<\/ele>/u.exec(body);
    points.push({
      lat: Number(latMatch[1]),
      lon: Number(lonMatch[1]),
      ele: eleMatch ? Number(eleMatch[1]) : null,
    });
  }
  return points;
}

Given(
  'a short recording {string} with a CAM meta track along {string}',
  async function (this: ArchiveWorld, recording: string, routeName: string) {
    const { dbPath } = this.driver.mcpLaunch();
    const route = resolveRoute(routeName);
    const tools = await ffmpegTools();
    createShortCamMetaRecording(tools, this.driver.outputPath(recording), path.dirname(dbPath), route);
    seedOfflineTiles(tileCacheDirFor(dbPath), route);
  },
);

When('I run the render command {string}', function (this: ArchiveWorld, command: string) {
  const { dbPath, recordingsDir, env } = this.driver.mcpLaunch();
  const args = splitCommandLine(command);
  assert.ok(args.length > 0, 'expected render command arguments');
  const result = spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd: recordingsDir,
    encoding: 'utf8',
    timeout: RENDER_TIMEOUT_MS,
    env: {
      ...env,
      DRONEPATH_TILE_CACHE: tileCacheDirFor(dbPath),
      PLAYWRIGHT_BROWSERS_PATH: env['PLAYWRIGHT_BROWSERS_PATH'] ?? userPlaywrightBrowsersPath(),
    },
  });
  if (result.error) {
    throw new Error(`failed to run CLI render: ${result.error.message}`, { cause: result.error });
  }
  this.lastCommand = {
    exitCode: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
});

Then(
  'a playable map video {string} is written matching {string}',
  async function (this: ArchiveWorld, outVideoName: string, srcRecording: string) {
    const outcome = this.lastCommand;
    assert.ok(outcome !== null, 'expected a render command to have run');
    assert.ok(!outcome.stderr.includes('to download'), `expected 0 network tile downloads, got:\n${outcome.stderr}`);

    const srcPath = this.driver.outputPath(srcRecording);
    const outPath = renderedVideoPath(this, outVideoName);
    assert.ok(fs.existsSync(outPath), `expected rendered map video at ${outPath}`);

    const tools = await ffmpegTools();
    const [srcProbe, outProbe] = await Promise.all([probeVideo(tools, srcPath), probeVideo(tools, outPath)]);
    assert.equal(outProbe.frames, srcProbe.frames);
    assert.equal(outProbe.fps.str, srcProbe.fps.str);
    assert.equal(outProbe.width, DEFAULT_CONFIG.width);
    assert.equal(outProbe.height, DEFAULT_CONFIG.height);
    decodeAllFrames(tools, outPath);
  },
);

Then('the GPX track file {string} follows {string}', function (this: ArchiveWorld, fileName: string, routeName: string) {
  const gpxPath = this.driver.outputPath(fileName);
  assert.ok(fs.existsSync(gpxPath), `expected GPX track file at ${gpxPath}`);

  const points = parseGpxTrackPoints(fs.readFileSync(gpxPath, 'utf8'));
  const route = resolveRoute(routeName);
  assert.equal(points.length, route.length, `expected ${route.length} GPX points for '${routeName}', got ${points.length}`);
  for (const [index, expected] of route.entries()) {
    const actual = points[index];
    assert.ok(
      Math.abs(actual.lat - expected.lat) <= COORD_TOLERANCE_DEG,
      `expected point ${index} lat ${expected.lat}, got ${actual.lat}`,
    );
    assert.ok(
      Math.abs(actual.lon - expected.lon) <= COORD_TOLERANCE_DEG,
      `expected point ${index} lon ${expected.lon}, got ${actual.lon}`,
    );
  }
});
