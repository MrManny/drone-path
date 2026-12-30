# drone-path

## 3.0.0

Archive `--json` output is now lean by default, built for agentic sessions, and
photos get thumbnails, track exports, and more reliable locations. Before
upgrading, check scripts that read archive JSON or use `--redact-launch`.

### Core libraries

- **Breaking:** Remove launch redaction, including
  `drone-path-core/launch-redaction`, `redactLaunchM` in archive exports, and
  the `redact` mode of `ArchiveStore.readExportCandidates`. Exports always
  include the full track.
- **New:** Export a photo’s position, altitude, and gimbal angles with
  `writePhotoTrackFile` or `photoTrackFileBytes`, and read its track record with
  `scanPhotoTrackRecord`. Photos taken without a GPS lock are indexed as
  `no-gps` instead of at `0, 0`; existing archives are repaired when opened.
  `readPhotoTelemetry` now returns `null` for `lat` and `lng` in that case.
- **New:** Sample frames at even intervals with `range` in `extractKeyframes`,
  attach telemetry to contact sheet tiles with `includeTelemetry`, and skip
  loading archive tracks with `includeTrack: false`.
- **Updated:** Speed up landmark shot searches on long clips with many
  segments.

### CLI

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

### Desktop

- **New:** Work with photos much like videos. Browse them by thumbnail in the
  Atlas flight list, and export a photo’s position, altitude, and gimbal
  angles from Player as GPX, GeoJSON, KML, or KMZ. Photos taken without a GPS
  lock no longer appear at `0, 0` on the map, and photos opened from
  Atlas keep their gimbal roll, ISO, and shutter time.
- **New:** Recognize flights at a glance with preview thumbnails in the Atlas
  flight list and a larger, collapsible preview above the map readout. Click a
  thumbnail to open the recording, and drag the divider to resize the list.
- **Breaking:** Remove **Hide Takeoff & Landing Zones** from **Share &
  Connect**. Exports always include takeoff and landing points, so check
  files before you share them.
- **Updated:** Atlas puts the map first. The flight list follows the map view
  (**Show all** turns this off), filters move into one popover, and clicking
  an empty spot on the map opens **Landmark Shots**. **Open** and export share
  one split button, and **Fit all** is gone.
- **Updated:** Player gathers **Map**, **Shots**, and **Studio** in one right
  rail, places map controls on the map, and keeps playback controls directly
  below the video.
- **Updated:** The top bar shows a larger logo and hides **Folders** until you
  add a folder.

## 2.8.1

### Core libraries

- **Updated:** Speed up `extractKeyframes` with bounded parallel FFmpeg
  extractions (up to four workers), an `includeTelemetry` option to skip or
  overlap telemetry parsing, and no upfront FFmpeg/FFprobe `-version`
  pre-flight checks.

### CLI

- **Updated:** Speed up `drone-path extract-frame` and MCP keyframe extraction
  with parallel FFmpeg workers, lazy subcommand loading, and skipped or
  overlapped telemetry parsing.
- **Fixed:** `drone-path extract-frame` tolerates a misplaced `--archive-db`
  option as a no-op with one warning on stderr (keeping `--json` stdout
  parseable), while still rejecting other unknown options.

## 2.8.0

### Core libraries

- **New:** Index DJI JPEG and DNG photos alongside MP4 videos. Group photos
  with flights by time and location, search by drone position or camera
  view, and export photo locations as GPX waypoints or GeoJSON and KML
  points. Map popups show available altitude and gimbal data.
- **Updated:** Map video export uses native Canvas instead of a browser.
- **Updated:** In library code, replace positional filters in `nearArchive`
  and `ArchiveStore` queries with options objects. Old calls
  can silently use default filters. Pass `sceneData` to `renderVideo`;
  calls that supply only `html` will fail.

### CLI

- **New:** Use `--media-type photo`, `video`, or `all` to filter archive
  searches and map or track exports. In MCP, use `mediaType` to filter
  searches and `clip_get_telemetry` to inspect a photo. Samples report
  aircraft heading in `yawDeg` and camera heading in `gimbalYawDeg`.
- **Updated:** Remove `--browser` and `--capture` from commands and their
  equivalents from configuration files. Drone Path ignores these options
  and prints a warning.
- **Fixed:** MCP keyframe and contact sheet extraction no longer overwrite
  existing JPEGs unless you set `DRONE_PATH_MCP_ALLOW_OVERWRITE=1`.
- **Fixed:** MCP sharpness tools return absolute paths you can pass directly
  to other tools.

### Desktop

- **New:** Filter Atlas by **Photos** or **Videos**. Zoom in to see individual
  photo thumbnails on the map, then open a JPEG in Player to see the still
  image and its GPS position. Atlas indexes DNG metadata, but Player needs
  a JPEG to display the image.
- **Fixed:** Player fits high-resolution photos in the frame instead of
  showing only the top-left corner.
- **Fixed:** Opening a shot or scrubbing the timeline no longer briefly
  jumps the playhead, map, and telemetry back to the previous position.
- **Fixed:** **Back to Atlas** and **Browse Atlas** restore the flight list’s
  scroll position and keyboard focus.
- **Updated:** If buildings fail to load in 3D replay, the app log shows
  why each map provider failed.

## 2.7.1

### Core libraries

- **Updated:** Speed up flight-path map video generation by 3.0×–11.0× for
  warm renders (and 26.3× for cold-cache satellite tile downloads in
  benchmarked scenes) with a dedicated Canvas2D export compositor, FFmpeg-side
  satellite color grading, corridor-trimmed tile planning, and per-provider
  tile download throttling.
- **New:** Export `SQLITE_SIDECAR_SUFFIXES` from `drone-path-archive/paths`
  for callers that manage the files SQLite keeps next to an archive database.

### Desktop

- **Fixed:** Connect AI Assistants fetches the real launcher from the app when
  a folder is allowed before the assistant configuration loads, instead of
  falling back to a `drone-path` command that may not be on `PATH`.
- **Updated:** Format Player telemetry distance and maximum altitude like
  Atlas: localized units, one decimal for kilometers, and `--` when a value is
  missing.

## 2.7.0

### Core libraries

- **New:** Add video contact sheet extraction (`extractContactSheet` in
  `drone-path-core/contact-sheet`) to render a tiled JPEG grid with optional
  timestamp overlays across a clip or time range in a single FFmpeg pass.
- **Fixed:** Open local SQLite archive databases in WAL (write-ahead log) mode
  in `drone-path-archive` so Desktop, CLI, and MCP readers can keep reading
  while another process commits a large scan instead of failing with
  `database is locked`.
