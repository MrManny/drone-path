import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import type { CliOutcome } from './driver.js';
import type { ArchiveWorld } from './world.js';

const ERROR_BANNER = '[drone-path] ERROR: ';

interface JsonClip {
  path: string;
  splitFromKey?: string | null;
}

interface JsonFlight {
  flightId: string;
  clips: JsonClip[];
}

interface JsonSegment {
  type: string;
  clip: Record<string, unknown>;
}

const FULL_ARCHIVE_CLIP_KEYS = [
  'path',
  'mediaType',
  'availability',
  'cameraCreationTime',
  'tags',
  'size',
  'mtimeMs',
  'status',
  'telemetry',
  'bbox',
  'track',
  'error',
  'video',
] as const;

function parseFieldList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((field) => field.trim())
    .filter((field) => field.length > 0);
}

function assertExactVideoFields(clip: Record<string, unknown>, expectedVideoFields: readonly string[], includeVideoKey: boolean): void {
  if (expectedVideoFields.length === 0) {
    if (includeVideoKey) {
      assert.equal(clip['video'], null);
    } else {
      assert.equal(Object.hasOwn(clip, 'video'), false);
    }
    return;
  }
  const video = clip['video'];
  assert.ok(video !== null && typeof video === 'object' && !Array.isArray(video), 'expected video object');
  assert.deepEqual(Object.keys(video).sort(), [...expectedVideoFields].sort());
}

function lastCommand(world: ArchiveWorld): CliOutcome {
  assert.ok(world.lastCommand !== null, 'expected an archive command to have run');
  return world.lastCommand;
}

function assertSucceeded(outcome: CliOutcome): void {
  assert.equal(outcome.exitCode, 0, `expected CLI exit code 0, got ${outcome.exitCode}: ${outcome.stderr}`);
  assert.ok(!outcome.stderr.includes(ERROR_BANNER), `unexpected error on stderr: ${outcome.stderr}`);
}

function jsonOutput<T>(world: ArchiveWorld): T {
  const outcome = lastCommand(world);
  assertSucceeded(outcome);
  return JSON.parse(outcome.stdout) as T;
}

function recordingName(clipPath: string): string {
  return path.basename(clipPath.replaceAll('\\', '/'));
}

function exportedFile(world: ArchiveWorld, fileName: string): string {
  assertSucceeded(lastCommand(world));
  const outputPath = world.driver.outputPath(fileName);
  assert.ok(fs.existsSync(outputPath), `expected exported file ${fileName}`);
  return fs.readFileSync(outputPath, 'utf8');
}

