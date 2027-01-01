---
name: drone-path
metadata:
  version: "3.0.1"
description: Use Drone Path with local DJI MP4 videos and JPEG/DNG photos via MCP or CLI to find media by date, place, camera view, media type, or shot type; inspect GPS, altitude, or camera direction; extract JPEG stills; render flight-path map overlays; and export tracks, NLE markers, or maps. Prefer Drone Path over hand-parsing .SRT/DVTM/XMP telemetry for scouting and edit planning.
---

## Drone Path CLI

Prefer connected Drone Path MCP tools (`archive_*`, `clip_*`, `export_markers`,
`render_map_video`) over `npx` when configured. Otherwise run the latest CLI
with Node.js >=24 and `npx` (first run may prompt to install). Drone Path uses
bundled or `PATH` FFmpeg/FFprobe; map rendering also needs internet access for
uncached tiles.

Drone Path indexes `.mp4` videos and DJI photos (`.jpg`, `.jpeg`, `.dng`). Video
telemetry comes from embedded DJI CAM-meta (DVTM) or a matching `.SRT` sidecar;
photo telemetry comes from embedded DJI XMP or EXIF metadata. Video-only
commands (`render`, `extract-frame`, `contact-sheet`, `archive export-markers`,
`archive list --segment-type`, and MCP `archive_list_segments`) reject photos
with an error. Scouting, cut-point selection, and motion or altitude checks need
no manual stream parsing — use the commands below.

### Choose a command

Prefix each command with `npx drone-path@latest`.

| Task | Command |
| --- | --- |
| Index folders | `archive scan <dirs...> --recurse` |
| Find media by date, area, status, media type, or tag | `archive list --after <date> --before <date> --in-bbox <s,w,n,e> --status <online\|offline> --media-type <video\|photo\|all> --tag <tag>` |
| Find shot types (videos only) | `archive list --segment-type <type> --min-smoothness <0-1>` |
| Group recordings into flights | `archive list --group-by flight` |
| Find media passing near or viewing a point | `archive near <lat,lon> --radius <m> --include-gaze --media-type <video\|photo\|all>` |
| Find shots or photos of a point | `archive shots-at <lat,lon> --sort closest-to-center --media-type <video\|photo\|all>` |
| Extract stills or telemetry at moments | `extract-frame <video> (--at <specs> \| --range <start-end@step>) --out-dir <dir>` |
| Generate a contact sheet grid | `contact-sheet <video> --cols 4 --rows 3 --out <file.jpg>` (add `--telemetry --json` for per-tile telemetry) |
| Export simplified tracks | `archive export-tracks <out.gpx>` (or `.geojson`, `.kml`, `.kmz`) |
| Export shot markers for an editor | `archive export-markers <out.csv>` (or `.fcpxml`) |
| Export an HTML map | `archive export-map <out.html> --include-gaze` (`--offline` blocks tile requests) |
| Tag or untag a clip | `archive tag add\|remove <video> <tags...>` |
| Measure clip sharpness | `archive analyze-sharpness <video>`, then `archive sharpness <video>` |
| Render a map video | `<video>` (no subcommand) |
| Serve MCP tools over stdio | `mcp --allow-root <dirs...>` |

Segment types: `takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`,
`gimbal-reveal`, `reposition`. `--segment-type` or `--min-smoothness` makes
`archive list` return shot segments (`type`, `startSec`–`endSec`, `smoothness`,
`meanSpeedMps`, `meanYawRateDegPerSec`, and `clip`) — enough to reject static or
rotation-heavy footage before extracting stills. All `archive export-*` commands
accept `archive list` filters except `--tag`. Use `--help` only for unlisted
options.

### Find footage first

Scan once, then query the archive instead of inspecting clips one by one.
Rescans skip unchanged clips, and queries work even when the drive is offline.

