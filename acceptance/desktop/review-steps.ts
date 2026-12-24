import { Given, Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

When('I resize the window to {int} by {int} pixels', async function (this: DesktopWorld, width: number, height: number) {
  await this.driver.resizeWindow(width, height);
});

When('I press {string}', async function (this: DesktopWorld, key: string) {
  await this.driver.pressKey(key);
});

Then('Review shows the map beside the recording', async function (this: DesktopWorld) {
  await this.driver.assertReviewLayout('split');
});

Then('Review shows the map over the recording', async function (this: DesktopWorld) {
  await this.driver.assertReviewLayout('overlay');
});

When('I choose {string} from View → Map layout', async function (this: DesktopWorld, mode: string) {
  await this.driver.chooseMapLayout(mode);
});

Then('View → Map layout has {string} selected', async function (this: DesktopWorld, mode: string) {
  await this.driver.assertReviewMapMode(mode);
});

Then('Review hides the map', async function (this: DesktopWorld) {
  await this.driver.assertReviewMapHidden();
});

Given('the playhead is at {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.setReviewPlayhead(sec);
});

When('the playhead moves to {float} second(s)', async function (this: DesktopWorld, sec: number) {
  await this.driver.setReviewPlayhead(sec);
});

When('I toggle {string} on the Review map', async function (this: DesktopWorld, name: string) {
  await this.driver.toggleReviewCameraView(name);
});

Then('the Review map shows the estimated camera view footprint', async function (this: DesktopWorld) {
  await this.driver.assertReviewCameraFootprintVisible();
});

Then('the Review map updates the estimated camera view footprint', async function (this: DesktopWorld) {
  await this.driver.assertReviewCameraFootprintUpdated();
});

Then('the Review map clears the camera view footprint', async function (this: DesktopWorld) {
  await this.driver.assertReviewCameraFootprintCleared();
});

Then('the Review map reports {string}', async function (this: DesktopWorld, text: string) {
  await this.driver.assertReviewCameraStatus(text);
});

Then('the Review map shows a reference pin for the searched point', async function (this: DesktopWorld) {
  await this.driver.assertReviewReferencePinVisible();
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

Given('the Review layout is {string}', async function (this: DesktopWorld, layout: string) {
  if (layout === 'split view') {
    await this.driver.assertReviewLayout('split');
    return;
  }
  if (layout === 'Picture in picture') {
    await this.driver.chooseMapLayout('Picture-in-picture');
    await this.driver.assertReviewLayout('overlay');
    return;
  }
  throw new Error(`unknown Review layout: ${layout}`);
});

Then('the Review map contains no attribution links or credit text', async function (this: DesktopWorld) {
  await this.driver.assertReviewMapHasNoCredits();
});

Then(
  'the playback bar shows the {string} button beside the {string} credit',
  async function (this: DesktopWorld, buttonName: string, creditName: string) {
    await this.driver.assertPlaybackBarMapCredits(buttonName, creditName);
  },
);

Then(
  'the {string} popover lists the {string} credit linking to {string}',
  async function (this: DesktopWorld, title: string, layer: string, href: string) {
    await this.driver.assertMapCreditsPopover(title, layer, href);
  },
);

Then('the {string} popover is closed', async function (this: DesktopWorld, title: string) {
  await this.driver.assertPopoverClosed(title);
});

Then('focus returns to the {string} button', async function (this: DesktopWorld, name: string) {
  await this.driver.assertButtonFocused(name);
});

When('I drag the PiP move handle by {int} and {int} pixels', async function (this: DesktopWorld, dx: number, dy: number) {
  await this.driver.dragPipMoveHandle(dx, dy);
});

When(
  'I drag the {string} handle by {int} and {int} pixels',
  async function (this: DesktopWorld, handleName: string, dx: number, dy: number) {
    await this.driver.dragPipResizeHandle(handleName, dx, dy);
  },
);

Then(
  'the PiP map moved by about {int} and {int} pixels without changing size',
  async function (this: DesktopWorld, dx: number, dy: number) {
    await this.driver.assertPipMovedBy(dx, dy);
  },
);

Then('the PiP map stays inside the video pane', async function (this: DesktopWorld) {
  await this.driver.assertPipInsideVideoPane();
});

Then('the PiP map remains in its moved position', async function (this: DesktopWorld) {
  await this.driver.assertPipRemainsInMovedPosition();
});

Then(
  'the PiP map is wider by {int} pixels with its height unchanged',
  async function (this: DesktopWorld, deltaWidth: number) {
    await this.driver.assertPipWidthChangedWithHeightUnchanged(deltaWidth);
  },
);

Then('the PiP map grew in both width and height', async function (this: DesktopWorld) {
  await this.driver.assertPipGrewInBothDirections();
});

Then('the PiP map stops at the minimum usable size inside the video pane', async function (this: DesktopWorld) {
  await this.driver.assertPipAtMinimumSizeInsideVideoPane();
});

Given('I choose {string} from View → Live telemetry', async function (this: DesktopWorld, placement: string) {
  await this.driver.chooseLiveTelemetryPlacement(placement);
});

When('I click the {string} button in the transport bar', async function (this: DesktopWorld, label: string) {
  await this.driver.clickTransportButton(label);
});

When('I click the {string} button in the fullscreen controls', async function (this: DesktopWorld, label: string) {
  await this.driver.clickFullscreenControlsButton(label);
});

Then('the Review video frame is in fullscreen', async function (this: DesktopWorld) {
  await this.driver.assertReviewFullscreen(true);
});

Then('the Review video frame is not in fullscreen', async function (this: DesktopWorld) {
  await this.driver.assertReviewFullscreen(false);
});

Then('the Review footage telemetry HUD is visible', async function (this: DesktopWorld) {
  await this.driver.assertReviewFootageTelemetryVisible();
});

Then('the fullscreen playback controls are visible without an Esc exit chip', async function (this: DesktopWorld) {
  await this.driver.assertFullscreenControlsVisible(true);
});

Then('the fullscreen playback controls are hidden', async function (this: DesktopWorld) {
  await this.driver.assertFullscreenControlsVisible(false);
});

Then('the transport bar shows the {string} button', async function (this: DesktopWorld, label: string) {
  await this.driver.assertTransportButtonVisible(label);
});

When('I wait for fullscreen inactivity', async function (this: DesktopWorld) {
  await this.driver.waitForFullscreenInactivity();
});

When('I move the pointer over the fullscreen video frame', async function (this: DesktopWorld) {
  await this.driver.movePointerOverFullscreenFrame();
});
