---
"drone-path": patch
"drone-path-engine": patch
"drone-path-desktop": patch
---

Enforce Desktop `aiAllowedFolders` as a ceiling over `--allow-root` in bundled `--mcp` mode, tolerate disconnected `--allow-root` drives in `packages/cli`, and wire Electron's bundled browser as a render fallback in `packages/engine`.
