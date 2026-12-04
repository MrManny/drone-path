import { Then, When } from '@cucumber/cucumber';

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