function csvCells(row: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (quoted && char === '"' && row[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells;
}

function ndjsonRecords(text: string): unknown[] {
  return text.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as unknown);
}

Given(
  'the recording {string} has a stored sharpness analysis of {int} samples',
  function (this: ArchiveWorld, recording: string, sampleCount: number) {
    this.driver.seedSharpnessRun(recording, sampleCount);
  },
);

Given('a file named {string} already exists', function (this: ArchiveWorld, fileName: string) {
  this.driver.createFile(fileName, 'existing\n');
});

When('I run the archive command {string}', function (this: ArchiveWorld, command: string) {
  this.lastCommand = this.driver.runArchiveCommand(command);
});

When(
  'I run the extract-frame command {string} with the archive database option carried over',
  function (this: ArchiveWorld, command: string) {
    this.lastCommand = this.driver.runExtractFrameWithArchiveDb(command);
  },
);

Then('standard error warns that {string} is ignored', function (this: ArchiveWorld, option: string) {
  assertSucceeded(lastCommand(this));
  assert.equal(
    lastCommand(this).stderr,
    `[drone-path] WARNING: ignoring ${option}; extract-frame reads the video directly and does not use the archive database\n`,
  );
});

Then('standard output is a JSON array with {int} extracted keyframe(s)', function (this: ArchiveWorld, count: number) {
  const outcome = lastCommand(this);
  assertSucceeded(outcome);
  const keyframes = JSON.parse(outcome.stdout) as unknown[];
  assert.equal(keyframes.length, count);
});

Then('the command succeeds', function (this: ArchiveWorld) {
  assertSucceeded(lastCommand(this));
});

Then('the command fails with the error {string}', function (this: ArchiveWorld, message: string) {
  const outcome = lastCommand(this);
  assert.equal(outcome.exitCode, 1, `expected CLI exit code 1, got ${outcome.exitCode}: ${outcome.stderr}`);
  assert.equal(outcome.stderr, `${ERROR_BANNER}${message}\n`);
});

Then('nothing is written to standard output', function (this: ArchiveWorld) {
  assert.equal(lastCommand(this).stdout, '');
});

Then('standard output is:', function (this: ArchiveWorld, expected: string) {
  const outcome = lastCommand(this);
  assertSucceeded(outcome);
  assert.equal(outcome.stdout, `${expected}\n`);
});

Then('the listed recordings are:', function (this: ArchiveWorld, table: DataTable) {
  const clips = jsonOutput<JsonClip[]>(this);
  assert.deepEqual(
    clips.map((clip) => recordingName(clip.path)),
    table.hashes().map((row) => row['recording']),
  );
});

Then('the listed flights are:', function (this: ArchiveWorld, table: DataTable) {
  const flights = jsonOutput<JsonFlight[]>(this);
  const actual = flights.flatMap((flight, index) =>
    flight.clips.map((clip) => ({
      flight: String(index + 1),
      recording: recordingName(clip.path),
      'split from': clip.splitFromKey ? recordingName(this.driver.indexedRecordingPath(clip.splitFromKey)) : '',
    })),
  );
  const expected = table.hashes().map((row) => ({
    flight: row['flight'],
    recording: row['recording'],
    'split from': row['split from'] ?? '',
  }));
  assert.deepEqual(actual, expected);
});

Then('the listed shot segments are:', function (this: ArchiveWorld, table: DataTable) {
  const segments = jsonOutput<JsonSegment[]>(this);
  assert.deepEqual(
    segments.map((segment) => ({ recording: recordingName(String(segment.clip['path'])), type: segment.type })),
    table.hashes().map((row) => ({ recording: row['recording'], type: row['type'] })),
  );
});

Then('the listed JSON clips have exact fields:', function (this: ArchiveWorld, table: DataTable) {
  const clips = jsonOutput<Record<string, unknown>[]>(this);
  const expected = table.hashes();
  assert.equal(clips.length, expected.length, `expected ${expected.length} clips, got ${JSON.stringify(clips)}`);
  for (const [index, row] of expected.entries()) {
    const clip = clips[index];
    assert.equal(recordingName(String(clip['path'])), row['recording']);
    const expectedFields = parseFieldList(row['fields']);
    assert.deepEqual(Object.keys(clip).sort(), [...expectedFields].sort());
    assertExactVideoFields(clip, parseFieldList(row['video fields']), expectedFields.includes('video'));
  }
});

Then('each listed JSON clip includes the full archive fields:', function (this: ArchiveWorld, table: DataTable) {
  const clips = jsonOutput<Record<string, unknown>[]>(this);
  const expected = table.hashes();
  assert.equal(clips.length, expected.length, `expected ${expected.length} clips, got ${JSON.stringify(clips)}`);
  for (const [index, row] of expected.entries()) {
    const clip = clips[index];
    assert.equal(recordingName(String(clip['path'])), row['recording']);
    for (const key of FULL_ARCHIVE_CLIP_KEYS) {
      assert.equal(Object.hasOwn(clip, key), true, `expected full clip to include '${key}'`);
    }
    assertExactVideoFields(clip, parseFieldList(row['video fields']), true);
  }
});

Then('the listed shot segments have lean clip references:', function (this: ArchiveWorld, table: DataTable) {
  const segments = jsonOutput<JsonSegment[]>(this);
  const expected = table.hashes();
  assert.deepEqual(
    segments.map((segment) => ({
      recording: recordingName(String(segment.clip['path'])),
      type: segment.type,
      clipKeys: Object.keys(segment.clip),
    })),
    expected.map((row) => ({
      recording: row['recording'],
      type: row['type'],
      clipKeys: ['path'],
    })),
  );
});

Then(
  'the exported HTML map {string} shows {int} flight(s)',
  function (this: ArchiveWorld, fileName: string, expectedCount: number) {
    const html = exportedFile(this, fileName);
    const data = /<script type="application\/json" id="archive-data">([\s\S]*?)<\/script>/u.exec(html);
    assert.ok(data, 'expected embedded archive map data');
    const flights = JSON.parse(data[1]) as unknown[];
    assert.equal(flights.length, expectedCount);
  },
);

Then(
  'the exported marker file {string} lists these markers:',
  function (this: ArchiveWorld, fileName: string, table: DataTable) {
    const [header, ...rows] = exportedFile(this, fileName).trimEnd().split('\n');
    assert.match(header, /^#,/u, 'expected a DaVinci Resolve marker CSV header');
    const actual = rows.map((row) => {
      const cells = csvCells(row);
      return { recording: cells[1], marker: cells[6] };
    });
    assert.deepEqual(actual, table.hashes().map((row) => ({ recording: row['recording'], marker: row['marker'] })));
  },
);

Then(
  'the sharpness timeline shows {int} of {int} samples',
  function (this: ArchiveWorld, shown: number, total: number) {
    const timeline = jsonOutput<{ analyzed: boolean; totalSamples: number; samples: unknown[] }>(this);
    assert.equal(timeline.analyzed, true);
    assert.equal(timeline.samples.length, shown);
    assert.equal(timeline.totalSamples, total);
  },
);

Then('standard output contains {int} NDJSON sharpness samples', function (this: ArchiveWorld, expectedCount: number) {
  const outcome = lastCommand(this);
  assertSucceeded(outcome);
  assert.equal(ndjsonRecords(outcome.stdout).length, expectedCount);
});

Then(
  'the file {string} contains {int} NDJSON sharpness samples',
  function (this: ArchiveWorld, fileName: string, expectedCount: number) {
    assert.equal(ndjsonRecords(exportedFile(this, fileName)).length, expectedCount);
  },
);
