# Archive workspace

**Atlas** (the Archive workspace) lets you index folders of DJI drone recordings, browse inferred flights on a single map, search for camera-gaze passes in **Landmark Shots**, filter by flight duration and GPS availability, and export combined tracks or interactive maps through **Share & Connect**.

## Adding, rescanning, and removing watched folders

Launching the app opens **Atlas**. When no watched folders are configured yet, the empty sidebar offers **Add folder…** and **Open a single file…**. To start an archive, choose **Add folder…**, open **Folders** in the top-right bar, or choose **File → Open folder…** from the [menu bar](desktop-app.md#the-menu-bar), then pick a folder containing your drone recordings.

The app remembers the folder and scans it recursively in the background. When watched folders already exist at launch, the app opens Atlas and runs a background rescan.

You can mix MP4 videos and DJI photos (`.jpg`, `.jpeg`, `.dng`) in one folder. Atlas reads photo coordinates from embedded DJI XMP first, then EXIF GPS. Photos need no `.SRT` sidecar.

Click **Folders** in the top-right bar (or open **View → App settings…**) to manage watched folders:

- **Add folder…** adds another watched folder and scans it.
- **Rescan** re-indexes all watched folders. It reuses unchanged recordings and `.SRT` sidecars, retries previously failed clips, and refreshes clip availability.
- While a scan runs, **Cancel scan** stops it and keeps clips that are already indexed.
- **Remove** stops watching a folder and deletes its records from the archive index. Your original files stay on disk.

The Atlas sidebar shows live scan progress in place, and the index uses the same per-user SQLite database as `drone-path archive` (see [Spatial archive](cli.md#spatial-archive)).

## Browsing and searching flights

Atlas keeps the flight list synced to the current map viewport by default (`N in view · Show all`). Click **Show all** to browse the full library regardless of the map view, or click **Map only** to sync with the map again. Atlas can group a photo with a video taken nearby at about the same time. Expand a flight to see its recordings, and use the sort menu (**Newest**, **Oldest**, **Longest**, **Name**) to change the order.

Type part of a filename or tag in **Search flights, tags, dates…** to narrow both the sidebar flight list and the paths displayed on the Archive map. Search ignores case and works alongside **Filters**. A flight appears if one or more of its clips match. Expand the card to see which clips matched. Exports use the active Archive filters.

As you type, the search box suggests up to eight tags with recording counts. Tags that start with your text come first, followed by tags that contain it. Filename search keeps working while the suggestions are open.

Click a suggestion to turn it into a tag filter and clear the search text. With the keyboard, use **Up** or **Down** to highlight a suggestion, **Enter** to pick it, and **Esc** to close the suggestions without clearing the text.

![Archive search suggesting Hill, Hills, and Foothill with recording counts](../images/app-archive-tag-suggestions.jpg)

A single-clip card opens the recording in **Player**. Expand a multi-clip card to open its individual clips or reveal them in your file manager. Offline clips stay visible with opening disabled. When you select a track on the map, Archive expands its flight and scrolls to the clip if the flight is visible in the sidebar.

A geotagged photo has a pin instead of a flight path. Zoom in to separate clusters and see individual photo thumbnails. Photos without GPS have no map pin.

![Atlas showing three photos and two videos with photo pins on the satellite map](../images/app-archive-workspace.jpg)

## Recording tags

Tags are freeform labels for indexed recordings. Open the **⋯** menu on a
flight card, or right-click the card, and choose **Edit Tags**. For a flight with multiple recordings, expand the
card and select the tag icon next to a recording instead. Type in
**Add a tag** to see the same suggestions as in Archive search. Pick a suggestion, or
press **Enter** without highlighting a suggestion to add what you typed (separate multiple
tags with commas). Use the **×** next to a tag in the editor to remove it.

![The Add a tag field suggests Hills in the tag editor](../images/app-archive-tag-editor.jpg)

Flight cards show tags from their recordings. Click a chip to find recordings with that
exact tag. Pick more tags from the search suggestions or flight cards to require every
active tag on the same recording. You can still search by filename or tag without clearing
the active chips. Click a chip below the search box to remove just that filter.
Tags stay on one line by default. Use **+N more** to reveal the remaining tags
and **Show less** to return to one line.

![The Hill and Evening filter chips leave only the recording with both tags](../images/app-archive-tag-filters.jpg)

The sidebar, [CLI tag commands](cli.md#tag-recordings), and [MCP tag tools](cli.md#mcp-server)
use the same archive database. Changes made in the CLI or MCP appear automatically in the
sidebar. Tagging changes the archive index, not the original file.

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

- Clicking any online recording in the clip list, clicking **Open in Review** on the map readout, or picking a match from **Landmark Shots** opens that recording in the review player at auto-fit zoom.
- Opening another recording replaces the player without losing the archive context.

## Browsing the multi-flight map

The right-hand pane displays all matching GPS tracks on a Canvas-rendered map in a neutral tone, highlighting on hover and selection. While basemap tiles load, a quiet `Preparing map…` indicator appears near the top of the map:

- **Clustering:** At wider zoom levels (`zoom` 11 and below), nearby clips group into numbered coral clusters. Hover a cluster to see how many recordings it holds, and click it to zoom in until the individual flight tracks appear.
- **Recording starts:** Small light halo bubbles stay at each recording’s first GPS position after a cluster expands, including for very short tracks. The light ring and dark edge keep them visible against satellite imagery. This is the first recorded position, not necessarily the takeoff location; recordings without a GPS track have no start bubble. Overlapping starts keep a numbered bubble: click to zoom in, or choose a recording when starts coincide or cannot separate at maximum zoom.
- **Find a flight on the map:** Hover a flight card to highlight its visible GPS track. A short track shows a dot at its first visible GPS fix, including over a cluster. Moving off the card clears the highlight. The map stays at its current position and zoom.
- **Selection & readout:** Hovering or clicking a track or its start bubble highlights it and shows its filename, flight number, distance, and duration in the bottom-left readout bar, along with an **Open in Review** button for the selected online clip. Start bubbles also support keyboard focus and activation with `Enter` or `Space`. The selected start has a larger coral center; offline starts have a dashed ring.
- **Map style & navigation:** Switch between **Satellite** and **Topographic** basemaps in the top-left toolbar (shared with [Map appearance](desktop-app.md#map-appearance) in Review). Use `+` and `−` at the bottom right to step zoom levels. See [Tiles and attribution](tiles-and-attribution.md) for map sources and tile caching.

![Atlas filtered to Photos with three thumbnail pins](../images/app-archive-compact.jpg)

*At compact window sizes, the Atlas rail and satellite map stay side by side with full search, filter, and map controls.*

## Landmark Shots

Use **Landmark Shots** to find every recording whose camera pointed at a chosen spot (or flew nearby):

1. Click any empty location on the map to drop an orange coordinate pin and open the **Landmark Shots** drawer in the sidebar.
2. Toggle **Camera view cones** at the top right of the map to preview estimated camera-gaze footprints.

A photo pin marks the drone’s position, not the subject. To find a photo of the landmark, Atlas needs enough altitude and gimbal data to estimate what the camera saw.

From the keyboard, focus the map, pan with the arrow keys (`+` / `-` zoom), and press `Enter` to pin the spot under the center reticle. Click **← Flights**, **Clear pin**, or press `Esc` to clear the pin and return to the flight list.

For videos, the **Landmark Shots** rail lists continuous camera-gaze passes that framed the pinned coordinates as thumbnail cards with filename, time range, duration, maneuver type, estimated off-center percentage, and steadiness percentage. Sort matches by **Centered**, **Smoothest**, or **Longest**. When no direct camera-gaze pass framed the pin, any clips that flew within `250 m` can be revealed via **Show nearby clips**.

Hover over or focus a shot card to highlight its matching track section and estimated ground footprint on the map without moving the viewport. Click an online video shot (or activate it from the keyboard) to open its recording in **Player** paused at the start of that pass, with the pass range highlighted on a zoomed timeline and the reference pin preserved on the map.

![Atlas Landmark Shots rail showing five ranked camera-gaze passes beside the satellite map with the pinned coordinate and orange camera view footprint](../images/app-archive-point-search.jpg)

*Landmark Shots: clicking a spot on the Atlas map ranks every camera-gaze pass covering that coordinate and highlights its estimated ground footprint on the map.*

## Filtering recordings

Click the **Filters** button beside the search box to open the filter popover. The button shows a badge count only when filters are active, active filters appear as removable chips below the search box, and matching flights stay synchronized between the sidebar list and the Archive map.

| Filter | Effect |
| --- | --- |
| **Availability** | Choose **All**, **Online**, or **Offline** to filter by whether recording files are currently reachable. |
| **Media type** | Choose **All**, **Videos**, or **Photos** to narrow the list and map by media type. |
| **Date range** | Enter optional **From** and **To** dates (inclusive UTC calendar days) to narrow flights by recording date. |
| **Shot type** | Narrow to flights containing a specific kinematic shot maneuver. |
| **Folder** | Restrict results to one watched folder. |
| **GPS** | Choose **Any** for all flights, **Yes** for flights with GPS fixes in at least one clip, or **No** for flights without GPS fixes. |
| **Location or folder** | Enter a folder/path fragment or `lat, lon` coordinates (matching tracks within `5 km`). |

When multiple filters are active, a flight must match all of them.

Click any filter chip to remove that filter, or click **Clear all** inside the filter popover or beside the active chips to reset every search and filter and show the full library on both the list and map.

## Thumbnails, Reveal in folder, and archive exports

Flight cards show a flight name or filename, date, and tags. Open the **⋯** menu and choose **Rename Flight** to give a flight a name without renaming its files.

Track exports represent geotagged photos as GPX waypoints or GeoJSON/KML points, not lines. On an interactive HTML map, select a photo marker to see available details such as altitude and gimbal angles. **Map video…** requires a video.

> A flight containing just one photo has only one GPS position. Any positive launch redaction radius removes that point from the export.

Expand a flight with multiple clips to see individual filenames, durations, track distances, and status badges. Use **Reveal in folder** beside an online clip to highlight it in your system file manager.

For one flight, select it on the map and open the **Export** menu next to **Open in Review**:

- **Flight track…** opens **Export flight** for that flight alone. It stays available for offline recordings, because the track comes from the archive index.
- **Map video…** opens **Export map video** to render the map and flight path without opening the recording in Review first. When the flight has several recordings, the menu first asks which one to render. Offline or unreadable recordings stay disabled and show why on hover and focus.

Without GPS flight data, both items and the **Export** button itself are disabled with *No GPS flight data*.

For multi-flight or archive-wide exports, switch to **Share & Connect** in the top bar (on the **Share Tracks** tab). Choose a scope (**All flights**, **Current Atlas view**, **By tag**, or **Selected flights**), preview the launch-privacy redaction zone live on the map, and export:

- **Format:** Choose **GPX**, **GeoJSON**, **KML**, **KMZ**, or **Interactive HTML map (.html)**.
- **Launch-privacy redaction:** Trims geometry within the selected radius in meters (default `500 m`) around each exported flight's first and last indexed GPS fixes. For HTML maps, enabling launch redaction also omits camera footprints and clip labels.
- **HTML map options:** Toggle **Include camera view** (disabled while launch redaction is on) and **Offline map (no online basemaps)** to block external tile requests.

After you choose a destination, progress appears while the export runs. Then click **Reveal in folder** to open the exported file's location. See [Export the recording library](cli.md#export-the-recording-library) for full format and redaction policy details.

## Offline drives and missing recordings

If a watched folder resides on a disconnected external drive or SD card, or if indexed recordings were moved or deleted:

- Missing recordings stay in the archive marked **Offline**, appear as dashed tracks on the map, and still appear in **Landmark Shots** matches so your flight history stays searchable.
- Watched folders whose files are missing or unreachable show an **Offline** badge and dim the folder name when expanded.
- Opening an offline recording or using **Reveal in folder** is disabled until you reconnect the drive and click **Rescan**.

To clean up records for files you permanently deleted or moved, open **Folders**, click **Remove offline entries…**, and confirm removal in the dialog. This removes only the cached flight tracks and telemetry statistics for offline recordings from the archive database — original files on disk are never touched.

## Keyboard navigation

See [Keyboard shortcuts](keyboard-shortcuts.md#archive-workspace) for moving through the recording list with `Up` / `Down`, adjusting the duration filter handles, and dismissing the point-query popover with `Esc`.
