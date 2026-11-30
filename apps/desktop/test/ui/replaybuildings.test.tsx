// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReplayBuildingData, ReplayBuildingsResult } from '../../shared/ipc.js';
import { ReplayBuildings } from '../../ui/components/ReplayBuildings.js';

const bounds = { minLat: 46, maxLat: 46.01, minLon: 14, maxLon: 14.01 };
const data: ReplayBuildingData = { type: 'FeatureCollection', features: [{
  type: 'Feature', properties: { height: 6 }, geometry: { type: 'Polygon', coordinates: [] },
}] };
const bridge = vi.hoisted(() => ({
  loadReplayBuildings: vi.fn<(id: string, bounds: object) => Promise<ReplayBuildingsResult>>(),
  cancelReplayBuildings: vi.fn<(id: string) => Promise<void>>(async () => {}),
}));

vi.mock('../../ui/lib/backend.js', () => ({ appBridge: () => bridge, tryAppBridge: () => bridge }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('requests only on opt-in, displays attribution, and hides loaded buildings', async () => {
  const display = vi.fn();
  const onCredit = vi.fn();
  const controls = { bounds, display };
  bridge.loadReplayBuildings.mockResolvedValue({ ok: true, data });
  render(<ReplayBuildings controls={controls} onCredit={onCredit} />);
  const button = screen.getByRole('button', { name: 'Buildings' });
  expect(button.textContent).toBe('');
  expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  expect(button.getAttribute('title')).toContain('FOSSGIS');
  expect(bridge.loadReplayBuildings).not.toHaveBeenCalled();
  expect(button.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(button);
  await waitFor(() => expect(onCredit).toHaveBeenCalledExactlyOnceWith(controls));
  expect(bridge.loadReplayBuildings).toHaveBeenCalledExactlyOnceWith(expect.any(String), bounds);
  expect(display).toHaveBeenCalledExactlyOnceWith(data);
  fireEvent.click(button);
  expect(display).toHaveBeenLastCalledWith(null);
  expect(onCredit).toHaveBeenLastCalledWith(null);
  expect(button.getAttribute('aria-pressed')).toBe('false');
});

it('cancels a pending load on exit and ignores the obsolete response', async () => {
  const display = vi.fn();
  const { promise, resolve } = Promise.withResolvers<ReplayBuildingsResult>();
  bridge.loadReplayBuildings.mockReturnValue(promise);
  const view = render(<ReplayBuildings controls={{ bounds, display }} onCredit={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Buildings' }));
  expect(screen.getByText('Loading buildings…')).toBeTruthy();
  view.unmount();
  const id = bridge.loadReplayBuildings.mock.calls[0][0];
  expect(bridge.cancelReplayBuildings).toHaveBeenCalledExactlyOnceWith(id);
  await act(async () => resolve({ ok: true, data }));
  expect(display).not.toHaveBeenCalled();
});

it('warns about provider failure and does not automatically retry', async () => {
  bridge.loadReplayBuildings.mockRejectedValue(new Error('offline'));
  render(<ReplayBuildings controls={{ bounds, display: vi.fn() }} onCredit={vi.fn()} />);
  const button = screen.getByRole('button', { name: 'Buildings' });
  fireEvent.click(button);
  expect(await screen.findByText('Buildings unavailable. You can continue reviewing the flight.')).toBeTruthy();
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(bridge.loadReplayBuildings).toHaveBeenCalledOnce();
});
