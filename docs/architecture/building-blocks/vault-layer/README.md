# Vault layer

The vault layer owns the owner's folders and every file in them: which folders are vaults, what may be changed there, and how a note reaches the disk. It is a block of its own so that the rules that protect notes stand once. Without it, the window, the model tools and each plugin would check paths, keep old texts and report changes in their own way. This page opens the block *Vault layer* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

**It is responsible for**

- the registry of vaults and the workspaces that group them,
- reading, listing, creating, moving, copying and deleting files in vaults,
- the save of a note, with its conflict check and its local version,
- keeping links and comment files correct when something moves,
- telling the window and the plugins that files changed,
- single files outside every vault that the owner opens in Drey.

**It is not responsible for**

- deciding what a model may see. That is the read point ([Private folders](../../capabilities/private-folders.md)).
- deciding what a model may change and asking the owner. That is the vault toolset.
- the merge view, the File history dialog and the file tree on screen. That is the Shell.
- indexes of tags, tasks or links. Those belong to [plugins](../plugins/README.md), which read notes through this block.
- git commands on a vault. That is the [Git plugin](../plugins/git/README.md). The block runs git itself only for the repositories of a workspace, for example to clone them.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| File operations of `VaultManager` | Shell (over the bridge), vault toolset, plugin host, conversation core | Every access to a file in a vault |
| Note save channel, answered by `NoteManager` | Shell | Saving a tab, answered with the new file time or with a conflict |
| Vault and workspace channel groups | Shell | Managing vaults, workspaces and their folders |
| `NoteSweeper` | Search and plugins, through the plugin host | One shared pass over all notes of a vault |
| Change push and change events | Shell, plugins | Learning which files changed |
| `LinkRewriter`, a rename with links over a small port | Shell, vault toolset, Drey Service | Moving a file without breaking links |
| `GuardedNoteWriter` in the shared package | Drey, Drey Service | One way to replace a note from two processes |
| `WorkspaceDefinition`, the format of a workspace | Read point, Crew | Folders of a workspace and their access lists |

**Uses**

| Neighbour | What for |
|---|---|
| Vault folders | Notes, attachments, comment files, the workspace definition |
| User data folder | Vault registry, device settings of workspaces, local history, lock files |
| Plugin host | Save hooks, change events, save routes and write guards that plugins register, and what a plugin prepares in the folder of a new workspace |
| Settings store | History limits, the watcher switch, daily and template folders |
| Operating system | Trash, file dialogs, default programs, terminal |
| Installed git | Creating, cloning and branching the repositories of a workspace |
| Web | Downloading an image that the owner inserts by its address |

## Building block view

![The vault layer: NoteManager, VaultManager and ExternalFileGate on top, below them LinkRewriter, CommentFiles, DailyNoteManager, VaultChangeAnnouncer, NoteSweeper, SectionIndex, the vault registry, WorkspaceManager, GuardedNoteWriter and NoteHistoryStore](parts.svg)

*What stands higher uses what stands below it, and the boxes outside the frame are the neighbours.*

### `VaultManager`, first task: the vault registry

`VaultManager` has two tasks, which the picture shows as two boxes. The first is the registry. It knows which folders are vaults and which one is active. A vault has an id that is created when the folder is registered, a name and a path. Every other component addresses a file as vault id plus relative path. A registration whose folder is missing stays, so that a drive that returns is found again. Once a device has a workspace, the registry is no longer edited directly: the workspaces fill it.

### `WorkspaceManager`: workspaces

