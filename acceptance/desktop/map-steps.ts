import { Then, When } from '@cucumber/cucumber';

import { resolveRoute } from '../shared/locations.js';
import { computeBbox, mergeBboxes } from './fixtures.js';
import type { DesktopWorld } from './world.js';

function routesBounds(description: string) {
  const names = description.split(/\s+and\s+/);
  return mergeBboxes(names.map((name) => computeBbox(resolveRoute(name.trim()))));
}

When('I select the flight path for {string} on the Archive map', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.selectFlightPathOnMap(recordingName);
});

Then('{string} is selected in the Archive workspace', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.assertRecordingSelected(recordingName);
});

Then('the Archive map shows a start bubble at the first GPS position of each recording', async function (this: DesktopWorld) {
  for (const clip of this.driver.requireWorkspace().indexedClips) {
    await this.driver.assertRecordingStart(clip.recording);
  }
});

Then('the Archive map shows a start bubble at the first GPS position of {string}', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.assertRecordingStart(recordingName);
});

When('I select the start bubble for {string} on the Archive map using the keyboard', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.selectRecordingStart(recordingName);
});

When('I set the Archive map to zoom {int}', async function (this: DesktopWorld, zoom: number) {
  await this.driver.zoomArchiveMapTo(zoom);
});

When('I expand the start bubble for {int} recordings using the keyboard', async function (this: DesktopWorld, recordingCount: number) {
  await this.driver.expandStartBubble(recordingCount);
});

Then('the visible start bubble for {string} has keyboard focus', async function (this: DesktopWorld, recordingName: string) {
  await this.driver.assertRecordingStartFocused(recordingName);
});

When('I press Enter without changing focus', async function (this: DesktopWorld) {
  await this.driver.activateFocusedControl();
});

When('I open the selected recording from the Archive map', async function (this: DesktopWorld) {
  await this.driver.openSelectedRecordingFromMap();
});

Then('the Archive map initially frames both flight paths', async function (this: DesktopWorld) {
  const clips = this.driver.requireWorkspace().indexedClips;
  if (clips.length !== 2) throw new Error(`expected two indexed recordings, the fixture has ${clips.length}`);
  await this.driver.assertMapFrames(clips);
});

When(/^I pan and zoom the Archive map to a view of (.+)$/, async function (this: DesktopWorld, routes: string) {
  await this.driver.panAndZoomToBounds(routesBounds(routes));
});

Then(/^(.+) is outside the Archive map view$/, async function (this: DesktopWorld, routes: string) {
  await this.driver.assertBoundsOutsideView(routesBounds(routes));
});

Then('the Archive map has the same center and zoom as before', async function (this: DesktopWorld) {
  await this.driver.assertSameMapViewAsBefore();
});

Then('the Archive map has no flight paths', async function (this: DesktopWorld) {
  await this.driver.assertNoFlightPaths();
});

When('I start a point-in-view search on the Archive map', async function (this: DesktopWorld) {
  await this.driver.startPointSearch();
});

When('I start a point-in-view search on the Archive map using the keyboard', async function (this: DesktopWorld) {
  await this.driver.startPointSearchWithKeyboard();
});

When('I center the Archive map on {string} using the keyboard', async function (this: DesktopWorld, locationName: string) {
  await this.driver.centerMapWithKeyboard(locationName);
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

Then('{string} is still active', async function (this: DesktopWorld, name: string) {
  await this.driver.assertToggleButtonActive(name);
});

Then('{string} is not active', async function (this: DesktopWorld, name: string) {
  await this.driver.assertToggleButtonInactive(name);
});

Then('{string} has keyboard focus', async function (this: DesktopWorld, name: string) {
  await this.driver.assertButtonFocused(name);
});

Then('the point marker is still at {string}', async function (this: DesktopWorld, locationName: string) {
  await this.driver.assertPointMarkerAt(locationName);
});
