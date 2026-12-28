---
name: release
description: Release workflow. Use when preparing a release.
---

# Release procedure

1. On `main`, pull the latest changes

2. Fold the changesets with `npm run changeset:version`. This versions core, archive, engine, CLI, and desktop together, syncs `server.json` to the CLI version, updates their workspace changelogs, removes the consumed fragments, and syncs the lockfile. Collect the user-facing entries in the root `CHANGELOG.md`.
  - at least one changeset must be pending; if user-visible changes landed without a fragment, write the missing ones first (ask the user)

3. Confirm the target version with the user. If it differs from the derived version, update the five release workspace manifests, their internal dependency ranges and any references in other workspaces, run `node scripts/release-npm.mjs sync-server-json`, and update the new changelog headings. Sync the lockfile with `npm install --package-lock-only`.
  - if the pending fragment is `major`, say so explicitly when asking and wait for the user's acknowledgement

4. Switch to a dedicated release branch `release/vX.Y.Z`

5. Rewrite the new `CHANGELOG.md` sections (root and workspaces) as prose release notes before committing
  - group changes by "Core libraries", "CLI", and "Desktop"
  - you may aggregate closely related entries into one
  - always focus on user value
  - terse, scannable, and labeled lines: `**New:**` what users can do now that they could not before, `**Fixed:**` which known issues were fixed, `**Updated:**` for polish, `**Internal:**` (optional, last) changes with no user impact
  - no commit hashes, issue numbers or fragment bookkeeping; strip changeset-generated `### Minor Changes` / `### Patch Changes` / `Updated dependencies` boilerplate and follow the voice of existing `CHANGELOG.md` sections
  - fold any unshipped pre-release sections (e.g. `1.0.0-rc1`) into the final release section across both root and workspace changelogs

6. Preview the release plan from an installed, built checkout without publishing: `node scripts/release-npm.mjs dry-run vX.Y.Z`

7. Commit with the subject `release: vX.Y.Z` and push

8. Open a PR with the title `release: vX.Y.Z`

9. Wait for GitHub CI on the PR; the pipeline **must** be green to continue — otherwise halt and ask the user for direction

10. When CI has finished, let the user do a final inspection of the PR and merge it

11. When the user has merged the PR, draft the release with `gh release create vX.Y.Z --draft --notes-file <file>`: tag and title `vX.Y.Z`, description = the new `CHANGELOG.md` section for `vX.Y.Z` (extract it to a file)

12. Once the user has published the release, watch the Release workflow. After the tag check, lint, and tests, it publishes `drone-path-core`, `drone-path-archive`, `drone-path-engine`, and `drone-path` to npm in dependency order, then publishes `server.json` to the Official MCP Registry via GitHub OIDC for stable releases. Separate jobs attach the Windows installer and portable exe, Linux AppImage, and auto-update feed. GitHub prereleases publish to npm under the `next` dist-tag instead of `latest` and skip the MCP Registry. Verify the npm versions, MCP Registry entry, and GitHub assets (`gh release view vX.Y.Z --json assets`).

Final checks before considering the release successful: packages are published on the NPM registry.
