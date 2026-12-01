import { pathToFileURL } from 'node:url';

import { ERROR_PREFIX, errorMessage } from '../packages/core/src/errors.ts';
import {
  evaluateSpecOwnershipGate,
  findProtectedSpecPaths,
} from '../packages/tooling/src/spec-ownership-gate.ts';
import { execOrThrow } from './lib/exec.mjs';

export function listAllChangedFiles(baseSha, headSha) {
  // --no-renames without --diff-filter ensures additions, edits, renames, and
  // deletions of protected specification paths all appear in the file list.
  const output = execOrThrow(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', `${baseSha}...${headSha}`],
  );
  return output.split('\0').filter(Boolean);
}

function normalizeReview(raw) {
  return {
    id: raw.id,
    state: raw.state,
    body: raw.body ?? null,
    commitId: raw.commit_id ?? null,
    submittedAt: raw.submitted_at ?? null,
    user: raw.user ? { login: raw.user.login, type: raw.user.type } : null,
  };
}

export async function fetchPullRequestReviews({
  repository,
  prNumber,
  token,
  fetchFn = globalThis.fetch,
}) {
  const reviews = [];
  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/repos/${repository}/pulls/${prNumber}/reviews?per_page=100&page=${page}`;
    const response = await fetchFn(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status} while reading PR #${prNumber} reviews`);
    }
    const pageItems = await response.json();
    if (!Array.isArray(pageItems)) {
      throw new Error('unexpected GitHub PR reviews response payload');
    }
    for (const item of pageItems) reviews.push(normalizeReview(item));
    if (pageItems.length < 100) break;
  }
  return reviews;
}

export async function runSpecOwnershipCheck(env, deps) {
  const {
    listChanged = listAllChangedFiles,
    fetchReviews = fetchPullRequestReviews,
    log = console.error,
  } = deps ?? {};

  const { BASE_SHA, HEAD_SHA, PR_NUMBER, PR_AUTHOR, GITHUB_REPOSITORY, GITHUB_TOKEN } = env;
  if (!BASE_SHA || !HEAD_SHA || !PR_NUMBER || !PR_AUTHOR || !GITHUB_REPOSITORY) {
    log(`${ERROR_PREFIX}BASE_SHA, HEAD_SHA, PR_NUMBER, PR_AUTHOR and GITHUB_REPOSITORY must be set`);
    return 1;
  }

  let changedPaths;
  try {
    changedPaths = listChanged(BASE_SHA, HEAD_SHA);
  } catch (cause) {
    log(`${ERROR_PREFIX}could not list changed files: ${errorMessage(cause)}`);
    return 1;
  }

  const protectedPaths = findProtectedSpecPaths(changedPaths);
  if (protectedPaths.length === 0) {
    log('spec-ownership: no protected specification paths changed');
    return 0;
  }

  if (!GITHUB_TOKEN) {
    log(`${ERROR_PREFIX}GITHUB_TOKEN must be set to verify specification ownership reviews`);
    return 1;
  }

  let reviews;
  try {
    reviews = await fetchReviews({
      repository: GITHUB_REPOSITORY,
      prNumber: PR_NUMBER,
      token: GITHUB_TOKEN,
    });
  } catch (cause) {
    log(`${ERROR_PREFIX}could not fetch pull request reviews: ${errorMessage(cause)}`);
    return 1;
  }

  const outcome = evaluateSpecOwnershipGate({
    changedPaths,
    headSha: HEAD_SHA,
    prAuthorLogin: PR_AUTHOR,
    reviews,
  });
  log(outcome.ok ? outcome.note : `${ERROR_PREFIX}${outcome.error}`);
  return outcome.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runSpecOwnershipCheck(process.env);
}
