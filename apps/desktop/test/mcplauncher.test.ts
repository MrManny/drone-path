import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import {
  DESKTOP_MCP_FLAG,
  enforceDesktopMcpAllowedRoots,
  extractMcpAllowRoots,
  parseDesktopMcpArgs,
  resolveBundledMcpLauncher,
  resolveBundledMcpModulePath,
  rewriteDesktopMcpArgsWithAllowedRoots,
} from '../src/mcplauncher.js';

describe('parseDesktopMcpArgs', () => {
  it('returns null for normal GUI launches', () => {
    expect(parseDesktopMcpArgs(['/app/drone-path'])).toBeNull();
    expect(parseDesktopMcpArgs(['/app/electron', 'apps/desktop/app/main.mjs'])).toBeNull();
    expect(
      parseDesktopMcpArgs(['/app/electron', 'apps/desktop/app/main.mjs', '--dev-url', 'http://localhost:3210']),
    ).toBeNull();
  });

  it('extracts MCP arguments for packaged and unpacked launches', () => {
    expect(
      parseDesktopMcpArgs([
        'C:\\Program Files\\Drone Path\\Drone Path.exe',
        DESKTOP_MCP_FLAG,
        '--allow-root',
        'D:/DJI_Austria_2026',
        '--allow-root',
        'E:/SSD_Trips_2026',
      ]),
    ).toEqual(['--allow-root', 'D:/DJI_Austria_2026', '--allow-root', 'E:/SSD_Trips_2026']);

    expect(
      parseDesktopMcpArgs([
        '/repo/node_modules/electron/dist/electron',
        '/repo/apps/desktop/app/main.mjs',
        DESKTOP_MCP_FLAG,
        '--archive-db',
        '/tmp/custom.sqlite',
        '--allow-root',
        '/footage',
      ]),
    ).toEqual(['--archive-db', '/tmp/custom.sqlite', '--allow-root', '/footage']);
  });
});

describe('resolveBundledMcpLauncher', () => {
  it('resolves packaged binaries without main script argument', () => {
    expect(
      resolveBundledMcpLauncher({
        execPath: 'C:/Program Files/Drone Path/Drone Path.exe',
        isPackaged: true,
        mainScriptPath: '/ignored/main.mjs',
        platform: 'win32',
      }),
    ).toEqual({
      command: 'C:/Program Files/Drone Path/Drone Path.exe',
      baseArgs: ['--mcp'],
    });
  });

  it('prefers the stable APPIMAGE path on packaged Linux AppImage runs', () => {
    expect(
      resolveBundledMcpLauncher({
        execPath: '/tmp/.mount_drone-123/drone-path',
        isPackaged: true,
        mainScriptPath: '/tmp/.mount_drone-123/resources/app.asar/app/main.mjs',
        platform: 'linux',
        appImagePath: '/home/pilot/Applications/Drone-Path.AppImage',
      }),
    ).toEqual({
      command: '/home/pilot/Applications/Drone-Path.AppImage',
      baseArgs: ['--mcp'],
    });
  });

  it('prefers PORTABLE_EXECUTABLE_FILE on packaged Windows portable runs', () => {
    expect(
      resolveBundledMcpLauncher({
        execPath: 'C:\\Users\\pilot\\AppData\\Local\\Temp\\2abc\\Drone Path.exe',
        isPackaged: true,
        mainScriptPath: 'C:\\Users\\pilot\\AppData\\Local\\Temp\\2abc\\resources\\app.asar\\app\\main.mjs',
        platform: 'win32',
        portableExecutablePath: 'D:\\Tools\\drone-path-2.5.1-win-x64.exe',
      }),
    ).toEqual({
      command: 'D:\\Tools\\drone-path-2.5.1-win-x64.exe',
      baseArgs: ['--mcp'],
    });
  });

  it('includes main.mjs in unpacked dev runs', () => {
    const mainScript = path.resolve('apps/desktop/app/main.mjs');
    expect(
      resolveBundledMcpLauncher({
        execPath: '/repo/node_modules/electron/dist/electron',
        isPackaged: false,
        mainScriptPath: mainScript,
        platform: 'linux',
      }),
    ).toEqual({
      command: '/repo/node_modules/electron/dist/electron',
      baseArgs: [mainScript, '--mcp'],
    });
  });

  it('includes archiveDb only when it differs from the default database path', () => {
    const defaultDb = path.resolve('/data/drone-path/archive.sqlite');
    const customDb = path.resolve('/custom/archive.sqlite');

    expect(
      resolveBundledMcpLauncher({
        execPath: '/opt/drone-path',
        isPackaged: true,
        mainScriptPath: '/opt/main.mjs',
        archiveDbPath: defaultDb,
        defaultArchiveDbPath: defaultDb,
      }),
    ).toEqual({
      command: '/opt/drone-path',
      baseArgs: ['--mcp'],
    });

    expect(
      resolveBundledMcpLauncher({
        execPath: '/opt/drone-path',
        isPackaged: true,
        mainScriptPath: '/opt/main.mjs',
        archiveDbPath: customDb,
        defaultArchiveDbPath: defaultDb,
      }),
    ).toEqual({
      command: '/opt/drone-path',
      baseArgs: ['--mcp'],
      archiveDb: customDb,
    });
  });
});

