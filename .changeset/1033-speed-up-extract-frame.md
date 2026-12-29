---
"drone-path-core": patch
"drone-path": patch
---

Speed up `drone-path extract-frame` and MCP keyframe extraction by extracting multiple frames in parallel, lazy-loading CLI subcommands, skipping or overlapping telemetry parsing, and dropping upfront FFmpeg/FFprobe `-version` pre-flight checks.
