import { Command } from 'commander';

import {
  DEFAULT_CONTACT_SHEET_COLS,
  DEFAULT_CONTACT_SHEET_ROWS,
  DEFAULT_CONTACT_SHEET_TILE_WIDTH,
  MAX_CONTACT_SHEET_GRID_SIDE,
  extractContactSheet,
  parseContactSheetTime,
} from 'drone-path-core/contact-sheet';

import { requiredTools, withInterrupt } from './long-running.js';
import { assertVideoInput } from './media-type.js';
import { integerInRange } from './option-parsers.js';

interface ContactSheetCliOptions {
  from?: number;
  to?: number;
  cols: number;
  rows: number;
  tileWidth: number;
  timestamps: boolean;
  telemetry?: boolean;
  out?: string;
  ffmpeg?: string;
  ffprobe?: string;
  json?: boolean;
}

export async function runContactSheet(argv: string[]): Promise<void> {
  const program = new Command('drone-path contact-sheet')
    .description('Generate a tiled JPEG contact sheet from a recording using fast input seeking.')
    .exitOverride()
    .argument('<video>', 'recording video file')
    .option(
      '--from <sec>',
      'start of time range in seconds (e.g. 2.5 or 2.5s)',
      (text) => parseContactSheetTime(text, 'from timestamp'),
    )
    .option(
      '--to <sec>',
      'end of time range in seconds (e.g. 15 or 15s)',
      (text) => parseContactSheetTime(text, 'to timestamp'),
    )
    .option(
      '--cols <n>',
      'number of grid columns',
      integerInRange(
        1,
        MAX_CONTACT_SHEET_GRID_SIDE,
        `an integer between 1 and ${MAX_CONTACT_SHEET_GRID_SIDE} for --cols`,
      ),
      DEFAULT_CONTACT_SHEET_COLS,
    )
    .option(
      '--rows <n>',
      'number of grid rows',
      integerInRange(
        1,
        MAX_CONTACT_SHEET_GRID_SIDE,
        `an integer between 1 and ${MAX_CONTACT_SHEET_GRID_SIDE} for --rows`,
      ),
      DEFAULT_CONTACT_SHEET_ROWS,
    )
    .option(
      '--tile-width <px>',
      'tile width in pixels, preserving aspect ratio',
      integerInRange(1, undefined, 'a positive integer for --tile-width'),
      DEFAULT_CONTACT_SHEET_TILE_WIDTH,
    )
    .option('--no-timestamps', 'omit burned-in timestamp labels on tiles')
    .option('--telemetry', 'include nearest telemetry snapshot for each tile (requires --json)')
    .option('--out <path>', 'output JPEG file path (defaults beside the source video)')
    .option('--ffmpeg <path>', 'path to the ffmpeg executable')
    .option('--ffprobe <path>', 'path to the ffprobe executable')
    .option('--json', 'write contact sheet metadata JSON object to stdout');

  program.parse(argv, { from: 'user' });
  const [video] = program.args;
  assertVideoInput('contact-sheet', video, 'still-image');
  const opts = program.opts<ContactSheetCliOptions>();
  if (opts.telemetry && !opts.json) {
    throw new Error('--telemetry requires --json');
  }

  await withInterrupt('contact sheet generation canceled', async (signal) => {
    const tools = await requiredTools(
      { ffmpeg: opts.ffmpeg ?? null, ffprobe: opts.ffprobe ?? null },
      signal,
    );
    const result = await extractContactSheet(video, {
      fromSec: opts.from,
      toSec: opts.to,
      cols: opts.cols,
      rows: opts.rows,
      tileWidth: opts.tileWidth,
      timestamps: opts.timestamps,
      includeTelemetry: Boolean(opts.telemetry),
      outPath: opts.out,
      tools,
      signal,
    });
    if (opts.json) {
      process.stdout.write(JSON.stringify(result) + '\n');
      return;
    }
    process.stdout.write(
      `${result.path} (${result.width}x${result.height}, ${result.cols}x${result.rows}, ${result.fromSec.toFixed(3)}s-${result.toSec.toFixed(3)}s)\n`,
    );
    process.stderr.write(
      `[drone-path] generated ${result.cols}x${result.rows} contact sheet (${result.tiles.length} tiles)\n`,
    );
  });
}
