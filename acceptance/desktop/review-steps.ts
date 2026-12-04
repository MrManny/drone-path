import { Given, Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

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
