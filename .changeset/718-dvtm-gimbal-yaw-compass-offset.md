---
"drone-path-core": patch
---

Fixed DJI DVTM gimbal yaw decoding to convert ground-frame gimbal yaw into compass north using `FaiDegree`, falling back to drone body yaw when `FaiDegree` is absent so camera view footprints, sightlines, and gaze indexing align with true compass direction.
