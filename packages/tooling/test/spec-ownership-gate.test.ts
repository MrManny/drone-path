import { describe, expect, it } from 'vitest';

import {
  evaluateSpecOwnershipGate,
  extractSpecSanctionSha,
  findProtectedSpecPaths,
  isProtectedSpecPath,
} from '../src/spec-ownership-gate.js';
import type { PullRequestComment, PullRequestReview } from '../src/spec-ownership-gate.js';

const HEAD_SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const OLD_SHA = '1111111111111111111111111111111111111111';

function review(overrides: Partial<PullRequestReview> = {}): PullRequestReview {
  return {
    id: 1,
    state: 'APPROVED',
    body: `Spec-Sanction: ${HEAD_SHA.slice(0, 7)}`,
    commitId: HEAD_SHA,
    submittedAt: '2026-12-01T10:00:00Z',
    user: { login: 'MrManny', type: 'User' },
    ...overrides,
  };
}

function comment(overrides: Partial<PullRequestComment> = {}): PullRequestComment {
  return {
    id: 1,
    body: `Spec-Sanction: ${HEAD_SHA}`,
    createdAt: '2026-12-01T10:00:00Z',
    user: { login: 'MrManny', type: 'User' },
    ...overrides,
  };
}

describe('isProtectedSpecPath', () => {
  it.for([
    { path: 'specs/archive/near.feature', want: true },
    { path: 'specs/desktop/open-from-map.feature', want: true },
    { path: 'specs/README.md', want: true },
    { path: 'specs\\desktop\\criteria.md', want: true },
    { path: './specs/criteria.md', want: true },
    { path: 'packages/archive/test/near.feature', want: true },
    { path: 'root.FEATURE', want: true },
    { path: 'acceptance/archive/steps.ts', want: false },
    { path: 'packages/archive/src/query.ts', want: false },
    { path: 'docs/user/archive.md', want: false },
  ])('$path -> $want', ({ path, want }) => {
    expect(isProtectedSpecPath(path)).toBe(want);
  });

  it('filters protected paths from a mixed change list', () => {
    expect(
      findProtectedSpecPaths([
        'acceptance/archive/steps.ts',
        'specs/archive/near.feature',
        'packages/cli/src/cli.ts',
        'other/stray.feature',
      ]),
    ).toEqual(['specs/archive/near.feature', 'other/stray.feature']);
  });
});

describe('extractSpecSanctionSha', () => {
  it.for([
    { name: 'short sha', body: 'Looks good\nSpec-Sanction: abcdef1', want: 'abcdef1' },
    { name: 'full sha with CRLF', body: 'Reviewed.\r\nSpec-Sanction: ABCDEF1234567890ABCDEF1234567890ABCDEF12\r\n', want: HEAD_SHA },
    { name: 'case-insensitive key', body: 'spec-sanction:   abcdef1  ', want: 'abcdef1' },
    { name: 'missing marker', body: 'LGTM', want: null },
    { name: 'inline mention is ignored', body: 'Remember to add Spec-Sanction: abcdef1', want: null },
    { name: 'too short sha', body: 'Spec-Sanction: abc123', want: null },
    { name: 'null body', body: null, want: null },
  ])('$name', ({ body, want }) => {
    expect(extractSpecSanctionSha(body)).toBe(want);
  });
});

