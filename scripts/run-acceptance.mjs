import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { loadConfiguration, loadSources, runCucumber } from '@cucumber/cucumber/api';

import { ERROR_PREFIX, errorMessage } from '../packages/core/src/errors.ts';
import { execOrThrow } from './lib/exec.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SUITES = new Set(['archive', 'desktop']);

export function parseAcceptanceArgs(argv) {
  let suite = null;
  const features = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--features') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('expected a path after --features');
      }
      features.push(value);
      i += 1;
    } else if (arg.startsWith('--features=')) {
      const value = arg.slice('--features='.length);
      if (!value) throw new Error('expected a path after --features=');
      features.push(value);
    } else if (arg.startsWith('-')) {
      throw new Error(`unknown option: ${arg}`);
    } else if (suite === null) {
      suite = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
  }
  if (!suite || !SUITES.has(suite)) {
    throw new Error('usage: node scripts/run-acceptance.mjs <archive|desktop> [--features <path>]...');
  }
  return {
    suite,
    features: features.length > 0 ? features : [path.join('specs', suite)],
  };
}

function toPosixGlob(targetPath) {
  return targetPath.replace(/\\/g, '/');
}

function prepareSuite(suite, root, runTsc, runNode) {
  if (suite === 'archive') {
    // Acceptance code type-imports the desktop bridge contract, which needs the generated i18n catalogs.
    runNode(root, 'apps/desktop/scripts/build-desktop-catalogs.mjs');
    runTsc(root, ['-b', 'packages/cli', 'apps/desktop/shared']);
    runTsc(root, ['-p', 'acceptance/tsconfig.json']);
    return;
  }
  const uiIndex = path.join(root, 'apps', 'desktop', 'ui', 'out', 'index.html');
  const mainBundle = path.join(root, 'apps', 'desktop', 'dist', 'appassets.js');
  if (!fs.existsSync(uiIndex) || !fs.existsSync(mainBundle)) {
    throw new Error('desktop build missing; run "npm run build" first');
  }
  runTsc(root, ['-p', 'acceptance/tsconfig.json']);
  const desktopOut = path.join(root, 'out', 'acceptance', 'desktop');
  fs.rmSync(desktopOut, { recursive: true, force: true });
  fs.mkdirSync(path.join(desktopOut, 'diagnostics'), { recursive: true });
}

function defaultRunNode(root, scriptRelativePath) {
  execOrThrow(process.execPath, [path.join(root, scriptRelativePath)], {
    cwd: root,
    stdio: 'inherit',
  });
}

function defaultRunTsc(root, args) {
  execOrThrow(process.execPath, [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), ...args], {
    cwd: root,
    stdio: 'inherit',
  });
}

export async function runAcceptance(argv, deps = {}) {
  const {
    root = ROOT,
    log = console.error,
    runTsc = defaultRunTsc,
    runNode = defaultRunNode,
    cucumber = { loadConfiguration, loadSources, runCucumber },
  } = deps;

  let options;
  try {
    options = parseAcceptanceArgs(argv);
  } catch (cause) {
    log(`${ERROR_PREFIX}${errorMessage(cause)}`);
    return 1;
  }

  try {
    prepareSuite(options.suite, root, runTsc, runNode);
  } catch (cause) {
    log(`${ERROR_PREFIX}${errorMessage(cause)}`);
    return 1;
  }

  const featurePaths = [];
  for (const featureTarget of options.features) {
    const resolvedFeatures = path.resolve(root, featureTarget);
    if (!fs.existsSync(resolvedFeatures)) {
      log(`${ERROR_PREFIX}acceptance feature path not found: ${featureTarget}`);
      return 1;
    }
    const stat = fs.statSync(resolvedFeatures);
    featurePaths.push(
      stat.isDirectory() ? `${toPosixGlob(resolvedFeatures)}/**/*.feature` : toPosixGlob(resolvedFeatures),
    );
  }
  const supportImport = `${toPosixGlob(path.join(root, 'out', 'acceptance-build', options.suite))}/**/*.js`;

  const formats =
    options.suite === 'desktop'
      ? [
          'progress',
          `json:${JSON.stringify(toPosixGlob(path.join(root, 'out', 'acceptance', 'desktop', 'report.json')))}`,
          `html:${JSON.stringify(toPosixGlob(path.join(root, 'out', 'acceptance', 'desktop', 'report.html')))}`,
        ]
      : ['progress'];

  try {
    const { runConfiguration } = await cucumber.loadConfiguration(
      {
        file: false,
        provided: {
          paths: featurePaths,
          import: [supportImport],
          strict: true,
          format: formats,
        },
      },
      { cwd: root },
    );

    const sources = await cucumber.loadSources(runConfiguration.sources, { cwd: root });
    if (sources.errors.length > 0) {
      const first = sources.errors[0];
      log(`${ERROR_PREFIX}failed to parse feature ${first.uri}:${first.location.line}: ${first.message}`);
      return 1;
    }
    if (sources.plan.length === 0) {
      log(`${ERROR_PREFIX}no acceptance scenarios found in ${options.features.join(', ')}`);
      return 1;
    }

    const result = await cucumber.runCucumber(runConfiguration, { cwd: root });
    return result.success ? 0 : 1;
  } catch (cause) {
    log(`${ERROR_PREFIX}${errorMessage(cause)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runAcceptance(process.argv.slice(2));
}
