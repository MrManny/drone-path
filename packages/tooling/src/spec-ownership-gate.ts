export const DESIGNATED_SPEC_MAINTAINERS = ['MrManny'] as const;

const PROTECTED_SPEC_DIR = /^specs\//i;
const FEATURE_FILE = /(?:^|\/)[^/]+\.feature$/i;
const SANCTION_LINE = /^Spec-Sanction:\s*([0-9a-f]{7,40})\s*$/i;
const HEX_SHA = /^[0-9a-f]{7,40}$/i;

export interface PullRequestReview {
  id: number;
  state: string;
  body: string | null;
  commitId: string | null;
  submittedAt: string | null;
  user: {
    login: string;
    type?: string;
  } | null;
}

export interface SpecOwnershipInput {
  changedPaths: readonly string[];
  headSha: string;
  prAuthorLogin: string;
  reviews: readonly PullRequestReview[];
  maintainers?: readonly string[];
}

export type SpecOwnershipOutcome =
  | { ok: true; note: string }
  | { ok: false; error: string };

function normalizeRepoPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function isProtectedSpecPath(filePath: string): boolean {
  const normalized = normalizeRepoPath(filePath);
  return PROTECTED_SPEC_DIR.test(normalized) || FEATURE_FILE.test(normalized);
}

export function findProtectedSpecPaths(changedPaths: readonly string[]): string[] {
  return changedPaths.filter(isProtectedSpecPath);
}

export function extractSpecSanctionSha(body: string | null | undefined): string | null {
  if (!body) return null;
  for (const line of body.split(/\r?\n/)) {
    const match = SANCTION_LINE.exec(line.trim());
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function isHumanMaintainer(
  user: PullRequestReview['user'],
  maintainerSet: ReadonlySet<string>,
): user is { login: string; type?: string } {
  if (!user) return false;
  if (user.type !== undefined && user.type !== 'User') return false;
  if (user.login.endsWith('[bot]')) return false;
  return maintainerSet.has(user.login.toLowerCase());
}

function reviewSortOrder(a: PullRequestReview, b: PullRequestReview): number {
  const timeA = a.submittedAt ? Date.parse(a.submittedAt) : 0;
  const timeB = b.submittedAt ? Date.parse(b.submittedAt) : 0;
  if (timeA !== timeB) return timeA - timeB;
  return a.id - b.id;
}

export function evaluateSpecOwnershipGate(input: SpecOwnershipInput): SpecOwnershipOutcome {
  const protectedPaths = findProtectedSpecPaths(input.changedPaths);
  if (protectedPaths.length === 0) {
    return { ok: true, note: 'spec-ownership: no protected specification paths changed' };
  }

  const headSha = input.headSha.trim().toLowerCase();
  if (!HEX_SHA.test(headSha)) {
    return {
      ok: false,
      error: `invalid PR head SHA '${input.headSha}' while verifying protected specification paths`,
    };
  }

  const maintainers = input.maintainers ?? DESIGNATED_SPEC_MAINTAINERS;
  const maintainerSet = new Set(maintainers.map((login) => login.toLowerCase()));
  const prAuthor = input.prAuthorLogin.trim().toLowerCase();

  let sanctionedBy: string | null = null;
  for (const review of [...input.reviews].sort(reviewSortOrder)) {
    if (!isHumanMaintainer(review.user, maintainerSet)) continue;
    const state = review.state.toUpperCase();
    if (state === 'DISMISSED') continue;
    if (state === 'CHANGES_REQUESTED') {
      sanctionedBy = null;
      continue;
    }

    const reviewSha = review.commitId?.trim().toLowerCase() ?? '';
    if (reviewSha !== headSha) continue;

    const reviewer = review.user.login.toLowerCase();
    const allowedStates = reviewer === prAuthor ? new Set(['APPROVED', 'COMMENTED']) : new Set(['APPROVED']);
    if (!allowedStates.has(state)) continue;

    const sanctionSha = extractSpecSanctionSha(review.body);
    if (!sanctionSha || !headSha.startsWith(sanctionSha)) continue;

    sanctionedBy = review.user.login;
  }

  if (sanctionedBy !== null) {
    return {
      ok: true,
      note: `spec-ownership: sanctioned for ${headSha.slice(0, 7)} by @${sanctionedBy} (${protectedPaths.length} protected path(s))`,
    };
  }

  const shortHead = headSha.slice(0, 7);
  const pathList = protectedPaths.join(', ');
  return {
    ok: false,
    error:
      `protected specification paths changed (${pathList}) without a qualifying human maintainer sanction on ${shortHead}; ` +
      `a designated maintainer (${maintainers.map((m) => `@${m}`).join(', ')}) must submit a PR review on ${shortHead} containing \`Spec-Sanction: ${shortHead}\``,
  };
}
