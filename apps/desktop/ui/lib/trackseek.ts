/** Seeking playback from the Review map's flight path. */
export interface TrackSeek {
  fps: number;
  seekTo: (frame: number) => void;
}
