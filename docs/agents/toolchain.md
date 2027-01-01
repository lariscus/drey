# Toolchain

No global `node`/`npm`; a portable Node is in `.tools/node/`.

## Setup and running

- PowerShell: `. .\env.ps1`. Bash: `export PATH="$PWD/.tools/node:$PATH"`, then tools by script path (`node node_modules/typescript/bin/tsc`), not by bin shim.
- `.\dev.ps1` bootstraps `.tools/` and `node_modules/` when missing, then `npm run dev`; `-Built` runs a production build and the app from `dist/`; `-Multi` opts out of the single-instance lock (shared userData).
- **Only `npm run dev` rebuilds and restarts Electron by itself.** After touching `shared/`, `electron/` or `plugins/**` in any other way of running (`npm run app`, VS Code debug, a pack), rebuild and restart, or the stale main process silently strips new IPC fields; verify with `grep <new-symbol> dist-electron/plugins/<id> -r`.
- **The draw.io web app** (not in git) is cached per machine (`%LOCALAPPDATA%\Drey\drawio\<version>\`, `DREY_DRAWIO_CACHE`). A build never downloads: with an empty cache `build:plugins` stops and names `npm run fetch:drawio`. `DREY_BUILD_WITHOUT_DRAWIO=1` builds without the editor.
- **The readers of Go and C#** (`packages/code-facts/readers/`, WebAssembly, ADR-0240) are cached per machine beside draw.io, for each state of their sources (`DREY_CODE_READERS`). `npm run build:code-readers` builds them: about five minutes, with Go and the .NET SDK 10 (`dotnet workload install wasm-tools`, run in `readers/csharp`, whose `global.json` takes the 10 beside newer ones). Without them a build works, Drey names Go and C# as not read, and `*.readers.spec.ts` is left out; `verify:pack` and the e2e case for both languages demand them. CI builds them in a job of its own.
- **The dev kit**: `npm run build:dev-kit` writes `dist-dev-kit/drey-dev-kit-<version>-<platform>/` and the `.tgz` of it: the packages, a built Drey without Crew, the e2e kit and the plugin tools, for a plugin in another repository. It builds from a copy of the working tree, uncommitted changes included, and refuses a file that names a folder of this machine or is not meant for others (`scripts/dev-kit/private-check.mjs`). `npm run check:dev-kit [-- <kit folder>]` proves it with the kit's own example outside the repository; its one Playwright spec waits in the test queue. The consumer's side is described in `scripts/dev-kit/kit-readme.md`. The package carries the `.tgz` (`npm run pack` builds it), and *New plugin…* starts with it; in a development Drey that entry is grey until the kit is built.
- **The command `architecture-check`**: `npm run build:architecture-check` writes `dist-tools/architecture-check/` ([architecture-check.md](architecture-check.md)).
- **Live builds** (ADR-0140): the owner's everyday Drey runs from a self-contained build in `Drey-live` beside the main checkout: `node scripts/live-build.mjs <sha>`, then `.\live.ps1 start <sha>`. `live.mjs` never touches a process it did not record.
- VS Code tasks and debug configs do not inherit `env.ps1`.

## Test commands and who runs what

| Command | What |
|---|---|
| `npm run test:plugin -- <id or path>` | one plugin's specs (`shared`, `electron/ipc` as path); `--watch`, `-t` pass through |
| `npm run test:plugins` | the out-of-Angular suite |
| `npm run test:app [-- "src/.../x.spec.ts"]` | the Angular suites (drey, service-window, markdown-surface, cards); no `ng test` options |
| `npm run typecheck [-- <file>... \| --changed [<base>]]` | all projects of `scripts/typecheck-projects.json`, a few side by side; with files (name every one you changed) only the projects they can reach. What is unchanged since the last run of the checkout comes from `.check-cache/`; `--no-cache` is from scratch |
| `npm run lint [-- <file>... \| --changed [<base>]]` | ESLint in parts side by side, or for the files given; `--changed` adds the importers of a changed promise |
| `npm run test:affected [-- <base>] [--dry]` | what the branch can affect, from its fork point |
| `npm run check:packages` | builds the packages for a plugin in another repository twice and proves them outside the checkout (about 45 s); for a change to what they carry or to `scripts/packages/`, not part of `test:all` |
| `npm run test:all` | release gate: lint, typechecks (from scratch), cycles, all suites |

- **A row** runs the specs of the files it changed (by path), `npm run typecheck -- <files>` and `npm run lint -- <files>` (after a merge or a changed `tsconfig*`, `typecheck` without files); `test:affected` only when it cannot name its specs. A fix round after a review does the same, never `test:affected` again. **A row never runs `test:all`**, also when it changes test or build machinery. The report names what ran and the times.
- **A contained change** is merged on that: no `test:all`, no preflight, no e2e. **A change with wide reach** (a shared contract, storage, the build) and a release get `test:all` once on the merged tree, by whoever merges, at most once a day. Before it, `node scripts/land-block.mjs preflight --docs-base <base>` runs the cheap checks, the guard specs, the specs of what changed and the Angular suites in about four minutes; it is no gate.
- `test:affected` can miss: a promise rule newly tripped by a type change, a key built dynamically, an Angular template type error through a type-only change, a spec loading a plugin entry by computed `import()`. `test:all` catches these.
- A spec sits beside the file it tests; `// @vitest-environment jsdom` for a DOM.
- **Test hygiene** ([testing-flakes](../testing-flakes.md)): a component with background work offers `idle()` / `ready`, a spec awaits it before removing temp dirs; no `rm` retry loops, no clock polling where an event exists. Specs spawning real git or node processes belong to the `processes` project (`PROCESS_SPECS` in `vitest.plugins.config.mts`).
- **Lint** keeps no cache on purpose: the promise rules read the types of what a file imports, so ESLint's own cache would show green where a callee became async. It enforces barrels (every folder with an `index.ts` counts by itself, `scripts/eslint-barrel-rule.mjs`; an import that would close a runtime ring keeps the file path with a reasoned `eslint-disable`), dependency rules between the top folders and `no-floating-promises` (mark a fire-and-forget promise `void`). **Cycles:** `node scripts/check-cycles.mjs` fails on a new runtime import ring; `scripts/cycles-baseline.json` only shrinks (`--update`).

## The test queue

Test runs queue machine-wide in `~/.drey-test-queue/`. Gates run one at a time: `test:all`, `test:plugins`, `test:app` without a spec, `test:affected` with a test step, and every Playwright run on several workers. Light runs (one plugin, one spec, Playwright on one worker) run a few side by side. Typecheck, lint, cycles, `--dry` and watch are not queued.

`test queue: waiting ... position 2` is waiting, not a hang: **wait**. Never start a second run, stop another session's run or delete a ticket; `DREY_TEST_QUEUE=off` is the owner's alone. A dead holder frees its place itself. Report waited time apart from run time. Raw `vitest` / `ng test` / `playwright` calls bypass the queue: use them for a single spec at most.

## Agent configuration is read as code

Whoever merges reads every change to these like code (no test sees what an instruction makes an agent do):

```
git diff <base> HEAD -- CLAUDE.md AGENTS.md docs/agents .claude .opencode opencode.json .gemini .cursor .vscode/tasks.json .github
```

A hook, permission or command nobody can account for stops the merge: ask the owner.

## e2e

- `npm run e2e:gate [-- <base>] [--dry] [--whole] [--committed] [--changed a,b] [-- <filters>]` builds and runs Playwright scoped to the blocks the change reaches: `base`, `plugin:<id>`. `scripts/e2e-blocks.mjs` gives every e2e spec its blocks (**a new spec gets its row**, a spec fails otherwise); `scripts/e2e-scope-rules.mjs` maps paths. `shared/`, `electron/`, `src/styles.css`, build and e2e configuration and any unknown path add the core specs (`CORE_SPECS`, beside the block table); docs and unit specs run nothing. Block, importer and helper specs join only while the run stays within `SPEC_LIMIT` (40) files; a block that does not fit is left out, named in the output, and the core specs run instead: name the specs of the changed area as filters. `--whole`, the whole suite, takes no filter.
- **When:** a change to a whole screen or a flow across parts runs it scoped; a contained change to one component, deletions of unreached code, specs, docs or scripts run none. The whole suite runs only for a release: green once on the release head, then release.
- **Projects:** `flow` (`e2e/flow/`, at most two files at once), `parallel`, `serial` (`SERIAL_SPECS`: clipboard, global shortcut or OS focus). Four workers; fix a load race in the spec, do not lower the workers. One Playwright run at a time on the machine (the queue).
- A mock server listens on `workerPort(base)` or port 0, never a fixed port.
- **No Drey Service:** Drey starts one only for a plugin that brings a part, and none in this repository does. `model-viewer` and `ocr` are off in e2e (`scripts/optional-plugins.json`); remove one from the list when adding its spec.
- After `page.reload()` call `waitForStartup(page)`. Screenshots go to `test-results/`, never into the tree.
- **Pictures:** `npm run shots` builds and writes the handbook's pictures into `docs/manual/img/` and the website's (1800 px wide) into `DREY_SITE_SHOTS` (default `test-results/site/`), from `e2e/shots/`, outside the suite and its block table. Its example vault lies in `C:/Vaults` (`DREY_SHOTS_ROOT`) while it runs, so that no picture shows a path of the machine.
- Leftover services and shells are swept by a preflight; a held `test-results/` entry stops the run and names the folder.

## Allowed red and skipped tests only shrink

**A new red or skipped test is fixed or decided, never added to a baseline without the owner's word.**

- Static: `scripts/skip-guard.spec.mjs` counts skips per file against `scripts/skip-baseline.json` (`.only` never allowed; after a shrink `SKIP_BASELINE_WRITE=1 npm run test:plugin -- scripts/skip-guard`).
- Runtime: `scripts/e2e-baseline.mjs` compares the Playwright report with `e2e/baseline.json` (`red`, `skipped`, `unsteady`); new red/skipped or stale entries fail, so delete the entry in the fixing change. After a few files: `npm run e2e:check`. A skip that depends on the machine: fix the machine, not the baseline.