- **Updated:** Bound full-track archive rescan memory and read time to the
  scanned folders by loading stored GPS tracks only for reused clips, and index
  `clip_flights.split_from_key` to speed up bulk clip deletions.

### CLI

- **New:** Add the `drone-path contact-sheet <video>` CLI subcommand and the
  `clip_extract_contact_sheet` MCP tool for generating tiled JPEG contact
  sheets with configurable grid dimensions, time range, tile width, and
  optional timestamps.

### Desktop

- **Updated:** Simplify Atlas flight rows to a **⋯** actions menu (**Edit
  Tags**, **Rename Flight**, and **Clear Name** for named flights) and an
  **Open** icon button, with right-click opening the same menu.
- **Updated:** Retire the Japanese (`ja`) and French (`fr`) Desktop UI and user
  manual translations; English (`en`), German (`de`), and Spanish (`es`) remain
  supported, and saved `ja` or `fr` preferences fall back cleanly to a
  supported system language or English.

## 2.6.1

### Core libraries

- **New:** Export `normalizeDeg` and `shortestAngleDiffDeg` from
  `drone-path-core/geo` for wrapping headings into `[0, 360)` and computing the
  signed shortest turn between two headings.
- **Fixed:** Reject paths beneath existing regular files uniformly on Windows in
  `drone-path-archive` path canonicalization, matching POSIX `ENOTDIR`
  semantics.

### Desktop

- **New:** Click directly on the drone video in Player to pause and resume
  playback.
- **New:** Enter fullscreen playback in Player via the transport bar toggle or
  `F11` (`Esc` to exit), with live footage telemetry and an auto-hiding bottom
  control bar.
- **Fixed:** Close the cached archive SQLite handle cleanly on Desktop shutdown.

## 2.6.0

### Core libraries

- **New:** Store and query custom flight names in `drone-path-archive`,
  preserving them across inferred flight ID re-keying when earlier clips are
  added or first clips are pruned.
- **New:** Export `launchRedactionMask` from `drone-path-core/launch-redaction`
  to redact a track segment and report omitted fixes and edges in a single pass.
- **Updated:** Return per-pass camera view cone footprints from
  `findShotsAtPoint` in `drone-path-archive`, and use Electron's bundled browser
  as a headless render fallback in `drone-path-engine` when no standalone
  Chrome or Chromium binary is configured.

### CLI

- **New:** Include custom flight names in CLI and MCP flight queries.
- **Fixed:** Tolerate disconnected `--allow-root` drives in `drone-path mcp`
  instead of failing startup, and enforce Desktop's allowed-folder ceiling in
  bundled `--mcp` mode.

### Desktop

- **New:** Redesigned three-mode Desktop workspace (**Atlas**, **Player**, and
  **Share & Connect**) with Atlas as the landing view, a persistent **Folders**
  popover across modes, a non-blocking indexing status strip with OK, No GPS,
  and Error counters and expandable warning details, compact two-line flight
  rows, and an Atlas toolbar with search, sort, availability pills, **Sync with
  map**, and a floating filter popover.
- **New:** **Landmark Shots** camera-gaze finder in Atlas: click any map point
  to drop a pin, toggle per-pass camera view cones, browse keyframe thumbnail
  pass cards sorted by Centered, Smoothest, or Longest (with offline
  placeholders and preserved timestamps), and fall back to SRT proximity matches
  within 250 m.
- **New:** Unified **Player** workspace with a flight clip switcher breadcrumb,
  responsive Side-by-Side, PiP, and Off map layouts, offline metadata mode for
  disconnected drives, J/K/L playback speed and **Save Still Frame**, a unified
  timeline with consistent motion icons and opt-in sharpness analysis, and
  collapsible **Shots** (DaVinci Resolve CSV, Final Cut Pro FCPXML, telemetry
  JSON) and **Map Studio** inspectors.
- **New:** Integrated **Map Studio** inspector and sequential batch render queue
  inside Player: reusable `.dronepath.json` presets, live basemap, camera, zoom,
  trail color, HUD, and heading controls synced with the preview, sidecar track
  exports (`.gpx`, `.kml`, `.kmz`, `.geojson`), and single-clip or whole-flight
  batch rendering with per-clip progress, safe cancellation, and failed-item
  retry.
- **New:** **Share & Connect** workspace for multi-flight exports (All flights,
  Current Atlas filter, By tag, Selected flights) to GPX, GeoJSON, KML, KMZ, and
  standalone HTML web maps with a live launch-privacy redaction preview
  (0–250 m slider, default 0 m, 50 m recommended, inline warning when all points
  are redacted, and automatic camera-cone disabling while redaction is active).
- **New:** **Connect AI Assistants** in Share & Connect with persistent Allowed
  Folders management, built-in safety guardrails, one-click JSON Config and
  Codex setup snippets backed by the bundled offline MCP launcher, and example
  prompts.
- **New:** Name flights directly in Atlas and see custom names consistently across
  Atlas rows, search, map readouts, Player breadcrumbs, and Share & Connect
  scope pickers.
- **New:** Localize the offline user manual in all five Desktop languages
  (English, German, Spanish, French, and Japanese) and regenerate all Desktop UI
  screenshots to match the redesigned workspace.
- **Updated:** Shorten long watched-folder paths in the middle, allow keyboard
  focus and copying of offline folder paths, disambiguate duplicate folder names
  on **Remove** buttons, preserve Atlas map and search state across Player
  visits, and refine tonal surfaces and loading indicators across the UI.
- **Fixed:** Register stacked modal dialogs on the focus stack synchronously
  during commit so underlying dialogs cannot trap `Tab` or `Escape`, and prevent
  the Atlas flight row **Open** button from overlapping long filenames.

## 2.5.1

### Core libraries

- **Fixed:** Credit Esri World Imagery consistently to "Esri, Vantor, Earthstar
  Geographics, and the GIS User Community" (formerly Maxar) across rendered map
  videos, Desktop map credits, and archive HTML exports via the shared
  `drone-path-core/basemaps` metadata. `TILE_SOURCES` moved from
  `drone-path-engine/renderer/tilesources` to `drone-path-engine/tilesources`,
  and `SceneData` now carries the style's `tileSource`.

### CLI

- **Updated:** Format `drone-path archive sharpness` output the same way as
  `drone-path extract-frame --sharpness` (`sharpness <score> (edge coverage
  <pct>%)`), printing `n/a` instead of `null` when a frame has too little edge
  coverage to score.

### Desktop

