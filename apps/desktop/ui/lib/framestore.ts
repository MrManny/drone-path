/** Read side of the playhead frame store; leaves subscribe with `useSyncExternalStore`. */
export interface FrameSource {
  get: () => number;
  subscribe: (listener: () => void) => () => void;
}

export interface FrameStore extends FrameSource {
  set: (frame: number) => void;
}

/** Publishes the playhead frame outside React state so per-frame updates only reach subscribers. */
export function createFrameStore(initialFrame: number): FrameStore {
  let frame = initialFrame;
  const listeners = new Set<() => void>();
  return {
    get: () => frame,
    set: (next) => {
      if (next === frame) return;
      frame = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
