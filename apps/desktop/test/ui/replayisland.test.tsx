// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SceneData } from 'drone-path-engine/renderer/scene';
import { ReplayIsland } from '../../ui/components/ReplayIsland.js';

vi.mock('../../ui/lib/replayscene.js', () => ({
  createReplayScene: () => ({
    setFrame: vi.fn(),
    dispose: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ReplayIsland', () => {
  it('renders the 3D scene host without in-map attribution links', () => {
    render(
      <ReplayIsland
        data={{} as SceneData}
        altitude={[]}
        onFrame={vi.fn()}
        onReady={vi.fn()}
        onFailure={vi.fn()}
      />,
    );
    const mapRegion = screen.getByRole('group', { name: '3D flight replay' });
    expect(within(mapRegion).queryByRole('link')).toBeNull();
    expect(screen.queryByRole('link', { name: /Mapterhorn|EOxCloudless|OpenStreetMap/ })).toBeNull();
  });
});
