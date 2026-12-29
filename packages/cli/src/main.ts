import { ERROR_PREFIX, errorMessage } from 'drone-path-core/errors';

function isCommanderExit(e: unknown): e is { code: string; exitCode: number } {
  return (
    typeof e === 'object' &&
    e !== null &&
    'code' in e &&
    typeof e.code === 'string' &&
    e.code.startsWith('commander.')
  );
}

function commanderExitCode(e: { code: string; exitCode: number }): number {
  return e.code === 'commander.helpDisplayed' || e.code === 'commander.version'
    ? 0
    : e.exitCode;
}

export async function main(argv: string[] = process.argv): Promise<void> {
  try {
    const subcommand = argv[2];
    if (subcommand === 'archive') {
      const { runArchive } = await import('./archive-cli.js');
      await runArchive(argv.slice(3));
      return;
    }
    if (subcommand === 'extract-frame') {
      const { runExtractFrame } = await import('./extract-frame-cli.js');
      await runExtractFrame(argv.slice(3));
      return;
    }
    if (subcommand === 'contact-sheet') {
      const { runContactSheet } = await import('./contact-sheet-cli.js');
      await runContactSheet(argv.slice(3));
      return;
    }
    if (subcommand === 'mcp') {
      const { runMcp } = await import('./mcp-cli.js');
      await runMcp(argv.slice(3));
      return;
    }
    const { runRender } = await import('./render-cli.js');
    await runRender(argv);
  } catch (e) {
    if (isCommanderExit(e)) {
      process.exitCode = commanderExitCode(e);
      return;
    }
    process.stderr.write(`${ERROR_PREFIX}${errorMessage(e)}\n`);
    process.exitCode = 1;
  }
}
