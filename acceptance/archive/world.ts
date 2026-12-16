import { After, setWorldConstructor, World } from '@cucumber/cucumber';
import type { IWorldOptions } from '@cucumber/cucumber';

import { ArchiveCliDriver } from './driver.js';
import type {
  ArchiveExportOutcome,
  ArchiveScanOutcome,
  ArchiveSearchOutcome,
  ArchiveShotsAtOutcome,
  CliOutcome,
  RenderOutcome,
} from './driver.js';
import { ArchiveMcpClient } from './mcp-driver.js';
import type { McpToolOutcome } from './mcp-driver.js';

export class ArchiveWorld extends World {
  readonly driver = new ArchiveCliDriver();
  lastSearch: ArchiveSearchOutcome | null = null;
  lastShotsAt: ArchiveShotsAtOutcome | null = null;
  lastExport: ArchiveExportOutcome | null = null;
  lastScan: ArchiveScanOutcome | null = null;
  lastRender: RenderOutcome | null = null;
  lastCommand: CliOutcome | null = null;
  mcpClient: ArchiveMcpClient | null = null;
  lastToolNames: string[] | null = null;
  lastToolCall: McpToolOutcome | null = null;

  constructor(options: IWorldOptions) {
    super(options);
  }

  async mcp(): Promise<ArchiveMcpClient> {
    this.mcpClient ??= await ArchiveMcpClient.start(this.driver.mcpLaunch());
    return this.mcpClient;
  }
}

setWorldConstructor(ArchiveWorld);

After(async function (this: ArchiveWorld) {
  try {
    await this.mcpClient?.close();
  } finally {
    this.mcpClient = null;
    this.driver.dispose();
  }
});
