import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import { createPierShotsWorkspace } from './fixtures.js';
import type { DesktopWorld } from './world.js';

const FIXTURE_TIMEOUT_MS = 180_000;

function formatRange(startRaw: string, endRaw: string): string {
  const parseSec = (raw: string) => {
    const match = /^(\d+)\s*s$/u.exec(raw.trim());
    if (!match) throw new Error(`unexpected time '${raw}'`);
    return Number(match[1]);
  };
  const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  return `${fmt(parseSec(startRaw))}–${fmt(parseSec(endRaw))}`;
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

When('I switch to the {string} tab in the Archive bottom tray', async function (this: DesktopWorld, tabName: string) {
  if (tabName !== 'Shots') throw new Error(`unsupported tray tab '${tabName}'`);
  await this.driver.openPointShotsTab();
});

When(
  'I filter shots to at least {int} seconds',
  async function (this: DesktopWorld, minDurationSec: number) {
    await this.driver.setPointShotsMinDuration(minDurationSec);
  },
);

When('I sort the shots by {string}', async function (this: DesktopWorld, sortLabel: string) {
  await this.driver.sortPointShotsBy(sortLabel);
});

Then(
  'the Shots tab lists only shots from {string} and never {string}:',
  async function (this: DesktopWorld, recording: string, forbidden: string, table: DataTable) {
    const expected = table.hashes().map((row) => ({
      recording,
      range: formatRange(row['start'], row['end']),
      centerPctApprox: parseApproxPct(row['mean center distance']),
    }));
    await this.driver.assertPointShots(expected, [forbidden]);
  },
);

Then(
  'the Shots tab puts the {int} to {int} second shot from {string} first',
  async function (this: DesktopWorld, startSec: number, endSec: number, recording: string) {
    await this.driver.assertPointShots([
      { recording, range: formatRange(`${startSec} s`, `${endSec} s`), centerPctApprox: 10 },
      { recording, range: formatRange('10 s', '13 s'), centerPctApprox: 40 },
    ]);
  },
);

Then(
  'the Shots tab shows only the {int} to {int} second shot from {string} marked {string}',
  async function (
    this: DesktopWorld,
    startSec: number,
    endSec: number,
    recording: string,
    status: string,
  ) {
    if (status !== 'Offline') throw new Error(`unexpected status '${status}'`);
    await this.driver.assertPointShots([
      { recording, range: formatRange(`${startSec} s`, `${endSec} s`), offline: true },
    ]);
  },
);

Then('the Shots tab shows no matching shots', async function (this: DesktopWorld) {
  await this.driver.assertNoPointShots('No shots match your filters.');
});

When(
  'I click the {int} to {int} second shot for {string} in the Archive bottom tray',
  async function (this: DesktopWorld, startSec: number, endSec: number, recording: string) {
    await this.driver.openShotFromPointTray(recording, formatRange(`${startSec} s`, `${endSec} s`));
  },
);

Then(
  'Review opens {string} paused at {int} seconds',
  async function (this: DesktopWorld, recording: string, sec: number) {
    await this.driver.assertPlayerOpen(recording);
    await this.driver.assertReviewPausedAt(sec);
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
    const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}.0`;
    await this.driver.assertReviewTimelineShowsSmoothGlideAndCenterDistance(`${fmt(startSec)}–${fmt(endSec)}`);
  },
);
