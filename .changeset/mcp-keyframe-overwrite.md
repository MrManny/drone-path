---
"drone-path-core": patch
"drone-path": patch
---

MCP `clip_extract_keyframes` and `clip_extract_contact_sheet` now refuse to overwrite existing JPEG files unless `DRONE_PATH_MCP_ALLOW_OVERWRITE=1` (or `true`), matching `export_markers` and `render_map_video`. `extractKeyframes` accepts an optional `validateOutPath` hook that checks every planned output before any frame is written.
