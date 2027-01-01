# Drey decisions: excluded and decided against

Read before proposing something new: every line was weighed and decided.
A rejected idea is one line here; reopening one needs the owner's word.

## Excluded ideas

### Product scope, notes and editor

- No embedding retrieval or semantic index (built and removed: hits did not fit, [ADR-0072](../docs/09_architecture_decisions/0072-vault-context-by-text-search.md)); no pause/resume of rebuilds, no job queue for it.
- No other spellcheck engine for now: `nodehun` and `hunspell-asm` were unmaintained when measured, and Chromium's own checker gives suggestions only to its native menu.
- No query over tag roles (all people of a company, all meetings) until a feature needs it.
- Not both `chats/` and the configured folder as chats, and no moving of old chats when the folder changes.
- No dedicated keyword or FTS index: free-text and tag search suffice.
- No dataview.js, no tasks drawn inside the document.
- No text autocomplete, no web clipper, no bookmark management or sync in the browser tab; the in-app browser tab itself stays.
- No Jira integration, no to-do routing.
- No daily-tasks day view, no daily wrap-up, no interview mode, no audio recording for now (Win+H first; local Whisper may be reopened).
- No iPad/iPhone Drey running on the device itself (remote control of the board is separate).
- No stable task ids written into Markdown (built, reverted: permanent noise in the file).
- No save-state colouring of file names; no autosave (manual save stays); a save never adds frontmatter.
- Quick capture stays a slip of paper: one field and one clipping. No choice of folder, no tags field, no AI, no settings beyond its key.
- No "New note from template", no split of templates into whole notes and pieces: a template is always inserted at the cursor, without its header.
- No Templates dock panel, template drag, second template modal, template button, editor snippets or Settings pages for templates and entry format: `Template...` in the slash menu and `/` in the composer.
- A drop writes a link, never inserts the file's contents.
- No floating formatting bar or selection bubble, no toolbar row for formatting: context menu and pinned toolbar.
- No per-surface zoom, Ctrl+wheel/pinch zoom or base-font presets.
- No note headings at their own large sizes or all at text size: H1 one step above text.
- No line numbers inside a drawn table: they do not line up with the number column, so the numbers skip the table.
- No scope tabs in Settings (all devices, this device, this vault): one global list.
- No MRSF package for comments (`@mrsf/markdown-it-mrsf`): Drey reads and writes the format with its own code ([ADR-0113](../docs/09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)).
- No callout as frame only, bar only or neutral fill only: bar plus coloured title on neutral fill.
- No PlantUML server or TeaVM build (content would leave the machine or too heavy).
- No build that ships the diagrams plugin without draw.io, warns only, or fetches it in `dev.ps1`.
- No in-memory copy of all note texts to speed the rename link preview.
- No Bookmarks panel, no backlink count at the foot of a note, no Open windows panel.
- No Actions engine: nothing runs a saved text on an event, and orders at set times are the Crew plugin's. The model may take a skill the owner put into use for a request that fits it (ADR-0181).
- No Meeting import plugin and no meeting-log appointment picker.
- No hand-kept shortcut table: the keybinding registry is the one source.
- No "Ask the Assistant about this" context item or `Ctrl+Shift+A`: the selection rides the next prompt.
- No D-logo tile from the boards: the Drey logo stays.

### Search, layout and window chrome