A workspace is the set of folders and repositories that you work on together, for example your notes and two code repositories. One is open at a time, and [switching](../shell/README.md#leaving-a-workspace) reloads the window. Its definition is a file in its main folder, so it travels with the notes.

`WorkspaceManager` reads the workspace definitions and combines them with what is true only on this device, such as where each folder lies. It hands the vault registry every folder of every workspace, those of the open one first. It owns every change Drey makes to the definition: the owner's settings, the access lists and paths that follow a moved folder, and what a finished clone of a repository brings along. A definition that someone edited outside Drey is read again at the next request for the state. While a definition is out of reach, the last text read on this device keeps its folders closed.

A plugin can prepare the main folder of a new workspace (`prepareWith`): Crew writes the rule there that keeps its tickets out of the folder's git. This happens before the workspace file is written. If the plugin cannot do it, no workspace is made, and the dialog shows the reason. A workspace that is only opened is not prepared.

Another program can rename or move a folder. Drey then misses it, and the owner shows its new place with *Locate…*. The versions of its notes and everything else that hangs on the vault id must be found again, so the id has to go along. `WorkspaceManager.locate` decides by these cases, and it never touches the folders themselves:

| The folder at the old place | The shown folder | What Drey does |
|---|---|---|
| is gone | a repository with the known address (host and path), or at least half of the notes that have older versions are in it | It moved: it keeps its id, in every workspace on this device, and so do the known folders in it |
| is gone | anything else, also when no older versions are known (`othernessOf`) | Drey asks. *It is the same folder* keeps the id; it is offered unless none of the known notes is there. *Use as another folder* gives it its own id. *Cancel* changes nothing |
| was never there on this computer | any, except a repository with another address, which is asked about | It is taken without a question: no id, path or older version is kept that could go to a wrong folder |
| any | is already a folder of a workspace, also through a link | It is that folder, with the id it has |
| is still there | any | Two folders, each with its own id |
| is a wrong one, shown before | the right one by the same test | The id goes to it. Where the folder lay first is kept in the device config (`earlier`) |

A main folder is known by the workspace file in it. If the shown folder does not hold it, nothing is changed. *Add workspace…* on a main folder that moved does the same as *Locate…*. A folder beside it goes along if it passes the same test; otherwise it stays missing at its old place and keeps its id. `README.md`, `index.md`, `CLAUDE.md` and `AGENTS.md` are not counted in the test, because many folders have them.

After *Locate…* no folder is more open than before. `planRelocation` compares every folder of every workspace before and after. What closed one through a folder around it is written as a rule of its own first. What cannot be written so, a *Never read* entry with the way to the old place or a workspace around it whose file cannot be read, stops the whole step: nothing changes, and Drey says why. *Read only* needs no such care, because the mark of the innermost folder decides. A folder that was only out of reach and returns to its old place later is a new folder there.

**The notes folder** is one workspace of the list with a mark on it (`notes-folder.ts`). `WorkspaceManager` shows its main folder beside every project that is open. A folder that is only that is no project: it is in no list of projects and cannot be opened. One that is a project too stays one. If it lies inside a folder of a project, each note still belongs to the innermost folder and is shown and searched once. It is refused only when it does not exist, when a workspace holds it read only, when it is a copy of another workspace, or when there is no project it could stand beside. ([ADR-0149](../../../09_architecture_decisions/0149-a-notes-folder-stands-beside-the-open-project.md))

`WorkspaceGit` runs the git commands for the repositories of a workspace, and `WorkspaceClones` follows the clones that are running. `AccessMarks` moves the access lists along with a folder ([read point](../read-point/README.md)).

### `VaultManager`, second task: file operations

The same class is the path guard, and it creates, moves, copies and deletes entries in vaults. It refuses a path that leaves its vault, a write into a read-only folder, and a path that a plugin's write guard claims. The open workspace decides whether its own folders are read only. A folder that it does not hold is read only unless one of its workspaces may write it. Folders can lie in each other, and then the innermost one decides, by its real place on the disk (`readOnlyFolderOf`). So nobody writes into a read-only folder through the writable folder around it. A folder that holds a read-only one can be renamed in its place, but it is neither deleted nor moved to another vault. `VaultManager` moves a note's side files with the note and tells `NoteHistoryStore` about a move. If a move breaks off, the entry can be left under a passing name; the next listing of the vault gives it its own name back.

`VaultManager` also lists what is in a vault, in two ways. `listFiles` gives the tree for the screen, with everything the owner may look for: an entry that git ignores is marked, not left out. `searchableNotes` gives the notes for the indexes and searches, without what git ignores (`GitIgnoredPaths`). The walks behind them (`readTree`, `listSearchableNotes`) go on when a folder cannot be opened and report it. Only a vault whose own folder cannot be opened is an error. [Search](../../capabilities/search.md#what-git-ignores) explains what is left out and why. It decides that a delete goes to the recycle bin and that a permanent delete is the fallback.

### `DailyNoteManager`: the note of a day

`DailyNoteManager` creates the note of one day from the daily template, and writes a starter template if the vault has none. If it cannot tell whether the note is there, or cannot read the template, it creates nothing and reports the error. The note goes to the notes folder when one is chosen, else to the active vault. It owns the knowledge of where daily notes lie and what the placeholders mean. Quick capture and plugins share this one way of creating them. [The calendar and daily notes](../../capabilities/daily-notes.md) shows the flows.

### `NoteManager`: saving a tab

`NoteManager` is the pipeline behind saving a tab. It updates the `updated:` property only where the note already has one, restores the line ending and calls `GuardedNoteWriter` with the file time the tab last saw. After a successful write it runs the save hooks of plugins and takes over a text that a hook rewrote. It skips them when the save applies a rewrite the owner has just confirmed. For a document that a plugin claims, such as a ticket, it hands the save to that plugin and writes nothing itself. [Saving and history](../../capabilities/saving.md) shows the whole path.

### `GuardedNoteWriter`: one note, one lock

`GuardedNoteWriter` replaces one note. Under a lock for this file (`NoteLocks`), it reads the disk, compares the time, keeps the old text as a version and replaces the file atomically. It refuses a file that is not UTF-8. The lock works across processes, so Drey Service and Drey cannot both pass the check. A change to what "conflict" means belongs here.

### `NoteHistoryStore`: replaced texts

`NoteHistoryStore` keeps the texts that writes replaced, one folder per vault in the user data folder. It decides which write makes a version, how many stay and for how long. A rename or move in Drey takes the versions along. A failure of the history does not stop a save. A caller can demand a version, and then the save is refused; a save from a paired phone does this.

### `LinkRewriter`: a rename that keeps links

A rename or move can break links and leave attachments behind. `LinkRewriter` reads the notes of the vault, plans which links must change and which attachments travel, renames, moves the attachments and then writes the changed links. `planRename`, a function without file access, decides; `LinkRewriter` carries the plan out through a small port (`RenameVault`), so Drey Service can run the same code. Text in unsaved tabs is returned to the window and not written. [Links between notes](../../capabilities/links.md) explains the rules.

### `CommentFiles`: the second file beside a note

Comments and suggestions of a note lie in a second file beside it. `CommentFiles` changes that file comment by comment, under the save lock of the note, so that Drey and Drey Service do not overwrite each other. The file tree does not show this file as long as the note is there. When the note is renamed, moved, copied or deleted, the file follows, and `CommentFiles` corrects the note's path inside it. If the file cannot follow, the owner is told. The meaning of the content belongs to the Shell and the vault toolset. [Comments and suggested changes](../../capabilities/comments.md) explains the feature.

### `VaultChangeAnnouncer`: telling what changed

`VaultChangeAnnouncer` turns "these files changed" into events for plugins and one push to the window. Most writers in Drey call it after their write; the window's own saves, new notes, renames and refreshes tell the plugins directly. The optional `VaultWatcher` feeds it with changes that other programs made. It runs one `FolderWatch` for each folder of the open workspace, and each reports under the id of its own folder. A folder inside another one is watched once, as itself. Folders that git ignores are left out. On Windows `RecursiveFsWatcher` holds one handle on each of these folders and none below, so other programs can rename what is in it and the folder itself. Only a folder that contains another watched folder stays blocked. When a watch is ready, it refreshes its vault once, because nobody heard of changes before that. `OwnWriteLedger`, a list of Drey's own writes, lets the watcher drop its echoes. A new source of changes belongs in front of this component, not beside it.

### `SectionIndex`: all sections, for the search

`SectionIndex` keeps each heading with its text and tags in memory, for each vault of the open workspace. `SectionSearch` answers from it, `TopicPages` puts the [page of a topic](../../capabilities/topic-page.md) together from it, and `ReplaceBackend` changes notes through the guarded writer. Together with `PatternRunner`, which runs regular expressions on a thread, they are the main half of Search (`electron/search/`). The [Plugin host](../plugin-host/README.md#parts-of-the-core-that-start-like-a-plugin) starts it. ([The section index](../../capabilities/search/the-section-index.md))

### `NoteSweeper`: one pass over all notes

Search and several plugins need the text of all notes to build their indexes. `NoteSweeper` collects their requests, lists the vault once, and reads each wanted note once. Notes that git ignores are not in the list. At the end it tells each of them which folders and notes could not be read (`NoteListingGaps`). It runs one round per vault at a time. It keeps no index itself.

### `ExternalFileGate`: files outside vaults

A file opened from the operating system may lie in no vault. `ExternalFileGate` decides whether it belongs to a vault after all, and otherwise admits exactly that path for reading and saving. It does the same for a tab kept from the last run. Its save (`saveGuarded`) takes the save lock of the file, because Drey Service may write into a folder of a workspace that is not open. It checks the file time, keeps a version and writes in place. The gate also passes a file that a plugin claims to that plugin.

You double-click a text file in the file manager, or choose *Open with* and Drey. The installed Drey registers for `.md`, `.markdown`, `.mdx` and `.txt`; the portable program registers nothing. A second start hands its files to the running Drey, and files that arrive before the window is ready wait in the gate. A file in a folder of the open workspace opens as an ordinary note. Any other opens as a pinned tab of its own, up to 50 MB, and `ExternalOpenService` puts it in front of the restored tabs.

```mermaid
sequenceDiagram
    participant OS as Operating system
    participant G as ExternalFileGate
    participant W as ExternalOpenService
    participant E as EditorService
    OS->>G: file paths of the start
    W->>G: ready, what is waiting?
    G-->>W: note of a vault, or outside file
    W->>E: open the tab
    OS->>G: a second start
    G-->>W: pushed at once
    E->>G: read, later save
```

**The window cannot read any file it likes.** It can read and save a path only when the main process knows it: from the operating system, or from a tab kept from the last run. A plugin may claim a file of its own; then the plugin saves it, or it is read only and at most 5 MB. A save of an outside file works as a note's save does: if the file changed on disk, nothing is written and you are asked, and the replaced text is kept as a [version](../../capabilities/saving/versions.md). The file is written in place, so that its links and rights stay, and nothing is added to it. A file that was deleted meanwhile is not created again, a file that is not UTF-8 is not written, and if a write fails half way the old text is put back. This way never writes into a folder of the open workspace, nor into a read only folder of another one.

## Runtime view

### Renaming a folder that carries access marks

```mermaid
sequenceDiagram
    participant S as Shell
    participant L as LinkRewriter
    participant F as VaultManager
    participant W as AccessMarks
    participant C as VaultWatcher
    participant H as NoteHistoryStore
    participant P as Plugin host
    S->>L: rename with links
    L->>F: rename the folder
    F->>W: write the marks for the new name
    F->>C: release the watcher
    F->>F: rename on disk
    F->>C: attach the watcher again
    F->>W: done, drop the old marks
    F->>F: retarget comment files
    F->>H: move the versions
    L->>F: rewrite the links
    S->>P: change event for the plugins
```

The order protects private folders. The marks for the new name are written before the folder moves, and the old ones are dropped afterwards. A crash in between leaves both marks, never none. If the lists cannot be read or written, nothing moves. If the disk rename fails, the new marks are taken back.

On Windows a watched folder blocks the rename of the folders above it, so for this moment it closes for this vault and for the vaults inside the folder that moves, and refreshes them afterwards. Comment files and versions follow only after the folder has moved, and a failure there does not undo the rename. A link that cannot be rewritten is reported to the owner, and the other notes are still written. The arrow to the plugin host stands for the request handler, which sends the event after the rename.

### A write that does not come from a tab

```mermaid
sequenceDiagram
    participant P as Plugin host
    participant F as VaultManager
    participant G as GuardedNoteWriter
    participant H as NoteHistoryStore
    participant C as VaultChangeAnnouncer
    participant S as Shell
    P->>F: write a note and announce it
    F->>G: write
    G->>H: keep the old text
    G-->>F: written, new file time
    F->>C: record as own write
    P->>C: announce the changed path
    C->>P: index events
    C->>S: push with the paths
```

Writing and announcing are two steps, and the caller takes the second. A plugin in the main process can choose a plain write that announces nothing. The indexes and the open tabs then learn of it only at a later round. A plain write from the window part of a plugin still tells the other plugins, but not the open tabs. When the watcher is on, it sees the same write on disk, finds it in the ledger and stays silent. A missed match costs one extra refresh and does not harm the file.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Notes, attachments, comment files | Vault folders | The owner's content; the block keeps no other copy except local versions |
| Workspace definition with access lists | `.drey/workspace.md` in the main folder or a repository | Travels with the folder |
| Device settings of workspaces, with vault ids | User data folder | Workspaces must be opened again; new ids no longer lead to the old versions `⚠ inferred` |
| Vault registry without workspaces | User data folder | A damaged file is set aside, one that cannot be read stays; the registry starts empty, and the owner is told |
| Local versions | User data folder | 30 days and 50 per note by default; expired ones go at start |
| Lock files | Beside the history | A lock of a dead process is broken |
| Ledger of own writes | Memory | Entries last seconds; a lost entry costs one refresh |
| Paths of admitted outside files | Memory | One run of Drey |
| Note texts read for a rename preview | Memory | Ten minutes at most |

### Rules

[INV-SYS-01](../../README.md#inv-sys-01-notes-are-plain-files-everything-derived-is-rebuildable) and [INV-SYS-02](../../README.md#inv-sys-02-one-guarded-writer-for-notes) apply.

| Rule | Why | Held by |
|---|---|---|
| A text write of a note goes through `GuardedNoteWriter` | It is the place of the lock and the version | *nothing* stops a new caller from using raw file access |
| The check and the replacement of a note happen under one lock | Two processes must not both pass the check | `save-race.spec.ts` |
| A read-only folder is not written, also not through the folder around it | The owner closed it for every writer | `vault-manager-nested-read-only.spec.ts`, `vault-manager.spec.ts` |
| Two writers of one comment file both keep their comments | Drey, its tools and Drey Service comment on the same note | `comments-together.spec.ts`, `comment-files.spec.ts` |
| A path that leaves its vault is refused | The window and the plugins send relative paths | `vault-manager.spec.ts` |
| A write guard of a plugin covers each way of changing a file | An engine that owns a document must not be bypassed | `note-manager.spec.ts` |
| Save never adds a frontmatter property | Notes stay as the owner wrote them | `note-manager.spec.ts` |
| A folder that moved outside Drey keeps its id once the owner shows it | Older versions, marks and settings hang on the id | `moved-outside.spec.ts`, `located-folder.spec.ts` |
| No folder is more open after *Locate…* than before | What was Private would reach a hosted model without a word | `moved-outside-marks.spec.ts` |
| Access marks follow a folder that Drey renames, moves or copies | A mark lies on the folder, not on its name | `access-marks.spec.ts` |
| A workspace file whose lists cannot be read is not overwritten with fewer entries | A lost entry would open a closed folder | `definition-guard.spec.ts` |
| What a broken-off move left behind gets its name back, or is named to the owner | It would lie out of sight under a hidden name | `vault-manager.spec.ts` |
| One folder that cannot be read does not hide the rest of a vault, and is named | The vault would look empty | `vault-listing.spec.ts` |
| A comment file travels with its note | Otherwise comments are orphaned | `vault-manager-review.spec.ts` |
| A writer announces what it wrote | Apart from daily notes, the block does not announce by itself | *nothing* |
| The shared package imports no window, main process or plugin code | Drey Service runs it | lint rule in `eslint.config.mjs` |

The path guard compares the written path only. A link inside a vault that points outside is followed for the owner's own actions. Model calls have a second guard in the vault toolset.

## Architecture decisions

**A shared writer with a lock per note holds the conflict check.** The check, the version and the replacement happen as one step, in a package that Drey and Drey Service both use. A check outside the write could let a phone's save slip between the check and the replacement. The cost: a save waits for a held lock and is refused after ten seconds. ([ADR-0060](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md))

**A conflict is found when saving, by the file time.** This works with the watcher off, which is the default. The cost: a change that leaves the time as it was goes unnoticed. ([ADR-0060](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md))

**Old versions live in the user data folder, not in the vault.** Nothing is synced, and the history cannot become a sync conflict itself. The cost: the history is per device, bounded, and not a backup. ([ADR-0060](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md))

**A rename scans the vault instead of keeping a link index.** Link integrity must not depend on an optional plugin, and each affected note is read fresh before it is written anyway. The cost: every rename with links reads all notes of the source vault. ([ADR-0059](../../../09_architecture_decisions/0059-link-integrity-on-rename.md))

**There is no watcher by default, and all change sources share one round.** A watcher adds echo suppression, delays and a life cycle, which are error-prone. The cost: outside changes stay unseen until a refresh. A later decision added the watcher as an option. ([ADR-0018](../../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md), [ADR-0045](../../../09_architecture_decisions/0045-optional-vault-file-watcher.md))

**The workspace definition travels, and device paths stay on the device.** The core owns the workspace, and Crew reads it through a shared package, because Crew is planned to move into its own repository. The definition writes a folder's path only where it lies close to the main folder, and then relative to it. It holds no full paths. The cost: each device keeps its own list of where the folders really lie. ([ADR-0116](../../../09_architecture_decisions/0116-the-workspace.md))

## Risks and technical debt

- A save of a file outside every vault writes in place ([chapter 11](../../README.md#11-risks-and-technical-debt), row 9). The atomic replace of a note falls back to a plain write (same row).
- `VaultManager` holds the registry, the file operations, the terminal launch and the image download, in about 1,650 lines. `WorkspaceManager` is about 1,270 lines. Both are far above the repository's limit of 300.
- The registry has two modes, plain vaults and workspaces, in one class.
- The history in the shared package imports code from the shared folder of Drey. This code has to go along when Crew moves into its own repository.
- The save waits for the plugins' save hooks ([chapter 11](../../README.md#11-risks-and-technical-debt), row 10). The block lies in several folders (row 7).
