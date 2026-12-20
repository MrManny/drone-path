import type { AiAssistantLauncher } from './backend.js';

export type AssistantSnippetTab = 'json' | 'codex';

export const MCP_SERVER_NAME = 'drone-path';

export interface AssistantSnippetInput {
  launcher: AiAssistantLauncher;
  allowedFolders: readonly string[];
}

export function buildLauncherArgs(input: AssistantSnippetInput): string[] {
  const args: string[] = [...input.launcher.baseArgs];
  if (input.launcher.archiveDb) {
    args.push('--archive-db', input.launcher.archiveDb);
  }
  for (const folder of input.allowedFolders) {
    args.push('--allow-root', folder);
  }
  return args;
}

function formatJsonArgsLines(input: AssistantSnippetInput): string[] {
  const lines: string[] = [];
  for (const arg of input.launcher.baseArgs) {
    lines.push(`        ${JSON.stringify(arg)}`);
  }
  if (input.launcher.archiveDb) {
    lines.push(`        "--archive-db", ${JSON.stringify(input.launcher.archiveDb)}`);
  }
  for (const folder of input.allowedFolders) {
    lines.push(`        "--allow-root", ${JSON.stringify(folder)}`);
  }
  return lines;
}

export function formatJsonConfigSnippet(input: AssistantSnippetInput): string {
  const argLines = formatJsonArgsLines(input);
  const formattedArgs =
    argLines.length === 0 ? '[]' : `[\n${argLines.join(',\n')}\n      ]`;
  return [
    '{',
    '  "mcpServers": {',
    `    ${JSON.stringify(MCP_SERVER_NAME)}: {`,
    `      "command": ${JSON.stringify(input.launcher.command)},`,
    `      "args": ${formattedArgs}`,
    '    }',
    '  }',
    '}',
  ].join('\n');
}

function isWindowsCommand(command: string): boolean {
  return (
    /^[A-Za-z]:[\\/]/.test(command) ||
    command.startsWith('\\\\') ||
    command.toLowerCase().endsWith('.exe')
  );
}

export function quoteShellToken(token: string, windowsStyle = false): string {
  if (windowsStyle) {
    if (/^[A-Za-z0-9_./:=+\\-]+$/.test(token)) return token;
    if (/[$`%";&|!']/.test(token)) {
      return `'${token.replaceAll("'", "''")}'`;
    }
    return `"${token}"`;
  }
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(token)) return token;
  return `'${token.replaceAll("'", "'\\''")}'`;
}

export function formatCodexSnippet(input: AssistantSnippetInput): string {
  const windowsStyle = isWindowsCommand(input.launcher.command);
  const commandToken = quoteShellToken(input.launcher.command, windowsStyle);
  const argTokens = buildLauncherArgs(input).map((arg) => quoteShellToken(arg, windowsStyle));
  return ['codex', 'mcp', 'add', MCP_SERVER_NAME, '--', commandToken, ...argTokens].join(' ');
}

export function formatAssistantSnippet(
  tab: AssistantSnippetTab,
  input: AssistantSnippetInput,
): string {
  return tab === 'codex' ? formatCodexSnippet(input) : formatJsonConfigSnippet(input);
}
