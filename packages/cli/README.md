# drone-path

![DJI footage beside its rendered satellite map overlay, showing the flight trail and heading](https://dronepath.dev/images/footage-map-demo-poster.jpg)

[![npm version](https://img.shields.io/npm/v/drone-path)](https://www.npmjs.com/package/drone-path)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/MrManny/drone-path/blob/main/LICENSE)

Turn DJI flight telemetry into a synchronized map video you can overlay on your
footage in a video editor.

## What you can do

- **Render map overlays** with a flight trail and heading arrow, at the same
  frame rate and frame count as the source footage.
- **Export tracks** as GPX, KML, or GeoJSON for use in other mapping tools.
- **Scan and search a recording archive** by tag, location, or where the camera
  was pointing.
- **Connect an AI client** to search the archive, inspect telemetry, extract
  keyframes, or render a map through the MCP server.
- **Use the desktop app** to browse and review recordings with a synchronized
  map. [Download it from GitHub Releases](https://github.com/MrManny/drone-path/releases).

## Requirements

- **Node.js 24 or later.**
- **DJI telemetry:** embedded CAM-meta (DVTM) with GPS, or a matching `.SRT`
  sidecar when the recording has no CAM-meta stream.
- **FFmpeg and FFprobe:** normally downloaded as an optional npm dependency. If
  they aren't installed with the package, put both tools on your `PATH`.
- **For rendering:** a Chromium browser such as Google Chrome or Microsoft Edge,
  and an internet connection to fetch uncached map tiles. See
  [Getting started](https://github.com/MrManny/drone-path/blob/main/docs/user/getting-started.md)
  for browser and FFmpeg setup options.

## Quick start

Put a DJI recording named `my-flight.mp4` in a `flights` folder. If it needs an
SRT sidecar, put `my-flight.SRT` next to it. Run these commands from the parent
folder:

```sh
# Render out/my-flight_map.mp4 and write the GPS track to my-flight.gpx.
npx drone-path "./flights/my-flight.mp4" --track-out "my-flight.gpx"

# Index the recordings in flights and its subfolders in a local SQLite database.
npx drone-path archive scan "./flights" --recurse --archive-db "./flights/archive.sqlite"

# Tag the indexed recording so you can find it later.
npx drone-path archive tag add "./flights/my-flight.mp4" "Golden hour" --archive-db "./flights/archive.sqlite"

# List recordings with that tag as JSON.
npx drone-path archive list --tag "golden hour" --archive-db "./flights/archive.sqlite" --json
```

### Connect an MCP client

Paste this into a client that supports `mcpServers` (such as Claude Desktop).
Replace both paths with absolute paths to your `flights` folder and its
`archive.sqlite` database. The client launches the server over stdio, and
`--allow-root` limits which files and folders it can access.

```json
{
  "mcpServers": {
    "drone-path": {
      "command": "npx",
      "args": [
        "-y",
        "drone-path",
        "mcp",
        "--allow-root",
        "/absolute/path/to/flights",
        "--archive-db",
        "/absolute/path/to/flights/archive.sqlite"
      ]
    }
  }
}
```

## Using from Node.js

The `drone-path` package exports typed CLI functions such as `parseCliArgs`.
For telemetry, library indexing, and rendering APIs, use
[`drone-path-core`](https://www.npmjs.com/package/drone-path-core),
[`drone-path-archive`](https://www.npmjs.com/package/drone-path-archive), and
[`drone-path-engine`](https://www.npmjs.com/package/drone-path-engine).

Install `@types/node` for your Node.js major version. In TypeScript 6, list
`node` in `compilerOptions.types` to load the Node declarations.

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "types": ["node"]
  }
}
```

## Learn more

[dronepath.dev](https://dronepath.dev/) ·
[Full documentation](https://github.com/MrManny/drone-path/tree/main/docs/user) ·
[CLI guide](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
