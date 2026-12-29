import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import type { ArchiveAvailability } from 'drone-path-archive/query';
import type { MediaType } from 'drone-path-archive/scanner';

import type { ArchiveWorld } from './world.js';

function optionalCell(raw: string | undefined): string | undefined {
  return raw === undefined || raw.trim() === '' ? undefined : raw.trim();
}

function parseFileSize(raw: string | undefined): number | undefined {
  const value = optionalCell(raw);
  if (value === undefined) return undefined;
  if (!/^\d+$/u.test(value)) throw new Error(`unexpected file size '${raw}'`);
  return Number(value);
}

function parseAvailability(raw: string | undefined): ArchiveAvailability | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  if (raw === 'online' || raw === 'offline') return raw;
  throw new Error(`unexpected availability '${raw}'`);
}

function parseMediaType(raw: string | undefined): MediaType | undefined {
  const value = optionalCell(raw);
  if (value === undefined) return undefined;
  if (value === 'video' || value === 'photo') return value;
  throw new Error(`unexpected media type '${raw}'`);
}

function parseTags(raw: string | undefined): string[] | undefined {
  const value = optionalCell(raw);
  if (value === undefined) return undefined;
  return value.split(',').map((tag) => tag.trim()).filter((tag) => tag.length > 0);
}

Given('an archive containing these indexed recordings:', function (this: ArchiveWorld, table: DataTable) {
  const rows = table.hashes();
  this.driver.seedRecordings(
    rows.map((row) => ({
      recording: row['recording'],
      route: row['route'],
      availability: parseAvailability(row['availability']),
      cameraTime: optionalCell(row['camera time']),
      fileSize: parseFileSize(row['file size']),
      mediaType: parseMediaType(row['media type']),
      tags: parseTags(row['tags']),
    })),
  );
});

When(
  'I search the archive within {int} meters of {string}',
  function (this: ArchiveWorld, radiusM: number, locationName: string) {
    this.lastSearch = this.driver.searchNear(locationName, radiusM);
  },
);

Then('the matching recordings are:', function (this: ArchiveWorld, table: DataTable) {
  assert.ok(this.lastSearch !== null, 'expected an archive search to have run');
  assert.equal(
    this.lastSearch.exitCode,
    0,
    `expected CLI exit code 0, got ${this.lastSearch.exitCode}: ${this.lastSearch.stderr}`,
  );
  assert.equal(this.lastSearch.stderr, '', `unexpected stderr: ${this.lastSearch.stderr}`);

  const expected = table.hashes().map((row) => row['recording']);
  const actual = this.lastSearch.hits.map((hit) => path.basename(hit.clip.path));
  assert.deepEqual(actual, expected);
});

Then('no recordings match the search', function (this: ArchiveWorld) {
  assert.ok(this.lastSearch !== null, 'expected an archive search to have run');
  assert.equal(
    this.lastSearch.exitCode,
    0,
    `expected CLI exit code 0, got ${this.lastSearch.exitCode}: ${this.lastSearch.stderr}`,
  );
  assert.equal(this.lastSearch.stderr, '', `unexpected stderr: ${this.lastSearch.stderr}`);
  assert.deepEqual(this.lastSearch.hits, []);
});

When('I export the archive tracks to {string}', function (this: ArchiveWorld, outputFileName: string) {
  this.lastExport = this.driver.exportTracks(outputFileName);
});

Then(
  'the exported GeoJSON track file {string} contains {int} flight features',
  function (this: ArchiveWorld, outputFileName: string, expectedCount: number) {
    assert.ok(this.lastExport !== null, 'expected an archive export to have run');
    assert.equal(
      this.lastExport.exitCode,
      0,
      `expected CLI exit code 0, got ${this.lastExport.exitCode}: ${this.lastExport.stderr}`,
    );
    assert.equal(this.lastExport.stderr, '', `unexpected stderr: ${this.lastExport.stderr}`);
    assert.equal(path.basename(this.lastExport.outputPath), outputFileName);
    assert.ok(fs.existsSync(this.lastExport.outputPath), `expected exported file at ${this.lastExport.outputPath}`);

    const parsed = JSON.parse(fs.readFileSync(this.lastExport.outputPath, 'utf8')) as {
      type?: unknown;
      features?: Array<{ type?: unknown; geometry?: { type?: unknown; coordinates?: unknown[] } }>;
    };
    assert.equal(parsed.type, 'FeatureCollection');
    assert.ok(Array.isArray(parsed.features), 'expected GeoJSON features array');
    assert.equal(parsed.features.length, expectedCount);
    for (const feature of parsed.features) {
      assert.equal(feature.type, 'Feature');
      assert.ok(feature.geometry?.coordinates && feature.geometry.coordinates.length > 0);
    }
  },
);
