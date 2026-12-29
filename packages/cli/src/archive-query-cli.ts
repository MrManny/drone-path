import { Option } from 'commander';
import type { Command } from 'commander';
import { exportArchiveMap, exportArchiveMarkers, exportArchiveTracks } from 'drone-path-archive/export';
import { archiveDbPath } from 'drone-path-archive/paths';
import { SHOTS_AT_POINT_SORTS } from 'drone-path-archive/point-shots';
import {
  DEFAULT_RADIUS_M,
  findShotsAtPoint,
  listArchive,
  listArchiveFlights,
  listArchiveSegments,
  nearArchive,
  parseDateBound,
} from 'drone-path-archive/query';
import type { ArchiveAvailability, ListFilters, ShotsAtPointOptions, ShotsAtPointSort } from 'drone-path-archive/query';
import {
  DEFAULT_SHARPNESS_QUERY_LIMIT,
  MAX_SHARPNESS_QUERY_LIMIT,
  exportArchiveSharpnessNdjson,
  getArchiveSharpness,
} from 'drone-path-archive/sharpness';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { SharpnessAnalysisMode } from 'drone-path-core/sharpness';
import { SHOT_TYPES } from 'drone-path-core/shot-segmentation';
import type { ShotType } from 'drone-path-core/shot-segmentation';

import {
  fieldsNeedTrack,
  projectArchiveClip,
  projectArchiveFlight,
  projectArchiveMatch,
  resolveArchiveFieldSelection,
} from './archive-fields.js';
import { decimal, integerInRange, unitInterval } from './option-parsers.js';
import { formatSharpness } from './sharpness-format.js';
import {
  MEDIA_TYPE_FILTERS, assertSegmentFiltersAllowVideo, assertVideoMediaType, resolveMediaType,
} from './media-type.js';
import type { MediaTypeFilter } from './media-type.js';

interface QueryOptions {
  archiveDb?: string;
  json?: boolean;
  fields?: string;
}

interface ShotFilterOptions {
  status?: ArchiveAvailability;
  mediaType?: MediaTypeFilter;
  segmentType?: ShotType;
  minSmoothness?: number;
  tag?: string[];
}

interface ListOptions extends QueryOptions, ShotFilterOptions {
  groupBy?: 'flight';
  inBbox?: Bbox;
  after?: number;
  before?: number;
  minDist?: number;
}

function meters(text: string): number {
  const value = decimal(text);
  if (!Number.isFinite(value) || value < 0) throw new Error('expected a nonnegative distance in meters');
  return value;
}

function availability(text: string): ArchiveAvailability {
  if (text !== 'online' && text !== 'offline') throw new Error('expected online or offline status');
  return text;
}

function nonNegativeSeconds(label = 'timestamp'): (text: string) => number {
  return (text) => {
    const value = decimal(text);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`expected a non-negative ${label} in seconds`);
    }
    return value;
  };
}

function point(text: string): LatLon {
  const [lat, lon, extra] = text.split(',').map(decimal);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || extra !== undefined) {
    throw new Error('expected a latitude,longitude pair within ±90 and ±180 degrees');
  }
  return { lat, lon };
}

function bbox(text: string): Bbox {
  const parts = text.split(',');
  if (parts.length !== 4) throw new Error('expected a bounding box as south,west,north,east');
  const southWest = point(parts.slice(0, 2).join(','));
  const northEast = point(parts.slice(2).join(','));
  if (southWest.lat > northEast.lat) throw new Error('expected south latitude at or below north latitude');
  return { minLat: southWest.lat, minLon: southWest.lon, maxLat: northEast.lat, maxLon: northEast.lon };
}

function writeJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value) + '\n');
}

function shotFilterOptions(options: ShotFilterOptions): Pick<ListFilters, 'availability' | 'mediaType' | 'segmentType' | 'minSmoothness' | 'tags'> {
  const { status, segmentType, minSmoothness, tag } = options;
  const mediaType = resolveMediaType(options.mediaType);
  return {
    ...(status !== undefined ? { availability: status } : {}),
    ...(mediaType !== undefined ? { mediaType } : {}),
    ...(segmentType !== undefined ? { segmentType } : {}),
    ...(minSmoothness !== undefined ? { minSmoothness } : {}),
    ...(tag !== undefined ? { tags: tag } : {}),
  };
}

