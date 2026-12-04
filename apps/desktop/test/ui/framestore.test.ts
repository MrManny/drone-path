import { describe, expect, it, vi } from 'vitest';

import { createFrameStore } from '../../ui/lib/framestore.js';

describe('createFrameStore', () => {
  it('starts at the initial frame and notifies subscribers on each new frame', () => {
    const store = createFrameStore(5);
    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.get()).toBe(5);
    store.set(6);
    store.set(7);
    expect(store.get()).toBe(7);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('skips notifications when the frame does not change', () => {
    const store = createFrameStore(3);
    const listener = vi.fn();
    store.subscribe(listener);
    store.set(3);
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops notifying a listener once it unsubscribes', () => {
    const store = createFrameStore(0);
    const kept = vi.fn();
    const dropped = vi.fn();
    store.subscribe(kept);
    const unsubscribe = store.subscribe(dropped);
    unsubscribe();
    store.set(1);
    expect(kept).toHaveBeenCalledTimes(1);
    expect(dropped).not.toHaveBeenCalled();
  });
});
