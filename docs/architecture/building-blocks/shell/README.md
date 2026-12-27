# Shell

The Shell is the user interface of Drey in the window process: everything the owner sees and operates that no plugin draws, and the frame into which plugins draw. It is a block of its own because it runs in a sandbox without access to files, processes or the network. Without this cut, a script that got past the filters could use files and programs directly.

This page opens the block *Shell* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

**It is responsible for**

- the frame of the window: title bar, rail, docks, document area, status bar and dialogs,
- the open documents: their text buffers, their tabs, and what happens when the file changes,
- the Markdown editor and the review of comments and suggested changes,
- the commands and their keys, and the Settings pages of the core,
- the Search panel, which finds and replaces text in many notes ([search](../../capabilities/search.md)),
- bringing back tabs, layout and unsaved text at the next start.

**It is not responsible for**

- reading, writing and versioning files: the vault layer does this in the main process ([saving](../../capabilities/saving.md)),
- the conversation panel, its composer and its turns: the conversation core ([conversations](../../capabilities/conversations.md)),
- loading plugins and handing them their interface: the [plugin host](../plugin-host/README.md),
- features that can be switched off, such as tags, tasks or Git: the [plugins](../plugins/README.md),
- deciding what a model may read: the read point ([private folders](../../capabilities/private-folders.md)).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `WidgetRegistryService`, the panels of the docks | Core panels, plugin host for plugins | A panel appears in a dock and keeps its place |
| `KeybindingService`, the commands | Core, plugins | One action reachable by key, palette and menu |
| `SettingsCategoryRegistry`, the Settings pages | Core, plugins | A page in the one Settings tab |
| `RailService` and `PluginViewRegistry` | Plugins | An entry on the left edge, or a layout of their own |
| Open documents, through one facade (`EditorService`) | Core, plugin host | Read, change and save what is open |
| Answers to requests of the main process | Vault toolset, MCP server, exit | The owner confirms, or a buffer is handed out |

**Uses**

| Neighbour | What for |
|---|---|
| Vault layer, over the bridge | File trees, reading and guarded saving of notes, history, workspaces |
| [Plugin host](../plugin-host/README.md), in the same process | Loading the window parts of plugins and drawing their registrations |
| Conversation core, in the same process | The chat panel in the right dock |
| Model connection, over the bridge | Model settings, connection test, budgets |
| Main process, over the bridge | Window controls, system-wide keys, unsaved-text copies, the log |

