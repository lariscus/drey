# Plugins

The block Plugins holds each feature of Drey that is neither core nor Crew, such as tags, tasks, Git or the Assistant. It is a block of its own because each of these features can be switched off. Built into the core, they could not be left out, and a change to one would put the others at risk.

This page opens the block *Plugins* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

**It is responsible for**

- one feature per plugin: its panels, tabs, commands, settings and data,
- work that only that feature needs, such as an index, a child process or a connection to another program,
- offering to other plugins, through a registry of the core, what they need from it,
- asking the read point before it puts content of a file into a prompt on its own.

**It is not responsible for**

- finding, starting and switching off plugins: the [Plugin host](../plugin-host/README.md),
- writing notes safely: the [vault layer](../vault-layer/README.md),
- reaching models: the [model connection](../model-connection/README.md),
- keeping and showing chats: the [conversation core](../conversation-core/README.md),
- drawing the frame around panels and tabs: the [Shell](../shell/README.md),
- tickets and coding agents: Crew. It is a plugin too, but a system of its own with its own pages.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Panels, tab kinds, commands, settings pages | Shell | What the owner sees and runs |
| `SectionSearchProvider` (Tags) | Editor, Find panel, vault toolset | Tag names and colors, search by section |
| `TaskQueryProvider` (Tasks) | Vault toolset, Assistant | The tasks of the notes |
| `CommandRunner` (Terminal) | Crew | Run a command in a visible terminal |
| Responder (Assistant) | Conversation core | Answer a turn |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../plugin-host/README.md) | The SDK: a plugin's way into the running core |
| [Vault layer](../vault-layer/README.md) | Read and write notes, hear about changes |
| [Read point](../read-point/README.md) | Verdict on a file before its content goes to a model |
| [Model connection](../model-connection/README.md) | Model calls of the Assistant, OCR and Blender |
| Other programs | git, shells, Blender, web pages |

