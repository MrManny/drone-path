---
"drone-path-engine": patch
---

Surface `ffprobe` and source probe failures immediately during `--skip-existing` checks instead of treating them as a mismatched output and starting a render that fails later. Batch runs report the probe error for the affected recording and continue with the remaining files.
