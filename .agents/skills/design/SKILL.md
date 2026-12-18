---
name: design
description: Authoritative product, UX, and visual design guidelines for Drone Path Desktop UI work (supersedes docs/design-guidelines.md). Load whenever proposing, mocking up, implementing, or reviewing changes under apps/desktop/ui/ or desktop UX issues.
---

# Drone Path UI design

This skill is the source of truth for Drone Path Desktop UX and visual design. Read the reference files on demand:

- [design-tokens.md](design-tokens.md): color scheme, contrast rules, and common spacing and radius anchors.
- [user-journeys.md](user-journeys.md): core Desktop user journeys across Atlas, Player, and Share & Connect.

## Design token discipline

All UI design work must use shared design tokens exclusively. Any deviation requires all four steps in order:

1. Explicit a priori consent from a human.
2. Creation of a new shared design token for that scenario.
3. Review of where else the new design token can or should be applied.
4. Use of the new shared design token instead of hardcoded values.

## Usability heuristics (Jakob Nielsen)

1. **Visibility of system status:** Always show what the app is doing (scanning, analyzing sharpness, rendering, offline drive) with clear text and progress.
2. **Match between system and the real world:** Use pilot terms (*Flights*, *Allowed Folders*, *OK / No GPS*) in place of CLI flags or internal file names.
3. **User control and freedom:** Give every async task (scan, sharpness analysis, render) a safe Cancel action, and make filters, pins, and selections one click to clear.
4. **Consistency and standards:** Reuse the same terms, shot icons, shortcuts, and control patterns across Atlas, Player, and Share & Connect.
5. **Error prevention:** Guard destructive or impossible actions upfront (disable camera view cones while privacy redaction is active; block silent overwrites of existing exports).
6. **Recognition over recall:** Show live previews, shot icons, active filter chips, and visible labels so users never have to remember hidden modes.
7. **Flexibility and efficiency of use:** Keep the default path simple while supporting keyboard shortcuts, presets, map-synced filtering, and batch flight renders for power users.
8. **Aesthetic and minimalist design:** Keep one primary action per surface and quiet dark chrome so drone footage, flight paths, and telemetry hold focus.
9. **Help users recognize, diagnose, and recover from errors:** Write plain sentences stating what happened and what to do next; tuck stack traces and codes under "Technical details".
10. **Help and documentation:** Keep guidance contextual and concrete with inline hints, the offline manual, and example prompts for AI assistants.

## Product & UX principles

1. **Task-oriented modes.** Organize workflows around user jobs: Atlas (find and organize), Player (inspect, cull, and render), and Share & Connect (export and integrate). Keep related tasks (reviewing footage and styling map overlays) in one workspace so users keep context.
2. **Flight-first, scale-ready density.** Treat user-named Flights as the primary browsing unit, expandable to individual clips. Design every list and map for 100–500+ recordings using compact rows (~54–60 px), sort and filter controls, and map-viewport syncing (`Sync with map`) so lists and maps narrow each other cleanly.
3. **Zero-scrubbing discovery and progressive disclosure.** Surface Core and Archive intelligence (camera view cones, framing steadiness, kinematic shot lanes, sharpness peaks) visually before asking users to scrub. Tuck secondary or noisy states until needed: opt-in sharpness analysis, expandable clip lists, hover/selected inline actions, and scan error counts shown only when `> 0`.
4. **Direct manipulation and live visual feedback.** Make geometry and settings tangible: live takeoff/landing privacy halos on the map, live Map Studio preview beside the source video, a continuous scrubber with a unified vertical playhead across timeline lanes, and Atlas gaze cones.
5. **Graceful offline and edge-case continuity.** Keep disconnected drives browsable and inspectable (Offline Metadata Mode in Player). Be direct about data limits: show an offline placeholder when a keyframe cannot be extracted, offer a proximity fallback for `.SRT`-only clips that lack gimbal orientation, and show real coordinates without implying offline reverse geocoding.
6. **Human language in UI labels.** Keep CLI flags, raw protocol names, and internal filenames out of the UI (use plain terms like *Allowed Folders*, *Folders*, *Presets*, *OK / No GPS*). Pair labels with consistent iconography (such as shot-type icons) so narrow segments stay legible when text hides, and always provide `title` and `aria-label` when text is omitted.
7. **Calm, borderless visual discipline.** Keep one primary action per surface, borderless dark neutral surfaces separated by fill elevation and spacing (reserving outlines for focus, selection, and validation), and one warm coral accent (`--accent`) reserved for forward actions, selection, and the playhead. Every state communicates with text or icons in addition to color.
8. **Self-contained desktop experience.** Desktop features work offline out of the box without external developer prerequisites, using bundled FFmpeg, local SQLite, and bundled launchers.

## Required states to design & verify

Every UI change must account for:

- **First-run & empty states:** 0 indexed folders, empty search or filter results, and opening Player before selecting a clip.
- **Large-library scale:** 100–500+ clips and 40–150+ flights. Verify row density, scroll performance, non-blocking background progress, and map readability.
- **Offline & partial-data states:** Disconnected drives (`offline`), `.SRT`-only clips (no gaze cones), `no-gps` / `no-telemetry` clips, `null` framing metrics, and unreadable files (`error`).
- **Async & cancelable work:** Folder scans, opt-in sharpness analysis, and video/batch renders each show live text status, progress, and a safe Cancel path without blocking unrelated views.
- **Window sizing & localization:** Verify at minimal (`1024×600`), standard (`1920×1080`), and ultrawide (`3440×1440`) window sizes. Collapse multi-pane layouts cleanly on narrow windows (`Side-by-Side` to `PiP`), and check that localized strings in `shared/desktop-i18n/catalogs/` do not clip or wrap awkwardly.

## Pre-ship UI review checklist

- [ ] **One primary action per surface:** reserve accent fill for the main forward or commit action.
- [ ] **No CLI or internal jargon:** use verb-first actions, sentence case, American English, and plain sentences for errors ("what happened + what to do next").
- [ ] **Contrast & accessibility:** body and secondary text meet 4.5:1 (`--text`, `--text-2`, `--accent-text`, `--danger-text`), meaningful icons and states meet 3:1, keyboard navigation works without a mouse, and icon-only buttons carry `aria-label` and `title`.
- [ ] **Non-blocking feedback:** background scans and renders never hijack or crush primary list or video real estate.
- [ ] **Observable behavior tests:** pair UI behavior changes with unit or acceptance tests targeting observable outcomes, avoiding CSS class names or stylesheet text.