- No Search and Tasks as two bands in one panel, no tasks as saved search, no single list of tags, notes, tasks and text for one word: Search and Tasks are two panels (ADR-0154).
- No tab row for each automatic column: Drey would move tabs between rows whenever a dock opens (the owner divides instead, ADR-0156). No pin for Pia, no fixed pixel threshold for the pager.
- No empty slots at the band's ends, no ring-shaped pager turn-around, no linear pager with two ends.
- No wider worked column for the lane, no tab strip that moves while every tab fits.
- No complete accent frame on the active tab, no field-grey writing frame; no lit tab as the middle document.
- No cell raster (12x6) for view layouts.
- No panel icons in the title bar, no vertical bar for all panels, no single panel per dock: each dock has its own icon row.
- No menu bar and no logo in the title bar, no single row that also holds the dock icons, no left dock panels on the rail: the left dock would differ from the others, and the title bar needs room to drag the window.
- No third mode beside Dark and Light and no theme file loaded at runtime: a further look is a palette on a mode, so every shipped colour is measured.
- No splash drawn inside the main window: a small window of its own shows before the app is loaded.
- No move of existing daily notes into the notes folder, no second search over it, no question before a switch because of running terminals (ADR-0149).
- No words "unsaved draft" above a note that has no file yet: they annoyed the owner (2026-12-24).
- No rail Work or Agents item, no switchers-only rail, no divider line in the rail.
- No terminal in the three shipped views; a disabled plugin stays off.
- No last-reply buttons always in view, no title that shortens only on hover, no tooltip that returns after a click.
- No time column setting or per-message time in chats.
- No dark counterpart to the Washi theme (Konshi, Urushi); no Drey, Cyberpunk or CodeMirror theme catalog (one palette per mode, contrast-tested).
- No service window inside Drey; the service window is its own app page, not plain DOM; the service is not a headless Electron app that opens a window by itself.
- No free placement of every panel: docks for narrow tools, the band for what needs reading width. A conversation gets no floating window and no strip under the documents.
- The Drey Service settings page is not redrawn as plugin rows.

### Plugins and base architecture

