// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReplayBuildingData, ReplayBuildingsResult, ReplayTreeInstance } from '../../shared/ipc.js';
import { ReplayBuildings } from '../../ui/components/ReplayBuildings.js';

const bounds = { minLat: 46, maxLat: 46.01, minLon: 14, maxLon: 14.01 };
const data: ReplayBuildingData = { type: 'FeatureCollection', features: [{
  type: 'Feature', properties: { height: 6 }, geometry: { type: 'Polygon', coordinates: [] },
}] };
const emptyBuildings: ReplayBuildingData = { type: 'FeatureCollection', features: [] };
const sampleTrees: ReplayTreeInstance[] = [{
  lon: 14.005, lat: 46.005, height: 12, crown: 6, species: 'broadleaved', variant: 0, yaw: 0, tint: 1,
}];
const bridge = vi.hoisted(() => ({
  loadReplayBuildings: vi.fn<(id: string, bounds: object) => Promise<ReplayBuildingsResult>>(),
  cancelReplayBuildings: vi.fn<(id: string) => Promise<void>>(async () => {}),
}));

vi.mock('../../ui/lib/backend.js', () => ({ appBridge: () => bridge, tryAppBridge: () => bridge }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('requests only on opt-in, displays attribution, and hides loaded buildings and trees', async () => {
  const display = vi.fn();
  const onCredit = vi.fn();
  const controls = { bounds, display };
  bridge.loadReplayBuildings.mockResolvedValue({ ok: true, data, trees: sampleTrees });
  render(<ReplayBuildings controls={controls} onCredit={onCredit} />);
  const button = screen.getByRole('button', { name: 'Buildings & trees' });
  expect(button.textContent).toBe('');
  expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  expect(button.getAttribute('title')).toContain('FOSSGIS');
  expect(bridge.loadReplayBuildings).not.toHaveBeenCalled();
  expect(button.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(button);
  await waitFor(() => expect(onCredit).toHaveBeenCalledExactlyOnceWith(controls));
  expect(bridge.loadReplayBuildings).toHaveBeenCalledExactlyOnceWith(expect.any(String), bounds);
  expect(display).toHaveBeenCalledExactlyOnceWith(data, sampleTrees);
  fireEvent.click(button);
  expect(display).toHaveBeenLastCalledWith(null);
  expect(onCredit).toHaveBeenLastCalledWith(null);
  expect(button.getAttribute('aria-pressed')).toBe('false');
});

it('displays vegetation and attribution even when no buildings are present', async () => {
  const display = vi.fn();
  const onCredit = vi.fn();
  const controls = { bounds, display };
  bridge.loadReplayBuildings.mockResolvedValue({ ok: true, data: emptyBuildings, trees: sampleTrees });
  render(<ReplayBuildings controls={controls} onCredit={onCredit} />);
  fireEvent.click(screen.getByRole('button', { name: 'Buildings & trees' }));
  await waitFor(() => expect(onCredit).toHaveBeenCalledExactlyOnceWith(controls));
  expect(display).toHaveBeenCalledExactlyOnceWith(emptyBuildings, sampleTrees);
});

it('cancels a pending load on exit and ignores the obsolete response', async () => {
  const display = vi.fn();
  const { promise, resolve } = Promise.withResolvers<ReplayBuildingsResult>();
  bridge.loadReplayBuildings.mockReturnValue(promise);
  const view = render(<ReplayBuildings controls={{ bounds, display }} onCredit={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Buildings & trees' }));
  expect(screen.getByText('Loading buildings & trees…')).toBeTruthy();
  view.unmount();
  const id = bridge.loadReplayBuildings.mock.calls[0][0];
  expect(bridge.cancelReplayBuildings).toHaveBeenCalledExactlyOnceWith(id);
  await act(async () => resolve({ ok: true, data, trees: [] }));
  expect(display).not.toHaveBeenCalled();
});

it('warns about provider failure and does not automatically retry', async () => {
  bridge.loadReplayBuildings.mockRejectedValue(new Error('offline'));
  render(<ReplayBuildings controls={{ bounds, display: vi.fn() }} onCredit={vi.fn()} />);
  const button = screen.getByRole('button', { name: 'Buildings & trees' });
  fireEvent.click(button);
  expect(await screen.findByText('Buildings & trees unavailable. You can continue reviewing the flight.')).toBeTruthy();
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(bridge.loadReplayBuildings).toHaveBeenCalledOnce();
});
