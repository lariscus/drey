# 9. Architecture Decisions

The architecture decision records (ADRs) of Drey, one file for each decision, under
[09_architecture_decisions/](09_architecture_decisions/). An ADR says what was
decided, which options were compared and why this one was chosen. It is written
before the decision and closed with it: a later change is a new ADR that replaces
the old one. A missing number belongs to a record that was removed.

| #                                                                                 | Title                                                                                               | Status                         |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------ |
| [0001](09_architecture_decisions/0001-electron-process-split-contextbridge.md)    | The window has no Node access and reaches the system only through one typed bridge | Accepted                       |
| [0003](09_architecture_decisions/0003-multi-document-editor-tab-model.md)         | One service holds all open documents, and one editor view shows the active tab | Superseded by [ADR-0037](09_architecture_decisions/0037-split-view-editor-panes.md) |
| [0005](09_architecture_decisions/0005-tag-first-classification.md)                | The owner's tag assigns the topic, and a model is asked only for entries without one | Superseded by [ADR-0017](09_architecture_decisions/0017-tags-as-labels-and-section-index.md) |
| [0006](09_architecture_decisions/0006-master-document-tag-mechanism.md)           | Each tag has one master document that describes its topic | Superseded by [ADR-0017](09_architecture_decisions/0017-tags-as-labels-and-section-index.md) |
| [0007](09_architecture_decisions/0007-on-save-tag-pipeline.md)                    | Saving a note collects its tags and copies tagged entries to their topics | Superseded by [ADR-0017](09_architecture_decisions/0017-tags-as-labels-and-section-index.md) |
| [0009](09_architecture_decisions/0009-live-preview-decorations.md)                | Notes are formatted inside the editor, as decorations over the Markdown source | Accepted                       |
| [0010](09_architecture_decisions/0010-app-settings-storage.md)                    | App settings are stored in the user data folder, not in the vault | Accepted                       |
| [0014](09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)       | A request to a model has no time limit, and the owner can stop it | Accepted                       |
| [0016](09_architecture_decisions/0016-feature-module-convention.md)               | A feature folder of the core is entered only through its index file | Accepted                       |
| [0017](09_architecture_decisions/0017-tags-as-labels-and-section-index.md)        | Tags are free words in the note text, found through an index of sections | Accepted                       |
| [0018](09_architecture_decisions/0018-manual-refresh-no-file-watcher.md)          | Drey reads outside changes on a refresh and does not watch the folder by default | Accepted                       |
| [0021](09_architecture_decisions/0021-mcp-vault-server.md)                        | Drey offers its note tools to other programs over MCP and asks before they change a note | Accepted                       |
| [0023](09_architecture_decisions/0023-windows-packaging-electron-builder.md)      | The Windows installer and the portable program are built with electron-builder | Accepted                       |
| [0033](09_architecture_decisions/0033-tasks-panel-and-index.md)                   | A task is a line in a note, and the task list is built from the notes | Accepted |
| [0034](09_architecture_decisions/0034-internal-widget-model.md)                   | Panels are described in one registry inside Drey, and there is no plugin runtime | Superseded by [ADR-0044](09_architecture_decisions/0044-runtime-plugin-system.md) |
| [0037](09_architecture_decisions/0037-split-view-editor-panes.md)                  | Documents stand side by side in panes, one document in each, and Drey still has one current document | Accepted |
| 0040 | `copilot-web` provider (Playwright driving the Copilot website) — prototyped on a branch, never merged; the number stays reserved, see `specs/decisions.md`. Never shipped; the provider type left the code in req-477 (2026-11-27) | Not adopted |
| [0042](09_architecture_decisions/0042-in-editor-web-browser-tab.md)                | A browser tab shows its page in a separate web view of the main process | Accepted |
| [0043](09_architecture_decisions/0043-session-history.md)                          | Open tabs and unsaved text come back after a restart | Accepted |
| [0044](09_architecture_decisions/0044-runtime-plugin-system.md)                    | Features are plugins that Drey loads at run time and runs as trusted code | Accepted |
| [0045](09_architecture_decisions/0045-optional-vault-file-watcher.md)              | A file watcher that is off by default reports changes by other programs | Accepted |
| [0046](09_architecture_decisions/0046-wikilinks.md)                                | Notes link to each other by name, with wiki links that are resolved when used | Accepted |
| [0047](09_architecture_decisions/0047-llm-provider-abstraction.md)                 | Every model connection implements one interface, and a router picks it for each call | Accepted |
| [0048](09_architecture_decisions/0048-chats-as-vault-notes.md)                     | The chats of the Assistant are Markdown notes in the vault | Accepted |
| [0049](09_architecture_decisions/0049-live-edit-mode.md)                           | In live edit mode the model changes the open note at once, without a dialog | Superseded by [ADR-0113](09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md) |
| [0051](09_architecture_decisions/0051-multi-vault-registry.md)                     | Several vaults are open side by side, each known by a fixed id | Accepted |
| [0054](09_architecture_decisions/0054-opening-files-from-the-os.md)                | A file outside the vaults opens in place, and the main process decides which files the window reaches | Accepted |
| [0055](09_architecture_decisions/0055-semantic-vault-retrieval.md)                 | The Assistant finds note sections by meaning, with an embedding model inside Drey | Superseded by [ADR-0072](09_architecture_decisions/0072-vault-context-by-text-search.md) |
| [0059](09_architecture_decisions/0059-link-integrity-on-rename.md) | A rename or move in Drey rewrites the links it would break | Accepted |
| [0060](09_architecture_decisions/0060-save-conflicts-and-local-note-history.md) | A save conflict is asked, and a replaced note is kept as a local version | Accepted |
| [0061](09_architecture_decisions/0061-window-first-startup.md) | The window is created while plugins still activate, and requests that need them wait | Accepted |
| [0063](09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md) | The Assistant reaches outside tools through an MCP client, and the owner switches on each source | Accepted |
| [0064](09_architecture_decisions/0064-drawio-diagrams.md) | draw.io ships with Drey as a plugin, and a diagram file is a picture that carries the diagram | Accepted |
| [0065](09_architecture_decisions/0065-git-vaults-source-control-plugin.md) | A vault can be a Git repository, and a plugin works with it through the installed git | Accepted |
| [0066](09_architecture_decisions/0066-office-documents-open-in-their-own-program.md) | Office documents are not shown in Drey, they open in their own program | Accepted |
| [0069](09_architecture_decisions/0069-agentic-vault-exploration.md) | A model with tools may explore the chosen vaults beyond the sections found for it | Superseded by [ADR-0071](09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md), [ADR-0143](09_architecture_decisions/0143-the-model-searches-the-vault-itself.md) |
| [0070](09_architecture_decisions/0070-extended-markdown-dialect.md) | Notes are read in one extended Markdown dialect, in the editor and in the PDF | Accepted |
| [0071](09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md) | The tool loop, the vault tools and the Assistant's prompt are each built once | Accepted |
| [0072](09_architecture_decisions/0072-vault-context-by-text-search.md) | Notes for a question are found by text search, not by an embedding model | Superseded by [0143](09_architecture_decisions/0143-the-model-searches-the-vault-itself.md) |
| [0074](09_architecture_decisions/0074-github-releases-auto-update.md) | Drey updates itself from GitHub Releases and asks before it downloads or installs | Accepted |
| [0080](09_architecture_decisions/0080-fleet-worktrees-home-and-cleanup.md) | A ticket's worktree lies in one visible folder of the tickets folder and is removed through Git | Accepted |
| [0082](09_architecture_decisions/0082-per-vault-files-seam-and-plugin-managed-repositories.md) | A plugin can veto or take over file operations, and can mark a vault it manages | Accepted |
| [0086](09_architecture_decisions/0086-tickets-remote-access.md) | A paired phone can work the ticket board through a server that is off until the owner switches it on | Accepted |
| [0089](09_architecture_decisions/0089-views-saved-layouts-with-their-own-tabs.md) | A view is a named, saved layout with its own tabs | Accepted |
| [0091](09_architecture_decisions/0091-i18n-catalog-for-the-new-surfaces.md) | Texts on screen come from catalogs, read through one ICU runtime | Accepted |
| [0092](09_architecture_decisions/0092-drey-service-the-shipped-background-process.md) | Drey has one visible background process that outlives Drey only when the owner says so | Accepted |
| [0094](09_architecture_decisions/0094-vault-mcp-served-by-drey-service.md) | The note tools of Crew's agents run in Drey Service, so an agent has them while Drey is closed | Accepted |
| [0104](09_architecture_decisions/0104-documents-belong-to-the-project.md) | Documents that steer the work belong to the project, in a folder of a vault | Accepted |
| [0110](09_architecture_decisions/0110-the-chat-transcript-is-a-base-component.md) | The chat transcript is a component of the core that knows only generic entries | Accepted |
| [0111](09_architecture_decisions/0111-one-chat-per-person-and-topic.md) | Pia's chats are kept in one folder per person and topic, with a ticket or "general" as the topic | Accepted |
| [0113](09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md) | Comments and suggested changes are kept in a file beside the note | Accepted |
| [0116](09_architecture_decisions/0116-the-workspace.md) | Drey opens one workspace: a main folder and further folders, defined in a file | Accepted |
| [0118](09_architecture_decisions/0118-pia-lives-in-drey-a-thin-companion-core.md) | Pia lives in Drey's main process, on a thin companion core that modules attach to | Accepted |
| [0122](09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md) | Shells run through node-pty in a process of their own, and the window names only a profile and a folder | Accepted |
| [0124](09_architecture_decisions/0124-pia-s-changes-are-tracked-changes.md) | A model's changes to a note are tracked changes that wait until the owner accepts them | Accepted |
| [0126](09_architecture_decisions/0126-the-simple-flow.md) | A ticket is one session with one profile, planned as a graph and accepted on one card | Accepted |
| [0130](09_architecture_decisions/0130-the-gate-of-pias-access.md) | The owner marks folders, and Drey's core judges every path a model wants against these marks | Accepted |
| [0131](09_architecture_decisions/0131-default-prompts-with-a-personal-and-a-workspace-layer.md) | A shipped prompt takes the owner's additions from a personal and a workspace file | Accepted |
| [0133](09_architecture_decisions/0133-one-conversation-core-in-the-base.md) | Drey's core owns every conversation, and plugins plug into it | Accepted |
| [0134](09_architecture_decisions/0134-one-board-component-for-every-board.md) | One board component draws every board | Accepted |
| [0137](09_architecture_decisions/0137-a-command-a-plugin-runs-is-a-terminal-session.md) | A command a plugin runs is a terminal session | Accepted |
| [0138](09_architecture_decisions/0138-private-is-a-connection-flag.md) | Whether a model may read Private folders is a switch the owner sets on the connection | Accepted |
| [0140](09_architecture_decisions/0140-live-builds-slots-trial-accept.md) | A new build of Drey is tried beside the current one on live data, and the owner accepts or rejects it | Accepted |
| [0141](09_architecture_decisions/0141-one-read-point.md) | One set of rules judges every reader, and a conversation that read Private stays with trusted readers | Accepted |
| [0143](09_architecture_decisions/0143-the-model-searches-the-vault-itself.md) | The model searches the notes itself, and Drey selects none beforehand | Accepted |
| [0145](09_architecture_decisions/0145-drey-service-is-dreys-a-plugin-adds-its-part.md) | Drey Service is Drey's, a plugin adds its part | Accepted |
| [0147](09_architecture_decisions/0147-pia-is-core-crew-is-a-capability-of-hers.md) | Pia and the workspace memory are core, and a plugin adds a capability to her | Rejected |
| [0148](09_architecture_decisions/0148-a-question-that-waits-is-checked-by-code.md) | A question that waits for the owner has one form, and code checks it | Proposed |
| [0149](09_architecture_decisions/0149-a-notes-folder-stands-beside-the-open-project.md) | One notes folder stands beside whichever project is open, and its strictest marks count | Proposed |
| [0152](09_architecture_decisions/0152-a-change-is-asked-after-text-from-others.md) | After a conversation has read text from others, every change of the vault is asked | Proposed |
| [0154](09_architecture_decisions/0154-search-is-part-of-the-core.md) | Search is a part of the core, and Tasks is a panel of its own | Proposed |
| [0156](09_architecture_decisions/0156-the-owner-divides-the-document-area.md) | The documents stand in one row, and the owner sets its widths and divides it into areas | Proposed |
| [0157](09_architecture_decisions/0157-development-states-are-pre-releases.md) | Who chooses Development is offered pre-releases, and nobody an older version | Proposed |
| [0158](09_architecture_decisions/0158-main-points-at-an-element-of-a-web-page.md) | The main process points at an element of a web page, and a plugin takes the note | Proposed |
| [0159](09_architecture_decisions/0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md) | A planned change of the architecture is a Markdown chapter that code checks and weaves into the pages | Proposed |
| [0163](09_architecture_decisions/0163-a-plugin-registers-a-document-that-takes-comments.md) | A plugin registers a document that takes comments, and keeps them itself | Proposed |
| [0164](09_architecture_decisions/0164-drey-service-runs-from-a-folder-of-its-own.md) | Drey Service runs from a folder of its own | Proposed |
| [0165](09_architecture_decisions/0165-own-versions-come-as-updates-with-a-way-back.md) | The owner's own versions come as updates, with a way back | Proposed |
| [0166](09_architecture_decisions/0166-the-architect-gets-lessons-through-one-named-block.md) | The architect and the reviewers of a concept get lessons through one named block | Proposed |
| [0174](09_architecture_decisions/0174-a-requested-change-is-written-at-once.md) | A change the user asks for is written at once, and what a model finds by itself is proposed | Proposed |
| [0175](09_architecture_decisions/0175-guides-a-model-reads-when-it-needs-them.md) | What a model should know of Drey and its plugins stands in guides it reads when it needs them | Proposed |
| [0176](09_architecture_decisions/0176-an-errand-in-a-note-is-started-by-a-press.md) | An errand in a note is found by the program, started by a press, and writes at its one place | Proposed |
| [0177](09_architecture_decisions/0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md) | The Assistant reads a page that needs a browser in a tab of its own, and that tab reaches the web only through a gate in Drey | Proposed |
| [0178](09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md) | Drey fetches the speech program and its voices from a list it ships, when the user presses Install | Proposed |
| [0180](09_architecture_decisions/0180-a-pdf-is-read-by-a-locked-down-program.md) | The text of a PDF is read by a locked-down program of its own | Proposed |
| [0181](09_architecture_decisions/0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md) | A skill in use is a copy that only the owner's press makes | Proposed |
| [0182](09_architecture_decisions/0182-drey-listens-with-a-recognition-program-of-its-own.md) | Drey listens with a recognition program in a process of its own, and the window gets the microphone only while somebody dictates | Proposed |
| [0183](09_architecture_decisions/0183-the-assistant-reads-the-owners-own-web-tabs.md) | The Assistant reads the web tabs the owner has open without asking, and a list in a file of his closes sites | Proposed |
| [0184](09_architecture_decisions/0184-the-assistant-changes-drawings-by-names.md) | The Assistant changes a drawing by naming what changes, and Drey writes the file | Proposed |
| [0185](09_architecture_decisions/0185-a-pause-sends-in-a-conversation-by-voice.md) | In a conversation by voice a plugin sends what stands in the message field, and never answers a card | Proposed |
| [0186](09_architecture_decisions/0186-the-assistant-may-send-a-model-a-picture.md) | The Assistant may send a model a picture, drawn anew by a window of its own | Proposed |
| [0187](09_architecture_decisions/0187-one-voice-for-both-languages-runs-in-a-program-of-dreys-own.md) | One voice reads German and English with a program of Drey's own, over pipes and on the graphics card | Proposed |
| [0189](09_architecture_decisions/0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md) | The Assistant works with a page only after a yes to what it would send, except search forms where the owner allowed them | Proposed |
| [0190](09_architecture_decisions/0190-a-picture-of-the-web-goes-into-a-note-as-a-copy-drey-draws.md) | A picture of the web goes into a note as a copy Drey draws, by the owner's press | Proposed |
| [0191](09_architecture_decisions/0191-a-note-about-an-element-may-go-into-the-open-chat.md) | A note about an element of a web page may go into the open chat | Proposed |
| [0193](09_architecture_decisions/0193-the-assistant-uses-a-tab-of-the-owners-only-after-his-release.md) | The Assistant uses a tab of the owner's only after his release, and on a foreign site it still asks before it fills in or presses | Proposed |
| [0197](09_architecture_decisions/0197-drey-makes-a-plugin-project-and-a-plugin-may-ask-for-an-installation.md) | Drey makes the project of a new plugin, and a plugin may ask Drey to install a package | Proposed |
| [0198](09_architecture_decisions/0198-the-window-of-the-model-limits-a-tool-result-and-a-question-to-the-owner-waits.md) | The window of the model limits a tool result, and a question to the owner waits for his answer | Proposed |
| [0199](09_architecture_decisions/0199-drey-reaches-the-web-through-the-proxy-the-system-names.md) | Drey reaches the web through the proxy the system names, and the gate hands its connections on to it | Proposed |
| [0204](09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) | Pia is part of Drey, and anything else gives her abilities: a folder in the open standard, or a registration over the SDK | Proposed |
| [0208](09_architecture_decisions/0208-the-memory-belongs-to-drey.md) | Pia's memory belongs to Drey, in two compartments of plain files that agents outside Drey read and write too | Proposed |
| [0211](09_architecture_decisions/0211-a-plugin-brings-models-and-drey-lends-them-its-tools.md) | A plugin brings models for Pia, and Drey lends their program its tools for one answer | Proposed |
| [0214](09_architecture_decisions/0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md) | Pia speaks by herself only of what a plugin lists as waiting or broken, in the plugin's sentence and without a model | Proposed |
| [0215](09_architecture_decisions/0215-a-page-outside-drey-shows-the-same-chats-with-pia.md) | A page outside Drey shows the same chats with Pia, answered by the one engine, without Drey's own tools for notes and code | Proposed |
| [0219](09_architecture_decisions/0219-pia-is-switched-by-the-switch-of-her-plugin-at-once.md) | Pia is switched off and on by the switch of her plugin, and it holds at once | Proposed |
| [0223](09_architecture_decisions/0223-a-question-of-pias-can-be-answered-beside-its-chat.md) | A question of Pia's can be answered beside its chat, and an answer from a window is a turn of a window | Proposed |
| [0224](09_architecture_decisions/0224-what-the-owner-asks-to-see-opens-at-once-in-the-window-he-wrote-in.md) | What the owner asks to see opens at once, in the window he wrote in | Proposed |
| [0225](09_architecture_decisions/0225-after-text-from-others-a-change-with-a-way-back-is-not-asked.md) | After text from others, a change of a note that can be taken back is not asked | Proposed |
| [0226](09_architecture_decisions/0226-pia-looks-into-earlier-chats-and-each-is-judged-by-itself.md) | Pia looks into earlier chats, and each one is judged by itself | Proposed |
| [0227](09_architecture_decisions/0227-pia-answers-by-herself-once-all-he-ordered-with-one-message-is-back.md) | Pia answers by herself once all he ordered with one message is back | Proposed |
| [0228](09_architecture_decisions/0228-a-plugin-brings-pictures-into-the-chat-and-asks-inside-the-answer.md) | A plugin's tool can show the model a picture and ask the owner inside the answer, and Blender is an ability of Pia | Proposed |
| [0229](09_architecture_decisions/0229-a-note-draws-a-map-of-places-from-openstreetmap-after-a-press.md) | A note draws a map of places, from OpenStreetMap, after a press | Proposed |
| [0230](09_architecture_decisions/0230-terminals-run-in-a-host-of-drey-service-and-outlive-drey.md) | Terminals run in a host of Drey Service and outlive Drey | Proposed |
| [0231](09_architecture_decisions/0231-word-and-excel-files-are-read-by-a-locked-down-program-and-made-anew.md) | Word and Excel files are read by a locked-down program and made anew by Drey's own code | Proposed |
| [0233](09_architecture_decisions/0233-drey-offers-the-publishers-own-plugins-from-a-private-repository.md) | Drey offers the publisher's own plugins from a private repository | Proposed |
| [0234](09_architecture_decisions/0234-from-the-phone-pia-adds-to-the-daily-note-and-reads-nothing.md) | From the phone Pia may add an entry to today's daily note, and nothing else of the notes | Proposed |
| [0235](09_architecture_decisions/0235-drey-owns-the-skills-and-agents-read-the-version-in-use.md) | Drey owns the skills, and agents read the version in use | Proposed |
| [0240](09_architecture_decisions/0240-go-and-csharp-are-read-by-their-own-compilers-as-webassembly.md) | Go and C# are read by their own compilers, as WebAssembly inside the locked-down program | Accepted |

Decisions not yet written up (relevant spec already fixes them, but the
ADR is deferred to the milestone that actually implements them, per
`CLAUDE.md`'s "fill in incrementally" guidance):

- Storage format: plain Markdown + YAML frontmatter, no database
  (relevant from milestone 2, vault/file access)
