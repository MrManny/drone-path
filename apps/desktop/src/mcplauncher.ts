import path from 'node:path';

import { pathKey } from 'drone-path-core/paths';
import type { AiAssistantLauncher } from '#shared/ipc.js';

export const DESKTOP_MCP_FLAG = '--mcp';

export interface BundledMcpLauncherOptions {
  execPath: string;
  isPackaged: boolean;
  mainScriptPath: string;
  platform?: NodeJS.Platform;
  appImagePath?: string;
  archiveDbPath?: string | null;
  defaultArchiveDbPath?: string | null;
}

/**
 * Extracts MCP CLI arguments when the Desktop executable is launched in
 * bundled headless MCP mode (`<desktop-bin> [main.mjs] --mcp ...`).
 * Returns null for normal GUI launches.
 */
export function parseDesktopMcpArgs(argv: readonly string[]): string[] | null {
  const args = argv.slice(1);
  const flagIndex = args.indexOf(DESKTOP_MCP_FLAG);
  if (flagIndex === -1) return null;
  return args.slice(flagIndex + 1);
}

/**
 * Resolves the bundled Desktop MCP launcher command and base arguments for the
 * current installation so AI assistants can launch Drone Path offline without
 * Node.js or a global CLI on PATH.
 */
export function resolveBundledMcpLauncher(
  options: BundledMcpLauncherOptions,
): AiAssistantLauncher {
  const platform = options.platform ?? process.platform;
  const appImage =
    options.isPackaged && platform === 'linux' && options.appImagePath?.trim()
      ? options.appImagePath.trim()
      : null;
  const command = appImage ?? options.execPath;
  const baseArgs = options.isPackaged
    ? [DESKTOP_MCP_FLAG]
    : [path.resolve(options.mainScriptPath), DESKTOP_MCP_FLAG];

  const customDb = options.archiveDbPath?.trim() ? path.resolve(options.archiveDbPath) : null;
  const defaultDb = options.defaultArchiveDbPath?.trim()
    ? path.resolve(options.defaultArchiveDbPath)
    : null;
  const needsArchiveDb =
    customDb !== null && (defaultDb === null || pathKey(customDb) !== pathKey(defaultDb));

  return needsArchiveDb ? { command, baseArgs, archiveDb: customDb } : { command, baseArgs };
}
