// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
  it('renders the 3D scene host without in-map attribution', () => {
    const { container } = render(
      <ReplayIsland
        data={{} as SceneData}
        altitude={[]}
        onFrame={vi.fn()}
        onReady={vi.fn()}
        onFailure={vi.fn()}
      />,
    );
    expect(screen.getByRole('group', { name: '3D flight replay' })).toBeTruthy();
    expect(container.querySelector('.replay-attribution')).toBeNull();
  });
});
