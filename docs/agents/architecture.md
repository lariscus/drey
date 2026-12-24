# Architecture and design decisions: the detail

The binding detail behind the invariants in `CLAUDE.md`. Read the bullet of the area you are about to change. A changed invariant needs an ADR.

## Process and storage

- **No Node in the renderer.** All filesystem and LLM access crosses the `contextBridge` IPC boundary. The main window is sandboxed under a CSP (`electron/content-security-policy.ts`, ADR-0001): no inline script, no `eval`, no renderer `fetch`, frames only from `plugin:` / `drey-asset:`. A page a plugin frames gets `buildPluginPagePolicy`: nothing beyond its own folder, no connection, no remote picture. A feature that needs more widens the policy explicitly; the e2e fixture fails on any violation.
- **No server, no database.** A vault is a folder (may live on OneDrive); plain Markdown plus optional YAML frontmatter is the source of truth (`specs/frontmatter-schema.md`).
- **The folder structure is the user's** (ADR-0017). The app imposes only `templates/`, the daily root (`daily.dir`), a chats folder (indexed like daily), the workspace file `.drey/workspace.md` (ADR-0116) and the hidden `.drafts/` (invisible to tree and indexes). Per workspace main folder, `chats:`, `templates:` and `daily:` override; the predicates in `shared/structural-folders.ts` take the folder.
- **A notes folder beside every project** (ADR-0149, `electron/workspace/notes-folder.ts`): a workspace of the device list named by `notesWorkspaceId`; `VaultStatus.notes` marks its vault. `getActiveVaultId()` stays the project's: what means "the vaults in front" asks `shared/front-vaults.ts`, a daily note `DailyNoteManager` or `VaultService.dailyFolders`. A switch ends nothing that runs; a request keeps the vaults it began with (`VaultCallOptions.reach`), a turn its whole project (`TurnProject`; in a plugin `ctx.conversations.turnProject()`).
- **Manual refresh, plus an opt-in watcher** (ADR-0018, ADR-0045, `vault.watch`, off by default), one watch per folder of the open workspace. A clean tab reloads, a dirty one is marked. On Windows it is one handle per watched folder (`RecursiveFsWatcher`), elsewhere chokidar. That handle blocks renaming a folder above it, so folder rename/move runs inside `VaultWatcher.releaseWhile`; a rename the OS still refuses crosses IPC as `{ ok: false, reason: 'in-use' }`, never as raw error text.
- **Save conflicts are asked, overwrites leave a version** (ADR-0060): `note:save` carries the mtime the tab last saw; on a change main writes nothing and the renderer opens a merge view. `VaultManager.writeFile` keeps replaced text under `<userData>/history/`, never in the vault. A file that is not UTF-8 is never replaced by text, forced or not (`OtherEncodingError`, thrown by `GuardedNoteWriter`; a writer beside it asks `assertUtf8File`), and that writer keeps a byte order mark. A save sets `updated:` only where the note has it and never adds frontmatter (`touchUpdated`).

## Editor and tags

- **One CodeMirror surface** (`src/app/editor/` over `libs/markdown-surface/`). Plugins compose extensions from the host's CM instances (`api.editor.cm`), never their own runtime copy (ADR-0044).
- **Tags are inline `#tag`s**, no frontmatter `tags[]`, never directories. `plugins/tags/` owns the tag data (per-vault index of every heading section, tagged or not, plus prefix colours and rename/merge); the tag chrome (pills, completion, `TagField`) is base. The Find panel is drawn by the tags plugin; other modes register through `api.ui.registerFindMode`. `#task` is reserved; the LLM only suggests tags. The MCP server reads the index through `SectionSearchProvider` and degrades with a clear error when the plugin is off.

## LLM

- **Provider abstraction** (ADR-0047): `LlmClient` plus a per-call `LlmRouter` over `electron/llm/providers/`. Default is the local OpenAI-compatible endpoint; hosted and CLI providers are opt-in, off by default. No hardcoded model id; never assume `/v1/models` exists (the id stays hand-enterable). API keys and MCP env/header values are encrypted (`electron/config-secrets.ts`). **No timeout on generation** (ADR-0014): the user cancels. Node's `fetch` ends a request after 300 s of silence, so every request that waits for a model's text goes through `modelFetch` (`shared/llm`), never the plain `fetch`; it also refuses a redirect to another address.
- **Prompts are English**, and the prompt's source file is the truth.
- **Nothing leaves the machine unasked.** One call is automatic: the update check (ADR-0074, no user content; download and install ask).
- **No vault context by itself:** the model searches with the vault tools; no note rides a request unless attached. **No embedding model, no vector index, no automatic pre-turn retrieval** (ADR-0072, not to be re-proposed).
- **One tool loop, one prompt builder** (ADR-0071): `shared/llm/tool-loop.ts`, through each provider's adapter. Only an offered tool runs, arguments are checked, a failure goes back as `Error: ...` (a tool never fails the ask), one round budget `tools.maxRounds` with a closing round. The system prompt names a tool only when attached; what a tool does belongs in its description. A new layer goes into the assembler's input, never a second builder.
- **Assistant tool groups and MCP client** (ADR-0063): the `tools` config slice has one switch per group, `write: confirm | auto` on writing groups, `approval: ask | allow` on everything leaving the machine. **The composer's Web chip** switches all off-machine tools per question. External MCP servers reach the model as `mcp__<id>__<tool>`; `mcp.enabled` / `mcp.yolo` govern only Drey's own server. Search providers: `packages/web-tools/src/search-providers/`.
- **Context assembler** (ADR-0118, `shared/llm/context-assembler.ts`): pure `assemble(layers, budget)`. The system message holds only identity and standing layers; per-turn blocks ride the owner's turn; over budget the oldest history goes first, never identity. Turn manifests stay local. Web and repository text enters in `<untrusted>` blocks (`shared/llm/untrusted-block.ts`). Note turns of the Assistant are built through it too (the tickets plugin registers layers via `ctx.companion.registerLayers`). `memory.md` is read-only to vault tools (`VaultCallOptions.readOnlyPaths`); a turn proposes memory lines only through `propose`.

