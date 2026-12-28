import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import { scanArchive } from 'drone-path-archive/indexed-scan';
import { ffprobeJson } from 'drone-path-core/ffmpeg';

import { requireAcceptanceFfmpegTools } from '../shared/ffmpeg-fixtures.js';
import { resolveLocation, resolveRoute } from '../shared/locations.js';
import { RecordingMediaFolder } from './media.js';
import type { McpToolOutcome } from './mcp-driver.js';
import type { ArchiveWorld } from './world.js';

const COORD_TOLERANCE_DEG = 1e-5;
const TIME_TOLERANCE_SEC = 1e-3;

interface TelemetrySample {
  tSec: number;
  lat: number | null;
  lon: number | null;
}

interface TelemetryToolResult {
  status: string;
  samples: TelemetrySample[];
}

interface KeyframeEntry {
  path: string;
  tSec: number;
  width: number;
  height: number;
  telemetry: {
    lat: number | null;
    lon: number | null;
  } | null;
}

interface ExtractKeyframesToolResult {
  count: number;
  keyframes: KeyframeEntry[];
}

interface ContactSheetTileEntry {
  index: number;
  row: number;
  col: number;
  tSec: number;
  frame: number;
}

interface ContactSheetToolResult {
  path: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  fromSec: number;
  toSec: number;
  tiles: ContactSheetTileEntry[];
}

interface McpKeyframeState {
  recordingsDir: string;
  foundClipPath?: string;
  telemetryResult?: TelemetryToolResult;
  requestedSample?: { tSec: number; lat: number; lon: number };
  keyframeTool?: string;
  keyframeResult?: ExtractKeyframesToolResult;
  keyframeArgs?: Record<string, unknown>;
  contactSheetTool?: string;
  contactSheetArgs?: Record<string, unknown>;
  contactSheetResult?: ContactSheetToolResult;
  outDir?: string;
}

const scenarioStates = new WeakMap<ArchiveWorld, McpKeyframeState>();

function stateOf(world: ArchiveWorld): McpKeyframeState {
  const state = scenarioStates.get(world);
  assert.ok(state !== undefined, 'expected real MCP recordings to have been seeded in the allowed root');
  return state;
}

function assertSuccessfulMcpResult(outcome: McpToolOutcome): Record<string, unknown> {
  assert.equal(outcome.isError, false, `expected the MCP tool call to succeed, got: ${outcome.text}`);
  assert.ok(outcome.structured !== null, 'expected structured MCP tool content');
  assert.match(outcome.text, /\(full result in structuredContent\)$/u, 'text content must summarize structuredContent');
  return outcome.structured;
}

