import { describe, expect, it } from 'vitest';

import {
  assertSegmentFiltersAllowVideo,
  assertVideoInput,
  assertVideoMediaType,
  resolveMediaType,
} from '../src/media-type.js';

describe('resolveMediaType', () => {
  it.each([
    ['video', 'video'], ['photo', 'photo'], ['all', undefined], [undefined, undefined],
  ] as const)('maps %j to %j', (filter, expected) => {
    expect(resolveMediaType(filter)).toBe(expected);
  });
});

describe('assertVideoInput', () => {
  it.each([['clip.MP4'], [['a.mp4', 'b.MOV']], [[]]])('accepts video inputs %j', (inputs) => {
    expect(() => assertVideoInput('extract-frame', inputs, 'still-image')).not.toThrow();
  });

  it.each([
    ['DJI_0001.JPG', 'still-image', 'extract-frame only supports video recordings; photos are already still images'],
    [['a.mp4', 'b.jpeg'], 'no-footage', 'extract-frame only supports video recordings; photos have no footage to render'],
    [['raw.dng'], 'no-markers', 'extract-frame only supports video recordings; photos have no timeline markers'],
  ] as const)('rejects photo inputs %j', (inputs, limitation, message) => {
    expect(() => assertVideoInput('extract-frame', inputs, limitation)).toThrow(message);
  });
});

describe('assertVideoMediaType', () => {
  it.each(['video', 'all', undefined] as const)('accepts %j', (mediaType) => {
    expect(() => assertVideoMediaType('export_markers', mediaType)).not.toThrow();
  });

  it('rejects the photo media type', () => {
    expect(() => assertVideoMediaType('export_markers', 'photo'))
      .toThrow('export_markers only supports video recordings; photos have no kinematic shot segments');
  });
});

describe('assertSegmentFiltersAllowVideo', () => {
  it.each([
    {}, { mediaType: 'photo' }, { mediaType: 'video', segmentType: 'orbit' }, { mediaType: 'all', minSmoothness: 0.5 },
  ] as const)('accepts %j', (filters) => {
    expect(() => assertSegmentFiltersAllowVideo(filters)).not.toThrow();
  });

  it.each([
    { mediaType: 'photo', segmentType: 'orbit' }, { mediaType: 'photo', minSmoothness: 0 },
  ] as const)('rejects %j', (filters) => {
    expect(() => assertSegmentFiltersAllowVideo(filters))
      .toThrow('shot segment filters only apply to video recordings; photos have no kinematic shot segments');
  });
});
