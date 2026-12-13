interface ThumbPlan {
  count: number;
  frames: number[];
}

const THUMB_STRIDE = 64;
const THUMB_GAP = 2;
const CELL_VERTICAL_PADDING = 4;
const DEFAULT_ASPECT = 16 / 9;
export const TARGET_THUMBS = 12;
const MAX_DYNAMIC_THUMBS = 32;
export const CACHE_LIMIT = 4 * MAX_DYNAMIC_THUMBS;

function plannedThumbCount(trackWidth: number, frames: number, trackHeight = 0): number {
  if (frames <= 0 || trackWidth <= 0) return 0;
  if (trackHeight > 0) {
    const innerHeight = Math.max(1, trackHeight - CELL_VERTICAL_PADDING);
    const tileStride = Math.max(THUMB_STRIDE, innerHeight * DEFAULT_ASPECT + THUMB_GAP);
    return Math.min(MAX_DYNAMIC_THUMBS, Math.max(1, Math.round(trackWidth / tileStride)), frames);
  }
  return Math.min(TARGET_THUMBS, Math.floor(trackWidth / THUMB_STRIDE), frames);
}

export function thumbPlan(trackWidth: number, frames: number, trackHeight = 0): ThumbPlan {
  const count = plannedThumbCount(trackWidth, frames, trackHeight);
  if (count === 0) return { count: 0, frames: [] };
  if (count === 1) return { count: 1, frames: [0] };
  const picked: number[] = [];
  for (let i = 0; i < count; i += 1) {
    picked.push(Math.round((i * (frames - 1)) / (count - 1)));
  }
  return { count, frames: picked };
}

// Sample near the middle of each visible tile, using only frames in the viewport.
export function visibleThumbPlan(
  trackWidth: number,
  firstFrame: number,
  lastFrame: number,
  trackHeight = 0,
): number[] {
  const frames = lastFrame - firstFrame + 1;
  const count = plannedThumbCount(trackWidth, frames, trackHeight);
  return Array.from({ length: count }, (_, tile) => firstFrame + Math.floor((tile + 0.5) * frames / count));
}

export function sameFrames(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((frame, index) => frame === b[index]);
}

type GrabFrame = (frameIndex: number) => Promise<string | null>;
type ReleaseThumb = (url: string) => void;

interface FilmstripCacheOptions {
  grab: GrabFrame;
  release?: ReleaseThumb;
}

interface FillRun {
  readonly frames: readonly number[];
  readonly listeners: Set<(frame: number, url: string) => void>;
  readonly pending: Set<number>;
  readonly onSettled: Set<() => void>;
}

const NO_FRAMES: ReadonlySet<number> = new Set();

export class FilmstripCache {
  readonly #grab: GrabFrame;
  readonly #release: ReleaseThumb;
  readonly #thumbs = new Map<number, string>();
  #wanted: ReadonlySet<number> = NO_FRAMES;
  #run: FillRun | null = null;
  #filling = false;
  #disposed = false;

  constructor(options: FilmstripCacheOptions) {
    this.#grab = options.grab;
    this.#release = options.release ?? (() => {});
  }

  get size(): number {
    return this.#thumbs.size;
  }

  load(
    frames: readonly number[],
    onThumb: (frame: number, url: string) => void,
    onSettled: () => void = () => {},
  ): void {
    this.#wanted = new Set(frames);
    const run = this.#run;
    const missing = frames.filter((frame) => !this.#thumbs.has(frame));
    if (
      run !== null &&
      sameFrames(run.frames, frames) &&
      missing.every((frame) => run.pending.has(frame))
    ) {
      this.#replay(frames, onThumb, run.pending);
      run.listeners.add(onThumb);
      run.onSettled.add(onSettled);
      return;
    }
    this.#replay(frames, onThumb, NO_FRAMES);
    if (missing.length === 0) {
      this.cancel();
      onSettled();
      return;
    }
    this.#run = {
      frames,
      listeners: new Set([onThumb]),
      pending: new Set(missing),
      onSettled: new Set([onSettled]),
    };
    if (!this.#filling) void this.#fill();
  }

  cancel(): void {
    this.#run = null;
  }

  dispose(): void {
    this.cancel();
    this.#disposed = true;
    for (const url of this.#thumbs.values()) this.#release(url);
    this.#thumbs.clear();
  }

  #replay(
    frames: readonly number[],
    onThumb: (frame: number, url: string) => void,
    owed: ReadonlySet<number>,
  ): void {
    for (const frame of new Set(frames)) {
      const url = this.#thumbs.get(frame);
      if (url !== undefined && !owed.has(frame)) onThumb(frame, url);
    }
  }

  // Finish the in-flight grab before taking work from the latest viewport.
  // Queueing even one seek per superseded plan can stall a fast pan.
  async #fill(): Promise<void> {
    this.#filling = true;
    try {
      while (this.#run !== null) {
        const run = this.#run;
        const frame = run.pending.values().next().value;
        if (frame === undefined) {
          this.#run = null;
          for (const settle of run.onSettled) settle();
          continue;
        }
        const url = this.#thumbs.get(frame) ?? await this.#grabOne(frame);
        run.pending.delete(frame);
        if (url === null || this.#run !== run) continue;
        for (const onThumb of run.listeners) onThumb(frame, url);
      }
    } finally {
      this.#filling = false;
    }
  }

  async #grabOne(frame: number): Promise<string | null> {
    const url = await this.#grab(frame).catch(() => null);
    if (url === null) return null;
    if (this.#disposed) {
      this.#release(url);
      return null;
    }
    this.#thumbs.set(frame, url);
    if (this.#thumbs.size > CACHE_LIMIT) {
      for (const [oldFrame, oldUrl] of this.#thumbs) {
        if (this.#wanted.has(oldFrame)) continue;
        this.#thumbs.delete(oldFrame);
        this.#release(oldUrl);
        break;
      }
    }
    return url;
  }
}
