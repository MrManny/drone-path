---
"drone-path-core": patch
"drone-path-archive": patch
---

Photos captured without a GPS lock (`0, 0` coordinates) are no longer plotted at Null Island on the map; when non-GPS metadata is present they are indexed as `no-gps`, fall back to valid EXIF coordinates when XMP reports `(0, 0)`, and any previously cached `(0, 0)` photo entries are cleaned up on archive migration.