function isFileInsideDir(filePath: string, dirPath: string): boolean {
  const realDir = fs.realpathSync(dirPath);
  const realFile = fs.realpathSync(filePath);
  const normalize = (value: string) => (process.platform === 'win32' ? value.toLowerCase() : value);
  const rel = path.relative(normalize(realDir), normalize(realFile));
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

async function assertDecodableJpeg(
  filePath: string,
  expectedDir: string,
  expectedWidth: number,
  expectedHeight: number,
): Promise<void> {
  assert.ok(fs.existsSync(filePath), `expected JPEG file to exist at ${filePath}`);
  assert.ok(
    isFileInsideDir(filePath, expectedDir),
    `expected JPEG file ${filePath} to be inside ${expectedDir}`,
  );

  const bytes = fs.readFileSync(filePath);
  assert.ok(bytes.length >= 4, `expected non-trivial JPEG byte length, got ${bytes.length}`);
  assert.equal(bytes[0], 0xff, 'expected JPEG SOI marker byte 0 (0xff)');
  assert.equal(bytes[1], 0xd8, 'expected JPEG SOI marker byte 1 (0xd8)');
  assert.equal(bytes[bytes.length - 2], 0xff, 'expected JPEG EOI marker byte -2 (0xff)');
  assert.equal(bytes[bytes.length - 1], 0xd9, 'expected JPEG EOI marker byte -1 (0xd9)');

  const tools = await requireAcceptanceFfmpegTools();
  const probed = await ffprobeJson(tools, filePath, [
    '-show_entries',
    'stream=codec_name,width,height',
    '-of',
    'json',
  ]);
  const streams = (probed['streams'] ?? []) as Array<{
    codec_name?: unknown;
    width?: unknown;
    height?: unknown;
  }>;
  const stream = streams[0];
  assert.ok(stream !== undefined, `expected ffprobe stream for ${filePath}`);
  assert.equal(stream.codec_name, 'mjpeg', `expected mjpeg codec, got ${String(stream.codec_name)}`);
  assert.ok(typeof stream.width === 'number' && stream.width > 0, `expected positive width, got ${String(stream.width)}`);
  assert.ok(typeof stream.height === 'number' && stream.height > 0, `expected positive height, got ${String(stream.height)}`);
  assert.equal(stream.width, expectedWidth);
  assert.equal(stream.height, expectedHeight);

  const decoded = execFileSync(
    tools.ffmpeg,
    ['-v', 'error', '-c:v', 'mjpeg', '-i', filePath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  assert.equal(
    decoded.length,
    stream.width * stream.height * 3,
    `expected ${stream.width * stream.height * 3} raw RGB24 bytes, got ${decoded.length}`,
  );
}

Given(
  'an archive of real recordings inside the MCP allowed root:',
  async function (this: ArchiveWorld, table: DataTable) {
    const { dbPath, recordingsDir } = this.driver.mcpLaunch();
    const media = new RecordingMediaFolder(recordingsDir, path.join(path.dirname(dbPath), 'mcp-media-templates'));
    const rows = table.hashes();
    for (const row of rows) {
      await media.addRecording(row['recording'], { route: row['route'] });
    }
    const records = await scanArchive([recordingsDir], { db: dbPath, getTools: requireAcceptanceFfmpegTools });
    assert.equal(records.length, rows.length, `expected ${rows.length} scanned recordings, got ${records.length}`);
    for (const record of records) {
      assert.equal(record.status, 'ok', `expected scanned recording ${record.path} to have status 'ok', got '${record.status}'`);
    }
    scenarioStates.set(this, { recordingsDir });
  },
);

When(
  'an MCP client finds a recording with {string} within {int} meters of {string}',
  async function (this: ArchiveWorld, tool: string, radiusM: number, locationName: string) {
    const state = stateOf(this);
    const { lat, lon } = resolveLocation(locationName);
    const client = await this.mcp();
    const outcome = await client.callTool(tool, { lat, lon, radiusM });
    const structured = assertSuccessfulMcpResult(outcome);
    const hits = structured['hits'];
    assert.ok(Array.isArray(hits), `expected hits array in ${JSON.stringify(structured)}`);
    assert.equal(hits.length, 1, `expected 1 matching recording near '${locationName}', got ${hits.length}`);
    const firstHit = hits[0] as { clip?: { path?: unknown } } | undefined;
    const clipPath = firstHit?.clip?.path;
    assert.ok(typeof clipPath === 'string' && clipPath.length > 0, `expected clip path in hit: ${JSON.stringify(firstHit)}`);
    state.foundClipPath = clipPath;
  },
);

When(
  "reads that recording's sampled telemetry with {string}",
  async function (this: ArchiveWorld, tool: string) {
    const state = stateOf(this);
    assert.ok(state.foundClipPath !== undefined, 'expected a clip path from archive_find_at_point');
    const client = await this.mcp();
    const outcome = await client.callTool(tool, { videoPath: state.foundClipPath });
    const structured = assertSuccessfulMcpResult(outcome);
    const status = structured['status'];
    const rawSamples = structured['samples'];
    assert.ok(typeof status === 'string', `expected status string in ${JSON.stringify(structured)}`);
    assert.ok(Array.isArray(rawSamples), `expected samples array in ${JSON.stringify(structured)}`);
    const samples = rawSamples as TelemetrySample[];
    const chosen = samples.find((sample) => typeof sample.tSec === 'number' && sample.tSec > 0);
    assert.ok(chosen !== undefined, `expected a telemetry sample with tSec > 0 in ${JSON.stringify(samples)}`);
    assert.ok(
      typeof chosen.lat === 'number' && Number.isFinite(chosen.lat) &&
      typeof chosen.lon === 'number' && Number.isFinite(chosen.lon),
      `expected finite lat/lon on chosen sample: ${JSON.stringify(chosen)}`,
    );
    state.telemetryResult = { status, samples };
    state.requestedSample = { tSec: chosen.tSec, lat: chosen.lat, lon: chosen.lon };
  },
);

When(
  'extracts a keyframe at a non-zero returned sample time with {string} into {string}',
  async function (this: ArchiveWorld, tool: string, outSubdir: string) {
    const state = stateOf(this);
    assert.ok(state.foundClipPath !== undefined, 'expected a clip path from archive_find_at_point');
    assert.ok(state.requestedSample !== undefined, 'expected a non-zero telemetry sample from clip_get_telemetry');
    const outDir = path.join(state.recordingsDir, outSubdir);
    const client = await this.mcp();
    const args = { videoPath: state.foundClipPath, at: [state.requestedSample.tSec], outDir };
    const outcome = await client.callTool(tool, args);
    const structured = assertSuccessfulMcpResult(outcome);
    const count = structured['count'];
    const keyframes = structured['keyframes'];
    assert.ok(typeof count === 'number', `expected numeric count in ${JSON.stringify(structured)}`);
    assert.ok(Array.isArray(keyframes), `expected keyframes array in ${JSON.stringify(structured)}`);
    state.keyframeTool = tool;
    state.keyframeResult = { count, keyframes: keyframes as KeyframeEntry[] };
    state.keyframeArgs = args;
    state.outDir = outDir;
  },
);

When(
  'extracts the same keyframe again with {string}',
  async function (this: ArchiveWorld, tool: string) {
    const { keyframeArgs } = stateOf(this);
    assert.ok(keyframeArgs !== undefined, 'expected an earlier keyframe extraction');
    const client = await this.mcp();
    this.lastToolCall = await client.callTool(tool, keyframeArgs);
  },
);

Then(
  'the sampled telemetry follows {string}',
  function (this: ArchiveWorld, routeName: string) {
    const state = stateOf(this);
    const telemetry = state.telemetryResult;
    assert.ok(telemetry !== undefined, 'expected sampled telemetry result');
    assert.equal(telemetry.status, 'ok', `expected telemetry status 'ok', got '${telemetry.status}'`);
    const expected = resolveRoute(routeName);
    assert.equal(
      telemetry.samples.length,
      expected.length,
      `expected ${expected.length} telemetry samples for '${routeName}', got ${telemetry.samples.length}`,
    );
    for (const [index, waypoint] of expected.entries()) {
      const sample = telemetry.samples[index];
      assert.ok(
        Math.abs(sample.tSec - waypoint.tSec) <= TIME_TOLERANCE_SEC,
        `sample ${index} tSec mismatch: expected ${waypoint.tSec}, got ${sample.tSec}`,
      );
      assert.ok(
        typeof sample.lat === 'number' && Math.abs(sample.lat - waypoint.lat) <= COORD_TOLERANCE_DEG,
        `sample ${index} lat mismatch: expected ${waypoint.lat}, got ${sample.lat}`,
      );
      assert.ok(
        typeof sample.lon === 'number' && Math.abs(sample.lon - waypoint.lon) <= COORD_TOLERANCE_DEG,
        `sample ${index} lon mismatch: expected ${waypoint.lon}, got ${sample.lon}`,
      );
    }
  },
);

Then(
  '{string} reports {int} keyframe(s) at that sample time',
  function (this: ArchiveWorld, tool: string, expectedCount: number) {
    const state = stateOf(this);
    assert.equal(state.keyframeTool, tool, `expected keyframe extraction via '${tool}'`);
    const result = state.keyframeResult;
    const requested = state.requestedSample;
    assert.ok(result !== undefined, 'expected keyframe extraction result');
    assert.ok(requested !== undefined, 'expected requested sample');
    assert.equal(result.count, expectedCount);
    assert.equal(result.keyframes.length, expectedCount);
    const keyframe = result.keyframes[0];
    assert.ok(keyframe !== undefined, 'expected a reported keyframe entry');
    assert.equal(keyframe.tSec, requested.tSec);
    assert.ok(keyframe.telemetry !== null, 'expected telemetry snapshot on extracted keyframe');
    assert.ok(
      typeof keyframe.telemetry.lat === 'number' &&
      Math.abs(keyframe.telemetry.lat - requested.lat) <= COORD_TOLERANCE_DEG,
      `keyframe lat mismatch: expected ${requested.lat}, got ${keyframe.telemetry.lat}`,
    );
    assert.ok(
      typeof keyframe.telemetry.lon === 'number' &&
      Math.abs(keyframe.telemetry.lon - requested.lon) <= COORD_TOLERANCE_DEG,
      `keyframe lon mismatch: expected ${requested.lon}, got ${keyframe.telemetry.lon}`,
    );
  },
);

Then(
  'the reported keyframe file in {string} is a decodable JPEG',
  async function (this: ArchiveWorld, outSubdir: string) {
    const state = stateOf(this);
    const result = state.keyframeResult;
    assert.ok(result !== undefined && result.keyframes.length > 0, 'expected extracted keyframe result');
    const keyframe = result.keyframes[0];
    await assertDecodableJpeg(
      keyframe.path,
      path.join(state.recordingsDir, outSubdir),
      keyframe.width,
      keyframe.height,
    );
  },
);

When(
  'extracts a {int}x{int} contact sheet with {string} to {string}',
  async function (this: ArchiveWorld, cols: number, rows: number, tool: string, relOutPath: string) {
    const state = stateOf(this);
    assert.ok(state.foundClipPath !== undefined, 'expected a clip path from archive_find_at_point');
    const outPath = path.join(state.recordingsDir, relOutPath);
    const client = await this.mcp();
    const args = { videoPath: state.foundClipPath, cols, rows, tileWidth: 160, outPath };
    const outcome = await client.callTool(tool, args);
    const structured = assertSuccessfulMcpResult(outcome);
    assert.ok(typeof structured['path'] === 'string', `expected path in ${JSON.stringify(structured)}`);
    assert.ok(Array.isArray(structured['tiles']), `expected tiles array in ${JSON.stringify(structured)}`);
    state.contactSheetTool = tool;
    state.contactSheetResult = structured as unknown as ContactSheetToolResult;
    state.contactSheetArgs = args;
  },
);

When(
  'extracts the same contact sheet again with {string}',
  async function (this: ArchiveWorld, tool: string) {
    const { contactSheetArgs } = stateOf(this);
    assert.ok(contactSheetArgs !== undefined, 'expected an earlier contact sheet extraction');
    const client = await this.mcp();
    this.lastToolCall = await client.callTool(tool, contactSheetArgs);
  },
);

Then(
  '{string} reports a {int}x{int} grid of {int} tiles',
  function (this: ArchiveWorld, tool: string, cols: number, rows: number, expectedTiles: number) {
    const state = stateOf(this);
    assert.equal(state.contactSheetTool, tool, `expected contact sheet extraction via '${tool}'`);
    const result = state.contactSheetResult;
    assert.ok(result !== undefined, 'expected contact sheet result');
    assert.equal(result.cols, cols);
    assert.equal(result.rows, rows);
    assert.equal(result.tiles.length, expectedTiles);
    for (let i = 0; i < expectedTiles; i++) {
      const tile: ContactSheetTileEntry = result.tiles[i];
      assert.equal(tile.index, i);
      assert.equal(tile.row, Math.floor(i / cols));
      assert.equal(tile.col, i % cols);
      assert.ok(tile.tSec >= result.fromSec && tile.tSec <= result.toSec);
    }
  },
);

Then(
  'the reported contact sheet file in {string} is a decodable JPEG',
  async function (this: ArchiveWorld, outSubdir: string) {
    const state = stateOf(this);
    const result = state.contactSheetResult;
    assert.ok(result !== undefined, 'expected contact sheet result');
    await assertDecodableJpeg(
      result.path,
      path.join(state.recordingsDir, outSubdir),
      result.width,
      result.height,
    );
  },
);
