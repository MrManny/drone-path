import { Then, When } from '@cucumber/cucumber';

import type { DesktopWorld } from './world.js';

Then('the Review map strip shows live speed and altitude readouts', async function (this: DesktopWorld) {
  await this.driver.assertReviewTelemetryVisible();
});

Then('the Review map strip hides live telemetry readouts', async function (this: DesktopWorld) {
  await this.driver.assertReviewTelemetryHidden();
});

Then('2D zoom controls remain visible in the Review map strip', async function (this: DesktopWorld) {
  await this.driver.assertReviewZoomControlsVisible();
});

When('I toggle {string} in the {word} menu', async function (this: DesktopWorld, item: string, menu: string) {
  await this.driver.toggleMenuCheckbox(menu, item);
});

Then('{string} in the {word} menu is checked', async function (this: DesktopWorld, item: string, menu: string) {
  await this.driver.assertMenuCheckboxState(menu, item, true);
});

Then('{string} in the {word} menu is unchecked', async function (this: DesktopWorld, item: string, menu: string) {
  await this.driver.assertMenuCheckboxState(menu, item, false);
});

When('I open Map appearance from the View menu', async function (this: DesktopWorld) {
  await this.driver.openMapAppearance();
});

When('I close Map appearance', async function (this: DesktopWorld) {
  await this.driver.closeMapAppearance();
});

Then('the Speed and Altitude export HUD chips are off', async function (this: DesktopWorld) {
  await this.driver.assertExportHudChipsOff(['Speed', 'Altitude']);
});

When('I toggle the {word} export HUD chip', async function (this: DesktopWorld, label: string) {
  await this.driver.toggleExportHudChip(label);
});