```sh
npx drone-path@latest archive scan "./flights" --recurse --json
npx drone-path@latest archive list --after 2026-07-01 --before 2026-08-01 --json
npx drone-path@latest archive shots-at 46.7554,14.4532 --min-duration 4 --sort closest-to-center --json
```

- Commands share a per-user database by default. Pass `--archive-db <path>` only
  for a custom database, and repeat it on every archive command; a wrong path
  creates an empty database instead of erroring.
- `--after` is inclusive and `--before` is exclusive. Both skip clips with
  missing or timezone-less camera timestamps. If clips are missing, list without
  date filters and check `path` and `cameraCreationTime`.
- MCP `clip_get_telemetry` works on `.mp4` videos and DJI photos (`.jpg`,
  `.jpeg`, `.dng`).
- `--media-type video|photo|all` (default `all`) filters archive `list`, `near`,
  `shots-at`, `export-map`, `export-tracks`, and their MCP equivalents.
- Camera-view matches (`--include-gaze`, `shots-at`) assume flat ground and need
  DVTM telemetry (videos) or XMP gimbal metadata (photos). Photo matches last
  0s, so omit positive `--min-duration` to include them; photos without a GPS
  lock are excluded from `near` and `shots-at`. `.SRT`-only clips match by drone
  track alone.

### Browse clips and extract stills

Use **wide pass → narrow drill** instead of sweeping a clip with long `--at`
lists:

```sh
# 1. Wide pass: 4x3 timestamped sheet (--tile-width 480, --no-timestamps)
npx drone-path@latest contact-sheet "./flights/my-flight.mp4" --out "./keyframes/sheet.jpg" --json
# 2. Narrow drill (optional): zoom into a candidate window
npx drone-path@latest contact-sheet "./flights/my-flight.mp4" --from 20 --to 32 --cols 4 --rows 2 --out "./keyframes/drill.jpg" --json
# 3. Chosen stills + nearest telemetry
npx drone-path@latest extract-frame "./flights/my-flight.mp4" --at 24.5,28.5,f900 --max-width 1280 --out-dir "./keyframes" --json
```

```json
[{ "path": "keyframes/my-flight_f75_2500ms.jpg", "tSec": 2.5, "frame": 75, "width": 1280, "height": 720,
   "telemetry": { "lat": 46.5, "lon": 14.3, "altRelM": 29.3, "altAbsM": 612.4, "speedMps": 1.8, "headingDeg": 191.8,
     "gimbalPitchDeg": -19, "gimbalYawDeg": -167.9, "iso": 100, "shutterTime": 0.002 } }]
```

- `contact-sheet --json` returns `{ path, width, height, cols, rows, fromSec,
  toSec, tiles }` (`{ index, row, col, tSec, frame }` per tile). Add
  `--telemetry` (MCP: `includeTelemetry: true`) to attach `telemetry`
  (`TelemetrySnapshot | null`, same schema as `extract-frame`) to each tile.
- Both commands read one video directly — never pass `--archive-db`. Always set
  `--out` (`contact-sheet`) or `--out-dir` (`extract-frame`) to avoid writing
  beside the source video.
- `--at` takes comma-separated seconds or 0-based frames (`f900`); `--range
  <start-end@step>` (mutually exclusive with `--at`) samples `[start, end]`
  every `step` seconds (max 1000 frames). Values past `video.durationSec` fail.
  Browse with `--max-width 1280`, then re-extract chosen frames at full
  resolution.
- For short-window telemetry, sample with `extract-frame --range 44-48@1 --json`
  (or `--at`, or MCP `clip_get_telemetry`). For a `shots-at` match, pass its
  `closestSampleTimeSec` and `clip.path`.
- `--sharpness` adds `sharpnessScore` to `extract-frame` entries (`null` = too
  blurry/featureless — reject). For clip-wide timelines, run
  `archive analyze-sharpness <video>` (`--mode sampled|every-frame`, default
  `sampled` at 1/sec; `--force`), then query offline with
  `archive sharpness <video>` (`--mode`, `--start-sec`/`--end-sec`,
  `--limit`/`--offset`, `--ndjson`, or `--out <file>` with `--overwrite`).

