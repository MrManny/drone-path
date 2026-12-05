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

export interface PullRequestComment {
  id: number;
  body: string | null;
  createdAt: string | null;
  user: PullRequestReview['user'];
}

interface SpecOwnershipDiscussion {
  prAuthorLogin: string;
  reviews: readonly PullRequestReview[];
  comments?: readonly PullRequestComment[];
  maintainers?: readonly string[];
}

export interface SpecOwnershipInput extends SpecOwnershipDiscussion {
  changedPaths: readonly string[];
  headSha: string;
  changedPathsSinceSanction?: ReadonlyMap<string, readonly string[]>;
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

type DiscussionEntry =
  | (PullRequestReview & { kind: 'review'; timestamp: string | null })
  | (PullRequestComment & { kind: 'comment'; timestamp: string | null });

function discussionSortOrder(a: DiscussionEntry, b: DiscussionEntry): number {
  const timeA = a.timestamp ? Date.parse(a.timestamp) : 0;
  const timeB = b.timestamp ? Date.parse(b.timestamp) : 0;
  if (timeA !== timeB) return timeA - timeB;
  return a.kind === b.kind ? a.id - b.id : a.kind === 'comment' ? -1 : 1;
}

export function findSpecSanctions(input: SpecOwnershipDiscussion): { sha: string; login: string }[] {
  const maintainers = input.maintainers ?? DESIGNATED_SPEC_MAINTAINERS;
  const maintainerSet = new Set(maintainers.map((login) => login.toLowerCase()));
  const prAuthor = input.prAuthorLogin.trim().toLowerCase();
  const discussion: DiscussionEntry[] = [
    ...input.reviews.map((review) => ({ ...review, kind: 'review' as const, timestamp: review.submittedAt })),
    ...(input.comments ?? []).map((comment) => ({ ...comment, kind: 'comment' as const, timestamp: comment.createdAt })),
  ];
  const sanctions: { sha: string; login: string }[] = [];
  for (const entry of discussion.sort(discussionSortOrder)) {
    if (!isHumanMaintainer(entry.user, maintainerSet)) continue;
    if (entry.kind === 'review') {
      const state = entry.state.toUpperCase();
      if (state === 'CHANGES_REQUESTED') {
        sanctions.length = 0;
        continue;
      }
      if (state !== 'APPROVED' && !(state === 'COMMENTED' && entry.user.login.toLowerCase() === prAuthor)) continue;
    }

    const marker = extractSpecSanctionSha(entry.body);
    if (!marker) continue;
    const sha = entry.kind === 'review' ? entry.commitId?.trim().toLowerCase() ?? '' : marker;
    if (!HEX_SHA.test(sha) || !sha.startsWith(marker)) continue;
    sanctions.push({ sha, login: entry.user.login });
  }
  return sanctions;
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

  const sanction = findSpecSanctions(input).findLast(({ sha }) => {
    if (headSha === sha) return true;
    const changedPaths = input.changedPathsSinceSanction?.get(sha);
    return changedPaths !== undefined && !changedPaths.some(isProtectedSpecPath);
  });
  if (sanction) {
    return {
      ok: true,
      note: `spec-ownership: sanctioned for ${headSha.slice(0, 7)} by @${sanction.login} (${protectedPaths.length} protected path(s))`,
    };
  }

  const shortHead = headSha.slice(0, 7);
  const pathList = protectedPaths.join(', ');
  const maintainers = input.maintainers ?? DESIGNATED_SPEC_MAINTAINERS;
  return {
    ok: false,
    error:
      `protected specification paths changed (${pathList}) without a qualifying human maintainer sanction on ${shortHead}; ` +
      `a designated maintainer (${maintainers.map((m) => `@${m}`).join(', ')}) must post \`Spec-Sanction: ${shortHead}\` in a PR conversation comment or qualifying review`,
  };
}
