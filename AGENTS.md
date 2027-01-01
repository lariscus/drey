# Drey

Local, topic-based note-taking app (Electron + Angular). The binding data
contract is `specs/frontmatter-schema.md`. Rejected ideas are `specs/decisions.md`, read it before proposing something
new. Crew, the plugin that lets coding agents work on tickets, lives in a repository of its own and takes Drey as a dev
kit (`npm run build:dev-kit`).

## Read before the first change in an area

| Before you touch | Read |
|---|---|
| `electron/`, `shared/`, a plugin's `main/`, LLM, tools, vault IO, plugins | the area's section of `docs/agents/architecture.md` |
| anything a user sees: `src/app/`, a plugin's `renderer/`, `apps/`, `src/styles.css`, native dialogs, screenshot fixtures | `docs/agents/ui.md`, then only the area file it names |
| `packages/`, Drey Service | `docs/agents/architecture.md`, "Companion and Drey Service" |
| the test or build machinery, a raw `tsc`/`ng`/`vitest`/`eslint` call | `docs/agents/toolchain.md` |
| `docs/`: architecture, an ADR | `docs/agents/documentation.md` |

## Language

- Code, comments, identifiers, file names, commit messages: English.
- Everything the UI displays is English, with no exceptions, screenshots and seeded vault included. A
  German mockup or request describes layout and behaviour; translate its labels.
- User-visible strings of migrated areas are catalog keys, never literals
  (`test-support/look/literal-guard.spec.ts`, ADR-0091). No unnecessary UI text.
- Note content the user writes stays German: user data. LLM prompts are English.
- No em dashes, in replies or in files.

## Toolchain: no global Node

A portable Node lives at `.tools/node/`; a bare `node`, `npm` or `npx` does not work.

- PowerShell, per session, from the repo root: `. .\env.ps1`
- Bash: `export PATH="$PWD/.tools/node:$PATH"`, then call tools by script path (`node node_modules/typescript/bin/tsc`).
- Any checkout or worktree: `.\dev.ps1` bootstraps and runs the app (`-Built`, `-Multi`).
- A row runs only the specs of the files it changed (`npm run test:plugin -- <id or path>`,
  `npm run test:app -- "<spec>"`), plus `npm run typecheck -- <files>` and `npm run lint -- <files>`, with every
  changed file named. Never `test:all`; `test:affected` only when the specs cannot be named. The same for every fix round.
  The report lists what ran and its times.
- **The tests fit the change.** A contained change (one component, a text, a style, a small fix) is done and merged
  with the specs that touch it directly, typecheck and lint of its files: no `test:all`, no preflight, no e2e.
- `test:all` is for a change with wide reach (a shared contract, the engine, storage, the build) and for a release:
  once, on the merged tree, at most once a day. In doubt take the small set and say in the report what did not run.
- Test runs queue machine-wide: **waiting is not a hang**. Never start a second run, never stop another
  session's run or delete a queue ticket, never set `DREY_TEST_QUEUE`. A raw `vitest`/`ng test` bypasses the queue.
- Allowed red and skipped tests only shrink (`scripts/skip-baseline.json`, `e2e/baseline.json`); nothing
  is added without the owner's word.
- **A new test has a reason.** Write one for a fixed bug; where data could be lost, private text could leave or a
  program that is not ours could be ended; for a rule with several cases (a calculation, a parser); and one for each
  central flow, in the running app. Extend an existing test before you add one. Labels, looks and values that are only
  passed on get none: try them once and say so. A test that only records how the code was built goes with that code.
- A spec sits beside the file it tests; one that needs a DOM opens with `// @vitest-environment jsdom`.
- Background work exposes how to wait for it (`idle()`/`ready`); a spec awaits that before removing temp
  dirs: no retry loops, no clock polling. Specs that spawn git or node processes belong to `PROCESS_SPECS`.
- Only `npm run dev` rebuilds and restarts Electron by itself; otherwise rebuild after touching
  `shared/`, `electron/` or `plugins/**`.

## Architecture invariants

None is broken without an ADR. Detail: `docs/agents/architecture.md`.

- No Node integration in the renderer; filesystem and LLM access over IPC; sandboxed window under a CSP (ADR-0001).
- No server, no database: a vault is a folder, Markdown with optional frontmatter is the truth.
- The folder structure is the user's; topics are inline `#tag`s, never folders or frontmatter `tags[]` (ADR-0017).
- One CodeMirror surface; plugins use the host's CM instances (ADR-0044).
- LLM behind a provider abstraction: local by default, others opt-in, no hardcoded model id, no timeout on
  generation, keys encrypted (ADR-0047).
- Nothing leaves the machine unasked (automatic are only the update check, ADR-0074, and, once he added skills from GitHub, the question for a newer version when he opens his skills, ADR-0235); web search, web fetch and MCP are opt-in and need the Web chip (ADR-0063).
- No embedding model, no vector index (ADR-0072). No file watcher by default (ADR-0018, ADR-0045).
- Saves are guarded: a conflict is asked, never overwritten; every overwrite leaves a local version; a save
  never adds frontmatter (ADR-0060).