- No xterm.js bundled into the plugin, in an iframe page or as a build exception; no node-pty in the main process, no pipes without PTY, no older prebuilt forks, no `wasm-unsafe-eval` for it.
- No Windows job object around the terminal PTY host: a start-up sweep instead.
- No terminal as an editor tab, no old output above a new shell (only a terminal that still runs comes back with its output), no copy on select.
- No node-pty inside the process of Drey Service, and no terminal host that Drey leaves behind by itself: the first ends with each new version of the service and can take the agents along, the second runs where nobody sees it (ADR-0230).
- No Azure Cloud Shell profile. Nothing lets the model near a terminal's shell (a selection to the Assistant, "explain the last error", a tool that runs a command) without its own decision and ADR.
- No generic service registry between plugins until a fourth provider appears.
- The plugins `blender-bridge`, `blender-crew`, `model-viewer`, `browser`, `drawio`, `ocr` stay in the core: no optional folder, set or repository.
- The browser plugin stays; skills from GitHub stay (in Drey's list of skills, ADR-0235); the Copilot adapter stays (needed at work): never propose removing them.
- `copilot-web` (Playwright driving M365 Copilot) lives only in the private plugins repo (ADR-0040). GitHub Copilot CLI as the Assistant's model is an open concept, not rejected ([concept](../docs/design/open/copilot-for-the-assistant.md)).
- No separate file for secrets and no entry per key in the operating system's credential store: secrets are encrypted in place in the settings file ([ADR-0010](../docs/09_architecture_decisions/0010-app-settings-storage.md)).
- No package source (apt repository) for the Linux deb package: Drey reports a new version and opens the releases page ([ADR-0074](../docs/09_architecture_decisions/0074-github-releases-auto-update.md)).
- One composer Web chip for everything that leaves the machine, not one switch per source; web search is bundled, not only via user-added MCP servers ([ADR-0063](../docs/09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md)).
- No new assistant-only tools beside the MCP ones, no unified-diff edit format, no JSON-Schema library for tool arguments, no higher round cap instead of a closing round ([ADR-0071](../docs/09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)).
- Not every base-loop call takes every registered tool: a call names its groups.
- No lending the conversation view through SDK factories and no responder drawing its own thread: the base draws every conversation ([ADR-0133](../docs/09_architecture_decisions/0133-one-conversation-core-in-the-base.md)).
- No rewrite of the runner in Go and no off-the-shelf orchestrator (Symphony, Gas Town, Paperclip): refactor in TypeScript (Crew's decision 0096).
- No TypeScript re-implementation of dricket writes, claims or transitions; Drey reads files read-only.
- No Zod as contract source: hand-written `parse*` validators stay.
- No file watcher on the ticket store: an uncommitted edit made there by hand goes unnoticed, accepted.
- No migration or old-format readers for old data, chains, boards or personas; nothing is migrated any more.
- No files backend or shadow mode as rollback; no converter for wrong-stages stores, no store checkout inside a notes vault (not supported, Drey treats it like notes).

### Privacy and file access

- Private (Local only) folders are bound per conversation: no per-answer mark, no withheld replay ([ADR-0141](../docs/09_architecture_decisions/0141-one-read-point.md)).
- No "On request" level or request card: an unlisted folder reads as open; the Private list is the protection.
- No marked confirm per answer after a Private read; a conversation that read Private asks before every outside change ([ADR-0141](../docs/09_architecture_decisions/0141-one-read-point.md) rule 3).
- Access to Private is a flag on the connection, not "model on this computer", a model flag or a host list ([ADR-0138](../docs/09_architecture_decisions/0138-private-is-a-connection-flag.md)).
- Folder lists only, no rule per file, no sensitivity label; no per-conversation ask for a folder.
- The owner's own saves are not judged by the access lists.
- A desk answer from a Local only folder is not withheld from his phone: the phone is only a display.
- His own rename of a sidecar that links outside the vault is not blocked.
- No phone or Mission Control "Always for this folder".
- No check of what a crew run reads through a hard link (closes with the sandbox).
- The service does not seal the model keys itself with a native DPAPI module.

### Assistant, Pia and chat

- No clearing of old tool results by the provider (Anthropic's context editing): a beta of one provider, and local models with a small window need it most; Drey does it itself for all.
- No automatic summary and no other model call when a note is opened (built and removed by the owner).
- No composer Vault chip, no automatic pre-turn retrieval: the model searches with its tools; a turn reaches every vault of the workspace.
- No separate Lead persona beside Pia.
- Pia is the only companion: no worker 1:1 back door, no one endless conversation, no relaying every turn through her, no journal note, no free-text journal, no live/comment switch, no skill per work type, no phone note chats at first.
- Pia's context: one `propose` tool with a kind, journal behind a tool not in the always layer, no summary of a chat by a model (owner, 2026-12-27: it costs money and loses what it leaves out; the whole chat goes along as far as the window reaches), per-layer budgets, errands only read-only where enforced.
- No free sessions (a persona in a folder without a ticket).
- No separate run view or composer to talk on a ticket: all talking happens in the chat panel.
- Talking to a worker resumes its own ended session: no transcript copy, no Pia-only log review, no second log, no resume of older or Done tickets, no takeover of a running worker.
- No chat that follows the focus and no pin; no new chat bound to the open document.
- No "long chat" hint or automatic new chat.
- No toast for each plain line of Pia and no result card at every step: only for what needs him or ends a ticket.
- No digest of the manual in Pia's prompt, no general "run any command" for her, no setting changed through a card of hers: tools on demand, typed commands, and she opens the settings page.
- The rule for owner-facing texts is not applied to Pia's ordinary chat: simple answers would grow long.
- No auto-pairing of ticket file and thread across panes.
- No toast chrome in the app and no OS-scheduled reminders while Drey is closed.
- No time behind the due date of a task (`📅 2026-10-14 17:00`): a reminder has its own sign `⏰`, so that Obsidian Tasks still reads the due date.
- No `ask_owner` MCP tool for workers: the `QUESTION:` marker.
- No recommended answer pre-ticked, no Send on every card, no own answer behind a "Comment" row, no field where Enter only breaks the line.
- No "hand the step to another persona" card.
- The architect on a concept is a role name with no persona, no profile chat voice and no name setting.
- No Pia card to apply a released document; concept changes are accepted as tracked changes; no input fields on the card, "Revise" goes to the composer.
- No coaching messages riding the run brief unreviewed.
- Accepting a model proposal pins the persona to the model; no class-only or drop-target option.
- Enter does not send on the phone's soft keyboard.

### Review, concepts and documents

- A change asked for in a conversation is written at once and compared with the text before (ADR-0174): no waiting card for it, no setting to switch that, no proposed-copy tab, no comparison in two columns, no marks a model makes, no tracking of the owner's own typing (the *Track changes* switch is dropped).
- What a model finds by itself is a tracked change: no per-section suggestions, no comparison with an accepted copy.
- Comments sit beside the text and proposals in it, not in a separate panel: no accept-all dialog tree, no author colours, no extra states.
- Each place of a proposed change is decided on its own, also a word renamed in the whole note: no ticking of places before one Accept, no grouping by section, no *Original* display beside the three markup states, no cards over the text.
- A review's comment without a wording is not refused: a remark stays a comment, only the prompt asks for wordings.
- Comments to Pia are sent together with one "Send to Pia", not answered one by one.
- Build takes the concept as it stands: it accepts Pia's open changes, ignores comments, asks no confirmation.
- No review by a fresh session required before a Build and no automatic check of the code against its concept: only on request.
- No Release/Apply/Decompose buttons, no delta chips, no release comparison, no delta against what was built.
- No concept without the concept mark, no empty concept chat when an idea was given, no idea guessed by the app.
- No document-folder hint, typed path, place list, file name field or workspace select in New concept: a folder tree.
- No Decompose button on every note's bar.
- No mechanical rewriting of model output to remove dashes or filler.
- No prompt text per model id, and no new brief written by the runner when the route changes: the start is refused and the brief is written again.
- Newer shipped prompts show in a Default prompts card in Settings, not as a start card or log line.
- No prompt-only rule keeping owner tasks one line: the title is the name `after:` waits by.
- No architecture kept only in a note and copied later: ADRs and documents are changed in the repository as tracked changes.

- After text from others: no question when a folder is opened, no filter or model that judges the text, no "allow for this conversation", no end of the asking while the conversation lasts. What is asked: ADR-0152 and ADR-0225.
- No planned architecture change as YAML or JSON, as a branch with changed pages, or as free text a model compares; no key in it that nothing checks, no list of its pages beside the page lines (ADR-0159).
- C# and Go are not read by an indexer (`scip-*`: runs the project's build), by a parser without types (tree-sitter: guesses by name) or by a native program (stands outside Node's lock) (ADR-0240).

## Won't do (decided against, kept for the record)

### Process

- No changelog, digest, status line or owner-verification markers: git is the history.
- No Git LFS or second repository for pictures; old design material is deleted, git keeps it.
- No finish-line freeze rules.
- No roadmap rows cut in earlier clean-ups come back without a new justification (retrospective per ticket, marks on Assistant-written text, back/forward on every tab, Web Push through Apple, and follow-ups of removed features).
- A project's entries are not archived for not being used in 30 days: use decides only which titles go along in a chat, the search finds the rest, and an entry leaves when it is replaced, deleted or over the cap of 50 ([ADR-0208](../docs/09_architecture_decisions/0208-the-memory-belongs-to-drey.md)).
- Pia is not a part of a plugin: she belongs to Drey, takes the place of the Assistant, can be switched off completely, and plugins only add what she can do (owner, 2026-12-28, in place of his decision of 2026-12-24; [ADR-0204](../docs/09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)). With her off, other programs work with Drey over its MCP server. Of what the Assistant took on, the owner approved on 2026-12-26: an effort level, a name of his choice, the button that asks again with the web, tasks written for it into a note, and web pages it reads and uses in a tab ([ADR-0177](../docs/09_architecture_decisions/0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md)). For drawings he approved on 2026-12-27: it makes a draw.io drawing from Mermaid text and changes one by naming what changes ([ADR-0184](../docs/09_architecture_decisions/0184-the-assistant-changes-drawings-by-names.md)). Not part of the web pages, also not as an option: solving checks for a person automatically, hiding the automation, getting round paywalls.
