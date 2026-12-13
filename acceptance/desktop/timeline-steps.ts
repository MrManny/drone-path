import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import { addReviewTimelineRecording, DesktopFixtureWorkspace } from './fixtures.js';
import type { DesktopWorld } from './world.js';

const FIXTURE_TIMEOUT_MS = 180_000;

Given(
  'a watched folder with an indexed recording {string} and a saved sharpness run',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (this: DesktopWorld, name: string) {
    const workspace = DesktopFixtureWorkspace.create();
    this.driver.attachWorkspace(workspace);
    await addReviewTimelineRecording(workspace, name, true);
  },
);

Given(
  'a watched folder with an indexed recording {string} with GPS but no altitude telemetry or saved sharpness run',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (this: DesktopWorld, name: string) {
    const workspace = DesktopFixtureWorkspace.create();
    this.driver.attachWorkspace(workspace);
    await addReviewTimelineRecording(workspace, name, false);
  },
);

Then(
  'the Review timeline shows lanes labeled {string}, {string}, {string}, and {string}',
  async function (this: DesktopWorld, first: string, second: string, third: string, fourth: string) {
    await Promise.all([first, second, third, fourth].map((label) => this.driver.assertReviewLane(label, true)));
  },
);

Then('the Review timeline shows a lane labeled {string}', async function (this: DesktopWorld, label: string) {
  await this.driver.assertReviewLane(label, true);
});

Then('the Review timeline does not show a lane labeled {string}', async function (this: DesktopWorld, label: string) {
  await this.driver.assertReviewLane(label, false);
});

When('I hover over the Review timeline at {float} seconds', async function (this: DesktopWorld, timeSec: number) {
  await this.driver.hoverReviewTimeline(timeSec);
});

Then('the Review timeline tooltip shows:', async function (this: DesktopWorld, table: DataTable) {
  await this.driver.assertReviewTooltip(table.hashes().map(({ item, value }) => ({ item, value })));
});

When('I click the {string} band on the Review timeline', async function (this: DesktopWorld, label: string) {
  await this.driver.clickReviewShot(label);
});

When('I zoom in on the Review timeline twice', async function (this: DesktopWorld) {
  await this.driver.zoomInReviewTimeline(2);
});

Then(
  'the Review timeline keeps every lane and the filmstrip at its original height and position',
  async function (this: DesktopWorld) {
    await this.driver.assertReviewTimelineGeometryUnchanged();
  },
);
