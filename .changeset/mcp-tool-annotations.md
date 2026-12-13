---
"drone-path": patch
---

Declare explicit MCP tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint`) on all 13 MCP server tools so clients can inspect each tool's read/write, destructive, idempotency, and network behavior from `tools/list`.
