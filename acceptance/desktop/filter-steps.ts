import { Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

const COUNT_WORDS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5 };

When('I search filenames for {string}', async function (this: DesktopWorld, query: string) {
  await this.driver.searchFilenames(query);
});

When('I set the GPS filter to {string}', async function (this: DesktopWorld, option: string) {
  await this.driver.setGpsFilter(option);
});

When('I set the date range from {string} to {string}', async function (this: DesktopWorld, from: string, to: string) {
  await this.driver.setDateRange(from, to);
});

When('I enter {string} in {string}', async function (this: DesktopWorld, value: string, label: string) {
  await this.driver.enterFilterText(label, value);
});

When('I enable {string}', async function (this: DesktopWorld, label: string) {
  await this.driver.setFilterToggle(label, true);
});

Then('{string} is off', async function (this: DesktopWorld, label: string) {
  await this.driver.assertFilterToggle(label, false);
});

Then('the filename search is still {string}', async function (this: DesktopWorld, query: string) {
  await this.driver.assertFilenameSearch(query);
});

Then('the GPS filter is still {string}', async function (this: DesktopWorld, option: string) {
  await this.driver.assertGpsFilter(option);
});

Then('the filename search and both date fields are empty', async function (this: DesktopWorld) {
  await this.driver.assertSearchAndDatesEmpty();
});

Then('the flight for {string} is listed and mapped', async function (this: DesktopWorld, recording: string) {
  await this.driver.assertListed([recording], false);
  await this.driver.assertMapped([recording], false);
});

Then('only the flight for {string} is listed and mapped', async function (this: DesktopWorld, recording: string) {
  await this.driver.assertListed([recording], true);
  await this.driver.assertMapped([recording], true);
});

Then(
  'only the flights for {string} and {string} are listed and mapped',
  async function (this: DesktopWorld, first: string, second: string) {
    await this.driver.assertListed([first, second], true);
    await this.driver.assertMapped([first, second], true);
  },
);

Then(/^all (\w+) flights are listed and mapped$/, async function (this: DesktopWorld, countWord: string) {
  const recordings = this.driver.requireWorkspace().indexedClips.map((clip) => clip.recording);
  const expected = COUNT_WORDS[countWord] ?? Number(countWord);
  if (recordings.length !== expected) {
    throw new Error(`expected ${countWord} indexed flights, the fixture has ${recordings.length}`);
  }
  await this.driver.assertListed(recordings, true);
  await this.driver.assertMapped(recordings, true);
});
