import assert from 'node:assert/strict';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import { SHOTS_AT_POINT_SORTS } from 'drone-path-archive/point-shots';
import type { PointShotMatch, ShotsAtPointSort } from 'drone-path-archive/query';

import { resolveLocation } from '../shared/locations.js';
import { buildFlybySamples, buildPierSamples, samplesToTrackRecords } from '../shared/pier-shots.js';
import type { ArchiveWorld } from './world.js';

type QueryInterface = 'CLI' | 'MCP';

function parseInterface(raw: string): QueryInterface {
  if (raw === 'CLI' || raw === 'MCP') return raw;
  throw new Error(`unexpected interface '${raw}'`);
}

function parseSeconds(raw: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*s$/u.exec(raw.trim());
  if (!match) throw new Error(`unexpected time '${raw}'`);
  return Number(match[1]);
}

function parseApproxPct(raw: string): { value: number; tolerance: number } {
  const trimmed = raw.trim();
  const approx = /^~(\d+(?:\.\d+)?)%$/u.exec(trimmed);
  if (approx) return { value: Number(approx[1]), tolerance: 5 };
  const exact = /^(\d+(?:\.\d+)?)%$/u.exec(trimmed);
  if (exact) return { value: Number(exact[1]), tolerance: 0.1 };
  throw new Error(`unexpected percentage '${raw}'`);
}

function parseSort(raw: string): ShotsAtPointSort {
  if ((SHOTS_AT_POINT_SORTS as readonly string[]).includes(raw)) return raw as ShotsAtPointSort;
  throw new Error(`unexpected sort order '${raw}'`);
}

async function runShotsQuery(
  world: ArchiveWorld,
  iface: QueryInterface,
  locationName: string,
  options: { minDurationSec?: number; sortBy?: ShotsAtPointSort } = {},
): Promise<void> {
  if (iface === 'CLI') {
    world.lastShotsAt = world.driver.shotsAt(locationName, options);
    return;
  }
  const { lat, lon } = resolveLocation(locationName);
  const client = await world.mcp();
  world.lastToolCall = await client.callTool('archive_find_shots_at_point', {
    lat,
    lon,
    ...(options.minDurationSec !== undefined ? { minDurationSec: options.minDurationSec } : {}),
    ...(options.sortBy !== undefined ? { sortBy: options.sortBy } : {}),
  });
}

function readShotsOutcome(world: ArchiveWorld, iface: QueryInterface): PointShotMatch[] {
  if (iface === 'CLI') {
    const outcome = world.lastShotsAt;
    assert.ok(outcome !== null, 'expected archive shots-at CLI command to have run');
    assert.equal(outcome.exitCode, 0, `expected CLI exit code 0, got ${outcome.exitCode}: ${outcome.stderr}`);
    assert.equal(outcome.stderr, '', `unexpected stderr: ${outcome.stderr}`);
    return outcome.shots;
  }
  const outcome = world.lastToolCall;
  assert.ok(outcome !== null, 'expected an MCP tool call to have run');
  assert.equal(outcome.isError, false, `expected the MCP tool call to succeed, got: ${outcome.text}`);
  assert.ok(outcome.structured !== null, 'expected structured MCP tool content');
  assert.match(outcome.text, /\(full result in structuredContent\)$/u);
  const shots = outcome.structured['shots'];
  assert.ok(Array.isArray(shots), `expected shots array in MCP result, got: ${JSON.stringify(outcome.structured)}`);
  return shots as PointShotMatch[];
}

Given(
  '{string} has two smooth glides with {string} in the estimated camera view:',
  function (this: ArchiveWorld, recording: string, locationName: string, table: DataTable) {
    const rows = table.hashes();
    assert.equal(rows.length, 2, 'expected two smooth glide ranges in background table');
    assert.equal(parseSeconds(rows[0]['start']), 10);
    assert.equal(parseSeconds(rows[0]['end']), 13);
    assert.equal(parseSeconds(rows[1]['start']), 30);
    assert.equal(parseSeconds(rows[1]['end']), 36);
    const target = resolveLocation(locationName);
    this.driver.seedCameraTrackRecording(recording, samplesToTrackRecords(buildPierSamples(target)), 'online', 0);
  },
);

