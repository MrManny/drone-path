import { isPhoto } from 'drone-path-archive/scanner';
import type { MediaType } from 'drone-path-archive/scanner';

export const MEDIA_TYPE_FILTERS = ['video', 'photo', 'all'] as const;

export type MediaTypeFilter = (typeof MEDIA_TYPE_FILTERS)[number];

const PHOTO_LIMITATIONS = {
  'still-image': 'photos are already still images',
  'no-footage': 'photos have no footage to render',
  'no-segments': 'photos have no kinematic shot segments',
  'no-markers': 'photos have no timeline markers',
} as const;

export type PhotoLimitation = keyof typeof PHOTO_LIMITATIONS;

export interface SegmentFilterArgs {
  mediaType?: MediaTypeFilter;
  segmentType?: string;
  minSmoothness?: number;
}

export function resolveMediaType(value: MediaTypeFilter | undefined): MediaType | undefined {
  return value === 'all' ? undefined : value;
}

function videoOnlyError(subject: string, limitation: PhotoLimitation): Error {
  return new Error(`${subject} only supports video recordings; ${PHOTO_LIMITATIONS[limitation]}`);
}

export function assertVideoInput(subject: string, inputs: string | readonly string[], limitation: PhotoLimitation): void {
  const paths = typeof inputs === 'string' ? [inputs] : inputs;
  if (paths.some((input) => isPhoto(input))) throw videoOnlyError(subject, limitation);
}

export function assertVideoMediaType(subject: string, mediaType: MediaTypeFilter | undefined): void {
  if (mediaType === 'photo') throw videoOnlyError(subject, 'no-segments');
}

export function assertSegmentFiltersAllowVideo({ mediaType, segmentType, minSmoothness }: SegmentFilterArgs): void {
  if (mediaType === 'photo' && (segmentType !== undefined || minSmoothness !== undefined)) {
    throw new Error(`shot segment filters only apply to video recordings; ${PHOTO_LIMITATIONS['no-segments']}`);
  }
}
