# drone-path-engine

## 3.0.0

- **Updated:** Speed up batch renders with `skipExisting` by checking up to
  four existing outputs at a time (about 3× faster in a 30-clip benchmark).
- **New:** Detect a missing or unusable FFprobe with `isProbeUnavailable` from
  `drone-path-engine/ffmpeg-output`.

## 2.8.1

No changes in this release.

## 2.8.0

- **Updated:** Render map videos without Chrome or Edge. Native Canvas
  workers send frames directly to FFmpeg. The `browser` and `capture`
  settings are deprecated and ignored with a warning.
- **Updated:** `renderVideo` requires `sceneData` instead of `html`. Calls
  without scene data fail. The render profile keeps `captureMs` and
  `emitMs` and drops the unused `evalMs`.
- **Updated:** Use `createExportCompositor` and its return type `Compositor`
  in place of the removed browser entry point `bootExportCompositor` and
  `ExportCompositor` type.

## 2.7.1

- **Updated:** Speed up flight-path map video generation with a dedicated
  Canvas2D export compositor, FFmpeg-side satellite color grading,
  corridor-trimmed tile planning, and per-provider tile download throttling.

## 2.7.0

No changes in this release.

## 2.6.1

No changes in this release.

## 2.6.0

- **Updated:** Use Electron's bundled browser as a headless render fallback when
  no standalone Chrome or Chromium binary is configured.

## 2.5.1

- **Fixed:** Credit Esri World Imagery to "Esri, Vantor, Earthstar Geographics,
  and the GIS User Community" (formerly Maxar) in rendered map videos and map
  credits. `TILE_SOURCES` moved from `drone-path-engine/renderer/tilesources` to
  `drone-path-engine/tilesources`, and `SceneData` now carries the style's
  `tileSource`.

## 2.5.0

No changes in this release.

## 2.4.2

- **Fixed:** Report `ffprobe` and source probe failures immediately during
  `--skip-existing` checks instead of starting a doomed render; batch runs
  record the error and continue with remaining recordings.

## 2.4.1

- **Fixed:** Match the heading, altitude, and speed readouts in exports and
  the Map appearance preview to the Review overlay, including their size,
  spacing, trail-color accents, and white heading arrow.

## 2.4.0

- **New:** Render camera-view footprints and sightlines on interactive maps.
- **New:** Render headings as numeric degrees or a clearer directional arrow.
- **Fixed:** Keep exported HUD speed consistent with playback and refresh it
  about five times per second of video.

## 2.3.1

- **Internal:** Removed the unused `TILE_CREDITS` export from
  `drone-path-engine/renderer/tilesources`; use `parseAttributionCredits` with
  `TILE_SOURCES` attributions to build map credits instead.

## 2.3.0

- **New:** Hide on-map credits with `SceneData.attributionOnMap: false`, and
  derive layer credits with `parseAttributionCredits` from
  `drone-path-engine/renderer/tilesources`. Rendered videos are unchanged.

## 2.2.0

- **Internal:** Remove unused public exports: `StripLabels` and
  `stripReadoutMarkup` from `drone-path-engine/renderer/dom`, and the external
  HUD options `SceneData.stripLabels` and `hudHost` from the renderer scene and
  boot modules.

## 2.1.0

- **New:** Hovering the interactive 2D map's flight path highlights the
  nearest point with its playback time, and clicking it reports that frame to
  the host so it can seek there. Rendered videos are unchanged.

## 2.0.1

- **Internal:** Republish 2.0.0 unchanged alongside the desktop re-release.

## 2.0.0

- **Breaking:** Retire render ranges alongside in/out points. Removed
  `ExportRequest.range`, range support from `parseExportRequest`,
  `PipelineOptions.range`, `RecordingSummary.frameRange`, and
  `RenderJobOptions.frameStart`; exports always cover the full recording.
- **Breaking:** Remove automatic opening and closing zoom from map renders and
  previews.
- **Fixed:** Refuse redirected or oversized map tile responses over 2 MB and
  render them as placeholder tiles instead of filling memory or the tile cache.

## 1.2.1

- **Internal:** Reuse the render cancellation error across the render pipeline.

## 1.2.0

- **Internal:** Updated `drone-path-core` to `1.2.0`.

## 1.1.1

## 1.1.0

- **Fixed:** Improve map attribution contrast over light tiles.

## 1.0.0

- **New:** Faster DJI CAM meta telemetry extraction by reusing recording probes
  and reading supported MP4 sample tables directly.
- **Fixed:** Multi-worker exports apply proper encode backpressure, cancel
  in-flight tile pre-warming cleanly, deduplicate tile cache writes atomically,
  and handle Windows process and server cleanup reliably.
- **Fixed:** Timeline loop dragging clamps to live bounds without leaking
  listeners or map timers.
- **Fixed:** `"outDir": null` in `.dronepath.json` or config overrides now
  writes outputs beside their source recordings instead of falling back to
  `"out"`, and `null` for non-nullable settings keys reports a type error.
