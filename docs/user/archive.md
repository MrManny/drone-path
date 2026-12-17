# Archive workspace

The Archive workspace lets you index folders of DJI drone recordings, browse inferred flights on a single map, search for clips that flew near or filmed a spot, filter by flight duration and GPS availability, and export combined tracks or interactive maps.

## Adding, rescanning, and removing watched folders

Launching the app always opens the archive-first workspace. When no watched folders are configured yet, the empty sidebar offers **Add folder…** and **Open file…**. To start an archive, choose **Add folder…** or **File → Open folder…** from the [menu bar](desktop-app.md#the-menu-bar), then pick a folder containing your drone recordings.

The app remembers the folder and scans it recursively in the background. When watched folders already exist at launch, the app opens the archive workspace and runs a background rescan.

Click **Folders** above the Archive list (or open **View → App settings…**) to manage the watched folders, or use the quick **Rescan** button beside **Folders** to refresh in place:

- **Add folder…** adds another watched folder and scans it.
- **Rescan** re-indexes all watched folders. It reuses unchanged recordings and `.SRT` sidecars, retries previously failed clips, and refreshes clip availability.
- While a scan runs, **Cancel scan** in the inline scan status or the **Folders** dialog stops it and keeps clips that are already indexed.
- **Remove** stops watching a folder and deletes its records from the archive index. Your video files stay on disk.

The Archive sidebar shows live scan progress in place, and the index uses the same per-user SQLite database as `drone-path archive` (see [Spatial archive](cli.md#spatial-archive)).

## Browsing and searching flights

The sidebar groups thumbnail cards by the date each flight started (UTC). Flights without a recording date appear under **Undated**. Use **Oldest first** or **Newest first** above the list to change the order.

Type part of a filename or tag in **Search filenames or tags** to narrow both the sidebar flight list and the paths displayed on the Archive map. Search ignores case and works alongside **Filters**. A flight appears if one or more of its clips match. Expand the card to see which clips matched. Exports use the active Archive filters.

As you type, the search box suggests up to eight tags with recording counts. Tags that start with your text come first, followed by tags that contain it. Filename search keeps working while the suggestions are open.

Click a suggestion to turn it into a tag filter and clear the search text. With the keyboard, use **Up** or **Down** to highlight a suggestion, **Enter** to pick it, and **Esc** to close the suggestions without clearing the text.

![Archive search suggesting Harbor, Harbor approach, and Old harbor with recording counts](../images/app-archive-tag-suggestions.jpg)

A single-clip card opens the recording in Review. Expand a multi-clip card to open its individual clips or reveal them in your file manager. Offline clips stay visible with opening disabled. When you select a track on the map, Archive expands its flight and scrolls to the clip if the flight is visible in the sidebar.

Rest the pointer on a flight card or an expanded recording row, or use the keyboard to focus it, to preview eight stills from the clip. Move away or leave the focused item to return to the static thumbnail. Offline recordings can play previews that were already cached; the system's reduced-motion setting keeps thumbnails static.

![Archive sidebar with dated thumbnail cards beside the satellite map](../images/app-archive-workspace.jpg)

## Recording tags

Tags are freeform labels for indexed recordings. Select the tag icon on a recording card
to open its editor. For a flight with multiple recordings, expand the card first. Type in
**Add a tag** to see the same suggestions as in Archive search. Pick a suggestion, or
press **Enter** without highlighting a suggestion to add what you typed (separate multiple
tags with commas). Use the **×** next to a tag in the editor to remove it.

![The Add a tag field suggests Harbor approach in the tag editor](../images/app-archive-tag-editor.jpg)

Flight cards show tags from their recordings. Click a chip to find recordings with that
exact tag. Pick more tags from the search suggestions or flight cards to require every
active tag on the same recording. You can still search by filename or tag without clearing
the active chips. Click a chip below the search box to remove just that filter.
Tags stay on one line by default. Use **+N more** to reveal the remaining tags
and **Show less** to return to one line.

![The Harbor and Evening filter chips leave only the recording with both tags](../images/app-archive-tag-filters.jpg)

The sidebar, [CLI tag commands](cli.md#tag-recordings), and [MCP tag tools](cli.md#mcp-server)
use the same archive database. Changes made in the CLI or MCP appear automatically in the
sidebar. Tagging changes the archive index, not the video file.

Separate multiple tags with commas. Surrounding whitespace is trimmed from each tag.
Each tag must contain 1–64 Unicode code points and only printable characters. Spaces
inside a tag are allowed, but tabs and line breaks are rejected. A comma with nothing
after it also counts as an empty tag, so `Castle,` (a trailing comma) and `Castle,,Ruins`
(two commas in a row) are rejected rather than silently trimmed. The archive preserves the spelling you first add; matching uses Unicode
lowercase and treats canonically equivalent spellings alike.

Tags are attached to a recording's filename and file size, not its folder or drive.
They survive rescanning a moved recording, even if the old archive entry was removed.
Renaming the file breaks that association; two recordings with the same filename and file size share tags.

## Opening recordings from Archive

- Clicking any online recording in the clip list, clicking **Open in Review** on the map readout, or picking a match from **What filmed here?** opens that recording in the review player at auto-fit zoom.
- Opening another recording replaces the player without losing the archive context.

## Browsing the multi-flight map

The right-hand pane displays all matching GPS tracks on a Canvas-rendered map in a neutral tone, highlighting on hover and selection. While basemap tiles load, a quiet `Preparing map…` indicator appears near the top of the map:

- **Clustering:** At wider zoom levels (`zoom` 11 and below), nearby clips group into numbered coral clusters. Hover a cluster to see how many recordings it holds, and click it to zoom in until the individual flight tracks appear.
- **Recording starts:** Small light halo bubbles stay at each recording’s first GPS position after a cluster expands, including for very short tracks. The light ring and dark edge keep them visible against satellite imagery. This is the first recorded position, not necessarily the takeoff location; recordings without a GPS track have no start bubble. Overlapping starts keep a numbered bubble: click to zoom in, or choose a recording when starts coincide or cannot separate at maximum zoom.
- **Find a flight on the map:** Hover a flight card to highlight its visible GPS track. A short track shows a dot at its first visible GPS fix, including over a cluster. Moving off the card clears the highlight. The map stays at its current position and zoom.
- **Selection & readout:** Hovering or clicking a track or its start bubble highlights it and shows its filename, flight number, distance, and duration in the bottom-left readout bar, along with an **Open in Review** button for the selected online clip. Start bubbles also support keyboard focus and activation with `Enter` or `Space`. The selected start has a larger coral center; offline starts have a dashed ring.
- **Map style & navigation:** Switch between **Satellite** and **Topographic** basemaps in the top-left toolbar (shared with [Map appearance](desktop-app.md#map-appearance) in Review). Use **Fit all**, `+`, and `−` at the bottom right to frame all matching tracks or step zoom levels. See [Tiles and attribution](tiles-and-attribution.md) for map sources and tile caching.

![Compact Archive workspace with the map search prompt and Cancel control](../images/app-archive-compact.jpg)

*At the minimum 1024 × 600 window size, the search prompt moves below the top map controls.*

## Point-in-view search ("What filmed here?")

Use point-in-view search to find every recording that flew near a coordinate or pointed its camera at that spot:

1. Click **What filmed here?** at the top right of the map.
2. When **Select a point on the map** appears, click a location. Click **Cancel** to exit search mode.

From the keyboard, press `Enter` on **What filmed here?** to start the search and move focus to the map. Center the spot under the reticle with the arrow keys (`+` / `-` zoom), then press `Enter`. Press `Esc` before searching to exit search mode.

Clicking a flight track also searches that location.

The **What filmed here?** tray docks along the bottom of the map (leaving the Archive sidebar visible) and presents **Recordings** (open first) and **Shots** tabs for the clicked coordinates:

- **Recordings** — recording-level **Camera view** (`0 m`) and **Track** proximity matches (within the zoom-scaled search radius of `50 m` to `500 m`), sorted by closest distance.
- **Shots** — continuous camera-view passes covering the spot, displayed as a horizontal row of thumbnail cards (using the closest-to-center frame when available) with filename, time range, duration, motion type, smoothness, estimated mean distance from frame center, and framing stability in accessible details. Filter by minimum **Min duration**, **Motion**, and **Smoothness**, and sort by **Duration**, **Smoothness**, or **Closest to center**. Shots missing camera projection data (such as older offline records) report **Missing camera data**, and **Offline** shots remain focusable for map preview while explaining why playback is unavailable.

Hover over or focus a shot card to highlight the matching track section on the map without moving the viewport; in **Recordings**, hovering or focusing a **Camera view** match previews its estimated ground footprint. Click any online shot (or activate it from the keyboard) to open its recording in Review paused at the start of that pass, with the pass range highlighted on a zoomed timeline and the reference pin preserved on the map. Press `Esc` or click **Close** to close the tray.

![Point-in-view search with the Recordings at this spot popover over the satellite map](../images/app-archive-point-search.jpg)

*Point-in-view search: **What filmed here?** shows ranked **Shots** and **Recordings** matches for the clicked spot in the bottom tray.*

## Filtering recordings

Click **Filters** above the recording list to expand or collapse the controls. The controls stay visible as you scroll through flights, the button displays the active filter count, and matching flights stay synchronized between the sidebar list and the Archive map.

| Filter | Effect |
| --- | --- |
| **Flight duration** | Set the minimum and maximum total flight duration with the two slider handles. A flight's duration includes all its clips, and both endpoints are inclusive. |
| **Date range** | Enter optional **From** and **To** dates (inclusive UTC calendar days) to narrow flights by recording date. |
| **Location or folder** | Enter a folder/path fragment or `lat, lon` coordinates (matching tracks within `5 km`). |
| **Only in current map view** | Restricts the list to flights intersecting the current Archive map viewport as you pan and zoom. |
| **GPS** | Choose **Any** for all flights, **Yes** for flights with GPS fixes in at least one clip, or **No** for flights without GPS fixes. |

When multiple filters are active, a flight must match all of them.

Click **Clear all** inside the filter panel or beside **Filters** (shown when any search or filter is active) to reset every search and filter back to its default and restore the full library on both the list and map.

## Thumbnails, Reveal in folder, and archive exports

Each flight card shows a thumbnail, the first clip’s filename, the recording date, total duration and track distance, and a GPS status icon. Flights without GPS omit track distance. Hover over the filename or focus the card to see the full name. Press **Esc** to close it. The thumbnail falls back to a film icon when a poster is unavailable.

Expand a flight with multiple clips to see individual filenames, durations, track distances, and status badges. Use **Reveal in folder** beside an online clip to highlight it in your system file manager.

For one flight, select it on the map and open the **Export** menu next to **Open in Review**:

- **Flight track…** opens **Export flight** for that flight alone. It stays available for offline recordings, because the track comes from the archive index.
- **Map video…** opens **Export map video** to render the map and flight path without opening the recording in Review first. When the flight has several recordings, the menu first asks which one to render. Offline or unreadable recordings stay disabled and show why on hover and focus.

Without GPS flight data, both items and the **Export** button itself are disabled with *No GPS flight data*.

Click **Export archive…** (the download icon above the recording list) to open **Export archive**. While a filename or tag search or a filter is active, the button reads **Export filtered recordings…** and the export follows them. The button is unavailable while a scan runs, when the archive is empty, or when nothing matches the filters; hover or focus it to see why.

- **Format:** Choose **GPX track (.gpx)**, **GeoJSON track (.geojson)**, **KML track (.kml)**, **KMZ track (.kmz)**, or **Interactive HTML map (.html)**.
- **Redact launch area:** Trims geometry within the entered positive radius in meters (default `500 m`) around each exported flight's first and last indexed GPS fixes. For HTML maps, enabling launch redaction also omits camera footprints and clip labels.
- **HTML map options:** When **Interactive HTML map (.html)** is selected, you can toggle **Include camera gaze footprints** (disabled while launch redaction is on) and **Offline map (no online basemaps)** to block external tile requests.

After you choose a destination, a progress bar shows while the export runs; the dialog stays open until it finishes. Then click **Reveal in folder** to open the exported file's location, or **Close** to close the dialog. See [Export the recording library](cli.md#export-the-recording-library) for full format and redaction policy details.

## Offline drives and missing recordings

If a watched folder resides on a disconnected external drive or SD card, or if indexed recordings were moved or deleted:

- Missing recordings stay in the archive marked **Offline**, appear as dashed tracks on the map, and still appear in **What filmed here?** matches so your flight history stays searchable.
- Watched folders whose files are missing or unreachable show an **Offline** badge and dim the folder name when expanded.
- Opening an offline recording or using **Reveal in folder** is disabled until you reconnect the drive and click **Rescan**.

To clean up records for files you permanently deleted or moved, open **Folders**, click **Remove offline entries…**, and confirm removal in the dialog. This removes only the cached flight tracks and telemetry statistics for offline recordings from the archive database — video files on disk are never touched.

## Keyboard navigation

See [Keyboard shortcuts](keyboard-shortcuts.md#archive-workspace) for moving through the recording list with `Up` / `Down`, adjusting the duration filter handles, and dismissing the point-query popover with `Esc`.
