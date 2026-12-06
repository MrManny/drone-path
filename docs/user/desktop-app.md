# Desktop app

## Getting the app

Grab the packaged desktop app (Windows NSIS installer or portable exe, Linux AppImage) from [GitHub Releases](https://github.com/MrManny/drone-path/releases), or run `npm run build && npm run app` from a checkout.

## The menu bar

Every command lives in the slim menu bar at the top of the workspace, as in other Windows apps: **File** holds **Open…** (`Ctrl+O`), **Open folder…**, **Export map video…**, **Export telemetry…** and **Exit**; **View** holds **Map appearance…**, **Picture in picture** (`P`), **Live telemetry** and **Settings…**; **Help**, at the right edge, contains **User manual** and **About**. Items that cannot act right now — export, telemetry and Picture in picture without a loaded recording — sit disabled. The whole menu works with the mouse or the [keyboard](keyboard-shortcuts.md#menu-bar), and `Exit` closes the app, stopping a running export only after a confirmation.

## Changing the app language

Open **View → Settings…** and choose a **Language**. **System default** uses your operating system’s preferred language when it is available, with English as the fallback. An explicit selection takes effect immediately and is saved for the next launch. The offline user manual is available in English.

## Loading a recording

Launching the app with no watched folders lands in the [Archive workspace](archive.md) with an empty library: the sidebar invites you to **Add folder…** or **Open file…** for a single recording, and the map pane shows a world map. When watched folders are configured, the app launches into the Archive workspace and runs a background rescan.

To load a single recording, use **Open file…** in the sidebar — **File → Open…** and `Ctrl+O` do the same. The dialog starts in the folder the last recording was opened from. To index a whole folder of recordings, choose **File → Open folder…**.

Picking a drone recording opens the player as soon as the recording is read, its telemetry is loaded and the map is set up — no tile warm-up in between. The map draws the flight trail immediately and loads its tiles on demand, and playback is ready right away. Changing the map style, zoom or view in [Map appearance](#map-appearance) starts loading the tiles for the new view instead.

![Empty archive workspace with the Add folder and Open file call to action](../images/app-empty-workspace.jpg)

*The workspace on first launch: the archive sidebar invites you to add a folder or open a single recording.*

## Reviewing a flight

Opening a recording collapses the Archive sidebar to make more room for the video. Use the header’s **Expand flights pane** or **Collapse flights pane** button to change it during Review. **Back to map** restores the sidebar to its previous state on the Archive map.

The Review header shows the open file name and duration, along with the recording date if the MP4 includes one. Hover over the file name to see the full path.

The review workspace shows the recording and the synchronized flight map at once: the recording fills the preview beside the map pane, which keeps the flight trail, drone position, and live speed and altitude readouts (toggleable via **View → Live telemetry**) and shares the playhead with the recording. Drag the vertical divider between the two panes—or focus it and use `Left`, `Right`, `Home`, or `End`—to resize the map pane while keeping the video preview comfortably visible.

Hover the flight trail on the 2D map to highlight the nearest point with its playback time, and click it to jump the recording there — while paused or playing, in either layout. Where the path crosses itself, the click picks the pass closest in time to the current playhead.

Use **Picture in picture** beside the map’s **2D/3D** switch to toggle between the split view and a corner map overlay. You can also use **View → Picture in picture** or press `P`. Play, pause and scrubbing drive both panes from one timeline, so the map and the recording never drift apart. Every playback control has a [keyboard shortcut](keyboard-shortcuts.md).

The timeline shows altitude and speed when available, alongside labeled shot segments such as takeoff, hover, or orbit. Hover over the timeline to read the time and values at that point, or focus the playback position slider and use the arrow keys to scrub and hear its values with a screen reader. Select a shot segment (click it or press `Enter` while it is focused) to jump to its start. Archive recordings also show a Sharpness lane when they have a saved [sharpness analysis](cli.md#analyze-and-query-sharpness-timelines).

![Recording and synchronized flight map side by side in the review workspace](../images/app-review-split.jpg)

*The review workspace: the recording and the synchronized flight map side by side, with the timeline below.*

![Flight map as a synchronized corner overlay on the recording](../images/app-review-overlay.jpg)

*PiP view: the flight map overlays the recording while both stay on the same frame.*

At the compact 1024×600 minimum window size the same workspace fits into less space, with every control still in reach.

![Review workspace at the compact 1024x600 window size](../images/app-review-compact.jpg)

*The review workspace at the compact 1024×600 window size.*

### 3D flight replay

Choose **3D** on the Review map to see the flight from an aerial angle. The 3D view starts directly in follow camera mode, keeping the camera aimed at the drone as you play or scrub, and switching between **2D** and **3D** preserves playback. Right-drag horizontally to orbit or vertically to tilt, and use the mouse wheel (or `+` / `-`) to zoom while keeping your angle and zoom as the camera tracks the drone.

Review estimates ground-relative 3D altitude automatically from the recording's telemetry, placing the first usable GPS position near ground level and applying relative altitude changes from there as the drone crosses the terrain. Real clearance over terrain can differ from the display.

3D needs an internet connection and WebGL. Terrain comes from [Mapterhorn](https://mapterhorn.com/attribution/) and satellite imagery from [EOxCloudless 2016, CC BY 4.0](https://cloudless.eox.at/documentation/license). Coverage is global within about 85° north and south, with detail varying by location. The satellite mosaic has about 10 m resolution, so close-up views of short flights can look soft. Review keeps the 2D map available if 3D fails to load.

**Buildings** is off by default. On a cache miss, turning it on shares the approximate flight area, with up to 500 m of padding, to look up OpenStreetMap footprints. Providers are tried in order until one returns a usable result. The order is [FOSSGIS](https://overpass-api.de/), [Private.coffee](https://overpass.private.coffee/#privacy-policy), then [VK Maps in Russia](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances). The request contains the search bounds and contains no recording audio or video. Review reuses up to eight successful lookups from its local cache for 24 hours. Wide flight areas and provider failures show a message and leave the replay usable. Choose **Buildings** again to retry an unavailable lookup.

Building heights use the OpenStreetMap height when available, an estimate of 3 m per floor when only the floor count is known, or a 6 m default. Review uses the mapped façade color when available and a neutral color otherwise. Buildings can show gabled, hipped, pyramidal, and skillion roofs where OpenStreetMap supplies the shape and the footprint can support it. Other buildings have flat roofs.

![3D flight replay over a town with OpenStreetMap building footprints](../images/app-review-3d.jpg)

*The 3D replay with **Buildings** enabled: terrain imagery and the flight trail draped over real elevation, with OpenStreetMap building footprints.*

## Export

The **Export map video…** item in the File menu is the export entry point; it stays disabled until a recording is loaded. The dialog opens with an **Output preview** beside the form: the preview shows the exact map output — the very scene the export captures, planned at the output size — and states the rule under the frame: *Export captures the map, not the source recording.*

The form sets *Output and encoding*: the output size and the encoding — codec (H.264 or H.265), quality (*Near-lossless* down to *Low*) and encoding preset (*Balanced* or *Faster*). Width and height must each be at least 64 px. **Start export** stays disabled until you correct any invalid dimension.

Press **Start export**, pick the destination file, and follow the progress beside the preview until the done state names the exported file. The app remembers the encoding choices between launches like the look settings, and the output size while the recording is open.

Exporting renders the map in a system browser, so Google Chrome or Microsoft Edge must be installed (see [Requirements](getting-started.md#requirements)).

![The export dialog with the output preview beside the export form](../images/app-export-form.jpg)

*The Export map video dialog: the output preview shows the exact map output beside the export form.*

![Export running with progress beside the frozen output preview](../images/app-export-running.jpg)

*An export running: the preview freezes on the request while progress reports beside it.*

![Export done naming the exported file](../images/app-export-done.jpg)

*Export done: the summary and the output path name the exported file.*

At the compact 1024×600 minimum window size the preview shrinks and the form stays in reach.

![Export dialog at the compact 1024x600 window size](../images/app-export-compact.jpg)

*The Export map video dialog at the compact 1024×600 window size.*

## Exporting telemetry

The **Export telemetry…** item in the File menu writes the same per-frame telemetry document as the CLI's `--track-out <file>.json`, straight from the loaded recording and without producing a video. One record per source frame covers the time, position, altitude, body and gimbal attitude, heading and camera exposure across the full recording.

Choosing it opens the native save dialog, which suggests `<recording>.telemetry.json` in the export folder; cancelling it starts nothing and leaves the workspace untouched. On confirm a compact dialog reports the export and then names the kept file, with **Reveal in folder** opening its folder.

The save dialog offers the same five formats as the CLI's `--track-out`: a GPX track (`.gpx`), a GeoJSON track (`.geojson`), a KML or KMZ track (`.kml`, `.kmz`), and the telemetry document (`.json`). The file name picks the format — the typed extension decides what is written, and the suggested `.telemetry.json` name keeps the document the default for a bare name. The track formats carry the flight path itself: vertices at decoded GPS fixes, gaps breaking the line into segments, absolute/GPS altitude in meters above mean sea level, and times only where a recording carries trustworthy UTC (today none does, so a KML track is a plain line per segment). The full field policy lives in [CLI usage](cli.md#flight-track-export).

Every format exports the full recording, so for the same recording the app and the CLI write byte-identical files (see [CLI usage](cli.md)).

## Map appearance

The **View → Map appearance…** menu item opens the *Map appearance* dialog (it is available with or without a recording, since the look applies to future exports). The dialog is built around a **live preview** of the export frame (16:9) on the left: the real recording when one is loaded, a bundled example flight otherwise, with that state named above the frame. Every change shows in the preview at once, applies to the map and future exports, and persists between launches.

The settings on the right are grouped:

- **Map look** — the map style as two thumbnail tiles (Satellite, Topographic), and the trail color as a swatch row: *Style default* keeps the map style's own trail color; Coral, White and Black pin one of those; **Custom…** reveals a hex field for any RGB or RGBA color like `#e63946` or `#e63946cc`.
- **Camera** — *Overview* shows the whole track at once; *Follow* keeps the drone centered with the map sliding under it. **Auto-fit zoom** frames the flight path automatically: while it is on, the zoom level slider is disabled and shows the level auto-fit resolves to (like *auto-fit → 13*); turning it off pins that level, and the slider sets any whole level from 2 to 19. **Frame padding** pulls the auto-fit camera back that many levels.
- **On-frame readouts** — the Heading, Altitude, and Speed controls for exported videos. The preview abbreviates these as HDG, ALT, and SPD. Clicking a chip here or over the preview toggles it, and both stay in sync; a turned-off chip shows a dimmed **--**. Altitude and speed are off by default for exports (Review's live map-strip readouts are controlled separately via **View → Live telemetry**), and the Altitude chip stays off with a text notice when the recording's telemetry has no altitude.

Exports use the selected camera mode throughout the recording. Previously saved opening and closing zoom durations are discarded when preferences are next saved.

**Restore defaults** resets the map look settings to their defaults. Use **Done**, **Close**, or `Esc` to dismiss the dialog. The dialog is modal, so the [player shortcuts](keyboard-shortcuts.md) pause while it is open and keystrokes in a field never reach the player.

Below the flight map sits a compact footer strip. Live **Speed** and **Altitude** readouts appear inline (`Speed: … m/s · Altitude: … m`) by default whenever the recording has valid samples at the current frame, independent of the export **On-frame readouts** in [Map appearance](#map-appearance), beside a gear button that opens **Map appearance**. Use **View → Live telemetry** to hide or show these readouts (the choice persists between launches). Unavailable readouts are omitted instead of showing `--`, and when **Live telemetry** is off or neither sample is available, the telemetry row and gear button stay hidden (in 3D with no active readouts, the strip hides completely). In 2D split view, the bare `−` and `+` buttons around the zoom level remain in the strip and step one zoom level, showing the pinned level or *auto-fit* while automatic framing is on. Every step pins that level as the zoom level (the *Zoom level* slider in [Map appearance](#map-appearance)), so the stepper, the slider and the export all show exactly that zoom level, and switching **Auto-fit zoom** back on restores automatic framing. Zooming clamps at the map's usable levels (2 to 19); at either end the matching button dims and says why, and a refused step shows a message beside the readout and is announced. The `+` / `-` [keyboard shortcuts](keyboard-shortcuts.md) step the 2D zoom in split and PiP layouts. The 2D PiP overlay keeps the zoom readout, refused-step announcements, and any active inline telemetry. In 3D, the shortcuts adjust the current replay camera without changing the saved 2D zoom.

![The compact readout strip below the flight map: Speed and Altitude readouts beside the zoom stepper](../images/app-map-strip.jpg)

*The compact strip below the flight map: labeled readouts beside the bare zoom stepper.*

Every change applies at once to the preview and the next export. The app remembers these settings between launches: the next launch starts with the last-used look, and a fresh install — or settings the app cannot read — starts at the defaults. Opening a recording resets the zoom to auto-fit regardless of what was remembered.

![The Map appearance dialog: live export-frame preview beside the grouped map look, camera and readout settings](../images/app-review-map-appearance.jpg)

*The Map appearance dialog: the live preview on the left, the grouped settings on the right.*

## Updates

Packaged builds update themselves: when a newer [release](https://github.com/MrManny/drone-path/releases) exists, the app downloads it in the background and asks once whether to **Restart now**. Choose **Later** to keep working and install the update when you quit. Should the restart fail, the dialog says so and the update still installs when you quit.

## Help

**Help → User manual** opens the manual inside the app. It is bundled with the app, so it works offline.

**Help → About** opens a small dialog with the app's identity: the *drone / path* lockup, the installed version below it, the MIT license line, and links to the official website and project repository. Both links open in your default browser. The version reads `MAJOR.MINOR.PATCH` in a release build (like `0.8.1`) and adds `+` with the short commit (like `0.8.1+cb40df32`) in every other build, so a support answer names the exact build; release builds never carry the commit suffix.

## Notes

- Video export needs Google Chrome or Microsoft Edge on the system; with neither installed, `npx playwright install chromium` works too (see [Requirements](getting-started.md#requirements)). ffmpeg and ffprobe are bundled — a config file's `ffmpeg`/`ffprobe` keys work like the CLI's flags, and `PATH` remains a fallback.
- Map tiles need internet on the first run and are cached like CLI tiles (see [Tiles and attribution](tiles-and-attribution.md)).
- One recording at a time — batch rendering stays a CLI concern.
