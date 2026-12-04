import { describe, expect, it } from 'vitest';

import { createRequestSequence } from '../../ui/lib/requestsequence.js';

describe('createRequestSequence', () => {
  it('keeps only the newest request current', () => {
    const sequence = createRequestSequence();
    const first = sequence.next();
    expect(first()).toBe(true);
    const second = sequence.next();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it('invalidates the in-flight request without starting a new one', () => {
    const sequence = createRequestSequence();
    const pending = sequence.next();
    sequence.invalidate();
    expect(pending()).toBe(false);
    expect(sequence.next()()).toBe(true);
  });

  it('tracks independent sequences separately', () => {
    const a = createRequestSequence();
    const b = createRequestSequence();
    const guardA = a.next();
    b.next();
    b.invalidate();
    expect(guardA()).toBe(true);
  });
});
