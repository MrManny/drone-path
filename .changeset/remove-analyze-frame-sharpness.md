---
"drone-path-core": major
---

Remove the unused single-frame sharpness helper; keyframe extraction already scores sharpness in the same FFmpeg run that writes each frame.

Breaking changes:
- **`drone-path-core`**: Removed `analyzeFrameSharpness` and `AnalyzeFrameSharpnessOptions` from `drone-path-core/sharpness`. Use `analyzeClipSharpness` for clip scoring, or run FFmpeg with `buildSharpnessFilterGraph` and score its output with `scoreFrameSharpnessOutput`.
