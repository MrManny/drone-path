import { Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

When('I collapse the flight sidepane', async function (this: DesktopWorld) {
  await this.driver.collapseSidepane();
});

When('I expand the flight sidepane', async function (this: DesktopWorld) {
  await this.driver.expandSidepane();
});

When('I return to Atlas', async function (this: DesktopWorld) {
  await this.driver.returnToAtlas();
});

When('I switch to {string} mode', async function (this: DesktopWorld, mode: string) {
  if (mode !== 'Atlas' && mode !== 'Player' && mode !== 'Share & Connect') {
    throw new Error(`unknown workspace mode '${mode}'`);
  }
  await this.driver.switchMode(mode);
});

Then('the library summary shows {string}', async function (this: DesktopWorld, text: string) {
  await this.driver.assertLibrarySummary(text);
});

Then('the Archive map is visible beside the flight sidepane', async function (this: DesktopWorld) {
  await this.driver.assertMainPaneBesideSidepane('map');
});

Then('the player is visible beside the flight sidepane', async function (this: DesktopWorld) {
  await this.driver.assertMainPaneBesideSidepane('player');
});

Then('the Archive map fills the workspace width', async function (this: DesktopWorld) {
  await this.driver.assertMainPaneFillsWidth('map');
});

Then('the player fills the workspace width', async function (this: DesktopWorld) {
  await this.driver.assertMainPaneFillsWidth('player');
});

Then('the sidepane shows {string}', async function (this: DesktopWorld, text: string) {
  await this.driver.assertSidepaneShows(text);
});

Then('the sidepane offers {string} and {string}', async function (this: DesktopWorld, first: string, second: string) {
  await this.driver.assertSidepaneOffers([first, second]);
});

Then('the flight sidepane lists both recordings', async function (this: DesktopWorld) {
  const names = this.driver.requireWorkspace().indexedClips.map((clip) => clip.recording);
  if (names.length !== 2) throw new Error(`expected two indexed recordings, the fixture has ${names.length}`);
  await this.driver.assertListed(names, true);
});

When('I switch Archive grouping to {string}', async function (this: DesktopWorld, grouping: string) {
  await this.driver.setArchiveGrouping(grouping);
});

Then('the flight sidepane shows no date group headings', async function (this: DesktopWorld) {
  await this.driver.assertNoDateGroupHeadings();
});

When('I open {string} from the flight sidepane', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.openRecordingFromSidepane(recordingName);
});

Then('the Review header shows {string} recorded on {string}', async function (
  this: DesktopWorld,
  title: string,
  date: string,
) {
  await this.driver.assertReviewHeader(title, date);
});

Then('the Review header shows {string}', async function (this: DesktopWorld, title: string) {
  await this.driver.assertReviewHeader(title);
});

Then('the main pane shows the player for {string}', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.assertPlayerOpen(recordingName);
});

Then('the player shows its per-clip mini-map and playback controls', async function (this: DesktopWorld) {
  await this.driver.assertPlayerChrome();
});

When('I choose {string}', async function (this: DesktopWorld, label: string) {
  await this.driver.choose(label);
});

When('I choose {string} from the {word} menu', async function (this: DesktopWorld, item: string, menu: string) {
  await this.driver.chooseFromMenu(menu, item);
});

When('I open {string} using {string}', async function (this: DesktopWorld, recordingName: string, menuPath: string) {
  await this.driver.openFileUsingMenu(recordingName, menuPath);
});

When('I open {string} using Ctrl+O', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.openFileUsingShortcut(recordingName);
});

When('I resize the window to its minimum size', async function (this: DesktopWorld) {
  await this.driver.resizeToMinimum();
});

When('I try to open the unreadable recording {string}', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.tryOpeningUnreadableFile(recordingName);
});

Then('I can see and dismiss the Review notice containing {string}', async function (this: DesktopWorld, text: string) {
  await this.driver.dismissReviewNotice(text);
});

When(
  'I scroll the flight sidepane until {string} and {string} are visible',
  async function (this: DesktopWorld, first: string, second: string) {
    await this.driver.scrollSidepaneUntilVisible([first, second]);
  },
);

Then('the flight sidepane keeps its scroll position', async function (this: DesktopWorld) {
  await this.driver.assertSidepaneScrollKept();
});

Then(
  'the Review playhead is positioned near {int} second',
  async function (this: DesktopWorld, expectedSec: number) {
    await this.driver.assertReviewTimestampNear(expectedSec);
  },
);

When('I rename the flight {string} to {string}', async function (this: DesktopWorld, recording: string, name: string) {
  await this.driver.renameFlight(recording, name);
});

Then('the flight sidepane lists the flight {string}', async function (this: DesktopWorld, name: string) {
  await this.driver.assertFlightListed(name);
});