describe('resolveBundledMcpModulePath', () => {
  afterEach(cleanupTmpDirs);

  it('finds node_modules/drone-path/dist/mcp-cli.js even when app package.json is named drone-path', () => {
    const appRoot = tmpDir();
    const appDir = path.join(appRoot, 'app');
    const mcpEntry = path.join(appRoot, 'node_modules', 'drone-path', 'dist', 'mcp-cli.js');
    fs.mkdirSync(appDir, { recursive: true });
    fs.mkdirSync(path.dirname(mcpEntry), { recursive: true });
    fs.writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'drone-path' }));
    fs.writeFileSync(mcpEntry, 'export async function runMcp() {}\n');

    expect(resolveBundledMcpModulePath(appDir)).toBe(mcpEntry);
  });
});

describe('extractMcpAllowRoots and enforceDesktopMcpAllowedRoots', () => {
  afterEach(cleanupTmpDirs);

  it('extracts repeated, variadic, and = forms while skipping --archive-db values', () => {
    expect(
      extractMcpAllowRoots([
        '--archive-db',
        '/tmp/archive.sqlite',
        '--allow-root',
        '/a',
        '/b',
        '--allow-root=/c',
        '--',
        '--allow-root',
        '/ignored',
      ]),
    ).toEqual(['/a', '/b', '/c']);
  });

  it('accepts approved folders, subdirectories, and disconnected approved drives', () => {
    const base = tmpDir();
    const approved = path.join(base, 'Flights');
    const nested = path.join(approved, '2026', 'Austria');
    const offline = path.join(base, 'OfflineSSD', 'Trips');
    fs.mkdirSync(nested, { recursive: true });

    const verified = enforceDesktopMcpAllowedRoots(
      ['--allow-root', approved, '--allow-root', nested, '--allow-root', offline],
      [approved, path.join(base, 'OfflineSSD')],
    );
    expect(verified).toHaveLength(3);
  });

  it('rejects when no approved folders exist or when any root escapes the approved ceiling', () => {
    const base = tmpDir();
    const approved = path.join(base, 'Allowed');
    const sibling = path.join(base, 'Allowed-Other');
    const outside = path.join(base, 'Outside');
    fs.mkdirSync(approved, { recursive: true });
    fs.mkdirSync(sibling, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });

    const link = path.join(approved, 'escape');
    fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');

    expect(() =>
      enforceDesktopMcpAllowedRoots(['--allow-root', approved], []),
    ).toThrow(/no allowed folders are approved/);

    expect(() =>
      enforceDesktopMcpAllowedRoots(['--archive-db', '/tmp/a.sqlite'], [approved]),
    ).toThrow(/at least one allowed root directory is required/);

    expect(() =>
      enforceDesktopMcpAllowedRoots(['--allow-root', sibling], [approved]),
    ).toThrow(/outside folders approved in Drone Path Desktop/);

    expect(() =>
      enforceDesktopMcpAllowedRoots(['--allow-root', path.join(approved, '..', 'Outside')], [approved]),
    ).toThrow(/outside folders approved in Drone Path Desktop/);

    expect(() =>
      enforceDesktopMcpAllowedRoots(['--allow-root', link], [approved]),
    ).toThrow(/outside folders approved in Drone Path Desktop/);
  });

  it('rewrites MCP args with canonical verified roots so symlink/parent segments cannot be re-evaluated differently', () => {
    expect(
      rewriteDesktopMcpArgsWithAllowedRoots(
        ['--archive-db', '/tmp/archive.sqlite', '--allow-root', '/raw/a/../b', '--allow-root=/raw/c'],
        ['/canonical/b', '/canonical/c'],
      ),
    ).toEqual([
      '--archive-db',
      '/tmp/archive.sqlite',
      '--allow-root',
      '/canonical/b',
      '--allow-root',
      '/canonical/c',
    ]);
  });
});
