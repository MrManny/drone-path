---
name: drone-path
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
Video-only commands (`render`, `extract-frame`,
`contact-sheet`, `export-markers`, and `archive_list_segments`) reject photos
immediately with a clear error. Scouting, cut-point selection, and motion or
altitude checks need no stream parsing — the commands below cover them.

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
| Get stills, or telemetry at given moments | `extract-frame <video> --at <specs> --out-dir <dir>` |
| Generate a visual contact sheet grid | `contact-sheet <video> --cols 4 --rows 3 --out <file.jpg>` |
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
`archive list` filters except `--tag`; add `--redact-launch <m>` to track and
HTML map exports to hide launch and landing locations. Use `--help` only for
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
  Photo matches last zero seconds, so omit positive `--min-duration` filters to include them.
  Clips with only an `.SRT` sidecar match by drone track alone.

### Extract stills and telemetry

`extract-frame --json` returns the telemetry nearest to each frame, without
rendering a map:

```sh
npx drone-path@latest extract-frame "./flights/my-flight.mp4" --at 2.5,10,f900 --max-width 1280 --out-dir "./keyframes" --json
```

```json
[{ "path": "keyframes/my-flight_f75_2500ms.jpg", "tSec": 2.5, "frame": 75, "width": 1280, "height": 720,
   "telemetry": { "lat": 46.5, "lon": 14.3, "altRelM": 29.3, "altAbsM": 612.4, "speedMps": 1.8, "headingDeg": 191.8,
     "gimbalPitchDeg": -19, "gimbalYawDeg": -167.9, "iso": 100, "shutterTime": 0.002 } }]
```

- `extract-frame` reads the video directly and never uses the archive database.
  Do not carry archive-only options (such as `--archive-db`) over from archive
  commands; a stray `--archive-db` is ignored with a warning, but all other
  unknown options fail the call.
- Pass one video per call. `--at` takes comma-separated seconds or 0-based frame
  numbers (`f900`), not ranges. One value past the end fails the whole call, so
  check `video.durationSec` from `archive list --json` first.
- Browse at `--max-width 1280`, then extract the chosen moments again without it
  for full resolution before cropping or judging small details.
- `--sharpness` adds a `sharpness` object to each JSON entry; `sharpnessScore`
  is higher-is-sharper but `null` when the frame is too blurry or featureless
  to score — treat `null` as a reject.
- For clip-wide timelines, `archive analyze-sharpness <video>` caches runs in
  SQLite (`--mode sampled|every-frame`, default `sampled` at 1/sec; `--force`
  to re-run). Query stored timelines offline with `archive sharpness <video>`
  (`--mode`, `--start-sec`/`--end-sec`, `--limit`/`--offset`, or `--ndjson` /
  `--out <file>` with `--overwrite` for the full timeline).
- To profile motion or altitude across a window, sample every one or two
  seconds (`--at 44,45,46,47,48`) and read the telemetry each entry carries —
  no map rendering needed.
- Always set `--out-dir`. Otherwise stills are written next to the source video.
- To inspect a `shots-at` match, pass its `closestSampleTimeSec` to `--at` and its
  `clip.path` as the video.
- To browse an unfamiliar clip before picking timestamps, run `contact-sheet <video> --json`.
  It renders a timestamped grid (`4x3`, `--tile-width 480` by default; pass
  `--no-timestamps` to omit labels, `--out <file.jpg>` to avoid writing beside
  the source video) and returns
  `{ path, width, height, cols, rows, fromSec, toSec, tiles }`, where each tile
  maps `{ index, row, col, tSec, frame }` for drilling into a `--from`/`--to` sub-range or
  `extract-frame`.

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

See the [Drone Path CLI manual](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
for all options, MCP tool schemas, and output formats.
