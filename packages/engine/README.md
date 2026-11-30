# drone-path-engine

Plan and render flight-path map overlay videos from DJI recordings. This
package owns the render pipeline and configuration. It uses
`drone-path-core` for telemetry extraction and track export.

```sh
npm install drone-path-engine
```

Use the module subpaths in Node.js 24 or later.

```js
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import { runBatch } from 'drone-path-engine/pipeline';
```

Each module ships TypeScript declarations. If you construct a `RenderConfig`,
remove the retired `introSec` and `outroSec` fields. Renders use the selected
camera mode for the entire recording.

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

See the [project manual](https://github.com/MrManny/drone-path/tree/main/docs/user)
for browser, FFmpeg, and map tile requirements. Install `drone-path` for
the command-line interface.
