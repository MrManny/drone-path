// Run with Electron as Node to inspect the packaged app through ASAR-aware fs.
'use strict';

const fs = require('node:fs');
const { createRequire, registerHooks } = require('node:module');
const path = require('node:path');
const process = require('node:process');
const { pathToFileURL } = require('node:url');

const ffmpegDownloadPackage = 'ffmpeg-ffprobe-static';

function readManifest(directory) {
  return JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
}

function productionDependencies(manifest) {
  const dependencies = new Map();
  for (const name of Object.keys(manifest.peerDependencies ?? {})) {
    dependencies.set(name, manifest.peerDependenciesMeta?.[name]?.optional === true);
  }
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    dependencies.set(name, false);
  }
  for (const name of Object.keys(manifest.optionalDependencies ?? {})) {
    dependencies.set(name, true);
  }
  return dependencies;
}

function resolvePackageDirectory(from, name, root) {
  // Search Node's dependency paths without requiring a package to export its
  // package.json or execute its main module.
  const fromPackage = createRequire(path.join(from, 'package.json'));
  const lookup = fromPackage.resolve.paths(`${name}/package.json`) ?? [];
  return lookup
    .filter((dir) => dir.startsWith(root + path.sep))
    .map((dir) => path.join(dir, name))
    .find((dir) => fs.existsSync(path.join(dir, 'package.json')));
}

function identity(name, manifest) {
  const alias = name === manifest.name ? '' : ` (${manifest.name})`;
  return `${name}@${manifest.version}${alias}`;
}

function installedPackages(appDirectory, skipFfmpegDownload) {
  const packages = new Map();
  const dependenciesByDirectory = new Map();
  const workspaceRoot = fs.realpathSync(path.resolve(appDirectory, '..', '..'));
  const app = fs.realpathSync(appDirectory);
  const pending = [app];
  while (pending.length > 0) {
    const directory = pending.pop();
    if (dependenciesByDirectory.has(directory)) continue;
    const dependencies = new Map();
    dependenciesByDirectory.set(directory, dependencies);

    for (const [name, optional] of productionDependencies(readManifest(directory))) {
      // The app uses the separately bundled tools under resources/ff.
      if (skipFfmpegDownload && name === ffmpegDownloadPackage) continue;
      const dependency = resolvePackageDirectory(directory, name, workspaceRoot);
      if (!dependency) {
        if (optional) continue;
        throw new Error(`missing installed dependency '${name}' of ${directory}`);
      }
      const dependencyDirectory = fs.realpathSync(dependency);
      const packageIdentity = identity(name, readManifest(dependencyDirectory));
      packages.set(packageIdentity, name);
      dependencies.set(name, { directory: dependencyDirectory, packageIdentity });
      pending.push(dependencyDirectory);
    }
  }
  return { packages, dependenciesByDirectory, app };
}

function ffmpegDownloadExclusions(appDirectory) {
  const runtimeNames = new Set(installedPackages(appDirectory, true).packages.values());
  const installedNames = new Set(installedPackages(appDirectory, false).packages.values());
  return [...installedNames]
    .filter((name) => !runtimeNames.has(name))
    .sort()
    .map((name) => `!**/node_modules/${name}/**`);
}

function directoriesIn(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).filter((entry) =>
    !entry.startsWith('.') && fs.statSync(path.join(directory, entry)).isDirectory(),
  );
}

function packagedNames(modules) {
  return directoriesIn(modules).flatMap((entry) => {
    if (!entry.startsWith('@')) return [entry];
    return directoriesIn(path.join(modules, entry)).map((name) => `${entry}/${name}`);
  });
}

function packagedPackages(archive) {
  const packages = new Set();
  const pending = [archive];
  while (pending.length > 0) {
    const modules = path.join(pending.pop(), 'node_modules');
    for (const name of packagedNames(modules)) {
      const directory = path.join(modules, name);
      packages.add(identity(name, readManifest(directory)));
      pending.push(directory);
    }
  }
  return packages;
}

function verifyPackageResolution(installed, archive) {
  const pending = [{ source: installed.app, packed: archive }];
  const visited = new Set();
  while (pending.length > 0) {
    const { source, packed } = pending.pop();
    // The same packaged directory can represent different installed copies.
    const pair = JSON.stringify([source, packed]);
    if (visited.has(pair)) continue;
    visited.add(pair);

    for (const [name, expected] of installed.dependenciesByDirectory.get(source)) {
      const directory = resolvePackageDirectory(packed, name, archive);
      const actual = directory ? identity(name, readManifest(directory)) : null;
      if (actual !== expected.packageIdentity) {
        const owner = path.relative(archive, packed) || 'the app root';
        throw new Error(
          `the desktop ASAR cannot resolve ${expected.packageIdentity} from ${owner}` +
            (actual ? ` (found ${actual})` : ''),
        );
      }
      pending.push({ source: expected.directory, packed: directory });
    }
  }
}

