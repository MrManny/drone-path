// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  it('hides the Folders trigger and popover when no watched folders are configured', () => {
    const onCloseFolders = vi.fn();
    render(<DesktopTopBar {...makeProps({ roots: [], foldersOpen: true, onCloseFolders })} />);

    expect(screen.queryByRole('button', { name: /Folders/ })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Watched Folders' })).toBeNull();
    expect(onCloseFolders).toHaveBeenCalledTimes(1);
  });

  it('renders the Folders trigger and popover when watched folders are configured', () => {
    const onToggleFolders = vi.fn();
    const root = 'E:\\Drone\\Coast';
    const { rerender } = render(
      <DesktopTopBar
        {...makeProps({
          roots: [root],
          folderClipCounts: new Map([[root, 3]]),
          totalLibraryFlights: 1,
          totalLibraryClips: 3,
          foldersOpen: false,
          onToggleFolders,
        })}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Folders \(1\)/ });
    expect(trigger.textContent).toContain('1 flight · 3 clips');
    expect(screen.queryByRole('dialog', { name: 'Watched Folders' })).toBeNull();

    fireEvent.click(trigger);
    expect(onToggleFolders).toHaveBeenCalledTimes(1);

    rerender(
      <DesktopTopBar
        {...makeProps({
          roots: [root],
          folderClipCounts: new Map([[root, 3]]),
          totalLibraryFlights: 1,
          totalLibraryClips: 3,
          foldersOpen: true,
          onToggleFolders,
        })}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Watched Folders' });
    expect(within(dialog).getByText(/Online · 3 clips/)).toBeTruthy();
  });

  it('closes foldersOpen automatically when the last watched folder is removed', () => {
    const onRemoveFolder = vi.fn();
    const onCloseFolders = vi.fn();
    const root = 'E:\\Drone\\Coast';
    const base = makeProps({
      roots: [root],
      folderClipCounts: new Map([[root, 2]]),
      totalLibraryFlights: 1,
      totalLibraryClips: 2,
      foldersOpen: true,
      onRemoveFolder,
      onCloseFolders,
    });

    const { rerender } = render(<DesktopTopBar {...base} />);
    const dialog = screen.getByRole('dialog', { name: 'Watched Folders' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Coast' }));
    expect(onRemoveFolder).toHaveBeenCalledWith(root);
    expect(onCloseFolders).not.toHaveBeenCalled();

    rerender(<DesktopTopBar {...base} roots={[]} />);
    expect(screen.queryByRole('button', { name: /Folders/ })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Watched Folders' })).toBeNull();
    expect(onCloseFolders).toHaveBeenCalledTimes(1);
  });
});
