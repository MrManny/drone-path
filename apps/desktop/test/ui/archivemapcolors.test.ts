// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { readArchiveMapColors } from '../../ui/lib/archivemapcolors.js';
import { mountDesktopStyles } from './stylesheet.js';

describe('readArchiveMapColors', () => {
  let stylesheet: HTMLStyleElement | undefined;

  afterEach(() => {
    stylesheet?.remove();
    document.documentElement.removeAttribute('style');
  });

  it('reads the accent and neutral map colors from the globals.css tokens', () => {
    stylesheet = mountDesktopStyles();
    expect(readArchiveMapColors(getComputedStyle(document.documentElement))).toEqual({
      selected: '#e87f54',
      hover: '#f0a967',
      outline: '#232323',
      marker: '#e8e8e8',
      track: 'rgba(232, 232, 232, 0.75)',
      offlineTrack: 'rgba(232, 232, 232, 0.68)',
      info: '#7fa3c4',
      danger: '#df5441',
    });
  });

  it('follows token overrides instead of fixed values', () => {
    stylesheet = mountDesktopStyles();
    document.documentElement.style.setProperty('--accent', ' #123456 ');
    document.documentElement.style.setProperty('--text-2', '#abcdef');
    const colors = readArchiveMapColors(getComputedStyle(document.documentElement));
    expect(colors.selected).toBe('#123456');
    expect(colors.track).toBe('#abcdef');
  });
});