- **Fixed:** Share the finished-export footer (**Reveal in folder**, with
  **Close** in the header) in the telemetry export dialog, offer **Try again**
  when a save fails, and confirm that the file was saved to the location you
  chose.
- **Fixed:** Keep keyboard focus inside replace-existing-file prompts over
  export dialogs so `Tab` stays within the prompt and `Escape` cancels only the
  prompt without closing the export dialog underneath.
- **Fixed:** Explain why unavailable controls cannot be used: name the Archive
  export button for its scope (**Export archive…** or **Export filtered
  recordings…**) and disable it with a hover/focus reason when no flights match
  or a scan is running; explain why **Include camera view** is off during launch
  redaction; show the offline hint on disabled **Reveal in folder** buttons; and
  label/announce maximum zoom refusal on the Review map.
- **Updated:** Give **Open…**, **Export telemetry…**, and **Map appearance…**
  distinct menu icons, rename the Archive export overlay option to **Include
  camera view**, and align Spanish, Japanese, and French export wording.
- **Updated:** Refresh user-facing Desktop screenshots in the manual to match
  the current UI.

## 2.5.0

### Core libraries

- **New:** Add perspective frame-relative point projection to `drone-path-core`
  and continuous camera-view shot search (`findShotsAtPoint`) plus per-sample
  framing timelines (`readArchivePointFraming`) to `drone-path-archive`.
- **New:** Export `clampLatitude` and `wrapLongitudeAnyTurn` from
  `drone-path-core/geo` for shared latitude clamping and multi-turn longitude
  wrapping.
- **Updated:** Speed up archive rescans, segment queries, and point-in-view
  searches by decoding each clip once per query and skipping stored GPS tracks
  when callers do not need them.

### CLI

- **New:** Add `drone-path archive shots-at <lat,lon>` and the
  `archive_find_shots_at_point` MCP tool to find, filter, and rank continuous
  camera-view passes covering a map location, including `closestSampleTimeSec`
  for keyframe extraction.

### Desktop

- **New:** Dock **What filmed here?** along the bottom of the Archive map with
  **Recordings** and **Shots** tabs, shot filters and sorting (duration,
  smoothness, closest to center), closest-sample thumbnails, and track-section
  previews on hover or keyboard focus. Opening an online shot jumps Review
  paused to the start of the pass on a zoomed timeline with the reference pin
  preserved.
- **New:** Inspect shot segment details on hover or focus in the Review
  timeline, and follow target framing across the recording in the new
  **Distance from frame center** lane when opening from **What filmed here?**.
- **Updated:** Use a consistent inline loading status across Archive scans,
  Watched folders, **What filmed here?** searches, 3D replay, and media or map
  preparation, showing the current scanned filename on hover or keyboard focus
  without duplicating initial-indexing feedback.
- **Updated:** Move Archive thumbnail and preview file checks off the main
  thread so browsing libraries on slower or external volumes stays responsive.

## 2.4.2

### Core libraries

- **New:** Export `validateSharpnessMode`, `validateMinEdgeCoverage`, and
  `sharpnessStride` from `drone-path-core/sharpness`, plus `scanClipUpdate`,
  `clipInputChanged`, and `toClip` from `drone-path-archive` for shared
  sharpness validation and clip-update assembly.
- **Fixed:** Report `ffprobe` and source probe failures immediately during
  `--skip-existing` checks instead of starting a doomed render; batch runs
  record the error and continue with remaining recordings.
- **Fixed:** Classify recordings with too few GPS fixes as `NO_TELEMETRY`,
  matching other missing-telemetry errors.

### CLI

- **New:** Publish Official MCP Registry metadata (`mcpName` and `server.json`)
  and declare explicit read-only, destructive, idempotent, and open-world
  annotations on all 13 MCP server tools.
- **Fixed:** Keep MCP responses compact by omitting full GPS tracks from
  `archive_list_segments` and `archive_find_at_point` (use
  `clip_get_telemetry` for track samples) and paginating
  `archive_list_segments` (`limit` default 100, up to 1000, `offset`).

### Desktop

- **New:** Zoom and pan the Review timeline to inspect shorter sections of a
  recording; the filmstrip, shot segments, and telemetry follow the visible
  range while playback stays in place.
- **Updated:** Show Review footage at its native aspect ratio inside a rounded
  frame, and double-click the video/map divider to fit the video pane to the
  frame and give the remaining width to the map.
- **Updated:** Remove **Back to Overview** from the Review header; use the
  flight pane toggle to browse flights and switch recordings while Review
  stays open.
- **Fixed:** Keep Review timeline lane and filmstrip heights fixed while
  zooming, fill the filmstrip dynamically with aspect-ratio-preserving stills,
  and use icon-only zoom controls with tooltips.
- **Fixed:** Show a localized no-telemetry notice instead of a generic backend
  error when a recording has too few GPS fixes.

## 2.4.1

### CLI

- **Fixed:** Reject the retired `--intro-sec` and `--outro-sec` flags and the
  matching `introSec` and `outroSec` JSON keys; remove these inputs from
  scripts and render configs.

### Desktop

- **Updated:** Keep update downloads less distracting: when one is ready, an
  **Update ready** button beside Help in Archive and Review opens the update
  dialog when you are ready to restart, or you can keep working and install it
  when you quit.
- **Updated:** Choose **View → Map layout** to see the current Review layout
  and switch between Beside video, Picture-in-picture, and Hidden; **View**
  now lists Map appearance and App settings separately.
- **Updated:** Use the controls below the Review map in both split view and
  Picture-in-picture, with heading, altitude, and speed in one aligned on-map
  telemetry row.
- **Fixed:** Match the heading, altitude, and speed readouts in exports and
  the Map appearance preview to the Review overlay, including their size,
  spacing, trail-color accents, and white heading arrow.

## 2.4.0

### Core libraries

- **New:** Calculate where the camera was looking and carry that view through
  archive searches and interactive map overlays.
- **New:** Render headings as numeric degrees as an alternative to the
  directional arrow.
- **Fixed:** Decode DJI DVTM gimbal yaw relative to compass north, so camera
  view footprints and sightlines point in the recorded direction.
- **Fixed:** Stabilize GPS speed and refresh it about five times per second of
  video, so playback and exported HUDs agree at the same frame.

### CLI

- **New:** Pass `--heading-format degrees` to render map videos with numeric
  headings such as `135°` instead of the directional arrow.

### Desktop

- **New:** Show the recorded camera view in Review: a 2D footprint and
  sightline in split and Picture-in-picture layouts, and a direction cue in 3D.
  Archive point searches preview matching camera footprints on hover or focus
  and open the searched point in Review.