function listOptions(options: ListOptions): ListFilters {
  const { inBbox, after, before, minDist } = options;
  if (after !== undefined && before !== undefined && after > before) {
    throw new Error('expected --after at or before --before');
  }
  return {
    bbox: inBbox,
    afterMs: after,
    beforeMs: before,
    minDistanceM: minDist,
    ...shotFilterOptions(options),
  };
}

export function archiveCommand(command: Command): Command {
  return command
    .option('--archive-db <path>', 'override the per-user archive database path')
    .exitOverride();
}

function queryOptions(command: Command): Command {
  return archiveCommand(command)
    .option('--json', 'write a JSON array to stdout')
    .option('--fields <list>', 'comma-separated clip fields to include in JSON output, or all')
    .option('--tag <tag>', 'require an exact case-insensitive tag (repeatable)', (tag: string, tags: string[] = []) => [
      ...tags, tag,
    ]);
}

function mediaTypeOption(): Option {
  return new Option('--media-type <type>', 'filter by media type: video, photo, or all')
    .choices([...MEDIA_TYPE_FILTERS])
    .default('all');
}

function shotFilters(command: Command): Command {
  return command
    .option('--status <state>', 'filter by online or offline availability', availability)
    .addOption(mediaTypeOption())
    .addOption(new Option('--segment-type <type>', 'filter by kinematic shot segment type').choices([...SHOT_TYPES]))
    .option('--min-smoothness <score>', 'minimum segment smoothness score between 0 and 1', unitInterval('smoothness score'));
}

function listFilters(command: Command): Command {
  return shotFilters(
    command.option('--in-bbox <s,w,n,e>', 'filter clips by a viewport bounding box', bbox)
      .option('--after <date>', 'earliest camera date or timestamp, inclusive', parseDateBound)
      .option('--before <date>', 'latest camera date or timestamp, exclusive', parseDateBound)
      .option('--min-dist <m>', 'minimum track distance in meters', meters),
  );
}

interface ShotsAtOptions extends QueryOptions, ShotFilterOptions {
  minDuration?: number;
  sort: ShotsAtPointSort;
}

interface ExportOptions extends ListOptions {
  redactLaunch?: number;
  includeGaze?: boolean;
  offline?: boolean;
}

function exportOptions(command: Command): Command {
  return archiveCommand(listFilters(command))
    .option('--redact-launch <m>', 'exclude geometry near the first and last indexed fix of each flight', meters);
}

