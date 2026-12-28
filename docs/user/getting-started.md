# Getting started

## What it does

Drone Path renders flight-path map-overlay videos from DJI drone recordings (the DJI Neo 2 and similar) at exactly the source frame rate and frame count. Telemetry comes from the embedded CAM meta (DVTM) stream when the recording has one, otherwise from the `.SRT` sidecar. A recording with a CAM meta stream never falls back to the sidecar: when that stream carries no GPS positions, the run fails with a clear error.

For DJI photos, [add the folder to Atlas](archive.md) instead of rendering a video. You can search by location and export GPS positions as waypoints.

![Desktop app: a drone recording beside the synchronized flight map](../images/app-main-window.jpg)

*The desktop app playing a recording: the recording beside the synchronized flight map, with the flight trail, drone position and the readout strip on one shared timeline.*

## Getting it

Run the CLI from npm with `npx drone-path`. To run from source, clone the GitHub repository and run these commands from the checkout:

```sh
npm ci
npm run build:cli
node packages/cli/bin/drone-path.mjs "my-flight.mp4"
```

## Requirements

- **Node.js 24 or 26**
- **Map rendering** uses native Canvas. You no longer need a browser. Remove the deprecated `--browser` and `--capture` options from older commands.
- **ffmpeg + ffprobe** for video telemetry extraction and encoding: bundled with the desktop app and the npm package, overridable with `--ffmpeg <path>` / `--ffprobe <path>`, and looked up on `PATH` as a fallback.
  - Installing (including a first `npx drone-path` run) downloads the binaries in a postinstall step (~250 MB for both tools).
  - If the bundled tools are unavailable after an offline install, Drone Path looks for them on `PATH`. To use the tools on `PATH` instead of the bundled copies, pass `--ffmpeg ffmpeg` and `--ffprobe ffprobe`. Install them with `winget install Gyan.FFmpeg` on Windows, `brew install ffmpeg` on macOS, or `apt install ffmpeg` on Linux.
- **Internet on the first run**: map tiles are fetched and then cached permanently (see [Tiles and attribution](tiles-and-attribution.md)).

## Quick start

```sh
npx drone-path "my-flight.mp4"

# topographic map, altitude + speed HUD
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed
```

Output lands in the `out/` folder as `<basename>_map.mp4`; both the folder and the name are configurable. For inputs and options in depth, see [CLI usage](cli.md).

## Where to go next

- [Desktop app](desktop-app.md) — reviewing flights and exporting video from the app.
- [CLI usage](cli.md) — inputs, examples, and example output.
