import fs from 'node:fs';
import path from 'node:path';

import { After, setDefaultTimeout, Status } from '@cucumber/cucumber';

import { REPO_ROOT } from '../shared/paths.js';
import type { DesktopWorld } from './world.js';

setDefaultTimeout(60_000);

function scenarioSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'scenario';
}

After(async function (this: DesktopWorld, scenario) {
  try {
    if (scenario.result?.status !== Status.PASSED) {
      const slug = scenarioSlug(scenario.pickle.name);
      const diagnosticsDir = path.join(REPO_ROOT, 'out', 'acceptance', 'desktop', 'diagnostics', slug);
      const diag = await this.driver.collectDiagnostics(diagnosticsDir);
      fs.writeFileSync(
        path.join(diagnosticsDir, 'summary.json'),
        JSON.stringify(
          {
            scenario: scenario.pickle.name,
            status: scenario.result?.status ?? 'UNKNOWN',
            message: scenario.result?.message ?? null,
          },
          null,
          2,
        ) + '\n',
        'utf8',
      );
      if (diag.screenshotBuffer) {
        this.attach(diag.screenshotBuffer, 'image/png');
      }
      if (diag.mainStderr) {
        this.attach(diag.mainStderr, 'text/plain');
      }
      if (diag.rendererLogs) {
        this.attach(diag.rendererLogs, 'text/plain');
      }
    }
  } finally {
    await this.driver.dispose();
  }
});
