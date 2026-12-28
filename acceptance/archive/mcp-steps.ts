import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import type { ArchiveSegment } from 'drone-path-archive/query';
import { SHOT_TYPES } from 'drone-path-core/shot-segmentation';
import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';

import { resolveLocation } from '../shared/locations.js';
import { SEEDED_FPS } from '../shared/seeded-timeline.js';
import type { McpToolOutcome } from './mcp-driver.js';
import type { ArchiveWorld } from './world.js';

function parseShotType(raw: string): ShotType {
  const match = SHOT_TYPES.find((type) => type === raw);
  if (!match) throw new Error(`unexpected shot type '${raw}'`);
  return match;
}

function parseNumber(raw: string, label: string): number {
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(value)) {
    throw new Error(`expected a number for ${label}, got '${raw}'`);
  }
  return value;
}

function successfulResult(world: ArchiveWorld): Record<string, unknown> {
  const outcome = world.lastToolCall;
  assert.ok(outcome !== null, 'expected an MCP tool call to have run');
  assert.equal(outcome.isError, false, `expected the MCP tool call to succeed, got: ${outcome.text}`);
  assert.ok(outcome.structured !== null, 'expected structured MCP tool content');
  assert.match(outcome.text, /\(full result in structuredContent\)$/u, 'text content must summarize structuredContent');
  return outcome.structured;
}

function failedResult(world: ArchiveWorld): McpToolOutcome {
  const outcome = world.lastToolCall;
  assert.ok(outcome !== null, 'expected an MCP tool call to have run');
  assert.equal(outcome.isError, true, `expected the MCP tool call to fail, got: ${outcome.text}`);
  assert.equal(outcome.structured, null, 'failed MCP tool calls must not carry structured content');
  return outcome;
}

interface ClipRef {
  path: string;
}

function listedClips(result: Record<string, unknown>): ClipRef[] {
  if (Array.isArray(result['clips'])) return result['clips'] as ClipRef[];
  if (Array.isArray(result['hits'])) return (result['hits'] as Array<{ clip: ClipRef }>).map((hit) => hit.clip);
  if (Array.isArray(result['segments'])) {
    return (result['segments'] as Array<{ clip: ClipRef }>).map((seg) => seg.clip);
  }
  if (Array.isArray(result['flights'])) {
    return (result['flights'] as Array<{ clips: ClipRef[] }>).flatMap((flight) => flight.clips);
  }
  throw new Error(`MCP tool result lists no recordings: ${JSON.stringify(result)}`);
}

