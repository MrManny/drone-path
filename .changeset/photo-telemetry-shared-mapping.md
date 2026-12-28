---
"drone-path-core": patch
"drone-path-archive": patch
"drone-path": patch
---

MCP `clip_get_telemetry` now maps photo telemetry through the same helpers as the archive scanner, so a photo sample's `yawDeg` is the aircraft yaw (as for videos and indexed photos) instead of the gimbal yaw. Every sample gains a `gimbalYawDeg` field. Core adds `isNoTelemetryError`, `photoTrackRecord`, and `photoTelemetryMethod`; archive adds `summarizePhotoTelemetry`.
