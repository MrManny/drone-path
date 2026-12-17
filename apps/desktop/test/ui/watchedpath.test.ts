import { describe, expect, it } from 'vitest';

import {
  describeWatchedFolders,
  parseWatchedPath,
  shortenWatchedPath,
  WATCHED_PATH_MAX_CHARS,
} from '../../ui/lib/watchedpath.js';

describe('parseWatchedPath', () => {
  it('parses Windows drive paths, UNC shares, and POSIX paths while preserving separators', () => {
    expect(parseWatchedPath('C:\\Users\\alice\\Projects\\DCIM')).toEqual({
      raw: 'C:\\Users\\alice\\Projects\\DCIM',
      sep: '\\',
      prefix: 'C:',
      segments: ['Users', 'alice', 'Projects', 'DCIM'],
      windows: true,
      relative: false,
    });

    expect(parseWatchedPath('C:/Users/alice/Projects/DCIM')).toEqual({
      raw: 'C:/Users/alice/Projects/DCIM',
      sep: '/',
      prefix: 'C:',
      segments: ['Users', 'alice', 'Projects', 'DCIM'],
      windows: true,
      relative: false,
    });

    expect(parseWatchedPath('\\\\nas\\media\\2026\\ProjectA\\DCIM')).toEqual({
      raw: '\\\\nas\\media\\2026\\ProjectA\\DCIM',
      sep: '\\',
      prefix: '\\\\nas\\media',
      segments: ['2026', 'ProjectA', 'DCIM'],
      windows: true,
      relative: false,
    });

    expect(parseWatchedPath('/mnt/archive/2026/project-a/DCIM')).toEqual({
      raw: '/mnt/archive/2026/project-a/DCIM',
      sep: '/',
      prefix: '',
      segments: ['mnt', 'archive', '2026', 'project-a', 'DCIM'],
      windows: false,
      relative: false,
    });
  });
});

describe('shortenWatchedPath', () => {
  it.for([
    'E:\\Drone\\Flights',
    'F:\\SDCard',
    '\\\\nas\\media\\2026\\ProjectA\\DCIM',
    '/mnt/archive/2026/project-a/DCIM',
  ])('keeps short path %s intact when within budget', (path) => {
    expect(path.length).toBeLessThanOrEqual(WATCHED_PATH_MAX_CHARS);
    expect(shortenWatchedPath(path, [path])).toBe(path);
  });

  it('shortens long Windows drive paths in the middle while keeping drive and trailing segments', () => {
    const path = 'C:\\Users\\alice\\Projects\\BridgeInspection\\DCIM';
    const result = shortenWatchedPath(path, [path], 38);
    expect(result).toBe('C:\\…\\Projects\\BridgeInspection\\DCIM');
    expect(result.length).toBeLessThanOrEqual(38);
  });

  it('shortens long UNC share paths while retaining \\\\server\\share prefix', () => {
    const path = '\\\\nas\\media\\archive\\drone-footage\\2026\\ProjectA\\DCIM';
    const result = shortenWatchedPath(path, [path], 38);
    expect(result).toBe('\\\\nas\\media\\…\\2026\\ProjectA\\DCIM');
    expect(result.length).toBeLessThanOrEqual(38);
  });

  it('shortens long POSIX paths while retaining leading slash and forward separators', () => {
    const path = '/mnt/archive/drone-recordings/2026/project-a/DCIM';
    const result = shortenWatchedPath(path, [path], 38);
    expect(result).toBe('/…/2026/project-a/DCIM');
    expect(result.length).toBeLessThanOrEqual(38);
  });

  it('preserves forward slashes on Windows drive paths', () => {
    const path = 'C:/Users/alice/Projects/BridgeInspection/DCIM';
    const result = shortenWatchedPath(path, [path], 38);
    expect(result).toBe('C:/…/Projects/BridgeInspection/DCIM');
  });

  it('expands trailing segments up to the first differing ancestor when siblings share trailing parents', () => {
    const bridge = 'C:\\Users\\alice\\AppData\\Local\\Temp\\pw-test-123\\BridgeInspection\\2026\\DCIM';
    const harbor = 'C:\\Users\\alice\\AppData\\Local\\Temp\\pw-test-123\\HarborInspection\\2026\\DCIM';
    const roots = [bridge, harbor];

    const shortBridge = shortenWatchedPath(bridge, roots, 38);
    const shortHarbor = shortenWatchedPath(harbor, roots, 38);

    expect(shortBridge).toBe('C:\\…\\BridgeInspection\\2026\\DCIM');
    expect(shortHarbor).toBe('C:\\…\\HarborInspection\\2026\\DCIM');
    expect(shortBridge.length).toBeLessThanOrEqual(38);
    expect(shortHarbor.length).toBeLessThanOrEqual(38);
  });

  it('keeps both differing ancestor and leaf visible when shared trailing span exceeds budget', () => {
    const bridge = 'C:\\Users\\alice\\Projects\\BridgeInspection\\2026\\Summer\\Quarter1\\DCIM';
    const harbor = 'C:\\Users\\alice\\Projects\\HarborInspection\\2026\\Summer\\Quarter1\\DCIM';
    const winter = 'C:\\Users\\alice\\Projects\\BridgeInspection\\2026\\Winter\\Quarter1\\DCIM';
    const roots = [bridge, harbor, winter];

    const shortBridge = shortenWatchedPath(bridge, roots, 38);
    const shortHarbor = shortenWatchedPath(harbor, roots, 38);
    const shortWinter = shortenWatchedPath(winter, roots, 38);

    expect(new Set([shortBridge, shortHarbor, shortWinter]).size).toBe(3);
    expect(shortBridge).toContain('BridgeInspection');
    expect(shortHarbor).toContain('HarborInspection');
    expect(shortWinter).toContain('Winter');
    expect(shortBridge.endsWith('DCIM')).toBe(true);
    expect(shortHarbor.endsWith('DCIM')).toBe(true);
    expect(shortWinter.endsWith('DCIM')).toBe(true);
  });

  it('keeps paths intact when there are 2 or fewer segments', () => {
    const oneSeg = 'C:\\VeryLongSingleRootFolderNameExceedingThirtyEightChars';
    const twoSeg = 'C:\\VeryLongParentFolderNameExceedingLimit\\DCIM';
    expect(shortenWatchedPath(oneSeg, [oneSeg], 38)).toBe(oneSeg);
    expect(shortenWatchedPath(twoSeg, [twoSeg], 38)).toBe(twoSeg);
  });
});

