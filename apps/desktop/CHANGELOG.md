# drone-path-desktop

## 3.0.0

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

No changes in this release.

## 2.8.0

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
- **Updated:** Export map videos without Chrome or Edge.
- **Updated:** Atlas caches smaller photo thumbnails and reuses track data
  when filtering by map view.

## 2.7.1

- **Fixed:** Connect AI Assistants fetches the real launcher from the app when
  a folder is allowed before the assistant configuration loads, instead of
  falling back to a `drone-path` command that may not be on `PATH`.
- **Updated:** Format Player telemetry distance and maximum altitude like
  Atlas: localized units, one decimal for kilometers, and `--` when a value is
  missing.

## 2.7.0

- **Updated:** Simplify Atlas flight rows to a **⋯** actions menu (**Edit
  Tags**, **Rename Flight**, and **Clear Name** for named flights) and an
  **Open** icon button, with right-click opening the same menu.
- **Updated:** Retire the Japanese (`ja`) and French (`fr`) Desktop UI and user
  manual translations; English (`en`), German (`de`), and Spanish (`es`) remain
  supported, and saved `ja` or `fr` preferences fall back cleanly to a
  supported system language or English.

## 2.6.1

- **New:** Click directly on the drone video in Player to pause and resume
  playback.
- **New:** Enter fullscreen playback in Player via the transport bar toggle or
  `F11` (`Esc` to exit), with live footage telemetry and an auto-hiding bottom
  control bar.
- **Fixed:** Close the cached archive SQLite handle cleanly on Desktop shutdown.

## 2.6.0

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
- **Fixed:** Credit Esri World Imagery to "Esri, Vantor, Earthstar Geographics,
  and the GIS User Community" (formerly Maxar) in Desktop map credits and
  rendered map videos.
- **Updated:** Give **Open…**, **Export telemetry…**, and **Map appearance…**
  distinct menu icons, rename the Archive export overlay option to **Include
  camera view**, and align Spanish, Japanese, and French export wording.

## 2.5.0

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

- **Fixed:** Download the Windows installer, Windows portable app, and Linux
  AppImage, and receive auto-updates; these failed to attach to the 2.0.0
  release.
- **Internal:** Remove unused code. No functional changes from 2.0.0.

## 2.0.0

- **Breaking:** Remove timeline in/out controls, loop playback, export ranges,
  the playback speed selector, and the `1`–`4` and `I`/`O` shortcuts. Playback
  is always at 1×, and exports always cover the full recording.
- **Breaking:** Remove automatic opening and closing zoom from previews and
  exports.
- **New:** Open recordings in a unified archive-first explorer with a
  persistent collapsible flights sidepane, cold-start onboarding, in-place
  playback, and a Back to map control.
- **New:** Inspect flights in 3D Review over satellite imagery and terrain with
  adjustable Overview and Follow cameras, ground-relative altitude, and an
  opt-in OpenStreetMap Buildings overlay with supported roof shapes.
- **New:** Filter archive flights by duration, GPS availability, date range,
  recording location or folder, and current map view; synchronized search and
  filters can be cleared together.
- **New:** Show filenames, recording dates, whole-flight duration and distance,
  and GPS status on flight cards. Hover a card to highlight its track or start
  on the map.
- **New:** Export overlay videos and flight tracks directly from the archive
  explorer, with progress in the export dialog.
- **New:** Preserve the archive map viewport, detail state, filters, selection,
  and point-search context when opening or switching recordings.
- **New:** Resize the split-view map pane by pointer or keyboard, and use the
  compact inline telemetry row and streamlined 3D replay overlay.
- **Fixed:** Keep archive scanning, filtering, map fitting, point search,
  export completion, keyboard focus, terminology, button casing, and French
  copy consistent and responsive.
- **Fixed:** Keep large archive libraries smooth while panning and zooming, draw
  unselected tracks neutrally, try fallback Overpass providers for buildings,
  and date flights by the same start time used for filtering.
- **Internal:** Corrected the desktop acceptance driver's filter-rail setup; no
  product behavior changed.

## 1.2.1

- **New:** Browse Archive flights in date groups with thumbnail cards, sort
  newest or oldest first, and search by recording filename.
- **New:** “What filmed here?” now prompts you to select a map point and
  shows a Cancel button while point selection is active. Watched-folder
  controls and missing-clip cleanup moved into the Folders dialog.

## 1.2.0

- **New:** Browse your recording library in the new multi-clip Archive
  workspace with watched folders, a Canvas-rendered multi-flight map (showing
  higher-detail flight tracks when zoomed in), "What filmed here?"
  point-in-view clip search, kinematic and date/distance filtering, lazy
  poster thumbnails, offline drive support with safe pruning, and combined
  GPX, GeoJSON, KML, KMZ, and HTML map exports.

## 1.1.1

- **New:** Open the official Drone Path website from Help → About.

## 1.1.0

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

- **Fixed:** Desktop modal dialogs keep `Tab` focus trapped reliably, timeline
  loop dragging clamps to live bounds without leaking listeners or map timers,
  window close guards no longer deadlock after an export finishes, canceled
  exports never overwrite finished files, and updater restart failures and
  duplicate save-picker triggers are handled cleanly.
- **Internal:** Updated `drone-path-core` and `drone-path-engine` to `1.0.0`.