- **New:** Place live telemetry outside the footage and map (default), on the
  map, or on the footage from the Review **View** menu; the choice is remembered
  and does not change map video export HUD settings.
- **New:** Choose **Degrees** or the clearer **Arrow** heading readout in
  **Map appearance → On-frame readouts**.
- **Updated:** Collect Review map display controls in a dedicated **Map** menu,
  keep **Map appearance** available in every telemetry placement, and move
  navigation and map toggles into the header.
- **Updated:** Show the current maneuver in neutral, regular-weight text on the
  Review timeline.
- **Fixed:** Keep Review map status messages readable above live telemetry in
  narrow map panes.
- **Fixed:** Make GPS speed easier to read during playback, refreshing it about
  five times per second of video.

## 2.3.1

### Core libraries

- **Internal:** Removed the unused `TILE_CREDITS` export from
  `drone-path-engine/renderer/tilesources`; use `parseAttributionCredits` with
  `TILE_SOURCES` attributions to build map credits instead.

### Desktop

- **New:** Open recordings without GPS telemetry in Review: footage, timeline
  scrubbing, and any available altitude or sharpness lanes work without a map
  pane; map video and track exports stay disabled.
- **Fixed:** Reset and rebuild `archive.sqlite` with one click from the archive
  error notice when the local database was written by an unsupported schema
  version; saved recording tags and cached sharpness runs are cleared, while
  recording files stay untouched.
- **Updated:** Polished the Archive, Review, and dialogs with fewer outlines,
  clearer actions, and full-frame footage throughout Review.

## 2.3.0

### Core libraries

- **New:** Hide on-map credits with `SceneData.attributionOnMap: false`, and
  derive layer credits with `parseAttributionCredits` from
  `drone-path-engine/renderer/tilesources`. Rendered videos are unchanged.

### CLI

- **Internal:** Republish 2.2.0 unchanged alongside the 2.3.0 release.

### Desktop

- **New:** See OpenStreetMap trees, tree rows, and forests as 3D trees on the
  terrain alongside buildings in 3D flight replay; turn them on with
  **Buildings & trees**.
- **New:** Move the Picture-in-picture minimap by its top handle, resize it
  from any edge or corner, and restore it with **Reset PiP layout**.
- **Updated:** Map credits sit in the playback bar below the video instead of
  covering the map, with a keyboard-accessible **Map credits** popover listing
  full credits for the active layers.
- **Updated:** The video pane in Review has square corners, matching the map
  pane.
- **Updated:** Refreshed app icon: a coral drone on a charcoal badge.

## 2.2.0

### Core libraries

- **New:** Tag indexed recordings with freeform labels and find tagged clips.
  Tags survive folder moves and rescans while the recording's filename and size
  stay the same.
- **New:** List compact clip overviews with `listArchiveClipOverviews` from
  `drone-path-archive/query`.
- **Fixed:** Overview listings match wide or antimeridian-crossing clips against
  their full track, so they return the same clips for a viewport as full
  listings.
- **Internal:** Remove unused public exports: `decodeProductMeta` and
  `decodeProvenance` from `drone-path-core/cammeta-decode`.
- **Internal:** Remove unused public exports: `listArchiveTags` and the
  `dateRangeToBounds` re-export from `drone-path-archive/query` (import it from
  `drone-path-archive/camera-time`), the `ArchiveStore` methods
  `readTrackCandidates`, `readOverview`, `readSamples`, and `readSegments`, and
  `scanFolders` from `drone-path-archive/scanner`.
- **Internal:** Remove unused public exports: `StripLabels` and
  `stripReadoutMarkup` from `drone-path-engine/renderer/dom`, and the external
  HUD options `SceneData.stripLabels` and `hudHost` from the renderer scene and
  boot modules.

### CLI

- **New:** Tag recordings with `archive tag add` and `archive tag remove`, find
  them with `archive list --tag`, and do the same over MCP with
  `archive_tag_clip` and `archive_untag_clip`.
- **New:** MCP archive tools return compact, paginated results:
  `archive_scan`, `archive_list_clips`, and `archive_list_flights` accept
  `limit` (default 100, up to 1000) and `offset`, report `total` alongside the
  page `count`, and omit clip tracks (use `clip_get_telemetry`). Tool text is a
  short summary; read `structuredContent` for the full result.

### Desktop

- **New:** Tag recordings from the Archive sidebar with suggestions from your
  archive as you type. Find recordings by typing a tag or clicking a tag chip,
  and pick several tags to show only recordings that have them all.
- **New:** Preview eight stills from a recording by hovering or focusing its
  flight card or row, including cached previews of offline recordings.
- **New:** Choose **By date** or **No grouping** for the Archive sidebar.
- **New:** Export the selected flight from one **Export** menu next to
  **Open in Review**, with **Flight track…** and **Map video…**; unavailable
  exports explain why.
- **New:** Use **What filmed here?** from the keyboard: the arrow keys move the
  map under a center crosshair, Enter searches that spot, and Escape leaves.
- **New:** Zoom the Review 2D map with the mouse wheel.
- **New:** Numbers, HUD chip values, timeline readouts, and coordinates follow
  the selected app language, for example "2,5 km" in German.
- **New:** Compact Archive search, filter, and sort controls leave more room for
  recordings, and the Review playback controls sit centered in the playback
  bar.
- **Fixed:** Archive export follows the filename and tag search; when nothing
  matches, **Export…** is unavailable.
- **Fixed:** Recording starts stay visible as small halo bubbles when Archive
  map clusters expand, and keyboard focus stays on a visible start after
  opening a numbered bubble.
- **Fixed:** Invalid map video dimensions stay visible and keep
  **Start export** disabled until both are valid.
- **Fixed:** The export summary no longer shows "undefined" when the frame
  count is unknown, and reads "1 frame" for single-frame exports.
- **Fixed:** The active Buildings button on the 3D map keeps its accent
  background and a readable icon.

## 2.1.0

### Core libraries

- **New:** Hovering the interactive 2D map's flight path highlights the
  nearest point with its playback time, and clicking it reports that frame to
  the host so it can seek there. Rendered videos are unchanged.

### CLI

- **Internal:** Republish 2.0.1 unchanged alongside the 2.1.0 release.

### Desktop

- **New:** Follow altitude, speed, and labeled shot segments on the Review
  timeline, plus sharpness when the recording has an archive analysis. Inspect
  values at any point or select a shot to jump to its start.
- **New:** Hover the 2D map's flight path in Review to see the playback time at
  the nearest point, and click it to seek the video there.
