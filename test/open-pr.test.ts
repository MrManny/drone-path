import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { runOpenPr } from '../scripts/open-pr.mjs';
import { cleanupTmpDirs, tmpDir } from './fixtures/core.js';

const exec = vi.hoisted(() => vi.fn<(command: string, args: string[], options?: object) => { status: number }>());
const execOrThrow = vi.hoisted(() => vi.fn<(command: string, args: string[], options?: object) => string>());
const listChangedFiles = vi.hoisted(() => vi.fn<(base: string, head: string) => string[]>());

vi.mock('../scripts/lib/exec.mjs', () => ({ exec, execOrThrow }));
vi.mock('../scripts/check-changeset.mjs', () => ({ listChangedFiles }));

beforeEach(() => {
  exec.mockReset();
  execOrThrow.mockReset();
  listChangedFiles.mockReset();
  listChangedFiles.mockReturnValue([]);
});
afterEach(() => {
  cleanupTmpDirs();
  vi.restoreAllMocks();
});

function writeBody(content: string): string {
  const bodyPath = path.join(tmpDir(), 'pr-body.md');
  writeFileSync(bodyPath, content, 'utf8');
  return bodyPath;
}

it('creates and assigns the PR with issue labels and no project calls', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const bodyPath = writeBody('Summary\n\nCloses #622\n');
  exec.mockReturnValue({ status: 0 });
  execOrThrow
    .mockReturnValueOnce(JSON.stringify({ labels: [{ name: 'maintenance' }] }))
    .mockReturnValue('');

  expect(runOpenPr(['chore: retire project', bodyPath])).toBe(0);
  expect(exec).toHaveBeenCalledTimes(1);
  expect(execOrThrow.mock.calls).toEqual([
    ['gh', ['issue', 'view', '622', '--json', 'labels']],
    [
      'gh',
      ['pr', 'create', '--title', 'chore: retire project', '--body-file', bodyPath, '--base', 'main', '--label', 'maintenance'],
      { stdio: 'inherit' },
    ],
    ['gh', ['pr', 'edit', '--add-assignee', '@me']],
  ]);
  expect(log).toHaveBeenCalledExactlyOnceWith('Assigned PR to @me');
});

it('keeps PR creation successful when PR assignment fails', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const bodyPath = writeBody('No issue reference\n');
  exec.mockReturnValue({ status: 0 });
  execOrThrow
    .mockReturnValueOnce('')
    .mockImplementationOnce(() => {
      throw new Error('gh exited with status 1: forbidden');
    });

  expect(runOpenPr(['docs: update manual', bodyPath, 'develop'])).toBe(0);
  expect(execOrThrow).toHaveBeenNthCalledWith(
    1,
    'gh',
    ['pr', 'create', '--title', 'docs: update manual', '--body-file', bodyPath, '--base', 'develop'],
    { stdio: 'inherit' },
  );
  expect(error).toHaveBeenCalledExactlyOnceWith('PR assignee could not be set: gh exited with status 1: forbidden');
});

it('returns 1 when required arguments are missing', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});

  expect(runOpenPr(['chore: only title'])).toBe(1);
  expect(exec).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith('[drone-path] ERROR: usage: node scripts/open-pr.mjs <title> <body_path> [base]');
});

it('fails fast before safe-push when a feat PR lacks a changeset', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const bodyPath = writeBody('Closes #622\n');

  expect(runOpenPr(['feat: add feature', bodyPath])).toBe(1);
  expect(exec).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(1);
});

it('stops without opening a PR when safe-push fails', () => {
  const bodyPath = writeBody('Closes #622\n');
  exec.mockReturnValue({ status: 1 });

  expect(runOpenPr(['chore: tidy', bodyPath])).toBe(1);
  expect(execOrThrow).not.toHaveBeenCalled();
});
