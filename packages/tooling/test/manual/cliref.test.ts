import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { CONFIG_OPTIONS } from 'drone-path-engine/config';
import { generateCliReference } from '../../src/manual/cliref.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

describe('generateCliReference', () => {
  const text = generateCliReference();

  it.for(CONFIG_OPTIONS.map((row) => row.key))('covers the %s option', (key) => {
    expect(text).toContain(`| \`${key}\` |`);
  });

  it('covers the config-file flag outside the vocabulary', () => {
    expect(text).toContain('`--config <path>`');
  });

  it('covers the deprecated --telemetry-json alias and its status', () => {
    expect(text).toContain('| `telemetryJson` | `--telemetry-json <file>` | — |');
    expect(text).toContain('deprecated alias of --track-out &lt;file&gt;.json');
  });

  it('escapes angle brackets so GitHub renders the help text', () => {
    expect(text).toContain('&lt;basename&gt;');
  });

  it('marks empty defaults and boolean defaults', () => {
    expect(text).toContain('| `ffmpeg` | `--ffmpeg <path>` | — |');
    expect(text).toContain('| `quiet` | `-q, --quiet` | off |');
  });

  it('lists enum choices', () => {
    expect(text).toContain('(choices: satellite, topo)');
    expect(text).toContain('(choices: h264, h265)');
  });

  it('omits retired options', () => {
    expect(text).not.toContain('--capture');
    expect(text).not.toContain('--browser');
  });

  it('is deterministic', () => {
    expect(generateCliReference()).toBe(text);
  });

  it('documents frame extraction and links to the full option list', () => {
    expect(text).toContain('drone-path extract-frame <video> --at <specs> [options]');
    expect(text).toContain('`--sharpness`');
    expect(text).toContain('[Extract keyframes](cli.md#extract-keyframes)');
  });
});

describe('the checked-in CLI reference', () => {
  it.each(['de', 'es'] as const)('keeps the %s reference current', (locale) => {
    const file = path.join(root, 'docs', 'user', locale, 'cli-reference.md');
    expect(fs.readFileSync(file, 'utf8')).toBe(generateCliReference(locale));
  });

  it('matches the generator; run "npm run docs:reference" after changing the engine option vocabulary', () => {
    const checkedIn = fs.readFileSync(path.join(root, 'docs', 'user', 'cli-reference.md'), 'utf8');
    expect(
      checkedIn,
      'docs/user/cli-reference.md is stale; run "npm run docs:reference" and commit the result',
    ).toBe(generateCliReference());
  });
});
