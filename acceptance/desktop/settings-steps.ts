import { Given, Then, When } from '@cucumber/cucumber';

import { localeNamed } from './locales.js';
import type { DesktopWorld } from './world.js';

Given('my system language is {word}', function (this: DesktopWorld, language: string) {
  this.driver.requireWorkspace().pinSystemLanguage(localeNamed(language));
});

Given('the interface language is set to {string}', function (this: DesktopWorld, language: string) {
  this.driver.requireWorkspace().setLanguage(localeNamed(language));
});

Given('Drone Path Desktop can no longer save its settings', function (this: DesktopWorld) {
  this.driver.blockSettingsSaves();
});

When('I open Settings and choose {string} as the language', async function (this: DesktopWorld, language: string) {
  await this.driver.chooseLanguage(language);
});

When('I relaunch Drone Path Desktop', async function (this: DesktopWorld) {
  await this.driver.relaunch();
});

Then('the menu bar shows {string} and {string}', async function (this: DesktopWorld, first: string, second: string) {
  await this.driver.assertMenuBarShows([first, second]);
});

Then('Settings shows {string} as the language', async function (this: DesktopWorld, language: string) {
  await this.driver.assertChosenLanguage(language);
});
