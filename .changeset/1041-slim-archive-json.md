---
"drone-path": major
"drone-path-archive": minor
---

Breaking change: `archive scan`, `archive list`, `archive near`, and `archive shots-at` now emit lean clip objects by default under `--json` (`path`, `mediaType`, `availability`, `cameraCreationTime`, `tags`, and compact `video: { durationSec, width, height }`, with `availability` and `tags` omitted on `archive scan` and `splitFromKey` included under `--group-by flight`). Use the new `--fields <list>` option (including dotted `video.*` subfields) to request specific fields, or `--fields all` to restore the full pre-projection JSON payload. The `drone-path-archive` library also adds `includeTrack?: boolean` to `listArchive` and `listArchiveFlights` to skip loading tracks when not needed.