- **New:** See live speed and altitude in the Review map strip by default,
  independent of export HUD settings; turn them off with View → Live telemetry.
- **New:** Switch between split and picture-in-picture layouts from the Review
  map toolbar.
- **New:** See the open recording's file name, duration, and recording date in
  the Review header, with the full path on hover.
- **New:** Opening a recording collapses the Archive sidebar for more room, and
  Back to map restores it.
- **Fixed:** The installed Windows app launches again; 2.0.1 crashed on launch
  with a missing-module error.

## 2.0.1

### Core libraries

- **Internal:** Republish 2.0.0 unchanged alongside the desktop re-release.

### CLI

- **Internal:** Republish 2.0.0 unchanged alongside the desktop re-release.

### Desktop

- **Fixed:** Download the Windows installer, Windows portable app, and Linux
  AppImage, and receive auto-updates; these failed to attach to the 2.0.0
  release.
- **Internal:** Remove unused code. No functional changes from 2.0.0.

## 2.0.0

### Core libraries

- **Breaking:** Video, telemetry JSON, and flight-track exports always cover
  the full recording. In/out points, range slicing, segment loop playback, and
  their public options and APIs are retired, including
  `drone-path-core/frame-range`, engine render ranges, and MCP
  `render_map_video` frame selectors.
- **Breaking:** `drone-path-core/telemetry-json` is now pure. Use
  `writeTrackFile` from `drone-path-core/track-write` or serialize the document
  yourself instead of the removed `writeTelemetryDocument`.
- **New:** Filter archive flights by total duration, GPS availability, date
  range, recording location or folder, and the current map view.
- **Fixed:** Interpolate telemetry across the antimeridian along the shorter
  path, re-index sharpness when sidecars or fingerprint formats change, and
  refuse redirected or oversized map tile downloads over 2 MB.

### CLI

- **Breaking:** CLI and MCP renders no longer apply automatic opening or
  closing zoom. The retired `introSec` and `outroSec` settings are still
  accepted during the transition, but every supplied value is ignored and named
  in a deprecation warning. They will be removed entirely in a future release,
  when supplying them will be an error.
- **Fixed:** Map, track, and marker exports refuse output paths that resolve
  onto the archive database's SQLite sidecar files, including through symlinks.

### Desktop

- **Breaking:** Remove timeline in/out controls, loop playback, export ranges,
  the playback speed selector, and the `1`–`4` and `I`/`O` shortcuts. Playback
  is always at 1×, previews and exports have no automatic opening or closing
  zoom, and exports always cover the full recording.
- **New:** Browse and open recordings in a unified archive-first explorer with
  a persistent collapsible flights sidepane, cold-start onboarding, in-place
  playback, and a Back to map control.
- **New:** Inspect flights in 3D Review over satellite imagery and terrain with
  adjustable Overview and Follow cameras, ground-relative altitude, and an
  opt-in OpenStreetMap Buildings overlay with supported roof shapes.
- **New:** Filter archive flights by duration, GPS availability, date range,
  recording location or folder, and current map view; synchronized search and
  filters can be cleared together. Flight cards show filenames, recording
  dates, whole-flight duration and distance, and GPS status, and hovering a
  card highlights its track or start on the map.
- **New:** Export overlay videos and flight tracks directly from the archive
  explorer, preserve map and search context while opening recordings, resize
  the split-view map pane, and use the compact inline telemetry row and
  streamlined 3D replay overlay.
- **Fixed:** Keep archive scanning, filtering, map fitting, point search,
  export progress and completion, keyboard focus, terminology, button casing,
  and French copy consistent and responsive. Large libraries pan and zoom more
  smoothly, unselected tracks use a neutral tone, building lookups try fallback
  providers, and flights use the same start time for dating and filtering.

## 1.2.1

### Core libraries

- **Internal:** Read flight start timestamps only for the flights in the current query.
- **Internal:** Share decimal rounding and Mercator latitude clamping across callers.

### CLI

- **Fixed:** Find `extract-frame` in top-level `drone-path --help` and in the
  CLI reference, which covers frame selection and sharpness scoring.

### Desktop

- **New:** Browse Archive flights in date groups with thumbnail cards, sort
  newest or oldest first, and search by recording filename.
- **New:** “What filmed here?” now prompts you to select a map point and
  shows a Cancel button while point selection is active. Watched-folder
  controls and missing-clip cleanup moved into the Folders dialog.

## 1.2.0

### Core libraries

- **New:** Score keyframe sharpness on demand with FFmpeg `blurdetect`
  luminance analysis, and compute clip-wide sharpness timelines with SQLite
  archive caching, bounded offline queries, and NDJSON export.
- **New:** Provide decimated flight-track overviews for multi-flight map
  rendering alongside full-detail track queries.
- **Internal:** Streamlined workspace builds and test type-checking with
  TypeScript project references (`tsc -b`).

### CLI

- **New:** Opt into frame sharpness scoring with
  `drone-path extract-frame --sharpness` and MCP `clip_extract_keyframes`.
- **New:** Analyze, query offline, and export clip-wide sharpness timelines
  as JSON or NDJSON with `drone-path archive analyze-sharpness`,
  `drone-path archive sharpness`, and MCP `archive_analyze_sharpness` /
  `archive_get_sharpness`.

### Desktop

- **New:** Explore recordings in the new Archive workspace: add watched
  folders, inspect flights on a Canvas-rendered multi-flight map with
  higher-detail tracks at high zoom, jump straight into Review at a clicked
  moment with "What filmed here?" point-in-view search, filter by date,
  distance, shot type, or smoothness, preview lazy poster thumbnails, work
  with offline drives, and export combined GPX, GeoJSON, KML, KMZ, or HTML
  maps.

## 1.1.1

### Core libraries

- **Fixed:** Archive HTML maps open with OpenTopoMap and let viewers switch to
  Esri World Imagery with an ArcGIS API key or turn the basemap off.

### CLI

- **New:** Use `drone-path archive export-map --offline` to export tracks and camera
  footprints without making tile requests.

### Desktop

- **New:** Open the official Drone Path website from Help → About.

## 1.1.0

### Core libraries

- **New:** Detect kinematic shot segments from flight telemetry and extract
  JPEG keyframes with telemetry snapshots at specific times or frame numbers.
- **New:** Index shot segments and filter recordings by segment type or
  smoothness. Export shot markers as DaVinci Resolve CSV or FCPXML.
- **Fixed:** Improve map attribution contrast over light tiles.

### CLI

