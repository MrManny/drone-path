import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanupTmpDirs, tmpDir } from './fixtures/core.js';
import { parseAcceptanceArgs, runAcceptance } from '../scripts/run-acceptance.mjs';

afterEach(cleanupTmpDirs);

describe('parseAcceptanceArgs', () => {
  it.for([
    { argv: ['archive'], want: { suite: 'archive', features: [path.join('specs', 'archive')] } },
    { argv: ['desktop', '--features', '.scratch/draft'], want: { suite: 'desktop', features: ['.scratch/draft'] } },
    { argv: ['archive', '--features=custom/specs'], want: { suite: 'archive', features: ['custom/specs'] } },
    {
      argv: ['desktop', '--features', 'specs/desktop/a.feature', '--features=specs/desktop/b.feature'],
      want: { suite: 'desktop', features: ['specs/desktop/a.feature', 'specs/desktop/b.feature'] },
    },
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
      runNode: vi.fn(),
    });
    expect(code).toBe(1);
    expect(lines).toEqual(['[drone-path] ERROR: desktop build missing; run "npm run build" first']);
  });

  it('fails when feature directory does not exist', async () => {
    const root = tmpDir();
    const lines: string[] = [];
    const runTsc = vi.fn();
    const runNode = vi.fn();
    const code = await runAcceptance(['archive'], {
      root,
      log: (line: string) => lines.push(line),
      runTsc,
      runNode,
    });
    expect(runNode.mock.calls).toEqual([[root, 'apps/desktop/scripts/build-desktop-catalogs.mjs']]);
    expect(runTsc.mock.calls).toEqual([
      [root, ['-b', 'packages/cli', 'apps/desktop/shared']],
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
      runNode: vi.fn(),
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

  it('fails when any of multiple feature paths does not exist', async () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, 'specs', 'archive'), { recursive: true });
    const lines: string[] = [];
    const code = await runAcceptance(
      ['archive', '--features', 'specs/archive', '--features', 'specs/missing.feature'],
      {
        root,
        log: (line: string) => lines.push(line),
        runTsc: vi.fn(),
        runNode: vi.fn(),
      },
    );
    expect(code).toBe(1);
    expect(lines).toEqual(['[drone-path] ERROR: acceptance feature path not found: specs/missing.feature']);
  });

  it('passes multiple feature paths to Cucumber', async () => {
    const root = tmpDir();
    const dir = path.join(root, 'specs', 'archive');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.feature'), 'Feature: A\n');
    fs.writeFileSync(path.join(dir, 'b.feature'), 'Feature: B\n');
    const loadConfiguration = vi.fn(async () => ({
      runConfiguration: { sources: {} },
    }));
    const code = await runAcceptance(
      ['archive', '--features', 'specs/archive/a.feature', '--features', 'specs/archive/b.feature'],
      {
        root,
        log: () => {},
        runTsc: vi.fn(),
        runNode: vi.fn(),
        cucumber: {
          loadConfiguration,
          loadSources: async () => ({
            plan: [{ name: 'Scenario 1', uri: 'specs/archive/a.feature', location: { line: 1 } }],
            errors: [],
          }),
          runCucumber: async () => ({ success: true }),
        },
      },
    );
    expect(code).toBe(0);
    expect(loadConfiguration).toHaveBeenCalledWith(
      expect.objectContaining({
        provided: expect.objectContaining({
          paths: [
            path.resolve(root, 'specs/archive/a.feature').replace(/\\/g, '/'),
            path.resolve(root, 'specs/archive/b.feature').replace(/\\/g, '/'),
          ],
        }),
      }),
      { cwd: root },
    );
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
        runNode: vi.fn(),
        cucumber: fakeCucumber(true),
      }),
    ).toBe(0);

    expect(
      await runAcceptance(['archive'], {
        root,
        log: () => {},
        runTsc: vi.fn(),
        runNode: vi.fn(),
        cucumber: fakeCucumber(false),
      }),
    ).toBe(1);
  });
});
