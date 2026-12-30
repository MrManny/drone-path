import { Given, Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

const EXPORT_TIMEOUT_MS = 240_000;

When('I choose {string} from the Export menu on the Archive map', async function (this: DesktopWorld, action: string) {
  await this.driver.chooseExportMenuItem(action);
});

When('I open {string} from {string}', async function (this: DesktopWorld, action: string, source: string) {
  if (source === 'the Export menu on the Archive map') await this.driver.chooseExportMenuItem(action);
  else if (source === 'the flight sidepane') await this.driver.chooseSidepaneAction(action);
  else throw new Error(`unknown export source '${source}'`);
});

Then(
  '{string} in the flight sidepane is unavailable because {string}',
  async function (this: DesktopWorld, action: string, reason: string) {
    await this.driver.assertSidepaneActionUnavailable(action, reason);
  },
);

Then(
  'the {string} dialog shows the map preview for {string}',
  async function (this: DesktopWorld, title: string, recordingName: string) {
    if (title !== 'Export map video') throw new Error(`map previews live in "Export map video", not "${title}"`);
    await this.driver.assertMapVideoPreview(recordingName);
  },
);

Then('the {string} dialog shows {string}', async function (this: DesktopWorld, title: string, text: string) {
  await this.driver.assertDialogShows(title, text);
});

Then('the Archive map remains in the main pane', async function (this: DesktopWorld) {
  await this.driver.assertMapInMainPane();
});

When('I start the export and save it as {string}', { timeout: EXPORT_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  fileName: string,
) {
  await this.driver.startExportAndSaveAs(fileName);
});

Given('the export folder contains a file named {string}', function (this: DesktopWorld, name: string) {
  this.driver.blockExportFolder(name);
});

When('I choose {string} and save it as {string}', async function (this: DesktopWorld, label: string, fileName: string) {
  await this.driver.chooseAndSaveAs(label, fileName);
});

Then('the {string} dialog offers {string}', async function (this: DesktopWorld, title: string, label: string) {
  await this.driver.assertDialogOffers(title, label);
});

When('I export a GPX track to {string}', async function (this: DesktopWorld, fileName: string) {
  await this.driver.exportArchiveTrack('GPX track (.gpx)', fileName);
});

Then('Drone Path reports {string}', { timeout: EXPORT_TIMEOUT_MS }, async function (this: DesktopWorld, message: string) {
  await this.driver.assertReported(message);
});

Then(
  /^"([^"]+)" contains the (playable map video|GPX track) for "([^"]+)"$/,
  { timeout: EXPORT_TIMEOUT_MS },
  async function (this: DesktopWorld, fileName: string, content: string, recordingName: string) {
    if (content === 'GPX track') await this.driver.assertGpxTracks(fileName, [recordingName]);
    else await this.driver.assertMapVideo(fileName, recordingName);
  },
);

Then('Map Studio is open in the Player', async function (this: DesktopWorld) {
  await this.driver.assertMapStudioOpen();
});

When('I render the map video from Map Studio', { timeout: EXPORT_TIMEOUT_MS }, async function (this: DesktopWorld) {
  await this.driver.renderMapVideoInMapStudio();
});

Then('Share & Connect is open with the {string} scope', async function (this: DesktopWorld, scopeLabel: string) {
  await this.driver.assertShareConnectOpen(scopeLabel);
});

When('I select the {string} scope in Share & Connect', async function (this: DesktopWorld, scopeLabel: string) {
  await this.driver.selectShareScope(scopeLabel);
});

When('I export a combined {word} track to {string} from Share & Connect', { timeout: EXPORT_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  format: string,
  fileName: string,
) {
  if (format !== 'GPX' && format !== 'KML' && format !== 'KMZ' && format !== 'GeoJSON') {
    throw new Error(`unsupported Share & Connect format '${format}'`);
  }
  await this.driver.exportCombinedTrackInShare(format, fileName);
});

Then('Share & Connect disables track export because {string}', async function (this: DesktopWorld, reason: string) {
  await this.driver.assertShareExportUnavailable(reason);
});

When('I open the {string} tab in Share & Connect', async function (this: DesktopWorld, label: string) {
  await this.driver.openShareSubtab(label);
});

Then('Share & Connect shows {string}', async function (this: DesktopWorld, text: string) {
  await this.driver.assertShareShows(text);
});

Then('{string} contains only the tracks for {string}', { timeout: EXPORT_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  fileName: string,
  recordings: string,
) {
  await this.driver.assertGpxTracks(fileName, recordings.split(',').map((name) => name.trim()));
});

Given(
  'a GPS photo {string} at {string} with altitude {float} m and heading {float} degrees',
  function (this: DesktopWorld, recording: string, route: string, altitudeM: number, headingDeg: number) {
    this.driver.requireWorkspace().addPhoto(null, { recording, route, altitudeM, headingDeg });
  },
);

When(
  'I export the photo track from the Telemetry tab and save it as {string}',
  { timeout: EXPORT_TIMEOUT_MS },
  async function (this: DesktopWorld, fileName: string) {
    await this.driver.exportPhotoTrackFromTelemetryTab(fileName);
  },
);

Then(
  '{string} contains the GPX waypoint for {string} with altitude {float} m and heading {float} degrees',
  { timeout: EXPORT_TIMEOUT_MS },
  async function (
    this: DesktopWorld,
    fileName: string,
    photoName: string,
    altitudeM: number,
    headingDeg: number,
  ) {
    await this.driver.assertGpxPhotoWaypoint(fileName, photoName, altitudeM, headingDeg);
  },
);
