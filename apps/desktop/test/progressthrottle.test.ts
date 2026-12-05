import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProgressThrottle } from '../src/progressthrottle.js';

describe('createProgressThrottle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the first value immediately and collapses a burst into one trailing send', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>((value) => emitted.push(value), 100);

    for (let i = 1; i <= 1000; i += 1) throttle.push(i);
    expect(emitted).toEqual([1]);

    vi.advanceTimersByTime(100);
    expect(emitted).toEqual([1, 1000]);
  });

  it('sends values spaced by at least the interval as they arrive', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>((value) => emitted.push(value), 100);

    throttle.push(1);
    vi.advanceTimersByTime(150);
    throttle.push(2);
    vi.advanceTimersByTime(100);
    throttle.push(3);

    expect(emitted).toEqual([1, 2, 3]);
  });

  it('flush sends the pending latest value once and clears the trailing timer', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>((value) => emitted.push(value), 100);

    throttle.push(1);
    throttle.push(2);
    throttle.push(3);
    throttle.flush();
    expect(emitted).toEqual([1, 3]);

    throttle.flush();
    vi.advanceTimersByTime(500);
    expect(emitted).toEqual([1, 3]);
  });

  it('cancel drops the pending value', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>((value) => emitted.push(value), 100);

    throttle.push(1);
    throttle.push(2);
    throttle.cancel();
    vi.advanceTimersByTime(500);
    expect(emitted).toEqual([1]);
  });
});
