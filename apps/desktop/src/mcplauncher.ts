import fs from 'node:fs';
import path from 'node:path';

import { canonicalizePath } from 'drone-path-archive/output-guard';
import { containsPath } from 'drone-path-core/path-containment';
import { pathKey } from 'drone-path-core/paths';
import type { AiAssistantLauncher } from '#shared/ipc.js';

export const DESKTOP_MCP_FLAG = '--mcp';

/**
 * Resolves the bundled `drone-path` MCP entrypoint directly from `node_modules`
 * instead of bare-specifier `drone-path/mcp`, because packaged Desktop builds
 * set `extraMetadata.name = "drone-path"` on the app's own `package.json`
 * (which would otherwise self-reference and fail with ERR_PACKAGE_PATH_NOT_EXPORTED).
 */
export function resolveBundledMcpModulePath(startDir: string): string {
  let dir = path.resolve(startDir);
  for (;;) {
    const candidate = path.join(dir, 'node_modules', 'drone-path', 'dist', 'mcp-cli.js');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error('bundled MCP server module (drone-path/dist/mcp-cli.js) was not found');
    }
    dir = parent;
  }
}

export interface BundledMcpLauncherOptions {
  execPath: string;
  isPackaged: boolean;
  mainScriptPath: string;
  platform?: NodeJS.Platform;
  appImagePath?: string;
  portableExecutablePath?: string;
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
  const portableExe =
    options.isPackaged && platform === 'win32' && options.portableExecutablePath?.trim()
      ? options.portableExecutablePath.trim()
      : null;
  const command = appImage ?? portableExe ?? options.execPath;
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

/**
 * Extracts all `--allow-root` directory arguments from Desktop MCP CLI args,
 * supporting repeated flags, `--allow-root=<dir>`, and variadic values.
 */
export function extractMcpAllowRoots(args: readonly string[]): string[] {
  const roots: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--') break;
    if (arg === '--archive-db') {
      i += 1;
      continue;
    }
    if (arg.startsWith('--allow-root=')) {
      roots.push(arg.slice('--allow-root='.length));
      continue;
    }
    if (arg === '--allow-root') {
      while (i + 1 < args.length && !args[i + 1].startsWith('-')) {
        i += 1;
        roots.push(args[i]);
      }
    }
  }
  return roots;
}

/**
 * Replaces all `--allow-root` arguments in `mcpArgs` with the verified
 * canonical root paths so downstream CLI parsing receives the exact paths
 * approved against Desktop's `aiAllowedFolders` ceiling.
 */
export function rewriteDesktopMcpArgsWithAllowedRoots(
  mcpArgs: readonly string[],
  verifiedRoots: readonly string[],
): string[] {
  const rewritten: string[] = [];
  const tail: string[] = [];
  for (let i = 0; i < mcpArgs.length; i += 1) {
    const arg = mcpArgs[i];
    if (arg === '--') {
      tail.push(...mcpArgs.slice(i));
      break;
    }
    if (arg === '--archive-db') {
      rewritten.push(arg);
      if (i + 1 < mcpArgs.length) {
        i += 1;
        rewritten.push(mcpArgs[i]);
      }
      continue;
    }
    if (arg.startsWith('--allow-root=')) {
      continue;
    }
    if (arg === '--allow-root') {
      while (i + 1 < mcpArgs.length && !mcpArgs[i + 1].startsWith('-')) {
        i += 1;
      }
      continue;
    }
    rewritten.push(arg);
  }
  for (const root of verifiedRoots) {
    rewritten.push('--allow-root', root);
  }
  rewritten.push(...tail);
  return rewritten;
}

export interface EnforceDesktopMcpAllowedRootsOptions {
  platform?: NodeJS.Platform;
  canonicalize?: (targetPath: string) => string;
}

/**
 * Enforces Desktop's persisted `aiAllowedFolders` as a strict ceiling over any
 * `--allow-root` arguments passed to bundled Desktop `--mcp` mode.
 */
export function enforceDesktopMcpAllowedRoots(
  mcpArgs: readonly string[],
  approvedFolders: readonly string[],
  options: EnforceDesktopMcpAllowedRootsOptions = {},
): string[] {
  const platform = options.platform ?? process.platform;
  const canonicalize = options.canonicalize ?? canonicalizePath;

  const approved = approvedFolders
    .filter((folder) => typeof folder === 'string' && folder.trim() !== '')
    .map((folder) => canonicalize(folder));

  if (approved.length === 0) {
    throw new Error(
      'no allowed folders are approved in Drone Path Desktop; add folders in Share & Connect -> Connect AI Assistants',
    );
  }

  const requested = extractMcpAllowRoots(mcpArgs);
  if (requested.length === 0) {
    throw new Error('at least one allowed root directory is required (pass --allow-root <dir>)');
  }

  const verified: string[] = [];
  for (const root of requested) {
    const canonicalRequested = canonicalize(root);
    const permitted = approved.some((ceiling) =>
      containsPath(ceiling, canonicalRequested, { platform, includeRoot: true }),
    );
    if (!permitted) {
      throw new Error(
        `allowed root is outside folders approved in Drone Path Desktop: ${root}`,
      );
    }
    verified.push(canonicalRequested);
  }

  return verified;
}
