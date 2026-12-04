---
"drone-path-archive": patch
"drone-path": patch
"drone-path-desktop": patch
---

Map, track, and marker exports now refuse output paths that resolve onto the archive database's SQLite sidecar files (`-wal`, `-shm`, `-journal`), including through symlinks, matching the sharpness and MCP exports.
