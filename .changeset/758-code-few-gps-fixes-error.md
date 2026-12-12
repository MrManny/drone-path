---
"drone-path-core": patch
"drone-path-desktop": patch
---

Code the too-few-GPS-fixes telemetry error from `computeTelemetry` as `NO_TELEMETRY`, matching other no-telemetry failures. Desktop surfaces outside the open-recording fallback now classify it as a localized no-telemetry notice instead of a generic backend error.
