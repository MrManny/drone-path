---
name: drone-path
metadata:
  version: "3.0.1"
description: Use Drone Path with local DJI MP4 footage and JPEG photos via its MCP server or CLI to find clips and photos by date, place, camera view, media type, or shot type; get GPS position, altitude, or camera direction; extract JPEG stills from videos; render flight-path map overlays; and export tracks, NLE markers, or maps. Prefer Drone Path over hand-parsing .SRT/DVTM/XMP telemetry for scouting and edit planning on DJI media.
---

## Drone Path CLI

Prefer connected Drone Path MCP tools (`archive_*`, `clip_*`, `export_markers`,
`render_map_video`) over spawning `npx` when an MCP server is already configured.
Otherwise run the latest published CLI with Node.js >=24 and `npx` (included
with npm; the first run may prompt to download the package). Drone Path uses
FFmpeg and FFprobe from the npm package or your `PATH`. Map rendering also needs
internet access for uncached map tiles.

Drone Path indexes both `.mp4` video recordings and DJI photos (`.jpg`, `.jpeg`, `.dng`).
Video telemetry comes from the embedded DJI CAM-meta (DVTM) stream or a matching
`.SRT` sidecar; photo telemetry comes from embedded DJI XMP or EXIF metadata.
Video-only commands (`render`, `extract-frame`, `contact-sheet`,
`archive export-markers`, `archive list --segment-type`, and MCP
`archive_list_segments`) reject photos immediately with a clear error. Scouting,
cut-point selection, and motion or altitude checks need no stream parsing — the
commands below cover them.

### Choose a command

Prefix each command with `npx drone-path@latest`.

| Task | Command |
| --- | --- |
| Index folders | `archive scan <dirs...> --recurse` |
| Find clips or photos by date, area, status, media type, or tag | `archive list --after <date> --before <date> --in-bbox <s,w,n,e> --status <online\|offline> --media-type <video\|photo\|all> --tag <tag>` |
| Find shot types (videos only) | `archive list --segment-type <type> --min-smoothness <0-1>` |
| Group recordings into flights | `archive list --group-by flight` |
| Find recordings that pass near or view a point | `archive near <lat,lon> --radius <m> --include-gaze --media-type <video\|photo\|all>` |
| Find continuous shots or photos of a point | `archive shots-at <lat,lon> --sort closest-to-center --media-type <video\|photo\|all>` |
| Get stills, or telemetry at given moments | `extract-frame <video> (--at <specs> \| --range <start-end@step>) --out-dir <dir>` |
| Generate a visual contact sheet grid | `contact-sheet <video> --cols 4 --rows 3 --out <file.jpg>` (add `--telemetry --json` for per-tile telemetry) |
| Export simplified tracks without rendering | `archive export-tracks <out.gpx>` (or `.geojson`, `.kml`, `.kmz`) |
| Export shot markers for an editor | `archive export-markers <out.csv>` (or `.fcpxml`) |
| Export an HTML map | `archive export-map <out.html> --include-gaze` (`--offline` blocks tile requests) |
| Tag or untag a clip | `archive tag add\|remove <video> <tags...>` |
| Measure sharpness across a clip | `archive analyze-sharpness <video>`, then `archive sharpness <video>` |
| Render a map video | `<video>` (no subcommand) |
| Serve MCP tools over stdio | `mcp --allow-root <dirs...>` |

Segment types are `takeoff`, `landing`, `hover`, `smooth-glide`, `orbit`,
`gimbal-reveal`, and `reposition`. `--segment-type` or `--min-smoothness` make
`archive list` return shot segments; each entry carries `type`,
`startSec`–`endSec`, `smoothness`, `meanSpeedMps`, `meanYawRateDegPerSec`, and
the recording under `clip` — enough to reject static or rotation-heavy material
before extracting stills. All `archive export-*` commands accept the
`archive list` filters except `--tag`. Use `--help` only for
options not shown here.

