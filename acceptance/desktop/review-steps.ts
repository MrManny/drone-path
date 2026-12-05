import { Given, Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

When('I resize the window to {int} by {int} pixels', async function (this: DesktopWorld, width: number, height: number) {
  await this.driver.resizeWindow(width, height);
});

When('I press {string}', async function (this: DesktopWorld, key: string) {
  await this.driver.pressKey(key);
});

When('I toggle Picture in picture via {string}', async function (this: DesktopWorld, trigger: string) {
  if (trigger === 'shortcut') {
    await this.driver.pressKey('P');
    return;
  }
  if (trigger === 'View menu') {
    await this.driver.chooseFromMenu('View', 'Picture in picture');
    return;
  }
  await this.driver.choose(trigger);
});

Then('Review shows the map beside the recording', async function (this: DesktopWorld) {
  await this.driver.assertReviewLayout('split');
});

Then('Review shows the map over the recording', async function (this: DesktopWorld) {
  await this.driver.assertReviewLayout('overlay');
});

Then(
  /^the "([^"]+)" layout button is visible and (pressed|not pressed)$/,
  async function (this: DesktopWorld, name: string, state: string) {
    await this.driver.assertReviewLayoutButtonPressed(name, state === 'pressed');
  },
);

Then(
  'the {string} layout button has the tooltip {string}',
  async function (this: DesktopWorld, name: string, tooltip: string) {
    await this.driver.assertReviewLayoutButtonTooltip(name, tooltip);
  },
);

Given('the playhead is at {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.setReviewPlayhead(sec);
});

When('I start playback', async function (this: DesktopWorld) {
  await this.driver.startPlayback();
});

When('I hover the flight path on the Review map at {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.hoverReviewRoute(sec);
});

When('I click the flight path on the Review map at {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.clickReviewRoute(sec);
});

When(
  'I click the flight path on the Review map where it passes at {float} and {float} seconds',
  async function (this: DesktopWorld, firstSec: number, secondSec: number) {
    await this.driver.clickReviewRoute(firstSec, secondSec);
  },
);

When('I drag across the flight path on the Review map at {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.dragAcrossReviewRoute(sec);
});

Then('the Review map labels the hovered point {string}', async function (this: DesktopWorld, label: string) {
  await this.driver.assertReviewMapLabel(label);
});

Then('the video is at {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.assertReviewTimestampNear(sec, 0.1);
});

Then('the video keeps playing from {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.assertPlayingFrom(sec);
});
