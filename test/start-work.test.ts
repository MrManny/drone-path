import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runStartWork } from '../scripts/start-work.mjs';

const execOrThrow = vi.hoisted(() => vi.fn<(command: string, args: string[]) => string>());
vi.mock('../scripts/lib/exec.mjs', () => ({ execOrThrow }));

beforeEach(() => {
  execOrThrow.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('assigns the issue and creates the branch without project calls', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  execOrThrow.mockReturnValue('');

  expect(runStartWork(['chore/622-retire-github-project'])).toBe(0);
  expect(execOrThrow.mock.calls).toEqual([
    ['gh', ['issue', 'edit', '622', '--add-assignee', '@me']],
    ['git', ['switch', '-c', 'chore/622-retire-github-project']],
  ]);
  expect(log.mock.calls).toEqual([
    ['Assigned issue 622'],
    ['Creating branch `chore/622-retire-github-project`'],
  ]);
});

describe.for([
  { name: 'missing branch', argv: [] },
  { name: 'branch without issue number', argv: ['main'] },
  { name: 'branch without slug separator', argv: ['fix/42'] },
])('rejects invalid usage: $name', ({ argv }) => {
  it('returns 1 with usage message', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(runStartWork(argv)).toBe(1);
    expect(execOrThrow).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(
      '[drone-path] ERROR: usage: node scripts/start-work.mjs <branch> with branch <type>/<issue-number>-<slug>',
    );
  });
});

it('returns 1 when gh or git fails', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  execOrThrow.mockImplementation(() => {
    throw new Error('gh exited with status 1: not found');
  });

  expect(runStartWork(['fix/42-example'])).toBe(1);
  expect(error).toHaveBeenCalledWith('[drone-path] ERROR: gh exited with status 1: not found');
});
