---
"drone-path-archive": major
---

Remove the unused full-archive video metadata listing; read video metadata for specific clips with `readArchiveVideos` instead.

Breaking changes:
- **`drone-path-archive`**: Removed `listArchiveVideos` from `drone-path-archive/query` and `ArchiveStore.indexedVideos` from `drone-path-archive/store`; use `readArchiveVideos(db, paths)`.
