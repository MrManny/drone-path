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

export const STATUS_CONTEXT = 'Specification ownership';
const MAX_STATUS_DESCRIPTION = 140;

function githubHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function fetchAllPages({ token, fetchFn = globalThis.fetch }, baseUrl, what) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const response = await fetchFn(`${baseUrl}per_page=100&page=${page}`, { headers: githubHeaders(token) });
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status} while reading ${what}`);
    }
    const pageItems = await response.json();
    if (!Array.isArray(pageItems)) {
      throw new Error(`unexpected GitHub ${what} response payload`);
    }
    items.push(...pageItems);
    if (pageItems.length < 100) break;
  }
  return items;
}

async function fetchDiscussion(options, resource, kind, normalize) {
  const { repository, prNumber } = options;
  const url = `https://api.github.com/repos/${repository}/${resource}/${prNumber}/${kind}?`;
  const items = await fetchAllPages(options, url, `PR #${prNumber} ${kind}`);
  return items.map(normalize);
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

// `workflow_run` payloads carry no pull requests for fork heads, so reviewed
// heads are matched against open PRs; base, head, and author come from the API.
export async function findOpenPullRequestsForHead({ repository, headSha, token, fetchFn }) {
  const url = `https://api.github.com/repos/${repository}/pulls?state=open&`;
  const pulls = await fetchAllPages({ token, fetchFn }, url, 'open pull requests');
  const sha = headSha.trim().toLowerCase();
  return pulls
    .filter((pull) => pull.head?.sha?.toLowerCase() === sha)
    .map((pull) => ({
      PR_NUMBER: String(pull.number),
      BASE_SHA: pull.base.sha,
      HEAD_SHA: pull.head.sha,
      PR_AUTHOR: pull.user.login,
    }));
}

export function fetchPullRequestHead(prNumber) {
  execOrThrow('git', [
    'fetch', '--no-tags', 'origin', `+refs/pull/${prNumber}/head:refs/remotes/origin/pr/${prNumber}`,
  ]);
}

export async function postCommitStatus({ repository, sha, state, description, targetUrl, token, fetchFn = globalThis.fetch }) {
  const response = await fetchFn(`https://api.github.com/repos/${repository}/statuses/${sha}`, {
    method: 'POST',
    headers: githubHeaders(token),
    body: JSON.stringify({ state, context: STATUS_CONTEXT, description, target_url: targetUrl }),
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} while posting the ${STATUS_CONTEXT} status on ${sha}`);
  }
}

function statusDescription(line) {
  const text = (line ?? 'specification ownership could not be evaluated')
    .replace(ERROR_PREFIX, '')
    .replace(/^spec-ownership: /, '');
  return text.length <= MAX_STATUS_DESCRIPTION ? text : `${text.slice(0, MAX_STATUS_DESCRIPTION - 1)}…`;
}

async function resolveTargets(env, resolvePullRequests, log) {
  const { REVIEWED_HEAD_SHA, GITHUB_REPOSITORY, GITHUB_TOKEN } = env;
  if (!REVIEWED_HEAD_SHA) {
    const { PR_NUMBER, BASE_SHA, HEAD_SHA, PR_AUTHOR } = env;
    return [{ PR_NUMBER, BASE_SHA, HEAD_SHA, PR_AUTHOR }];
  }
  if (!GITHUB_REPOSITORY || !GITHUB_TOKEN) {
    log(`${ERROR_PREFIX}GITHUB_REPOSITORY and GITHUB_TOKEN must be set to re-evaluate a review`);
    return null;
  }
  try {
    return await resolvePullRequests({ repository: GITHUB_REPOSITORY, headSha: REVIEWED_HEAD_SHA, token: GITHUB_TOKEN });
  } catch (cause) {
    log(`${ERROR_PREFIX}could not find pull requests for ${REVIEWED_HEAD_SHA}: ${errorMessage(cause)}`);
    return null;
  }
}

async function evaluateTarget(env, deps, fetchHead, log) {
  let lastLine;
  const capture = (line) => {
    lastLine = line;
    log(line);
  };
  if (env.PR_NUMBER && env.HEAD_SHA) {
    try {
      fetchHead(env.PR_NUMBER);
    } catch (cause) {
      capture(`${ERROR_PREFIX}could not fetch PR #${env.PR_NUMBER} head commits: ${errorMessage(cause)}`);
      return { code: 1, line: lastLine };
    }
  }
  const code = await runSpecOwnershipCheck(env, { ...deps, log: capture });
  return { code, line: lastLine };
}

// The commit status is the gate's only verdict, posted from trusted code; the
// exit code only reports whether every verdict could be evaluated and posted.
export async function reportSpecOwnership(env, deps) {
  const {
    resolvePullRequests = findOpenPullRequestsForHead,
    fetchHead = fetchPullRequestHead,
    postStatus = postCommitStatus,
    log = console.error,
  } = deps ?? {};
  const { GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_SERVER_URL, GITHUB_RUN_ID } = env;

  const targets = await resolveTargets(env, resolvePullRequests, log);
  if (targets === null) return 1;
  if (targets.length === 0) {
    log(`spec-ownership: no open pull request has head ${env.REVIEWED_HEAD_SHA}`);
    return 0;
  }

  const targetUrl = GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
    ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
    : undefined;
  let exitCode = 0;
  for (const target of targets) {
    const targetEnv = { ...env, ...target };
    const { code, line } = await evaluateTarget(targetEnv, deps, fetchHead, log);
    if (!target.HEAD_SHA || !GITHUB_REPOSITORY || !GITHUB_TOKEN) {
      exitCode = 1;
      continue;
    }
    try {
      await postStatus({
        repository: GITHUB_REPOSITORY,
        sha: target.HEAD_SHA,
        state: code === 0 ? 'success' : 'failure',
        description: statusDescription(line),
        targetUrl,
        token: GITHUB_TOKEN,
      });
    } catch (cause) {
      log(`${ERROR_PREFIX}could not post the ${STATUS_CONTEXT} status: ${errorMessage(cause)}`);
      exitCode = 1;
    }
  }
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await reportSpecOwnership(process.env);
}