Given(
  '{string} passes over {string} with the camera facing away',
  function (this: ArchiveWorld, recording: string, locationName: string) {
    const target = resolveLocation(locationName);
    this.driver.seedCameraTrackRecording(recording, samplesToTrackRecords(buildFlybySamples(target)), 'online', 1);
  },
);

Given('the indexed drive is disconnected', function (this: ArchiveWorld) {
  this.driver.setSeededAvailability('offline');
});

Given(
  'the camera samples at {int} and {int} seconds in {string} are unavailable',
  function (this: ArchiveWorld, firstSec: number, secondSec: number, recording: string) {
    const target = resolveLocation('Lakeside Pier');
    this.driver.seedCameraTrackRecording(
      recording,
      samplesToTrackRecords(buildPierSamples(target, { missingCameraAtSec: [firstSec, secondSec] })),
      'online',
      0,
    );
  },
);

When(
  'I search for shots of {string} in {word}',
  async function (this: ArchiveWorld, locationName: string, rawIface: string) {
    await runShotsQuery(this, parseInterface(rawIface), locationName);
  },
);

When(
  'I search for shots of {string} sorted by {string} in {word}',
  async function (this: ArchiveWorld, locationName: string, sort: string, rawIface: string) {
    await runShotsQuery(this, parseInterface(rawIface), locationName, { sortBy: parseSort(sort) });
  },
);

When(
  'I search for shots of {string} lasting at least {int} seconds in {word}',
  async function (this: ArchiveWorld, locationName: string, minDurationSec: number, rawIface: string) {
    await runShotsQuery(this, parseInterface(rawIface), locationName, { minDurationSec });
  },
);

Then(
  '{word} returns only shots from {string} matching:',
  function (this: ArchiveWorld, rawIface: string, expectedRecording: string, table: DataTable) {
    const shots = readShotsOutcome(this, parseInterface(rawIface));
    const expected = table.hashes();
    assert.equal(shots.length, expected.length, `expected ${expected.length} shots, got ${JSON.stringify(shots)}`);
    for (const [index, row] of expected.entries()) {
      const actual = shots[index];
      assert.equal(path.basename(actual.clip.path), expectedRecording);
      assert.equal(actual.startSec, parseSeconds(row['start']));
      assert.equal(actual.endSec, parseSeconds(row['end']));
      assert.equal(actual.motionType, row['motion']);
      const { value, tolerance } = parseApproxPct(row['mean center distance']);
      assert.ok(
        actual.meanCenterDistancePct !== null &&
          Math.abs(actual.meanCenterDistancePct - value) <= tolerance,
        `expected meanCenterDistancePct ~${value}%, got ${String(actual.meanCenterDistancePct)}`,
      );
    }
  },
);

Then(
  '{word} returns the {int} to {int} second shot first',
  function (this: ArchiveWorld, rawIface: string, startSec: number, endSec: number) {
    const shots = readShotsOutcome(this, parseInterface(rawIface));
    assert.ok(shots.length >= 2, `expected at least 2 shots, got ${shots.length}`);
    assert.equal(shots[0].startSec, startSec);
    assert.equal(shots[0].endSec, endSec);
  },
);

Then(
  '{word} returns only the {int} to {int} second shot from {string} marked {string}',
  function (
    this: ArchiveWorld,
    rawIface: string,
    startSec: number,
    endSec: number,
    expectedRecording: string,
    expectedAvailability: string,
  ) {
    const iface = parseInterface(rawIface);
    const shots = readShotsOutcome(this, iface);
    assert.equal(shots.length, 1, `expected 1 shot, got ${JSON.stringify(shots)}`);
    assert.equal(path.basename(shots[0].clip.path), expectedRecording);
    assert.equal(shots[0].startSec, startSec);
    assert.equal(shots[0].endSec, endSec);
    assert.equal(shots[0].availability, expectedAvailability);
    // CLI `shots-at --json` defaults to `clip: { path }` while top-level `availability` carries availability.
    if (iface === 'MCP') {
      assert.equal(shots[0].clip.availability, expectedAvailability);
    }
  },
);

Then('{word} returns no matching shots', function (this: ArchiveWorld, rawIface: string) {
  const shots = readShotsOutcome(this, parseInterface(rawIface));
  assert.deepEqual(shots, []);
});
