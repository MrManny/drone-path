import { describe, expect, it } from 'vitest';

import { absolutePathPlatform, containsPath } from '../src/path-containment.js';

describe.for(['win32', 'linux'] as const)('containsPath on %s', (platform) => {
  const win = platform === 'win32';
  const root = win ? 'C:\\Media' : '/media';

  it.for([
    [win ? 'C:\\Media\\clip.mp4' : '/media/clip.mp4', true, true],
    [win ? 'C:\\Media\\day\\clip.mp4' : '/media/day/clip.mp4', true, true],
    [win ? 'C:\\Media' : '/media', false, true],
    [win ? 'C:\\Media\\' : '/media/', false, true],
    [win ? 'C:\\Media\\.' : '/media/.', false, true],
    [win ? 'C:\\Other\\clip.mp4' : '/other/clip.mp4', false, false],
    [win ? 'C:\\Media-old\\clip.mp4' : '/media-old/clip.mp4', false, false],
    [win ? 'C:\\Media\\..\\clip.mp4' : '/media/../clip.mp4', false, false],
    [win ? 'C:\\Media\\..data\\clip.mp4' : '/media/..data/clip.mp4', true, true],
    [win ? 'C:\\Other\\..\\Media\\clip.mp4' : '/other/../media/clip.mp4', true, true],
    [win ? 'Media\\clip.mp4' : 'media/clip.mp4', false, false],
  ] as const)('%s -> strict %s, includeRoot %s', ([filePath, strict, inclusive]) => {
    expect(containsPath(root, filePath, { platform })).toBe(strict);
    expect(containsPath(root, filePath, { platform, includeRoot: true })).toBe(inclusive);
  });

  it('ignores a trailing separator on the root', () => {
    expect(containsPath(win ? 'C:\\Media\\' : '/media/', win ? 'C:\\Media\\clip.mp4' : '/media/clip.mp4', { platform })).toBe(true);
  });

  it('treats everything below the filesystem root as contained', () => {
    const top = win ? 'C:\\' : '/';
    expect(containsPath(top, win ? 'C:\\clip.mp4' : '/clip.mp4', { platform })).toBe(true);
    expect(containsPath(top, top, { platform })).toBe(false);
    expect(containsPath(top, top, { platform, includeRoot: true })).toBe(true);
  });
});

describe('containsPath with Windows rules', () => {
  const platform = 'win32';

  it.for([
    ['C:\\Media', 'c:\\media\\clip.mp4'],
    ['c:\\media', 'C:\\Media\\Clip.MP4'],
    ['C:\\Media', 'c:/MEDIA/day/clip.mp4'],
    ['C:/media/', 'C:\\Media\\clip.mp4'],
    ['\\\\NAS\\Share\\Drone', '\\\\nas\\share\\drone\\clip.mp4'],
    ['//nas/share', '\\\\NAS\\Share\\clip.mp4'],
  ] as const)('matches %s and %s regardless of case and separators', ([root, filePath]) => {
    expect(containsPath(root, filePath, { platform })).toBe(true);
  });

  it.for([
    ['C:\\Media', 'D:\\Media\\clip.mp4'],
    ['\\\\nas\\share', '\\\\nas\\other\\clip.mp4'],
    ['C:\\Media', '\\\\nas\\share\\Media\\clip.mp4'],
  ] as const)('separates %s from %s on another drive or share', ([root, filePath]) => {
    expect(containsPath(root, filePath, { platform })).toBe(false);
  });

  it('includes the root itself only when asked, in any case', () => {
    expect(containsPath('C:\\Media', 'c:\\MEDIA\\', { platform })).toBe(false);
    expect(containsPath('C:\\Media', 'c:\\MEDIA\\', { platform, includeRoot: true })).toBe(true);
  });
});

describe('containsPath with POSIX rules', () => {
  it('keeps case and backslashes significant', () => {
    expect(containsPath('/media', '/Media/clip.mp4', { platform: 'darwin' })).toBe(false);
    expect(containsPath('/media', '/media\\clip.mp4', { platform: 'linux' })).toBe(false);
  });
});

describe('absolutePathPlatform', () => {
  it.for([
    ['C:\\Media', 'win32'],
    ['d:/media', 'win32'],
    ['\\\\nas\\share', 'win32'],
    ['/media', 'posix'],
    ['/', 'posix'],
  ] as const)('%s uses %s rules', ([absolutePath, expected]) => {
    expect(absolutePathPlatform(absolutePath)).toBe(expected);
  });
});