function valueAt(result: Record<string, unknown>, dottedPath: string): unknown {
  return dottedPath.split('.').reduce<unknown>((current, key) => {
    if (current === null || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[key];
  }, result);
}

async function callTool(world: ArchiveWorld, tool: string, args: Record<string, unknown>): Promise<void> {
  const client = await world.mcp();
  world.lastToolCall = await client.callTool(tool, args);
}

Given(
  'the archived recording {string} has these shot segments:',
  function (this: ArchiveWorld, recording: string, table: DataTable) {
    const segments: KinematicShot[] = table.hashes().map((row) => {
      const startSec = parseNumber(row['start'], 'start');
      const endSec = parseNumber(row['end'], 'end');
      return {
        type: parseShotType(row['shot']),
        startSec,
        endSec,
        durationSec: endSec - startSec,
        smoothness: parseNumber(row['smoothness'], 'smoothness'),
        exposureStable: true,
        meanSpeedMps: 0,
        meanYawRateDegPerSec: 0,
      };
    });
    this.driver.seedShotSegments(recording, segments);
  },
);

Given(
  'the archived recording {string} has this stored sharpness timeline:',
  function (this: ArchiveWorld, recording: string, table: DataTable) {
    this.driver.seedSharpnessTimeline(
      recording,
      table.hashes().map((row) => {
        const tSec = parseNumber(row['time'], 'time');
        return {
          frameIndex: Math.round(tSec * SEEDED_FPS),
          tSec,
          sharpnessScore: parseNumber(row['sharpness'], 'sharpness'),
          edgeCoverage: parseNumber(row['edge coverage'], 'edge coverage'),
        };
      }),
    );
  },
);

When('an MCP client lists the available tools', async function (this: ArchiveWorld) {
  const client = await this.mcp();
  this.lastToolNames = await client.listToolNames();
});

When('an MCP client calls {string}', async function (this: ArchiveWorld, tool: string) {
  await callTool(this, tool, {});
});

When(
  'an MCP client calls {string} with:',
  async function (this: ArchiveWorld, tool: string, argsJson: string) {
    const args = JSON.parse(argsJson) as unknown;
    assert.ok(args !== null && typeof args === 'object' && !Array.isArray(args), 'expected a JSON object');
    await callTool(this, tool, args as Record<string, unknown>);
  },
);

When(
  'an MCP client calls {string} within {int} meters of {string}',
  async function (this: ArchiveWorld, tool: string, radiusM: number, locationName: string) {
    const { lat, lon } = resolveLocation(locationName);
    await callTool(this, tool, { lat, lon, radiusM });
  },
);

When(
  'an MCP client calls {string} for the recording {string}',
  async function (this: ArchiveWorld, tool: string, recording: string) {
    await callTool(this, tool, { videoPath: recording });
  },
);

Then('the MCP server offers these tools:', function (this: ArchiveWorld, table: DataTable) {
  assert.ok(this.lastToolNames !== null, 'expected the MCP tools to have been listed');
  for (const { tool } of table.hashes()) {
    assert.ok(this.lastToolNames.includes(tool), `expected the MCP server to offer '${tool}'`);
  }
});

Then('the MCP tool result lists these recordings:', function (this: ArchiveWorld, table: DataTable) {
  const result = successfulResult(this);
  const expected = table.hashes().map((row) => row['recording']);
  assert.deepEqual(listedClips(result).map((clip) => path.basename(clip.path)), expected);
  assert.equal(result['count'], expected.length);
});

Then('the MCP tool result lists no recordings', function (this: ArchiveWorld) {
  const result = successfulResult(this);
  assert.deepEqual(listedClips(result), []);
  assert.equal(result['count'], 0);
});

Then('the MCP tool result lists these shot segments:', function (this: ArchiveWorld, table: DataTable) {
  const result = successfulResult(this);
  const segments = result['segments'] as ArchiveSegment[] | undefined;
  assert.ok(Array.isArray(segments), `expected listed segments, got: ${JSON.stringify(result)}`);
  const actual = segments.map((segment) => ({
    recording: path.basename(segment.clip.path),
    shot: segment.type,
    start: segment.startSec,
    end: segment.endSec,
  }));
  const expected = table.hashes().map((row) => ({
    recording: row['recording'],
    shot: parseShotType(row['shot']),
    start: parseNumber(row['start'], 'start'),
    end: parseNumber(row['end'], 'end'),
  }));
  assert.deepEqual(actual, expected);
  assert.equal(result['count'], expected.length);
});

Then('the MCP tool result reports:', function (this: ArchiveWorld, table: DataTable) {
  const result = successfulResult(this);
  for (const row of table.hashes()) {
    assert.deepEqual(
      valueAt(result, row['field']),
      JSON.parse(row['value']) as unknown,
      `unexpected value for '${row['field']}' in ${JSON.stringify(result)}`,
    );
  }
});

Then(
  'the MCP tool result reports the full path of the recording {string} as {string}',
  function (this: ArchiveWorld, recording: string, field: string) {
    const result = successfulResult(this);
    // Seeded recordings may be offline, so only their folder can be canonicalized.
    const recordingPath = this.driver.outputPath(recording);
    const expected = path.join(fs.realpathSync(path.dirname(recordingPath)), path.basename(recordingPath));
    assert.equal(valueAt(result, field), expected);
  },
);

Then('the MCP tool call fails with {string}', function (this: ArchiveWorld, message: string) {
  const outcome = failedResult(this);
  if (!outcome.text.includes(message)) {
    throw new Error(`expected an MCP tool error containing '${message}', got: ${outcome.text}`);
  }
});
