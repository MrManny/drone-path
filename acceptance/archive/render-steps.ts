import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';

import { probeVideo } from 'drone-path-core/ffmpeg';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { Bbox } from 'drone-path-core/geo';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import { planView } from 'drone-path-engine/plan';
import { solidPng } from 'drone-path-engine/png';
import { tilePaths } from 'drone-path-engine/tilecache';

import { dvtmPositionPacket, withCamMetaTrack } from '../shared/cammeta-mp4.js';
import { requireAcceptanceFfmpegTools, writeTemplateClip } from '../shared/ffmpeg-fixtures.js';
import { resolveRoute } from '../shared/locations.js';
import type { RouteWaypoint } from '../shared/locations.js';

import { RENDER_TIMEOUT_MS, splitCommandLine } from './driver.js';
import type { ArchiveWorld } from './world.js';

const SHORT_CLIP_DURATION_SEC = 3;
const SHORT_CLIP_FPS = 2;
const CLIP_CREATION_TIME = '2026-06-15T10:00:00.000Z';
const TILE_COLOR = '#1e293b';
const COORD_TOLERANCE_DEG = 1e-5;

interface GpxTrackPoint {
  lat: number;
  lon: number;
  ele: number | null;
}

function tileCacheDirFor(dbPath: string): string {
  return path.join(path.dirname(dbPath), 'tile-cache');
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
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const templatePath = path.join(scratchDir, '_short-render-template.mp4');
  writeTemplateClip(tools, templatePath, {
    fps: SHORT_CLIP_FPS,
    durationSec: SHORT_CLIP_DURATION_SEC,
    creationTime: CLIP_CREATION_TIME,
  });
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
    const tools = await requireAcceptanceFfmpegTools();
    createShortCamMetaRecording(tools, this.driver.outputPath(recording), path.dirname(dbPath), route);
    seedOfflineTiles(tileCacheDirFor(dbPath), route);
  },
);

