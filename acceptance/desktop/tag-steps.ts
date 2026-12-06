import { Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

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

When('I filter by the {string} tag chip', async function (this: DesktopWorld, tag: string) {
  await this.driver.filterByTagChip(tag);
});

Then('the flight sidepane shows the {string} tag chip', async function (this: DesktopWorld, tag: string) {
  await this.driver.expectTagChip(tag, true);
});

Then('the flight sidepane no longer shows the {string} tag chip', async function (this: DesktopWorld, tag: string) {
  await this.driver.expectTagChip(tag, false);
});
