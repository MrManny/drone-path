import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  fetchPullRequestComments,
  fetchPullRequestReviews,
  findOpenPullRequestsForHead,
  listPathsSinceSanction,
  postCommitStatus,
  reportSpecOwnership,
  runSpecOwnershipCheck,
} from '../scripts/check-spec-ownership.mjs';
import type { PullRequestReview } from '../packages/tooling/src/spec-ownership-gate.js';
import { cleanupTmpDirs, tmpDir } from './fixtures/core.js';

const HEAD_SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const FULL_ENV = {
  BASE_SHA: 'base000',
  HEAD_SHA,
  PR_NUMBER: '491',
  PR_AUTHOR: 'MrManny',
  GITHUB_REPOSITORY: 'MrManny/drone-path',
  GITHUB_TOKEN: 'token-value',
};

function makeReview(overrides: Partial<PullRequestReview> = {}): PullRequestReview {
  return {
    id: 1,
    state: 'COMMENTED',
    body: `Spec-Sanction: ${HEAD_SHA.slice(0, 7)}`,
    commitId: HEAD_SHA,
    submittedAt: '2026-12-01T10:00:00Z',
    user: { login: 'MrManny', type: 'User' },
    ...overrides,
  };
}

afterEach(cleanupTmpDirs);

it('fails when required environment variables are missing', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck({}, { log: (line: string) => lines.push(line) });
  expect(code).toBe(1);
  expect(lines).toEqual([
    '[drone-path] ERROR: BASE_SHA, HEAD_SHA, PR_NUMBER, PR_AUTHOR and GITHUB_REPOSITORY must be set',
  ]);
});

it('skips fetching PR reviews when no protected paths changed', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(
    { ...FULL_ENV, GITHUB_TOKEN: '' },
    {
      listChanged: () => ['acceptance/archive/steps.ts'],
      fetchReviews: async () => {
        throw new Error('must not be called');
      },
      fetchComments: async () => {
        throw new Error('must not be called');
      },
      log: (line: string) => lines.push(line),
    },
  );
  expect(code).toBe(0);
  expect(lines).toEqual(['spec-ownership: no protected specification paths changed']);
});

it('fails when protected paths changed without GITHUB_TOKEN', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(
    { ...FULL_ENV, GITHUB_TOKEN: '' },
    {
      listChanged: () => ['specs/archive/near.feature'],
      log: (line: string) => lines.push(line),
    },
  );
  expect(code).toBe(1);
  expect(lines).toEqual([
    '[drone-path] ERROR: GITHUB_TOKEN must be set to verify specification ownership sanctions',
  ]);
});

it('passes when protected paths changed and a qualifying review exists', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(FULL_ENV, {
    listChanged: () => ['specs/archive/near.feature'],
    fetchReviews: async () => [makeReview()],
    fetchComments: async () => [],
    log: (line: string) => lines.push(line),
  });
  expect(code).toBe(0);
  expect(lines).toEqual(['spec-ownership: sanctioned for abcdef1 by @MrManny (1 protected path(s))']);
});

it('reports git diff failures', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(FULL_ENV, {
    listChanged: () => {
      throw new Error('bad revision');
    },
    log: (line: string) => lines.push(line),
  });
  expect(code).toBe(1);
  expect(lines).toEqual(['[drone-path] ERROR: could not list changed files: bad revision']);
});

it('reports GitHub API failures', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(FULL_ENV, {
    listChanged: () => ['specs/desktop/map.feature'],
    fetchReviews: async () => {
      throw new Error('GitHub API 503 while reading PR #491 reviews');
    },
    log: (line: string) => lines.push(line),
  });
  expect(code).toBe(1);
  expect(lines).toEqual([
    '[drone-path] ERROR: could not fetch pull request reviews: GitHub API 503 while reading PR #491 reviews',
  ]);
});

it('fails closed if PR conversation comments cannot be fetched', async () => {
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(FULL_ENV, {
    listChanged: () => ['specs/desktop/map.feature'],
    fetchReviews: async () => [],
    fetchComments: async () => { throw new Error('GitHub API 503 while reading PR #491 comments'); },
    log: (line: string) => lines.push(line),
  });
  expect(code).toBe(1);
  expect(lines).toEqual([
    '[drone-path] ERROR: could not fetch pull request comments: GitHub API 503 while reading PR #491 comments',
  ]);
});

