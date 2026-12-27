// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AiAssistantConfig, AiPickFolderResult, AiRemoveFolderResult } from '../../shared/ipc.js';
import { ConnectAiAssistantsView } from '../../ui/components/ConnectAiAssistantsView.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';

const DEFAULT_LAUNCHER = {
  command: 'C:/Program Files/Drone Path/Drone Path.exe',
  baseArgs: ['--mcp'],
};

function installBridge(initialFolders: string[] = []) {
  let folders = [...initialFolders];
  const bridge = {
    getAiAssistantConfig: vi.fn(async (): Promise<AiAssistantConfig> => ({
      allowedFolders: [...folders],
      launcher: DEFAULT_LAUNCHER,
    })),
    pickAiAllowedFolder: vi.fn(async (): Promise<AiPickFolderResult> => ({
      ok: false,
      canceled: true,
    })),
    removeAiAllowedFolder: vi.fn(async (dir: string): Promise<AiRemoveFolderResult> => {
      folders = folders.filter((entry) => entry !== dir);
      return { ok: true, allowedFolders: [...folders] };
    }),
  };
  Object.defineProperty(window, 'dronepath', {
    value: bridge,
    configurable: true,
    writable: true,
  });
  return bridge;
}

describe('ConnectAiAssistantsView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('adds multiple Allowed Folders, updates JSON and Codex snippets, copies to clipboard, and removes folders', async () => {
    const bridge = installBridge([]);
    bridge.pickAiAllowedFolder
      .mockResolvedValueOnce({
        ok: true,
        folder: 'D:/DJI_Austria_2026',
        allowedFolders: ['D:/DJI_Austria_2026'],
      })
      .mockResolvedValueOnce({
        ok: true,
        folder: 'E:/SSD_Trips_2026',
        allowedFolders: ['D:/DJI_Austria_2026', 'E:/SSD_Trips_2026'],
      });

    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <LanguageProvider locale="en">
        <ConnectAiAssistantsView />
      </LanguageProvider>,
    );

    const copyBtn = await screen.findByRole('button', { name: 'Copy' });
    expect((copyBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/No folders allowed yet/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Allow a Folder' }));
    await waitFor(() => {
      expect(screen.getByText('D:/DJI_Austria_2026')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Allow Another Folder' }));
    await waitFor(() => {
      expect(screen.getByText('E:/SSD_Trips_2026')).toBeTruthy();
    });

    const jsonSnippetEl = screen.getByRole('tabpanel').querySelector('code');
    expect(jsonSnippetEl?.textContent).toContain('"command": "C:/Program Files/Drone Path/Drone Path.exe"');
    expect(jsonSnippetEl?.textContent).toContain('"--allow-root", "D:/DJI_Austria_2026"');
    expect(jsonSnippetEl?.textContent).toContain('"--allow-root", "E:/SSD_Trips_2026"');

    fireEvent.click(screen.getByRole('tab', { name: 'Codex' }));
    const codexSnippetEl = screen.getByRole('tabpanel').querySelector('code');
    expect(codexSnippetEl?.textContent).toBe(
      'codex mcp add drone-path -- "C:/Program Files/Drone Path/Drone Path.exe" --mcp --allow-root D:/DJI_Austria_2026 --allow-root E:/SSD_Trips_2026',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(codexSnippetEl?.textContent);
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove D:/DJI_Austria_2026 from Allowed Folders' }),
    );
    await waitFor(() => {
      expect(bridge.removeAiAllowedFolder).toHaveBeenCalledWith('D:/DJI_Austria_2026');
    });

    expect(screen.getByText('Built-In Safety Guardrails')).toBeTruthy();
    expect(screen.getByText(/Files outside Allowed Folders are completely hidden/)).toBeTruthy();
    expect(screen.getByText(/Hochosterwitz Castle/)).toBeTruthy();
    expect(screen.getByText(/DaVinci Resolve markers/)).toBeTruthy();
    expect(screen.getByText(/untagged flights from August/)).toBeTruthy();
    expect(screen.getByText(/topographic map overlays/)).toBeTruthy();
  });

  it('uses the main-process launcher when a folder is picked after the config failed to load', async () => {
    const bridge = installBridge([]);
    bridge.getAiAssistantConfig
      .mockRejectedValueOnce(new Error('config unavailable'))
      .mockResolvedValueOnce({ allowedFolders: ['D:/DJI_Austria_2026'], launcher: DEFAULT_LAUNCHER });
    bridge.pickAiAllowedFolder.mockResolvedValueOnce({
      ok: true,
      folder: 'D:/DJI_Austria_2026',
      allowedFolders: ['D:/DJI_Austria_2026'],
    });

    render(
      <LanguageProvider locale="en">
        <ConnectAiAssistantsView />
      </LanguageProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/No folders allowed yet/i)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Allow a Folder' }));

    await waitFor(() => {
      expect(bridge.getAiAssistantConfig).toHaveBeenCalledTimes(2);
      const snippet = screen.getByRole('tabpanel').querySelector('code')?.textContent;
      expect(snippet).toContain('"command": "C:/Program Files/Drone Path/Drone Path.exe"');
    });
  });
});
