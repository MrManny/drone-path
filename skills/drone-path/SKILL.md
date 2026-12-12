---
name: drone-path
description: Use Drone Path with local DJI footage to render synchronized flight-path map overlays, scan and list a recording archive, or extract JPEG keyframes for video editing.
---

## Drone Path CLI

Run the latest published Drone Path CLI with Node.js 24 or 26 and `npx`
(included with npm). The first run may prompt to download the package. Drone
Path uses FFmpeg and FFprobe from the npm package or your `PATH`. Map rendering
also needs a Chromium browser such as Chrome or Edge and internet access for
uncached map tiles.

```sh
npx drone-path@latest --version
npx drone-path@latest --help
npx drone-path@latest archive scan --help
npx drone-path@latest archive list --help
npx drone-path@latest extract-frame --help
```

Run the examples from the folder containing `flights`, and replace the example
paths with your own. For a map overlay, use a recording with embedded DJI GPS
telemetry or place a matching `.SRT` next to the video if it has no embedded
telemetry stream.

**Render a map overlay.** This writes `out/my-flight_map.mp4`, synchronized to
the source video. With `--json`, stdout contains one JSON summary per recording
(NDJSON).

```sh
npx drone-path@latest "./flights/my-flight.mp4" --json
```

**Index and list footage.** Scan the folder and its subfolders, then list
recordings from the same SQLite database. With `--json`, scan emits one JSON
record per clip (NDJSON) and list emits a JSON array on stdout.

```sh
npx drone-path@latest archive scan "./flights" --recurse --archive-db "./archive.sqlite" --json
npx drone-path@latest archive list --archive-db "./archive.sqlite" --json
```

**Extract stills.** Pick timestamps in seconds or zero-based frame numbers
within the clip. This writes JPEGs to `./keyframes` and prints a JSON array
with the image paths and available telemetry on stdout.

```sh
npx drone-path@latest extract-frame "./flights/my-flight.mp4" --at 2.5,f90 --out-dir "./keyframes" --json
```

See the [Drone Path CLI manual](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
for all options and output formats.
