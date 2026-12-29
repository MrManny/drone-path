---
"drone-path": patch
---

Tolerate a misplaced `--archive-db` in `extract-frame` as a documented no-op with one stderr warning, so archive-query workflows no longer fail when the option is carried over; all other unknown options are still rejected.
