// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadTranslator } from '../../shared/desktop-i18n/loader.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import { SettingsDialog } from '../../ui/components/SettingsDialog.js';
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

    expect(screen.getByRole('status').textContent).toBe('Scanning… 2 files');
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(screen.getByRole('status').parentElement!);
    expect(screen.getByRole('tooltip').textContent).toBe('DJI_0002.MP4');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Rescan' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(onCancelScan).toHaveBeenCalledTimes(1);

    rerender(
      <WatchedFoldersPanel
        roots={['E:\\Drone\\Flights']}
        offlineRoots={new Set()}
        offlineCount={0}
        scanning={false}
        pruning={false}
        lastPrunedCount={null}
        scanProgress={{ phase: 'done', scanned: 2, status: 'done' }}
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
    expect(screen.getByRole('status').textContent).toBe('Indexed 2 recordings.');
    expect(screen.queryByRole('button', { name: 'Cancel scan' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Rescan' }).disabled).toBe(false);
  });

  it('moves dialog focus when toggling prune confirmation inside SettingsDialog (#501)', () => {
    render(
      <SettingsDialog
        preference={null}
        saving={false}
        error={false}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        folders={{
          roots: ['E:\\Drone\\Flights'],
          offlineRoots: new Set(['E:\\Drone\\Flights']),
          offlineCount: 2,
          scanning: false,
          pruning: false,
          lastPrunedCount: null,
          scanProgress: null,
          error: null,
          onAddFolder: vi.fn(),
          onRemoveFolder: vi.fn(),
          onRescan: vi.fn(),
          onCancelScan: vi.fn(),
          onPruneOffline: vi.fn(async () => 2),
          onDismissPruneStatus: vi.fn(),
          onDismissError: vi.fn(),
        }}
      />,
    );

    const pruneButton = screen.getByRole('button', { name: 'Remove offline entries…' });
    pruneButton.focus();
    fireEvent.click(pruneButton);

    const cancelButton = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancelButton);

    fireEvent.click(cancelButton);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Remove offline entries…' }),
    );
  });

  it('middle-shortens similar paths, selects full path on focus including offline, and disambiguates Remove labels (#863)', () => {
    const bridgeRoot = 'C:\\Users\\alice\\AppData\\Local\\Temp\\pw-run-1234\\BridgeInspection\\2026\\DCIM';
    const harborRoot = 'C:\\Users\\alice\\AppData\\Local\\Temp\\pw-run-1234\\HarborInspection\\2026\\DCIM';
    const shortRoot = 'F:\\SDCard';
    const onRemoveFolder = vi.fn();

    render(
      <WatchedFoldersPanel
        roots={[bridgeRoot, harborRoot, shortRoot]}
        offlineRoots={new Set([harborRoot])}
        offlineCount={1}
        scanning={false}
        pruning={false}
        lastPrunedCount={null}
        scanProgress={null}
        error={null}
        onAddFolder={vi.fn()}
        onRemoveFolder={onRemoveFolder}
        onRescan={vi.fn()}
        onCancelScan={vi.fn()}
        onPruneOffline={vi.fn(async () => 0)}
        onDismissPruneStatus={vi.fn()}
        onDismissError={vi.fn()}
      />,
    );

    const pathInputs = screen.getAllByRole<HTMLInputElement>('textbox');
    expect(pathInputs).toHaveLength(3);
    expect(pathInputs[0].value).toBe('C:\\…\\BridgeInspection\\2026\\DCIM');
    expect(pathInputs[1].value).toBe('C:\\…\\HarborInspection\\2026\\DCIM');
    expect(pathInputs[2].value).toBe(shortRoot);

    for (const [index, fullRoot] of [bridgeRoot, harborRoot, shortRoot].entries()) {
      expect(pathInputs[index].readOnly).toBe(true);
      expect(pathInputs[index].disabled).toBe(false);
      expect(pathInputs[index].title).toBe(fullRoot);
    }

    // Programmatic association via aria-labelledby and aria-describedby.
    expect(pathInputs[0].getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.getElementById(pathInputs[0].getAttribute('aria-labelledby')!)?.textContent).toBe('DCIM');
    expect(document.getElementById(pathInputs[0].getAttribute('aria-describedby')!)?.textContent).toBe('Available');
    expect(document.getElementById(pathInputs[1].getAttribute('aria-describedby')!)?.textContent).toBe('Offline');

    // Focusing an offline path reveals and selects the complete path; blurring restores shortened form.
    act(() => {
      pathInputs[1].focus();
    });
    expect(pathInputs[1].value).toBe(harborRoot);
    expect(pathInputs[1].selectionStart).toBe(0);
    expect(pathInputs[1].selectionEnd).toBe(harborRoot.length);

    act(() => {
      pathInputs[1].blur();
    });
    expect(pathInputs[1].value).toBe('C:\\…\\HarborInspection\\2026\\DCIM');

    const removeBridge = screen.getByRole('button', { name: 'Remove BridgeInspection\\2026\\DCIM' });
    const removeHarbor = screen.getByRole('button', { name: 'Remove HarborInspection\\2026\\DCIM' });
    const removeSd = screen.getByRole('button', { name: 'Remove SDCard' });

    expect(document.getElementById(removeBridge.getAttribute('aria-describedby')!)?.textContent).toBe('Available');
    expect(document.getElementById(removeHarbor.getAttribute('aria-describedby')!)?.textContent).toBe('Offline');

    fireEvent.click(removeHarbor);
    expect(onRemoveFolder).toHaveBeenCalledWith(harborRoot);
    fireEvent.click(removeSd);
    expect(onRemoveFolder).toHaveBeenCalledWith(shortRoot);
  });

  it('localizes status, Remove labels, and associations in German (#863)', async () => {
    await loadTranslator('de');
    const bridgeRoot = 'C:\\Users\\alice\\Projects\\BridgeInspection\\2026\\DCIM';
    const harborRoot = 'C:\\Users\\alice\\Projects\\HarborInspection\\2026\\DCIM';
    const shortRoot = 'F:\\SDCard';

    render(
      <LanguageProvider locale="de">
        <WatchedFoldersPanel
          roots={[bridgeRoot, harborRoot, shortRoot]}
          offlineRoots={new Set([harborRoot])}
          offlineCount={1}
          scanning={false}
          pruning={false}
          lastPrunedCount={null}
          scanProgress={null}
          error={null}
          onAddFolder={vi.fn()}
          onRemoveFolder={vi.fn()}
          onRescan={vi.fn()}
          onCancelScan={vi.fn()}
          onPruneOffline={vi.fn(async () => 0)}
          onDismissPruneStatus={vi.fn()}
          onDismissError={vi.fn()}
        />
      </LanguageProvider>,
    );

    const removeBridge = screen.getByRole('button', { name: 'BridgeInspection\\2026\\DCIM entfernen' });
    const removeHarbor = screen.getByRole('button', { name: 'HarborInspection\\2026\\DCIM entfernen' });
    const removeSd = screen.getByRole('button', { name: 'SDCard entfernen' });

    expect(document.getElementById(removeBridge.getAttribute('aria-describedby')!)?.textContent).toBe('Verfügbar');
    expect(document.getElementById(removeHarbor.getAttribute('aria-describedby')!)?.textContent).toBe('Offline');
    expect(document.getElementById(removeSd.getAttribute('aria-describedby')!)?.textContent).toBe('Verfügbar');
  });
});
