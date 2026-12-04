// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { useEffect, useLayoutEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { useLatestRef } from '../../ui/hooks/useLatestRef.js';

afterEach(cleanup);

describe('useLatestRef', () => {
  it('starts with the initial value', () => {
    const { result } = renderHook(() => useLatestRef(1));
    expect(result.current.current).toBe(1);
  });

  it('keeps one ref object and tracks the latest value across renders', () => {
    const { result, rerender } = renderHook(({ value }) => useLatestRef(value), {
      initialProps: { value: 'a' },
    });
    const ref = result.current;
    rerender({ value: 'b' });
    expect(result.current).toBe(ref);
    expect(ref.current).toBe('b');
  });

  it('is current before later layout and passive effects of the same commit run', () => {
    const seen: string[] = [];
    const { rerender } = renderHook(
      ({ value }) => {
        const ref = useLatestRef(value);
        useLayoutEffect(() => {
          seen.push(`layout:${ref.current}`);
        });
        useEffect(() => {
          seen.push(`passive:${ref.current}`);
        });
      },
      { initialProps: { value: 'a' } },
    );
    rerender({ value: 'b' });
    expect(seen).toEqual(['layout:a', 'passive:a', 'layout:b', 'passive:b']);
  });
});
