---
"drone-path": patch
---

Reject `mediaType: "photo"` combined with `segmentType` or `minSmoothness` in the MCP `archive_list_clips` and `archive_list_flights` tools and in `drone-path archive list --group-by flight`, matching `drone-path archive list`, instead of silently returning no results.
