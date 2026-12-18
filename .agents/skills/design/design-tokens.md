# Common design tokens

Canonical color scheme and core spacing anchors for Drone Path Desktop (`apps/desktop/ui/app/globals.css`).

## Color scheme

| Token(s) | Value | Role |
| --- | --- | --- |
| `--page` | `#232323` | Page background |
| `--surface-1` … `--surface-4` | `#2e2e2e`, `#363636`, `#454545`, `#525252` | Surface ladder: cards, controls, hover fill, pressed fill |
| `--bar` / `--scrim` / `--frame-bg` | `rgba(35,35,35,0.94)` / `rgba(10,10,10,0.6)` / `#000` | Control bar over footage / dialog backdrop / video letterbox |
| `--hairline` / `--hairline-strong` / `--hairline-hover` | `#e8e8e8` at 12% / 24% / 42% | Rare structural dividers only (prefer surface contrast over borders) |
| `--text` / `--text-2` / `--text-3` | `#e8e8e8` / 75% / 68% | Primary text / labels & readouts / hints |
| `--accent` (`--accent-hover`, `--accent-press`) | `#e87f54` (`#f0a967`, `#c96640`) | Primary action, selection, playhead, progress fill, active flight trail |
| `--accent-ink` / `--accent-text` | `#2b1207` / `#f0a967` | Text on accent fill / accent-colored text & icons on dark surfaces |
| `--menu-open-tint` / `--menu-active-tint` | `rgba(232,127,84,0.16)` / `rgba(232,127,84,0.14)` | Open and active popover/menu states |
| `--focus` | `#e8e8e8` | `:focus-visible` outline (2 px, 2 px offset) |
| `--danger` / `--danger-text` | `#df5441` / `#f37d75` | Invalid fields, privacy redaction halos, danger notices / field messages |
| `--warning` / `--info` | `#f0a967` / `#7fa3c4` | Warning/offline pills and info notices |

- **Borderless by default:** Separate regions, cards, and controls using the dark surface ladder (`--page`, `--surface-1`, `--surface-2`, `--surface-3`) and spacing instead of 1 px borders. Reserve outlines strictly for keyboard focus (`--focus`), active selection, invalid fields (`--danger`), and map or diagram overlays.
- **Warm ramp discipline:** Keep surfaces neutral dark gray. Reserve the warm coral ramp for primary actions, live states, and semantic feedback; do not use it for decoration.
- **Contrast:** Text meets 4.5:1 (`--accent-text` and `--danger-text` on dark surfaces); meaningful icons and state fills meet 3:1. Never convey state by color alone.

## Common spacings & radii

- **Layout rhythm:** 8 px compact gap between related controls (`--choice-gap: 8px`) and 16 px section/edge rhythm across panels, headers, and dialog footers.
- **Control & list sizing:** 36 px standard button/input height (`--control-h`), 54–60 px compact 2-line flight rows (keeping 100–500+ video libraries scannable), and 8 px / 12 px / pill radii (`--radius-control`, `--radius-panel`, `--radius-pill`).