describe('evaluateSpecOwnershipGate', () => {
  it('passes immediately when no protected specification paths changed', () => {
    expect(
      evaluateSpecOwnershipGate({
        changedPaths: ['acceptance/archive/steps.ts', 'scripts/run-acceptance.mjs'],
        headSha: HEAD_SHA,
        prAuthorLogin: 'contributor',
        reviews: [],
      }),
    ).toEqual({ ok: true, note: 'spec-ownership: no protected specification paths changed' });
  });

  it('passes on an APPROVED review by a designated maintainer with matching Spec-Sanction on HEAD', () => {
    const outcome = evaluateSpecOwnershipGate({
      changedPaths: ['specs/archive/near.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin: 'contributor',
      reviews: [review()],
    });
    expect(outcome).toEqual({
      ok: true,
      note: 'spec-ownership: sanctioned for abcdef1 by @MrManny (1 protected path(s))',
    });
  });

  it('allows COMMENTED with matching Spec-Sanction when the PR author is the designated maintainer', () => {
    const outcome = evaluateSpecOwnershipGate({
      changedPaths: ['specs/desktop/map.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin: 'MrManny',
      reviews: [review({ state: 'COMMENTED', body: `Spec-Sanction: ${HEAD_SHA}` })],
    });
    expect(outcome.ok).toBe(true);
  });

  it.for([
    { author: 'MrManny', commenter: { login: 'MrManny', type: 'User' }, ok: true },
    { author: 'contributor', commenter: { login: 'MrManny', type: 'User' }, ok: true },
    { author: 'contributor', commenter: { login: 'contributor', type: 'User' }, ok: false },
    { author: 'MrManny', commenter: { login: 'MrManny', type: 'Bot' }, ok: false },
  ])('qualifies a comment by $commenter on a PR by $author: $ok', ({ author, commenter, ok }) => {
    expect(evaluateSpecOwnershipGate({
      changedPaths: ['specs/archive/near.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin: author,
      reviews: [],
      comments: [comment({ user: commenter })],
    }).ok).toBe(ok);
  });

  it.for([true, false])('requires Git to resolve an abbreviated comment sanction: %s', (resolved) => {
    const prefix = HEAD_SHA.slice(0, 7);
    expect(evaluateSpecOwnershipGate({
      changedPaths: ['specs/archive/near.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin: 'MrManny',
      reviews: [],
      comments: [comment({ body: `Spec-Sanction: ${prefix}` })],
      changedPathsSinceSanction: resolved ? new Map([[prefix, []]]) : new Map(),
    }).ok).toBe(resolved);
  });

  it.for([
    { name: 'descendant with implementation changes', paths: ['acceptance/archive/steps.ts'], ok: true },
    { name: 'descendant with a feature edit', paths: ['other/near.feature'], ok: false },
    { name: 'descendant with a protected companion edit', paths: ['specs/README.md'], ok: false },
    { name: 'non-ancestor or unavailable commit', paths: undefined, ok: false },
  ])('checks review and comment sanctions on a $name', ({ paths, ok }) => {
    const marker = `Spec-Sanction: ${OLD_SHA.slice(0, 7)}`;
    const input = {
      changedPaths: ['specs/archive/near.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin: 'contributor',
      changedPathsSinceSanction: paths === undefined ? new Map() : new Map([
        [OLD_SHA, paths],
        [OLD_SHA.slice(0, 7), paths],
      ]),
    };
    expect(evaluateSpecOwnershipGate({
      ...input,
      reviews: [review({ commitId: OLD_SHA, body: marker })],
    }).ok).toBe(ok);
    expect(evaluateSpecOwnershipGate({
      ...input,
      reviews: [],
      comments: [comment({ body: marker })],
    }).ok).toBe(ok);
  });

  it('revokes a comment sanction on a later changes-requested review', () => {
    expect(evaluateSpecOwnershipGate({
      changedPaths: ['specs/archive/near.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin: 'contributor',
      reviews: [review({ state: 'CHANGES_REQUESTED', submittedAt: '2026-12-01T10:05:00Z' })],
      comments: [comment()],
    }).ok).toBe(false);
  });

  it.for([
    {
      name: 'empty reviews',
      prAuthorLogin: 'contributor',
      reviews: [],
    },
    {
      name: 'bot approval even with marker',
      prAuthorLogin: 'contributor',
      reviews: [review({ user: { login: 'copilot-pull-request-reviewer', type: 'Bot' } })],
    },
    {
      name: 'bot login suffix even with User type',
      prAuthorLogin: 'contributor',
      reviews: [review({ user: { login: 'dependabot[bot]', type: 'User' } })],
    },
    {
      name: 'non-maintainer human approval with marker',
      prAuthorLogin: 'contributor',
      reviews: [review({ user: { login: 'someone-else', type: 'User' } })],
    },
    {
      name: 'generic maintainer approval without Spec-Sanction marker',
      prAuthorLogin: 'contributor',
      reviews: [review({ body: 'LGTM!' })],
    },
    {
      name: 'maintainer review from an earlier commit',
      prAuthorLogin: 'contributor',
      reviews: [review({ commitId: OLD_SHA, body: `Spec-Sanction: ${OLD_SHA.slice(0, 7)}` })],
    },
    {
      name: 'maintainer review on HEAD whose marker names a different SHA',
      prAuthorLogin: 'contributor',
      reviews: [review({ body: `Spec-Sanction: ${OLD_SHA.slice(0, 7)}` })],
    },
    {
      name: 'COMMENTED review by maintainer on another author PR (requires APPROVED)',
      prAuthorLogin: 'contributor',
      reviews: [review({ state: 'COMMENTED' })],
    },
    {
      name: 'dismissed maintainer approval',
      prAuthorLogin: 'contributor',
      reviews: [review({ state: 'DISMISSED' })],
    },
    {
      name: 'sanction superseded by later CHANGES_REQUESTED',
      prAuthorLogin: 'contributor',
      reviews: [
        review({ id: 1, submittedAt: '2026-12-01T10:00:00Z' }),
        review({ id: 2, state: 'CHANGES_REQUESTED', body: 'Need phrasing tweak', submittedAt: '2026-12-01T10:05:00Z' }),
      ],
    },
  ])('rejects $name', ({ prAuthorLogin, reviews }) => {
    const outcome = evaluateSpecOwnershipGate({
      changedPaths: ['specs/archive/near.feature'],
      headSha: HEAD_SHA,
      prAuthorLogin,
      reviews,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toContain('specs/archive/near.feature');
      expect(outcome.error).toContain('Spec-Sanction: abcdef1');
    }
  });

  it('passes when a new sanction on HEAD is submitted after an earlier CHANGES_REQUESTED', () => {
    const outcome = evaluateSpecOwnershipGate({
      changedPaths: ['specs/README.md'],
      headSha: HEAD_SHA,
      prAuthorLogin: 'contributor',
      reviews: [
        review({ id: 1, state: 'CHANGES_REQUESTED', commitId: OLD_SHA, body: 'Fix typo', submittedAt: '2026-12-01T10:00:00Z' }),
        review({ id: 2, state: 'APPROVED', commitId: HEAD_SHA, submittedAt: '2026-12-01T10:10:00Z' }),
      ],
    });
    expect(outcome.ok).toBe(true);
  });

  it('rejects invalid headSha values when protected paths changed', () => {
    const outcome = evaluateSpecOwnershipGate({
      changedPaths: ['specs/archive/near.feature'],
      headSha: 'not-a-sha',
      prAuthorLogin: 'MrManny',
      reviews: [],
    });
    expect(outcome).toEqual({
      ok: false,
      error: "invalid PR head SHA 'not-a-sha' while verifying protected specification paths",
    });
  });
});
