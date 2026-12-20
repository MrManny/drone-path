import { describe, expect, it } from 'vitest';

import {
  formatAssistantSnippet,
  formatCodexSnippet,
  formatJsonConfigSnippet,
  quoteShellToken,
} from '../../ui/lib/aiassistants.js';

const PACKAGED_LAUNCHER = {
  command: 'C:/Program Files/Drone Path/Drone Path.exe',
  baseArgs: ['--mcp'],
};

describe('aiassistants snippet builders', () => {
  it('emits valid JSON config with every Allowed Folder and optional archiveDb', () => {
    const snippet = formatJsonConfigSnippet({
      launcher: { ...PACKAGED_LAUNCHER, archiveDb: 'D:/Custom/archive.sqlite' },
      allowedFolders: ['D:/DJI_Austria_2026', 'E:/SSD_Trips_2026'],
    });

    const parsed = JSON.parse(snippet) as {
      mcpServers: { 'drone-path': { command: string; args: string[] } };
    };
    expect(parsed.mcpServers['drone-path']).toEqual({
      command: 'C:/Program Files/Drone Path/Drone Path.exe',
      args: [
        '--mcp',
        '--archive-db',
        'D:/Custom/archive.sqlite',
        '--allow-root',
        'D:/DJI_Austria_2026',
        '--allow-root',
        'E:/SSD_Trips_2026',
      ],
    });
  });

  it('emits a Codex command quoting paths with spaces and listing every Allowed Folder', () => {
    const snippet = formatCodexSnippet({
      launcher: PACKAGED_LAUNCHER,
      allowedFolders: ['D:/DJI_Austria_2026', 'E:/My Trips 2026'],
    });

    expect(snippet).toBe(
      'codex mcp add drone-path -- "C:/Program Files/Drone Path/Drone Path.exe" --mcp --allow-root D:/DJI_Austria_2026 --allow-root "E:/My Trips 2026"',
    );
  });

  it('switches cleanly between json and codex formats', () => {
    const input = {
      launcher: PACKAGED_LAUNCHER,
      allowedFolders: ['D:/DJI_Austria_2026'],
    };
    expect(formatAssistantSnippet('json', input)).toContain('"mcpServers"');
    expect(formatAssistantSnippet('codex', input)).toContain('codex mcp add drone-path --');
  });

  it('quotes shell tokens containing spaces or quotes while leaving simple flags bare', () => {
    expect(quoteShellToken('--allow-root')).toBe('--allow-root');
    expect(quoteShellToken('/footage/austria')).toBe('/footage/austria');
    expect(quoteShellToken('/footage/my trip')).toBe('"/footage/my trip"');
    expect(quoteShellToken('a"b')).toBe('"a\\"b"');
  });
});
