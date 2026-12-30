# drone-path-core

## 3.0.0

- **Breaking:** Remove `drone-path-core/launch-redaction` (`launchRedactor`,
  `launchRedactionMask`, and `RedactionMask`). Exports always include the full
  track.
- **New:** Export a photo’s position, altitude, and gimbal angles as GPX,
  GeoJSON, KML, or KMZ with `writePhotoTrackFile` or `photoTrackFileBytes` from
  `drone-path-core/track-write`.
- **Fixed:** Photos taken without a GPS lock no longer report `0, 0` as their
  location. `readPhotoTelemetry` and `parsePhotoTelemetry` use valid EXIF
  coordinates if there are any, and otherwise return `null` for `lat` and
  `lng`, so handle `null` before using them.
- **New:** Sample frames at even intervals with the `range` option of
  `extractKeyframes`, and attach the nearest telemetry to each contact sheet
  tile with `includeTelemetry` in `extractContactSheet`.

## 2.8.1

- **Updated:** Speed up `extractKeyframes` with bounded parallel FFmpeg
  extractions (up to four workers), an `includeTelemetry` option to skip or
  overlap telemetry parsing, and no upfront FFmpeg/FFprobe `-version`
  pre-flight checks.

## 2.8.0

- **New:** Read DJI JPEG, MPO, and DNG telemetry from files
  (`readPhotoTelemetry`) or buffers (`parsePhotoTelemetry`) using DJI XMP
  or EXIF GPS. Group photos with nearby videos in the same folder by
  capture time, match landmarks even when the horizon is in view, and
  export photo locations as GPX waypoints or GeoJSON and KML points.
- **New:** Pass `validateOutPath` to `extractKeyframes` to check all planned
  output paths before writing the first frame.

## 2.7.1

No changes in this release.

## 2.7.0

- **New:** Add video contact sheet extraction (`extractContactSheet` in
  `drone-path-core/contact-sheet`) to render a tiled JPEG grid with optional
  timestamp overlays across a clip or time range in a single FFmpeg pass.

## 2.6.1

- **New:** Export `normalizeDeg` and `shortestAngleDiffDeg` from
  `drone-path-core/geo` for wrapping headings into `[0, 360)` and computing the
  signed shortest turn between two headings.

## 2.6.0

- **New:** Export `launchRedactionMask` from `drone-path-core/launch-redaction`
  to redact a track segment and report omitted fixes and edges in a single pass.

## 2.5.1

- **Updated:** Share basemap tile provider metadata (`BASEMAPS`, `Basemap`,
  `BasemapStyle`) from `drone-path-core/basemaps` and credit Esri World Imagery
  to Vantor (formerly Maxar) consistently across archive exports, rendered
  videos, and Desktop map credits.

## 2.5.0

- **New:** Add perspective frame-relative point projection
  (`projectPointToFrame`) for estimating where a map location appears inside the
  camera frame.
- **New:** Export `clampLatitude` and `wrapLongitudeAnyTurn` from
  `drone-path-core/geo` for shared latitude clamping and multi-turn longitude
  wrapping.

## 2.4.2

- **New:** Export `validateSharpnessMode`, `validateMinEdgeCoverage`, and
  `sharpnessStride` from `drone-path-core/sharpness` so callers share sharpness
  option validation and frame-sampling stride rules.
- **Fixed:** Classify the too-few-GPS-fixes error from `computeTelemetry` as
  `NO_TELEMETRY`, matching other missing-telemetry errors.

## 2.4.1

No changes in this release.

## 2.4.0

- **New:** Calculate where the camera was looking from supported DJI telemetry
  for archive searches and interactive map overlays.
- **Fixed:** Decode DJI DVTM gimbal yaw relative to compass north, so camera
  view footprints and sightlines point in the recorded direction.
- **Fixed:** Stabilize GPS speed and refresh it about five times per second of
  video.

## 2.3.1

No changes in this release.

## 2.3.0

- **Internal:** Republish 2.2.0 unchanged alongside the 2.3.0 release.

## 2.2.0

- **Internal:** Remove unused public exports: `decodeProductMeta` and
  `decodeProvenance` from `drone-path-core/cammeta-decode`.

## 2.1.0

- **Internal:** Republish 2.0.1 unchanged alongside the 2.1.0 release.

## 2.0.1

- **Internal:** Republish 2.0.0 unchanged alongside the desktop re-release.

## 2.0.0

- **Breaking:** Retire in/out points, range slicing, and segment loop playback.
  Video, telemetry JSON, and flight-track exports always cover the full
  recording. Removed the `drone-path-core/frame-range` subpath,
  `segmentTelemetryInput`, `TelemetryDocumentInput.frameStart`,
  `selectTrackRecords`, and the track-writing `range` parameter.
- **Breaking:** Make `drone-path-core/telemetry-json` pure by removing
  `writeTelemetryDocument`. Use `writeTrackFile` from
  `drone-path-core/track-write` with a `.json` file, or write
  `serializeTelemetryDocument(buildTelemetryDocument(input))` yourself; the
  written bytes are unchanged.
- **Fixed:** Interpolate telemetry across the antimeridian along the shorter
  path.

## 1.2.1

- **Internal:** Share decimal rounding and Mercator latitude clamping across callers.

## 1.2.0

- **New:** Score keyframe sharpness on demand with FFmpeg `blurdetect`
  luminance analysis, and stream clip-wide sharpness timelines at sampled
  or frame-by-frame intervals.

## 1.1.1

## 1.1.0

- **New:** Detect kinematic shot segments from flight telemetry and extract
  JPEG keyframes with telemetry snapshots at specific times or frame numbers.

## 1.0.0

- **New:** Support archive filtering, nearest-track and camera-footprint
  queries, flight grouping, and flight-group track/map exports with optional
  launch-area redaction.
- **New:** Faster DJI CAM meta telemetry extraction by reusing recording probes
  and reading supported MP4 sample tables directly.
- **Fixed:** Reduce repeated directory reads when scanning for SRT sidecars.
- **Fixed:** `.SRT` no-lock gaps now preserve the nearest valid fix's speed and
  heading instead of dropping to zero or the default heading, and two-fix
  tracks compute forward-difference speed and course-over-ground heading.
- **Fixed:** Multi-worker exports apply proper encode backpressure, cancel
  in-flight tile pre-warming cleanly, deduplicate tile cache writes atomically,
  and handle Windows process and server cleanup reliably.
