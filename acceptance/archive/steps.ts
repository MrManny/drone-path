import assert from 'node:assert/strict';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import type { ArchiveAvailability } from 'drone-path-archive/query';

import type { ArchiveWorld } from './world.js';

function parseAvailability(raw: string | undefined): ArchiveAvailability | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  if (raw === 'online' || raw === 'offline') return raw;
  throw new Error(`unexpected availability '${raw}'`);
}

Given('an archive containing these indexed recordings:', function (this: ArchiveWorld, table: DataTable) {
  const rows = table.hashes();
  this.driver.seedRecordings(
    rows.map((row) => ({
      recording: row['recording'],
      route: row['route'],
      availability: parseAvailability(row['availability']),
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