- One tool loop, one prompt builder, one vault toolset (ADR-0071): a new vault capability goes into
  `shared/vault-tools/`; a deletion is always asked.
- Base plus trusted runtime plugins, extended only through base registries and the SDK `shared/plugin-api/` (ADR-0044).
- Office, git (never a force-push) and draw.io stay other programs (ADR-0064/0065/0066). A model reads and makes Word and Excel files, and changes
  none in place (ADR-0231).

## Where things live

| Where | What |
|---|---|
| `electron/` | main process: composition root, vault and file IO, LLM transport, plugin host |
| `src/app/` | renderer: editor, panes, docks, settings, chat transcript |
| `shared/` | pure logic of both sides, IPC contract, plugin SDK |
| `libs/`, `apps/` | framework-free editor, cards, board; the window of Drey Service and the quick note |
| `plugins/<id>/` | one feature each |
| `packages/` | host-free packages: workspace, web tools, companion, Drey Service, the reader of code |
| `e2e/`, `test-support/` | Playwright specs of the built app; helpers and guards the unit specs share |
| `scripts/` | build, test and check tools behind `npm run` |
| `docs/`, `specs/` | architecture, decisions, manual; file formats |

## UI

**Design philosophy.** For everything a user sees: form follows function; *kanso* (reduced to the essential),
*ma* (empty space as structure), *shibui* (restrained elegance). Drey reads like a well-set document and is a
tool for eight hours of concentrated work a day. Priorities in this order: (1) lasting legibility, (2) semantic
elements that cannot be mistaken for each other, (3) quick visual orientation, (4) sensible density,
(5) aesthetics. Calm comes from order and proportion, never at the cost of contrast; every element has a
function (no needless borders, shadows, cards, decoration); type and spacing carry hierarchy, colour only
function and meaning; as few optical axes and indentations as possible; no textures or Japanese ornaments.

- Flat and unobtrusive (`docs/agents/ui.md`). Sizes, spacing and colours come from the tokens in
  `src/styles.css`, never a literal (the guards of `test-support/look/` and `shared/theme-contrast.spec.ts` check it).
- Panel controls are icon-only with `title` and `aria-label`; a menu opens where it was triggered.

## Code

- TypeScript strict, no implicit `any`; standalone Angular components, style-guide naming.
- Typed interfaces for every shape crossing IPC, defined once in a shared module.
- No business logic in components: services hold it.
- New files: target 200 lines, hard limit 300 (specs 400); a function at most 60 lines, 4 parameters, complexity 12.
- `packages/` follows the backend OOP rule: one class per file, small interfaces defined at the
  consumer, dependencies by constructor, no static mutable state.
- Lint carries architecture rules; a fire-and-forget promise is marked `void`; `node scripts/check-cycles.mjs`
  fails on a new runtime import cycle.

## Commits and versions

- Commit subjects follow Conventional Commits: `type(scope): description`, types `feat`, `fix`, `refactor`,
  `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`; a breaking change carries `!` or a
  `BREAKING CHANGE:` footer. Merge commits keep git's `Merge ...` form.
- Versions follow SemVer: `fix` raises patch, `feat` minor, a breaking change major (before 1.0.0: minor).

## Docs: git is the history

The commit message says what changed and why; there is no changelog and no status line. In the same change:

- `specs/frontmatter-schema.md`, `specs/architecture-change.md` or `specs/architecture-pictures.md` when a file format
  changes;
- `docs/manual/manual.md` only when behaviour the user sees changes;
- the page `node scripts/arch-docs.mjs pages <path>` names, when the change makes a sentence of it false;
- architecture docs only through the `architecture-documentation` skill and its triggers; ADRs
  (`docs/09_architecture_decisions/`) only through the `architecture-decision-record` skill, for an expensive
  architecture decision or a changed invariant; a decided ADR is closed, a later change is a new ADR;
- a rejected idea or dropped alternative: one line in `specs/decisions.md`.

## Work

- What a change finds, it fixes: siblings, defects beside the change, review findings in its area, in the same branch.
  Anything that needs the owner's decision or is another, clearly larger area is reported.
- Reviews: one independent round for a contract (`packages/`, `shared/ipc/`, `shared/plugin-api/`) that changes behaviour.
- **A contract Crew takes** (`shared/plugin-api/`, the entries of `scripts/packages/taken.json`, the e2e kit) is used in
  another repository: a removed or changed member raises the major version of the SDK, and `npm run check:packages` and
  `npm run check:dev-kit` prove the rest.

## Branches

Work happens in a branch or worktree off `main`, never on `main` itself. Never a force-push. A merged worktree is removed.

## Working style

**Platform conventions: tell the owner.** When a request goes against a general convention of the platform or
of common UI practice (Windows patterns, OS dialogs, keyboard and accessibility norms, Electron or Angular
idioms), say so before building: name the convention, where the request departs, what following it would look
like, and let the owner choose. A brief that passes such a request on carries the same note.

- Pair programming: for a meaningful decision, say briefly why. Explanations go in the conversation, not in comments.
- A deviation from the specs or the ownership table is said out loud and the spec updated.
- Genuine alternatives: state options and a recommendation, then wait.
- Ask for rights instead of working around their absence: say what is blocked and what access would fix it.
