# drone-path-archive

## 3.0.0

- **Breaking:** Remove launch redaction: `redactLaunchM` from
  `exportArchiveMap` and `exportArchiveTracks`, and the `redact` mode from
  `ArchiveStore.readExportCandidates`. Exports always include the full track.
- **New:** Pass `includeTrack: false` to `listArchive` or `listArchiveFlights`
  to skip loading tracks you do not need.
- **New:** Read a photo’s track record with `scanPhotoTrackRecord` from
  `drone-path-archive/scanner`. Photos taken without a GPS lock are indexed as
  `no-gps` instead of at `0, 0`, and opening an existing archive repairs
  photos already indexed there.
- **Updated:** Speed up landmark shot searches on long clips with many
  segments.

## 2.8.1

No changes in this release.

## 2.8.0

- **New:** Index DJI JPEG and DNG photos alongside MP4 videos, group them
  into flights, search by position or camera view, and export photo markers
  or waypoints. Schema 11 adds `mediaType` (`photo` or `video`). Use
  `summarizePhotoTelemetry` to get the scanner’s sample, bounds, and summary.
- **Updated:** Replace `nearArchive(db, point, 500, true)` with
  `nearArchive(db, point, { radiusM: 500, includeGaze: true })`.
  Otherwise the search defaults to 100 meters without camera views. The
  `ArchiveStore` methods `listClips`, `listClipOverviews`, `readExportCandidates`,
  `readNearCandidates`, and `readNearSelection` also take filter objects
  instead of positional filters.

## 2.7.1

- **New:** Export `SQLITE_SIDECAR_SUFFIXES` from `drone-path-archive/paths`
  for callers that manage the files SQLite keeps next to an archive database.

## 2.7.0

- **Fixed:** Open local SQLite archive databases in WAL (write-ahead log) mode
  so Desktop, CLI, and MCP readers can keep reading while another process
  commits a large scan instead of failing with `database is locked`.
- **Updated:** Bound full-track rescan memory and read time to the scanned
  folders by loading stored GPS tracks only for reused clips, and index
  `clip_flights.split_from_key` to speed up bulk clip deletions.

## 2.6.1

- **Fixed:** Reject paths beneath existing regular files uniformly on Windows in
  path canonicalization, matching POSIX `ENOTDIR` semantics.

## 2.6.0

- **New:** Store and query custom flight names in the local SQLite archive,
  preserving them across inferred flight ID re-keying when earlier clips are
  added or first clips are pruned.
- **Updated:** Return per-pass camera view cone footprints from
  `findShotsAtPoint` so callers can highlight individual camera passes rather
  than whole clips.

## 2.5.1

- **Updated:** Reuse shared basemap tile provider metadata from
  `drone-path-core/basemaps` for archive HTML map exports.

## 2.5.0

- **New:** Add continuous camera-view shot search (`findShotsAtPoint`) and
  per-sample framing timelines (`readArchivePointFraming`) with duration,
  motion, smoothness, and framing filters and sorting.
- **Updated:** Speed up archive rescans, `listSegments`, and `nearArchive` by
  decoding each clip once per query and skipping stored GPS tracks when callers
  do not need them.

## 2.4.2

- **New:** Export `scanClipUpdate` and `clipInputChanged` from
  `drone-path-archive/indexed-scan` and `toClip` from
  `drone-path-archive/query` so callers assemble clip updates and detect
  recording changes with the same logic as folder scans.

## 2.4.1

No changes in this release.

## 2.4.0

- **New:** Preview camera-view footprints in archive point searches and carry
  the searched point into Review.

## 2.3.1

- **Fixed:** Reset and rebuild `archive.sqlite` with one click from the archive
  error notice when the local database was written by an unsupported schema
  version; saved recording tags and cached sharpness runs are cleared, while
  recording files stay untouched.

## 2.3.0

- **Internal:** Republish 2.2.0 unchanged alongside the 2.3.0 release.

## 2.2.0

- **New:** Tag indexed recordings with freeform labels and find tagged clips.
  Tags survive folder moves and rescans while the recording's filename and size
  stay the same.
- **New:** List compact clip overviews with `listArchiveClipOverviews` from
  `drone-path-archive/query`.
- **Fixed:** Overview listings match wide or antimeridian-crossing clips against
  their full track, so they return the same clips for a viewport as full
  listings.
- **Internal:** Remove unused public exports: `listArchiveTags` and the
  `dateRangeToBounds` re-export from `drone-path-archive/query` (import it from
  `drone-path-archive/camera-time`), the `ArchiveStore` methods
  `readTrackCandidates`, `readOverview`, `readSamples`, and `readSegments`, and
  `scanFolders` from `drone-path-archive/scanner`.

## 2.1.0

- **Internal:** Republish 2.0.1 unchanged alongside the 2.1.0 release.

## 2.0.1

- **Internal:** Republish 2.0.0 unchanged alongside the desktop re-release.

## 2.0.0

- **New:** Filter archive flights by total duration, GPS availability, date
  range, recording location or folder, and the current map view.
- **Fixed:** Refuse map, track, marker, sharpness, and MCP export output paths
  that resolve onto the archive database's SQLite sidecar files, including
  through symlinks.
- **Fixed:** Re-index sharpness when a clip's SRT sidecar changes or its index
  entry predates the current fingerprint version instead of reusing the stale
  entry.

## 1.2.1

- **Internal:** Read flight start timestamps only for the flights in the current query.

## 1.2.0

- **New:** Persist clip-wide sharpness timelines in the SQLite archive with
  cached reuse, bounded offline queries, and NDJSON export.
- **New:** Provide decimated flight overviews for multi-flight map
  rendering alongside full-detail track queries.

## 1.1.1

- **Fixed:** Archive HTML maps open with OpenTopoMap and let viewers switch to
  Esri World Imagery with an ArcGIS API key or turn the basemap off.

## 1.1.0

- **New:** Index shot segments and filter recordings by segment type or
  smoothness. Export shot markers as DaVinci Resolve CSV or FCPXML.

## 1.0.0

- **New:** Scan folders into a local SQLite archive index, skipping unchanged
  clips, including recordings without telemetry or GPS lock, and retaining
  missing clips as offline until pruned.
- **New:** Query indexed recordings by viewport, camera date, track distance,
  or availability, rank nearby tracks with clip-relative closest-pass times,
  and search DVTM camera footprints.
- **New:** Group contiguous DJI recordings into inferred flights and export
  flight groups as offline HTML maps or GPX, GeoJSON, KML, and KMZ tracks with
  optional launch-area redaction.
- **Fixed:** Allow archive queries to open an existing index while a scan holds
  a SQLite write reservation, and reduce repeated directory reads when scanning
  for SRT sidecars.