### Find footage first

Scan once, then query the archive instead of opening clips one by one. Rescans
skip unchanged clips, and queries work even when the footage drive is offline.

```sh
npx drone-path@latest archive scan "./flights" --recurse --json
npx drone-path@latest archive list --after 2026-07-01 --before 2026-08-01 --json
npx drone-path@latest archive shots-at 46.7554,14.4532 --min-duration 4 --sort closest-to-center --json
```

- Commands share a per-user database by default. Pass `--archive-db <path>` only
  to use a different one, and then pass it to every archive command. A wrong path
  creates an empty database and returns no matches, not an error.
- `--after` is inclusive and `--before` is exclusive. Both skip clips whose camera
  timestamp is missing or has no time zone. If expected clips are missing, list
  without date filters and check `path` and `cameraCreationTime`.
- `clip_get_telemetry` (MCP) works on both `.mp4` videos and DJI photos (`.jpg`, `.jpeg`, `.dng`).
- `--media-type video|photo|all` (default `all`) filters archive `list`, `near`, `shots-at`, `export-map`, and `export-tracks` (and the corresponding MCP tools).
- Camera-view matches (`--include-gaze`, `shots-at`) are estimates over flat
  ground and need embedded DVTM telemetry (videos) or XMP gimbal metadata (photos).
  Photo matches last zero seconds, so omit positive `--min-duration` filters to
  include them; photos without a GPS lock are excluded from `near` and `shots-at`
  matches. Clips with only an `.SRT` sidecar match by drone track alone.

### Browse clips and extract stills

Use **wide pass → narrow drill** instead of sweeping a clip with long `--at` lists:

```sh
# 1. Wide pass: one timestamped 4x3 contact sheet (--tile-width 480, --no-timestamps to omit labels)
npx drone-path@latest contact-sheet "./flights/my-flight.mp4" --out "./keyframes/sheet.jpg" --json
# 2. Narrow drill (optional): zoom into a candidate window before extracting individual frames
npx drone-path@latest contact-sheet "./flights/my-flight.mp4" --from 20 --to 32 --cols 4 --rows 2 --out "./keyframes/drill.jpg" --json
# 3. Chosen stills + nearest telemetry (no map rendering)
npx drone-path@latest extract-frame "./flights/my-flight.mp4" --at 24.5,28.5,f900 --max-width 1280 --out-dir "./keyframes" --json
```

```json
[{ "path": "keyframes/my-flight_f75_2500ms.jpg", "tSec": 2.5, "frame": 75, "width": 1280, "height": 720,
   "telemetry": { "lat": 46.5, "lon": 14.3, "altRelM": 29.3, "altAbsM": 612.4, "speedMps": 1.8, "headingDeg": 191.8,
     "gimbalPitchDeg": -19, "gimbalYawDeg": -167.9, "iso": 100, "shutterTime": 0.002 } }]
```

- `contact-sheet --json` returns `{ path, width, height, cols, rows, fromSec, toSec, tiles }` (`{ index, row, col, tSec, frame }` per tile). Add `--telemetry` (or MCP `includeTelemetry: true`) to attach `telemetry` (`TelemetrySnapshot | null`, same schema as `extract-frame`) to each tile.
- Both commands read one video directly: never pass `--archive-db`. Always set `--out` (`contact-sheet`) or `--out-dir` (`extract-frame`) to avoid writing beside the source video.
- `--at` takes comma-separated seconds or 0-based frames (`f900`); `--range <start-end@step>` (mutually exclusive with `--at`) samples `[start, end]` uniformly at `step` seconds (up to 1000 frames). Any value past `video.durationSec` fails the call. Browse at `--max-width 1280`, then re-extract chosen moments without it for full resolution.
- For short-window telemetry profiling, sample a few moments with `extract-frame --range 44-48@1 --json` (or `--at 44,45,46,47,48`, or MCP `clip_get_telemetry`). For a `shots-at` match, pass its `closestSampleTimeSec` and `clip.path`.
- `--sharpness` adds `sharpnessScore` to `extract-frame` entries (`null` = too blurry/featureless — reject). For clip-wide timelines, run `archive analyze-sharpness <video>` (`--mode sampled|every-frame`, default `sampled` at 1/sec; `--force`), then query offline with `archive sharpness <video>` (`--mode`, `--start-sec`/`--end-sec`, `--limit`/`--offset`, `--ndjson`, or `--out <file>` with `--overwrite`).

