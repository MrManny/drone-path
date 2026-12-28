---
"drone-path-engine": patch
---

Remove the unused browser export shell from `drone-path-engine/renderer/export-compositor` (`bootExportCompositor` and the `ExportCompositor` type); map export renders through the native compositor. `createExportCompositor` now returns the exported `Compositor` type.
