// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ZoomStepper } from '../../ui/components/ZoomStepper.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderStepper(visibleZoom: number, onStep = vi.fn()) {
  const view = render(
    <ZoomStepper
      visibleZoom={visibleZoom}
      style="satellite"
      onStep={onStep}
    />,
  );
  return { ...view, onStep };
}

describe('ZoomStepper (#270)', () => {
  it('renders the step buttons in a labeled group', () => {
    renderStepper(15);
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
  });

  it('steps one level per press', () => {
    const { onStep } = renderStepper(14);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(onStep).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(onStep).toHaveBeenCalledWith(-1);
    expect(onStep).toHaveBeenCalledTimes(2);
  });

  it('shows the real key in the button titles (#271)', () => {
    renderStepper(14);
    expect(screen.getByRole('button', { name: 'Zoom in' }).getAttribute('title')).toBe(
      'Zoom the map in one level (+)',
    );
    expect(screen.getByRole('button', { name: 'Zoom out' }).getAttribute('title')).toBe(
      'Zoom the map out one level (-)',
    );
  });

  it('marks zooming in at the maximum disabled but keeps the button focusable (#271)', () => {
    renderStepper(19);
    const zoomIn = screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom in' });
    expect(zoomIn.getAttribute('aria-disabled')).toBe('true');
    expect(zoomIn.disabled).toBe(false);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' }).getAttribute(
        'aria-disabled',
      ),
    ).toBeNull();
  });

  it('marks zooming out at the floor disabled but keeps the button focusable (#271)', () => {
    renderStepper(2);
    const zoomOut = screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' });
    expect(zoomOut.getAttribute('aria-disabled')).toBe('true');
    expect(zoomOut.disabled).toBe(false);
    expect(zoomOut.getAttribute('title')).toBe('Already zoomed all the way out');
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom in' }).getAttribute(
        'aria-disabled',
      ),
    ).toBeNull();
  });

  it('keeps both buttons live between the limits', () => {
    renderStepper(15);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom in' }).getAttribute(
        'aria-disabled',
      ),
    ).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' }).getAttribute(
        'aria-disabled',
      ),
    ).toBeNull();
  });

  it('silently ignores a press at the maximum', () => {
    const { onStep } = renderStepper(19);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(onStep).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('routes a press at the minimum through onStep so the caller can announce it', () => {
    const { onStep } = renderStepper(2);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(onStep).toHaveBeenCalledWith(-1);
  });
});
