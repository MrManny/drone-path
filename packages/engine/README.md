# drone-path-engine

Generate flight-path map overlay videos from DJI recordings in your own Node.js
application. The engine plans outputs, fetches and caches map tiles, and renders
maps in Chromium before encoding the video with FFmpeg.

## Install

Requires Node.js 24 or later. To render video, you also need FFmpeg, FFprobe,
a Chromium browser such as Chrome or Edge, and internet access for uncached
map tiles.

```sh
npm install drone-path-engine
```

## Render a map video

Render a topographic overlay for a DJI recording with embedded CAM-meta
telemetry or a matching SRT sidecar:

```js
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import { runBatch } from 'drone-path-engine/pipeline';

const config = { ...DEFAULT_CONFIG, style: 'topo', outDir: './out' };
const result = await runBatch(['flight.mp4'], config, console.error, console.log);
if (result.failed > 0) process.exitCode = 1;
```

This writes `out/flight_map.mp4`. The callbacks receive progress messages and
per-recording results, respectively.

## TypeScript

Each module ships TypeScript declarations.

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

Use the [`drone-path` CLI](https://www.npmjs.com/package/drone-path) to render
without writing code. See
[Getting started](https://github.com/MrManny/drone-path/blob/main/docs/user/getting-started.md)
for browser and FFmpeg setup, and the
[CLI guide](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md)
for examples of render options.