## Access to private folders (ADR-0141)

- One read point, two rules (`shared/vault-tools/access.ts`): a *Private* folder is read only by a reader whose connection has *May read private folders*; a *Deny* folder and secret files by nobody; everything else is read. Drey main composes it once in `electron/access/read-point.ts`; in Drey Service `partNotes` hands it to each part (`ServicePartNotes`), and Crew asks only that or `ctx.vault.access` / `folderAccess`, never a list (lint: `cut/no-raw-lists`). A new door to content asks it. `isLocalEndpoint` decides cost and manifest only, never access.
- A conversation that read *Private* stays bound: no turn on a reader without the flag, no memory line, crew proposal, `build`, web or MCP call, or model-written title; its own record reads as *Private*; the composer's draft for it is never written to disk (`draft-keeper.ts`, asked through `ctx.conversations.registerTargetPrivacy`: `private` removes an older copy, `unknown` writes nothing and leaves it); the read is recorded when it happens, whatever becomes of the turn; a change outside *Private* always asks (`ToolScope.writeAsks`).
- In the notes folder the strictest answer of all workspaces counts, not the open one's (`shared/vault-tools/notes-region.ts`, ADR-0149).
- Reads also carry the deny list (`shared/read-deny/`, links judged by target, hard links refused) and every workspace's *Never read* list (`shared/vault-tools/never-read.ts`).
- A mark lies on the folder: `VaultManager.renameEntry` and the copies pass `FolderMarks` (`electron/workspace/access-marks.ts`), which writes the rule for the new name before the change on disk and drops the old one after. A new way to rename or move a folder goes through `VaultManager`. A folder that holds something closed to a tool's caller is not moved by it (`move-holds.ts`), and no tool changes `.drey/workspace.md` (`workspace-file.ts`).
- An answer loads nothing from the network: its Mermaid diagrams are drawn in a sandboxed page whose policy stops every address (`public/diagram-frame.html`, `src/app/transcript/diagram-frame.ts`), and the drawing is checked before it is shown (`diagram-remote.ts`). Do not judge the source by words.

## Vault and repository tools

- **One vault toolset** (`shared/vault-tools/`, ADR-0071): `vault_list|search|read|edit|write|move|delete` plus comments, used by the assistant, Drey's MCP server and the crew workers' vault MCP (ADR-0094; per-worker token carrying the project; no `vault_delete`, calls audited). A new vault capability goes here, never into a plugin twin.
  - `VaultCallOptions`: the turn's vaults scope reading and writing (none = no tools); `tools.vault.write` is `off|confirm|auto`; a deletion is always asked.
  - `vault_search` reads the files (no index); an edit is an exact replacement that must match once.
  - A file open in the editor is read and changed through its tab (`OpenDocsBridge`); main keeps no buffers.
  - A change to an existing Markdown note by the built-in assistant becomes suggestions in its sidecar (ADR-0113).
  - **A change lands inside the vault:** every write, move, delete and comment is judged where it would really land, links followed (`ToolScope.writeRefusal`, `LinkGuardedVault` in `electron/mcp/`). Links out, dangling links, `..` and `:` are refused. A plugin's model tool writes with `insideOnly`. The owner's own saves are not gated.
  - **A plugin closes settings to tools** (`DocumentRoute.closedToTools`, `shared/vault-tools/closed.ts`): asked in `writeRefusal`, by `LinkGuardedVault` for the links a move rewrites, and for `insideOnly` writes. A new way for a model to change a file asks it.
- **Repository tools** (`shared/repo-tools/`: `repo_list|grep|read`, `git_log`): read-only, over the open workspace's repositories with the installed git. Whether a repository path may be shown is one decision, `ReadGate` (`packages/workspace/src/deny/read-gate.ts`): every new door to repository content asks it. A new code-reading capability goes here, never into a plugin. **Pia's own conversation** (SDK `ctx.repoTools`) gets them through `electron/plugin-host/released-repo-tools.ts` (answered by the plugin Crew), only over the repositories the read point releases to that turn's reader (`isRepoReleased`: never one on *Deny*, one on *Private* only with the flag). The host decides the reader (through a harness by the route's own flag, never the Assistant's; a route claim is honoured only from the tickets plugin), the plugin only narrows it, and a remote turn gets none.

