import { z } from 'zod';

import type { FfmpegToolOverrides } from 'drone-path-core/ffmpeg-tools';
import { asRecord, isRecord, numberValue, parseValue, strictShape } from 'drone-path-core/validation';

export const MAP_STYLE_VALUES = ['satellite', 'topo'] as const;
export type MapStyle = (typeof MAP_STYLE_VALUES)[number];
const VIEW_MODE_VALUES = ['follow', 'overview'] as const;
export type ViewMode = (typeof VIEW_MODE_VALUES)[number];
export const CODEC_VALUES = ['h264', 'h265'] as const;
export type Codec = (typeof CODEC_VALUES)[number];
export const QUALITY_VALUES = ['near-lossless', 'high', 'medium', 'low'] as const;
export type Quality = (typeof QUALITY_VALUES)[number];
export const ENCODER_PRESET_VALUES = ['medium', 'veryfast'] as const;
export type EncoderPreset = (typeof ENCODER_PRESET_VALUES)[number];
export const HEADING_FORMAT_VALUES = ['arrow', 'degrees'] as const;
export type HeadingFormat = (typeof HEADING_FORMAT_VALUES)[number];
export const HUD_SCALE_MIN = 0.5;
export const HUD_SCALE_MAX = 2.5;
export const DEFAULT_HUD_SCALE = 1;
export const HUD_POSITION_VALUES = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
] as const;
export type HudPosition = (typeof HUD_POSITION_VALUES)[number];
export const DEFAULT_HUD_POSITION: HudPosition = 'top-left';

export interface HudLayout {
  heading: boolean;
  alt: boolean;
  speed: boolean;
}

export interface RenderConfig extends FfmpegToolOverrides {
  outDir: string | null;
  outSuffix: string;
  width: number;
  height: number;
  style: MapStyle;
  view: ViewMode;
  zoom: number;
  zoomOut: number;
  trailColor: string | null;
  hud: HudLayout;
  headingFormat: HeadingFormat;
  hudScale: number;
  hudPosition: HudPosition;
  workers: number;
  codec: Codec;
  quality: Quality;
  preset: EncoderPreset;
  tileCache: string;
  skipExisting: boolean;
  recurse: boolean;
  trackOut: string | null;
  json: boolean;
  quiet: boolean;
}

export type ConfigOverrides = Partial<RenderConfig>;

export const CONFIG_FILE_NAME = '.dronepath.json';

export const CONFIG_FILE_OPTION = {
  flags: '--config <path>',
  help: 'config file (default: .dronepath.json discovered upward from the working directory)',
} as const;

type OverrideNormalizer<K extends keyof RenderConfig> = (
  value: unknown,
  name: string,
) => Pick<ConfigOverrides, K>;

export function parseHud(list: string): HudLayout {
  const hud: HudLayout = { heading: false, alt: false, speed: false };
  if (!list || list.toLowerCase() === 'none') return hud;
  for (const part of list
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)) {
    if (part === 'heading' || part === 'arrow') hud.heading = true;
    else if (part === 'alt' || part === 'altitude') hud.alt = true;
    else if (part === 'speed') hud.speed = true;
    else
      throw new Error(
        `unknown --hud component: ${part} (use heading,alt,speed or none)`,
      );
  }
  return hud;
}

export function resolveHudLayout(hud: HudLayout, hasAlt: boolean): HudLayout {
  return hud.alt && !hasAlt ? { ...hud, alt: false } : hud;
}

export function hasAltitude(alt: readonly (number | null)[]): boolean {
  return alt.some((a) => a !== null);
}

export function formatHud(hud: HudLayout): string {
  const parts: string[] = [];
  if (hud.heading) parts.push('heading');
  if (hud.alt) parts.push('alt');
  if (hud.speed) parts.push('speed');
  return parts.length ? parts.join(',') : 'none';
}

// The schemas below own the checks; the error wording stays the legacy one so
// CLI, config file and IPC errors read exactly as before.
interface IssueInput {
  input?: unknown;
}

const invalidValue = (name: string) => (issue: IssueInput): string =>
  `invalid value for ${name}: ${String(issue.input)}`;

function stringValue(name: string): z.ZodType<string> {
  return z
    .string({ error: invalidValue(name) })
    .min(1, { error: invalidValue(name) });
}

function boolValue(name: string): z.ZodType<boolean> {
  return z.boolean({ error: invalidValue(name) });
}

