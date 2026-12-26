---
"drone-path-archive": patch
---

The archive database now uses SQLite's write-ahead log, so the desktop app, CLI and MCP server can keep reading while another process commits a large scan instead of failing with "database is locked".
