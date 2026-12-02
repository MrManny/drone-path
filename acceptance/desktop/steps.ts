import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import { createDesktopFixtureWorkspace } from './fixtures.js';
import type { DesktopWorld } from './world.js';

Given('a watched folder with these indexed recordings:', async function (this: DesktopWorld, table: DataTable) {
  const entries = table.hashes().map((row) => ({
    recording: row['recording'],
    route: row['route'],
  }));
  const workspace = await createDesktopFixtureWorkspace(entries);
  this.driver.attachWorkspace(workspace);
});

When('I launch Drone Path Desktop', async function (this: DesktopWorld) {
  await this.driver.launch();
});

When('I select the flight path for {string} on the Archive map', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.selectFlightPathOnMap(recordingName);
});

Then('{string} is selected in the Archive workspace', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.assertRecordingSelected(recordingName);
});

When('I open the selected recording from the Archive map', async function (this: DesktopWorld) {
  await this.driver.openSelectedRecordingFromMap();
});

Then(
  'Drone Path switches to the Review workspace for {string}',
  async function (this: DesktopWorld, recordingName: string) {
    await this.driver.assertReviewWorkspaceOpen(recordingName);
  },
);

When('I start a point-in-view search on the Archive map', async function (this: DesktopWorld) {
  await this.driver.startPointSearch();
});

When('I click {string} on the Archive map', async function (this: DesktopWorld, locationName: string) {
  await this.driver.clickLocationOnMap(locationName);
});

Then('the point search results list {string}', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.assertPointPopoverContains(recordingName);
});

When('I open {string} from the point search results', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.openRecordingFromPointPopover(recordingName);
});

Then(
  'the Review playhead is positioned near {int} second',
  async function (this: DesktopWorld, expectedSec: number) {
    await this.driver.assertReviewTimestampNear(expectedSec);
  },
);
