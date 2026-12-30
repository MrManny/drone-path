# drone-path

## 3.0.0

- **Breaking:** Archive `--json` output is now lean by default, so agentic
  sessions spend far less context on each query. `archive scan`, `list`,
  `near`, and `shots-at` return only the essentials, such as path, media type,
  capture time, and video duration. Search matches keep all their own fields
  and reduce the embedded `clip` to its `path`. Use `--fields <list>` to pick
  fields (for example `--fields path,tags,video.fps`), or `--fields all` to
  restore the previous full output. MCP archive tools are unchanged.
- **Breaking:** Remove `--redact-launch` from `archive export-map` and
  `archive export-tracks`. Exports always include takeoff and landing
  points, so check files before you share them.
- **New:** Sample frames at even intervals with
  `extract-frame --range <start-end@step>`, and add the nearest telemetry to
  each contact sheet tile with `contact-sheet --telemetry --json`. In MCP, use
  `range` in `clip_extract_keyframes` and `includeTelemetry` in
  `clip_extract_contact_sheet`.
- **Fixed:** Photos taken without a GPS lock no longer appear at `0, 0` in
  archive searches and exports.
- **Updated:** Speed up `render --skip-existing` by checking up to four
  existing outputs at a time (about 3× faster in a 30-clip benchmark).

## 2.8.1

- **Updated:** Speed up `drone-path extract-frame` and MCP keyframe extraction
  with parallel FFmpeg workers, lazy subcommand loading, and skipped or
  overlapped telemetry parsing.
- **Fixed:** `drone-path extract-frame` tolerates a misplaced `--archive-db`
  option as a no-op with one warning on stderr (keeping `--json` stdout
  parseable), while still rejecting other unknown options.

## 2.8.0

- **New:** Filter archive searches, `export-map`, and `export-tracks` with
  `--media-type photo`, `video`, or `all`. In MCP, use `mediaType` to filter
  searches and `clip_get_telemetry` to inspect a photo. Samples distinguish
  aircraft heading (`yawDeg`) from camera heading (`gimbalYawDeg`).
  Clip and flight lists reject video segment and smoothness filters when
  you request photos only.
- **Updated:** Map video export no longer needs a browser. Remove `--browser`
  and `--capture` from commands and `browser` and `capture` from configuration
  files. Drone Path warns and ignores them.
- **Fixed:** MCP keyframe and contact sheet extraction no longer overwrite
  existing JPEGs unless you set `DRONE_PATH_MCP_ALLOW_OVERWRITE=1`.
- **Fixed:** MCP sharpness tools return absolute paths you can pass directly
  to other tools.

## 2.7.1

No changes in this release.

## 2.7.0

- **New:** Add the `drone-path contact-sheet <video>` CLI subcommand and the
  `clip_extract_contact_sheet` MCP tool for generating tiled JPEG contact
  sheets with configurable grid dimensions, time range, tile width, and
  optional timestamps.

## 2.6.1

No changes in this release.

## 2.6.0

- **New:** Include custom flight names in CLI and MCP flight queries.
- **Fixed:** Tolerate disconnected `--allow-root` drives in `drone-path mcp`
  instead of failing startup, and enforce Desktop's allowed-folder ceiling in
  bundled `--mcp` mode.

## 2.5.1

- **Updated:** Format `drone-path archive sharpness` output the same way as
  `drone-path extract-frame --sharpness` (`sharpness <score> (edge coverage
  <pct>%)`), printing `n/a` instead of `null` when a frame has too little edge
  coverage to score.
- **Fixed:** Credit Esri World Imagery to Vantor (formerly Maxar) in rendered
  map videos, matching archive HTML exports.

## 2.5.0

- **New:** Add the `drone-path archive shots-at <lat,lon>` CLI subcommand and
  the `archive_find_shots_at_point` MCP tool to find, filter, and rank
  continuous camera-view passes covering a map location, including
  `closestSampleTimeSec` for keyframe extraction.
- **Updated:** Skip unused track decoding during archive rescans and MCP
  `archive_find_at_point` queries for faster responses.

## 2.4.2

- **New:** Publish Official MCP Registry metadata (`mcpName` and `server.json`)
  and declare explicit read-only, destructive, idempotent, and open-world
  annotations on all 13 MCP server tools.
- **Fixed:** Keep MCP responses compact by omitting full GPS tracks from
  `archive_list_segments` and `archive_find_at_point` (use
  `clip_get_telemetry` for track samples) and paginating
  `archive_list_segments` (`limit` default 100, up to 1000, `offset`).

