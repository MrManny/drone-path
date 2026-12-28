---
"drone-path": patch
"drone-path-archive": patch
---

`archive export-map` and `archive export-tracks` now honor `--media-type` instead of exporting every clip. `nearArchive` takes an options object (`radiusM`, `includeGaze`, `tags`, `includeTrack`, `mediaType`), and the `ArchiveStore` methods `listClips`, `listClipOverviews`, `readExportCandidates`, `readNearCandidates`, and `readNearSelection` take a filter object instead of positional filter arguments.
