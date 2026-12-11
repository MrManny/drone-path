import { Given, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';

import {
  createCameraPointSearchWorkspace,
  createCameraReviewWorkspace,
  createDatedFlightsWorkspace,
  createDesktopFixtureWorkspace,
  createSurveyFlightsWorkspace,
  DesktopFixtureWorkspace,
} from './fixtures.js';
import type { DesktopWorld } from './world.js';

const FIXTURE_TIMEOUT_MS = 180_000;

Given('Drone Path Desktop has no watched folders configured', function (this: DesktopWorld) {
  this.driver.attachWorkspace(DesktopFixtureWorkspace.create());
});

Given('a watched folder with these indexed recordings:', { timeout: FIXTURE_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  table: DataTable,
) {
  const entries = table.hashes().map((row) => ({
    recording: row['recording'],
    route: row['route'],
  }));
  this.driver.attachWorkspace(await createDesktopFixtureWorkspace(entries));
});

Given('these indexed recordings belong to separate flights:', { timeout: FIXTURE_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  table: DataTable,
) {
  const rows = table.hashes().map((row) => ({
    recording: row['recording'],
    route: row['route'],
    recordedOn: row['recorded on'],
    folder: row['watched folder'],
  }));
  this.driver.attachWorkspace(await createDatedFlightsWorkspace(rows));
});

Given(
  /^(\d+) indexed GPS flights named "([^"]+)" through "([^"]+)", recorded one day apart in that order$/,
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (this: DesktopWorld, count: string, first: string, last: string) {
    const workspace = await createSurveyFlightsWorkspace(first, last);
    const flights = workspace.indexedClips.length;
    if (flights !== Number(count)) {
      throw new Error(`"${first}" through "${last}" names ${flights} flights, not ${count}`);
    }
    this.driver.attachWorkspace(workspace);
  },
);

Given('{string} is outside the watched folder', { timeout: FIXTURE_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  recording: string,
) {
  await this.driver.requireWorkspace().addRecording(null, { recording, route: 'Harbor Promenade' });
});

Given(
  'a watched folder with a camera-telemetry recording {string} whose camera points north at 2 seconds and south at 5 seconds',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (this: DesktopWorld, recording: string) {
    this.driver.attachWorkspace(await createCameraReviewWorkspace(recording, 'north-south'));
  },
);

Given(
  'a watched folder with a camera-telemetry recording {string} whose camera points north at 2 seconds and has no camera orientation at 5 seconds',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (this: DesktopWorld, recording: string) {
    this.driver.attachWorkspace(await createCameraReviewWorkspace(recording, 'missing-late'));
  },
);

Given(
  'a watched folder with a camera-view recording {string} filming {string} and a track-only recording {string} along {string}',
  { timeout: FIXTURE_TIMEOUT_MS },
  async function (
    this: DesktopWorld,
    gazeRecording: string,
    locationName: string,
    trackRecording: string,
    trackRoute: string,
  ) {
    this.driver.attachWorkspace(
      await createCameraPointSearchWorkspace(gazeRecording, locationName, trackRecording, trackRoute),
    );
  },
);

When('I launch Drone Path Desktop', async function (this: DesktopWorld) {
  await this.driver.launch();
});