describe('describeWatchedFolders', () => {
  it('keeps accessibleName equal to leafName when folder names are unique', () => {
    const entries = describeWatchedFolders(['E:\\Drone\\Flights', 'F:\\SDCard']);
    expect(entries).toEqual([
      {
        root: 'E:\\Drone\\Flights',
        name: 'Flights',
        shortPath: 'E:\\Drone\\Flights',
        accessibleName: 'Flights',
      },
      {
        root: 'F:\\SDCard',
        name: 'SDCard',
        shortPath: 'F:\\SDCard',
        accessibleName: 'SDCard',
      },
    ]);
  });

  it('disambiguates duplicate folder names using distinguishing parent context while keeping unique leaves simple', () => {
    const bridge = 'C:\\Users\\alice\\Projects\\Bridge\\DCIM';
    const harbor = 'C:\\Users\\alice\\Projects\\Harbor\\DCIM';
    const sdcard = 'F:\\SDCard';
    const entries = describeWatchedFolders([bridge, harbor, sdcard]);

    expect(entries.map((entry) => entry.accessibleName)).toEqual([
      'Bridge\\DCIM',
      'Harbor\\DCIM',
      'SDCard',
    ]);
    expect(entries[0].name).toBe('DCIM');
    expect(entries[1].name).toBe('DCIM');
    expect(entries[2].name).toBe('SDCard');
  });

  it('includes deeper differing parents for duplicate leaves with shared parent segments', () => {
    const a = 'C:\\Users\\alice\\Projects\\ProjectA\\2026\\DCIM';
    const b = 'C:\\Users\\alice\\Projects\\ProjectB\\2026\\DCIM';
    const entries = describeWatchedFolders([a, b]);

    expect(entries.map((entry) => entry.accessibleName)).toEqual([
      'ProjectA\\2026\\DCIM',
      'ProjectB\\2026\\DCIM',
    ]);
  });

  it('falls back to prefix-inclusive path when duplicate folders differ only by drive or share', () => {
    const cDrive = 'C:\\Users\\alice\\Projects\\DCIM';
    const dDrive = 'D:\\Users\\alice\\Projects\\DCIM';
    const entries = describeWatchedFolders([cDrive, dDrive]);

    expect(entries[0].accessibleName).toBe('C:\\Users\\alice\\Projects\\DCIM');
    expect(entries[1].accessibleName).toBe('D:\\Users\\alice\\Projects\\DCIM');
  });

  it('treats duplicate leaves case-insensitively on Windows paths and case-sensitively on POSIX', () => {
    const winEntries = describeWatchedFolders([
      'C:\\Projects\\Alpha\\dcim',
      'C:\\Projects\\Beta\\DCIM',
    ]);
    expect(winEntries.map((entry) => entry.accessibleName)).toEqual([
      'Alpha\\dcim',
      'Beta\\DCIM',
    ]);

    const posixEntries = describeWatchedFolders([
      '/mnt/alpha/dcim',
      '/mnt/beta/DCIM',
    ]);
    expect(posixEntries.map((entry) => entry.accessibleName)).toEqual([
      'dcim',
      'DCIM',
    ]);
  });

  it('handles root-level vs nested duplicate folder names cleanly', () => {
    const entries = describeWatchedFolders(['C:\\DCIM', 'C:\\Projects\\DCIM']);
    expect(entries.map((entry) => entry.accessibleName)).toEqual([
      'C:\\DCIM',
      'Projects\\DCIM',
    ]);
  });
});