## 2.4.1

- **Fixed:** Reject the retired `--intro-sec` and `--outro-sec` flags and the
  matching `introSec` and `outroSec` JSON keys; remove these inputs from
  scripts and render configs.

## 2.4.0

- **New:** Pass `--heading-format degrees` to render map videos with numeric
  headings such as `135°` instead of the directional arrow.
- **Fixed:** Keep exported HUD speed consistent with playback and refresh it
  about five times per second of video.

## 2.3.1

No changes in this release.

## 2.3.0

- **Internal:** Republish 2.2.0 unchanged alongside the 2.3.0 release.

## 2.2.0

- **New:** Tag recordings with `archive tag add` and `archive tag remove`, find
  them with `archive list --tag`, and do the same over MCP with
  `archive_tag_clip` and `archive_untag_clip`.
- **New:** MCP archive tools return compact, paginated results:
  `archive_scan`, `archive_list_clips`, and `archive_list_flights` accept
  `limit` (default 100, up to 1000) and `offset`, report `total` alongside the
  page `count`, and omit clip tracks (use `clip_get_telemetry`). Tool text is a
  short summary; read `structuredContent` for the full result.

## 2.1.0

- **Internal:** Republish 2.0.1 unchanged alongside the 2.1.0 release.

## 2.0.1

- **Internal:** Republish 2.0.0 unchanged alongside the desktop re-release.

## 2.0.0

- **Breaking:** Render video, telemetry JSON, and flight-track exports always
  cover the full recording. The `render_map_video` MCP tool no longer accepts
  `frameStart` or `frameEnd`.
- **Breaking:** Remove automatic opening and closing zoom from renders. The
  CLI and MCP temporarily accept `introSec` and `outroSec`, ignore their
  values, and warn about each supplied option; remove them from scripts and
  config files. These transitional spellings will be removed entirely in a
  future release, when supplying them will be an error.
- **Fixed:** Refuse map, track, and marker export output paths that resolve
  onto the archive database's SQLite sidecar files, including through symlinks.
- **Internal:** Corrected the MCP `export_markers` fixture metadata; no product
  behavior changed.

## 1.2.1

- **Fixed:** Find `extract-frame` in top-level `drone-path --help` and in the
  CLI reference, which covers frame selection and sharpness scoring.

## 1.2.0

- **New:** Pass `--sharpness` to `drone-path extract-frame` (or `sharpness`
  to MCP `clip_extract_keyframes`) to score extracted keyframes with FFmpeg
  `blurdetect`.
- **New:** Run `drone-path archive analyze-sharpness` and
  `drone-path archive sharpness` (and MCP `archive_analyze_sharpness` /
  `archive_get_sharpness`) for clip-wide SQLite sharpness timelines,
  bounded offline queries, and NDJSON export.

## 1.1.1

- **Fixed:** Archive HTML maps open with OpenTopoMap and let viewers switch to
  Esri World Imagery with an ArcGIS API key or turn the basemap off.
- **New:** Use `drone-path archive export-map --offline` to export tracks and camera
  footprints without making tile requests.

## 1.1.0

- **New:** Run `drone-path mcp` over stdio to scan and query recordings, read
  telemetry, extract keyframes, export markers, and render map overlays. Set
  `--allow-root` to choose which folders the server can access. MCP exports
  protect existing files by default.
- **New:** Use `drone-path extract-frame` to save JPEGs with telemetry
  snapshots and `drone-path archive export-markers` to export shot markers.
  Filter `archive list` with `--segment-type` or `--min-smoothness`.

## 1.0.0

- **New:** Scan folders into a local SQLite archive index with
  `drone-path archive scan`. Scans skip unchanged clips, include recordings
  without telemetry or GPS lock, and retain missing clips as offline until
  pruned.
- **New:** Query indexed recordings with `archive list` (filtering by viewport,
  camera date, track distance, or availability) and rank nearby tracks with
  `archive near`, including clip-relative closest-pass times and camera
  footprint search (`--include-gaze`) for DVTM clips.
- **New:** Group contiguous DJI recordings into inferred flights with
  `archive list --group-by flight`, and export indexed flight groups as
  offline HTML maps or GPX, GeoJSON, KML, and KMZ tracks with optional
  launch-area redaction.
- **Fixed:** Archive queries can now open an existing index while a scan holds a
  SQLite write reservation, and SRT sidecar scanning avoids repeated directory
  reads.
- **Internal:** Scoped GitHub Project status helpers to issues in the current
  repository.
