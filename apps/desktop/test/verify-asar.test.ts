import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

const requireAtTest = createRequire(import.meta.url);
const verifyScript = requireAtTest.resolve('../build/verify-asar.cjs');
const { ffmpegDownloadExclusions, verifyBackendModules, verifyNativeCanvas, verifyPackageDependencies } = requireAtTest(verifyScript) as {
  ffmpegDownloadExclusions: (appDirectory: string) => string[];
  verifyBackendModules: (archive: string) => Promise<void>;
  verifyNativeCanvas: (archive: string) => void;
  verifyPackageDependencies: (appDirectory: string, archive: string) => string[];
};

function writePackage(directory: string, manifest: object): void {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify(manifest));
}

function fixture() {
  const root = tmpDir();
  const desktop = path.join(root, 'apps', 'desktop');
  const archive = path.join(root, 'app.asar');
  writePackage(desktop, {
    name: 'drone-path-desktop',
    dependencies: { 'drone-path-core': '~1.0.0', 'drone-path-engine': '~1.0.0' },
    optionalDependencies: {
      'ffmpeg-ffprobe-static': '~7.1.0',
      'platform-tools': '~1.0.0',
    },
    devDependencies: { electron: '~45.3.0' },
  });
  const core = { name: 'drone-path-core', version: '1.0.0' };
  const installedCore = path.join(root, 'node_modules', core.name);
  const packagedCore = path.join(archive, 'node_modules', core.name);
  writePackage(installedCore, core);
  writePackage(packagedCore, core);
  writePackage(path.join(root, 'node_modules', 'drone-path-engine'), {
    name: 'drone-path-engine',
    version: '1.0.0',
    dependencies: { 'playwright-core': '~1.0.0', '@scope/helper': '~2.0.0' },
  });
  writePackage(path.join(root, 'node_modules', 'playwright-core'), {
    name: 'playwright-core',
    version: '1.0.0',
  });
  const helper = { name: '@scope/helper', version: '2.0.0' };
  writePackage(path.join(root, 'node_modules', '@scope', 'helper'), helper);
  writePackage(path.join(root, 'node_modules', 'ffmpeg-ffprobe-static'), {
    name: 'ffmpeg-ffprobe-static',
    version: '7.1.0',
    dependencies: { '@scope/helper': '~2.0.0', 'download-only': '~1.0.0' },
  });
  writePackage(path.join(root, 'node_modules', 'download-only'), {
    name: 'download-only',
    version: '1.0.0',
  });
  writePackage(path.join(root, 'node_modules', 'electron'), { name: 'electron', version: '45.3.1' });

  const engine = path.join(archive, 'node_modules', 'drone-path-engine');
  writePackage(engine, { name: 'drone-path-engine', version: '1.0.0' });
  writePackage(path.join(engine, 'node_modules', '@scope', 'helper'), helper);
  return {
    desktop,
    root,
    archive,
    installedCore,
    packagedCore,
    playwright: path.join(archive, 'node_modules', 'playwright-core'),
  };
}

afterEach(cleanupTmpDirs);