- **New:** Run `drone-path mcp` over stdio to scan and query recordings, read
  telemetry, extract keyframes, export markers, and render map overlays. Set
  `--allow-root` to choose which folders the server can access. MCP exports
  protect existing files by default.
- **New:** Use `drone-path extract-frame` to save JPEGs with telemetry
  snapshots and `drone-path archive export-markers` to export shot markers.
  Filter `archive list` with `--segment-type` or `--min-smoothness`.

### Desktop

- **Fixed:** Improve keyboard navigation, modal focus, timeline focus
  indicators, status announcements, contrast, and layout at high zoom.
- **Fixed:** Keep menus and exports responsive when switching recordings.
  Correct playback when resuming from the end, handle single-frame loops,
  and keep filmstrip thumbnails in sync with the recording.
- **Fixed:** Restrict export and track saves to locations approved through
  the native dialogs. Restrict development URLs to loopback, block
  untrusted navigation, and use application settings for desktop exports.
- **Internal:** Harden Electron packaging and renderer security, and expand
  tests for the desktop shell and IPC.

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
- **New:** Faster DJI CAM meta telemetry extraction by reusing recording probes
  and reading supported MP4 sample tables directly.
- **Fixed:** Archive queries can now open an existing index while a scan holds a
  SQLite write reservation, and SRT sidecar scanning avoids repeated directory
  reads.
- **Fixed:** `.SRT` no-lock gaps now preserve the nearest valid fix's speed and
  heading instead of dropping to zero or the default heading, and two-fix
  tracks compute forward-difference speed and course-over-ground heading.
- **Fixed:** Multi-worker exports apply proper encode backpressure, cancel
  in-flight tile pre-warming cleanly, deduplicate tile cache writes atomically,
  and handle Windows process and server cleanup reliably.
- **Fixed:** `"outDir": null` in `.dronepath.json` or config overrides now
  writes outputs beside their source recordings instead of falling back to
  `"out"`, and `null` for non-nullable settings keys reports a type error.
- **Fixed:** Desktop modal dialogs keep `Tab` focus trapped reliably, timeline
  loop dragging clamps to live bounds without leaking listeners or map timers,
  window close guards no longer deadlock after an export finishes, canceled
  exports never overwrite finished files, and updater restart failures and
  duplicate save-picker triggers are handled cleanly.
- **Internal:** Split the codebase into monorepo packages: `drone-path` now
  depends on `drone-path-core`, `drone-path-engine`, and `drone-path-archive`,
  while desktop installers continue to ship from GitHub Releases. Scoped GitHub
  Project status helpers to issues in the current repository.

## 0.13.0

- **New:** Choose English, German, Spanish, French or Japanese in desktop
  Settings. The app follows the operating system language by default and
  remembers a manually selected language between launches.
- **New:** Export dialogs place actions at the bottom and show progress
  while restarting or exporting telemetry. Canceled open notices can be
  dismissed, and map controls, export settings and menu items use more
  consistent names.
- **New:** Workspace headings and Map appearance labels are more consistent.
  Video and filmstrip thumbnails show loading text, and zoom limit messages
  appear beside the zoom controls.

## 0.12.1

- **Fixed:** The Export video dialog handles every outcome cleanly: a
  failed or canceled run returns to the form with the outcome sentence
  as a notice, so retry stays one click away, and a canceled run always
  reads "Export canceled; its unfinished file was removed." The export
  summary now reports the media duration (frames at the frame rate)
  instead of the encode wall time, which read as a wrong duration
  between the media specs.
- **Fixed:** Exported frames carry the heading pill: the HDG readout
  joins ALT and SPD in the top-left HUD column, toggled by the heading
  readout setting, exactly as the Map appearance preview shows it. The
  preview pills use the export's placement and stacking, and on-video
  pills read HDG/ALT/SPD.
- **Fixed:** Selected controls keep their accent selection marker while
  hovered: HUD chips, map style tiles, trail swatches and structure bar
  segments no longer read unselected under the cursor. Disabled HUD
  chips dim to the disabled look instead of the "off" look, and select
  and text fields lighten their border on hover like number fields.
- **Fixed:** A failed "Reveal in folder" in the Export telemetry dialog
  no longer leaves its error notice behind after a successful retry;
  every reveal attempt clears the previous error first.
- **Fixed:** The PiP overlay's map strip shows the zoom level and
  announces refused zoom steps, so the `+` and `-` hotkeys give
  feedback in every layout instead of silently re-pinning the zoom.

## 0.12.0

- **New:** The flight map zooms in and out with a small `−`/`+` pill
  below the map (split view) and the `+` / `-` keys: every step pins the
  level as the fixed "Zoom" setting, so the export renders exactly the
  zoom the preview shows. Zooming clamps at the map's usable levels with
  the matching button disabling at either end, and opening a recording
  resets Zoom to auto-fit.
- **New:** The map card's Speed, Altitude and Zoom readouts now sit in
  one compact strip below the map — labeled columns with a bare `−`
  level `+` stepper instead of separate chip pills and a zoom row — and
  the map reclaims the freed height. A turned-off HUD chip keeps its
  column and shows a dimmed `--`.
- **New:** Map appearance is now a modal dialog with a live preview of
  the export frame — the loaded recording or a bundled example flight —
  and grouped settings: map style as thumbnail tiles, a trail color
  swatch row with an explicit Style default, an Auto-fit zoom toggle
  with a zoom level slider and Frame padding, clickable HUD chips, and
  an opening & ending strip. The entry moved from File to View, and the
  player shortcuts pause while the dialog is open.

## 0.11.1

- **Fixed:** Video export in the packaged desktop app ("Export video…")
  works again: the app now bundles the renderer's `playwright-core` and
  renders with the system browser (Google Chrome or Microsoft Edge), the
  same as the CLI.

## 0.11.0

- **New:** Flight track files: `--track-out <file>` writes the decoded
  flight track in the format the file extension picks — GPX (`.gpx`),
  GeoJSON (`.geojson`), KML/KMZ (`.kml`/`.kmz`) — or the existing
  telemetry JSON document (`.json`, unchanged bytes). Vertices sit at
  decoded GPS fixes with telemetry gaps breaking the line, altitude is
  the absolute/GPS altitude in meters above mean sea level, and times
  appear only where a recording carries trustworthy UTC — none does
  today (the CAM-meta device timestamp counts since power-up), so KML
  exports plain line segments instead of a timed flythrough. The
  desktop **Export telemetry…** dialog offers the same five formats and
  honors the In–Out range; for the same recording and range the app and
  the CLI write byte-identical files. `--telemetry-json <file>` is a
  deprecated alias of `--track-out <file>.json` — same output, warns on
  use, removed in a future version — and mixing the two spellings in
  one run is an error. A frame range of a single frame is now valid
  everywhere ranges are accepted.