When('I run the render command {string}', function (this: ArchiveWorld, command: string) {
  const { dbPath } = this.driver.mcpLaunch();
  const args = splitCommandLine(command);
  assert.ok(args.length > 0, 'expected render command arguments');
  this.lastCommand = this.driver.runCli('render', args, {
    timeoutMs: RENDER_TIMEOUT_MS,
    extraEnv: {
      DRONEPATH_TILE_CACHE: tileCacheDirFor(dbPath),
    },
  });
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

    const tools = await requireAcceptanceFfmpegTools();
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

interface PixelBox {
  count: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

interface RawFrame {
  width: number;
  height: number;
  rgb: Buffer;
}

async function extractFirstFrameRgb(tools: FfmpegToolPaths, videoPath: string): Promise<RawFrame> {
  assert.ok(fs.existsSync(videoPath), `expected rendered map video at ${videoPath}`);
  const probe = await probeVideo(tools, videoPath);
  const result = spawnSync(
    tools.ffmpeg,
    ['-v', 'error', '-i', videoPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { maxBuffer: probe.width * probe.height * 3 + 1024 * 1024 },
  );
  if (result.error) {
    throw new Error(`failed to extract frame 0 from ${videoPath}: ${result.error.message}`, {
      cause: result.error,
    });
  }
  assert.equal(
    result.status,
    0,
    `expected ffmpeg frame extraction exit 0 for ${videoPath}, got ${result.status}: ${result.stderr.toString('utf8')}`,
  );
  const expectedBytes = probe.width * probe.height * 3;
  assert.equal(
    result.stdout.length,
    expectedBytes,
    `expected ${expectedBytes} RGB bytes for ${videoPath}, got ${result.stdout.length}`,
  );
  return { width: probe.width, height: probe.height, rgb: result.stdout };
}

function scanBox(
  frame: RawFrame,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  match: (r: number, g: number, b: number) => boolean,
): PixelBox {
  let count = 0;
  let minX = frame.width;
  let maxX = -1;
  let minY = frame.height;
  let maxY = -1;
  for (let y = bounds.minY; y < bounds.maxY; y++) {
    for (let x = bounds.minX; x < bounds.maxX; x++) {
      const i = (y * frame.width + x) * 3;
      if (!match(frame.rgb[i], frame.rgb[i + 1], frame.rgb[i + 2])) continue;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return {
    count,
    minX,
    maxX,
    minY,
    maxY,
    width: maxX >= minX ? maxX - minX + 1 : 0,
    height: maxY >= minY ? maxY - minY + 1 : 0,
  };
}

Then(
  'the HUD readout chips in {string} are scaled larger than in {string}',
  async function (this: ArchiveWorld, scaledName: string, defaultName: string) {
    const tools = await requireAcceptanceFfmpegTools();
    const [scaled, baseline] = await Promise.all([
      extractFirstFrameRgb(tools, renderedVideoPath(this, scaledName)),
      extractFirstFrameRgb(tools, renderedVideoPath(this, defaultName)),
    ]);
    assert.equal(scaled.width, baseline.width);
    assert.equal(scaled.height, baseline.height);

    const hudRegion = {
      minX: 0,
      maxX: Math.floor(baseline.width * 0.45),
      minY: 0,
      maxY: Math.floor(baseline.height * 0.45),
    };
    const isHudInk = (r: number, g: number, b: number) => Math.max(r, g, b) > 130;
    const defaultBox = scanBox(baseline, hudRegion, isHudInk);
    const scaledBox = scanBox(scaled, hudRegion, isHudInk);

    assert.ok(defaultBox.count > 0, 'expected visible HUD ink pixels in default render');
    assert.ok(
      scaledBox.width >= defaultBox.width * 1.3,
      `expected scaled HUD width ${scaledBox.width} >= 1.3x default ${defaultBox.width} (counts: scaled=${scaledBox.count}, default=${defaultBox.count})`,
    );
    assert.ok(
      scaledBox.height >= defaultBox.height * 1.3,
      `expected scaled HUD height ${scaledBox.height} >= 1.3x default ${defaultBox.height} (counts: scaled=${scaledBox.count}, default=${defaultBox.count})`,
    );
  },
);

Then(
  'the scale bar and attribution in {string} match {string}',
  async function (this: ArchiveWorld, scaledName: string, defaultName: string) {
    const tools = await requireAcceptanceFfmpegTools();
    const [scaled, baseline] = await Promise.all([
      extractFirstFrameRgb(tools, renderedVideoPath(this, scaledName)),
      extractFirstFrameRgb(tools, renderedVideoPath(this, defaultName)),
    ]);
    assert.equal(scaled.width, baseline.width);
    assert.equal(scaled.height, baseline.height);

    const startY = Math.max(0, baseline.height - 60);
    let absDiff = 0;
    let channels = 0;
    for (let y = startY; y < baseline.height; y++) {
      for (let x = 0; x < baseline.width; x++) {
        const i = (y * baseline.width + x) * 3;
        absDiff += Math.abs(scaled.rgb[i] - baseline.rgb[i]);
        absDiff += Math.abs(scaled.rgb[i + 1] - baseline.rgb[i + 1]);
        absDiff += Math.abs(scaled.rgb[i + 2] - baseline.rgb[i + 2]);
        channels += 3;
      }
    }
    const meanDiff = absDiff / channels;
    assert.ok(
      meanDiff < 2.0,
      `expected bottom chrome mean absolute per-channel diff < 2.0, got ${meanDiff.toFixed(3)}`,
    );
  },
);

Then(
  'the HUD readout chips in {string} use a bright background with dark foreground text',
  async function (this: ArchiveWorld, videoName: string) {
    const tools = await requireAcceptanceFfmpegTools();
    const frame = await extractFirstFrameRgb(tools, renderedVideoPath(this, videoName));
    const hudRegion = {
      minX: 0,
      maxX: Math.floor(frame.width * 0.45),
      minY: 0,
      maxY: Math.floor(frame.height * 0.45),
    };
    const brightBg = scanBox(
      frame,
      hudRegion,
      (r, g, b) => r >= 200 && g >= 200 && b >= 200,
    );
    assert.ok(
      brightBg.count >= 1500,
      `expected >= 1500 bright HUD chip background pixels, got ${brightBg.count}`,
    );

    const chipBounds = {
      minX: brightBg.minX,
      maxX: brightBg.maxX + 1,
      minY: brightBg.minY,
      maxY: brightBg.maxY + 1,
    };
    const darkFg = scanBox(
      frame,
      chipBounds,
      (r, g, b) => r <= 90 && g <= 90 && b <= 110,
    );
    const blueAccent = scanBox(
      frame,
      chipBounds,
      (r, _g, b) => b >= 70 && b - r >= 35,
    );
    assert.ok(
      darkFg.count >= 40,
      `expected >= 40 dark foreground pixels inside bright HUD chips, got ${darkFg.count}`,
    );
    assert.ok(
      blueAccent.count >= 40,
      `expected >= 40 #1a237e blue accent pixels inside bright HUD chips, got ${blueAccent.count}`,
    );
  },
);
