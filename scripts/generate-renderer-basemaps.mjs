// Copies the shared basemap table from drone-path-core into the engine renderer.
// node scripts/generate-renderer-basemaps.mjs
// Renderer modules are served raw to headless Chromium and may only import
// siblings at runtime, so they get a committed copy of the core data instead of
// importing drone-path-core/basemaps. packages/engine/test/renderer/basemaps.test.ts
// fails when the copy is stale.
import { writeFileSync } from 'node:fs';

import { BASEMAPS } from '../packages/core/src/basemaps.ts';

const target = new URL('../packages/engine/src/renderer/basemaps.ts', import.meta.url);
const source = `// Generated from packages/core/src/basemaps.ts by scripts/generate-renderer-basemaps.mjs; do not edit.
import type { Basemap, BasemapStyle } from 'drone-path-core/basemaps';

export const BASEMAPS: Record<BasemapStyle, Basemap> = ${JSON.stringify(BASEMAPS, null, 2)};
`;
writeFileSync(target, source);
