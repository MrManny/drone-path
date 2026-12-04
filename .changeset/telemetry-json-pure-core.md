---
"drone-path-core": major
---

The `drone-path-core/telemetry-json` module is now pure and no longer imports `node:fs`.

Breaking changes:
- **`drone-path-core`**: Removed `writeTelemetryDocument` from `drone-path-core/telemetry-json`; use `writeTrackFile` from `drone-path-core/track-write` with a `.json` file, or write `serializeTelemetryDocument(buildTelemetryDocument(input))` yourself. The written bytes are unchanged.
