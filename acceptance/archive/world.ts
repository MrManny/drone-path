import { After, setWorldConstructor, World } from '@cucumber/cucumber';
import type { IWorldOptions } from '@cucumber/cucumber';

import { ArchiveCliDriver } from './driver.js';
import type { ArchiveExportOutcome, ArchiveScanOutcome, ArchiveSearchOutcome, RenderOutcome } from './driver.js';

export class ArchiveWorld extends World {
  readonly driver = new ArchiveCliDriver();
  lastSearch: ArchiveSearchOutcome | null = null;
  lastExport: ArchiveExportOutcome | null = null;
  lastScan: ArchiveScanOutcome | null = null;
  lastRender: RenderOutcome | null = null;

  constructor(options: IWorldOptions) {
    super(options);
  }
}

setWorldConstructor(ArchiveWorld);

After(function (this: ArchiveWorld) {
  this.driver.dispose();
});
