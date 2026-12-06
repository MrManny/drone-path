import assert from 'node:assert/strict';

import { Given, Then, When } from '@cucumber/cucumber';

import { archiveClipKey, withArchiveStore } from 'drone-path-archive/store';

import type { DesktopFixtureWorkspace } from './fixtures.js';
import type { DesktopWorld } from './world.js';

Given('{string} is tagged {string}', function (this: DesktopWorld, recording: string, tag: string) {
  const workspace = this.driver.requireWorkspace();
  const { filePath } = workspace.findClip(recording);
  withArchiveStore(workspace.archiveDbPath, (store) => store.updateClipTags(archiveClipKey(filePath), 'add', [tag]));
});

function assertStoredTag(workspace: DesktopFixtureWorkspace, recording: string, tag: string, present: boolean): void {
  const { filePath } = workspace.findClip(recording);
  withArchiveStore(workspace.archiveDbPath, (store) => {
    const clip = store.getClipByKey(archiveClipKey(filePath));
    assert.ok(clip, `expected ${recording} to remain indexed`);
    assert.equal(clip.tags.includes(tag), present, `stored tags for ${recording}: ${JSON.stringify(clip.tags)}`);
  });
}

Then('the archive stores the tag {string} for {string}', function (this: DesktopWorld, tag: string, recording: string) {
  assertStoredTag(this.driver.requireWorkspace(), recording, tag, true);
});

Then('the archive no longer stores the tag {string} for {string}', function (this: DesktopWorld, tag: string, recording: string) {
  assertStoredTag(this.driver.requireWorkspace(), recording, tag, false);
});

When('I edit the tags for {string}', async function (this: DesktopWorld, recording: string) {
  await this.driver.openTagEditor(recording);
});

When('I add the recording tag {string}', async function (this: DesktopWorld, tag: string) {
  await this.driver.addRecordingTag(tag);
});

When('I remove the recording tag {string}', async function (this: DesktopWorld, tag: string) {
  await this.driver.removeRecordingTag(tag);
});

When('I search filenames or tags for {string}', async function (this: DesktopWorld, search: string) {
  await this.driver.searchFilenames(search);
});

When('I pick the {string} tag from the search suggestions', async function (this: DesktopWorld, tag: string) {
  await this.driver.pickSearchTag(tag);
});

When('I filter by the {string} tag chip', async function (this: DesktopWorld, tag: string) {
  await this.driver.filterByTagChip(tag);
});

Then('the flight sidepane shows the {string} tag chip', async function (this: DesktopWorld, tag: string) {
  await this.driver.expectTagChip(tag, true);
});

Then('the flight sidepane no longer shows the {string} tag chip', async function (this: DesktopWorld, tag: string) {
  await this.driver.expectTagChip(tag, false);
});
