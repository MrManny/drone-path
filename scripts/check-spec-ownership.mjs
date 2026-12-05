import { pathToFileURL } from 'node:url';

import { ERROR_PREFIX, errorMessage } from '../packages/core/src/errors.ts';
import {
  evaluateSpecOwnershipGate,
  findProtectedSpecPaths,
  findSpecSanctions,
} from '../packages/tooling/src/spec-ownership-gate.ts';
import { exec, execOrThrow } from './lib/exec.mjs';

export function listAllChangedFiles(baseSha, headSha) {
  // --no-renames without --diff-filter ensures additions, edits, renames, and
  // deletions of protected specification paths all appear in the file list.
  const output = execOrThrow(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', `${baseSha}...${headSha}`],
  );
  return output.split('\0').filter(Boolean);
}

export function listPathsSinceSanction(sanctionSha, headSha, cwd = process.cwd()) {
  const options = { cwd };
  const matches = execOrThrow('git', ['rev-parse', `--disambiguate=${sanctionSha}`], options).trim().split('\n');
  const [resolved] = matches;
  if (!resolved || matches.length !== 1) return null;
  if (execOrThrow('git', ['cat-file', '-t', resolved], options).trim() !== 'commit') return null;

  const ancestry = exec('git', ['merge-base', '--is-ancestor', resolved, headSha], options);
  if (ancestry.status === 1) return null;
  if (ancestry.error || ancestry.status !== 0) {
    throw ancestry.error ?? new Error(ancestry.stderr.trim() || 'could not verify sanction ancestry');
  }

  const range = `${resolved}..${headSha}`;
  const args = ['--name-only', '--no-renames', '-z'];
  const diff = execOrThrow('git', ['diff', ...args, range, '--'], options);
  const history = execOrThrow(
    'git',
    ['log', '--format=', '--diff-merges=first-parent', ...args, range, '--'],
    options,
  );
  return diff.split('\0').concat(history.split('\0')).filter(Boolean);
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

function normalizeComment(raw) {
  return {
    id: raw.id,
    body: raw.body ?? null,
    createdAt: raw.created_at ?? null,
    user: raw.user ? { login: raw.user.login, type: raw.user.type } : null,
  };
}

async function fetchDiscussion({
  repository,
  prNumber,
  token,
  fetchFn = globalThis.fetch,
}, resource, kind, normalize) {
  const entries = [];
  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/repos/${repository}/${resource}/${prNumber}/${kind}?per_page=100&page=${page}`;
    const response = await fetchFn(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status} while reading PR #${prNumber} ${kind}`);
    }
    const pageItems = await response.json();
    if (!Array.isArray(pageItems)) {
      throw new Error(`unexpected GitHub PR ${kind} response payload`);
    }
    for (const item of pageItems) entries.push(normalize(item));
    if (pageItems.length < 100) break;
  }
  return entries;
}

export function fetchPullRequestReviews(options) {
  return fetchDiscussion(options, 'pulls', 'reviews', normalizeReview);
}

export function fetchPullRequestComments(options) {
  return fetchDiscussion(options, 'issues', 'comments', normalizeComment);
}

export async function runSpecOwnershipCheck(env, deps) {
  const {
    listChanged = listAllChangedFiles,
    listSinceSanction = listPathsSinceSanction,
    fetchReviews = fetchPullRequestReviews,
    fetchComments = fetchPullRequestComments,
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
    log(`${ERROR_PREFIX}GITHUB_TOKEN must be set to verify specification ownership sanctions`);
    return 1;
  }

  const request = { repository: GITHUB_REPOSITORY, prNumber: PR_NUMBER, token: GITHUB_TOKEN };
  let reviews;
  try {
    reviews = await fetchReviews(request);
  } catch (cause) {
    log(`${ERROR_PREFIX}could not fetch pull request reviews: ${errorMessage(cause)}`);
    return 1;
  }

  let comments;
  try {
    comments = await fetchComments(request);
  } catch (cause) {
    log(`${ERROR_PREFIX}could not fetch pull request comments: ${errorMessage(cause)}`);
    return 1;
  }

  const discussion = { prAuthorLogin: PR_AUTHOR, reviews, comments };
  const changedPathsSinceSanction = new Map();
  const headSha = HEAD_SHA.trim().toLowerCase();
  const sanctions = findSpecSanctions(discussion);
  if (!sanctions.some(({ sha }) => headSha === sha)) {
    try {
      for (const sha of new Set(sanctions.map((sanction) => sanction.sha))) {
        const paths = listSinceSanction(sha, headSha);
        if (paths !== null) changedPathsSinceSanction.set(sha, paths);
      }
    } catch (cause) {
      log(`${ERROR_PREFIX}could not check specification changes since sanction: ${errorMessage(cause)}`);
      return 1;
    }
  }
  const outcome = evaluateSpecOwnershipGate({ changedPaths, headSha, ...discussion, changedPathsSinceSanction });
  log(outcome.ok ? outcome.note : `${ERROR_PREFIX}${outcome.error}`);
  return outcome.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runSpecOwnershipCheck(process.env);
}