export function addArchiveQueries(program: Command): void {
  listFilters(queryOptions(program.command('list').description('List indexed recordings.')))
    .addOption(new Option('--group-by <kind>', 'group matching clips into flights').choices(['flight']))
    .action((options: ListOptions) => {
      const selection = resolveArchiveFieldSelection(
        options.fields,
        options.json,
        options.groupBy === 'flight' ? 'flight' : 'clip',
      );
      const includeTrack = Boolean(options.json) && fieldsNeedTrack(selection);
      const db = archiveDbPath(options.archiveDb);
      const filters = listOptions(options);
      assertSegmentFiltersAllowVideo(options);
      if (options.groupBy === 'flight') {
        const flights = listArchiveFlights(db, filters, { includeTrack });
        if (options.json) writeJson(flights.map((flight) => projectArchiveFlight(flight, selection)));
        else for (const { flightId, name, clips } of flights) {
          const header = name ? `Flight ${name} (${flightId})` : `Flight ${flightId}`;
          process.stdout.write(`${header}\n`);
          for (const clip of clips) {
            const continuation = clip.splitFromKey === null ? '' : ' (split continuation)';
            process.stdout.write(`  [${clip.availability}] ${clip.path}${continuation}\n`);
          }
        }
        return;
      }
      if (options.segmentType !== undefined || options.minSmoothness !== undefined) {
        const segments = listArchiveSegments(db, filters, includeTrack);
        if (options.json) writeJson(segments.map((segment) => projectArchiveMatch(segment, selection)));
        else for (const segment of segments) {
          const exposure = segment.exposureStable ? 'stable' : 'exposure-shift';
          process.stdout.write(
            `${segment.type} ${segment.startSec.toFixed(1)}s-${segment.endSec.toFixed(1)}s ` +
            `(smoothness ${segment.smoothness.toFixed(3)}, ${exposure}) ` +
            `[${segment.clip.availability}] ${segment.clip.path}\n`,
          );
        }
        return;
      }
      const clips = listArchive(db, filters, { includeTrack });
      if (options.json) writeJson(clips.map((clip) => projectArchiveClip(clip, selection)));
      else for (const clip of clips) process.stdout.write(`[${clip.availability}] ${clip.path}\n`);
    });

  queryOptions(program.command('near'))
    .description('Find where indexed recordings pass near a location.')
    // Commander treats a negative coordinate pair as an option, but the
    // required argument parser still rejects anything besides a coordinate.
    .allowUnknownOption()
    .argument('<lat,lon>', 'query latitude and longitude', point)
    .option('--radius <m>', 'search radius in meters', meters, DEFAULT_RADIUS_M)
    .option('--include-gaze', 'also match points inside estimated camera ground footprints')
    .addOption(mediaTypeOption())
    .action((location: LatLon, options: QueryOptions & { radius: number; includeGaze?: boolean; tag?: string[]; mediaType?: MediaTypeFilter }) => {
      const selection = resolveArchiveFieldSelection(options.fields, options.json, 'clip');
      const includeTrack = Boolean(options.json) && fieldsNeedTrack(selection);
      const hits = nearArchive(archiveDbPath(options.archiveDb), location, {
        radiusM: options.radius, includeGaze: options.includeGaze, tags: options.tag,
        includeTrack,
        mediaType: resolveMediaType(options.mediaType),
      });
      if (options.json) writeJson(hits.map((hit) => projectArchiveMatch(hit, selection)));
      else for (const hit of hits) {
        const label = hit.matchType === 'gaze' ? 'in camera view' : `${hit.distanceM.toFixed(1)} m`;
        process.stdout.write(`${label} at ${hit.tSec.toFixed(2)} s [${hit.clip.availability}] ${hit.clip.path}\n`);
      }
    });

  shotFilters(queryOptions(program.command('shots-at')))
    .description('Find continuous camera-view shot ranges covering a location.')
    // Commander treats a negative coordinate pair as an option, but the
    // required argument parser still rejects anything besides a coordinate.
    .allowUnknownOption()
    .argument('<lat,lon>', 'query latitude and longitude', point)
    .option('--min-duration <sec>', 'minimum continuous shot duration in seconds', nonNegativeSeconds('duration'))
    .addOption(
      new Option('--sort <order>', 'sort order for matching shots')
        .choices([...SHOTS_AT_POINT_SORTS])
        .default('duration'),
    )
    .action((location: LatLon, options: ShotsAtOptions) => {
      const selection = resolveArchiveFieldSelection(options.fields, options.json, 'clip');
      const includeTrack = Boolean(options.json) && fieldsNeedTrack(selection);
      const queryOpts: ShotsAtPointOptions = {
        sortBy: options.sort,
        includeTrack,
        ...(options.minDuration !== undefined ? { minDurationSec: options.minDuration } : {}),
        ...shotFilterOptions(options),
      };
      const matches = findShotsAtPoint(archiveDbPath(options.archiveDb), location, queryOpts);
      if (options.json) {
        writeJson(matches.map((match) => projectArchiveMatch(match, selection)));
        return;
      }
      for (const match of matches) {
        const center = match.meanCenterDistancePct === null
          ? 'n/a'
          : `${match.meanCenterDistancePct.toFixed(1)}%`;
        const stability = match.framingStability === null
          ? 'n/a'
          : match.framingStability.toFixed(3);
        const closest = match.closestSampleTimeSec === null
          ? 'n/a'
          : `${match.closestSampleTimeSec}s`;
        process.stdout.write(
          `${match.motionType} ${match.startSec.toFixed(1)}s-${match.endSec.toFixed(1)}s ` +
          `(${match.durationSec.toFixed(1)}s, smoothness ${match.smoothness.toFixed(3)}, ` +
          `center ${center}, stability ${stability}, closest ${closest}) ` +
          `[${match.clip.availability}] ${match.clip.path}\n`,
        );
      }
    });

  exportOptions(program.command('export-map'))
    .description('Write a standalone HTML map of matching flights.')
    .argument('<out.html>', 'output HTML file')
    .option('--include-gaze', 'show estimated camera ground footprints')
    .option('--offline', 'omit online basemaps and block tile requests')
    .action((output: string, options: ExportOptions) => {
      exportArchiveMap(archiveDbPath(options.archiveDb), output, {
        filters: listOptions(options), redactLaunchM: options.redactLaunch, includeGaze: options.includeGaze,
        offline: options.offline,
      });
    });

  exportOptions(program.command('export-tracks'))
    .description('Write matching flight tracks in GPX, GeoJSON, KML, or KMZ format.')
    .argument('<out>', 'output .gpx, .geojson, .kml, or .kmz file')
    .action((output: string, options: ExportOptions) => {
      exportArchiveTracks(archiveDbPath(options.archiveDb), output, {
        filters: listOptions(options), redactLaunchM: options.redactLaunch,
      });
    });

  archiveCommand(listFilters(program.command('export-markers')))
    .description('Write matching shot segments as DaVinci Resolve CSV or FCPXML markers.')
    .argument('<out>', 'output .csv or .fcpxml file')
    .action((output: string, options: ListOptions) => {
      assertVideoMediaType('export-markers', options.mediaType);
      exportArchiveMarkers(archiveDbPath(options.archiveDb), output, {
        filters: listOptions(options),
      });
    });

  archiveCommand(program.command('sharpness'))
    .description('Query stored sharpness timelines for an indexed recording (works offline).')
    .argument('<video>', 'recording video file path')
    .addOption(new Option('--mode <mode>', 'filter by analysis mode').choices(['sampled', 'every-frame']))
    .option('--start-sec <sec>', 'earliest clip-relative timestamp in seconds, inclusive', nonNegativeSeconds())
    .option('--end-sec <sec>', 'latest clip-relative timestamp in seconds, inclusive', nonNegativeSeconds())
    .option('--limit <n>', `maximum samples to return (1-${MAX_SHARPNESS_QUERY_LIMIT}, default ${DEFAULT_SHARPNESS_QUERY_LIMIT})`, integerInRange(1, MAX_SHARPNESS_QUERY_LIMIT, `an integer limit between 1 and ${MAX_SHARPNESS_QUERY_LIMIT}`))
    .option('--offset <n>', 'sample offset for pagination', integerInRange(0))
    .option('--ndjson', 'write the full matching timeline as NDJSON to stdout')
    .option('--out <file>', 'write the full matching timeline as NDJSON to a file')
    .option('--overwrite', 'allow overwriting an existing --out file')
    .option('--json', 'write the bounded sharpness timeline JSON to stdout')
    .action((video: string, options: QueryOptions & {
      mode?: SharpnessAnalysisMode;
      startSec?: number;
      endSec?: number;
      limit?: number;
      offset?: number;
      ndjson?: boolean;
      out?: string;
      overwrite?: boolean;
      json?: boolean;
    }) => {
      if (options.json && options.ndjson) {
        throw new Error('specify either --json or --ndjson, not both');
      }
      const db = archiveDbPath(options.archiveDb);
      if (options.ndjson || options.out !== undefined) {
        const exported = exportArchiveSharpnessNdjson(db, video, {
          mode: options.mode,
          startSec: options.startSec,
          endSec: options.endSec,
          outPath: options.out,
          overwrite: Boolean(options.overwrite),
        });
        if (options.ndjson) {
          process.stdout.write(exported.ndjson);
        } else if (options.json) {
          writeJson({
            clipPath: exported.clipPath,
            availability: exported.availability,
            run: exported.run,
            outPath: options.out,
            format: 'ndjson',
            count: exported.count,
          });
        } else {
          process.stderr.write(
            `[drone-path] exported ${exported.count} sharpness sample(s) to ${options.out}\n`,
          );
        }
        return;
      }

      const timeline = getArchiveSharpness(db, video, {
        mode: options.mode,
        startSec: options.startSec,
        endSec: options.endSec,
        limit: options.limit,
        offset: options.offset,
      });
      if (options.json) {
        writeJson(timeline);
        return;
      }
      if (!timeline.analyzed || !timeline.run) {
        process.stdout.write(`No sharpness analysis found for ${timeline.clipPath}\n`);
        return;
      }
      process.stdout.write(
        `${timeline.clipPath} [${timeline.availability}] (${timeline.run.settings.mode}, stride ${timeline.run.settings.stride}, ${timeline.totalSamples} matching sample(s))\n`,
      );
      for (const sample of timeline.samples) {
        process.stdout.write(
          `  frame ${sample.frameIndex} (${sample.tSec.toFixed(3)}s): ${formatSharpness(sample.sharpnessScore, sample.edgeCoverage)}\n`,
        );
      }
      if (timeline.truncated) {
        process.stdout.write(
          `  ... showing ${timeline.samples.length} of ${timeline.totalSamples} sample(s) (use --offset/--limit or --ndjson)\n`,
        );
      }
    });
}
