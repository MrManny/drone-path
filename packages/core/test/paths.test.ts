import { describe, expect, it } from 'vitest';

import { foldPathCase, isWithinRoot, pathKey, samePath } from '../src/paths.js';

describe.for(['win32', 'darwin', 'linux'] as const)('path identity on %s', (platform) => {
  const win = platform === 'win32';

  it('can case-fold a path without resolving or changing its segments', () => {
    expect(foldPathCase('Media/../Clip.mp4', platform)).toBe(win ? 'media/../clip.mp4' : 'Media/../Clip.mp4');
  });

  it('matches one file spelled differently (case, separators, dots)', () => {
    const a = win ? 'C:\\media\\clip.mp4' : '/media/clip.mp4';
    const b = win ? 'c:/media/clip.mp4' : '/media/sub/../clip.mp4';
    expect(samePath(a, b, platform)).toBe(true);
    expect(pathKey(a, platform)).toBe(pathKey(b, platform));
  });

  it('separates different files that share a basename', () => {
    const a = win ? 'C:\\media\\a\\clip.mp4' : '/media/a/clip.mp4';
    const b = win ? 'C:\\media\\b\\clip.mp4' : '/media/b/clip.mp4';
    expect(samePath(a, b, platform)).toBe(false);
  });

  it('applies the platform case rule to names differing only in case', () => {
    const a = win ? 'C:\\media\\Clip.mp4' : '/media/Clip.mp4';
    const b = win ? 'C:\\media\\clip.mp4' : '/media/clip.mp4';
    expect(samePath(a, b, platform)).toBe(win);
  });
});

describe.for(['win32', 'linux'] as const)('isWithinRoot on %s', (platform) => {
  const win = platform === 'win32';
  const root = win ? 'C:\\Media' : '/media';

  it.for([
    [win ? 'C:\\Media\\clip.mp4' : '/media/clip.mp4', true],
    [win ? 'C:\\Media\\day\\clip.mp4' : '/media/day/clip.mp4', true],
    [win ? 'C:\\Media' : '/media', false],
    [win ? 'C:\\Media\\' : '/media/', false],
    [win ? 'C:\\Other\\clip.mp4' : '/other/clip.mp4', false],
    [win ? 'C:\\Media-old\\clip.mp4' : '/media-old/clip.mp4', false],
    [win ? 'C:\\Media\\..\\clip.mp4' : '/media/../clip.mp4', false],
    [win ? 'C:\\Media\\..data\\clip.mp4' : '/media/..data/clip.mp4', true],
  ] as const)('%s -> %s', ([filePath, expected]) => {
    expect(isWithinRoot(root, filePath, platform)).toBe(expected);
  });

  it('applies the platform case rule to the root', () => {
    const filePath = win ? 'c:/media/clip.mp4' : '/Media/clip.mp4';
    expect(isWithinRoot(root, filePath, platform)).toBe(win);
  });

  if (win) {
    it('rejects files on another drive', () => {
      expect(isWithinRoot(root, 'D:\\Media\\clip.mp4', platform)).toBe(false);
    });
  }
});
