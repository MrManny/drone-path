import fs from 'node:fs';

import { Given, Then, When } from '@cucumber/cucumber';

import { DesktopFixtureWorkspace } from './fixtures.js';
import type { DesktopWorld } from './world.js';

const SCAN_TIMEOUT_MS = 120_000;

Given(
  /^"([^"]+)" is configured as a watched folder containing "([^"]+)" with the (.+) route$/,
  { timeout: SCAN_TIMEOUT_MS },
  async function (this: DesktopWorld, folder: string, recording: string, route: string) {
    const workspace = DesktopFixtureWorkspace.create();
    this.driver.attachWorkspace(workspace);
    await workspace.addRecording(folder, { recording, route });
    workspace.watch(folder);
  },
);

Given('the local archive database has an unsupported newer schema version', function (this: DesktopWorld) {
  this.driver.requireWorkspace().writeUnsupportedArchiveSchema();
});

Given(
  /^the unindexed "([^"]+)" folder contains "([^"]+)" with the (.+) route$/,
  { timeout: SCAN_TIMEOUT_MS },
  async function (this: DesktopWorld, folder: string, recording: string, route: string) {
    await this.driver.requireWorkspace().addRecording(folder, { recording, route });
  },
);

Given(
  /^"([^"]+)" with the (.+) route is copied into "([^"]+)" after the startup scan finishes$/,
  { timeout: SCAN_TIMEOUT_MS },
  async function (this: DesktopWorld, recording: string, route: string, folder: string) {
    await this.driver.requireWorkspace().addRecording(folder, { recording, route });
  },
);

When('I choose {string} and select {string}', { timeout: SCAN_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  label: string,
  folder: string,
) {
  await this.driver.addWatchedFolder(label, folder);
});

When('I choose {string} and the scan finishes', { timeout: SCAN_TIMEOUT_MS }, async function (
  this: DesktopWorld,
  label: string,
) {
  if (label !== 'Rescan') throw new Error(`"${label}" does not start a scan`);
  await this.driver.rescan();
});

When('I choose {string} for the {string} watched folder', async function (
  this: DesktopWorld,
  label: string,
  folder: string,
) {
  if (label !== 'Remove') throw new Error(`unknown watched-folder action "${label}"`);
  await this.driver.removeWatchedFolder(folder);
});

Then('{string} is configured as a watched folder', async function (this: DesktopWorld, folder: string) {
  await this.driver.assertWatchedFolders([folder], false);
});

Then('only {string} remains configured as a watched folder', async function (this: DesktopWorld, folder: string) {
  await this.driver.assertWatchedFolders([folder], true);
});

Then('the explorer updated without restarting Drone Path Desktop', async function (this: DesktopWorld) {
  await this.driver.assertNotRestarted();
});

Then('{string} still exists on disk', function (this: DesktopWorld, recording: string) {
  const clip = this.driver.requireWorkspace().findClip(recording);
  if (!fs.existsSync(clip.filePath)) throw new Error(`'${recording}' was deleted from ${clip.filePath}`);
});

Then(
  'the configured watched folders and indexed recordings are the same as before',
  async function (this: DesktopWorld) {
    await this.driver.assertLibrarySameAsBefore();
  },
);

Then(
  'an archive error notice warns that resetting will clear saved tags and offers an option to reset the index',
  async function (this: DesktopWorld) {
    await this.driver.assertArchiveErrorNoticeWithReset();
  },
);

When('I choose to reset the index and the scan finishes', { timeout: SCAN_TIMEOUT_MS }, async function (
  this: DesktopWorld,
) {
  await this.driver.resetArchiveIndex();
});

Then('the error notice clears', async function (this: DesktopWorld) {
  await this.driver.assertArchiveErrorNoticeCleared();
});
