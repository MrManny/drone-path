# drone-path-desktop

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
