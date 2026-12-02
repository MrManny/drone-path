import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanupTmpDirs, tmpDir } from './fixtures/core.js';
import { parseAcceptanceArgs, runAcceptance } from '../scripts/run-acceptance.mjs';

afterEach(cleanupTmpDirs);

describe('parseAcceptanceArgs', () => {
  it.for([
    { argv: ['archive'], want: { suite: 'archive', featuresDir: path.join('specs', 'archive') } },
    { argv: ['desktop', '--features', '.scratch/draft'], want: { suite: 'desktop', featuresDir: '.scratch/draft' } },
    { argv: ['archive', '--features=custom/specs'], want: { suite: 'archive', featuresDir: 'custom/specs' } },
  ])('parses valid arguments %j', ({ argv, want }) => {
    expect(parseAcceptanceArgs(argv)).toEqual(want);
  });

  it.for([
    { name: 'missing suite', argv: [] },
    { name: 'unknown suite', argv: ['cli'] },
    { name: 'missing --features value', argv: ['archive', '--features'] },
    { name: 'unknown flag', argv: ['archive', '--bogus'] },
    { name: 'extra positional', argv: ['archive', 'extra'] },
  ])('rejects $name', ({ argv }) => {
    expect(() => parseAcceptanceArgs(argv)).toThrow();
  });
});

describe('runAcceptance', () => {
  it('fails when desktop build artifacts are missing', async () => {
    const root = tmpDir();
    const lines: string[] = [];
    const code = await runAcceptance(['desktop'], {
      root,
      log: (line: string) => lines.push(line),
      runTsc: vi.fn(),
    });
    expect(code).toBe(1);
    expect(lines).toEqual(['[drone-path] ERROR: desktop build missing; run "npm run build" first']);
  });

  it('fails when feature directory does not exist', async () => {
    const root = tmpDir();
    const lines: string[] = [];
    const runTsc = vi.fn();
    const code = await runAcceptance(['archive'], {
      root,
      log: (line: string) => lines.push(line),
      runTsc,
    });
    expect(runTsc.mock.calls).toEqual([
      [root, ['-b', 'packages/cli']],
      [root, ['-p', 'acceptance/tsconfig.json']],
    ]);
    expect(code).toBe(1);
    expect(lines).toEqual([`[drone-path] ERROR: acceptance feature path not found: ${path.join('specs', 'archive')}`]);
  });

  it('fails closed when zero scenarios are discovered', async () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, 'specs', 'archive'), { recursive: true });
    const lines: string[] = [];
    const runCucumber = vi.fn();
    const code = await runAcceptance(['archive'], {
      root,
      log: (line: string) => lines.push(line),
      runTsc: vi.fn(),
      cucumber: {
        loadConfiguration: async () => ({
          runConfiguration: { sources: {} },
        }),
        loadSources: async () => ({ plan: [], errors: [] }),
        runCucumber,
      },
    });
    expect(code).toBe(1);
    expect(runCucumber).not.toHaveBeenCalled();
    expect(lines).toEqual([`[drone-path] ERROR: no acceptance scenarios found in ${path.join('specs', 'archive')}`]);
  });

  it('returns 0 when scenarios exist and Cucumber passes, and 1 when strict run fails', async () => {
    const root = tmpDir();
    const featureDir = path.join(root, 'specs', 'archive');
    fs.mkdirSync(featureDir, { recursive: true });
    const fakeCucumber = (success: boolean) => ({
      loadConfiguration: async () => ({
        runConfiguration: { sources: {} },
      }),
      loadSources: async () => ({
        plan: [{ name: 'Scenario 1', uri: 'specs/archive/a.feature', location: { line: 1 } }],
        errors: [],
      }),
      runCucumber: async () => ({ success }),
    });

    expect(
      await runAcceptance(['archive'], {
        root,
        log: () => {},
        runTsc: vi.fn(),
        cucumber: fakeCucumber(true),
      }),
    ).toBe(0);

    expect(
      await runAcceptance(['archive'], {
        root,
        log: () => {},
        runTsc: vi.fn(),
        cucumber: fakeCucumber(false),
      }),
    ).toBe(1);
  });
});
