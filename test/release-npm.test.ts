import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, expect, it } from 'vitest';

import { releasePlan, syncServerJson } from '../scripts/release-npm.mjs';
import { cleanupTmpDirs, tmpDir } from './fixtures/core.js';

const manifests = {
  'packages/core': 'drone-path-core',
  'packages/archive': 'drone-path-archive',
  'packages/engine': 'drone-path-engine',
  'packages/cli': 'drone-path',
  'apps/desktop': 'drone-path-desktop',
};

const mcpName = 'io.github.MrManny/drone-path';

interface CheckoutOptions {
  mismatchedDirectory?: string;
  cliMcpName?: string | null;
  serverName?: string;
  serverVersion?: string;
  serverPackageVersion?: string;
}

function checkout(options: CheckoutOptions = {}): string {
  const {
    mismatchedDirectory,
    cliMcpName = mcpName,
    serverName = mcpName,
    serverVersion = '0.13.0',
    serverPackageVersion = '0.13.0',
  } = options;
  const root = tmpDir();
  for (const [directory, name] of Object.entries(manifests)) {
    const version = directory === mismatchedDirectory ? '0.12.0' : '0.13.0';
    const location = path.join(root, directory);
    mkdirSync(location, { recursive: true });
    const manifest: Record<string, string> = { name, version };
    if (directory === 'packages/cli' && cliMcpName !== null) {
      manifest.mcpName = cliMcpName;
    }
    writeFileSync(path.join(location, 'package.json'), JSON.stringify(manifest));
  }
  writeFileSync(
    path.join(root, 'server.json'),
    JSON.stringify({
      name: serverName,
      version: serverVersion,
      packages: [
        {
          registryType: 'npm',
          identifier: 'drone-path',
          version: serverPackageVersion,
          transport: { type: 'stdio' },
        },
      ],
    }),
  );
  return root;
}

afterEach(cleanupTmpDirs);

it.for(['v0.13.0', '0.13.0'])('plans release %s in dependency order', (tag) => {
  expect(releasePlan(tag, checkout())).toEqual({
    version: '0.13.0',
    workspaces: ['drone-path-core', 'drone-path-archive', 'drone-path-engine', 'drone-path'],
  });
});

it.for(Object.entries(manifests))('rejects a mismatched version in %s', ([directory, name]) => {
  expect(() => releasePlan('v0.13.0', checkout({ mismatchedDirectory: directory }))).toThrow(
    `${directory} has ${name}@0.12.0, expected ${name}@0.13.0`,
  );
});

it('rejects a missing mcpName in packages/cli/package.json', () => {
  expect(() => releasePlan('v0.13.0', checkout({ cliMcpName: null }))).toThrow(
    'packages/cli/package.json is missing mcpName',
  );
});

it('rejects a server.json name mismatch against packages/cli mcpName', () => {
  expect(() => releasePlan('v0.13.0', checkout({ serverName: 'io.github.other/drone-path' }))).toThrow(
    `server.json has name io.github.other/drone-path, expected ${mcpName}`,
  );
});

it('rejects a mismatched top-level version in server.json', () => {
  expect(() => releasePlan('v0.13.0', checkout({ serverVersion: '0.12.0' }))).toThrow(
    'server.json has version 0.12.0, expected 0.13.0',
  );
});

it('rejects a mismatched npm package version in server.json', () => {
  expect(() => releasePlan('v0.13.0', checkout({ serverPackageVersion: '0.12.0' }))).toThrow(
    'server.json npm package drone-path has version 0.12.0, expected 0.13.0',
  );
});

it('syncs server.json name and versions from packages/cli/package.json', () => {
  const root = checkout({
    serverName: 'io.github.other/drone-path',
    serverVersion: '0.12.0',
    serverPackageVersion: '0.12.0',
  });
  expect(syncServerJson(root)).toEqual({ name: mcpName, version: '0.13.0' });
  const updated = JSON.parse(readFileSync(path.join(root, 'server.json'), 'utf8'));
  expect(updated.name).toBe(mcpName);
  expect(updated.version).toBe('0.13.0');
  expect(updated.packages[0].version).toBe('0.13.0');
  expect(releasePlan('v0.13.0', root).version).toBe('0.13.0');
});

it('keeps repository server.json in lockstep with packages/cli/package.json', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const cli = JSON.parse(readFileSync(path.join(repoRoot, 'packages/cli/package.json'), 'utf8'));
  expect(releasePlan(`v${cli.version}`, repoRoot).version).toBe(cli.version);
});

it('requires a release tag', () => {
  expect(() => releasePlan('', checkout())).toThrow('release tag is required');
});
