---
"drone-path-core": major
"drone-path-engine": major
"drone-path": major
"drone-path-desktop": major
---

Retire in/out points, range slicing, and segment loop playback. All video, telemetry JSON, and flight-track exports now always cover the full recording.

Breaking changes:
- **`drone-path-core`**: Removed the `drone-path-core/frame-range` subpath (`FrameRange`, `parseFrameRange`, `resolveFrameRange`), removed `segmentTelemetryInput` and `TelemetryDocumentInput.frameStart` from `drone-path-core/telemetry-json`, and removed `selectTrackRecords` and the `range` parameter from `trackFileBytes` and `writeTrackFile` (`drone-path-core/track`, `drone-path-core/track-write`).
- **`drone-path-engine`**: Removed `ExportRequest.range`, `parseExportRequest` range support, `PipelineOptions.range`, `RecordingSummary.frameRange`, and `RenderJobOptions.frameStart` (`drone-path-engine/config`, `drone-path-engine/pipeline`, `drone-path-engine/render`).
- **`drone-path` (CLI / MCP)**: Removed `frameStart` and `frameEnd` parameters from the `render_map_video` MCP tool.
- **`drone-path-desktop`**: Removed timeline in/out controls, loop playback, `I`/`O` keyboard shortcuts (`Esc` continues to close menus and dialogs), *Export range* options, and `TrackSaveRequest.range`.
