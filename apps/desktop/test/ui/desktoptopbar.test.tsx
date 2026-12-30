// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DesktopTopBar, type DesktopTopBarProps } from '../../ui/components/DesktopTopBar.js';

afterEach(cleanup);

function makeProps(overrides: Partial<DesktopTopBarProps> = {}): DesktopTopBarProps {
  return {
    mode: 'atlas',
    onModeChange: vi.fn(),
    roots: [],
    offlineRoots: new Set(),
    folderClipCounts: new Map(),
    totalLibraryFlights: 0,
    totalLibraryClips: 0,
    offlineCount: 0,
    scanning: false,
    pruning: false,
    lastPrunedCount: null,
    error: null,
    foldersOpen: false,
    onToggleFolders: vi.fn(),
    onCloseFolders: vi.fn(),
    onAddFolder: vi.fn(),
    onRemoveFolder: vi.fn(),
    onRescan: vi.fn(),
    onPruneOffline: vi.fn(async () => 0),
    onDismissPruneStatus: vi.fn(),
    onDismissError: vi.fn(),
    ...overrides,
  };
}

describe('DesktopTopBar', () => {
  it('renders the Drone Path brand icon at 36 px and returns to Atlas when clicked', () => {
    const onModeChange = vi.fn();
    render(<DesktopTopBar {...makeProps({ mode: 'player', onModeChange })} />);

    const brandButton = screen.getByRole('button', { name: 'Drone Path' });
    const logo = brandButton.querySelector('svg');
    expect(logo).toBeTruthy();
    expect(logo?.getAttribute('width')).toBe('36');
    expect(logo?.getAttribute('height')).toBe('36');

    fireEvent.click(brandButton);
    expect(onModeChange).toHaveBeenCalledWith('atlas');
  });
});
