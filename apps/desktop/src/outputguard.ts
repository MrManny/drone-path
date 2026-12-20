import path from 'node:path';

import { codedDesktopError } from '#shared/errors.js';

import { isRecord } from 'drone-path-core/validation';

// Pure name rule for save dialogs: the typed name stands as typed when it
// already ends in one of the accepted extensions (any case); otherwise the
// default extension is appended to it as typed, so "notes.csv" becomes
// "notes.csv.json". The dialogs that report the result show this final name,
// so the append is never silent.
export function resolveSavePath(
  typedPath: string,
  extensions: readonly string[],
  defaultExtension: string,
): string {
  const lower = typedPath.toLowerCase();
  return extensions.some((extension) => lower.endsWith(`.${extension}`))
    ? typedPath
    : `${typedPath}.${defaultExtension}`;
}

export interface OutputGuard {
  clearPending(): void;
  clearPendingExport(): void;
  approveExport(outPath: string): void;
  consumeExport(outPath: string): string;
  recordExportOut(outPath: string): void;
  clearPendingTrack(): void;
  approveTrack(outPath: string): void;
  consumeTrack(outPath: string): string;
  recordTrackOut(outPath: string): void;
  clearPendingStill(): void;
  approveStill(outPath: string): void;
  consumeStill(outPath: string): string;
  recordStillOut(outPath: string): void;
  clearPendingNle(): void;
  approveNle(outPath: string): void;
  consumeNle(outPath: string): string;
  recordNleOut(outPath: string): void;
  clearPendingArchiveExport(): void;
  approveArchiveExport(outPath: string): void;
  consumeArchiveExport(outPath: string): string;
  recordArchiveExportOut(outPath: string): void;
  approveRenderDir(dirPath: string): void;
  isApprovedRenderDir(dirPath: string): boolean;
  knownOutputOf(payload: unknown): string;
}

function assertApproved(expected: string | null, outPath: string): string {
  if (typeof expected !== 'string' || !path.isAbsolute(expected) || outPath !== expected) {
    throw codedDesktopError('OUTPUT_NOT_APPROVED', 'output path was not approved by save dialog');
  }
  return expected;
}

function createApprovalSlot() {
  let pending: string | null = null;
  const recorded = new Set<string>();
  return {
    clearPending: (): void => {
      pending = null;
    },
    approve: (outPath: string): void => {
      pending = outPath;
    },
    consume: (outPath: string): string => {
      const expected = pending;
      pending = null;
      return assertApproved(expected, outPath);
    },
    record: (outPath: string): void => {
      recorded.add(outPath);
    },
    matches: (outPath: string): boolean => recorded.has(outPath),
  };
}

/** Tracks dialog-approved export/track/still/nle/archive save paths and the reveal/open output allowlist. */
export function createOutputGuard(): OutputGuard {
  const exportSlot = createApprovalSlot();
  const trackSlot = createApprovalSlot();
  const stillSlot = createApprovalSlot();
  const nleSlot = createApprovalSlot();
  const archiveExportSlot = createApprovalSlot();
  const approvedRenderDirs = new Set<string>();

  return {
    clearPending(): void {
      exportSlot.clearPending();
      trackSlot.clearPending();
      stillSlot.clearPending();
      nleSlot.clearPending();
      archiveExportSlot.clearPending();
    },
    clearPendingExport: exportSlot.clearPending,
    approveExport: exportSlot.approve,
    consumeExport: exportSlot.consume,
    recordExportOut: exportSlot.record,
    clearPendingTrack: trackSlot.clearPending,
    approveTrack: trackSlot.approve,
    consumeTrack: trackSlot.consume,
    recordTrackOut: trackSlot.record,
    clearPendingStill: stillSlot.clearPending,
    approveStill: stillSlot.approve,
    consumeStill: stillSlot.consume,
    recordStillOut: stillSlot.record,
    clearPendingNle: nleSlot.clearPending,
    approveNle: nleSlot.approve,
    consumeNle: nleSlot.consume,
    recordNleOut: nleSlot.record,
    clearPendingArchiveExport: archiveExportSlot.clearPending,
    approveArchiveExport: archiveExportSlot.approve,
    consumeArchiveExport: archiveExportSlot.consume,
    recordArchiveExportOut: archiveExportSlot.record,
    approveRenderDir(dirPath: string): void {
      if (path.isAbsolute(dirPath)) approvedRenderDirs.add(path.resolve(dirPath));
    },
    isApprovedRenderDir(dirPath: string): boolean {
      return path.isAbsolute(dirPath) && approvedRenderDirs.has(path.resolve(dirPath));
    },
    knownOutputOf(payload: unknown): string {
      const out = isRecord(payload) ? payload.out : null;
      if (
        typeof out !== 'string' ||
        (!exportSlot.matches(out) &&
          !trackSlot.matches(out) &&
          !stillSlot.matches(out) &&
          !nleSlot.matches(out) &&
          !archiveExportSlot.matches(out))
      ) {
        throw codedDesktopError('UNKNOWN_OUTPUT', 'unknown output');
      }
      return out;
    },
  };
}
