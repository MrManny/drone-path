---
"drone-path": patch
---

`archive_analyze_sharpness` and `archive_get_sharpness` now report `clipPath`, `run.clipPath`, and `outPath` as canonical absolute paths, matching every other MCP tool, so results can be passed back to tool inputs unchanged.
