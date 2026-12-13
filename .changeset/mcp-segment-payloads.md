---
"drone-path": patch
---

The MCP tools `archive_list_segments` and `archive_find_at_point` no longer embed each clip's full GPS track, which made responses for large archives hundreds of megabytes. `archive_list_segments` now returns a page of at most 100 segments by default (`limit` up to 1000, `offset`) with `total`, `count`, `limit`, `offset`, and `truncated`, like `archive_list_clips`. Use `clip_get_telemetry` for a clip's track samples.
