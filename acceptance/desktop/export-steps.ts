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

Then('{string} contains only the tracks for {string}', { timeout: EXPORT_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  fileName: string,
  recordings: string,
) {
  await this.driver.assertGpxTracks(fileName, recordings.split(',').map((name) => name.trim()));
});
