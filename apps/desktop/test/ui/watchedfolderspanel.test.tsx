// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WatchedFoldersPanel } from '../../ui/components/WatchedFoldersPanel.js';

afterEach(cleanup);

describe('WatchedFoldersPanel', () => {
  it('renders folders, offline badges, scan status, and triggers add/rescan/cancel/remove', () => {
    const onAddFolder = vi.fn();
    const onRemoveFolder = vi.fn();
    const onRescan = vi.fn();
    const onCancelScan = vi.fn();
    const onPruneOffline = vi.fn(async () => 0);

    const { rerender } = render(
      <WatchedFoldersPanel
        roots={['E:\\Drone\\Flights', 'F:\\SDCard']}
        offlineRoots={new Set(['F:\\SDCard'])}
        offlineCount={2}
        scanning={false}
        pruning={false}
        lastPrunedCount={null}
        scanProgress={null}
        error={null}
        onAddFolder={onAddFolder}
        onRemoveFolder={onRemoveFolder}
        onRescan={onRescan}
        onCancelScan={onCancelScan}
        onPruneOffline={onPruneOffline}
        onDismissPruneStatus={vi.fn()}
        onDismissError={vi.fn()}
      />,
    );

    expect(screen.getByText('Flights')).toBeTruthy();
    expect(screen.getByText('Offline')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add folder…' }));
    expect(onAddFolder).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Rescan' }));
    expect(onRescan).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remove SDCard' }));
    expect(onRemoveFolder).toHaveBeenCalledWith('F:\\SDCard');

    rerender(
      <WatchedFoldersPanel
        roots={['E:\\Drone\\Flights']}
        offlineRoots={new Set()}
        offlineCount={0}
        scanning={true}
        pruning={false}
        lastPrunedCount={null}
        scanProgress={{ phase: 'scanning', scanned: 2, currentPath: 'E:\\Drone\\Flights\\DJI_0002.MP4', status: 'running' }}
        error={null}
        onAddFolder={onAddFolder}
        onRemoveFolder={onRemoveFolder}
        onRescan={onRescan}
        onCancelScan={onCancelScan}
        onPruneOffline={onPruneOffline}
        onDismissPruneStatus={vi.fn()}
        onDismissError={vi.fn()}
      />,
    );

    expect(screen.getByRole('status').textContent).toBe('Scanning… 2 · DJI_0002.MP4');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(onCancelScan).toHaveBeenCalledTimes(1);
  });
});
