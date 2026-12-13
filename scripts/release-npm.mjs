// Verify the published workspaces, desktop, and MCP server.json agree with the release tag.
// node scripts/release-npm.mjs verify v<version>
// node scripts/release-npm.mjs dry-run v<version>
// node scripts/release-npm.mjs sync-server-json
// Dry run packs in dependency order without sending anything to npm.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { ERROR_PREFIX, errorMessage } from '../packages/core/src/errors.ts';
import { execOrThrow, npm } from './lib/exec.mjs';

const repositoryRoot = path.resolve(import.meta.dirname, '..');
const publishedWorkspaces = [
  { name: 'drone-path-core', directory: 'packages/core' },
  { name: 'drone-path-archive', directory: 'packages/archive' },
  { name: 'drone-path-engine', directory: 'packages/engine' },
  { name: 'drone-path', directory: 'packages/cli' },
];
const desktopWorkspace = { name: 'drone-path-desktop', directory: 'apps/desktop' };
const cliDirectory = 'packages/cli';
const cliPackageName = 'drone-path';
const serverManifestFile = 'server.json';

function findCliNpmPackage(serverManifest) {
  if (!Array.isArray(serverManifest.packages)) return undefined;
  return serverManifest.packages.find(
    (entry) => entry?.registryType === 'npm' && entry?.identifier === cliPackageName,
  );
}

export function syncServerJson(root = repositoryRoot) {
  const cliManifest = JSON.parse(readFileSync(path.join(root, cliDirectory, 'package.json'), 'utf8'));
  if (!cliManifest.version) {
    throw new Error(`${cliDirectory}/package.json is missing version`);
  }
  if (!cliManifest.mcpName) {
    throw new Error(`${cliDirectory}/package.json is missing mcpName`);
  }
  const serverPath = path.join(root, serverManifestFile);
  const serverManifest = JSON.parse(readFileSync(serverPath, 'utf8'));
  const npmPackage = findCliNpmPackage(serverManifest);
  if (!npmPackage) {
    throw new Error(`${serverManifestFile} is missing npm package entry for ${cliPackageName}`);
  }
  serverManifest.name = cliManifest.mcpName;
  serverManifest.version = cliManifest.version;
  npmPackage.version = cliManifest.version;
  writeFileSync(serverPath, `${JSON.stringify(serverManifest, null, 2)}\n`);
  return { name: cliManifest.mcpName, version: cliManifest.version };
}

export function releasePlan(tag, root = repositoryRoot) {
  if (!tag) throw new Error('release tag is required');
  const version = tag.replace(/^v/, '');
  const mismatches = [];
  let cliManifest;
  for (const { name, directory } of [...publishedWorkspaces, desktopWorkspace]) {
    const manifest = JSON.parse(readFileSync(path.join(root, directory, 'package.json'), 'utf8'));
    if (directory === cliDirectory) {
      cliManifest = manifest;
    }
    if (manifest.name !== name || manifest.version !== version) {
      mismatches.push(`${directory} has ${manifest.name}@${manifest.version}, expected ${name}@${version}`);
    }
  }
  if (!cliManifest?.mcpName) {
    mismatches.push(`${cliDirectory}/package.json is missing mcpName`);
  }
  const serverManifest = JSON.parse(readFileSync(path.join(root, serverManifestFile), 'utf8'));
  if (cliManifest?.mcpName && serverManifest.name !== cliManifest.mcpName) {
    mismatches.push(`${serverManifestFile} has name ${serverManifest.name}, expected ${cliManifest.mcpName}`);
  }
  if (serverManifest.version !== version) {
    mismatches.push(`${serverManifestFile} has version ${serverManifest.version}, expected ${version}`);
  }
  const npmPackage = findCliNpmPackage(serverManifest);
  if (!npmPackage) {
    mismatches.push(`${serverManifestFile} is missing npm package entry for ${cliPackageName}`);
  } else if (npmPackage.version !== version) {
    mismatches.push(
      `${serverManifestFile} npm package ${cliPackageName} has version ${npmPackage.version}, expected ${version}`,
    );
  }
  if (mismatches.length > 0) {
    throw new Error(`release tag '${tag}' does not match the release manifests:\n${mismatches.join('\n')}`);
  }
  return { version, workspaces: publishedWorkspaces.map(({ name }) => name) };
}

function main([command, tag]) {
  if (command === 'sync-server-json') {
    const { name, version } = syncServerJson();
    console.error(`synced ${serverManifestFile} to ${name}@${version}`);
    return;
  }
  if (command !== 'verify' && command !== 'dry-run') {
    throw new Error('usage: node scripts/release-npm.mjs <verify|dry-run|sync-server-json> [tag]');
  }
  const { version, workspaces } = releasePlan(tag);
  console.error(`release tag matches CLI, engine, archive, core, desktop, and ${serverManifestFile} version ${version}`);
  if (command === 'dry-run') {
    for (const workspace of workspaces) {
      console.error(`packing ${workspace}@${version} (dry run)`);
      execOrThrow(npm, ['pack', '--dry-run', '--workspace', workspace], {
        cwd: repositoryRoot,
        stdio: 'inherit',
      });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (cause) {
    console.error(`${ERROR_PREFIX}${errorMessage(cause)}`);
    process.exitCode = 1;
  }
}