function enumValue<T extends string>(
  name: string,
  values: readonly T[],
): z.ZodType<T> {
  return z.enum(values, {
    error: (issue) =>
      `invalid value for ${name}: ${String(issue.input)} (use ${values.join(' | ')})`,
  });
}

function nullableStringValue(name: string): z.ZodType<string | null> {
  return z
    .nullable(z.string({ error: invalidValue(name) }))
    .transform((value) => (value === '' ? null : value));
}

// The legacy key loops ran Object.keys on any object, arrays included;
// spreading keeps exactly those keys visible to the strict shapes below.
const keyedObjectInput = (value: unknown): unknown =>
  isRecord(value) ? { ...value } : value;

// The whitespace tolerance matches the legacy trim-before-match so the error
// can echo the raw untrimmed input.
const TRAIL_COLOR_RX = /^\s*#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\s*$/i;

function canonicalTrailColor(value: string): string {
  const hex = value.trim().replace(/^#/, '').toLowerCase();
  return `#${hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex}`;
}

function trailColorValue(name: string): z.ZodType<string | null> {
  const bad = (issue: IssueInput): string =>
    `invalid value for ${name}: ${String(issue.input)} (use hex like #e63946 or #e63946cc)`;
  return z
    .union(
      [z.null(), z.literal(''), z.string().regex(TRAIL_COLOR_RX, { error: bad })],
      { error: bad },
    )
    .transform((value) =>
      value === null || value === '' ? null : canonicalTrailColor(value),
    );
}

export function asTrailColor(value: unknown, name: string): string | null {
  return parseValue(trailColorValue(name), value);
}

function hudScaleValue(name: string): z.ZodType<number> {
  const bad = (issue: IssueInput): string =>
    `invalid value for ${name}: ${String(issue.input)} (must be a number between ${HUD_SCALE_MIN} and ${HUD_SCALE_MAX})`;
  return z
    .number({ error: bad })
    .finite({ error: bad })
    .min(HUD_SCALE_MIN, { error: bad })
    .max(HUD_SCALE_MAX, { error: bad });
}

function hudSpecSchema(name: string): z.ZodType<HudLayout> {
  return z.preprocess(
    keyedObjectInput,
    strictShape(
      {
        heading: boolValue(`${name}: heading`),
        alt: boolValue(`${name}: alt`),
        speed: boolValue(`${name}: speed`),
      },
      {
        invalid: `invalid value for ${name}`,
        unknownKey: (key) => `unknown key ${key} in ${name}`,
      },
    ),
  );
}

function patchHud(value: unknown, name: string): HudLayout | undefined {
  if (value === undefined) return undefined;
  return typeof value === 'string'
    ? parseHud(parseValue(stringValue(name), value))
    : parseValue(hudSpecSchema(name), value);
}

interface CliOptionSpec {
  flags: string;
  help: string;
  choices?: readonly string[];
  parse?: (raw: unknown) => unknown;
}

export interface ConfigOption<K extends keyof RenderConfig = keyof RenderConfig> {
  key: K;
  cli: CliOptionSpec;
  default: RenderConfig[K];
  normalize: OverrideNormalizer<K>;
}

type AnyConfigOption = {
  [K in keyof RenderConfig]: ConfigOption<K>;
}[keyof RenderConfig];

// The satisfies clause checks that every RenderConfig key has a normalizer
// and rejects extra keys at compile time.
export const OVERRIDE_NORMALIZERS = {
  outDir: (v, name) => ({ outDir: parseValue(nullableStringValue(name), v) }),
  outSuffix: (v, name) => ({ outSuffix: parseValue(stringValue(name), v) }),
  width: (v, name) => ({ width: parseValue(numberValue(name), v) }),
  height: (v, name) => ({ height: parseValue(numberValue(name), v) }),
  style: (v, name) => ({ style: parseValue(enumValue(name, MAP_STYLE_VALUES), v) }),
  view: (v, name) => ({ view: parseValue(enumValue(name, VIEW_MODE_VALUES), v) }),
  zoom: (v, name) => ({ zoom: parseValue(numberValue(name), v) }),
  zoomOut: (v, name) => ({ zoomOut: parseValue(numberValue(name), v) }),
  trailColor: (v, name) => ({ trailColor: asTrailColor(v, name) }),
  hud: (v, name) => ({ hud: parseHud(parseValue(stringValue(name), v)) }),
  headingFormat: (v, name) => ({ headingFormat: parseValue(enumValue(name, HEADING_FORMAT_VALUES), v) }),
  hudScale: (v, name) => ({ hudScale: parseValue(hudScaleValue(name), v) }),
  hudPosition: (v, name) => ({ hudPosition: parseValue(enumValue(name, HUD_POSITION_VALUES), v) }),
  workers: (v, name) => ({ workers: parseValue(numberValue(name), v) }),
  codec: (v, name) => ({ codec: parseValue(enumValue(name, CODEC_VALUES), v) }),
  quality: (v, name) => ({ quality: parseValue(enumValue(name, QUALITY_VALUES), v) }),
  preset: (v, name) => ({ preset: parseValue(enumValue(name, ENCODER_PRESET_VALUES), v) }),
  tileCache: (v, name) => ({ tileCache: parseValue(stringValue(name), v) }),
  ffmpeg: (v, name) => ({ ffmpeg: parseValue(nullableStringValue(name), v) }),
  ffprobe: (v, name) => ({ ffprobe: parseValue(nullableStringValue(name), v) }),
  skipExisting: (v, name) => ({ skipExisting: parseValue(boolValue(name), v) }),
  recurse: (v, name) => ({ recurse: parseValue(boolValue(name), v) }),
  trackOut: (v, name) => ({ trackOut: parseValue(nullableStringValue(name), v) }),
  json: (v, name) => ({ json: parseValue(boolValue(name), v) }),
  quiet: (v, name) => ({ quiet: parseValue(boolValue(name), v) }),
} satisfies { [K in keyof RenderConfig]: OverrideNormalizer<K> };

export const CONFIG_OPTIONS: readonly AnyConfigOption[] = [
  {
    key: 'outDir',
    cli: { flags: '--out-dir <dir>', help: 'output folder' },
    default: 'out',
    normalize: OVERRIDE_NORMALIZERS.outDir,
  },
  {
    key: 'outSuffix',
    cli: { flags: '--out-suffix <suffix>', help: 'output name = <basename><suffix>.mp4' },
    default: '_map',
    normalize: OVERRIDE_NORMALIZERS.outSuffix,
  },
  {
    key: 'width',
    cli: { flags: '--width <px>', help: 'canvas width in pixels (rounded down to even)', parse: cliNumber },
    default: 768,
    normalize: OVERRIDE_NORMALIZERS.width,
  },
  {
    key: 'height',
    cli: { flags: '--height <px>', help: 'canvas height in pixels (rounded down to even)', parse: cliNumber },
    default: 768,
    normalize: OVERRIDE_NORMALIZERS.height,
  },
  {
    key: 'style',
    cli: { flags: '--style <name>', help: 'map look', choices: MAP_STYLE_VALUES },
    default: 'satellite',
    normalize: OVERRIDE_NORMALIZERS.style,
  },
  {
    key: 'view',
    cli: {
      flags: '--view <mode>',
      help:
        'follow: drone stays centered and the map slides under it; overview: static whole-track map',
      choices: VIEW_MODE_VALUES,
    },
    default: 'follow',
    normalize: OVERRIDE_NORMALIZERS.view,
  },
  {
    key: 'zoom',
    cli: { flags: '--zoom <n>', help: 'fixed view zoom level (0 = auto-fit to the track)', parse: cliNumber },
    default: 0,
    normalize: OVERRIDE_NORMALIZERS.zoom,
  },
  {
    key: 'zoomOut',
    cli: { flags: '--zoom-out <n>', help: 'auto-fit only: pull back n zoom levels', parse: cliNumber },
    default: 1,
    normalize: OVERRIDE_NORMALIZERS.zoomOut,
  },
  {
    key: 'trailColor',
    cli: {
      flags: '--trail-color <hex>',
      help:
        'trail color as hex, RGB or RGBA (e.g. e63946 or #e63946cc; default: the map style\'s color)',
    },
    default: null,
    normalize: OVERRIDE_NORMALIZERS.trailColor,
  },
  {
    key: 'hud',
    cli: {
      flags: '--hud <list>',
      help: 'comma list of heading,alt,speed - or none (alt hides when unavailable)',
    },
    default: { heading: true, alt: false, speed: false },
    normalize: OVERRIDE_NORMALIZERS.hud,
  },
  {
    key: 'headingFormat',
    cli: {
      flags: '--heading-format <format>',
      help: 'heading readout format when heading is shown',
      choices: HEADING_FORMAT_VALUES,
    },
    default: 'arrow',
    normalize: OVERRIDE_NORMALIZERS.headingFormat,
  },
  {
    key: 'hudScale',
    cli: {
      flags: '--hud-scale <n>',
      help: `HUD readout chip scale multiplier (${HUD_SCALE_MIN}-${HUD_SCALE_MAX})`,
      parse: cliNumber,
    },
    default: DEFAULT_HUD_SCALE,
    normalize: OVERRIDE_NORMALIZERS.hudScale,
  },
  {
    key: 'hudPosition',
    cli: {
      flags: '--hud-position <pos>',
      help: 'frame anchor for HUD telemetry readouts',
      choices: HUD_POSITION_VALUES,
    },
    default: DEFAULT_HUD_POSITION,
    normalize: OVERRIDE_NORMALIZERS.hudPosition,
  },
  {
    key: 'workers',
    cli: { flags: '--workers <n>', help: 'parallel render workers', parse: cliNumber },
    default: 4,
    normalize: OVERRIDE_NORMALIZERS.workers,
  },
  {
    key: 'codec',
    cli: { flags: '--codec <name>', help: 'video codec (mp4 container)', choices: CODEC_VALUES },
    default: 'h264',
    normalize: OVERRIDE_NORMALIZERS.codec,
  },
  {
    key: 'quality',
    cli: { flags: '--quality <level>', help: 'encoding quality', choices: QUALITY_VALUES },
    default: 'high',
    normalize: OVERRIDE_NORMALIZERS.quality,
  },
  {
    key: 'preset',
    cli: { flags: '--preset <name>', help: 'encoding speed', choices: ENCODER_PRESET_VALUES },
    default: 'medium',
    normalize: OVERRIDE_NORMALIZERS.preset,
  },
  {
    key: 'tileCache',
    cli: { flags: '--tile-cache <dir>', help: 'tile cache directory (default: per-user cache dir)' },
    default: '',
    normalize: OVERRIDE_NORMALIZERS.tileCache,
  },
  {
    key: 'ffmpeg',
    cli: { flags: '--ffmpeg <path>', help: 'ffmpeg executable (default: embedded binary, then PATH)' },
    default: null,
    normalize: OVERRIDE_NORMALIZERS.ffmpeg,
  },
  {
    key: 'ffprobe',
    cli: { flags: '--ffprobe <path>', help: 'ffprobe executable (default: embedded binary, then PATH)' },
    default: null,
    normalize: OVERRIDE_NORMALIZERS.ffprobe,
  },
  {
    key: 'skipExisting',
    cli: {
      flags: '--skip-existing',
      help: 'skip recordings whose output already exists and matches the source',
    },
    default: false,
    normalize: OVERRIDE_NORMALIZERS.skipExisting,
  },
  {
    key: 'recurse',
    cli: { flags: '--recurse', help: 'scan input folders recursively' },
    default: false,
    normalize: OVERRIDE_NORMALIZERS.recurse,
  },
  {
    key: 'trackOut',
    cli: {
      flags: '--track-out <file>',
      help:
        'write one flight track file to <file>, format from the extension: ' +
        '.gpx, .geojson, .kml, .kmz or .json (the telemetry document; one recording per run)',
    },
    default: null,
    normalize: OVERRIDE_NORMALIZERS.trackOut,
  },
  {
    key: 'json',
    cli: { flags: '--json', help: 'print one NDJSON summary line per recording on stdout' },
    default: false,
    normalize: OVERRIDE_NORMALIZERS.json,
  },
  {
    key: 'quiet',
    cli: { flags: '-q, --quiet', help: 'suppress progress output' },
    default: false,
    normalize: OVERRIDE_NORMALIZERS.quiet,
  },
];

const CLI_NUMBER_RX = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

// The deprecated spelling keeps working through the deprecation window: both
// spellings normalize into the one `trackOut` override key, use warns, and the
// spelling stays rejected once removed (the `trail`-key precedent).
export const TELEMETRY_JSON_ALIAS = {
  inputKey: 'telemetryJson',
  key: 'trackOut',
  flags: '--telemetry-json <file>',
  help: 'deprecated alias of --track-out <file>.json',
  cliWarning:
    'warning: --telemetry-json is deprecated; use --track-out <file>.json (the alias will be removed in a future version)',
  fileWarning:
    'warning: the telemetryJson key is deprecated; use trackOut (the key will be removed in a future version)',
} as const;

export type TrackOutSpelling = 'track-out' | 'telemetry-json';

/**
 * Which spelling of the one trackOut key a raw override object uses. Both
 * spellings within one origin are ambiguous and rejected.
 */
export function trackOutSpellingOf(
  raw: Record<string, unknown>,
  origin: string,
): TrackOutSpelling | null {
  const alias = raw[TELEMETRY_JSON_ALIAS.inputKey] !== undefined;
  const canonical = raw[TELEMETRY_JSON_ALIAS.key] !== undefined;
  if (alias && canonical) {
    throw new Error(
      `${TELEMETRY_JSON_ALIAS.inputKey} and ${TELEMETRY_JSON_ALIAS.key} cannot be combined in ${origin} (use ${TELEMETRY_JSON_ALIAS.key})`,
    );
  }
  return alias ? 'telemetry-json' : canonical ? 'track-out' : null;
}

/**
 * The merged effective config may use only one spelling of the one trackOut
 * key - across the command line and the config file, not just within one of
 * them.
 */
export function assertOneTrackOutSpelling(
  entries: readonly { origin: string; spelling: TrackOutSpelling | null }[],
): void {
  const used = new Set(entries.map((entry) => entry.spelling).filter(Boolean));
  if (used.size > 1) {
    throw new Error(
      `${TELEMETRY_JSON_ALIAS.flags.split(' ')[0]} and --track-out cannot be combined ` +
        'across the command line and the config file (use --track-out)',
    );
  }
}

function cliNumber(raw: unknown): unknown {
  if (typeof raw !== 'string' || !CLI_NUMBER_RX.test(raw.trim())) return raw;
  return Number(raw);
}

export function cliDefaultOf(key: keyof RenderConfig): string | boolean {
  const row = CONFIG_OPTIONS.find((r) => r.key === key);
  if (!row) throw new Error(`unknown config key ${String(key)}`);
  const value = row.default as unknown;
  if (typeof value === 'boolean') return value;
  if (value === null || value === undefined) return '';
  return key === 'hud' ? formatHud(value as HudLayout) : String(value);
}

export const DEFAULT_CONFIG: RenderConfig = Object.freeze(
  Object.fromEntries(
    CONFIG_OPTIONS.map((row) => [row.key, row.default]),
  ) as unknown as RenderConfig,
);
Object.freeze(DEFAULT_CONFIG.hud);

// Removed options stay accepted, ignored with a warning, through one
// deprecation window so existing commands and config files keep working.
// Strict callers (the CLI) refuse the rejectWhenStrict entries outright.
const RETIRED_ZOOM_REASON = 'automatic opening and closing zoom has been removed';

export const RETIRED_OPTIONS = [
  {
    key: 'introSec',
    flags: '--intro-sec <s>',
    reason: RETIRED_ZOOM_REASON,
    rejectWhenStrict: true,
  },
  {
    key: 'outroSec',
    flags: '--outro-sec <s>',
    reason: RETIRED_ZOOM_REASON,
    rejectWhenStrict: true,
  },
  {
    key: 'capture',
    flags: '--capture <mode>',
    reason: 'frames always stream to FFmpeg as raw RGBA',
    rejectWhenStrict: false,
  },
  {
    key: 'browser',
    flags: '--browser <path>',
    reason: 'rendering no longer needs a browser',
    rejectWhenStrict: false,
  },
] as const;

export type RetiredOption = (typeof RETIRED_OPTIONS)[number];

export const RETIRED_OPTION_HELP = 'Deprecated and ignored. Remove this option from your settings.';

export function longFlagOf(flags: string): string {
  const tokens = flags.split(/[ ,|]+/);
  return tokens.find((token) => token.startsWith('--')) ?? tokens[0];
}

export function retiredOptionWarning(option: string): string {
  const retired = RETIRED_OPTIONS.find(
    ({ key, flags }) => option === key || option === longFlagOf(flags),
  );
  if (!retired) throw new Error(`unknown retired option ${option}`);
  return `deprecated option ${option} is ignored: ${retired.reason}`;
}

/** @deprecated Use `RETIRED_OPTIONS`. */
export const RETIRED_ZOOM_OPTIONS = RETIRED_OPTIONS.filter(({ rejectWhenStrict }) => rejectWhenStrict);

/** @deprecated Use `RETIRED_OPTIONS`. */
export const RETIRED_RENDER_OPTIONS = RETIRED_OPTIONS.filter(({ rejectWhenStrict }) => !rejectWhenStrict);

/** @deprecated Use `RETIRED_OPTION_HELP`. */
export const RETIRED_ZOOM_HELP = RETIRED_OPTION_HELP;

/** @deprecated Use `retiredOptionWarning`. */
export function retiredZoomWarning(option: string): string {
  return `deprecated option ${option} is ignored: ${RETIRED_ZOOM_REASON}`;
}

/** @deprecated Use `retiredOptionWarning`. */
export const retiredRenderWarning = retiredOptionWarning;

export interface RetiredOptionPolicy {
  rejectStrictRetired?: boolean;
  /** @deprecated Use `rejectStrictRetired`. */
  rejectRetiredZoom?: boolean;
}

function retiredShape(options: readonly RetiredOption[]): z.ZodRawShape {
  return Object.fromEntries(options.map(({ key }) => [key, z.unknown().optional()]));
}

const OVERRIDE_SHAPE = {
  ...Object.fromEntries(
    CONFIG_OPTIONS.map((row) => [row.key, z.unknown().optional()]),
  ),
  // The deprecated alias is accepted as an input spelling only; it never
  // becomes its own config key.
  [TELEMETRY_JSON_ALIAS.inputKey]: z.unknown().optional(),
  ...retiredShape(RETIRED_OPTIONS.filter(({ rejectWhenStrict }) => !rejectWhenStrict)),
} as z.ZodRawShape;

const LEGACY_OVERRIDE_SHAPE = {
  ...OVERRIDE_SHAPE,
  ...retiredShape(RETIRED_OPTIONS.filter(({ rejectWhenStrict }) => rejectWhenStrict)),
} as z.ZodRawShape;

export function normalizeOverrides(
  raw: Record<string, unknown>,
  origin: string,
  onDeprecated?: (message: string) => void,
  { rejectStrictRetired, rejectRetiredZoom }: RetiredOptionPolicy = {},
): ConfigOverrides {
  const strict = rejectStrictRetired ?? rejectRetiredZoom ?? false;
  parseValue(
    strictShape(strict ? OVERRIDE_SHAPE : LEGACY_OVERRIDE_SHAPE, {
      invalid: `invalid config overrides in ${origin}`,
      unknownKey: (key) => `unknown config key ${key} in ${origin}`,
    }),
    raw,
  );
  const out: ConfigOverrides = {};
  for (const key of Object.keys(raw)) {
    if (key === TELEMETRY_JSON_ALIAS.inputKey) continue;
    if (RETIRED_OPTIONS.some((option) => option.key === key)) {
      onDeprecated?.(retiredOptionWarning(key));
      continue;
    }
    const normalize = OVERRIDE_NORMALIZERS[key as keyof RenderConfig];
    const value = raw[key];
    if (value === undefined) continue;
    Object.assign(out, normalize(value, `${origin}: ${key}`));
  }
  // Both spellings at once is ambiguous and rejected; the alias alone warns
  // and lands on the canonical key.
  const spelling = trackOutSpellingOf(raw, origin);
  if (spelling === 'telemetry-json') {
    onDeprecated?.(TELEMETRY_JSON_ALIAS.fileWarning);
    Object.assign(
      out,
      OVERRIDE_NORMALIZERS.trackOut(
        raw[TELEMETRY_JSON_ALIAS.inputKey],
        `${origin}: ${TELEMETRY_JSON_ALIAS.inputKey}`,
      ),
    );
  }
  return out;
}

export function effectiveZoomOut(config: Pick<RenderConfig, 'zoom' | 'zoomOut'>): number {
  return config.zoom > 0 ? 0 : config.zoomOut;
}

const LOOK_SETTINGS_KEYS = [
  'style',
  'view',
  'zoom',
  'zoomOut',
  'hud',
  'headingFormat',
  'hudScale',
  'hudPosition',
  'trailColor',
] as const;
const ENCODE_SETTINGS_KEYS = ['codec', 'quality', 'preset'] as const;
export const SETTINGS_KEYS = [...LOOK_SETTINGS_KEYS, ...ENCODE_SETTINGS_KEYS] as const;

export type AppearanceSettings = Pick<RenderConfig, (typeof LOOK_SETTINGS_KEYS)[number]>;
export type EncodeSettings = Pick<RenderConfig, (typeof ENCODE_SETTINGS_KEYS)[number]>;
export type SettingsPatch = Pick<RenderConfig, (typeof SETTINGS_KEYS)[number]>;

/** The look projection every consumer shares; hud is cloned so no caller can
    leak chip state into another owner. */
export function appearanceOf(config: AppearanceSettings): AppearanceSettings {
  return {
    style: config.style,
    view: config.view,
    zoom: config.zoom,
    zoomOut: config.zoomOut,
    hud: { ...config.hud },
    headingFormat: config.headingFormat,
    hudScale: config.hudScale,
    hudPosition: config.hudPosition,
    trailColor: config.trailColor,
  };
}

export function settingsPatchOf(config: RenderConfig): SettingsPatch {
  return {
    ...appearanceOf(config),
    codec: config.codec,
    quality: config.quality,
    preset: config.preset,
  };
}

const SETTINGS_SHAPE = Object.fromEntries(
  SETTINGS_KEYS.map((key) => [key, z.unknown().optional()]),
) as z.ZodRawShape;

export function parseSettingsPatch(raw: unknown, origin: string): SettingsPatch {
  parseValue(
    strictShape(SETTINGS_SHAPE, {
      invalid: `invalid settings in ${origin}`,
      unknownKey: (key) => `unknown settings key ${key} in ${origin}`,
    }),
    raw,
  );
  const flat = { ...(raw as Record<string, unknown>) };
  const hud = patchHud(flat.hud, `${origin}: hud`);
  delete flat.hud;
  const patch: ConfigOverrides = { ...normalizeOverrides(flat, origin) };
  if (hud !== undefined) patch.hud = hud;
  for (const key of SETTINGS_KEYS) {
    if (patch[key] === undefined) {
      throw new Error(`missing settings key ${key} in ${origin}`);
    }
  }
  const settings = patch as SettingsPatch;
  validateRenderConfig({ ...DEFAULT_CONFIG, ...settings, hud: { ...settings.hud } });
  return settings;
}

// Pick requests use the legacy IPC error messages. validateRenderConfig uses CLI messages.
export function parseAppearanceSettings(raw: unknown): AppearanceSettings {
  const look = asRecord(raw);
  const { style, view, hud } = look;
  const mapStyle = parseValue(
    z.enum(MAP_STYLE_VALUES, {
      error: (issue) => `unknown map style: ${String(issue.input)}`,
    }),
    style,
  );
  const viewMode = parseValue(
    z.enum(VIEW_MODE_VALUES, {
      error: (issue) => `unknown view: ${String(issue.input)}`,
    }),
    view,
  );
  const zoom = parseValue(numberValue('zoom'), look.zoom);
  const zoomOut = parseValue(numberValue('zoom-out'), look.zoomOut);
  requireNonNegative(zoom, 'zoom must be >= 0 (0 = auto-fit)');
  requireNonNegative(zoomOut, 'zoom-out must be >= 0');
  const trailColor = asTrailColor(look.trailColor ?? null, 'trail color');
  const headingFormat =
    look.headingFormat === undefined
      ? DEFAULT_CONFIG.headingFormat
      : parseValue(
          z.enum(HEADING_FORMAT_VALUES, {
            error: (issue) => `unknown heading format: ${String(issue.input)}`,
          }),
          look.headingFormat,
        );
  const hudScale =
    look.hudScale === undefined
      ? DEFAULT_CONFIG.hudScale
      : parseValue(hudScaleValue('hud-scale'), look.hudScale);
  const hudPosition =
    look.hudPosition === undefined
      ? DEFAULT_CONFIG.hudPosition
      : parseValue(
          z.enum(HUD_POSITION_VALUES, {
            error: (issue) => `unknown hud position: ${String(issue.input)}`,
          }),
          look.hudPosition,
        );
  const chips = asRecord(hud);
  return {
    style: mapStyle,
    view: viewMode,
    zoom,
    zoomOut,
    hud: { heading: !!chips.heading, alt: !!chips.alt, speed: !!chips.speed },
    headingFormat,
    hudScale,
    hudPosition,
    trailColor,
  };
}

export const MIN_DIMENSION = 64;

export function isValidDimensions(width: number, height: number): boolean {
  // NaN-safe: the >= form fails for NaN, where a plain < would let it pass.
  return width >= MIN_DIMENSION && height >= MIN_DIMENSION;
}

function validateDimensions(width: number, height: number): void {
  if (!isValidDimensions(width, height)) {
    throw new Error(`width and height must be at least ${MIN_DIMENSION}`);
  }
}

export function normalizeDimensions(
  width: number,
  height: number,
): { width: number; height: number } {
  return {
    width: Math.max(MIN_DIMENSION, 2 * Math.floor(width / 2)),
    height: Math.max(MIN_DIMENSION, 2 * Math.floor(height / 2)),
  };
}

// The CLI and IPC validators share the bounds check and supply their own error messages.
function isNonNegative(value: number): boolean {
  return value >= 0;
}

function requireNonNegative(value: number, message: string): void {
  if (!isNonNegative(value)) throw new Error(message);
}

function isValidHudScale(value: number): boolean {
  return Number.isFinite(value) && value >= HUD_SCALE_MIN && value <= HUD_SCALE_MAX;
}

function requireHudScale(value: number): void {
  if (!isValidHudScale(value)) {
    throw new Error(`hud-scale must be between ${HUD_SCALE_MIN} and ${HUD_SCALE_MAX}`);
  }
}

function isValidHudPosition(value: unknown): value is HudPosition {
  return typeof value === 'string' && (HUD_POSITION_VALUES as readonly string[]).includes(value);
}

function requireHudPosition(value: HudPosition): void {
  if (!isValidHudPosition(value)) {
    throw new Error(
      `invalid value for hud-position: ${String(value)} (use ${HUD_POSITION_VALUES.join(' | ')})`,
    );
  }
}

function isValidWorkerCount(workers: number): boolean {
  return Number.isInteger(workers) && workers >= 1;
}

export function isValidRenderConfig(config: RenderConfig): boolean {
  return (
    isValidDimensions(config.width, config.height) &&
    isValidWorkerCount(config.workers) &&
    isNonNegative(config.zoom) &&
    isNonNegative(config.zoomOut) &&
    isValidHudScale(config.hudScale) &&
    isValidHudPosition(config.hudPosition) &&
    config.outSuffix !== ''
  );
}

export function validateRenderConfig(config: RenderConfig): void {
  validateDimensions(config.width, config.height);
  if (!isValidWorkerCount(config.workers)) {
    throw new Error('workers must be a positive integer');
  }
  requireNonNegative(config.zoom, 'zoom must be >= 0 (0 = auto-fit)');
  requireNonNegative(config.zoomOut, 'zoom-out must be >= 0');
  requireHudScale(config.hudScale);
  requireHudPosition(config.hudPosition);
  if (!config.outSuffix) throw new Error('out-suffix must not be empty');
}

export function finalizeRenderConfig(config: RenderConfig): RenderConfig {
  validateRenderConfig(config);
  return { ...config, ...normalizeDimensions(config.width, config.height) };
}

export interface ExportRequest {
  outPath: string;
  config: RenderConfig;
}

const MAIN_OWNED_KEYS = [
  // TELEMETRY_JSON_ALIAS.inputKey stays stripped as a legacy spelling of
  // trackOut, so neither spelling can leak into an export request's config.
  'outDir', 'outSuffix', 'tileCache', 'ffmpeg', 'ffprobe', 'workers',
  'skipExisting', 'recurse', 'trackOut', TELEMETRY_JSON_ALIAS.inputKey, 'json', 'quiet',
] as const;

function parseRequestConfig(raw: unknown, base: RenderConfig): RenderConfig {
  if (!isRecord(raw)) {
    throw new Error('invalid export request: config');
  }
  const flat = { ...raw };
  for (const key of MAIN_OWNED_KEYS) delete flat[key];
  const { hud, ...rest } = flat;
  const hudSpec =
    hud === undefined || hud === null
      ? undefined
      : parseValue(hudSpecSchema('export request: config: hud'), hud);
  const config = { ...base, ...normalizeOverrides(rest, 'export request: config') };
  const merged = hudSpec === undefined ? config : { ...config, hud: hudSpec };
  return finalizeRenderConfig(merged);
}

const EXPORT_REQUEST_SCHEMA = z.preprocess(
  keyedObjectInput,
  strictShape(
    {
      outPath: z.unknown().optional(),
      config: z.unknown().optional(),
    },
    {
      invalid: 'invalid export request',
      unknownKey: (key) => `unknown export request key ${key}`,
    },
  ),
);

export function parseExportRequest(raw: unknown, base: RenderConfig): ExportRequest {
  const request = parseValue(EXPORT_REQUEST_SCHEMA, raw);
  const outPath = parseValue(stringValue('export request: outPath'), request.outPath);
  if (!outPath.toLowerCase().endsWith('.mp4')) {
    throw new Error(`export request: outPath must be an .mp4 file: ${outPath}`);
  }
  return { outPath, config: parseRequestConfig(request.config, base) };
}