it('paginates PR reviews and normalizes GitHub API fields', async () => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    state: 'COMMENTED',
    body: 'note',
    commit_id: '0000000',
    submitted_at: '2026-12-01T09:00:00Z',
    user: { login: 'reviewer', type: 'User' },
  }));
  const secondPage = [
    {
      id: 101,
      state: 'APPROVED',
      body: `Spec-Sanction: ${HEAD_SHA.slice(0, 7)}`,
      commit_id: HEAD_SHA,
      submitted_at: '2026-12-01T10:00:00Z',
      user: { login: 'MrManny', type: 'User' },
    },
  ];
  const calls: string[] = [];
  const reviews = await fetchPullRequestReviews({
    repository: 'MrManny/drone-path',
    prNumber: '491',
    token: 'secret',
    fetchFn: (async (url: string) => {
      calls.push(url);
      const page = new URL(url).searchParams.get('page');
      const body = page === '1' ? firstPage : secondPage;
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof globalThis.fetch,
  });

  expect(calls).toHaveLength(2);
  expect(reviews).toHaveLength(101);
  expect(reviews[100]).toEqual({
    id: 101,
    state: 'APPROVED',
    body: `Spec-Sanction: ${HEAD_SHA.slice(0, 7)}`,
    commitId: HEAD_SHA,
    submittedAt: '2026-12-01T10:00:00Z',
    user: { login: 'MrManny', type: 'User' },
  });
});

