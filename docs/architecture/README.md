# Drey: architecture

Drey is a desktop application for writing and organising notes, and for working on them with AI. It is built on **Electron**: a window drawn with web technology, and a main process that alone has access to files, programs and the network. On this base stands a **small core with plugins**: the core holds what every feature needs, and nearly every feature is a plugin.

This document describes that architecture along the chapters of [arc42](https://arc42.org).

## Drey at a glance

![Drey: the plugins stand on the core. The core has the Shell and the MCP server as its entries, below them the plugin host, the vault toolset, the conversation core and the model connection, and at the bottom the read point and the vault layer](parts.svg)

*Drey is the solid frame. What stands higher uses what stands below it; the few calls that go upwards are listed in [chapter 5](#calls-that-go-upwards). Dashed boxes are neighbours. The violet strip holds the rules that every block follows. A small triangle marks what has a page of its own. The page of a block shows in a picture of the same kind what is inside that block, and so on, level by level.*

You write a note in the **Shell**, the window of Drey. The window has no access to your files. It hands the text to the core, where the **vault layer** saves it into a **vault**, a plain folder of Markdown files. Nearly every feature around the notes, such as tags, tasks or Git, is a **plugin** that you can switch off. Plugins do not know each other. They reach the core through one interface, the **SDK**, and the **plugin host** connects them.

When you ask the Assistant about a note, the **conversation core** keeps the chat, the **model connection** talks to the AI model, and the **vault toolset** holds the tools with which a model reads and changes notes. Before Drey hands content of a folder to a model, the **read point** decides whether that model may see it. [Chapter 8](#inv-sys-05-the-core-decides-what-may-reach-a-model-connection) names the ways that do not ask it yet.

These words are enough to read on. The [glossary](#12-glossary) explains the others, and [All pages](#all-pages) lists what else there is.

## About this document

**Scope:** the Drey application and the plugins that ship with it. Crew, the plugin that runs AI coding agents, has its own document. Crew and the programs and services Drey connects to appear here only where they meet Drey.

**Readers:** developers joining the team, plugin authors, architects deciding where a change belongs, and coding agents making targeted changes.

| Label | Meaning |
|---|---|
| *(none)* | True today and decided. |
| **Target:** … **Today:** … | Intended state, then where it stands now. |
| `⚠ proposed` | Awaits the owner's confirmation. |
| `⚠ inferred` | Intent read from the code; no decision records it. |
| `⚠ open` | Unresolved, with one recommendation. |

## 1. Introduction and goals

Drey is a personal knowledge base on your own computer. You write, link, search and organise notes without a server or an account. The notes are ordinary Markdown files in folders you choose, so every other program can open them, and you can stop using Drey without losing anything.

The same folders can become a workbench for developing software with AI. You ask an assistant about your notes, or hand work to AI coding agents, and you stay the one who decides. This is meant for a single developer as well as for a large organisation.

Drey is modular, so that everyone can put together the tools that suit them, new ones can be added, and a single component can be delivered quickly. A small core provides what every feature needs: the window, the editor, access to files and the connection to AI models. The features on top are plugins that can be switched off, the assistant included.

### Quality goals

| # | Goal | What the owner can count on |
|---|---|---|
| 1 | Notes are never lost | Two writers never silently overwrite each other, and Drey keeps older texts of a note as local versions, within limits ([Saving and history](capabilities/saving.md#the-file-history)). **Target:** a save either completes or leaves the old file; **Today:** a blocked atomic replace falls back to a plain write (chapter 11, row 9). |
| 2 | No lock-in | Every note is a Markdown file that any program can read. Indexes and caches can be thrown away and rebuilt from the files. |
| 3 | Private stays private | A folder marked Private is read only through a model connection the owner trusted with it. Nothing else leaves the machine unless the owner switched it on (a remote image in a note is the known exception, chapter 11, row 2). |
| 4 | Writing is never blocked | Typing, saving and capture do not wait for a model. A save puts the note on disk first and informs the plugins afterwards; a slow plugin therefore delays only the confirmation in the window (chapter 11, row 10). Generation has no time limit and can always be cancelled. |
| 5 | Features come and go without touching the core | A plugin that fails to start is left out and reported while everything else runs. The core works with any plugin absent. |

### Stakeholders

| Role | Concern |
|---|---|
| The owner, who uses Drey and develops it | A dependable daily tool, and an AI workbench that never decides for them. |
| Plugin author | A documented, versioned plugin interface, and a clear refusal when a plugin was written for another major version ([guide](../../plugins/AUTHORING.md)). |
| Developer or architect new to Drey | The structure and its reasons, without reading the code first. |
| Coding agent changing the repository | An unambiguous answer to where a change belongs. |

## 2. Constraints

| Constraint | What it means for Drey |
|---|---|
| Vaults are shared with other programs | A vault is a folder that sync clients, git and other editors also touch, so files change under Drey's feet and Drey cannot lock a vault against them. Writes must tolerate concurrent change (INV-SYS-02) and no private store may hold content only (INV-SYS-01). |
| Models and agent programs are other vendors' | Model ids, availability, streaming formats and retention are not Drey's to set. No model id is hardcoded, a model list may not exist, and a generation can take minutes, so there is no timeout on it. |
| Windows is the shipped platform | Packaging and desktop integrations such as dictation (Windows voice typing) are Windows-specific today. Linux packages are built from the same configuration ([ADR-0023](../09_architecture_decisions/0023-windows-packaging-electron-builder.md)). |
| Other programs stay other programs | Office documents open in their own program, though a model reads and makes Word and Excel files ([ADR-0231](../09_architecture_decisions/0231-word-and-excel-files-are-read-by-a-locked-down-program-and-made-anew.md)), git is the installed git, draw.io is draw.io's own bundled app. Drey does not reimplement them ([ADR-0066](../09_architecture_decisions/0066-office-documents-open-in-their-own-program.md), [ADR-0065](../09_architecture_decisions/0065-git-vaults-source-control-plugin.md), [ADR-0064](../09_architecture_decisions/0064-drawio-diagrams.md)). The owner decided this and it is not revisited feature by feature. |
| The owner's exclusions | Drey has no embedding model and no vector index. Search by meaning was built and removed again, and is not to be proposed anew ([specs/decisions.md](../../specs/decisions.md) records the removal). |

### Rules that hold everywhere

Six rules bind every building block. A change that breaks one of them needs a decision first. They are called invariants; [chapter 8](#architectural-invariants) explains each: why it exists, how Drey keeps it, and where it does not hold yet.

| Rule | In short |
|---|---|
| [INV-SYS-01](#inv-sys-01-notes-are-plain-files-everything-derived-is-rebuildable) | Notes are plain files. Everything derived from them can be rebuilt. |
| [INV-SYS-02](#inv-sys-02-one-guarded-writer-for-notes) | One guarded writer replaces notes. |
| [INV-SYS-03](#inv-sys-03-the-window-has-no-reach-of-its-own) | The window has no access to files, programs or the network. |
| [INV-SYS-04](#inv-sys-04-the-core-and-the-plugins-meet-only-in-registries-and-the-sdk) | The core and the plugins meet only in registries and the SDK. |
| [INV-SYS-05](#inv-sys-05-the-core-decides-what-may-reach-a-model-connection) | The core decides what may reach a model. |
| [INV-SYS-06](#inv-sys-06-nothing-leaves-the-machine-unasked) | Nothing leaves the machine unasked. |

## 3. Context and scope

```mermaid
flowchart LR
    OW["Owner"]
    PA["Plugin author"]
    PR["Programs using Drey's MCP server"]
    D["Drey: core and plugins"]
    CR["Crew (own system, a part of it runs in Drey Service)"]
    VF[("Vault folders")]
    MP["Model connections: local server, hosted API, CLI model"]
    XT["External tool servers and web"]
    GH["Update source (GitHub Releases)"]
    OM["Map pictures (OpenStreetMap)"]
    VS["Voice sources (GitHub, Hugging Face, npm registry)"]
    BT["Build tools for plugins (nodejs.org, npm registry, GitHub)"]
    PL["Publisher's plugins (a private repository on GitHub)"]
    OS["Operating system and other programs"]
    OW -->|writes, searches, asks| D
    PA -->|plugin packages| D
    PR -->|search, read, write| D
    D <-->|read, write files| VF
    D <-->|SDK, access lists, vault toolset| CR
    CR -->|guarded note writes, ticket files| VF
    D -->|chat requests| MP
    D -.->|tool calls, page fetches| XT
    D -.->|version check| GH
    D -.->|squares of a map, after a press| OM
    D -.->|listed files, on a press| VS
    D -.->|Node, packages, on a press| BT
    D -.->|list; a package, on a press| PL
    D <-->|files, trash, file associations| OS
```

Dashed lines exist only after the owner switched the feature on or pressed for it, or for the update check and the look at the publisher's list, which run by themselves.

| Neighbour | What crosses the boundary | Direction and who starts | Contract |
|---|---|---|---|
| Owner | Text, commands, decisions; notes, answers, confirmations | The owner starts | The window ([shared/ipc-api.ts](../../shared/ipc-api.ts) inside) |
| Plugin author | A plugin package, built against the SDK | The owner installs it, or says yes when a plugin hands it over | [Plugin SDK](../../shared/plugin-api/versions.ts), [authoring guide](../../plugins/AUTHORING.md) |
| Programs using Drey's MCP server | Vault search, read and write (a change is confirmed unless the owner switched that off, a deletion always, a comment never); tools plugins register | The program starts; opt-in, loopback only | [electron/mcp/](../../electron/mcp/) ([ADR-0021](../09_architecture_decisions/0021-mcp-vault-server.md)) |
| Crew (plugin id `tickets`) | To Drey: what Crew registers through the SDK, such as panels and tools. To Crew: the access lists, and the code of the read point, the vault toolset and the guarded writer, which Drey Service runs. In the vault: Crew's ticket files, which the vault toolset never serves | Crew registers when it activates, its part for Drey Service included; the core starts or adopts the service, never Crew's plugin | [Plugin SDK](../../shared/plugin-api/versions.ts), [access rules](../../shared/vault-tools/access.ts) |
| Vault folders | Markdown notes, attachments, sidecar files, the workspace definition | Drey reads and writes; other programs change files at any time | [Frontmatter schema](../../specs/frontmatter-schema.md), [workspace definition](../../packages/workspace/src/workspace.ts) |
| Model connections | Chat requests with tool calls, streamed answers, a model list where offered | Drey starts, when a turn or a check runs | [LlmClient](../../electron/llm/llm-client.ts) |
| External tool servers and web | Tool calls a model makes, fetched pages, search queries | Drey starts, per question and with confirmation | [ADR-0063](../09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md) |
| Update source | A version check; on the owner's word a download | Drey starts the check | [ADR-0074](../09_architecture_decisions/0074-github-releases-auto-update.md) |
| Map pictures | The squares of the map the owner looks at, and Drey's name and version | The window, after a press or the owner's setting | [ADR-0229](../09_architecture_decisions/0229-a-note-draws-a-map-of-places-from-openstreetmap-after-a-press.md) |
| Voice sources | The speech program, its voices and the speech recognition, from fixed lists | The owner presses *Install* | [ADR-0178](../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md) |
| Build tools for plugins | Node, the packages of the dev kit's lock file and the Electron a plugin is tried in, as far as they are missing | The owner presses *Create plugin* | [ADR-0197](../09_architecture_decisions/0197-drey-makes-a-plugin-project-and-a-plugin-may-ask-for-an-installation.md) |
| Publisher's plugins | The list of the publisher's plugins; on the owner's word a package. The owner's Git fetches both with its own sign-in | Drey starts the look | [Plugin list](../../specs/plugin-list.md), [ADR-0233](../09_architecture_decisions/0233-drey-offers-the-publishers-own-plugins-from-a-private-repository.md) |
| Operating system and other programs | Files handed to Drey, documents handed back to their own program, the trash, dictation | Either side | [ADR-0066](../09_architecture_decisions/0066-office-documents-open-in-their-own-program.md) |

Crew is delivered on its own and has its own document. Drey Service is Drey's own background process, and Crew runs in it as a part (chapter 7). The plugins delivered with Drey are not neighbours: they are building blocks (chapter 5). Their own neighbours (git, Blender, the shells they start) are reached through them and appear here as the operating system and other programs. What Crew takes from the core is explained in its own document.

## 4. Solution strategy

Two decisions give Drey its shape. The first is the platform: a **desktop application on Electron, split into two kinds of process**. The second is the structure: a **small core with plugins**. All other decisions of this chapter work inside this frame.

### Platform and technology

![The window process with the window blocks of the core and the window parts of plugins stands on the bridge; below it the main process with the core and the main-process parts of plugins; below that files, other programs and the network](platform.svg)

*The two processes of Drey. The upper one draws the interface and has no access to the machine. The lower one has access and draws only the start picture, the system's own dialogs and the web pages of the Browser tab. Every request and every command crosses the bridge. Beside it, the main process serves files to the window under addresses of its own: the page itself, the files of plugins, and files of a vault such as pictures and PDFs.*

| Technology | Its role in Drey | What it brings | What it costs |
|---|---|---|---|
| **Electron** (Chromium and Node.js) | Platform. Chromium draws the window, Node.js runs the main process. | One language on both sides, the editors, diagram and 3D libraries of the web, and full access to files and programs. | A browser is shipped with every installation. Notes can contain foreign HTML, so the window has to be locked down (INV-SYS-03). |
| **TypeScript** | The one language of all parts. | The bridge, the SDK and the stored settings are types that both sides share, so a mismatch fails the build. | Data from outside, such as files or a model's answer, still has to be checked while Drey runs. |
| **Angular** | Draws the Shell, and also Crew's browser pages. | Components, services and dependency injection for the largest block. | Plugins must not depend on its version. They draw plain DOM and never see Angular ([ADR-0044](../09_architecture_decisions/0044-runtime-plugin-system.md)). |
| **CodeMirror 6** | The one editor for notes, code files and plugins. | The text of the note is never converted: formatting is drawn over the Markdown source, and the source is what is saved ([ADR-0009](../09_architecture_decisions/0009-live-preview-decorations.md)). | Everything that looks formatted, such as tables or pictures, has to be built as an extension. |
| **Markdown files** | The store for all content. | Any program can read the notes; no database, no server. | Lists of tags, tasks and links have to be computed from the text ([Large vaults](concepts/large-vaults.md)). |
| **MCP**, an open protocol for tools | Connects models with tools, in both directions: Drey uses external tool servers and offers its own. | Tools need no adapter per vendor. | Every such connection can carry content out, so each is off until the owner switches it on (INV-SYS-06). |

`⚠ open` No document records why Electron and Angular were chosen and what was weighed against them. The table states what the choice brings today, not the reason of that time. Recommendation: the owner adds the reason in one ADR.

### The central decisions

**Two processes, one bridge.** The window draws, the main process acts. One typed interface connects them, and every request of the window goes through it.
- *Why:* notes and answers of models can contain foreign content. A script in them does not run. If one did, it would find what the bridge offers, but no direct way to the disk, to other programs or to an open connection. A security rule is written once, in the main process.
- *Price:* every new ability needs an entry in the interface, a handler and a type ([ADR-0001](../09_architecture_decisions/0001-electron-process-split-contextbridge.md), INV-SYS-03).

**A small core, features as plugins.** The core owns what every feature needs and what must be decided once: window, editor, files, models, conversation. A feature registers itself with the core through a versioned interface, the SDK. 
- *What belongs where:* something is core when other parts build on it, or when a protection depends on it. Everything the owner may want to switch off is a plugin `⚠ inferred`. The calendar, comments and the PDF viewer are in the core today, although the owner cannot switch them off.
- *Why:* a change to one feature must not put the others at risk. Features can be switched off, and new ones can be added.
- *Price:* the SDK has to stay compatible. Plugins run inside Drey's own processes as trusted code. That keeps the interface simple and fast, but a faulty plugin is not isolated ([ADR-0044](../09_architecture_decisions/0044-runtime-plugin-system.md), INV-SYS-04).

**Files are the truth, indexes are caches.** Content and structure stand in the notes. What Drey computes from them can be thrown away: lists and indexes are kept in memory, drawn diagrams also in a cache folder.
- *Why:* the owner can leave Drey, or use other programs beside it, without losing anything.
- *Price:* changes made outside Drey are seen at the next refresh, unless the owner switches on the watcher (INV-SYS-01).

**One interface to all models.** A model is reached through one client interface with an adapter for each kind of provider. Tool calls run through one loop, whichever provider answers. A command-line model gets no tools.
- *Why:* models and vendors change often. A feature must not care which one answers.
- *Price:* what only one vendor offers has to be fitted into the common interface or stays unused ([ADR-0047](../09_architecture_decisions/0047-llm-provider-abstraction.md)).

**One set of vault tools and one decision on access.** The Assistant, other programs and Crew's workers use the same tools to read and change notes. The decision what a model may see is made at one place, the read point (gaps: INV-SYS-05). The owner, not Drey, says which model connection may read private folders.
- *Why:* a second way to the notes would be a second place to forget the check.
- *Price:* a plugin that writes note text into a prompt itself has to ask the read point, and the core cannot force it to ([ADR-0071](../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md), [ADR-0141](../09_architecture_decisions/0141-one-read-point.md), INV-SYS-05).

**The core owns the conversation, plugins answer.** Chats, their storage, the input field and the display are in the core. A plugin only contributes a **responder**, which answers a message.
- *Why:* stopping, titles, costs and the display are built once, and a new responder needs no interface of its own.
- *Price:* a responder can show only what the core's display knows ([ADR-0133](../09_architecture_decisions/0133-one-conversation-core-in-the-base.md), [ADR-0110](../09_architecture_decisions/0110-the-chat-transcript-is-a-base-component.md)). The SDK still has an older way in, the conversation target (chapter 11, row 3).

**Work that outlives the window belongs to Drey Service.** The core has one background process, and it does no work of its own: what runs in it comes in as **parts**, each behind one contract ([service part](../../shared/plugin-api/service-part.ts)). A plugin registers its part and never starts a process for it. Without a part no service starts. Today Crew and the Terminal bring one.
- *Why:* closing Drey ends Drey. What continues is visible as a program of its own ([ADR-0092](../09_architecture_decisions/0092-drey-service-the-shipped-background-process.md)).
- *Why Drey owns it:* the service runs on Electron's program, which Drey brings, its window on Drey's own, and the start with Windows, the icon and the uninstaller are the application's business. Two plugins with a process each would also mean two icons and two rules for quitting.
- *Price:* Drey needs an update path for a second process, and a new version of Drey or of one part makes the whole service hand over (chapter 7).

### How the decisions serve the quality goals

| Quality goal | Reached by |
|---|---|
| 1. Notes are never lost | One guarded writer with conflict check and local versions (INV-SYS-02) |
| 2. No lock-in | Markdown files as the only store, indexes that can be rebuilt (INV-SYS-01) |
| 3. Private stays private | Window without access, one read point, outside connections only on the owner's word (INV-SYS-03, 05, 06) |
| 4. Writing is never blocked | Saving calls no model; a generation can be cancelled at any time |
| 5. Features come and go | Registries and the SDK; a failing plugin is set aside (INV-SYS-04) |

## 5. Building block view

Drey consists of the **core** and the **plugins**. The core has eight blocks. Two of them are entries: the Shell for the owner and the MCP server for other programs. The core is not one process: the Shell and parts of the plugin host and the conversation core run in the window, everything else in the main process. The plugins delivered with Drey are one block inside the system. Crew is delivered on its own and meets the same interface from outside. Beside the core stands Drey Service, a process of its own in which parts of plugins go on without the window. `DreyService` in the main process starts and finds it, and `ServiceHost` runs the parts in it ([Drey Service](building-blocks/drey-service/README.md)). Also beside the core lies the code reader: it says what the code of a commit offers and who uses it, in a process of its own, and nothing in Drey starts it yet ([Code reader](building-blocks/code-reader/README.md)).

![Drey: the plugins stand on the core. The core has the Shell and the MCP server as its entries, below them the plugin host, the vault toolset, the conversation core and the model connection, and at the bottom the read point and the vault layer](parts.svg)

*The same picture as at the beginning. Blue marks an entry, yellow a guard, green a store. The violet strip is not a block; it holds the concepts of [chapter 8](#8-crosscutting-concepts).*

The core keeps five things apart: what the owner sees, what touches files, what decides who may read, what talks to models, and what lets plugins in. Each can change without the others, and the decision that protects private content is written once.

| Block | Runs in | Uses |
|---|---|---|
| Shell | the window | plugin host and conversation core, whose window parts run beside it; vault layer and model connection over the bridge |
| MCP server | the main process | vault toolset, read point, the Shell for the owner's confirmation, and the plugin host for tools that plugins add |
| Plugins | both, each plugin in one of them or in both | the plugin host, through the SDK |
| Plugin host | both | all other blocks of the core, on behalf of a plugin |
| Conversation core | both | model connection, read point, vault layer |
| Model connection | the main process | the providers; it calls the tools that the plugin host hands to it |
| Vault toolset | the main process; Crew runs the same code in Drey Service | read point, vault layer |
| Read point | the main process; Crew applies the same rules in Drey Service | vault layer, to read the marks |
| Vault layer | the main process; Drey Service runs its guarded writer and link rewriter | the files, the operating system |

### Calls that go upwards

In a few places a lower block has to reach a higher one. Mostly the higher block has registered beforehand, or it answers over the bridge, so the lower block does not know who is there. The plugin host is the exception: it calls the Shell directly.

| From | To | Why |
|---|---|---|
| Vault layer | Plugins, through save hooks, change hooks and claims on documents | A plugin has to learn that a note has changed. A document that a plugin claims, such as a ticket, is saved by that plugin. |
| Plugin host | Shell, by direct calls inside the window | A plugin opens documents, registers panels and commands, and shows dialogs. |
| Vault layer | Shell, through a notice over the bridge | Open tabs and file trees follow a changed file. |
| Vault toolset | Plugins, through the registered provider for tasks | The task tools use the index of the Tasks plugin. |
| Vault toolset, MCP server, model connection | Shell, through a request over the bridge | The owner confirms a change or a call to the outside. An unsaved text is read from the open tab. |
| Conversation core, model connection | Plugins, through registered responders and tools | A plugin answers a turn and runs its own tools. |

The blocks are responsibilities, not folders `⚠ proposed`: no document or ADR fixes this cut, and several blocks are spread over more than one folder. The page of each block names its components by their type names in the code and says where the code does not follow the cut.

### Interfaces that others use

The **Plugin SDK** is the versioned contract between the core and its plugins. It consists of the manifest, the interface for the window, the context for the main process, the seams and the version check ([versions](../../shared/plugin-api/versions.ts), [main context](../../shared/plugin-api/main-plugin-api.ts), [renderer](../../shared/plugin-api/renderer.ts), [manifest](../../shared/plugin-api/manifest.ts)). Each plugin gets a context of its own and never an object of the core. For the plugins delivered with Drey the SDK is an internal interface. For Crew, and for packages the owner installs later, it is the outer edge of Drey.

The **MCP server** lets other programs search, read and write the vault, and lists the tools plugins registered beside the vault toolset. It is opt-in, bound to the loopback address, and through the vault toolset its callers never read Private folders (INV-SYS-05).

### Interfaces that Drey uses

**Vault folders** are used through the vault layer as files, in the formats of [specs/frontmatter-schema.md](../../specs/frontmatter-schema.md). **Model providers** sit behind one `LlmClient` with an adapter per backend (local OpenAI-compatible endpoint, hosted APIs, command-line models). **External tool servers and the web** are reached through the MCP client and the web tools, only on the owner's switch. The **operating system** gives the core file associations, the trash, dictation and the window system; it never decides anything. Other programs (git, Office, draw.io) are reached by the Plugins block or handed a file, never reimplemented.

### The blocks one by one

Each paragraph says what a block is responsible for and what stays outside. The page behind the link opens the block: its interfaces, its components and what each of them does, its decisions and its data.

**[Shell](building-blocks/shell/README.md).** The user interface in the window: the frame, the docks, the document area, the editor, settings and commands. It draws what the core offers and gives plugins places to draw. It holds the text of open tabs until it is saved, but no other content, and it asks the main process for everything that touches the machine (INV-SYS-01, INV-SYS-03).
*Components:* `ViewService` and the frame, `KeybindingService` for commands and keys, `SettingsService`, `DockService` for the panels, `PaneService` and `PagerService` for the document area, `FindPanel` for the search, `CommentsService`, `Editor`, `OpenDocsStore` and `EditorService` for the open documents, `PickerService` and other shared widgets, `SessionService`, `VaultService` and `WorkspaceService`, `OpenDocsBridgeService` for requests from the main process.

**[MCP server](building-blocks/mcp-server/README.md).** The entry for other programs on the same computer. It speaks the protocol, treats every caller as a reader without trust and passes calls to the vault toolset. It is off until the owner switches it on.
*Components:* `McpHttpTransport`, the HTTP endpoint; a bridge for clients that start a process; `createVaultMcpServer`, the protocol; `PluginMcpTools`; `McpWriteBridge` and `ToolApprovalBridge`, which ask the owner; `syncMcpHttpTransport`, the switch.

**[Plugin host](building-blocks/plugin-host/README.md).** Finds plugins, checks and starts them, and gives each one its own limited interface to the core. It exists in both processes. It keeps registries of its own, such as the one for kinds of tabs, and fills those of the Shell and the conversation core. A plugin that fails while it starts is set aside, and the others go on.
*Components:* in the window `PluginHostService`, `PluginApiFactory`, registries such as `DocKindRegistry`, and `PluginWidgetHost`; in the main process `discoverPlugins`, `PluginInstaller`, `AskedInstalls`, `OfferedPlugins`, `PluginProjects`, `PluginHost`, the context with `buildVaultContext` and `buildLlmContext`, and registries such as `DocumentRoutes`; between them the plugin SDK.

**[Conversation core](building-blocks/conversation-core/README.md).** Owns the conversations between the owner and a model: the input, the display, the run of a turn, what may be attached, and the chat notes. It does not answer; a responder of a plugin does. Today the Assistant is the only responder. The SDK still has the older way, a conversation target in the window (chapter 11, row 3).
*Components:* `mountComposer`, the input; `ModelConversations`, the open chats; `createTranscript`, the display; `ConversationTurnsService` and `ConversationTurns`, which send and run a turn; `ComposerRegistryService`, where plugins dock; `AttachmentGate`; `ConversationTitleService`; `ConversationTools`; `VaultChatNoteStore`; `assemble`, which fits a prompt into a budget.

**[Model connection](building-blocks/model-connection/README.md).** The way to every model and to the tools and pages outside the machine. It picks the provider for each call, runs the tool calls of an answer in one loop, asks before it calls a web tool or an outside tool server, unless the owner allowed that source, and seals the keys. It never decides which content may be sent, and it sets no time limit on a generation.
*Components:* `LlmClient`, the one form of a call; `LlmRouter`; `LlmTaskRegistry`, which stops a generation; one class per kind of provider, such as `OpenAiCompatProvider`; the dialect adapters; `runToolLoop`; `AssistantToolbox` and `McpClientManager` for tools outside the machine; `runWebSearch` and the web fetch; `sealConfigSecrets` for the keys; `BudgetService`.

**[Vault toolset](building-blocks/vault-toolset/README.md).** The operations a model has on notes and on the code of a workspace. One implementation serves the Assistant, other programs and Crew. It decides whether a change is written, asked first or kept as a suggestion; a deletion is always asked. A model's search compares words with the files, without an index; only a search by tag asks the section index.
*Components:* `VaultTools`, the set as a whole; one function per operation, from `vaultSearch` to `vaultDelete`; `ToolVault`, the port to the files; `LinkGuardedVault`, which keeps every path inside the vault; `RepoTools` and `NodeRepoHost` for code.

**[Read point](building-blocks/read-point/README.md).** Decides whether a given model may read or change a given path, from the marks of the folders and the owner's flag on the connection (INV-SYS-05). The blocks that hand content to a model ask it and act on its answer. The owner's own actions in the editor and the file tree are not judged.
*Components:* `ReadPoint` and `RequestRoute`, who reads; `ToolScope`, the judge of one tool call; `decideAccess`; `accessRefusal`, what a model is told; `PiaAccess`, the lists of a workspace; `placeOf` and `AccessMarks`; `ReadGate` and `DenyList` for files no model reads.

**[Vault layer](building-blocks/vault-layer/README.md).** Owns the vaults, the workspaces and the files in them: every file operation, the guarded save with its local versions, links and comment files when something moves, and the news that files have changed. The Shell, the plugin context, the vault toolset and the conversation core write into a vault through it (INV-SYS-02). A plugin with raw file access can go past it (chapter 11, row 1).
*Components:* `VaultManager`, `WorkspaceManager`, `DailyNoteManager`, `NoteManager`, `GuardedNoteWriter`, `NoteHistoryStore`, `LinkRewriter`, `CommentFiles`, `VaultChangeAnnouncer`, `NoteSweeper`, `SectionIndex` for the search, and `ExternalFileGate` for files outside the vaults.

**[Plugins](building-blocks/plugins/README.md).** Every feature of Drey that is neither core nor Crew. The owner can switch each of them off; Terminal, Blender and Voice are off until the owner switches them on.

- **What they are.** Views over notes (tags, tasks, backlinks, outline, templates), tabs for files (diagrams, browser, 3D models), tools (Git, terminal, OCR, architecture of a project, Blender, Blender for the crew), the Assistant, which answers in chats, and Voice, which reads answers aloud and writes down what the owner says.
- **What they offer.** Panels, kinds of tabs, commands, reactions to a save, settings pages and answers in a chat, all registered through the SDK. They may also offer tools for a model or for the MCP server.
- **What the core gives them.** A context of their own with access to notes, models, settings and the channel between their two parts. Notes written through it pass the guarded writer. A plugin that throws while it starts is set aside, and the rest keeps running.
- **What they must do.** They import nothing from the code of the window or the main process, and no other plugin. Shared code, `libs/` and `packages/` are allowed (INV-SYS-04). They call `judgeRead` for note text they put into a prompt themselves (INV-SYS-05). They look after their own data and processes.

Plugins are trusted code (chapter 11, row 1). [Plugins](building-blocks/plugins/README.md) opens this block and explains what all of them share.

### Which page explains what you know from the screen

This map leads from what the owner can do to the page that explains it and to the blocks that carry it. How to use each of them is described in the [manual](../manual/manual.md).

| What you can do | Where it is explained | Carried by |
|---|---|---|
| **Writing and reading** | | |
| Write a note, save it, get an old version back | [Saving and history](capabilities/saving.md) | Shell, Vault layer |
| Write Markdown that is formatted while you type, with tables, formulas and diagrams | [Drawn blocks in a note](capabilities/drawn-blocks.md) | Shell |
| Link notes, rename and move them | [Links between notes](capabilities/links.md) | Shell, Vault layer |
| See which notes link here | [Backlinks](building-blocks/plugins/backlinks/README.md) | Plugins |
| Comment on a passage, accept or reject suggested changes | [Comments and suggested changes](capabilities/comments.md) | Shell, Vault layer, Vault toolset |
| Begin a note from a template | [Templates](building-blocks/plugins/templates/README.md) | Plugins |
| Have your spelling checked, speak instead of typing | [Spelling and dictation](capabilities/spelling-and-dictation.md) | Shell |
| Write the note of a day, find it in the calendar, use the system-wide key | [The calendar and daily notes](capabilities/daily-notes.md) | Shell, Vault layer |
| Read text from a picture | [OCR](building-blocks/plugins/ocr/README.md) | Plugins, Model connection |
| **Finding** | | |
| Search text and tags, jump to a note | [Search](capabilities/search.md) | Shell, Vault layer, Vault toolset |
| Read everything on one topic, and write on | [The page of a topic](capabilities/topic-page.md) | Shell, Vault layer |
| Replace in many notes, rename a tag | [Changing many notes at once](capabilities/search/changing-many-notes.md) | Shell, Vault layer, Plugins (Tags) |
| See and tick tasks, be reminded | [Tasks](building-blocks/plugins/tasks/README.md) | Plugins |
| See the headings of a note | [Outline](building-blocks/plugins/outline/README.md) | Plugins |
| **The window** | | |
| Arrange tabs, panels and views | [Window management](concepts/window-management.md) | Shell |
| Use commands, menus and keys | [Commands, keys and accessibility](concepts/commands-and-keys.md) | Shell |
| Choose colours and type size | [The look](concepts/the-look.md) | Shell |
| Find everything again after a restart | [What survives a restart](capabilities/saving/restart.md) | Shell |
| Change settings | [`SettingsService`](building-blocks/shell/README.md#settingsservice-the-configuration) | Shell |
| Look at a picture or a PDF, export a note as a PDF | [Pictures and PDF](capabilities/pictures-and-pdf.md) | Shell, Vault layer |
| **Workspaces and files** | | |
| Work with several folders and repositories as one workspace | [`WorkspaceManager`](building-blocks/vault-layer/README.md#workspacemanager-workspaces) | Vault layer, Shell |
| Mark a folder as private | [Private folders](capabilities/private-folders.md) | Read point |
| Have something remembered for later chats | [Pia's memory](capabilities/pias-memory.md) | Plugin host, Plugins (Assistant) |
| Have a task done that stands in a note | [Errands](capabilities/errands.md) | Plugins (Assistant), Vault toolset, Shell |
| Be asked before a change after foreign text was read | [Text from others](capabilities/text-from-others.md) | Vault toolset, Plugins (Assistant), MCP server |
| Open a file from outside the vaults | [`ExternalFileGate`](building-blocks/vault-layer/README.md#externalfilegate-files-outside-vaults) | Vault layer |
| Commit, pull, merge | [Git](building-blocks/plugins/git/README.md) | Plugins |
| **Other content in a tab** | | |
| Draw a diagram | [Diagrams](building-blocks/plugins/drawio/README.md) | Plugins |
| Look at a 3D model | [3D models](building-blocks/plugins/model-viewer/README.md) | Plugins |
| Look at a web page | [Browser](building-blocks/plugins/browser/README.md) | Plugins |
| Use a shell | [Terminal](building-blocks/plugins/terminal/README.md) | Plugins |
| **Working with AI** | | |
| Talk to a model, find the chat again | [Conversations](capabilities/conversations.md) | Conversation core, Plugins |
| Have answers read aloud | [Voice](building-blocks/plugins/voice/README.md) | Plugins, Conversation core |
| Use and write skills and prompts | [Assistant](building-blocks/plugins/assistant/README.md#skillsslashsource-and-turnskills-your-skills-and-prompts) | Plugins |
| Ask the Assistant about notes and code | [Assistant](building-blocks/plugins/assistant/README.md) | Plugins, Vault toolset, Model connection |
| Connect a model, set a budget, use web search and outside tools | [Model connection](building-blocks/model-connection/README.md) | Model connection |
| Let another program use your notes | [MCP server](building-blocks/mcp-server/README.md) | MCP server, Vault toolset |
| Work with Blender | [Blender](building-blocks/plugins/blender-bridge/README.md) | Plugins |
| Let work go on after closing Drey | [Drey Service](building-blocks/drey-service/README.md) | Drey Service, Plugins |
| **Drey itself** | | |
| Switch a plugin on or off, install one | [The life of a plugin](building-blocks/plugin-host/the-life-of-a-plugin.md) | Plugin host |
| Write a plugin | [Plugin host](building-blocks/plugin-host/README.md), and the [guide for authors](../../plugins/AUTHORING.md) | Plugin host |
| Start and quit | [How Drey starts and ends](concepts/start-and-end.md) | all |
| Get a new version of Drey | [Updating Drey](capabilities/updating.md) | the main process |

## 6. Runtime view

### R1 Start, and a plugin that fails

The first instance takes the single-instance lock, shows a splash and builds the core's services. The window is created hidden. Plugin discovery and activation run while the window loads its page, and the window is shown when the renderer reports ready ([ADR-0061](../09_architecture_decisions/0061-window-first-startup.md)). Each plugin activates in its own guard: one that throws is quarantined, the core drops what it registered, reports it and goes on, so goal 5 holds at start. Crew, which is delivered on its own, activates like any plugin and asks for Drey Service. The main process then starts or adopts the service, once all plugins are active; nothing waits for it ([How Drey and the service find each other](building-blocks/drey-service/starting-and-finding.md)).

Who waits for whom at the start, what must be written before the end, and what happens when something hangs is on [How Drey starts and ends](concepts/start-and-end.md).

### R2 A save, and a conflict

```mermaid
sequenceDiagram
    participant S as Shell
    participant V as Vault layer
    participant W as Guarded writer
    participant H as Plugins' save hooks
    S->>V: save(note, text, base time)
    V->>W: write under the note's lock
    alt file changed since base time
        W-->>V: conflict (disk text, time)
        V-->>S: conflict, nothing written
        S->>S: owner merges and saves again
    else unchanged
        W->>W: keep replaced text, replace atomically
        W-->>V: written
        V->>H: note saved
        H-->>V: done, may rewrite content
        V-->>S: new time
    end
```

INV-SYS-02 is kept here. The note is on disk before any save hook runs, but the answer to the Shell waits for every hook, one after another, and a hook may rewrite the content (chapter 11, row 10). If the lock cannot be taken, the save fails with a message and the tab stays dirty.

### R3 A model turn that reads a folder

```mermaid
sequenceDiagram
    actor O as Owner
    participant SH as Shell
    participant CV as Conversation core
    participant RS as Responder (plugin)
    participant PH as Plugin host
    participant MC as Model connection
    participant VT as Vault toolset
    participant RP as Read point
    O->>SH: sends a message
    SH->>CV: start turn
    CV->>RP: judge note, selection, files
    CV->>RS: turn
    RS->>PH: ctx.llm.chat with tools
    PH->>RP: reader of this request
    PH->>MC: chat, pinned to that reader
    MC->>VT: model calls vault_read
    VT->>RP: decide path for this reader
    alt Deny, or Private and no flag
        VT-->>MC: error, no content
    else readable
        VT-->>MC: text, a Private read is reported
        MC-->>RS: answer, bound if Private was read
    end
```

INV-SYS-05 is kept at three points: the attachments are judged, the plugin host fixes the reader when the request starts, and the toolset asks for each path. A Private read is reported back and binds the conversation. A failed tool call goes back to the model as an error text and does not end the turn. The turn ends early when the owner cancels it, or when Settings route the connection elsewhere meanwhile.

### R4 A plugin joins in: registering, being called, answering

The Backlinks plugin shows how a plugin with two parts works with the core. Its panel lists the notes that link to the open one.

```mermaid
sequenceDiagram
    participant M as Backlinks, main part
    participant H as Plugin host
    participant V as Vault layer
    participant W as Backlinks, window part
    participant S as Shell
    M->>H: at start: call me after each save
    W->>S: at start, through the plugin host: a panel
    Note over M,S: later the owner saves a note
    S->>V: save
    V->>H: note saved
    H->>M: the note and its text
    M->>M: update the index in memory
    M->>H: event: links have changed
    H->>W: the same event
    W->>H: ask for the links of the open note
    H->>M: the same question
    M-->>W: answer
    W->>W: draw the list in its panel
```

The vault layer does not know Backlinks, and Backlinks does not know the vault layer. Both know only the plugin host. If the plugin is switched off, its panel goes at once. From the next start on nobody has registered for the save either, and the save runs as before. The two parts of a plugin talk through the plugin host as well, because they live in different processes.

## 7. Deployment view

Drey runs on one computer, for one user. There is no server part. The picture shows the processes on that computer and what they reach.

![The owner's computer with Drey's window process, main process, child processes and plugin processes, Drey Service with its window process, and the vault folders and the user data folder as stores; outside are the model server, the web and the update source](deployment.svg)

*A box in Drey or in Crew's own system is one process or a kind of process. The window process and the main process talk over the bridge. The window process does not touch the folders; it asks the main process.*

| Process | Holds | Started by | What survives when another stops |
|---|---|---|---|
| Main process | The core, and the parts of plugins that need files, programs or models (Crew's included) | The owner starting Drey; a single instance by default | Closing it ends the window and the core's work. Drey Service may continue. |
| Window process | The Shell, and the parts of plugins that draw and react to clicks | The main process | Unsaved buffers are copied aside and restored with the session. |
| Child processes | One job each: the installed git, PlantUML, a command-line model, a speech program | The core or a plugin | They end with their job or with the main process. |
| Processes of a plugin | What a plugin keeps apart from the main process, such as the terminal's shells, or the web pages of the Browser tab | The plugin, or its part in Drey Service | The plugin's own rules. The process with the shells outlives Drey, and ends with Drey Service ([Terminal](building-blocks/plugins/terminal/README.md)). |
| Drey Service | The parts of plugins that go on without the window; today those of Crew and the Terminal | The main process, when a part asks for it and has something to do, or Windows at sign-in. A running service is adopted | With background mode on it outlives Drey as long as a part needs it, and some minutes more. With background mode off it leaves a few seconds after the last Drey, unless a terminal waits for one that crashed. An update that does not change it leaves it alone; otherwise it hands its work over to the new service. How it lives: [Drey Service](building-blocks/drey-service/README.md). |
| Service window process | Drey Service's tray icon and window, from Drey's own executable | Drey Service | It ends with the service. |
| MCP bridge | A stdio adapter for programs that cannot use HTTP | The calling program | Requires Drey's MCP endpoint to be running. |

**Installation and update.** Drey ships as a Windows installer and a portable executable, and as an AppImage and a deb package for Linux ([ADR-0023](../09_architecture_decisions/0023-windows-packaging-electron-builder.md)). The plugins delivered with Drey ship inside it. **Target:** Crew is delivered on its own, outside Drey's installer. **Today:** the installer still carries Crew, its tickets engine, a command-line program its board runs on, Drey Service's window page and the phone page its gateway serves (`electron-builder.yml`; chapter 11, row 11). Further plugins install as packages into the user data folder. The update check runs at start; download, install and restart always ask.

**Packages for a plugin in another repository.** A plugin that lives outside this repository builds against four npm archives made from Drey's own sources: `@drey/plugin-sdk`, `@drey/kernel` (the rules and formats both sides must apply alike), `@drey/companion` and `@drey/ui`. Without them such a plugin would copy the rules of the read point or of the guarded writer, and the copies would drift apart while both write the same files. Each source file belongs to exactly one package and stays a module of its own, so a registry or an error class exists once in a process that loads the packages; for the same reason there is one module format, ES modules. A plugin that bundles them carries its own copy, so state that Drey and a plugin share goes through the SDK or a file, never through a module of the kernel. The archives open only what Crew imports or is to take over ([reviewed.mjs](../../scripts/packages/reviewed.mjs)) and are built on demand (`npm run build:packages`). No release carries them yet, and Crew does not use them: inside this repository it imports by path.

**Where data lives.** The notes and sidecar files are in the vault folders; a workspace's definition is in its main folder under `.drey/`. Everything that is not the owner's content is in the user data folder: the settings (secrets sealed with the operating-system user's key), the vault registry, local note versions, the session and the copies of unsaved buffers, installed plugins and per-plugin configuration. Local versions never enter a vault.

## 8. Crosscutting concepts

A crosscutting concept is a decision that several building blocks have to follow in the same way. This chapter holds the invariants first, then the concepts. A larger concept has a page of its own, always with the same parts: the decision and its problem, who does what, how it works, what a building block must do, what enforces it, and where it does not hold yet. The page of a building block mentions a concept only where the block deviates from it.

### Architectural invariants

Each is told in the same order: the rule, an example of what goes wrong without it, how Drey keeps it, and where it does not hold yet.

#### INV-SYS-01 Notes are plain files; everything derived is rebuildable

The content of a note, its structure and its links exist only in the Markdown file in the vault. Every index, cache or panel's data that Drey derives from notes can be dropped and rebuilt from the files. A plugin may keep other data of its own (settings, its own stores), but never content a note depends on.

The owner moves the vault to a second machine, or deletes Drey's settings folder after a failed update. If tags, tasks or links lived in an index of Drey's, the notes would arrive without them. Because they are written in the text, a refresh restores everything, and any other program can still read them.

Tags are inline `#tag` words, never folders or frontmatter lists; derived data is kept current by the save hook and the vault-change hook and is rebuilt by a full refresh. There is no file watcher unless the owner switches one on, so outside changes are picked up when the owner refreshes ([ADR-0017](../09_architecture_decisions/0017-tags-as-labels-and-section-index.md), [ADR-0018](../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md), [ADR-0045](../09_architecture_decisions/0045-optional-vault-file-watcher.md)). A save never adds frontmatter. The file formats are in [specs/frontmatter-schema.md](../../specs/frontmatter-schema.md).

#### INV-SYS-02 One guarded writer for notes

Every write that replaces a note goes through one writer that keeps the replaced text as a local version, within the history's limits, and replaces the file atomically. A writer that edited from a known state, such as the editor or a paired phone, gets a conflict instead of an overwrite when the file changed meanwhile. The core owns the writer, in whichever process the save arrives.

The owner edits a note on the desk while a phone saves the same note. If each surface compared file times by itself, the two checks could interleave and the later save would silently erase the earlier one. A check kept per surface would also be forgotten by the next surface added.

The check, the version and the replacement happen in one step under a lock per note. The lock works across processes, because the main process and Crew's part in Drey Service use the same writer from [`packages/workspace`](../../packages/workspace/src/note-history/guarded-note-writer.ts). A conflict writes nothing: the Shell shows the text on disk and the owner merges. When the lock cannot be taken, the save is refused rather than done without the check. [Saving and history](capabilities/saving.md) explains the whole path and its limits ([ADR-0060](../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)).

**Today:** Four things weaken the rule.

- Where the file cannot be replaced atomically, the writer falls back to a plain write (chapter 11, row 9).
- Not every replaced text becomes a version, for example when two of the owner's saves follow each other within a few minutes ([what the history keeps](capabilities/saving.md#the-file-history)).
- A file that a plugin saves through a store of its own does not pass this writer (chapter 11, row 6).
- A file outside every vault is checked for a conflict and gets a version, but it is written in place (chapter 11, row 9).

Verified by: [save-race.spec.ts](../../packages/workspace/src/note-history/save-race.spec.ts) (two processes save one note from the same base at once: the later one gets the conflict, and an override keeps the text it replaces).

#### INV-SYS-03 The window has no reach of its own

The window process, with the Shell and the parts of plugins that run in it, has no file, process or network access of its own. Everything of that kind belongs to the main process. The window asks for it over one typed bridge, and the main process serves it the files it may show, such as a picture of a vault.

A cloned vault holds a note with raw HTML, or a model's answer contains a script. If the window could read files or open connections, that content could read the owner's other notes or send them away. Checking in each feature would leave the next feature as the hole.

The window is sandboxed with context isolation and without Node. Its page runs under a content policy that allows scripts only from the app's bundle and plugin directories, no inline script, and no network connection from a script. A page of its own that a plugin shows in a frame, such as the diagram editor, is served with a policy that keeps every load inside the plugin's folder. Raw HTML in notes passes an allowlist sanitizer. One script exposes `window.dreyApi`, whose shape is [`shared/ipc-api.ts`](../../shared/ipc-api.ts); plugins share two fixed channels, and lint forbids Node imports in the window part of a plugin ([ADR-0001](../09_architecture_decisions/0001-electron-process-split-contextbridge.md)). The slip of quick capture is a second window under the same rules, with less: a page, a bridge and an origin of its own, and only the few calls it needs ([The calendar and daily notes](capabilities/daily-notes.md#quick-capture)). Its pages get few of Chromium's permissions: the clipboard, notices, full screen, and the microphone for the main window's own page while somebody dictates; the rest is refused. The window of Drey Service gets none. The picture desk is a window that is never shown and has less still: no bridge and no network, one file at a time, and it is closed after each ([Pictures and PDF](capabilities/pictures-and-pdf.md#a-model-looks-at-a-picture)).

**Today:** The policy lets the window request remote images (chapter 11, row 2).

Verified by: [content-security-policy.spec.ts](../../electron/content-security-policy.spec.ts) (scripts only from the bundle and plugin directories, no inline scripts, everything unnamed denied; a plugin's page names no address outside the plugin); [page-permissions.spec.ts](../../electron/page-permissions.spec.ts) (which page gets which permission, and that the window of Drey Service gets none). The sandbox flags are set in [main-window.ts](../../electron/main-window.ts) and, for the picture desk, in [desk-window.ts](../../electron/pictures/desk-window.ts), and have no test of their own.

#### INV-SYS-04 The core and the plugins meet only in registries and the SDK

The core imports no plugin and knows no plugin's behaviour, whether the plugin is delivered with Drey or on its own. It reaches a plugin only through what the plugin registered in a core-owned registry. A plugin reaches the core only through the SDK and the shared code and packages, never through the code of the window or the main process or through another plugin.

A feature written straight into the core, or a plugin that imports another plugin's file, makes that feature impossible to switch off and every later change a change to two parts. Rules written in a guide are broken in the first rushed change.

For every place where a feature can appear (a panel, a command, a kind of tab), the core keeps a list, called a **registry**. Such a place is called a **seam**. Plugins enter themselves in these lists, the core's own panels do the same, and the core shows what the lists hold. Code that asks a registry must be ready for the answer that nobody is there. A plugin built for another major version of the SDK is not loaded. Lint checks the imports in both directions, and the plugin build checks the part that runs in the window ([ADR-0044](../09_architecture_decisions/0044-runtime-plugin-system.md), [ADR-0016](../09_architecture_decisions/0016-feature-module-convention.md)).

**Today:** The core names Crew in a few places and the core's catalog types name every plugin (chapter 11, row 4). Within a major version the SDK also drops members, not only adds them (chapter 11, row 13).

Verified by: [eslint.config.mjs](../../eslint.config.mjs) (the core's layers, `shared/` and every plugin carry import restrictions in both directions; the type-level catalog import is the one allowed exception).

#### INV-SYS-05 The core decides what may reach a model connection

**Target:** Before content of a folder reaches a model, the core's read point decides whether it may, whichever way the content takes. A folder marked Deny reaches no model. A folder marked Private reaches only a trusted connection, a model connection the owner marked as trusted with private folders. Everything else is read. The core owns this decision; plugins, Crew included, apply it and keep no rule of their own.

The owner marks `clients/` Private and works with a local model the owner trusts. Later the owner switches the same conversation to a hosted model. If the check guessed from the address whether a model is local, a loopback proxy to a hosted service would pass and a trusted company tenant never could. If every plugin judged on its own, the one that forgot would leak the folder, and the mistake would show only when the content has left.

The owner marks folders in the workspace and marks each model connection that may read Private ones. One set of rules, the read point ([`ReadPoint`](../../electron/access/read-point.ts) over [`access.ts`](../../shared/vault-tools/access.ts)), turns both into the answer "open" or "closed" for one path and one request. The parts of the core that hand content to a model ask it: the vault toolset, the attachments of a message, the MCP server, and the tools of a plugin's model call. A conversation that has read a Private folder is **bound**: it continues only on connections that may read Private, and it cannot use the web. [Private folders](capabilities/private-folders.md) explains the marks, the binding and the limits ([ADR-0138](../09_architecture_decisions/0138-private-is-a-connection-flag.md), [ADR-0141](../09_architecture_decisions/0141-one-read-point.md)).

**Today:** Some ways to a model do not ask yet.

- Some texts of Crew reach a model without the question: a ticket's text, the profiles, a quickly captured idea; its own document names them.
- A vault that belongs to no workspace has no marks, so nothing in it is closed.
- A plugin that writes note text into a prompt itself must call `judgeRead`. The core cannot see where that text came from (chapter 11, row 5).
- A tool that a plugin adds to the MCP server is called without the read point (chapter 11, row 5).
- The binding is kept by each plugin that answers, not by the conversation core (chapter 11, row 3).

Verified by: [access.spec.ts](../../shared/vault-tools/access.spec.ts) (a connection reads Private only with the owner's flag and never by its address; Deny stays closed; unreadable lists close the workspace).

#### INV-SYS-06 Nothing leaves the machine unasked

**Target:** Drey opens no connection that leaves the machine on its own, apart from the update check, the look at the publisher's plugin list that goes with it, the question for a newer version of the GitHub sources of skills the owner added, asked when he opens his skills, and Crew reading how much of the allowance is used, of its accounts and of the sign-ins of agent programs it finds on the computer, and no note content reaches a model, web tool, tool server or program the owner did not switch on. The owner decides each.

A feature quietly fetches a page or posts a note to a hosted model on first start. Notes are the owner's private writing; once content has left, no later setting takes it back. Because a script of the window cannot connect (INV-SYS-03), every outbound path but the pictures of a page is in the main process and can be listed.

The default model connection is a local endpoint; hosted models, command-line models and models of plugins are opt-in and off by default. The program behind a model of a plugin calls the tools over a loopback server that lives for one answer, with a key of its own ([ADR-0211](../09_architecture_decisions/0211-a-plugin-brings-models-and-drey-lends-them-its-tools.md)). Web search, web fetch and external tool servers need their own switch, a per-question Web chip in the composer and, unless set to allow, a confirmation showing the call. A page that needs a browser opens in a tab of the Assistant's, whose scripts reach the public web only through a gate in Drey ([ADR-0177](../09_architecture_decisions/0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md)). It is filled in and pressed there only after he saw what would be sent ([ADR-0189](../09_architecture_decisions/0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md)). The web tabs the owner has open are read under the same switches, except the sites on his list ([ADR-0183](../09_architecture_decisions/0183-the-assistant-reads-the-owners-own-web-tabs.md)). Drey's own MCP server is opt-in and bound to the loopback address, and asks each program for a key of its own if the owner wants that. The map of a `map` block asks OpenStreetMap for the area it shows only after a press, or by a setting that never holds for a private note or a chat ([ADR-0229](../09_architecture_decisions/0229-a-note-draws-a-map-of-places-from-openstreetmap-after-a-press.md)). The update check sends no note content, and download, install and restart always ask. The speech program and its voices are fetched only when the owner presses *Install* ([ADR-0178](../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md), [ADR-0047](../09_architecture_decisions/0047-llm-provider-abstraction.md), [ADR-0063](../09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md), [ADR-0074](../09_architecture_decisions/0074-github-releases-auto-update.md), [ADR-0021](../09_architecture_decisions/0021-mcp-vault-server.md)).

**Today:** A remote image in a note is requested when the note is drawn (chapter 11, row 2). A browser tab of the last session that is on screen at start loads its page; the others load when they are first shown. A plugin is trusted code and could open its own connection (chapter 11, row 1).

### Concepts with a page of their own

| Concept | The decision in one sentence |
|---|---|
| [Window management](concepts/window-management.md) | A view describes what stands in the fixed regions of the window; one component brings its layout to the docks and the documents. |
| [Text and languages](concepts/text-and-languages.md) | The code names a text; the sentence stands in a catalog that belongs to the part that shows it. |
| [The look](concepts/the-look.md) | Colors and sizes are names with one place for their values, so the parts of the window follow the theme. |
| [Commands, keys and accessibility](concepts/commands-and-keys.md) | Plugins register commands, only the Shell listens for their keys, and the owner's own key wins. |
| [Errors and the log](concepts/errors-and-the-log.md) | An error is contained where it happens, reported to whoever can act, and written into one log. |
| [Large vaults](concepts/large-vaults.md) | The window does not wait for the notes, and one shared pass reads them for all plugins. |
| [When a stored format changes](concepts/stored-formats.md) | A file in a vault works between older and newer versions; a file in Drey's own folder is readable by the next version. |
| [How the architecture is guarded](concepts/guards.md) | A rule that a machine can check is checked by a machine before a change is taken over, not left to a review. |

### Further concepts

**Trust and access.** Three kinds of trust meet in the core. The window is untrusted (INV-SYS-03). Plugins are trusted code with the owner's operating-system identity (INV-SYS-04); nothing in their manifest restricts them. Model connections are trusted per owner decision (INV-SYS-05). A new way for vault or repository content to reach a model asks the read point instead of growing a rule of its own.

**A model's change to a note.** A model never writes a note unseen unless the owner set the write rule to automatic. The rule is `off`, `confirm` or `auto` per tool group; a deletion is always asked; a change to an existing Markdown note by a built-in responder becomes a suggestion in the note's sidecar instead of a write ([ADR-0113](../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md), [ADR-0071](../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)). Whatever lands is written by the vault layer (INV-SYS-02).

**Persistence and recovery.** A file the core must not lose is replaced atomically through one function, `atomicWriteFile`: a crash leaves the old file or the new one, except where the atomic route is blocked and the function falls back to a plain write (chapter 11, row 9). A damaged settings file, of the core or of a plugin, is moved aside. One that cannot be read, because another program holds it, stays as it is, and a copy is made before anything is written over it. Either way Drey runs on defaults and tells the owner which file it is. Settings that a newer Drey has written survive a save by an older one. Open tabs are restored from the session, with copies of unsaved buffers, also from a list of tabs that is damaged; an untitled tab is kept in a hidden `.drafts/` folder at exit. Local versions are the recovery for an overwritten note.

**Configuration and secrets.** The settings are one readable file under the user data folder; API keys, the keys of Drey's MCP server and the secret values of external tool servers are sealed in it with the operating-system user's key and plain in memory. Every search provider has its own key, and every model provider one per address, which is sent to no other address. A sealed value that cannot be opened becomes empty and the owner is told; a provider's key stays sealed in the file until a new one is entered.

**Plugin interface.** The core's own features and the plugins join in by the same way: they register at a seam, a place the core keeps a list for (INV-SYS-04). Nobody being registered is a normal state, and code that asks a registry handles it. [Scenario R4](#r4-a-plugin-joins-in-registering-being-called-answering) shows the way in motion. The most important seams are:

| A plugin registers | The core then |
|---|---|
| a panel, a kind of tab, a settings page, a status item | shows it and gives it a place to draw |
| a command | offers it in the palette and for a key; a row in a menu is registered separately |
| a save hook or a change hook | calls it after a note was saved or files have changed |
| the provider for search or for tasks | asks it: search for the window and for models, tasks for models. There is one of each |
| a responder | hands it the turns of a conversation |
| tools | offers them to a model or to other programs |

**Concurrency and cancellation.** One turn runs at a time per chat: the composer holds back a second message, and the Assistant queues the turns of a chat note. The conversation core does not enforce it. Every generation can be stopped. The core's own writes are recorded in an own-write ledger so the opt-in watcher does not report them as outside changes. A request keeps its connection from start to end and stops before the next round if Settings route it elsewhere.

## 9. Architecture decisions

Only decisions in force, grouped by topic. An ADR is closed: a new decision gets a new one.

**Core and plugins**
- [ADR-0044](../09_architecture_decisions/0044-runtime-plugin-system.md): runtime, in-process, trusted plugins behind a versioned SDK; the origin of the core and plugin split.
- [ADR-0016](../09_architecture_decisions/0016-feature-module-convention.md): a folder of the core is entered through its index file.
- [ADR-0061](../09_architecture_decisions/0061-window-first-startup.md): the window loads while plugins activate.
- [ADR-0091](../09_architecture_decisions/0091-i18n-catalog-for-the-new-surfaces.md): user-visible strings come from catalogs.
- [ADR-0197](../09_architecture_decisions/0197-drey-makes-a-plugin-project-and-a-plugin-may-ask-for-an-installation.md): Drey makes the project of a new plugin, and asks the owner when a plugin hands it a package.

**Process and platform**
- [ADR-0001](../09_architecture_decisions/0001-electron-process-split-contextbridge.md): sandboxed window, one bridge, a content policy.
- [ADR-0023](../09_architecture_decisions/0023-windows-packaging-electron-builder.md): Windows packaging.
- [ADR-0074](../09_architecture_decisions/0074-github-releases-auto-update.md): updates from GitHub Releases. Drey looks by itself, and asks before it downloads or installs.
- [ADR-0178](../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md): the speech program and its voices from a fixed list, on a press.
- [ADR-0182](../09_architecture_decisions/0182-drey-listens-with-a-recognition-program-of-its-own.md): the speech recognition in a process of its own, the microphone only while somebody dictates.
- [ADR-0185](../09_architecture_decisions/0185-a-pause-sends-in-a-conversation-by-voice.md): in a conversation by voice a plugin sends what stands in the message field, and never answers a card.
- [ADR-0187](../09_architecture_decisions/0187-one-voice-for-both-languages-runs-in-a-program-of-dreys-own.md): one voice for German and English, in a program of Drey's own over pipes.

**Notes and workspace**
- [ADR-0017](../09_architecture_decisions/0017-tags-as-labels-and-section-index.md): topics are inline tags over a rebuildable index.
- [ADR-0018](../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md), [ADR-0045](../09_architecture_decisions/0045-optional-vault-file-watcher.md): refresh when the owner asks, an opt-in watcher.
- [ADR-0060](../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md): conflicts are asked, overwrites leave a version.
- [ADR-0059](../09_architecture_decisions/0059-link-integrity-on-rename.md): links are rewritten on rename.
- [ADR-0113](../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md): comments and suggestions are sidecar files beside the note.
- [ADR-0116](../09_architecture_decisions/0116-the-workspace.md): a workspace is a main folder plus sources, carries the access lists.

**Models and disclosure**
- [ADR-0047](../09_architecture_decisions/0047-llm-provider-abstraction.md): one provider abstraction, local by default.
- [ADR-0014](../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md): no timeout on generation, always cancellable.
- [ADR-0063](../09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md): tool groups, the Web chip, opt-in tool servers.
- [ADR-0071](../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md): one vault toolset, one tool loop.
- [ADR-0138](../09_architecture_decisions/0138-private-is-a-connection-flag.md), [ADR-0141](../09_architecture_decisions/0141-one-read-point.md): Private is a flag on a connection, decided at one read point.
- [ADR-0021](../09_architecture_decisions/0021-mcp-vault-server.md): the vault MCP server for other programs.

**Conversation**
- [ADR-0133](../09_architecture_decisions/0133-one-conversation-core-in-the-base.md): the core owns the conversation, plugins answer (status open, chapter 4).
- [ADR-0110](../09_architecture_decisions/0110-the-chat-transcript-is-a-base-component.md): one transcript component.

**Other programs**
- [ADR-0064](../09_architecture_decisions/0064-drawio-diagrams.md), [ADR-0065](../09_architecture_decisions/0065-git-vaults-source-control-plugin.md), [ADR-0066](../09_architecture_decisions/0066-office-documents-open-in-their-own-program.md): other programs stay other programs.

## 10. Quality requirements

**QS-01 A conflicting save** (goal 1). The owner's phone and desk save one note from the same earlier state at the same moment. The later save gets a conflict and writes nothing; the earlier text stays; an override keeps the text it replaces. Delivered by INV-SYS-02. Verified by: [save-race.spec.ts](../../packages/workspace/src/note-history/save-race.spec.ts).

**QS-02 An interrupted write** (goal 1). Power is cut while a note is saved by the atomic route. After restart the file holds the old text or the new one, never a part; where the atomic route was blocked and a plain write took over, this is not guaranteed. Delivered by atomic replacement ([safe-file.ts](../../electron/safe-file.ts)).

**QS-03 Leaving Drey** (goal 2). The owner deletes Drey's user data folder and opens the vault in another editor: every note, tag, link and comment is intact. After reinstalling, one refresh rebuilds all indexes. Delivered by INV-SYS-01.

**QS-04 A hosted model asks for a Private folder** (goal 3). A request on a connection without the owner's flag asks the vault toolset to read a file in a folder marked Private. The call returns an error without content and a Deny folder stays closed to every connection. Delivered by INV-SYS-05. Verified by: [access.spec.ts](../../shared/vault-tools/access.spec.ts) (the flag rule and the closed Deny folder).

**QS-05 A session with default settings** (goal 3). **Target:** With no setting changed, editing, searching and using the Assistant on a local model opens no connection that leaves the machine except the update check and, where Crew has accounts, its reading of their usage. **Today:** a note with a remote image requests it when drawn (chapter 11, row 2). Delivered by INV-SYS-06.

**QS-06 A stalled model** (goal 4). The model server stops answering mid-generation. Typing, saving and capture continue, and the owner cancels the generation; nothing times it out. Delivered by the save path having no model call (R2) and by [ADR-0014](../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md).

**QS-07 A failing plugin** (goal 5). A plugin throws while activating. Drey starts, the plugin is reported as failed, what it registered is removed and every other plugin works. Delivered by quarantine (R1).

**QS-08 A new feature** (goal 5). A plugin author adds a feature with a panel, a command and a reaction to saves. The feature is one new folder or package, and no file of the core changes. Switching it off removes its panel and its command at once, and its reaction to saves at the next start. Delivered by INV-SYS-04 and R4. **Today:** a plugin that ships with Drey is also named in the core's type of all text catalogs (chapter 11, row 4).

**QS-09 A large vault** (goal 4). The owner starts Drey with many thousands of notes. The window can be used while the lists of tags, tasks and links are still filling. Delivered by the shared pass over the notes ([Large vaults](concepts/large-vaults.md)). `⚠ open` No target time or size is recorded. Recommendation: fix one vault size and one start time, and measure them before a release.

## 11. Risks and technical debt

Rows 1 to 8 are ordered by severity; rows 9 to 14 are medium.

| # | Risk or deviation | If it occurs or stays | Handling |
|---|---|---|---|
| 1 | Plugins are trusted in-process code, and nothing restricts them. | A faulty or hostile plugin can read any vault, open any connection and write any file with raw file access, outside INV-SYS-02, INV-SYS-05 and INV-SYS-06. | Accepted by [ADR-0044](../09_architecture_decisions/0044-runtime-plugin-system.md). The invariants hold for the core's paths and for plugins that use the SDK. |
| 2 | The window's content policy allows remote images (`img-src` includes `http:` and `https:`). | A note with a remote image makes the window request it when drawn, which tells the image's server that and when the note was opened. INV-SYS-03 and INV-SYS-06 hold for scripts and connections but not for this. `⚠ open` | Recommendation: load remote images only after the owner allows them for a note or a vault, otherwise draw a placeholder. |
| 3 | The binding of a conversation that read Private lives in the plugin that answers, today the Assistant, and the SDK still takes conversation targets beside responders. | A new responder must re-implement the binding or its conversation can leave Private content to an untrusted connection. [ADR-0133](../09_architecture_decisions/0133-one-conversation-core-in-the-base.md) is not recorded as complete. `⚠ open` | Recommendation: move the bound state and its refusal into the conversation core, so a responder gets it by default, and update [ADR-0133](../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)'s status. |
| 4 | The core names Crew, which is delivered on its own. The service window shows Crew's sessions, accounts and load, and the code for comments and chat notes knows the name Pia, because older files hold it. The type of all text catalogs names every plugin, Crew included. | The core cannot be built without Crew's pieces, and removing Crew is not a plugin switch-off alone, against INV-SYS-04. `⚠ open` | Recommendation: let the service window show only what a part hands it through the part contract, and move the catalog keys into the plugin. |
| 5 | The disclosure decision has gaps in its enforcement: without any workspace there are no lists; a plugin that composes prompt text must call `judgeRead` itself; a tool a plugin registers on the MCP server is called without the read point's options; Crew's paths are listed in its own document. | A plugin that sends vault text to a model without calling `judgeRead` discloses Private content to any connection. | The first two are by design today; recommendation: add a lint or spec that fails when a plugin sends vault text to `llm.chat` without calling `judgeRead`. |
| 6 | A file a plugin saves through its own store (Crew's ticket documents) does not pass the guarded writer. | Such a file has no local version and no conflict check from the core. | Owned by the plugin; Crew's rule is in its document. |
| 7 | The read point and the vault layer each live in several folders, and the workspace file still names the access lists with the older key `pia:` and the state `local` in code. | New contributors miss a part of the rule; the code word `local` is read as "on this computer", which is the wrong guess [ADR-0138](../09_architecture_decisions/0138-private-is-a-connection-flag.md) removed. | Recommendation: rename in code to match the glossary when the next change touches them. |
| 9 | The atomic replace falls back to a plain in-place write when another program holds the file or when no temporary file can be made beside it; files outside every vault are always written in place. | A power cut during the fallback can leave a partial file; goal 1 and QS-02 hold only for the atomic route. | Accepted so that a save that worked before never fails; the versions are the recovery. |
| 10 | The save's answer waits for every plugin's save hook, in turn and without a time limit, and a hook may rewrite the saved content. | A slow or stuck hook delays the Shell's reply and the next edit's base time, though the file is already on disk. | Recommendation: hooks return at once and do slow work afterwards. |
| 11 | Crew, delivered on its own by decision, is still part of Drey's installer: the installer carries Crew's plugin, its tickets engine, a command-line program, the service window page and the phone page (chapter 7). | Drey and Crew cannot be released, versioned or removed separately; every Drey release ships Crew's code. | Target: Crew's own release. Recommendation: take them out of `electron-builder.yml` together with the move named in row 4. |
| 12 | A plugin that ships with Drey cannot be delivered on its own. Only a new plugin can be added alone, from a package; a package with the id of a shipped plugin is refused, and at start the shipped copy wins. | A fix or feature in one shipped plugin waits for the next Drey release, against the aim in chapter 1 that a single component can be delivered quickly. `⚠ open` | Recommendation: let an installed newer version of a shipped plugin take its place when it fits the SDK version, with the shipped copy as the fallback. |
| 13 | That a removed or changed member of the SDK raises the major version is a rule that nothing checks. | A plugin installed from a package can break at an update of Drey without a message that names the reason, if somebody forgets it. | The rule stands in `shared/plugin-api/versions.ts` and in the guide for plugin authors. A forgotten new member is found by `versions.spec.ts`. |
| 14 | About fifty files of the window import each other in a ring, across dock, editor, plugin host, settings, title bar and views. [check-cycles.mjs](../../scripts/check-cycles.mjs) keeps the ring from growing. | None of these parts can be understood, tested or moved without the others. | Recommendation: take one part after another out of the ring when a change touches it; the baseline then shrinks. |

## 12. Glossary

| Term | Meaning | Not |
|---|---|---|
| Core | Everything of Drey that is not a plugin, in both processes: Shell, MCP server, plugin host, conversation core, model connection, vault toolset, read point, vault layer. | base, base application |
| Plugin | A feature loaded at start from a folder or package: a manifest, and a part in the window, in the main process or in both. Trusted, in-process code. The plugins delivered with Drey are its building blocks; Crew is a plugin that is its own system. | extension, add-on, module, neighbour (for a plugin delivered with Drey) |
| Plugin host | The part of the core that finds, checks and starts plugins, sets a failing one aside, and gives each plugin its context. | plugin manager, loader |
| SDK | The versioned contract plugins are written against; internal for the plugins delivered with Drey, the outer edge of Drey for those delivered on their own. | plugin API (the code's folder name) |
| Guarded writer | The one writer that replaces a note: lock, local version, atomic replacement, conflict check. | note writer, save function |
| Seam | One kind of thing a plugin can register: a panel, a tab kind, a command, a save hook, a responder, … | extension point |
| Registry | The core's list behind a seam; the core draws or calls what is in it. | provider list |
| Shell | The window's user interface, the part of the core that runs in the window process. | frontend, renderer (as a block name) |
| Bridge | The one typed channel between the window and the main process, `window.dreyApi`. | IPC API |
| Vault | A registered folder of Markdown notes and attachments. | notebook |
| Note | A Markdown file in a vault, with optional frontmatter. | entry (a timestamped block inside a note) |
| Workspace | A main folder plus further source folders, described by a definition file in the main folder; it carries the access lists. | project |
| Vault layer | The block that owns vaults, workspaces and every file operation, including notes' guarded saves. | storage layer, file service |
| Local version | The text a write replaced, kept outside the vault. | backup, revision |
| Access lists | The Allow, Deny and Private lists of a workspace's sources and folders. | Pia's access (the card's former name; the key in the file is still `pia:`), the removed On request level |
| Private | The marking of a folder: read only by a trusted connection. | Local only (the older list name), `local` (the code's state name) |
| Model connection | One configured way to reach a model: provider, address, key and the owner's flag. | LLM provider, LLM connection |
| Trusted connection | A model connection the owner marked *May read private folders*. | local-only connection |
| Reader | The connection and model one request runs on, as the read point judges it. | the Settings model |
| Read point | The one place that decides whether a reader may read or change a path. | access gate, permission check |
| Bound conversation | A conversation that read a Private folder; it continues only on trusted connections. | local-only conversation (the code's `localOnly`) |
| Vault toolset | The set of tools a model uses on the vault and its repositories, one implementation for every caller. | vault tools, MCP tools |
| Conversation core | The core's model, turn service, store port, composer, list and transcript for every conversation. | chat engine, thread |
| Responder | The plugin's answerer of a turn in the conversation core. | bot, conversation target (the deprecated adapter) |
| Turn | One message of the owner and the answer to it. | exchange |
| Chat note | A conversation stored as a Markdown note in the chats folder of its vault. | chat file, transcript file |
| Assistant | The plugin delivered with Drey that is the default responder over chat notes. | chatbot, note assistant, note writer |
| Pia | The name of Drey's assistant on screen: the plugin Assistant, a responder by [ADR-0133](../09_architecture_decisions/0133-one-conversation-core-in-the-base.md). | Lead, companion (as the responder's name) |
| Crew | The plugin with id `tickets`, delivered on its own: a neighbouring system with its own root, linked in chapter 3. | tickets plugin, fleet, a plugin of Drey |
| Mission Control | Crew's pages for the browser, served by Drey Service. | dashboard, web client |
| Drey Service | Drey's optional background process. It runs the parts that plugins register, today those of Crew and the Terminal. | runner, gateway (pieces of Crew's part) |
| Part | What a plugin contributes to Drey Service, behind one versioned contract. | component (a part has several of them) |

## All pages

- Capabilities that cross several building blocks
  - [Comments and suggested changes](capabilities/comments.md)
    - [Answers and reviews](capabilities/comments/answers-and-reviews.md)
    - [Finding the place again](capabilities/comments/finding-the-place.md)
    - [Suggested changes](capabilities/comments/suggested-changes.md)
    - [The comment file](capabilities/comments/the-comment-file.md)
  - [Conversations](capabilities/conversations.md)
    - [Drafts](capabilities/conversations/drafts.md)
    - [From Enter to the answer](capabilities/conversations/from-enter-to-the-answer.md)
    - [What the model remembers](capabilities/conversations/what-the-model-remembers.md)
    - [Where a chat is stored](capabilities/conversations/where-a-chat-is-stored.md)
  - [Errands](capabilities/errands.md)
  - [Links between notes](capabilities/links.md)
    - [Following a link](capabilities/links/following-a-link.md)
    - [Moves by the Assistant, Pia and workers](capabilities/links/moves-by-helpers.md)
    - [Renaming and moving](capabilities/links/renaming-and-moving.md)
    - [Undoing a rename](capabilities/links/undoing-a-rename.md)
    - [Writing a link](capabilities/links/writing-a-link.md)
  - [The calendar and daily notes](capabilities/daily-notes.md)
  - [Drawn blocks in a note](capabilities/drawn-blocks.md)
  - [Pia's memory](capabilities/pias-memory.md)
  - [Pictures and PDF](capabilities/pictures-and-pdf.md)
  - [Private folders](capabilities/private-folders.md)
    - [Judging a read](capabilities/private-folders/judging-a-read.md)
    - [The marks and their file](capabilities/private-folders/marks-and-lists.md)
    - [Private content in a conversation](capabilities/private-folders/private-in-a-conversation.md)
  - [Saving and history](capabilities/saving.md)
    - [When the file has changed](capabilities/saving/conflicts.md)
    - [From keystroke to file](capabilities/saving/from-keystroke-to-file.md)
    - [When others write](capabilities/saving/other-writers.md)
    - [What survives a restart](capabilities/saving/restart.md)
    - [Versions](capabilities/saving/versions.md)
  - [Search](capabilities/search.md)
    - [The Search panel](capabilities/search/the-search-panel.md)
    - [The section index](capabilities/search/the-section-index.md)
    - [Changing many notes at once](capabilities/search/changing-many-notes.md)
    - [A model searches](capabilities/search/a-model-searches.md)
  - [Spelling and dictation](capabilities/spelling-and-dictation.md)
  - [Text from others](capabilities/text-from-others.md)
  - [The page of a topic](capabilities/topic-page.md)
  - [Updating Drey](capabilities/updating.md)
    - [Versions of your own](capabilities/updating/own-versions.md)
- Concepts that every part follows
  - [Window management](concepts/window-management.md)
  - [Text and languages](concepts/text-and-languages.md)
  - [The look](concepts/the-look.md)
  - [Commands, keys and accessibility](concepts/commands-and-keys.md)
  - [Errors and the log](concepts/errors-and-the-log.md)
  - [How Drey starts and ends](concepts/start-and-end.md)
  - [Large vaults](concepts/large-vaults.md)
  - [When a stored format changes](concepts/stored-formats.md)
  - [How the architecture is guarded](concepts/guards.md)
- Building blocks of the core
  - [Shell](building-blocks/shell/README.md)
  - [MCP server](building-blocks/mcp-server/README.md)
  - [Plugin host](building-blocks/plugin-host/README.md)
    - [The life of a plugin](building-blocks/plugin-host/the-life-of-a-plugin.md)
  - [Conversation core](building-blocks/conversation-core/README.md)
  - [Model connection](building-blocks/model-connection/README.md)
  - [Vault toolset](building-blocks/vault-toolset/README.md)
  - [Read point](building-blocks/read-point/README.md)
  - [Vault layer](building-blocks/vault-layer/README.md)
- [Drey Service](building-blocks/drey-service/README.md)
  - [How Drey and the service find each other](building-blocks/drey-service/starting-and-finding.md)
  - [How the service leaves](building-blocks/drey-service/leaving-and-handing-over.md)
- [Code reader](building-blocks/code-reader/README.md)
- [Plugins](building-blocks/plugins/README.md)
  - [Architecture](building-blocks/plugins/architecture/README.md)
  - [Assistant](building-blocks/plugins/assistant/README.md)
    - [A turn](building-blocks/plugins/assistant/capabilities/a-turn.md)
    - [The prompt](building-blocks/plugins/assistant/capabilities/the-prompt.md)
    - [Tools](building-blocks/plugins/assistant/capabilities/tools.md)
    - [Providers](building-blocks/plugins/assistant/capabilities/providers.md)
  - [Backlinks](building-blocks/plugins/backlinks/README.md)
  - [Blender](building-blocks/plugins/blender-bridge/README.md)
    - [The connection to Blender](building-blocks/plugins/blender-bridge/capabilities/connection.md)
    - [Running Python in Blender](building-blocks/plugins/blender-bridge/capabilities/running-code.md)
    - [Pia in a scene](building-blocks/plugins/blender-bridge/capabilities/conversation.md)
  - [Browser](building-blocks/plugins/browser/README.md)
  - [Diagrams](building-blocks/plugins/drawio/README.md)
    - [Editing a diagram](building-blocks/plugins/drawio/capabilities/editing-a-diagram.md)
  - [Git](building-blocks/plugins/git/README.md)
    - [Finding repositories](building-blocks/plugins/git/capabilities/finding-repositories.md)
    - [Committing](building-blocks/plugins/git/capabilities/committing.md)
    - [Pulling, merging and switching](building-blocks/plugins/git/capabilities/pulling-and-merging.md)
  - [3D models](building-blocks/plugins/model-viewer/README.md)
    - [Opening a model](building-blocks/plugins/model-viewer/capabilities/opening-a-model.md)
  - [OCR](building-blocks/plugins/ocr/README.md)
  - [Outline](building-blocks/plugins/outline/README.md)
  - [Tags](building-blocks/plugins/tags/README.md)
  - [Tasks](building-blocks/plugins/tasks/README.md)
    - [Ticking a task from the list](building-blocks/plugins/tasks/capabilities/changing-a-task.md)
  - [Templates](building-blocks/plugins/templates/README.md)
  - [Terminal](building-blocks/plugins/terminal/README.md)
    - [A shell from start to end](building-blocks/plugins/terminal/capabilities/a-shell.md)
    - [Closing, crashes and leftovers](building-blocks/plugins/terminal/capabilities/closing-and-crashes.md)
  - [Voice](building-blocks/plugins/voice/README.md)
