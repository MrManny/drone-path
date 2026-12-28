# Drone Path

[Official website](https://dronepath.dev/)

Render flight-path map videos from DJI drone recordings (DJI Neo 2 and similar):
overlay the route on your footage or review the flight in 2D or 3D in Player.
You can also index videos and photos, search by location or camera view,
export combined tracks or standalone HTML maps with selectable basemaps, and
expose your library to AI agents via CLI or an MCP server.

![DJI footage near Hochosterwitz Castle alongside a satellite map with a growing flight trail, heading, altitude, and speed](docs/images/hochosterwitz-flight-path.webp)

*DJI footage near Hochosterwitz Castle, Austria, next to the synchronized
satellite map video rendered by Drone Path.*

Drone Path reads GPS coordinates from DJI media:

- **Embedded CAM meta (DVTM)** (DJI's protobuf stream) when the recording has one.
- **`.SRT` sidecar** next to the recording when no CAM meta stream is present.
- **Photo metadata** from embedded DJI XMP or EXIF in JPEG and DNG files.

It is a CLI tool first so scripts and agents can drive it, paired with a
[desktop app](docs/user/desktop-app.md) for humans to browse a multi-clip
[recording archive](docs/user/archive.md) in **Atlas**, review flights and
render overlays in **Player** (**Map Studio**), and share redacted tracks or
connect AI assistants in **Share & Connect**. The export HUD, Map Studio
preview, and Player use the same heading, altitude, and speed readout styling
and stabilized GPS speed readout.

![Desktop app: a drone recording beside the synchronized flight map](docs/images/app-main-window.jpg)

## Quick start

Renders use the selected camera mode from the first frame through the last.

```sh
# Render a flight-path map overlay (writes out/my-flight_map.mp4)
npx drone-path "my-flight.mp4"

# Topographic map with altitude and speed HUD
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed

# Export a flight track alongside the render (.gpx, .geojson, .kml, .kmz, or .json)
npx drone-path "my-flight.mp4" --track-out "my-flight.gpx"
```

Requirements: Node.js 24 or 26 and FFmpeg/FFprobe (bundled with the desktop app
and the npm package, or bring your own via `--ffmpeg`/`--ffprobe`, with a `PATH`
fallback). See [Getting started](docs/user/getting-started.md) for all install
options.

### Recording library & spatial search (`archive`)

Index MP4 videos and DJI photos (`.jpg`, `.jpeg`, `.dng`) in a local SQLite archive.
Find photos by location, tag, or date, or [browse photo pins in Atlas](docs/user/archive.md).
Track exports include geotagged photos as waypoints.

```sh
# Index a folder recursively (rescans reuse unchanged clips)
npx drone-path archive scan <folder> --recurse --json

# List photos, offline recordings, or recordings grouped into flights
npx drone-path archive list --media-type photo --json
npx drone-path archive list --status offline --json
npx drone-path archive list --group-by flight

# Add a tag to an indexed recording and find matching clips
npx drone-path archive tag add "my-flight.mp4" "Golden hour"
npx drone-path archive list --tag "golden hour" --json

# Find each clip's closest pass (or DVTM camera gaze footprint) near a point
npx drone-path archive near 46.62,14.31 --radius 250 --include-gaze --json

# Export a standalone HTML map or combined track file, redacting launch/landing zones
npx drone-path archive export-map flights.html --redact-launch 150
npx drone-path archive export-tracks flights.gpx --redact-launch 150

# Opt in to clip-wide sharpness timeline analysis and query it offline
npx drone-path archive analyze-sharpness "my-flight.mp4" --json
npx drone-path archive sharpness "my-flight.mp4" --start-sec 5 --end-sec 20 --json
```

See the [CLI manual](docs/user/cli.md#scan-a-recording-library) for all filters,
shot-segment queries, opt-in sharpness timelines, and record formats.

### Keyframe extraction & sharpness scoring (`extract-frame`)

Extract targeted JPEG keyframes and telemetry snapshots, optionally scoring
decoded luminance sharpness before JPEG encoding (`--sharpness` in CLI,
`sharpness: true` in MCP `clip_extract_keyframes`; both off by default):

```sh
npx drone-path extract-frame "my-flight.mp4" --at 2.5,f90 --max-width 640 --sharpness --json
```

When enabled, each keyframe includes `sharpness: { sharpnessScore, edgeCoverage, analyzer }`:

- **`sharpnessScore` (`number | null`)** — monotonic higher-is-sharper score in `(0, 100]` (using FFmpeg's `blurdetect`) for ranking frames within a shot.
- **`edgeCoverage` (`number` in `[0, 1]`)** — fraction of the analysis frame with usable edges.
- **`null` score** — returned when `edgeCoverage < 0.002` (flat sky, dark, or featureless frames) or when no reliable edge blur width can be measured.

See [Extract keyframes](docs/user/cli.md#extract-keyframes) in the CLI manual for full details.

### Contact sheet extraction (`contact-sheet`)

Render a tiled JPEG overview grid with optional timestamp overlays across a clip
or time range in a single FFmpeg pass:

```sh
npx drone-path contact-sheet "my-flight.mp4" --cols 4 --rows 3 --tile-width 480 --json
```

See [Generate a contact sheet](docs/user/cli.md#generate-a-contact-sheet) in the
CLI manual for grid, range, and MCP (`clip_extract_contact_sheet`) options.

### Drone Path skill for AI agents

Use the [Drone Path skill](skills/drone-path/SKILL.md) to render map overlays,
find clips in a recording archive, or extract stills from your footage. It runs
the latest published CLI through `npx` and lists the runtime requirements.

- **Standalone or embedded:** Save `SKILL.md` in a `drone-path` skill folder
  where your agent looks for skills, or paste its **Drone Path CLI** section
  into an existing skill.
- **ChatGPT desktop:** In a terminal with the Codex CLI, run the command below.
  Replace `RELEASE_TAG` with the first [Drone Path release tag](https://github.com/MrManny/drone-path/releases)
  that includes the plugin, or a later tag that includes it. Open the **Drone
  Path** source in the ChatGPT desktop **Plugins Directory**, install **Drone
  Path**, and start a fresh Codex session.

  ```sh
  codex plugin marketplace add MrManny/drone-path --ref RELEASE_TAG
  ```

### MCP server for AI agents (`mcp`)

Expose archive search, telemetry inspection, keyframe extraction, NLE timeline
marker export, and map video rendering over stdio JSON-RPC 2.0:

```sh
npx drone-path mcp --allow-root <dir> [--archive-db <path>]
```

`--allow-root` is required and strictly confines every file and folder tool to
the configured directories. See [MCP server](docs/user/cli.md#mcp-server) in the
CLI manual for the full tool catalog.

## Desktop app

The desktop app allows you to review and catalog your collection of drone videos.

Grab the packaged desktop app (Windows NSIS installer or portable exe, Linux
AppImage) from [GitHub Releases](https://github.com/MrManny/drone-path/releases),
or run `npm run build && npm run app` from a checkout.

The app is organized into three modes: **Atlas** (flight library and landmark search), **Player** (synchronized video/map review, **Shots & Markers**, and **Map Studio**), and **Share & Connect** (combined track/HTML exports with launch-privacy redaction and MCP assistant setup). In **Player**, use the layout selector (or **View → Map layout**) to choose **Side-by-Side**, **PiP**, or **Hidden**.

See the [Desktop app guide](docs/user/desktop-app.md) and
[Archive workspace guide](docs/user/archive.md).

## User manual

The user manual lives in [docs/user/](docs/user/README.md) and ships inside the
desktop app as offline help:

- [Getting started](docs/user/getting-started.md) — requirements, install options, and your first render.
- [Desktop app](docs/user/desktop-app.md) — Atlas, Player, Map Studio, Shots & Markers, Share & Connect, and telemetry export.
- [Archive workspace](docs/user/archive.md) — Atlas flight cards, tags, filters, multi-flight map, Landmark Shots, Camera view cones, watched folders, and Share & Connect exports.
- [Keyboard shortcuts](docs/user/keyboard-shortcuts.md) — every shortcut of the review player at a glance.
- [CLI usage](docs/user/cli.md) — rendering, archive indexing/search, MCP server, and track exports.
- [CLI and config reference](docs/user/cli-reference.md) — every option and config key with its default.
- [Config file](docs/user/config-file.md) — where `.dronepath.json` is found and how defaults apply.
- [Tiles and attribution](docs/user/tiles-and-attribution.md) — map sources, attribution, and tile caching.

## Repository layout

| Workspace | Package | Owns |
| --- | --- | --- |
| [`packages/core`](packages/core/) | `drone-path-core` | Telemetry extraction (DVTM & SRT), spatial/gaze math, track & NLE exports, and tool discovery |
| [`packages/archive`](packages/archive/) | `drone-path-archive` | Recording library indexing, spatial/gaze queries, flight grouping, and archive exports |
| [`packages/engine`](packages/engine/) | `drone-path-engine` | Option vocabulary, map tiles, native Canvas rendering, and video pipeline |
| [`packages/cli`](packages/cli/) | `drone-path` | The `drone-path` command (`render`, `archive`, `mcp`, `extract-frame`, `contact-sheet`) and typed CLI API |
| [`packages/tooling`](packages/tooling/) | `drone-path-tooling` | Manual, JSON schema, CLI reference, and build identity generators |
| [`apps/desktop`](apps/desktop/) | `drone-path-desktop` | Electron shell, Next.js UI, localization catalogs, and desktop packaging |

To run the CLI from a checkout after `npm ci`:

```sh
npm run build:cli
node packages/cli/bin/drone-path.mjs "my-flight.mp4"
```

If you want or need specific features, feel free to open an issue in this
repository's issue tracker.

## License

MIT — see [LICENSE](LICENSE).
