---
"drone-path-engine": patch
"drone-path": patch
---

Parallelize `drone-path render --skip-existing` output-vs-source `ffprobe` checks with bounded concurrency (4 workers) while preserving deterministic log/JSON ordering and fail-fast binary error handling.