it('paginates PR conversation comments from the issue endpoint', async () => {
  const item = {
    id: 101,
    body: `Spec-Sanction: ${HEAD_SHA}`,
    created_at: '2026-12-01T10:00:00Z',
    user: { login: 'MrManny', type: 'User' },
  };
  const calls: string[] = [];
  const comments = await fetchPullRequestComments({
    repository: 'MrManny/drone-path',
    prNumber: '491',
    token: 'secret',
    fetchFn: (async (url: string) => {
      calls.push(url);
      const body = calls.length === 1 ? Array.from({ length: 100 }, () => ({})) : [item];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof globalThis.fetch,
  });

  expect(calls).toEqual([1, 2].map((page) =>
    `https://api.github.com/repos/MrManny/drone-path/issues/491/comments?per_page=100&page=${page}`));
  expect(comments.at(-1)).toEqual({
    id: 101,
    body: item.body,
    createdAt: item.created_at,
    user: item.user,
  });
});

it('passes a comment sanction from an ancestor with only unprotected changes since', async () => {
  const ancestor = '1111111';
  const lines: string[] = [];
  const code = await runSpecOwnershipCheck(FULL_ENV, {
    listChanged: () => ['specs/archive/near.feature'],
    fetchReviews: async () => [],
    fetchComments: async () => [{
      id: 1,
      body: `Spec-Sanction: ${ancestor}`,
      createdAt: '2026-12-01T10:00:00Z',
      user: { login: 'MrManny', type: 'User' },
    }],
    listSinceSanction: (sanctionSha: string, headSha: string) => {
      expect([sanctionSha, headSha]).toEqual([ancestor, HEAD_SHA]);
      return ['acceptance/archive/steps.ts'];
    },
    log: (line: string) => lines.push(line),
  });
  expect(code).toBe(0);
  expect(lines).toEqual(['spec-ownership: sanctioned for abcdef1 by @MrManny (1 protected path(s))']);
});

it('lists all intervening Git paths, even after a feature edit is reverted', () => {
  const cwd = tmpDir();
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Spec test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args,
  ], { cwd, encoding: 'utf8' }).trim();
  const commit = (file: string, contents: string) => {
    writeFileSync(join(cwd, file), contents);
    git('add', file);
    git('commit', '-qm', 'fixture commit');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  const sanction = commit('example.feature', 'sanctioned spec\n');
  const implementation = commit('implementation.ts', 'export {};\n');
  const edit = commit('example.feature', 'edited spec\n');
  const revert = commit('example.feature', 'sanctioned spec\n');

  expect(new Set(listPathsSinceSanction(sanction.slice(0, 8), implementation, cwd)))
    .toEqual(new Set(['implementation.ts']));
  expect(listPathsSinceSanction(sanction, edit, cwd)).toContain('example.feature');
  expect(listPathsSinceSanction(sanction, revert, cwd)).toContain('example.feature');
  expect(listPathsSinceSanction(edit, implementation, cwd)).toBeNull();
});

it('entrypoint exits 1 when environment variables are missing', () => {
  const script = fileURLToPath(new URL('../scripts/check-spec-ownership.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { ...process.env, BASE_SHA: '', HEAD_SHA: '', PR_NUMBER: '', PR_AUTHOR: '', GITHUB_REPOSITORY: '' },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    '[drone-path] ERROR: BASE_SHA, HEAD_SHA, PR_NUMBER, PR_AUTHOR and GITHUB_REPOSITORY must be set',
  );
});

describe('reportSpecOwnership', () => {
  const RUN_ENV = {
    ...FULL_ENV,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_RUN_ID: '77',
  };
  const unsanctioned = {
    resolvePullRequests: async () => [],
    listChanged: () => ['specs/archive/near.feature'],
    fetchReviews: async () => [],
    fetchComments: async () => [],
  };

  it('posts a failing commit status on the PR head for unsanctioned spec changes', async () => {
    const posted: unknown[] = [];
    const fetched: string[] = [];
    const code = await reportSpecOwnership(RUN_ENV, {
      ...unsanctioned,
      fetchHead: (prNumber: string) => fetched.push(prNumber),
      postStatus: async (status: unknown) => {
        posted.push(status);
      },
      log: () => {},
    });
    expect(code).toBe(0);
    expect(fetched).toEqual(['491']);
    expect(posted).toEqual([expect.objectContaining({
      repository: 'MrManny/drone-path',
      sha: HEAD_SHA,
      state: 'failure',
      targetUrl: 'https://github.com/MrManny/drone-path/actions/runs/77',
      token: 'token-value',
    })]);
    const [{ description }] = posted as { description: string }[];
    expect(description).toMatch(/^protected specification paths changed \(specs\/archive\/near\.feature\)/);
    expect(description.length).toBeLessThanOrEqual(140);
  });

  it('re-evaluates a reviewed head from API pull request data and posts success', async () => {
    const posted: { sha: string; state: string; description: string }[] = [];
    const code = await reportSpecOwnership({
      GITHUB_REPOSITORY: 'MrManny/drone-path',
      GITHUB_TOKEN: 'token-value',
      REVIEWED_HEAD_SHA: HEAD_SHA,
    }, {
      resolvePullRequests: async ({ headSha }: { headSha: string }) => [{
        PR_NUMBER: '491', BASE_SHA: 'base000', HEAD_SHA: headSha, PR_AUTHOR: 'contributor',
      }],
      fetchHead: () => {},
      listChanged: () => ['specs/archive/near.feature'],
      fetchReviews: async () => [makeReview({ state: 'APPROVED' })],
      fetchComments: async () => [],
      postStatus: async (status: { sha: string; state: string; description: string }) => {
        posted.push(status);
      },
      log: () => {},
    });
    expect(code).toBe(0);
    expect(posted).toEqual([expect.objectContaining({
      sha: HEAD_SHA,
      state: 'success',
      description: 'sanctioned for abcdef1 by @MrManny (1 protected path(s))',
    })]);
  });

  it('posts nothing when no open pull request has the reviewed head', async () => {
    const lines: string[] = [];
    const code = await reportSpecOwnership({
      GITHUB_REPOSITORY: 'MrManny/drone-path',
      GITHUB_TOKEN: 'token-value',
      REVIEWED_HEAD_SHA: HEAD_SHA,
    }, {
      resolvePullRequests: async () => [],
      postStatus: async () => {
        throw new Error('must not be called');
      },
      log: (line: string) => lines.push(line),
    });
    expect(code).toBe(0);
    expect(lines).toEqual([`spec-ownership: no open pull request has head ${HEAD_SHA}`]);
  });

  it('posts a failing status when the PR head cannot be fetched', async () => {
    const posted: { state: string; description: string }[] = [];
    const code = await reportSpecOwnership(RUN_ENV, {
      ...unsanctioned,
      fetchHead: () => {
        throw new Error('git exited with status 128');
      },
      listChanged: () => {
        throw new Error('must not be called');
      },
      postStatus: async (status: { state: string; description: string }) => {
        posted.push(status);
      },
      log: () => {},
    });
    expect(code).toBe(0);
    expect(posted).toEqual([expect.objectContaining({
      state: 'failure',
      description: 'could not fetch PR #491 head commits: git exited with status 128',
    })]);
  });

  it('exits 1 when the status cannot be posted or the reviewed head cannot be resolved', async () => {
    const lines: string[] = [];
    expect(await reportSpecOwnership(RUN_ENV, {
      ...unsanctioned,
      fetchHead: () => {},
      postStatus: async () => {
        throw new Error('GitHub API 403');
      },
      log: (line: string) => lines.push(line),
    })).toBe(1);
    expect(lines.at(-1)).toBe('[drone-path] ERROR: could not post the Specification ownership status: GitHub API 403');

    expect(await reportSpecOwnership({
      GITHUB_REPOSITORY: 'MrManny/drone-path',
      GITHUB_TOKEN: 'token-value',
      REVIEWED_HEAD_SHA: HEAD_SHA,
    }, {
      resolvePullRequests: async () => {
        throw new Error('GitHub API 500 while reading open pull requests');
      },
      postStatus: async () => {},
      log: (line: string) => lines.push(line),
    })).toBe(1);
  });

  it('fails the shared head when another open pull request on it lacks a sanction', async () => {
    const posted: { sha: string; state: string; description: string }[] = [];
    const evaluated: string[] = [];
    const code = await reportSpecOwnership(RUN_ENV, {
      resolvePullRequests: async ({ headSha }: { headSha: string }) => [
        { PR_NUMBER: '491', BASE_SHA: 'base000', HEAD_SHA: headSha, PR_AUTHOR: 'contributor' },
        { PR_NUMBER: '492', BASE_SHA: 'base000', HEAD_SHA: headSha, PR_AUTHOR: 'contributor' },
      ],
      fetchHead: (prNumber: string) => evaluated.push(prNumber),
      listChanged: () => Array.from({ length: 8 }, (_, i) => `specs/archive/long-scenario-name-${i}.feature`),
      fetchReviews: async ({ prNumber }: { prNumber: string }) =>
        prNumber === '491' ? [makeReview({ state: 'APPROVED' })] : [],
      fetchComments: async () => [],
      postStatus: async (status: { sha: string; state: string; description: string }) => {
        posted.push(status);
      },
      log: () => {},
    });
    expect(code).toBe(0);
    expect(evaluated).toEqual(['491', '492']);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ sha: HEAD_SHA, state: 'failure' });
    expect(posted[0].description).toMatch(/^#492: protected specification paths changed/);
    expect(posted[0].description.length).toBeLessThanOrEqual(140);
  });

  it('posts a failing status when pull requests sharing the head cannot be listed', async () => {
    const posted: { sha: string; state: string; description: string }[] = [];
    const code = await reportSpecOwnership(RUN_ENV, {
      ...unsanctioned,
      resolvePullRequests: async () => {
        throw new Error('GitHub API 500');
      },
      fetchHead: () => {
        throw new Error('must not be called');
      },
      postStatus: async (status: { sha: string; state: string; description: string }) => {
        posted.push(status);
      },
      log: () => {},
    });
    expect(code).toBe(1);
    expect(posted).toEqual([expect.objectContaining({
      sha: HEAD_SHA,
      state: 'failure',
      description: `could not find pull requests for ${HEAD_SHA}: GitHub API 500`,
    })]);
  });
});

it('finds open pull requests whose head matches the reviewed commit across pages', async () => {
  const pull = (number: number, sha: string) => ({
    number,
    base: { sha: 'base000' },
    head: { sha },
    user: { login: 'contributor' },
  });
  const firstPage = Array.from({ length: 100 }, (_, index) => pull(index + 1, '0000000'));
  const calls: string[] = [];
  const pulls = await findOpenPullRequestsForHead({
    repository: 'MrManny/drone-path',
    headSha: HEAD_SHA.toUpperCase(),
    token: 'secret',
    fetchFn: (async (url: string) => {
      calls.push(url);
      const body = new URL(url).searchParams.get('page') === '1' ? firstPage : [pull(491, HEAD_SHA)];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof globalThis.fetch,
  });
  expect(calls).toEqual([1, 2].map((page) =>
    `https://api.github.com/repos/MrManny/drone-path/pulls?state=open&per_page=100&page=${page}`));
  expect(pulls).toEqual([{ PR_NUMBER: '491', BASE_SHA: 'base000', HEAD_SHA, PR_AUTHOR: 'contributor' }]);
});

it('posts the commit status under the gate context', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  await postCommitStatus({
    repository: 'MrManny/drone-path',
    sha: HEAD_SHA,
    state: 'failure',
    description: 'needs sanction',
    targetUrl: 'https://github.com/MrManny/drone-path/actions/runs/77',
    token: 'secret',
    fetchFn: (async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return new Response('{}', { status: 201 });
    }) as typeof globalThis.fetch,
  });
  expect(requests).toHaveLength(1);
  expect(requests[0].url).toBe(`https://api.github.com/repos/MrManny/drone-path/statuses/${HEAD_SHA}`);
  expect(requests[0].init.method).toBe('POST');
  expect(JSON.parse(requests[0].init.body as string)).toEqual({
    state: 'failure',
    context: 'Specification ownership',
    description: 'needs sanction',
    target_url: 'https://github.com/MrManny/drone-path/actions/runs/77',
  });
});
