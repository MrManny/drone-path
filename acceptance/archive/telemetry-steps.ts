import assert from 'node:assert/strict';
import path from 'node:path';

import { defineParameterType, Given, Then, When } from '@cucumber/cucumber';

import type { ScanRecord } from 'drone-path-archive/scanner';
import type { TelemetrySource } from 'drone-path-core/telemetry-math';

import { resolveRoute } from '../shared/locations.js';

import type { ArchiveWorld } from './world.js';

const BBOX_TOLERANCE_DEG = 1e-5;

defineParameterType({
  name: 'telemetrySource',
  regexp: /CAM meta track|SRT sidecar/,
  transformer: (text: string): TelemetrySource => (text === 'CAM meta track' ? 'cammeta' : 'srt'),
});

function scannedRecord(world: ArchiveWorld, recording: string): ScanRecord {
  const scan = world.lastScan;
  assert.ok(scan !== null, 'expected an archive scan to have run');
  assert.equal(scan.exitCode, 0, `expected CLI exit code 0, got ${scan.exitCode}: ${scan.stderr}`);
  const record = scan.records.find((entry) => path.basename(entry.path) === recording);
  assert.ok(record, `expected '${recording}' among scanned recordings: ${scan.records.map((entry) => entry.path).join(', ')}`);
  return record;
}

function assertBboxFollowsRoute(record: ScanRecord, routeName: string): void {
  const route = resolveRoute(routeName);
  const expected = {
    minLat: Math.min(...route.map((point) => point.lat)),
    maxLat: Math.max(...route.map((point) => point.lat)),
    minLon: Math.min(...route.map((point) => point.lon)),
    maxLon: Math.max(...route.map((point) => point.lon)),
  };
  assert.ok(record.bbox, `expected an indexed bounding box for ${record.path}`);
  for (const key of ['minLat', 'maxLat', 'minLon', 'maxLon'] as const) {
    assert.ok(
      Math.abs(record.bbox[key] - expected[key]) <= BBOX_TOLERANCE_DEG,
      `expected ${key} ${expected[key]} of route '${routeName}', got ${record.bbox[key]}`,
    );
  }
}

Given(
  'a recording {string} with a CAM meta track along {string}',
  async function (this: ArchiveWorld, recording: string, route: string) {
    await this.driver.addRecordingMedia(recording, { route });
  },
);

Given(
  'a recording {string} with a CAM meta track without GPS fixes',
  async function (this: ArchiveWorld, recording: string) {
    await this.driver.addRecordingMedia(recording, 'without-gps-fixes');
  },
);

Given('a recording {string} without a CAM meta track', async function (this: ArchiveWorld, recording: string) {
  await this.driver.addRecordingMedia(recording, null);
});

Given(
  'the recording {string} has an SRT sidecar along {string}',
  function (this: ArchiveWorld, recording: string, route: string) {
    this.driver.addSrtSidecar(recording, { route });
  },
);

Given('the recording {string} has an SRT sidecar without cues', function (this: ArchiveWorld, recording: string) {
  this.driver.addSrtSidecar(recording, 'without-cues');
});

When('I scan the recordings into the archive', function (this: ArchiveWorld) {
  this.lastScan = this.driver.scanRecordingMedia();
});

When('I render the recording {string}', function (this: ArchiveWorld, recording: string) {
  this.lastRender = this.driver.renderRecording(recording);
});

Then(
  'the recording {string} is indexed from its {telemetrySource} along {string}',
  function (this: ArchiveWorld, recording: string, source: TelemetrySource, route: string) {
    const record = scannedRecord(this, recording);
    assert.equal(record.error, null, `unexpected scan error: ${record.error}`);
    assert.equal(record.status, 'ok');
    assert.equal(record.telemetry?.source, source);
    assert.equal(record.telemetry?.fixCount, resolveRoute(route).length);
    assertBboxFollowsRoute(record, route);
  },
);

Then(
  'the recording {string} is indexed from its {telemetrySource} without GPS fixes',
  function (this: ArchiveWorld, recording: string, source: TelemetrySource) {
    const record = scannedRecord(this, recording);
    assert.equal(record.error, null, `unexpected scan error: ${record.error}`);
    assert.equal(record.status, 'no-gps');
    assert.equal(record.telemetry?.source, source);
    assert.equal(record.telemetry?.fixCount, 0);
    assert.equal(record.bbox, null);
  },
);

Then('the recording {string} is indexed without telemetry', function (this: ArchiveWorld, recording: string) {
  const record = scannedRecord(this, recording);
  assert.equal(record.error, null, `unexpected scan error: ${record.error}`);
  assert.equal(record.status, 'no-telemetry');
  assert.equal(record.telemetry, null);
});

Then(
  'indexing the recording {string} fails with {string}',
  function (this: ArchiveWorld, recording: string, message: string) {
    const record = scannedRecord(this, recording);
    assert.equal(record.status, 'error');
    assert.ok(record.error?.includes(message), `expected scan error containing '${message}', got '${record.error}'`);
  },
);

Then('the render fails with {string}', function (this: ArchiveWorld, message: string) {
  const render = this.lastRender;
  assert.ok(render !== null, 'expected a render to have run');
  assert.notEqual(render.exitCode, 0, `expected a non-zero CLI exit code: ${render.stderr}`);
  const expected = `[drone-path] ERROR  ${path.basename(render.videoPath)}: ${message}`;
  assert.ok(render.stderr.includes(expected), `expected stderr to include '${expected}', got:\n${render.stderr}`);
});
