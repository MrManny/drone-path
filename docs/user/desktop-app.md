# Desktop app

## Getting the app

Download the Windows installer or portable executable, or the Linux AppImage, from [GitHub Releases](https://github.com/MrManny/drone-path/releases). To run from a checkout, use `npm run build && npm run app`.

## The menu bar

| Menu | Commands |
| --- | --- |
| **File** | **Open…** (`Ctrl+O`), **Open folder…**, **Export map video…**, **Export telemetry…**, **Exit** |
| **View** | **Map layout**, **Map appearance…**, **Live telemetry**, **App settings…** |
| **Help** | **User manual**, **About** |

Both export commands and the three map modes require an open recording with GPS. **Exit** asks for confirmation if an export is running. See [menu keyboard shortcuts](keyboard-shortcuts.md#menu-bar).

## Changing the app language

Choose a **Language** in **View → App settings…**. The change takes effect immediately and is saved. **System default** uses your operating system’s preferred language if supported, or English otherwise. The offline manual is in English.

## Loading a recording

The app opens in the [Archive workspace](archive.md) and rescans any watched folders in the background.

- **Review one recording:** Choose **Open file…** in the sidebar, **File → Open…**, or press `Ctrl+O`. The dialog starts in the last recording’s folder if it is still available.
- **Build a library:** Choose **Add folder…** in the empty sidebar or **File → Open folder…** to index a folder of recordings.

![Empty archive workspace with the Add folder and Open file call to action](../images/app-empty-workspace.jpg)

## Reviewing a flight

Review plays the recording and moves the drone along its flight trail on the same timeline. The Archive sidebar collapses when you open a recording. Use **Expand flights pane** or **Collapse flights pane** to show or hide the sidebar while Review stays open.

### Choose a layout

Choose **View → Map layout** to see or change the current layout. Your selection carries across recordings until you close the app.

- **Beside video** places the map beside the video. Resize the map by dragging the divider or focusing it and pressing `Left`, `Right`, `Home`, or `End`.
- **Picture-in-picture** places the map over the video. Drag the move handle to reposition it, drag any edge or corner to resize it, or choose **Reset PiP layout** to restore its default position and size.
- **Hidden** hides the map.

In both layouts, the toolbar below the map contains **2D/3D** and **Camera view**. In 2D, use **−** and **+** to zoom one level at a time. The scale bar shows the distance on the map.

With **View → Live telemetry → On map**, Heading, Altitude, and Speed appear below the toolbar. A dash marks a missing reading. The row disappears when all three readings are unavailable or live telemetry is off.

In both layouts, map provider credits and the **Map credits** button sit in the playback bar below the video so they never cover the map. Choose **Map credits** to open a popover with full layer credits and links for the active 2D or 3D layers.

![Recording and synchronized flight map side by side in the review workspace](../images/app-review-split.jpg)

![Flight map as a synchronized corner overlay on the recording](../images/app-review-overlay.jpg)

### Find a moment in the recording

- **By location:** On the 2D map, hover over the trail for the playback time or click to jump there. At a crossing, the app picks the pass closest in time to the playhead. This works in either layout, paused or playing.
- **By maneuver:** Hover over or focus a labeled shot segment to inspect its time range, motion type, smoothness, and exposure stability; click it or press `Enter` to jump to its start.
- **By telemetry:** Hover over the timeline for time, speed, and altitude when available. For keyboard scrubbing and screen-reader readouts, focus the playback position slider and use the arrow keys. Archive recordings with saved [sharpness analysis](cli.md#analyze-and-query-sharpness-timelines) also show a **Sharpness** lane. When opened from a **What filmed here?** search, a **Distance from frame center** lane plots the target point's framing distance across the recording (leaving gaps where projection is unavailable or outside the frame) and shows the estimated 2D position and distance on hover or keyboard focus, aligned with the playhead, zoom, scrolling, and **Sharpness**.

Use **Zoom in** or hold `Ctrl` and scroll over the timeline for a closer look. Horizontal scrolling or `Shift` and scrolling pans the visible time range while playback continues from its current position. Choose **Fit to recording** to show the full timeline again.

See all [playback shortcuts](keyboard-shortcuts.md).

The app estimates maneuvers from telemetry:

| Maneuver | What it usually looks like |
| --- | --- |
| **Takeoff** | The drone climbs quickly near the start of the recording. |
| **Landing** | The drone descends quickly near the end of the recording. |
| **Hover** | The drone barely moves, with little change in height or camera tilt. |
| **Gimbal reveal** | The camera tilts up or down while the drone isn't speeding up or slowing down sharply. |
| **Orbit** | The drone moves while turning at a moderate rate. |
| **Smooth glide** | The drone moves with little change in speed, direction, or height. |
| **Reposition** | The movement doesn't match any of the other patterns. |

### Camera view

Turn on **Camera view** (the camera icon beside the **2D/3D** switch, off by default) to see where the camera was pointing on the 2D or 3D Review map in split view or picture-in-picture. The pressed button shows when the overlay is enabled. Hover over it for estimation details. Your choice stays on for the current session as you switch clips or toggle between **2D** and **3D**.

![Review shows the estimated camera footprint in blue on the 2D map beside the synchronized footage](../images/app-review-camera-view.jpg)

> **Camera view is an estimate.** The 2D ground footprint assumes flat ground at takeoff elevation and a typical wide-angle lens (75° × 50° FOV), so terrain slope, zoom lenses, and sensor crops shift the real coverage.

| Camera information | 2D map | 3D replay | When it appears |
| --- | --- | --- | --- |
| **Estimated camera view** | Ground footprint polygon and dashed sightline | Dashed sightline and open corner marks anchored to the drone (bearing and tilt) | Embedded gimbal telemetry has yaw, pitch, and a fresh GPS fix (2D also needs downward pitch and relative altitude). |
| **Direction only (estimate)** | Dashed sightline and direction arrow | Level dashed sightline and open corner marks (bearing only) | Gimbal yaw and GPS are available, but 2D cannot project a ground footprint (near-horizon/upward pitch or missing altitude) or 3D lacks gimbal pitch. |
| **Camera view unavailable** | Overlay hidden | Cue hidden | The recording lacks gimbal yaw (such as `.SRT`-only clips) or hits a GPS or gimbal telemetry gap longer than 3 seconds. |

When using [Archive point search](archive.md#point-in-view-search-what-filmed-here), hovering over or focusing a shot highlights its matching track section on the Archive map (and hovering or focusing a **Camera view** recording previews its estimated ground footprint) while keeping the searched point pin visible and leaving the map viewport unchanged—including cached data for offline recordings. Opening an online shot jumps Review paused to the start of that pass, highlights the pass range on a zoomed timeline with surrounding context, marks the searched spot with a reference pin on the 2D map, and keeps your current **Camera view** toggle state.

### 3D flight replay

Choose **3D** to see how the flight relates to the terrain. The camera follows the drone as you play or scrub. Right-drag horizontally to orbit or vertically to tilt; use the mouse wheel or `+` / `-` to zoom. Switching between **2D** and **3D** preserves playback and the **Camera view** toggle; when **Camera view** is on, the direction cue stays anchored to the drone as you orbit.

> **Altitude is an estimate.** Replay starts near ground level at the first usable GPS position, then applies relative altitude changes from the telemetry. Don’t use it to measure terrain clearance.

3D needs internet access and WebGL2. If it fails to load, the 2D map stays available. Terrain is from [Mapterhorn](https://mapterhorn.com/attribution/) and imagery from [EOxCloudless 2016, CC BY 4.0](https://cloudless.eox.at/documentation/license). Coverage extends to about 85° north and south. The roughly 10 m imagery can look soft when zoomed in.

#### Buildings & trees

Turn on **Buildings & trees** (off by default) to see the flight in relation to nearby structures, trees, and forests. Map data comes from [OpenStreetMap](https://www.openstreetmap.org/copyright). When a building height isn't mapped, the app estimates 3 m per floor or uses 6 m if the floor count is unknown; untagged trees and forests use varied natural heights.

- **Privacy:** If there’s no cached result, the lookup sends the flight area’s bounds (with up to 500 m of padding), not the recording’s audio or video. The app tries [FOSSGIS](https://overpass-api.de/), [Private.coffee](https://overpass.private.coffee/#privacy-policy), then [VK Maps in Russia](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances).
- **Availability:** The app caches up to eight successful lookups for 24 hours. If the area is too large or a lookup fails, replay stays usable without buildings or trees. Choose **Buildings & trees** again to retry an unavailable lookup.

![3D flight replay with extruded buildings and clusters of trees beside the drone footage](../images/app-review-3d.jpg)

## Export

> **Use the map as an overlay.** Export captures the map, not the source recording. Add the map video as a separate layer over the original footage in your video editor.

1. With a recording open, choose **File → Export map video…**. Check the **Output preview** to see the map framed at the output size.
2. Set width and height (at least 64 px each), codec (H.264 or H.265), quality, and encoding preset (**Balanced** or **Faster**). **Start export** is disabled if either dimension is invalid.
3. Choose **Start export** and pick the destination. The dialog shows progress and names the file when export finishes.

Rendering requires Chrome, Edge, or Playwright Chromium; see [Requirements](getting-started.md#requirements).

![The export dialog with the output preview beside the export form](../images/app-export-form.jpg)

## Exporting telemetry

Choose **File → Export telemetry…** to save flight data without rendering video. Depending on what the drone recorded, telemetry can show where it flew, how high it was, which way the drone and camera were pointing, and camera settings such as shutter speed.

The save dialog suggests `<recording>.telemetry.json` in the export folder. The file extension selects the format; a name with no extension defaults to telemetry JSON. Once saved, choose **Reveal in folder** to locate the file. If the export fails, choose **Try again** to pick a location and save again.

| Use it to… | Choose |
| --- | --- |
| Analyze telemetry frame by frame | `.json`: one record per frame in the full recording |
| Import the flight path into a mapping tool | `.gpx` (GPX), `.geojson` (GeoJSON), or `.kml` / `.kmz` (KML / KMZ) |

Track formats use decoded GPS fixes, break the line at telemetry gaps, and report available GPS altitude in meters above mean sea level. They only include timestamps when the source has trustworthy UTC; current sources don’t, so KML shows lines rather than timed tracks. The files match the CLI’s [`--track-out` formats](cli.md#flight-track-export).

## Map appearance

Open **View → Map appearance…** for a live 16:9 preview of the export frame. It uses the open recording or a bundled example flight. Changes apply immediately and are remembered between launches.

- **Map look:** Choose **Satellite** or **Topographic**. Keep the style’s default trail color, pick a swatch, or choose **Custom…** and enter a hex color such as `#e63946` or `#e63946cc`.
- **Camera:** Use **Overview** to keep the whole route in view, or **Follow** to keep the drone centered as it moves. **Auto-fit zoom** picks a zoom level for the flight path. Increase **Frame padding** to zoom out and show more surroundings, or turn off auto-fit to pin the current level and adjust it from 2 to 19.
- **On-frame readouts:** Toggle **Heading**, **Altitude**, and **Speed** for export using the controls or their preview chips (**HDG**, **ALT**, **SPD**). When **Heading** is on, choose **Arrow** (default) or **Degrees** (such as `135°`) for the heading readout in both preview and export. Altitude and speed are off by default; altitude stays off if the recording has no altitude data.

Use **Restore defaults** to reset the settings. Close with **Done**, **Close**, or `Esc`. Playback shortcuts are paused while the dialog is open.

![The Map appearance dialog: live export-frame preview beside the grouped map look, camera and readout settings](../images/app-review-map-appearance.jpg)

### Live telemetry and zoom

- **Readouts:** **View → Live telemetry** shows or hides Review’s live **Speed** and **Altitude** independently of export readouts. It’s on by default, and the app remembers your choice. Only values available at the current frame appear.
- **Speed:** Review and the export HUD show the same GPS-based horizontal speed to one decimal place in meters per second. The readout updates about five times per second of video. Pausing or scrubbing shows the readout for the selected frame immediately.
- **2D zoom:** Use the `−` and `+` buttons in split view or the `-` and `+` keys in either layout. Each step pins that zoom for both Review and export. To frame automatically again, turn **Auto-fit zoom** back on. Opening a recording also resets zoom to auto-fit.
- **3D zoom:** The `-` and `+` keys adjust the replay camera without changing the 2D or export zoom.

![Live speed and altitude readouts beside the 2D zoom controls](../images/app-map-strip.jpg)

## Updates

The installed Windows app and Linux AppImage download [updates](https://github.com/MrManny/drone-path/releases) in the background. When a download finishes, the orange **Update ready** button appears beside **Help** in Archive and Review. Select it to open the Update dialog, then choose **Restart now** to install the update or **Later** to keep working. You can reopen the dialog from the same button. The update also installs when you quit normally, including after a failed restart. Download new versions of the Windows portable executable from GitHub Releases.

## Help

- **Help → User manual** opens this manual offline.
- **Help → About** shows the installed version, MIT license, and links to the website and repository.

Found a bug or have a feature idea? Tell us what happened or what you'd like to do in the [GitHub issue tracker](https://github.com/MrManny/drone-path/issues).

## Notes

- The app bundles ffmpeg and ffprobe. Override them with the config file’s `ffmpeg` and `ffprobe` keys; `PATH` is a fallback.
- Map tiles are downloaded as needed and cached. See [Tiles and attribution](tiles-and-attribution.md).
- One recording at a time — use the CLI for batch rendering.
