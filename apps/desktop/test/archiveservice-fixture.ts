import type { ArchiveService } from '../src/archiveservice.js';

/** Default archive-service stub for controller and IPC tests; override per test with spies or state. */
export function archiveServiceFixture(overrides: Partial<ArchiveService> = {}): ArchiveService {
  return {
    listRoots: () => [],
    addRoot: () => [],
    removeRoot: () => [],
    scan: async () => ({ scanned: 0 }),
    cancelScan: () => {},
    query: () => ({ flights: [], totalCount: 0, offlineCount: 0 }),
    queryClipPaths: () => [],
    tagState: () => ({ revision: 0 }),
    editTag: () => {},
    setFlightName: () => null,
    findAtPoint: () => [],
    findShotsAtPoint: () => [],
    readPointFraming: () => [],
    exportArchive: () => {},
    pruneOffline: () => 0,
    resetIndex: () => {},
    clipAvailability: () => 'online',
    fileExists: () => true,
    ...overrides,
  };
}
