---
"drone-path": patch
"drone-path-archive": patch
---

The MCP archive tools return compact, paginated results: `archive_scan`, `archive_list_clips`, and `archive_list_flights` omit clip tracks and accept `limit` (default 100, up to 1000) and `offset`, and every tool's text content is a short summary of its `structuredContent` instead of a full JSON copy. `drone-path-archive/query` adds `listArchiveClipOverviews`. Overview listings now match wide or antimeridian-crossing clips against their full track, so they return the same clips for a viewport as the full listings.

MCP clients that relied on the old output: `archive_scan` records and `archive_list_clips` / `archive_list_flights` clips no longer include `track` (use `clip_get_telemetry`); these tools return at most 100 items unless `limit` is set, and `count` is now the number of items on the page (`total` counts all matches). `archive_scan` adds `statuses`. Successful tool results no longer repeat the result as JSON text; read `structuredContent`.