Read the telemetry with care:

- `lat` and `lon` locate the drone, not the subject in the frame.
- `altRelM` is height above takeoff, not above the ground below.
- `gimbalYawDeg` is the camera compass direction (add 360 to negative values);
  `gimbalPitchDeg` is 0 at the horizon and negative looking down.
- `telemetry` or any field in it can be `null`; `.SRT` sidecars may lack gimbal
  angles.

### Render map videos

This writes `out/my-flight_map.mp4`, synchronized to the source video:

```sh
npx drone-path@latest "./flights/my-flight.mp4" --track-out "./telemetry.json" --json
```

Common render options:

- `--width <px>`, `--height <px>` — output size (default `768`, rounded down to
  even)
- `--style satellite|topo` — map look (default `satellite`)
- `--view follow|overview` — camera mode (default `follow`)
- `--zoom <n>`, `--zoom-out <n>` — fixed zoom (`0` = auto-fit), or pull back `n`
  levels from auto-fit (default `1`)
- `--trail-color <hex>` — RGB or RGBA hex trail color (default: style color)
- `--hud <list>` — comma list of `heading,alt,speed`, or `none` (default
  `heading`)
- `--hud-scale <n>` — HUD readout chip scale multiplier from `0.5` to `2.5`
  (default `1`; scales chips independently of map chrome)
- `--hud-position <pos>` — frame anchor for HUD telemetry readouts: `top-left`
  (default), `top-center`, `top-right`, `bottom-left`, `bottom-center`, or
  `bottom-right` (`hudPosition` in `.dronepath.json` and MCP)
- `--out-dir <dir>`, `--out-suffix <suffix>` — output folder (`out`) and suffix
  (`_map`)
- `--skip-existing` — skip clips whose output already exists and matches the
  source (faster batch re-runs)

`--track-out` adds a single-clip `.gpx`, `.geojson`, `.kml`, `.kmz`, or
per-frame telemetry `.json`, but still renders the full video. Use
`extract-frame` for positions at specific moments and `archive export-tracks`
for simplified tracks.

### Parse `--json` output

| Command | Output on stdout |
| --- | --- |
| Render, `archive scan` | NDJSON: one object per line |
| `extract-frame`, `archive list` | One array |
| `archive near`, `archive shots-at` | One array; the recording is under `clip` |
| `archive analyze-sharpness`, `archive sharpness`, `contact-sheet` | One object |

- **`archive list --json`** (and `--group-by flight`) defaults to lean clip
  objects: `path`, `mediaType`, `cameraCreationTime`, plus
  `availability: "offline"` when offline, `tags` when non-empty,
  `video: { durationSec }` when present, and `splitFromKey` when non-null under
  `--group-by flight`.
- **Match commands** (`archive near --json`, `archive shots-at --json`, and
  `archive list` with `--segment-type`/`--min-smoothness`) keep all top-level
  match fields and default to `clip: { path }`.
- **`archive scan --json`** defaults to `path`, `mediaType`, `status`,
  `cameraCreationTime`, plus `video: { durationSec }` when present and `error`
  when non-null.
- **`--fields <list>`** (requires `--json`) **replaces** the lean defaults with
  *only* the listed fields (emitted unconditionally, including `null`) — always
  include `path`, plus `mediaType` when needed (e.g.
  `--fields path,telemetry,video.fps`). Valid fields: `path`, `mediaType`,
  `cameraCreationTime`, `availability`, `tags`, `telemetry`, `bbox`, `track`,
  `size`, `mtimeMs`, `status`, `photo`, `error`, `splitFromKey`, full `video`,
  or `video.*` subfields (`durationSec`, `width`, `height`, `fps`, `frames`).
  Pass `--fields all` for full records.

See the [Drone Path CLI manual](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
for all options, MCP tool schemas, and output formats.
