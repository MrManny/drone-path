---
"drone-path": patch
---

`drone-path archive sharpness` now prints each sample's sharpness the same way as `drone-path extract-frame --sharpness`: `sharpness <score> (edge coverage <pct>%)`, with `n/a` instead of `null` when a frame has too little edge coverage to score.
