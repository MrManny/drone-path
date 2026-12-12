# AGENTS.md

See the [quick-start](README.md) and [user manual](docs/user/README.md).
Follow the [manual editing rules](packages/tooling/AGENTS.md#user-manual)
when changing user docs.

## Setup & commands

- Node.js 24 or 26, npm. Use `npm ci` at the root for the shared lockfile.
- Run `npm run lint`, `npm test`, and `npm run build` at the root to check the
  whole repository (`npm run clean` removes build outputs and caches).
- For dependencies consumed by users of the published libraries (Core, Archive,
  and Engine), use a caret range for versions starting at 1.0.0 and a tilde range
  for 0.x versions. Use patch-level ranges (for example, `~1.2.3`) for application,
  tooling, and development dependencies.
  New dependencies must have no high or critical security issues — check
  `https://security.snyk.io/package/npm/<package_name>` before adding one.

## Workspaces

Cross-workspace imports always use package subpaths (`<package>/<module>`).

| Workspace | Package | Internal deps | Owns & targeted commands |
| --- | --- | --- | --- |
| [Core](packages/core/AGENTS.md) | `drone-path-core/*` | *(none)* | Telemetry (DVTM & SRT), spatial/gaze math, shot segmentation, track & NLE exports, FFmpeg discovery |
| [Archive](packages/archive/AGENTS.md) | `drone-path-archive/*` | `core` | Recording library scanner, SQLite index, spatial/gaze/segment queries, flight grouping, map/track exports |
| [Engine](packages/engine/AGENTS.md) | `drone-path-engine/*` | `core` | Option vocabulary (`src/config.ts`), map tiles, headless browser rendering, video pipeline |
| [CLI](packages/cli/AGENTS.md) | `drone-path` | `core`, `archive`, `engine` | CLI entrypoints (`render`, `archive`, `mcp`, `extract-frame`), stdio, exit codes (`npm run build:cli`) |
| [Tooling](packages/tooling/AGENTS.md) | `drone-path-tooling` | `core`, `engine` | CLI reference, JSON schema, offline manual, and build identity generators (`npm run docs:reference`, `docs:schema`) |
| [Desktop](apps/desktop/AGENTS.md) | `drone-path-desktop` | `core`, `archive`, `engine` | Electron main, Next.js UI (`ui/`), i18n catalogs, packaging (`npm run app`, `app:dev`, `app:pack`) |

## Testing

- One `test/<module>.test.ts` per source module in its workspace. Reuse fixtures
  from root `test/fixtures/` (`tmpDir()` + `afterEach(cleanupTmpDirs)`).
- Unit tests (`npm test`) are deterministic and offline, needing nothing beyond
  Node: no network, tile downloads, ffmpeg/ffprobe, or browser.
- Cucumber tests in `acceptance/{archive,desktop,shared}/` execute canonical
  specs in `specs/{archive,desktop}/`. Run `npm run test:acceptance:archive`
  for offline Node-only tests. After `npm run build`, run
  `npm run test:acceptance:desktop` against Electron with isolated local fixtures.
- Behavior changes ship with tests: sunny and common rainy cases; a bug fix issue
  gets a regression test. Use parameterized tests (`describe.for`/`describe.each`)
  for bulk cases.
- Test observable behavior, not styling: never write unit tests based purely on
  CSS classes or stylesheet text.

## Executable specifications & human ownership

- Use the [Gherkin scenarios skill](.agents/skills/gherkin-scenarios/SKILL.md)
  when drafting scenario proposals or reviewing acceptance specifications.
- Only humans may add, edit, rename, or delete files matching `**/*.feature`
  or `specs/**`. Keep draft wording in `.scratch/`.
- Pull requests touching `specs/**/*.feature` require explicit sanction
  from a designated human maintainer.

## Conventions

- Use American English.
- TypeScript strict, ESM, NodeNext: relative imports carry `.js`, built-ins use
  `node:`, types via `import type`.
- camelCase / PascalCase / UPPER_SNAKE_CASE; one concern per file.
- Use comments to explain reasoning that the code leaves implicit.
- Progress/errors → stderr; `--json` output → stdout.
- Errors: throw plain `Error` with a lowercase message; when catching and
  rethrowing, wrap the original with `{ cause }` instead of dropping it.
- Top-level failures report `[drone-path] ERROR: <message>` on stderr and
  set `process.exitCode` — never call `process.exit()` mid-flow.

## Design principles

- One job per function; long flows as compose-method stages.
- Pure core, imperative shell: parsing, geometry, planning, and config merging
  are pure; I/O lives in dedicated modules.
- Keep one home per concern.
- Outputs must be deterministic and idempotent.

## Agent helpers & GitHub

Temporary files and worktrees go in `.scratch` (git-ignored). Issues, branches,
commits, PRs, and releases follow
[`.agents/skills/github-etiquette/`](.agents/skills/github-etiquette/SKILL.md).

Deterministic GitHub helpers in `scripts/` begin with a ≤10-line summary comment
and spawn commands through `scripts/lib/exec.mjs` with hidden windows on Windows.
PR assignment is best-effort.

- `node scripts/start-work.mjs <branch>`: assign the issue and create the
  branch.
- `node scripts/safe-push.mjs`: lint, test, and build, then push the current
  branch; on failure the full error is on stderr.
- `node scripts/open-pr.mjs <title> <body_path> [base]`: safe-push, then open
  the PR (base defaults to `main`) with label and assignment bookkeeping.
