---
"drone-path-engine": patch
---

Tag `outputMatchesSource` failures where ffprobe cannot start with code `FFPROBE_UNAVAILABLE` and add the `isProbeUnavailable(err)` predicate to `drone-path-engine/ffmpeg-output`; `runBatch` now uses it to stop `--skip-existing` checks instead of walking error cause chains.
