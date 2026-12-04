---
"drone-path-archive": patch
---

Sharpness analysis now re-indexes a clip whose SRT sidecar changed or whose index entry predates the current fingerprint version, the same way `archive scan` does, instead of reusing the stale entry.
