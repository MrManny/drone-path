# drone-path-core

Read DJI flight telemetry in your own Node.js scripts. Convert coordinates from
embedded CAM-meta (DVTM) streams or SRT sidecars into tracks, export them as GPX,
GeoJSON, KML, KMZ, or JSON, or use the spatial and camera-footprint utilities to
analyze a flight. No map renderer or archive database is required.

## Install

Requires Node.js 24 or later.

```sh
npm install drone-path-core
```

## Read GPS positions from an SRT sidecar

Use the `srt` subpath to read a DJI sidecar and print the first GPS fix:

```js
import { parseSrt } from 'drone-path-core/srt';

const { cues } = await parseSrt('flight.SRT');
console.log(cues.find((cue) => cue.fix !== null)?.fix ?? 'No GPS fix');
```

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

Use the [`drone-path` CLI](https://www.npmjs.com/package/drone-path) if you want to
export a track without writing code. See the
[project manual](https://github.com/MrManny/drone-path/tree/main/docs/user)
for DJI input formats and track export details.