describe('desktop ASAR native Canvas', () => {
  const wrapper = path.dirname(requireAtTest.resolve('@napi-rs/canvas'));
  requireAtTest('@napi-rs/canvas');
  const native = Object.keys(requireAtTest.cache).find((file) =>
    file.endsWith('.node') && path.basename(path.dirname(file)).startsWith('canvas-'),
  )!;

  function canvasFixture() {
    const { archive } = fixture();
    const scope = path.join(archive, 'node_modules', '@napi-rs');
    fs.cpSync(wrapper, path.join(scope, 'canvas'), { recursive: true });
    const bindingDirectory = path.join(scope, path.basename(path.dirname(native)));
    fs.mkdirSync(bindingDirectory);
    fs.copyFileSync(path.join(path.dirname(native), 'package.json'), path.join(bindingDirectory, 'package.json'));
    const binary = path.join(bindingDirectory, path.basename(native));
    const unpacked = path.join(archive + '.unpacked', path.relative(archive, binary));
    return { archive, binary, unpacked };
  }

  it('requires the matching native canvas package', () => {
    const { archive, binary } = canvasFixture();
    fs.rmSync(path.dirname(binary), { recursive: true });
    expect(() => verifyNativeCanvas(archive)).toThrow(/no canvas binding for/);
  });

  it('rejects a canvas binary that is not unpacked', () => {
    const { archive } = canvasFixture();
    expect(() => verifyNativeCanvas(archive)).toThrow(/must unpack the canvas binary/);
  });

  it('loads the packaged native canvas binding', () => {
    const { archive, binary, unpacked } = canvasFixture();
    fs.mkdirSync(path.dirname(unpacked), { recursive: true });
    fs.copyFileSync(native, unpacked, fs.constants.COPYFILE_FICLONE);
    // This fixture uses a directory in place of ASAR-aware Electron fs.
    fs.linkSync(unpacked, binary);
    // Windows locks a loaded .node file until its process exits, so load it in
    // a child process to let the temporary fixture be removed afterwards.
    const script = `require(${JSON.stringify(verifyScript)}).verifyNativeCanvas(${JSON.stringify(archive)})`;
    expect(() => execFileSync(process.execPath, ['-e', script], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('desktop ASAR backend module resolution', () => {
  it.each([
    ['#shared/errors.js', null],
    ['drone-path-desktop/shared/errors', /resolves 'drone-path-desktop\/shared\/errors' outside the archive/],
  ] as const)('checks %s with the installed app name', async (specifier, error) => {
    const root = tmpDir();
    const archive = path.join(root, 'app.asar');
    const workspace = path.join(root, 'node_modules', 'drone-path-desktop');
    writePackage(archive, { name: 'drone-path', type: 'module', imports: { '#shared/*': './dist/shared/*' } });
    writePackage(workspace, {
      name: 'drone-path-desktop',
      type: 'module',
      exports: { './shared/*': './dist/shared/*.js' },
    });
    for (const directory of [archive, workspace]) {
      const shared = path.join(directory, 'dist', 'shared');
      fs.mkdirSync(shared, { recursive: true });
      fs.writeFileSync(path.join(shared, 'errors.js'), 'export const codedDesktopError = () => {};');
    }
    fs.writeFileSync(
      path.join(archive, 'dist', 'archiveservice.js'),
      `import { codedDesktopError } from '${specifier}'; export { codedDesktopError };`,
    );
    const verification = verifyBackendModules(archive);
    if (error) await expect(verification).rejects.toThrow(error);
    else await expect(verification).resolves.toBeUndefined();
  });
});

describe('the desktop ASAR dependency inventory', () => {
  it('excludes FFmpeg download-only packages and preserves shared dependencies', () => {
    const { desktop } = fixture();
    expect(ffmpegDownloadExclusions(desktop)).toEqual([
      '!**/node_modules/download-only/**',
      '!**/node_modules/ffmpeg-ffprobe-static/**',
    ]);
  });

  it('includes transitive and nested scoped packages and skips the external tools wrapper', () => {
    const { desktop, archive, playwright } = fixture();
    writePackage(playwright, { name: 'playwright-core', version: '1.0.0' });
    expect(verifyPackageDependencies(desktop, archive)).toEqual([
      '@scope/helper@2.0.0', 'drone-path-core@1.0.0', 'drone-path-engine@1.0.0', 'playwright-core@1.0.0',
    ]);
  });

  it('detects a required package missing from the ASAR', () => {
    const { desktop, archive } = fixture();
    expect(() => verifyPackageDependencies(desktop, archive)).toThrow(/missing: playwright-core@1.0.0/);
  });

  it('distinguishes a packaged dependency with the wrong version', () => {
    const { desktop, archive, playwright } = fixture();
    writePackage(playwright, { name: 'playwright-core', version: '2.0.0' });
    expect(() => verifyPackageDependencies(desktop, archive)).toThrow(
      /missing: playwright-core@1.0.0\s+unexpected: playwright-core@2.0.0/,
    );
  });

  it('rejects the expected package when the engine cannot reach its location', () => {
    const { desktop, archive, packagedCore } = fixture();
    writePackage(path.join(packagedCore, 'node_modules', 'playwright-core'), {
      name: 'playwright-core',
      version: '1.0.0',
    });
    expect(() => verifyPackageDependencies(desktop, archive)).toThrow(
      /cannot resolve playwright-core@1.0.0 from .*drone-path-engine/,
    );
  });

  it('rejects a hoisted version that shadows the version required by one owner', () => {
    const { desktop, archive, installedCore, packagedCore, playwright } = fixture();
    writePackage(installedCore, {
      name: 'drone-path-core',
      version: '1.0.0',
      dependencies: { 'playwright-core': '~2.0.0' },
    });
    writePackage(path.join(installedCore, 'node_modules', 'playwright-core'), {
      name: 'playwright-core',
      version: '2.0.0',
    });
    writePackage(playwright, { name: 'playwright-core', version: '1.0.0' });
    const nestedPlaywright = path.join(packagedCore, 'node_modules', 'playwright-core');
    writePackage(nestedPlaywright, { name: 'playwright-core', version: '2.0.0' });
    expect(verifyPackageDependencies(desktop, archive)).toContain('playwright-core@2.0.0');

    writePackage(playwright, { name: 'playwright-core', version: '2.0.0' });
    writePackage(nestedPlaywright, { name: 'playwright-core', version: '1.0.0' });
    expect(() => verifyPackageDependencies(desktop, archive)).toThrow(
      /cannot resolve playwright-core@1.0.0 from .*drone-path-engine \(found playwright-core@2.0.0\)/,
    );
  });

  it.each(['electron', 'download-only', 'ffmpeg-ffprobe-static'])(
    'rejects unexpected packaged dependency %s',
    (name) => {
      const { desktop, archive, playwright } = fixture();
      writePackage(playwright, { name: 'playwright-core', version: '1.0.0' });
      writePackage(path.join(archive, 'node_modules', name), { name, version: '1.0.0' });
      expect(() => verifyPackageDependencies(desktop, archive)).toThrow(
        `unexpected: ${name}@1.0.0`,
      );
    },
  );

  it('requires optional dependencies that npm selected for the platform', () => {
    const { desktop, root, archive, playwright } = fixture();
    const optional = { name: 'platform-tools', version: '1.0.0' };
    writePackage(path.join(root, 'node_modules', optional.name), optional);
    writePackage(playwright, { name: 'playwright-core', version: '1.0.0' });
    expect(() => verifyPackageDependencies(desktop, archive)).toThrow(/missing: platform-tools@1.0.0/);
    writePackage(path.join(archive, 'node_modules', optional.name), optional);
    expect(verifyPackageDependencies(desktop, archive)).toContain('platform-tools@1.0.0');
  });
});
