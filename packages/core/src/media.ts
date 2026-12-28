export const MEDIA_TYPES = ['video', 'photo'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

// Records indexed before photo support carry no media type; they are all videos.
export const DEFAULT_MEDIA_TYPE: MediaType = 'video';

const PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.dng'];

export function isPhoto(name: string): boolean {
  const lower = name.toLowerCase();
  return PHOTO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function mediaTypeOf(file: string): MediaType {
  return isPhoto(file) ? 'photo' : 'video';
}
