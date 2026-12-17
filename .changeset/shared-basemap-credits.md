---
"drone-path-core": patch
"drone-path-archive": patch
"drone-path-engine": patch
"drone-path": patch
"drone-path-desktop": patch
---

Rendered map videos and Desktop map credits now credit Esri World Imagery to "Esri, Vantor, Earthstar Geographics, and the GIS User Community", matching archive HTML exports. Imagery was previously credited to Maxar, which rebranded as Vantor. For library users: `TILE_SOURCES` moved from `drone-path-engine/renderer/tilesources` to `drone-path-engine/tilesources`, and `SceneData` now carries the style's `tileSource`.