A plugin may import its own files, the shared code under `shared/`, `libs/` and `packages/`. It must not import the code of the window or the main process, or another plugin ([INV-SYS-04](../../README.md#inv-sys-04-the-core-and-the-plugins-meet-only-in-registries-and-the-sdk)).

## Building block view

![The plugins in four groups: views over notes, tabs for files, tools, and answers in chats. All of them stand on the plugin SDK](parts.svg)

*A triangle marks a plugin with a page of its own; all of them stand on the plugin SDK and on no other plugin.*

### The plugins

A plugin has a part in the window, a part in the main process, or both. The window part draws. The main process part does what the window may not do: start programs, open connections, call models and hold indexes over all notes. The column "Parts" says which it has. The groups only help to find a plugin; the core treats all plugins alike.

| Plugin | Responsibility | Parts |
|---|---|---|
| **Views over notes** | | |
| [Tags](tags/README.md) | Knows which tags stand where. Searches and replaces across notes, renames tags, owns the Find panel | both |
| [Tasks](tasks/README.md) | Collects the task lines of all notes, changes a task in its line, reminds once a day of due tasks | both |
| [Backlinks](backlinks/README.md) | Indexes the links of all notes and shows which notes lead to the open one | both |
| [Outline](outline/README.md) | Shows the headings of the open tab as a tree, with marks other plugins set on sections | window |
| [Templates](templates/README.md) | Lists the templates of a vault and inserts one at the caret | both |
| **Tabs for files** | | |
| [Diagrams](drawio/README.md) | Edits draw.io diagrams in a tab with the bundled editor and writes the diagram file | window |
| [Browser](browser/README.md) | Shows web pages in a tab, in a view that has no access to Drey | both |
| [3D models](model-viewer/README.md) | Draws 3D models; shows an info card for CAD and Blender files and opens them in their program | both |
| **Tools** | | |
| [Git](git/README.md) | Runs the installed git for status, commits, branches, merge, pull and push | both |
| [Terminal](terminal/README.md) | Runs shells in a panel and owns their processes. Off by default | both |
| [OCR](ocr/README.md) | Has a model read the text of a picture; puts it under the picture in a note, or into a new tab | both |
| [Blender](blender-bridge/README.md) | Connects to a running Blender: live picture, scene switches, a conversation that works in the scene. Off by default | both |
| **Answers in chats** | | |
| [Assistant](assistant/README.md) | Answers in chats about the notes, proposes and makes changes through the vault toolset | both |

The folder `plugins/sample/` is an example for plugin authors and is not shipped.

## Runtime view

### Where plugins meet

One plugin depends on what another registered only at the places below. A change on one side needs a look at the other.

| What | Offered by | Used by | If it is not there |
|---|---|---|---|
| Search by section and tag, names and colors of tags (`SectionSearchProvider`) | Tags | the editor, the vault toolset | no names are offered, and pills have automatic colors. A model that searches by tag is told that Tags is switched off |
| All tasks (`TaskQueryProvider`) | Tasks | the Assistant, the vault toolset | the Assistant does not offer its task tool. The vault tool says that Tasks is switched off |
| A list in the Find panel (`FindModeRegistry`) | Tasks | Tags | without Tasks the panel has only Search. Without Tags there is no panel, so the task list is gone too |
| The commands `search.open` and `find.mode` | Tags | tags in the editor, the Edit menu, the reminder of Tasks | the click does nothing |
| Running a command in a real terminal (`CommandRunnerSlot`) | Terminal | Crew, for the steps to try a ticket | Crew refuses to run the step |
| Who Pia is, and what she remembers (`CompanionLayersProvider`) | Crew | the Assistant, Blender | the Assistant answers under its own name with the short identity `SEED_IDENTITY` |
| Making a ticket: the command `tickets.createTicket` | Crew | Blender | the tool for it is not offered |
| Building from a note or an order (`HandOverService`) | Crew | the Assistant's tool `build` | the tool is not offered |
| The sentence that says where tickets are made (`HandOverService.workAnswer`) | Crew | the Assistant's tool `crew_request` | the tool is not offered |
| The commands `assistant.newNoteChat` and `assistant.appendBuildLine` | Assistant | Crew, for a new concept and after a build | no chat opens, and no line appears in one |
| The commands `git.fileHistory` and `terminal.takeRun` | Git, Terminal | Crew, in a review and when trying a ticket | the click does nothing |
| Marks on the sections of a note | Crew | Outline | no marks |
| Which vaults a plugin manages (`ManagedVaults`) | Crew | Git, which then refuses to stage, commit, discard, pull and push there | Git treats the vault like any other |

Two plugins that read the same file also meet, without a registry. Blender and Blender for the crew both read `.drey/blender.md`, each with its own reader, because neither may import the other. No test compares the two readers.

### A list of one plugin in the panel of another

```mermaid
sequenceDiagram
    participant TW as Tasks, window part
    participant R as FindModeRegistry (core)
    participant F as Find panel (Tags)
    participant TM as Tasks, main part
    participant V as Vault layer
    TW->>R: register the list "Tasks"
    F->>R: which lists are there?
    F->>TW: mount into the panel, with the query
    TW->>TM: change this task (note not open)
    TM->>V: rewrite the line
    V-->>TM: written, or refused
    TM-->>TW: done, or not
```

The Find panel does not know what a task is. It gives the list the content of the search field and an empty element. The order of the two starts does not matter, because the panel also listens for later registrations. If the line cannot be changed, Tasks answers with "not changed"; the panel of Tags takes no part. The [Tasks page](tasks/capabilities/changing-a-task.md) shows the whole change.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Indexes of tags, tasks and links | Memory of the main process | Built again from the notes at each start |
| Settings, records and caches of a plugin | Drey's user data folder, or the storage of the window | Defaults apply, or the data is built again; see the page of the plugin |
| What the owner asked a plugin to make: a changed line, a diagram, a render, the Blender project file | The vault or project folder | Ordinary files of the owner |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Import neither another plugin nor the code of the window or the main process. | Switching one off would break another. | `eslint.config.mjs` |
| Handle the answer "nobody offers this". | Each plugin can be off. | `search.spec.ts` of the vault toolset for search by tag; a new meeting place needs its own test |
| Register at most one provider for search and one for tasks. | Two answers would contradict each other. | `plugin-host.spec.ts` |
| Read no notes during activation. | Each start of Drey would wait. | *nothing* |
| Ask the read point before content of a file that the plugin adds itself goes to a model ([INV-SYS-05](../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection)). | The core cannot see what a plugin puts into a prompt. | *nothing* across plugins |
| Write notes through the core, and announce files that another program wrote. | The guarded writer keeps the earlier text, and indexes and tabs follow. | *nothing* |
| Keep a main process part working without its window part. | A switched-off plugin loses its window part at once, its main process part only at the next start. | *nothing* across plugins |
| Switch a plugin off by default if it can run any program. | Nobody should get that power unasked. | *nothing*: `manifest.spec.ts` proves only that the flag is read |

A new feature that may be switched off is a new plugin; the [guide for authors](../../../../plugins/AUTHORING.md) shows the first steps. A pure function that two plugins need goes into `shared/`. If one plugin has data that another asks for, the core needs a registry. A further index over all notes uses the shared parts, as [Backlinks](backlinks/README.md) does.

## Architecture decisions

**One plugin is one feature that the owner can switch off.** Features can then be added and left out without touching the core. The price is that two features that belong closely together can only meet through a registry. ([ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md))

**Plugins meet only in registries of the core.** Each plugin can then be off, and whoever asks a registry must accept the answer "nobody". The price is that a meeting over a command id is only a string: nothing checks at build time that somebody offers it. ([ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md))

**Search and tasks take one provider each.** A second one is refused and logged, so that the first is never replaced unseen. Running commands is stricter: the core accepts only the plugin with the id `terminal`, one of the few places where the core knows a plugin by name.

**Indexes are kept in memory and built after the start.** Tags, Tasks and Backlinks each index all notes of the open workspace. All three are built on `ShownIndexes`, which keeps one index for each vault of the open workspace, and `SweptNoteIndex`, which knows what in it is old. They share one reading round of the core and ask for it only after activation, so the window does not wait. The price is that each start reads all notes again ([Large vaults](../../concepts/large-vaults.md)).

**A plugin that can run any program starts switched off.** Terminal runs programs with the owner's rights, and Blender runs Python in Blender. The owner has to switch such a plugin on; the manifest says `defaultEnabled: false`.

## Risks and technical debt

- Plugins are trusted code and are not contained ([chapter 11](../../README.md#11-risks-and-technical-debt), row 1).
- Search and the task list depend on Tags. The owner decided (2026-12-22) that the Find panel and search move into the core. It is not built ([The Find panel](tags/capabilities/find-panel.md#what-moves-to-the-core)).
- Meetings over command ids have no typed contract.
- The two readers of `.drey/blender.md` can drift apart.
