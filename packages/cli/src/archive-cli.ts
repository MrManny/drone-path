import fs from 'node:fs';

import { Command, Option } from 'commander';
import { scanArchive } from 'drone-path-archive/indexed-scan';
import { canonicalizePath } from 'drone-path-archive/output-guard';
import { archiveDbPath } from 'drone-path-archive/paths';
import { updateArchiveClipTags } from 'drone-path-archive/query';
import { analyzeArchiveSharpness } from 'drone-path-archive/sharpness';
import type { SharpnessAnalysisMode } from 'drone-path-core/sharpness';

import { fieldsNeedTrack, projectScanRecord, resolveArchiveFieldSelection } from './archive-fields.js';
import { addArchiveQueries, archiveCommand } from './archive-query-cli.js';
import { requiredTools, withInterrupt } from './long-running.js';
import { integerInRange, unitInterval } from './option-parsers.js';

export async function runArchive(argv: string[]): Promise<void> {
  const program = new Command('drone-path archive')
    .description('Inspect a library of drone recordings.')
    .exitOverride();
  const scan = archiveCommand(program.command('scan'))
    .description('Scan folders for drone recordings.')
    .argument('<dirs...>', 'folders to scan for recordings')
    .option('--recurse', 'include subfolders')
    .option('--prune', 'remove missing recordings from the index')
    .option('--json', 'write one JSON record per clip to stdout')
    .option('--fields <list>', 'comma-separated record fields to include in JSON output, or all')
    .action(async (dirs: string[]) => {
      const { recurse, json, archiveDb, prune, fields } = scan.opts<{
        recurse?: boolean; json?: boolean; archiveDb?: string; prune?: boolean; fields?: string;
      }>();
      const selection = resolveArchiveFieldSelection(fields, json, 'scan');
      const wantsTrack = Boolean(json) && fieldsNeedTrack(selection);
      await withInterrupt('archive scan canceled', async (signal) => {
        const records = await scanArchive(dirs, {
          db: archiveDbPath(archiveDb), recurse, prune, signal, omitTracks: !wantsTrack,
          getTools: () => requiredTools({ ffmpeg: null, ffprobe: null }, signal),
          onRecord: (record) => {
            process.stderr.write(`[drone-path] ${record.status}: ${record.path}\n`);
          },
        });
        if (json) {
          for (const record of records) {
            fs.writeSync(1, JSON.stringify(projectScanRecord(record, selection)) + '\n');
          }
        }
        process.stderr.write(`[drone-path] scanned ${records.length} recording(s)\n`);
      });
    });

  const analyzeSharpness = archiveCommand(program.command('analyze-sharpness'))
    .description('Analyze and store clip-wide luminance sharpness timelines in the archive.')
    .argument('<video>', 'recording video file')
    .addOption(
      new Option('--mode <mode>', 'sampling mode: sampled (1/sec) or every-frame')
        .choices(['sampled', 'every-frame'])
        .default('sampled'),
    )
    .option('--analysis-width <px>', 'width in pixels for luminance analysis', integerInRange(1))
    .option('--min-edge-coverage <ratio>', 'minimum edge coverage ratio in [0, 1]', unitInterval('number'))
    .option('--force', 're-run analysis even if a matching cached run exists')
    .option('--ffmpeg <path>', 'path to the ffmpeg executable')
    .option('--ffprobe <path>', 'path to the ffprobe executable')
    .option('--json', 'write the analysis summary as JSON to stdout')
    .action(async (video: string) => {
      const opts = analyzeSharpness.opts<{
        archiveDb?: string;
        mode: SharpnessAnalysisMode;
        analysisWidth?: number;
        minEdgeCoverage?: number;
        force?: boolean;
        ffmpeg?: string;
        ffprobe?: string;
        json?: boolean;
      }>();
      await withInterrupt('sharpness analysis canceled', async (signal) => {
        const result = await analyzeArchiveSharpness(archiveDbPath(opts.archiveDb), video, {
          mode: opts.mode,
          analysisWidth: opts.analysisWidth,
          minEdgeCoverage: opts.minEdgeCoverage,
          force: opts.force,
          signal,
          getTools: () => requiredTools({ ffmpeg: opts.ffmpeg ?? null, ffprobe: opts.ffprobe ?? null }, signal),
        });
        if (opts.json) {
          process.stdout.write(JSON.stringify(result) + '\n');
        } else {
          const state = result.cached ? 'cached' : 'fresh';
          process.stdout.write(
            `${result.clip.path}: ${result.run.sampleCount} sample(s) ` +
              `(mode ${result.run.settings.mode}, stride ${result.run.settings.stride}, ${state})\n`,
          );
        }
        process.stderr.write(
          `[drone-path] ${result.cached ? 'reused' : 'stored'} ${result.run.sampleCount} sharpness sample(s) for ${result.clip.path}\n`,
        );
      });
    });

  const tag = program.command('tag').description('Manage tags on indexed recordings.').exitOverride();
  for (const operation of ['add', 'remove'] as const) {
    archiveCommand(tag.command(operation))
      .description(`${operation === 'add' ? 'Add' : 'Remove'} tags on an indexed recording.`)
      .argument('<clip>', 'path of an indexed recording')
      .argument('<tags...>', 'one or more tags')
      .action((clip: string, tags: string[], options: { archiveDb?: string }) => {
        updateArchiveClipTags(archiveDbPath(options.archiveDb), canonicalizePath(clip), operation, tags);
      });
  }
  addArchiveQueries(program);
  await program.parseAsync(argv, { from: 'user' });
}
