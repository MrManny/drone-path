---
"drone-path-engine": patch
---

Map tile downloads no longer follow redirects and stop at 2 MB per tile; such responses now render as a placeholder tile instead of filling memory or the tile cache.