The **bridge** is `window.dreyApi`, the one typed channel between the window and the main process ([INV-SYS-03](../../README.md#inv-sys-03-the-window-has-no-reach-of-its-own)).

## Building block view

![The Shell in four rows: ViewService, KeybindingService and SettingsService; DockService, PaneService and CommentsService; Editor, OpenDocsStore and the shared widgets; SessionService, VaultService and the bridges for requests from the main process](parts.svg)

*The owner and plugins use the Shell from above, and the Shell uses the plugin host, the conversation core and the vault layer below.*

*Each box names the class that holds the state of its part. The text names the others.*

### `ViewService` and the frame: around the content

The frame is drawn by the components `Titlebar` with its menu button, `Rail` on the left edge and `StatusBar`. The rail shows every workspace as a tile (`RailWorkspaces`). A click switches, and a mark says that something runs or waits there, if a plugin reports it (`WorkspaceStatesService`). When the window is short, this list shrinks and scrolls before anything else on the rail folds. Zen mode (`ZenService`) hides all of it and the docks, but keeps the panels alive, so a running shell or an answer goes on. `ViewService` owns the **views**. A view is a named layout with its own panels and tabs. The first view is *Notes*. Plugins add views, and the owner saves their own. A change of the frame or of what a view remembers belongs here. [Window management](../../concepts/window-management.md) shows how views, docks and the document area work together.

### `KeybindingService`: commands and keys

A **command** is an action with a stable id, a label and often a default key. `KeybindingService` is the one place that listens for these keys, and it applies the owner's own keys over the defaults. A second command with an id that is taken is refused and reported in the console; the first one stays. The command palette (`PaletteService`) lists the commands and the files of all vaults. The rows of `MenuService` call a command by its id where one exists. [Commands, keys and accessibility](../../concepts/commands-and-keys.md) holds the rules.

### `SettingsService`: the configuration

Settings are an editor tab (`SettingsPane`) with one list of pages from `SettingsCategoryRegistry`: core pages first, then plugin pages, *About* last. `SettingsService` keeps two copies of the configuration: the stored one, which the running application reads, and a draft, which the screen edits. The draft saves itself shortly after the last change. A plugin page does not use the draft and saves through the plugin's own interface.

A save names only the fields that you changed, and the main process lays them over the configuration as it is stored now, in one step. The same holds for what is set outside the settings: the zoom, *Don't ask again* and *Always allow*. So a value that changed meanwhile, for example the model you chose in a chat, is not lost with the rest. When the configuration changes in the main process, the window takes it over at once and keeps only what you have just edited. In the main process `AppConfigStore` checks the values, writes the file in the user data folder in one step and keeps settings that it does not know, which a newer Drey may have written. Keys and other secrets are sealed with the key of your operating system user; where the system offers no safe store, as on some Linux systems, they stay readable in the file. What depends on a setting follows at once: the system-wide key, the spell checker, the tool servers, the file watcher, and the lists of the plugins when the templates or prompts folder moved. A save that fails keeps your changes on screen and shows the error.

If the settings file cannot be used, Drey starts with the defaults. A damaged file is moved aside; one that could not be read stays and is copied before it is written over. A secret that cannot be opened, for example on another computer, is empty, and you are told. A workspace may name its own folders for daily notes, templates and prompts; they are laid over your settings while it is open and are not written into them.

### `DockService`: the panels

A dock is the area left, right or below the document area that holds panels. `DockService` decides which panel stands where, how large it is, and whether a narrow window folds a dock away. Which panels exist stands in `WidgetRegistryService`: *Files*, *Calendar* and *Search* of the core, and those of the plugins. *Files* shows the notes folder on top and the open project below it; the notes have a height of their own that they do not exceed, so the project stays in view. `DockService` remembers the layout on this computer. A panel can also stand as a tab in the document area; `PanelBodyKeeper` then moves its content instead of building it anew.

### `PaneService` and `PagerService`: the document area

The open documents of a view stand side by side in one order, called the **band**. Each document has its own **pane**, the place with its tab. The window shows as many panes as fit at a readable width, and the one in front stands in the middle, except at the ends of the band. The owner can divide the document area into **areas** beside and above each other, each with a band of its own. A dock can also hold one editor pane with tabs of its own. `PaneService` decides where a new tab enters and where the caret goes, `PagerService` which areas and panes are visible. `PaneLeaf` draws one pane with the viewer of its content: `Editor`, `ImageTab`, `PdfTab` or a tab kind of a plugin. [Pictures and PDF](../../capabilities/pictures-and-pdf.md) explains the two viewers.

### `CommentsService`: comments and suggestions

`CommentsService` shows the comments of a note as highlights and as cards beside the text. It reads and writes the comment file next to the note, apart from the note's own save. `ProposalsService` cuts the suggested changes into places and hands an accepted one to the main process, which writes it and keeps the text before, so the owner can still undo it. A plugin that answers the owner's replies in a thread registers with `CommentRevisers`. A second registry, `ReviewRegistry`, lets plugins add review profiles, which are named sets of instructions for a review. [Comments and suggested changes](../../capabilities/comments.md) explains the whole feature.

### `Editor`: writing Markdown

`Editor` is one CodeMirror view per pane with three modes: live (formatting drawn while typing), view (read only) and source (raw text). The Markdown engine behind it (`createMarkdownView`) is a library without Angular, which Mission Control (Crew's web page) uses as well, so both show the same dialect. `Editor` adds what belongs to the desktop: toolbar, context menu, slash commands, wikilinks, pasting of images and spell checking. It accepts further extensions from plugins and leaves the buffer to `OpenDocsStore`. In live and view mode, tables, diagrams, formulas and pictures are drawn over their text, which stays unchanged ([Drawn blocks in a note](../../capabilities/drawn-blocks.md)). [Spelling and dictation](../../capabilities/spelling-and-dictation.md) explains the underlines.

### `OpenDocsStore` and `EditorService`: the open documents

`OpenDocsStore` is the single list of open documents. It owns for each the buffer, the text last read or written, the file time and the kind. Around it stand three services with one task each: `DocOpenService` decides how a document opens, `DocSaveService` how it saves, and `DocDiskSyncService` what happens when the file changed underneath it. In the last case a clean tab takes the new text, a dirty tab is marked and the owner is asked. `ConflictService` shows both texts side by side when a save finds a conflict. `EditorService` is the facade over all of them that the rest of the window calls.

`UnsavedTabsService` asks a tab kind of a plugin that saves by itself to write what is waiting before the window closes or starts over. `LinkUpdateService` leads renaming with link updates, `HistoryService` the file history dialog. Other parts ask `EditorService` for "the active document", which is the one in the pane with the caret.

### `PickerService` and other shared widgets

These are drawing parts that the core and plugins share: terminals (`TerminalSeamService`), tag fields (`TagField`), date and color pickers (`PickerService`), toasts (`ToastService`), tooltips (`TooltipService`) and icons. The widgets hold no data of the owner. A plugin reaches them through the SDK.

### `SessionService` and `App`: the start

`App`, the root component, runs the start of the window in a fixed order: `SessionService` restores the last session, then `ExternalOpenService` opens files that the operating system handed over, then today's daily note if nothing else is in front and the main folder is there. During work `SessionService` records tabs and layout, one session per workspace. Text that exists only in a tab is copied aside through the main process. When a workspace is left, it stores this text before the window reloads.

### `VaultService` and `WorkspaceService`: a copy of the main process's state

The window keeps a copy of what the main process owns: `VaultService` the registered vaults with their file trees, `WorkspaceService` the workspaces with the active one. The copy is read again when the main process announces a change. If a vault is there but cannot be read just then, `VaultService` keeps the tree from before and marks the vault as unread, so that it does not look empty. `ThemeService` and `AppearanceService` apply the theme and the accent color, and `I18nService` holds the text catalog. None of it is a second truth: after a reload the window reads it again.

### `OpenDocsBridgeService` and its neighbours: requests from the main process

Sometimes the main process needs the owner or the editor. Four services answer:

| Service | What it answers |
|---|---|
| `McpBridgeService` | Shows the confirmation for a change of a note |
| `ToolApprovalService` | Shows the confirmation for a call of an external tool, a deletion or a move |
| `OpenDocsBridgeService` | Hands out the unsaved text of an open file and changes it |
| `ExitConfirmService` | Asks about unsaved documents before the application closes |

A tool that changes an open file changes its tab, not the file under it. A question of a tool goes away again when its call is stopped. The plain question and message dialog is `ConfirmDialogService`, which all of the window uses. An open dialog holds the keyboard and gives it back when it closes, and like a menu it holds back the pages of the Browser plugin (`OverlayGuardService`), which would otherwise be painted over it.

## Runtime view

### Starting the window

```mermaid
sequenceDiagram
    participant PH as PluginHostService
    participant SS as SessionService
    participant AS as VaultService, WorkspaceService
    participant OD as DocOpenService
    participant DA as PaneService
    participant V as Vault layer
    AS->>V: vaults, workspaces, configuration
    PH->>PH: load plugins, fill registries
    SS->>SS: read the stored session
    SS->>V: read all files and unsaved copies at once
    SS->>OD: open the tabs one after another
    SS->>DA: restore the layout of each view
    SS->>OD: files from the operating system, then maybe the daily note
```

The order matters. The open workspace is known first, because docks and views are kept per workspace and are read before the first plugin loads. Plugins register before the window is built, because a stored layout names their panels and a stored tab names their tab kinds. A tab of a kind that no plugin offers now closes silently. A tab whose vault is missing, or whose copy cannot be read, is not dropped: it stays in the session until it can open. If the file changed while Drey was closed, the tab keeps the older base, so its next save asks. From a damaged list of tabs each tab that can be read comes back, with every unsaved text it names; the list is kept as a copy and the owner is told.

### Leaving a workspace

```mermaid
sequenceDiagram
    participant AS as WorkspaceService
    participant PH as LeaveGuardService
    participant UT as UnsavedTabsService
    participant RM as ConfirmDialogService
    participant OD as EditorService
    participant SS as SessionService
    participant V as Vault layer
    AS->>PH: may the window start over?
    AS->>UT: tabs that save by themselves: write
    AS->>RM: unsaved tabs: save, do not save, or cancel
    AS->>OD: save all, if chosen
    AS->>SS: leave
    SS->>SS: stop input, store tabs and unsaved text
    AS->>V: switch workspace
    AS->>AS: reload the window
```

A workspace switch reloads the window, so that each service starts again on the new folders. Each step can stop the switch. A plugin is asked first, through the guard it registered with `LeaveGuardService`, because the reload ends what its window part holds. Nothing that runs ends with a switch: Terminal uses the guard to hand its terminals over, and an answer being written goes on in the main process and is stored in its own project. A failed or cancelled save keeps the window as it is. If the unsaved text cannot be stored, input is released and the switch does not happen. If the main process refuses the switch, the session is taken up again. The open tabs of the notes folder go along with their unsaved text (`carryNotesTabs`), because the notes folder is there in every project. *Do not save* does not discard text: it stays in the session of the workspace that was left. Only when the open workspace is removed from the list is the text dropped.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Text buffers of open documents | Memory of the window | Until the tab closes; unsaved text is also copied aside |
| Copies of unsaved text | User data folder, written by the main process | Until the text is saved or discarded |
| Tabs and layout of the session | Storage of the window, one per workspace | If lost, Drey starts without the old tabs |
| Dock layout, saved layouts of the views | Storage of the window, one per workspace ([Window management](../../concepts/window-management.md#what-belongs-to-a-workspace)) | If lost, the default layout returns |
| List of views, rail order | Storage of the window | If lost, only *Notes* and the views of plugins are listed, in the default order |
| Editor preferences, such as default mode and line numbers | Storage of the window | If lost, the defaults return |
| Configuration: stored copy and draft | Memory; the file belongs to the main process | Read again at each start |
| Vaults, file trees, workspaces | Memory, a copy of what the main process holds | Read again after a change or a reload |
| Comments of a note | A file beside the note | Belongs to the vault and moves with it |

### Rules

| Rule | Why | Held by |
|---|---|---|
| The Shell imports neither the main process nor a plugin. | The window has no reach of its own ([INV-SYS-03](../../README.md#inv-sys-03-the-window-has-no-reach-of-its-own), [INV-SYS-04](../../README.md#inv-sys-04-the-core-and-the-plugins-meet-only-in-registries-and-the-sdk)). | `eslint.config.mjs` |
| Running code reads the stored configuration, not the draft. | A half typed address must not be used. | `settings.service.spec.ts` |
| Within a view, a document stands in one pane. | Two buffers of one file would overwrite each other. | `pane.service.spec.ts` |
| Opening a file does not replace a tab with unsaved text. | Text must not disappear without a question. | `editor.service.spec.ts` |
| Unsaved text comes back after a restart, also when the list of tabs is damaged. | It exists nowhere else. | `session.service.spec.ts`, `session-backups.spec.ts` |
| An open dialog holds the keyboard. | Keys would otherwise change the note behind it. | `modal-focus.spec.ts` |
| A menu or dialog holds the overlay guard while it is shown. | A browser page is painted over the whole window and would hide it. | `overlay-guard.spec.ts` |
| A layout change does not save a view. | The owner decides what a view is. | `view.service.spec.ts` |
| Offer each action as a command and let the registry listen. | Two listeners would react to one key. | *nothing* |
| Do not add a new ring of files that import each other. | Parts in a ring cannot be changed alone. | `check-cycles.mjs` |
| Use color and size names, not values. | All parts follow the theme ([the look](../../concepts/the-look.md)). | Tests with limits, named on that page |

## Architecture decisions

**One list of documents, and panes only place them.** Views, plugins and commands need one answer to "what is open", and the pane layout could change without changing them. The price is that a document stands in one pane of a view only, so one view cannot show two places of the same file side by side. ([ADR-0037](../../../09_architecture_decisions/0037-split-view-editor-panes.md), [ADR-0089](../../../09_architecture_decisions/0089-views-saved-layouts-with-their-own-tabs.md))

**The document area is a row of columns of areas with one band each, not a tree of splits.** Drey itself makes no area: it only shows more or fewer columns of a band. The owner sets how wide each column is, divides the area where he wants a second tab row, and moves tabs between the areas. The price is that a lower area cannot be divided into columns of its own height. ([ADR-0037](../../../09_architecture_decisions/0037-split-view-editor-panes.md), [ADR-0156](../../../09_architecture_decisions/0156-the-owner-divides-the-document-area.md), proposed)

**A view's saved layout changes on *Save view* alone.** Resizing or opening a tab changes the working layout, which the owner can keep or revert. The price is a second stored layout per view and a mark that shows the difference. ([ADR-0089](../../../09_architecture_decisions/0089-views-saved-layouts-with-their-own-tabs.md))

**Settings have no Save button.** One model for all pages replaced two, because desktop settings usually apply at once. The draft stays, so that a value that travels to the main process and back does not overwrite what is being typed. The price is that there is no *Discard*. ([ADR-0010](../../../09_architecture_decisions/0010-app-settings-storage.md))

**Parts that plugins mount are plain DOM, not Angular.** Plugins mount plain DOM and may not import each other, so parts such as the terminal view live in the core, where each plugin can reach them through the SDK. The [transcript](../conversation-core/README.md#building-block-view) of the conversation core follows the same rule. The price is that such parts manage their own updates instead of using Angular's. ([ADR-0110](../../../09_architecture_decisions/0110-the-chat-transcript-is-a-base-component.md), [ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md))

## Risks and technical debt

- About fifty files of dock, editor, plugin host, settings, title bar and views import each other in one ring ([chapter 11](../../README.md#11-risks-and-technical-debt), row 14). The cut into components on this page is therefore one of responsibility, not of independent modules.
- Several files are very large, `DockService` above all. No size rule holds in the window ([guards](../../concepts/guards.md#deviations-and-debts)).
- Some components call the bridge themselves instead of through a service, among them the editor and some Settings pages.
- The code of the Shell still names Crew in places (reserved text areas, the frames of its former views). The window does not: the Settings page for Drey Service is there only while a plugin brings a part or a service runs, and the name of the companion is set by the plugin that brings it, for as long as it runs ([chapter 11](../../README.md#11-risks-and-technical-debt), row 4).
