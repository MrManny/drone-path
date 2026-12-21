# Core user journeys

End-to-end Desktop journeys mapped onto Drone Path's 3-mode architecture (Atlas, Player, Share & Connect) and intrinsic Core, Archive, Engine, CLI, and MCP capabilities.

## 1. Ingest, organize & browse at scale (`Atlas`)

- **Trigger:** Pilot drops a folder or opens the persistent Folders popover to add or rescan drives across a 100–500+ video library.
- **Flow:**
  1. Incremental scan runs in a slim non-blocking strip reporting `OK` and `No GPS` counts (plus an expandable `Errors` badge only when `> 0`), skipping generated `*_map.mp4` overlays.
  2. Recordings group into compact 2-line Flight rows (expandable to individual clips) with Sort, Filter, dismissible tag chips, `All` / `Online` / `Offline`, and `Sync with map` viewport filtering.
  3. Pilots name or rename flights inline (`✎` / `⋯`) and edit tags; names persist across rescans and offline drives.

## 2. Find that shot of a landmark (`Atlas → Player`)

- **Trigger:** Editor wants a smooth, well-centered shot of a landmark without scrubbing dozens of clips.
- **Flow:**
  1. Click an empty map point to drop a coordinate pin and switch the rail to Landmark Shots, drawing DVTM camera view cones over the map.
  2. Sort continuous passes by Centered, Smoothest, or Longest. Online cards show keyframe thumbnails with a tiny timestamp chip in the bottom-right corner (`00:30`); offline cards show an offline placeholder.
  3. If `.SRT`-only clips pass nearby without gimbal orientation, show a proximity fallback banner (`Show nearby clips`).
  4. Click an online pass to open Player directly at that timestamp.

## 3. Cull shots, check sharpness & export NLE markers (`Player · Shots & Markers`)

- **Trigger:** Filmmaker preps raw flight footage for DaVinci Resolve or Final Cut Pro.
- **Flow:**
  1. Open a flight in the unified Player (`Side-by-Side`, `PiP`, or `Off` map layout) and switch between its clips via the breadcrumb Flight Clip Switcher.
  2. Scrub across the continuous scrubber and unified vertical playhead spanning kinematic shot lanes (shot-type icons plus labels that hide cleanly on narrow segments) and an opt-in sharpness curve (inline progress and Cancel).
  3. Grab hero stills (Save Still Frame; transport has no In/Out controls), select winning shots in Shots & Markers, and export DaVinci Resolve `.csv` or Final Cut Pro `.fcpxml` markers (also usable in Offline Metadata Mode when a drive is disconnected).

## 4. Style & render map overlay videos (`Player · Map Studio`)

- **Trigger:** Creator wants a synchronized flight-path map video with HUD telemetry.
- **Flow:**
  1. Switch the Player's right-hand inspector to Map Studio while keeping the video and synchronized map preview visible.
  2. Adjust Basemap (`Satellite` / `Topo`), Camera (`Follow` / `Overview`), zoom, trail color, and HUD chips (`Heading`, `Altitude`, `Speed`) with live preview updates, or pick a saved preset.
  3. Choose Size, Quality/Codec, Output folder, and an optional sidecar flight track (`.gpx`, `.kml`, `.kmz`, `.geojson`), then render a single clip or whole flight through the cancelable inline queue.

## 5. Share privacy-redacted tracks & connect AI assistants (`Share & Connect`)

- **Trigger:** Pilot shares trip tracks publicly without exposing home takeoff coordinates, or connects Claude Desktop, Cursor, or Codex to their local archive.
- **Flow:**
  1. **Export Combined Tracks:** Pick a Scope (`All`, `Current Atlas filter`, `By tag`, `Selected flights`), adjust Hide Takeoff & Landing Zones (`0–250 m`) with live redaction halos on the map, and export `.gpx`, `.geojson`, `.kml`, or `.kmz` (with standalone `.html` map as a compact secondary option).
  2. **Connect AI Assistants:** Manage Allowed Folders and copy the setup snippet from JSON Config (Claude, Cursor & others) or Codex, powered by Drone Path's bundled offline Desktop MCP launcher emitting all Allowed Folders.
