---
"drone-path-core": minor
"drone-path-archive": minor
"drone-path-engine": minor
---

Remove unused public exports across core, archive, and engine:

- `drone-path-core/cammeta-decode`: removed `decodeProductMeta` and `decodeProvenance`
- `drone-path-archive/query`: removed `listArchiveTags` and the `dateRangeToBounds` re-export (import `dateRangeToBounds` from `drone-path-archive/camera-time` instead)
- `drone-path-archive/store`: removed `ArchiveStore.readTrackCandidates`, `ArchiveStore.readOverview`, `ArchiveStore.readSamples`, and `ArchiveStore.readSegments`
- `drone-path-archive/scanner`: removed `scanFolders`
- `drone-path-engine/renderer/dom`: removed `StripLabels` and `stripReadoutMarkup`
- `drone-path-engine/renderer/scene` and `drone-path-engine/renderer/boot`: removed external HUD options `SceneData.stripLabels` and `hudHost`
