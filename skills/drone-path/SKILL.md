---
name: drone-path
description: Use Drone Path with local DJI footage via its MCP server or CLI to render flight-path map overlays and tracks, index and search a recording archive (by location, camera gaze, shots, tags, or sharpness), export NLE markers or maps, and extract JPEG keyframes.
---

## Drone Path CLI

Prefer connected Drone Path MCP tools (`archive_*`, `clip_*`, `export_markers`,
`render_map_video`) over spawning `npx` when an MCP server is already configured.
Otherwise run the latest published CLI with Node.js >=24 and `npx` (included
with npm; the first run may prompt to download the package). Drone Path uses
FFmpeg and FFprobe from the npm package or your `PATH`. Map rendering also needs
a Chromium browser (Chrome or Edge) and internet access for uncached map tiles.

```sh
npx drone-path@latest --version
npx drone-path@latest --help
npx drone-path@latest archive --help
npx drone-path@latest extract-frame --help
npx drone-path@latest mcp --help
```

Run the examples from the folder containing `flights`, replacing paths with your
own. Map overlays and telemetry tools read embedded DJI CAM-meta (DVTM) streams
or a matching `.SRT` sidecar next to the video.

**Render map overlays and tracks.** Writes `out/my-flight_map.mp4` synchronized
to the source video (`--json` emits NDJSON summaries on stdout). Add
`--track-out <file>` for single-clip `.gpx`, `.geojson`, `.kml`, `.kmz`, or
per-frame telemetry `.json`.

```sh
npx drone-path@latest "./flights/my-flight.mp4" --track-out "./my-flight.gpx" --json
npx drone-path@latest "./flights/my-flight.mp4" --track-out "./telemetry.json" --json
```

**Index, search, and group footage.** Scan folders into a SQLite archive
(rescans skip unchanged clips; `--json` emits NDJSON), then query flights,
kinematic shot segments (`smooth-glide`, `orbit`, `hover`, `gimbal-reveal`,
`takeoff`, `landing`, `reposition`), proximity, camera gaze footprints, or
continuous camera-view shots. Queries work offline after scanning.

```sh
npx drone-path@latest archive scan "./flights" --recurse --archive-db "./archive.sqlite" --json
npx drone-path@latest archive list --archive-db "./archive.sqlite" --group-by flight --json
npx drone-path@latest archive list --archive-db "./archive.sqlite" --segment-type smooth-glide --min-smoothness 0.8 --json
npx drone-path@latest archive near 46.62,14.31 --radius 250 --include-gaze --archive-db "./archive.sqlite" --json
npx drone-path@latest archive shots-at 46.7554,14.4532 --min-duration 4 --sort closest-to-center --archive-db "./archive.sqlite" --json
```

**Analyze sharpness and extract stills.** Opt in to clip-wide luminance
sharpness timelines (cached in SQLite, 1 sample/sec by default) and query them
offline (`--ndjson` or `--out <file>` for the full timeline). Extract JPEG
stills by seconds or 0-based frame numbers with optional downscaling and
per-frame sharpness scoring.

```sh
npx drone-path@latest archive analyze-sharpness "./flights/my-flight.mp4" --archive-db "./archive.sqlite" --json
npx drone-path@latest archive sharpness "./flights/my-flight.mp4" --start-sec 5 --end-sec 20 --archive-db "./archive.sqlite" --json
npx drone-path@latest extract-frame "./flights/my-flight.mp4" --at 2.5,f90 --max-width 640 --sharpness --out-dir "./keyframes" --json
```

**Tag and export from the archive.** Manage case-insensitive tags (works
offline), then export DaVinci Resolve `.csv` / `.fcpxml` markers, standalone
HTML maps (`--offline` blocks tile requests), or combined `.gpx`, `.geojson`,
`.kml`, or `.kmz` tracks (with optional `--redact-launch <m>`).

```sh
npx drone-path@latest archive tag add "./flights/my-flight.mp4" "Golden hour" --archive-db "./archive.sqlite"
npx drone-path@latest archive export-markers "./shots.csv" --segment-type smooth-glide --archive-db "./archive.sqlite"
npx drone-path@latest archive export-map "./flights.html" --include-gaze --redact-launch 150 --archive-db "./archive.sqlite"
npx drone-path@latest archive export-tracks "./flights.gpx" --redact-launch 150 --archive-db "./archive.sqlite"
```

**Run the stdio MCP server.** Expose archive, telemetry, keyframe, marker, and
render tools over stdio JSON-RPC 2.0. `--allow-root` is required and confines
all file and folder access to those directories.

```sh
npx drone-path@latest mcp --allow-root "./flights" --archive-db "./archive.sqlite"
```

See the [Drone Path CLI manual](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
for all options, MCP tool schemas, and output formats.
