// @vitest-environment jsdom
import type { ReactElement } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useStripTelemetry } from '../../ui/hooks/useStripTelemetry.js';
import type { FrameSource } from '../../ui/lib/framestore.js';
import { createFrameStore } from '../../ui/lib/framestore.js';
import type { StripTelemetry, TelemetrySource } from '../../ui/lib/stripreadout.js';

const SOURCE: TelemetrySource = {
  hud: { heading: false, alt: true, speed: true },
  speed: [0, 0.04, 2.5, null],
  alt: [0, 0.2, -4.4, 9],
};

let latest: StripTelemetry;

function Probe({
  source,
  frame,
  onRender,
}: {
  source?: TelemetrySource;
  frame?: FrameSource;
  onRender?: () => void;
}): ReactElement {
  onRender?.();
  latest = useStripTelemetry(source, frame);
  return <span />;
}

afterEach(() => {
  cleanup();
});

describe('useStripTelemetry', () => {
  it('reads frame 0 when no frame source is given', () => {
    render(<Probe source={{ ...SOURCE, speed: [1.25], alt: [12.6] }} />);
    expect(latest).toEqual({ speed: '1.3', alt: '13' });
  });

  it('follows the frame store and re-renders only when the formatted values change', () => {
    const store = createFrameStore(0);
    const renders = vi.fn();
    render(<Probe source={SOURCE} frame={store} onRender={renders} />);
    expect(latest).toEqual({ speed: '0.0', alt: '0' });
    const first = latest;
    const countAfterMount = renders.mock.calls.length;

    act(() => store.set(1));
    expect(latest).toBe(first);
    expect(renders.mock.calls.length).toBe(countAfterMount);

    act(() => store.set(2));
    expect(latest).toEqual({ speed: '2.5', alt: '-4' });
    expect(renders.mock.calls.length).toBe(countAfterMount + 1);

    act(() => store.set(3));
    expect(latest).toEqual({ speed: null, alt: '9' });
  });

  it('recomputes at the current frame when the telemetry source changes', () => {
    const store = createFrameStore(2);
    const { rerender } = render(<Probe source={SOURCE} frame={store} />);
    expect(latest).toEqual({ speed: '2.5', alt: '-4' });
    rerender(<Probe source={{ ...SOURCE, hud: { ...SOURCE.hud, speed: false } }} frame={store} />);
    expect(latest).toEqual({ speed: null, alt: '-4' });
  });
});
