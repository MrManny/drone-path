---
"drone-path-engine": patch
---

`renderVideo` no longer returns the always-zero `profile.evalMs` timing, which the native Canvas renderer does not measure.
