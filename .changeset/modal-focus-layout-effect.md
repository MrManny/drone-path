---
"drone-path-desktop": patch
---

Register stacked modal dialogs on the focus stack synchronously during React commit (`useLayoutEffect`) so the dialog beneath cannot trap `Tab` or `Escape` before the new prompt's effect runs.