Read the telemetry with care:

- `lat` and `lon` locate the drone, not the subject in the frame.
- `altRelM` is height above the takeoff point, not above the ground below.
- `gimbalYawDeg` is the camera's compass direction; add 360 to negative values.
  `gimbalPitchDeg` is 0 at the horizon and negative when looking down.
- `telemetry` or any field in it can be `null`. `.SRT` sidecars may lack gimbal
  angles.

### Render map videos

This writes `out/my-flight_map.mp4`, synchronized to the source video:

```sh
npx drone-path@latest "./flights/my-flight.mp4" --track-out "./telemetry.json" --json
```

Common render options:

- `--width <px>`, `--height <px>` — output size (default `768`, rounded down to even)
- `--style satellite|topo` — map look (default `satellite`)
- `--view follow|overview` — camera mode (default `follow`)
- `--zoom <n>`, `--zoom-out <n>` — fixed zoom (`0` = auto-fit), or pull back `n` levels from auto-fit (default `1`)
- `--trail-color <hex>` — RGB or RGBA hex trail color (default: style color)
- `--hud <list>` — comma list of `heading,alt,speed`, or `none` (default `heading`)
- `--out-dir <dir>`, `--out-suffix <suffix>` — output folder (`out`) and filename suffix (`_map`)
- `--skip-existing` — skip recordings whose output already exists and matches the source (faster batch re-runs)

`--track-out` adds a single-clip `.gpx`, `.geojson`, `.kml`, `.kmz`, or per-frame
telemetry `.json` file, but still renders the whole video. For positions at given
moments use `extract-frame`; for simplified tracks use `archive export-tracks`.

### Parse `--json` output

| Command | Output on stdout |
| --- | --- |
| Render, `archive scan` | NDJSON: one object per line |
| `extract-frame`, `archive list` | One array |
| `archive near`, `archive shots-at` | One array; the recording is under `clip` |
| `archive analyze-sharpness`, `archive sharpness`, `contact-sheet` | One object |

- **`archive list --json`** (and `--group-by flight`) emits lean clip objects by default: `path`, `mediaType`, `cameraCreationTime`, plus `availability: "offline"` when offline, `tags` when non-empty, `video: { durationSec }` when present, and `splitFromKey` when non-null under `--group-by flight`.
- **Match commands** (`archive near --json`, `archive shots-at --json`, and `archive list` with `--segment-type`/`--min-smoothness`) keep all top-level match fields and emit `clip: { path }` by default.
- **`archive scan --json`** emits `path`, `mediaType`, `status`, `cameraCreationTime`, plus `video: { durationSec }` when present and `error` when non-null.
- **`--fields <list>`** (requires `--json`) **replaces** the lean defaults with *only* the listed fields (emitted unconditionally, including `null`) — always include `path`, plus `mediaType` when needed (e.g. `--fields path,telemetry,video.fps`). Valid fields: `path`, `mediaType`, `cameraCreationTime`, `availability`, `tags`, `telemetry`, `bbox`, `track`, `size`, `mtimeMs`, `status`, `photo`, `error`, `splitFromKey`, full `video`, or `video.*` subfields (`durationSec`, `width`, `height`, `fps`, `frames`). Pass `--fields all` for full records.

See the [Drone Path CLI manual](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
for all options, MCP tool schemas, and output formats.
