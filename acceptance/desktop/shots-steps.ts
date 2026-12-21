import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import { timelineLabel } from '../shared/timeline-label.js';
import { createPierShotsWorkspace } from './fixtures.js';
import type { DesktopWorld } from './world.js';

const FIXTURE_TIMEOUT_MS = 180_000;

function parseSec(raw: string): number {
  const match = /^(\d+)\s*s$/u.exec(raw.trim());
  if (!match) throw new Error(`unexpected time '${raw}'`);
  return Number(match[1]);
}

function parseApproxPct(raw: string): number {
  const match = /^~?(\d+(?:\.\d+)?)%$/u.exec(raw.trim());
  if (!match) throw new Error(`unexpected percentage '${raw}'`);
  return Number(match[1]);
}

Given(
  'a watched folder with {string} having two smooth glides filming {string} and {string} facing away',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (
    this: DesktopWorld,
    pierRecording: string,
    locationName: string,
    flybyRecording: string,
  ) {
    if (pierRecording !== 'pier.mp4' || flybyRecording !== 'flyby.mp4') {
      throw new Error(`expected pier.mp4 and flyby.mp4, got '${pierRecording}' and '${flybyRecording}'`);
    }
    this.driver.attachWorkspace(await createPierShotsWorkspace(locationName));
  },
);

Given('the indexed drive is disconnected', { timeout: FIXTURE_TIMEOUT_MS }, async function (this: DesktopWorld) {
  this.driver.attachWorkspace(await createPierShotsWorkspace('Lakeside Pier', { disconnected: true }));
});

Given(
  'the camera samples at {int} and {int} seconds in {string} are unavailable',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (this: DesktopWorld, firstSec: number, secondSec: number, recording: string) {
    if (recording !== 'pier.mp4') throw new Error(`unexpected recording '${recording}'`);
    this.driver.attachWorkspace(
      await createPierShotsWorkspace('Lakeside Pier', { missingCameraAtSec: [firstSec, secondSec] }),
    );
  },
);

When('I sort the shots by {string}', async function (this: DesktopWorld, sortLabel: string) {
  await this.driver.sortPointShotsBy(sortLabel);
});

Then(
  'the Landmark panel lists only shots from {string} and never {string}:',
  async function (this: DesktopWorld, recording: string, forbidden: string, table: DataTable) {
    const expected = table.hashes().map((row) => ({
      recording,
      startSec: parseSec(row['start']),
      endSec: parseSec(row['end']),
      centerPctApprox: parseApproxPct(row['mean center distance']),
    }));
    await this.driver.assertPointShots(expected, [forbidden]);
  },
);

Then(
  'the Landmark panel puts the {int} to {int} second shot from {string} first',
  async function (this: DesktopWorld, startSec: number, endSec: number, recording: string) {
    await this.driver.assertPointShots([
      { recording, startSec, endSec, centerPctApprox: 10 },
      { recording, startSec: 10, endSec: 13, centerPctApprox: 40 },
    ]);
  },
);

Then(
  'the Landmark panel lists offline shots from {string}:',
  async function (this: DesktopWorld, recording: string, table: DataTable) {
    const expected = table.hashes().map((row) => ({
      recording,
      startSec: parseSec(row['start']),
      endSec: parseSec(row['end']),
      offline: true,
    }));
    await this.driver.assertPointShots(expected);
  },
);

Then(
  'the Landmark panel lists shots from {string}:',
  async function (this: DesktopWorld, recording: string, table: DataTable) {
    const expected = table.hashes().map((row) => ({
      recording,
      startSec: parseSec(row['start']),
      endSec: parseSec(row['end']),
    }));
    await this.driver.assertPointShots(expected);
  },
);

When(
  'I click the {int} to {int} second shot for {string} in the Landmark panel',
  async function (this: DesktopWorld, startSec: number, endSec: number, recording: string) {
    await this.driver.openShotFromPointTray(recording, startSec, endSec);
  },
);

Then(
  'Review opens {string} paused between {int} and {int} seconds',
  async function (this: DesktopWorld, recording: string, startSec: number, endSec: number) {
    await this.driver.assertPlayerOpen(recording);
    await this.driver.assertReviewPausedBetween(startSec, endSec);
  },
);

Then(
  'the Review timeline highlights {int} to {int} seconds',
  async function (this: DesktopWorld, startSec: number, endSec: number) {
    await this.driver.assertReviewTimelineHighlightRange(startSec, endSec);
  },
);

Then(
  'the Review timeline shows a smooth glide and the estimated distance from frame center for {int} to {int} seconds',
  async function (this: DesktopWorld, startSec: number, endSec: number) {
    await this.driver.assertReviewTimelineShowsSmoothGlideAndCenterDistance(
      `${timelineLabel(startSec, true)}–${timelineLabel(endSec, true)}`,
    );
  },
);
