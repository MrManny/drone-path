import { setWorldConstructor, World } from '@cucumber/cucumber';
import type { IWorldOptions } from '@cucumber/cucumber';

import { DesktopAppDriver } from './driver.js';

export class DesktopWorld extends World {
  readonly driver = new DesktopAppDriver();

  constructor(options: IWorldOptions) {
    super(options);
  }
}

setWorldConstructor(DesktopWorld);