- **New:** The timeline shows a lone in or out point as a half-open
  In–Out segment — the in point runs to the end of the recording, the
  out point from its start — and the readout names the same passage.
  Playback wrap and both exports honor a lone point, setting a point
  past the other replaces it, and the readout announces point changes
  to screen readers.
- **New:** The app's copy is unified and the dialogs are polished: the
  marked range is the In–Out segment with "Set in point" / "Set out
  point" controls and an `in 0:12 · out 0:34` readout, the export flow
  says "export" throughout with codec and encode-speed labels, every
  failure reads as a sentence with a next step (raw text under
  "Technical details"), and a failed update restart is reported. Each
  dialog dismisses through its header ✕ alone, the export-done dialog
  leads with "Export finished." and one accent primary (**Reveal in
  folder**), output paths wrap with a full-path tooltip, and export and
  telemetry phase text is announced in a live region and keeps keyboard
  focus through phase changes.
- **New:** Accessibility hardening for the menu bar and dialogs: AltGr
  characters type normally in every field, Left/Right move between the
  menu labels with disabled rows announcing themselves, Tab stays
  inside dialogs and the Help overlay, and the timeline scrubber
  announces times instead of raw frame numbers.
- **New:** The transport and loop controls are compact and stable: the
  Play/Pause button is icon-only with a tooltip and accessible name,
  the in/out-point buttons form one group beside a fixed readout slot,
  and toggling playback or marking points no longer shifts neighboring
  controls. The ALT/SPD readouts sit in a strip along the map card's
  bottom edge, the Map appearance popover docks left of the map card
  and opens from **File → Map appearance…**, the empty workspace drops
  its tooling hint and status footer, the header hides the duration
  until a recording loads, and the map card shows "Preparing map…"
  while its tiles load.
- **Internal:** Code consolidation and dead-export cleanup from a
  refactoring pass; no behavior changes.

## 0.10.0

- **New:** Telemetry now comes from the embedded CAM meta (DVTM) stream
  whenever a recording has one; the `.SRT` sidecar is only used when no
  CAM meta stream is present. A CAM meta stream without GPS positions
  fails the run with a clear error instead of silently falling back to
  the sidecar.
- **New:** The opt-in OpenTelemetry trace export is removed along with
  its `OTEL_*` environment variables. Stage logs, progress reporting
  and rendered output are unchanged.

## 0.9.0

- **New:** The flight trail is now configurable: `--trail-color <hex>`
  (RGB or RGBA hex like `#e63946` or `#e63946cc`, `#` optional) and the
  `trailColor` setting recolor the flight trail, the drone marker and
  the HUD accents. Glow and casing are derived from the chosen color,
  so the layered trail stays readable on both map styles; omitting the
  option keeps the per-style theme defaults.
- **New:** `--telemetry-json <file>` exports per-frame telemetry —
  time, position, altitude, body and gimbal attitude, heading and
  camera exposure — as one versioned JSON document with a record per
  source frame; the schema is checked in as
  `docs/telemetry-json.schema.json`. The desktop workspace writes the
  same document through Export telemetry…, straight from the loaded
  recording (the In–Out segment or the full recording) and
  byte-identical to the CLI output.
- **New:** The desktop workspace has a top menu bar with the workspace
  actions moved into it: **File** holds Open… (Ctrl+O), Export video…,
  Export telemetry…, Settings and Exit, **View** holds Swap (S), and
  right-aligned **Help** holds Documentation and About. It follows
  Windows menu conventions (click or Alt opens, hover switches, arrows
  navigate, Enter/Space activate, Esc closes, Alt+F/V/H mnemonics) with
  the accent-forward menu state styling. "Export…" is now "Export
  video…" on every surface, the header and status footer keep only
  their informational content, the auto-hidden native Electron menu is
  gone, and Exit still guards against closing during a running export.
- **New:** **Help → About** shows the drone / path lockup, the running
  build's version — `MAJOR.MINOR.PATCH` for releases,
  `MAJOR.MINOR.PATCH+<short commit>` for every other build, injected at
  build time — an MIT license line, and a link that opens the
  `MrManny/drone-path` repository in the default browser.

## 0.8.1

- **Fixed:** The GitHub repository moved to `MrManny/drone-path`:
  `npx github:` commands, links and the desktop app's update feed point
  at the new home, and old URLs redirect.
- **Internal:** Routine dependency updates.

## 0.8.0

- **New:** The tool is now called **Drone Path**. The rename is a clean
  break with no compatibility aliases — on upgrade, use the `drone-path`
  command (previously `neo2-flightpath`), move the config file to
  `.dronepath.json` (from `.neo2flightpath.json`), and rename the tile-cache
  environment variable to `DRONEPATH_TILE_CACHE` (from
  `NEO2_FLIGHTPATH_TILE_CACHE`). The per-user data directory moves to
  `drone-path`, leaving the old one behind.
- **New:** The desktop app ships as "Drone Path" under a new app identity.
  Installed apps do not auto-update in place — uninstall the old version
  and install the new one.

## 0.7.0

- **New:** The desktop player is now a synchronized video-and-map review
  workspace: dedicated footage and flight-map panes with a swappable overlay
  layout, a bare map sidebar with a map appearance popover, and a timeline of
  square preview stills spread from the first frame to the last with a
  draggable loop band and icon-only loop controls. The transport controls sit
  centered under the footage.
- **New:** The app opens straight into the review workspace — the landing
  screen is gone and no tile warm-up stands between the user and the footage.
  Before a recording is loaded the workspace shows its disabled controls with
  an accent **Open…** call to action in the footage pane, a quiet "No
  telemetry yet" map pane and a "No recording loaded" status bar. A picked
  recording loads right into the player, with map tiles streaming on demand
  (rendering and exporting still prefetch their tiles beforehand).
- **New:** The export dialog is wider and shows a map-only output preview at
  the export's exact size, with range, output-size and encoding choices
  clearly separated and the familiar destination, progress, cancel, done and
  error states beside the preview.
- **New:** New color scheme: dark neutral surfaces with a warm coral accent,
  sand loop state and warmer semantic tones, plus one shared accent-colored
  flight trail in the map island and in rendered frames.
- **New:** The app icon is the final branded artwork: a circular drone badge
  rasterized to a metadata-free 512x512 master and re-derived for every
  platform format (Windows ICO, Linux icon set).
- **Fixed:** Loading a second recording now switches the footage and the
  filmstrip to the new recording instead of replaying the previous one's bytes
  from a URL-keyed cache.

