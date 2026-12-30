---
"drone-path-core": patch
"drone-path-archive": patch
"drone-path-desktop": patch
---

Move photo track export into core (`photoTrackFileBytes` and `writePhotoTrackFile` in `drone-path-core/track-write`) and add `scanPhotoTrackRecord` to `drone-path-archive/scanner`. Photos opened offline from the archive now keep their gimbal roll on the track record, like photos opened from disk.