function verifyPackageDependencies(appDirectory, archive) {
  const installed = installedPackages(appDirectory, true);
  const expected = installed.packages;
  const packed = packagedPackages(archive);
  const missing = [...expected.keys()].filter((entry) => !packed.has(entry)).sort();
  const unexpected = [...packed].filter((entry) => !expected.has(entry)).sort();
  if (missing.length || unexpected.length) {
    throw new Error(
      'the desktop ASAR has a different dependency set than the desktop workspace' +
        (missing.length ? `\n  missing: ${missing.join(', ')}` : '') +
        (unexpected.length ? `\n  unexpected: ${unexpected.join(', ')}` : ''),
    );
  }
  verifyPackageResolution(installed, archive);
  return [...packed].sort();
}

async function verifyBackendModules(archive) {
  const archiveUrl = pathToFileURL(archive + path.sep).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      // A workspace dependency must not hide a missing module in an installed app.
      if (context.parentURL?.startsWith(archiveUrl) && !resolved.url.startsWith('node:') &&
        !resolved.url.startsWith(archiveUrl)) {
        throw new Error(`the desktop ASAR resolves '${specifier}' outside the archive from ${context.parentURL}`);
      }
      return resolved;
    },
  });
  try {
    const dist = path.join(archive, 'dist');
    for (const entry of fs.readdirSync(dist, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.js')) {
        await import(pathToFileURL(path.join(dist, entry.name)).href);
      }
    }
  } finally {
    hooks.deregister();
  }
}

function verifyNativeCanvas(archive) {
  const engine = resolvePackageDirectory(archive, 'drone-path-engine', archive);
  const canvas = engine && resolvePackageDirectory(engine, '@napi-rs/canvas', archive);
  if (!canvas) throw new Error('the desktop ASAR cannot resolve @napi-rs/canvas');

  const libc = process.platform === 'linux'
    ? process.report.getReport().header.glibcVersionRuntime ? 'glibc' : 'musl'
    : undefined;
  const packages = Object.keys(readManifest(canvas).optionalDependencies ?? {});
  const binding = packages.filter((name) => name.startsWith('@napi-rs/canvas-'))
    .map((name) => resolvePackageDirectory(canvas, name, archive))
    .filter(Boolean)
    .map((directory) => ({ directory, manifest: readManifest(directory) }))
    .find(({ manifest }) => manifest.os?.includes(process.platform) &&
      manifest.cpu?.includes(process.arch) && (!manifest.libc || manifest.libc.includes(libc)));
  if (!binding) throw new Error(`the desktop ASAR has no canvas binding for ${process.platform}-${process.arch}`);

  const binary = path.join(binding.directory, binding.manifest.main);
  const unpacked = path.join(archive + '.unpacked', path.relative(archive, binary));
  if (!binary.endsWith('.node') || !fs.statSync(unpacked, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`the desktop ASAR must unpack the canvas binary: ${unpacked}`);
  }

  const requireCanvas = createRequire(path.join(engine, 'package.json'));
  const { createCanvas } = requireCanvas('@napi-rs/canvas');
  if (!requireCanvas.cache[binary] || createCanvas(1, 1).data().length !== 4) {
    throw new Error(`the desktop ASAR did not load the unpacked canvas binary: ${unpacked}`);
  }
}

async function main(archiveArgument) {
  if (!archiveArgument) throw new Error('usage: electron build/verify-asar.cjs <path-to-app.asar>');
  const archive = path.resolve(archiveArgument);
  const verified = verifyPackageDependencies(path.join(__dirname, '..'), archive);
  verifyNativeCanvas(archive);
  await verifyBackendModules(archive);
  process.stdout.write(`verified desktop ASAR backend modules, native canvas, and dependencies: ${verified.join(', ')}\n`);
}

if (require.main === module) {
  main(process.argv[2]).catch((error) => {
    process.stderr.write(`[drone-path] ERROR: ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { ffmpegDownloadExclusions, verifyBackendModules, verifyNativeCanvas, verifyPackageDependencies };
