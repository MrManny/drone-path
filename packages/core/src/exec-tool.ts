import { execFile, spawn } from 'node:child_process';
import type { ChildProcess, ExecFileOptions, SpawnOptions } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

interface ToolOutput {
  stdout: string;
  stderr: string;
}

// Pass the command, arguments, and buffer limit through to execFile.
// Callers wrap process errors with their own messages and the original cause.
// Hide the Windows console so launching a tool from the GUI doesn't flash a window.
export async function runTool(
  command: string,
  args: readonly string[],
  opts?: ExecFileOptions,
): Promise<ToolOutput> {
  const result = await execFileAsync(command, args, { windowsHide: true, ...opts });
  return {
    stdout: String(result?.stdout ?? ''),
    stderr: String(result?.stderr ?? ''),
  };
}

export async function runToolBinary(
  command: string,
  args: readonly string[],
  opts?: ExecFileOptions,
): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    command, args, { windowsHide: true, ...opts, encoding: 'buffer' },
  );
  return stdout;
}

export function spawnTool(
  command: string,
  args: readonly string[],
  opts?: SpawnOptions,
): ChildProcess {
  return spawn(command, args, { windowsHide: true, ...opts });
}
