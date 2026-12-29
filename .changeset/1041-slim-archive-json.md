---
"drone-path": major
"drone-path-archive": minor
---

Breaking change: `archive scan`, `archive list`, `archive near`, and `archive shots-at` now emit lean clip objects by default under `--json`. `archive list --json` (and `--group-by flight`) includes `path`, `mediaType`, `cameraCreationTime`, plus `availability: "offline"` when offline, `tags` when non-empty, `video: { durationSec }` when `video` is present, and `splitFromKey` when non-null under `--group-by flight`; `archive near`, `archive shots-at`, and `archive list` segment results keep all top-level match fields and emit `clip: { path }`; and `archive scan --json` emits `path`, `mediaType`, `status`, `cameraCreationTime`, plus `video: { durationSec }` when present and `error` when non-null. Use the new `--fields <list>` option (including dotted `video.*` subfields) to request fields unconditionally, or `--fields all` to restore the full pre-projection JSON payload. The `drone-path-archive` library also adds `includeTrack?: boolean` to `listArchive` and `listArchiveFlights` to skip loading tracks when not needed.