## Companion and Drey Service (ADR-0118)

- `packages/drey-service/` is the shell of Drey Service (start, lock, log, control port, sleep, handover, window, stamp). It knows no part: what it runs implements `shared/plugin-api/service-part.ts`, and Crew, in its own repository, is one. Drey's side is `electron/service/` behind `ctx.service` (`shared/plugin-api/plugin-service.ts`): only it starts, adopts, hands over, revives and asks at quit; without a part no service runs. What icon, window and settings page show of a part it says itself (`shared/plugin-api/service-view.ts`); Drey's side names nothing of Crew's trade, not in a comment either. Each key of `config.json` has one owner: `shell-keys.ts`, `setting-owners.ts` (handed over), or the part. `service.lock` and `config.json` are read by services and Dreys of other builds: `lock-compat.spec.ts` holds the format.
- `packages/companion/` (memory store, consent gate, catch-up) is host-neutral: no Drey, Electron, plugin, engine or Node imports; files go through the `CompanionFiles` port. A module under `src/modules/<name>/` imports only `src/core` and itself (ESLint).

## Comments (ADR-0113)

- Sidecar `<note>.md.review.yaml` (MRSF 1.0), never inside the note. It changes only through `CommentFiles` (`shared/review/comment-files.ts`): `SidecarOp`s applied to the file as it stands, under the save lock of its NOTE; never write its whole text. `shared/review/` keeps unknown and foreign fields and YAML comments; Drey's fields are `x_drey_*`. A change of the window waits in `CommentOutbox` (by note, not by tab) until its file has it. The sidecar travels with its file, both notes' locks held (an orphan under the new name is set aside, one left behind is told) and is skipped by tree, index, search and listings while that file is there.
- Anchors never drop: exact text, old line, fuzzy, else *detached*; `selected_text` is never rewritten.
- A suggestion applies whole or not at all, only where the fit rule finds it (`shared/review/place-fit.ts`, same in editor and store); never by line or uniqueness at equal words elsewhere.
- A change is one call's text and reason: a later call of the same author that meets an open change settles it `superseded` whole and carries its reason; one that meets another author's or a hand suggestion is refused.
- Comment tools are offered beside reading tools, gated by neither write rule nor write grant. Plugins use the SDK `comments` seam, never read a sidecar.

## Other programs

- **Office documents** open in their own program (ADR-0066): allowlist `shared/external-document.ts`, re-checked in main; never a tab; `file:` only for allowlisted local documents, never a network share.
- **draw.io** (ADR-0064): the `drawio` plugin hosts draw.io's web app offline in an iframe (`plugin://drawio/webapp/`); diagrams are ordinary `.drawio.svg/.png` images; diagram tabs save automatically.
- **Git vaults** (ADR-0065): the installed git via `execFile`, no shell, one queue per repository, no timeout but cancellable, never a force-push, no rebase/clone/hunk staging. A plugin that rewrote the tree calls `ctx.vault.announceChanges`. `.drafts/` and atomic temp files are never staged, stashed or listed (pathspec exclude, no `.gitignore`).

## Plugins (ADR-0044)

- Base application plus trusted in-process plugins under `plugins/<id>/` (`plugin.json`, `main/`, `renderer/` plain DOM, `shared/`), built by `scripts/build-plugins.mjs` into `dist-electron/plugins/<id>/`. Catalog: the plugin's `strings.en.json` (ADR-0091); keys outside its id need their area in the manifest's `textAreas`.
- Rules that decide something are plain functions in `shared/`, without file or network access, so that a spec can test them alone; the main process gathers the data, calls them and carries out the result.
- The renderer is bundled: it may import its own folder and `shared/` at runtime, never a package, `src/` or `electron/` (the build fails).
- Extension only through base registries and the versioned SDK (`shared/plugin-api/`, gate by the version a manifest `requires`: from 2.0, the split, on a removed or changed member raises the major; until then every change raises the minor); IPC is two fixed channels. A conversation is drawn by the base (`ui.createTranscript`, ADR-0110), never by a plugin's own transcript.
- Disabling disposes the renderer side at once; main side and enabling apply on restart, and at that start its part in Drey Service ends (`electron/service/left-on-parts.ts`): asked first when it has work, never while another Drey is connected.
- Base modules keep the barrel convention (ADR-0016, lint).
- `sample` is dev/test only (`DREY_BUILD_SAMPLE_PLUGINS=1`), the reference for `plugins/TUTORIAL.md`.
- Before you add or change what a plugin contributes, look up that one topic: the table at the top of `plugins/AUTHORING.md` names the section or the file under `plugins/authoring/` (ui, settings, documents, main, models, conversations). Never read them all.

## Views layout

- A view is laid out through `LayoutResolver` (`src/app/views/`) and nowhere else (ADR-0089): `ViewService` picks, `DockService` and `PaneService` hold. A description applies at first showing and *Reset layout*, never over the owner's arrangement; a bad one falls back to the frame with one log line. Clamp numbers live in `dock/dock-clamp.ts`.
