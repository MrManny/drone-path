import { describe, expect, it } from 'vitest';

import { DEFAULT_MEDIA_TYPE, MEDIA_TYPES, isPhoto, mediaTypeOf } from '../src/media.js';

describe('media', () => {
  it.for([
    ['DJI_0001.JPG', true],
    ['shot.jpeg', true],
    ['raw.DNG', true],
    ['DJI_0001.MP4', false],
    ['notes.jpg.txt', false],
  ] as const)('classifies %s as photo=%s', ([name, photo]) => {
    expect(isPhoto(name)).toBe(photo);
    expect(mediaTypeOf(name)).toBe(photo ? 'photo' : 'video');
  });

  it('defaults to a known media type', () => {
    expect(MEDIA_TYPES).toContain(DEFAULT_MEDIA_TYPE);
    expect(DEFAULT_MEDIA_TYPE).toBe('video');
  });
});
