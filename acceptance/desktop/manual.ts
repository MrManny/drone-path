// After npm run build and npx tsc -p acceptance, run node out/acceptance-build/desktop/manual.js.
import { pathToFileURL } from 'node:url';
import { DesktopAppDriver } from './driver.js';
import { DesktopFixtureWorkspace } from './fixtures.js';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const driver = new DesktopAppDriver();
  const workspace = DesktopFixtureWorkspace.create();
  driver.attachWorkspace(workspace);
  try {
    workspace.setLanguage(null);
    if (process.platform === 'linux') workspace.pinSystemLanguage('de');
    await driver.launch();
    await driver.assertManualLanguage(null);
    for (const locale of ['es', 'fr', 'ja', 'en', 'de']) {
      await driver.chooseLanguage(new Intl.DisplayNames(locale, { type: 'language' }).of(locale)!);
      await driver.assertManualLanguage(locale);
    }
    await driver.relaunch();
    await driver.assertManualLanguage('de');
  } finally {
    await driver.dispose();
  }
}
