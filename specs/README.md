# Executable Specifications

This directory holds human-owned Gherkin specifications (`.feature` files) and
acceptance-criteria notes for Drone Path.

## Ownership

- Every file under `specs/` and every `*.feature` file in the repository is
  **human-owned**: only a human maintainer may author, own, and personally
  apply final additions, edits, renames, or deletions.
- AI agents may suggest draft wording for human review and implement supporting
  fixtures, drivers, step definitions, and CI wiring in `acceptance/`.
- Changes to `specs/**` or `**/*.feature` require an explicit PR review from a
  designated human maintainer on the current `HEAD` commit containing
  `Spec-Sanction: <head-sha>`.

## Suites

- `specs/archive/` — Offline Node-only CLI specifications (`npm run test:acceptance:archive`).
- `specs/desktop/` — Electron desktop specifications (`npm run build && npm run test:acceptance:desktop`).
