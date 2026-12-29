#!/usr/bin/env node
// bin/drone-path.mjs - launcher shim for the compiled CLI (dist/main.js).
import { main } from '../dist/main.js';

await main();
