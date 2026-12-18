# Tooling workspace

- Run generators from the repository root:
  - `npm run docs:reference` — generates `docs/user/cli-reference.md` from `drone-path-engine/config`.
  - `npm run docs:schema` — generates the telemetry JSON schema from `src/telemetry-json-schema.ts`.
- Desktop build generators (`src/manual/build.ts` for offline help and `src/buildinfo.ts` for build identity metadata) run automatically as part of `npm run build`, `npm test`, and `npm run app:dev`.
- `scripts/check-spec-ownership.mjs` uses the pure ownership review gate in
  `src/spec-ownership-gate.ts`.

## User manual

- `docs/user/*.md` is plain GitHub Flavored Markdown rendered on GitHub and
  compiled into offline help by `src/manual/`.
- `docs/user/README.md` is the navigation index; every page must be listed there
  and start with a level-1 title.
- Use relative `.md` links with GitHub heading anchors, and reference images in
  `docs/images/` as `../images/<file>`.
- Mirror every English filename in `docs/user/<locale>/` for each non-English
  desktop catalog. Translate the README navigation, headings, link fragments,
  image captions, and body. Use `../../images/<file>` in translated pages.
- Never hand-edit any `cli-reference.md`. Translate option descriptions and
  surrounding copy in `src/manual/reference-copy.ts`, retain the translated CLI
  guide's `extract-frame` anchor, run `npm run docs:reference`, and commit all
  generated references. Flags, choices and defaults come from Engine.
- `docs/user/keyboard-shortcuts.md` must cover every key in
  `apps/desktop/ui/lib/hotkeys.ts`.
- `test/userdocs.test.ts` gates links, anchors, image references, navigation,
  track export documentation, and shortcut coverage.