## 0.6.1

- **Fixed:** Maintenance release with updated dependencies that contain
  security fixes.

## 0.6.0

- **New:** Renders and exports no longer need a local ffmpeg install:
  static ffmpeg and ffprobe 7.1.0 binaries ship with the desktop app and
  the npm package. `--ffmpeg <path>` and `--ffprobe <path>` override
  them, PATH remains a fallback, and installing downloads both tools in
  a postinstall step (~250 MB).
- **New:** The export dialog and the CLI now configure the encoder:
  video codec (H.264 or H.265), quality (near-lossless down to low) and
  encoding speed. The defaults reproduce the previous output exactly.
- **New:** The export dialog opens on the In–Out segment when a loop is
  set and keeps the output size for the session.
- **Fixed:** Dialogs now manage keyboard focus: opening a dialog moves
  focus onto it, closing hands it back to the control that opened it.

## 0.5.0

- **New:** The player opens as soon as the map tiles around the drone at
  the first frame are warm; the remaining tiles the map can show keep
  loading into the cache behind a small "Warming tiles…" hint, and
  changing the map style, zoom or view moves the loading onto the new
  plan.
- **New:** The settings panel's look — map style, view, zoom, intro/outro
  and HUD chips — is remembered between launches, and the Open dialog
  starts in the folder the last recording was opened from. A fresh
  install, or a state file the app cannot read, starts at the documented
  defaults.
- **New:** Help now opens a full offline user manual inside the app —
  how playback, settings and export fit together, keyboard shortcuts and
  a CLI/config reference — from the landing card and the control bar.
- **Fixed:** All tile downloads share one polite queue, so the combined
  request rate stays inside the 2-per-second tile budget even when
  several loading lanes run at once.
- **Fixed:** Tile cache write failures (a full disk, an unwritable
  cache, a cache path that is not a directory) now fail the affected
  tile with an error naming the cache instead of silently degrading to a
  placeholder.

## 0.4.0

- **New:** The desktop app now updates itself from GitHub Releases:
  packaged builds download a newer version in the background and ask
  once whether to restart into it. Windows releases gain a self-updating
  NSIS installer next to the portable exe (which never self-updates).
- **Fixed:** Escape now closes the Settings and Export dialogs even
  while a select field is focused: the first Escape is still reserved
  for the select's own dropdown, and the second one closes the dialog.
- **Fixed:** The export dialog's Width and Height fields now show
  exactly what the export renders: typing an odd size and leaving the
  field commits the even size (rounded down, at least 64 px), so the
  fields, the export and the done summary always agree.
- **Fixed:** The preparation progress bar no longer shrinks mid-load:
  its percent now grows monotonically to 100 across probing, telemetry,
  view planning and the tile pre-warm.
- **Fixed:** The map trail now grows with playback and ends at the
  drone: the flown path is drawn up to the current frame's position
  instead of stalling on the decimated points, so the trail appears and
  grows on every recording (including hovering and straight flights) in
  the app and exported overlays alike.
- **Internal:** The test tree is type-checked before the unit tests
  run, and the OpenTelemetry packages are up to date.

## 0.3.0

- **New:** The desktop app — pick a recording and watch its flight path on a
  map in sync with the footage, one shared timeline scrubber and a swappable
  picture-in-picture layout. It ships as a Windows portable executable and a
  Linux AppImage, with its own application icon and the window title
  "Neo2 Flightpath".
- **New:** Export the look you see: a modal renders the preview as a video,
  the full recording or the In–Out loop segment at a chosen size, written
  through a native save dialog. Exports run as one cancelable job and are
  verified before they replace the chosen file, so a failed or canceled
  export never touches an existing file; "Reveal in folder" and "Open video"
  act on the exported file, and a refused cancel explains itself.
- **New:** Playback and review: speed 1x–4x, a loop region with I/O points
  that auto-engage and wrap on repeat (Esc or Clear to remove), and keyboard
  shortcuts for play/pause, speed, frame stepping, one-second jumps and
  swapping the views. Seeking is frame-exact: End reaches the last frame and
  every step lands exactly where requested.
- **New:** A settings panel (cog button): map style, view, zoom/zoom-out,
  intro/outro seconds and HUD chips mirror the CLI options and restyle the
  preview instantly, fetching any missing map tiles on demand. The alt chip
  hides itself when the telemetry has no altitude.
- **New:** Preparation progress on the landing card: a bar that advances one
  step per preparation stage and per warmed map tile, and the status notice
  names the running stage.
- **New:** Errors and progress read as plain sentences with the original
  system text under "Technical details", and the control bar fits the
  1024×600 minimum window.
- **New:** The map trail is drawn with one incremental update in the app and
  the CLI alike; the `--trail` option is removed — drop the `trail` key from
  config files.
- **Fixed:** One rule now counts GPS fixes in every telemetry source: exactly
  (0, 0) is the no-lock placeholder, so near-equator and near-prime-meridian
  coordinates count as fixes again, and fix counts agree between the SRT
  sidecar and camera metadata. Frames after the last GPS fix hold that fix
  instead of jumping back to the flight's start.
- **Fixed:** ffmpeg/ffprobe failures surface their real cause instead of a
  false "no telemetry found", mistyped numbers in config files fail fast
  naming the option instead of being silently coerced, and odd canvas
  dimensions normalize to even.
- **Fixed:** On Windows, output names differing only in case are one file —
  collision suffixing and the overwrite guard agree on it (on Linux and macOS
  they stay two distinct names).
- **Internal:** The app and the headless CLI share one map renderer, and CLI
  output stays frame-exact. Option defaults live in one table, the
  `--out-dir` default is documented as the `out` folder, CLI help names the
  offending flag, and the agent helpers move project statuses past the first
  result page.

## 0.2.0

- **New:** See where render time goes — opt-in OpenTelemetry traces for the
  render pipeline via `OTEL_EXPORTER_OTLP_ENDPOINT` (OTLP/HTTP protobuf);
  nothing is loaded or sent without it.
- **Internal:** Release notes are now curated for users; Dependabot keeps
  `@types/node` on the Node 24 line.

## 0.1.1

- **Internal:** Code base restructuring and README improvements.

## 0.1.0

- **New:** First release — flight-path map overlay videos from DJI drone
  recordings at exactly the source frame rate and frame count, with telemetry
  from the `.SRT` sidecar or the embedded CAM-meta (DVTM) stream; `satellite`
  and `topo` map styles, batch processing, config file support, `--json`
  summaries and `out` as the default output directory.
